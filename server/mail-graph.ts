import { mailFetch } from "./mail-http.ts";
import { z } from "zod";
import { bodyLimit, visibleMailText } from "./mail-content.ts";
import type { MailHeader, MailSnapshot } from "../shared/mail.ts";

const graph = "https://graph.microsoft.com";
export const graphRoot = graph + "/v1.0";
export const graphFields = "id,from,toRecipients,ccRecipients,subject,receivedDateTime,hasAttachments,isDraft";


export class GraphError extends Error {
  readonly status: number;
  readonly retryAfter: number;

  constructor(message: string, status: number, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function microsoftClientId() {
  return z.uuid().safeParse(process.env.PASEO_BOTS_MICROSOFT_CLIENT_ID?.trim()).data;
}

export async function oauth(route: "devicecode" | "token", tenant: string, params: Record<string, string>) {
  const clientId = microsoftClientId();
  if (!clientId) throw new Error("MAIL_MICROSOFT_NOT_CONFIGURED");
  const response = await mailFetch("https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/" + route, {
    method: "POST", body: new URLSearchParams({ client_id: clientId, ...params }),
    redirect: "error", signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json();
  if (response.ok) return data;
  const error = z.object({ error: z.string() }).safeParse(data).data?.error;
  switch (error) {
    case "authorization_pending": throw new Error("MAIL_AUTH_PENDING");
    case "slow_down": throw new Error("MAIL_AUTH_SLOW_DOWN");
    case "expired_token": case "code_expired": throw new Error("MAIL_CODE_EXPIRED");
    case "authorization_declined": throw new Error("MAIL_AUTH_DECLINED");
    case "invalid_grant": throw new Error("MAIL_REAUTHORIZE");
    case "invalid_client": throw new Error("MAIL_MICROSOFT_NOT_CONFIGURED");
    default:
      throw new Error(response.status >= 500 || response.status === 429 ? "MAIL_RECONNECTING" : "MAIL_ORGANIZATION_BLOCKED");
  }
}

export const graphToken = z.object({
  access_token: z.string().min(1), refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive(), scope: z.string(),
}).transform((token) => ({
  access: token.access_token, refresh: token.refresh_token, expires: Date.now() + token.expires_in * 1000,
  write: token.scope.split(/\s+/).some((scope) => scope.toLowerCase().endsWith("mail.readwrite")),
  send: token.scope.split(/\s+/).some((scope) => scope.toLowerCase().endsWith("mail.send")),
}));
export type GraphToken = z.output<typeof graphToken>;
export const graphDevice = z.object({
  device_code: z.string(), user_code: z.string(), verification_uri: z.url(), expires_in: z.number().positive(),
  interval: z.number().positive(),
});
export const graphIdentity = z.object({ id: z.string(), mail: z.string().nullish(), userPrincipalName: z.string().nullish() });
const emailAddress = z.object({ emailAddress: z.object({ address: z.string().optional() }).optional() });
export const graphHeader = z.object({
  id: z.string(), from: emailAddress.nullish(), toRecipients: z.array(emailAddress).optional(), ccRecipients: z.array(emailAddress).optional(),
  subject: z.string().nullish(), receivedDateTime: z.string().optional(), hasAttachments: z.boolean().optional(),
  isDraft: z.boolean().optional(), "@removed": z.unknown().optional(),
});
export function asMailHeader(message: z.infer<typeof graphHeader>): MailHeader {
  return {
    subject: (message.subject ?? "").slice(0, 998), from: message.from?.emailAddress?.address ?? "",
    recipients: [...message.toRecipients ?? [], ...message.ccRecipients ?? []].flatMap((value) => value.emailAddress?.address ?? []),
    receivedAt: message.receivedDateTime ?? "", attachment: message.hasAttachments ?? false,
  };
}

export async function graphRequest(link: string, access: string, init?: RequestInit, background = false) {
  const url = new URL(link);
  if (url.origin !== graph || !url.pathname.startsWith("/v1.0/")) throw new Error("MAIL_GRAPH_URL_INVALID");
  const response = await mailFetch(url, {
    ...init, redirect: "error", signal: AbortSignal.timeout(30_000),
    headers: { Authorization: "Bearer " + access, Prefer: 'IdType="ImmutableId", outlook.body-content-type="text", odata.maxpagesize=50', ...init?.headers },
  }, background);
  if (!response.ok) {
    const retry = response.headers.get("Retry-After");
    const retryAfter = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Math.max(0, Date.parse(retry ?? "") - Date.now()) || 0;
    throw new GraphError(response.status === 401 || response.status === 403 ? "MAIL_REAUTHORIZE" :
      response.status === 429 ? "MAIL_RATE_LIMITED" : "MAIL_GRAPH_REQUEST_FAILED", response.status, retryAfter);
  }
  return response;
}

export async function graphBody(access: string, id: string, folder: string, background = false): Promise<Pick<MailSnapshot, "bodyText" | "truncated"> | undefined> {
  let response: Response;
  try {
    response = await graphRequest(graphRoot + "/me/mailFolders/" + encodeURIComponent(folder) + "/messages/" + encodeURIComponent(id) + "?$select=body,parentFolderId", access, undefined, background);
  } catch (error) {
    if (error instanceof GraphError && error.status === 404) return;
    throw error;
  }
  const reader = response.body?.getReader();
  if (!reader) return { bodyText: "", truncated: true };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      try { json += decoder.decode(value, { stream: true }); } catch { return { bodyText: "", truncated: true }; }
      if (json.length > bodyLimit * 16) return { bodyText: "", truncated: true };
    }
    try {
      const data = z.object({ parentFolderId: z.string(), body: z.object({ contentType: z.string(), content: z.string() }) }).parse(JSON.parse(json + decoder.decode()));
      if (data.parentFolderId !== folder) return;
      const type = data.body.contentType.toLowerCase();
      if (type !== "text" && type !== "html") return { bodyText: "", truncated: true };
      const text = type === "html" ? visibleMailText(data.body.content) : data.body.content;
      return { bodyText: text.slice(0, bodyLimit), truncated: text.length > bodyLimit };
    } catch {
      return { bodyText: "", truncated: true };
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export const graphPage = <T extends z.ZodType>(value: T) => z.object({
  value: z.array(value), "@odata.nextLink": z.string().optional(), "@odata.deltaLink": z.string().optional(),
});

export async function graphFolders(access: string) {
  const folder = z.object({ id: z.string(), displayName: z.string(), childFolderCount: z.number() });
  const inbox = folder.parse(await (await graphRequest(graphRoot + "/me/mailFolders/inbox", access)).json());
  const folders = [{ id: inbox.id, name: inbox.displayName, inbox: true }];
  const pages = [graphRoot + "/me/mailFolders"];
  const visited = new Set<string>();
  for (const link of pages) {
    if (visited.has(link)) continue;
    visited.add(link);
    const page = graphPage(folder).parse(await (await graphRequest(link, access)).json());
    if (page["@odata.nextLink"]) pages.push(page["@odata.nextLink"]);
    for (const item of page.value) {
      if (item.id !== inbox.id) folders.push({ id: item.id, name: item.displayName, inbox: false });
      if (item.childFolderCount) pages.push(graphRoot + "/me/mailFolders/" + encodeURIComponent(item.id) + "/childFolders");
    }
  }
  return folders;
}
