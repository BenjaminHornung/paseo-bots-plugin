import { randomUUID } from "node:crypto";
import { join } from "node:path";
import nodemailer from "nodemailer";
import { SocksClient } from "socks";
import { address, defaultMailExemptions, type MailReviewAction, mailPresets, microsoft, type MailCapability, type MailGrant, type MailChange, type MailConnection, type MailDevice, type MailEndpoint, type MailProvider } from "../shared/mail.ts";
import { createKeyedSerialQueue, createSerialQueue } from "./serial-queue.ts";
import { readJson, writeJson } from "./json-file.ts";
import { GraphError, graphDevice, graphFolders, graphIdentity, graphRequest, graphRoot, graphToken, microsoftClientId, oauth, type GraphToken } from "./mail-graph.ts";
import { imapAuthFailed, imapFolders, withImap } from "./mail-imap.ts";
import type { createMailPool } from "./mail-pool.ts";
import { mailProxy } from "./mail-proxy.ts";

type StoredGrant = MailGrant & { epochs?: Partial<Record<MailCapability, string>> };
type Secret = { imap: MailEndpoint; smtp?: MailEndpoint } | { tenant: string; identity: string; token: GraphToken };
export type StoredMailConnection = Omit<MailConnection, "send"> & { generation: string; secret: Secret; sendGeneration?: string; aliases?: { id: string; sendGeneration?: string }[]; grants: StoredGrant[] };
type Session = {
  owner: string; provider: MailProvider; address: string; connectionId?: string; generation?: string;
  tenant: string; send: boolean; write: boolean; public: MailDevice; deviceCode: string; next: number;
  authorized?: { address: string; identity: string; token: GraphToken };
};

export function mailTransport(endpoint: MailEndpoint) {
  const proxy = mailProxy(endpoint);
  const transport = nodemailer.createTransport({
    host: endpoint.host, port: endpoint.port, secure: endpoint.tls === "implicit", requireTLS: endpoint.tls === "starttls",
    proxy,
    auth: { user: endpoint.user, pass: endpoint.password }, tls: { rejectUnauthorized: true },
    logger: false, debug: false, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  if (proxy?.startsWith("socks")) transport.set("proxy_socks_module", { SocksClient });
  return transport;
}

export function mailError(error: unknown) {
  if (error instanceof Error && /^MAIL_[A-Z_]+$/.test(error.message)) return error.message;
  return imapAuthFailed(error) ? "MAIL_REAUTHORIZE" : "MAIL_CONNECTION_FAILED";
}

function sendConnectionIssue(item: StoredMailConnection) {
  if (item.status !== "ready") return item.status;
  if (!item.sendGeneration) return "send_disabled" as const;
  if ("imap" in item.secret) return item.secret.smtp ? undefined : "send_disabled" as const;
  const { token } = item.secret;
  if (!token.send) return "send_disabled" as const;
  if (token.expires - Date.now() <= 60_000 && !token.refresh) return "reauthorize" as const;
}
export function canSendMail(item: StoredMailConnection) {
  return !sendConnectionIssue(item);
}
export function mailReviewExempt(connection: Pick<MailConnection, "reviewExemptions">, botId: string, action: MailReviewAction) {
  return (connection.reviewExemptions?.find((entry) => entry.botId === botId)?.actions ?? defaultMailExemptions).includes(action);
}

function visible(item: StoredMailConnection, scoped = false): MailConnection {
  const { id, address, alias, provider, folders, status, sendGeneration, generation, reviewExemptions } = item;
  return {
    id, address, alias, provider, status, revision: generation, folders,
    send: scoped ? canSendMail(item) : !!sendGeneration,
    ...(scoped ? {} : { reviewExemptions, writable: "imap" in item.secret || !!item.secret.token.write }),
  };
}

const sameImap = (a: MailEndpoint, b: MailEndpoint) => a.host.toLowerCase() === b.host.toLowerCase() &&
  a.port === b.port && a.tls === b.tls && a.user === b.user;
function authorization(item: StoredMailConnection, botId: string, folder: string, capability: MailCapability) {
  const grant = item.grants.find((grant) => grant.botId === botId && grant.folder === folder && grant.capabilities.includes(capability));
  return grant?.epochs?.[capability] ?? "legacy";
}
const scopes = (write: boolean) => "https://graph.microsoft.com/User.Read https://graph.microsoft.com/" +
  (write ? "Mail.ReadWrite " : "Mail.Read ");

function canMerge(a: StoredMailConnection, b: StoredMailConnection) {
  if (a.id === b.id || a.address !== b.address || a.provider !== b.provider || !!a.sendGeneration !== !!b.sendGeneration) return false;
  if ("imap" in a.secret && "imap" in b.secret) return sameImap(a.secret.imap, b.secret.imap) &&
    a.secret.imap.password === b.secret.imap.password && JSON.stringify(a.secret.smtp) === JSON.stringify(b.secret.smtp);
  return "token" in a.secret && "token" in b.secret && a.secret.identity === b.secret.identity && a.secret.tenant === b.secret.tenant &&
    !!a.secret.token.write === !!b.secret.token.write && a.secret.token.send === b.secret.token.send;
}
type LegacyConnection = Omit<StoredMailConnection, "grants"> & { botId: string };

export function createMailConnections(root: string, pool?: ReturnType<typeof createMailPool>) {
  const file = join(root, "mail", "connections.json");
  const queue = createSerialQueue();
  const exclusive = createKeyedSerialQueue<string>();
  const sessions = new Map<string, Session>();
  type State = { connections: (StoredMailConnection | LegacyConnection)[]; applied: Record<string, true> };
  const load = async (): Promise<State> => {
    const state = await readJson<State | State["connections"]>(file, []);
    return Array.isArray(state) ? { connections: state, applied: {} } : state;
  };
  const normalize = (item: StoredMailConnection | LegacyConnection): StoredMailConnection => {
    if (!("botId" in item)) return item;
    const { botId, ...connection } = item;
    return { ...connection, grants: item.folders.map(({ id: folder }) => ({
      botId, folder, capabilities: item.sendGeneration ? ["event", "send"] : ["event"],
    })) };
  };
  const read = async () => (await load()).connections.map(normalize);
  const migrate = () => queue(async () => {
    const state = await load();
    if (state.connections.some((item) => "botId" in item))
      await writeJson(file, { ...state, connections: state.connections.map(normalize) }, { flush: true });
  });
  async function hostGet(id: string) {
    const connection = (await read()).find((item) => item.id === id || item.aliases?.some((alias) => alias.id === id));
    if (!connection) throw new Error("MAIL_CONNECTION_NOT_FOUND");
    if (connection.id === id) return connection;
    const alias = connection.aliases?.find((alias) => alias.id === id);
    return { ...connection, id, sendGeneration: connection.sendGeneration ? alias?.sendGeneration : undefined };
  }
  async function get(_botId: string, id: string) {
    return hostGet(id);
  }
  async function require(_botId: string, id: string, capability: MailCapability, folder?: string) {
    const connection = await hostGet(id);
    if (folder && !connection.folders.some(({ id }) => id === folder)) throw new Error("MAIL_FOLDER_NOT_FOUND");
    if (capability === "send" && !canSendMail(connection)) throw new Error("MAIL_SEND_NOT_AUTHORIZED");
    return connection;
  }
  function change<T>(apply: (items: StoredMailConnection[]) => T, operationId?: string) {
    return queue(async () => {
      const state = await load();
      const items = state.connections.map(normalize);
      const result = apply(items);
      if (operationId) state.applied[operationId] = true;
      await writeJson(file, { connections: items, applied: state.applied }, { flush: true });
      return result;
    });
  }
  async function save(provider: MailProvider, mail: string, folders: MailConnection["folders"],
    secret: Secret, send: boolean, previous?: StoredMailConnection, operationId?: string) {
    return change((items) => {
      const matches = items.filter((item) => item.provider === provider && item.address === mail &&
        ("imap" in secret ? "imap" in item.secret && sameImap(item.secret.imap, secret.imap)
          : "identity" in item.secret && item.secret.identity === secret.identity));
      const existing = matches.find((item) => item.id === previous?.id);
      if (previous && (!existing || existing.generation !== previous.generation)) throw new Error("MAIL_ACCOUNT_MISMATCH");
      if (!previous && matches.length) throw new Error("MAIL_CONNECTION_EXISTS");
      const item: StoredMailConnection = {
        id: existing?.id ?? randomUUID(), provider, address: mail, folders, secret, status: "ready", generation: randomUUID(),
        alias: existing?.alias, aliases: existing?.aliases, grants: existing?.grants ?? [], reviewExemptions: existing?.reviewExemptions,
        sendGeneration: send ? existing?.sendGeneration ?? randomUUID() : undefined,
      };
      if (existing) items.splice(items.indexOf(existing), 1, item);
      else items.push(item);
      return visible(item);
    }, operationId);
  }

  async function access(botId: string | undefined, id: string, send = false) {
    return exclusive(id)(async () => {
      const current = botId ? await (send ? require(botId, id, "send") : get(botId, id)) : await hostGet(id);
      if (current.status === "reauthorize") throw new Error("MAIL_REAUTHORIZE");
      if (!("token" in current.secret)) throw new Error("MAIL_CONNECTION_FAILED");
      const { token, tenant } = current.secret;
      if (send && (!current.sendGeneration || !token.send)) throw new Error("MAIL_SEND_NOT_AUTHORIZED");
      if (token.expires - Date.now() > 60_000) return token.access;
      if (!token.refresh) throw new Error("MAIL_REAUTHORIZE");
      const refreshed = graphToken.parse(await oauth("token", tenant, {
        grant_type: "refresh_token", refresh_token: token.refresh,
        scope: scopes(!!token.write) + (current.sendGeneration ? "https://graph.microsoft.com/Mail.Send " : "") + "offline_access",
      }));
      if (send && !refreshed.send) throw new Error("MAIL_SEND_NOT_AUTHORIZED");
      await change((items) => {
        const item = items.find((item) => (item.id === id || item.aliases?.some((alias) => alias.id === id)) && item.generation === current.generation);
        if (!item || !("token" in item.secret)) throw new Error("MAIL_CONNECTION_CHANGED");
        item.secret.token = { ...refreshed, refresh: refreshed.refresh ?? token.refresh };
      });
      return refreshed.access;
    });
  }

  async function status(connection: StoredMailConnection, next: MailConnection["status"]) {
    if (connection.status === next) return;
    await change((items) => {
      const item = items.find(({ id, generation }) => id === connection.id && generation === connection.generation);
      if (item && (item.status !== "reauthorize" || next === "reauthorize")) item.status = next;
    });
  }

  async function imap(input: Extract<MailChange, { action: "imap" }>, operationId?: string) {
    if (microsoft(input.provider)) throw new Error("MAIL_CONNECTION_FAILED");
    const preset = mailPresets[input.provider as keyof typeof mailPresets];
    const endpoint = preset ? { ...input.endpoint, host: preset.imap, port: 993, tls: "implicit" as const,
      user: input.provider === "icloud" ? input.address.split("@")[0] : input.address } : input.endpoint;
    const previous = input.id ? await hostGet(input.id) : undefined;
    if (input.revision && previous?.generation !== input.revision) throw new Error("MAIL_CONNECTION_CHANGED");
    const folders = await (pool ? pool.use(endpoint, false, imapFolders, true) : withImap(endpoint, imapFolders));
    const smtp = previous && "smtp" in previous.secret ? previous.secret.smtp : undefined;
    return save(input.provider, input.address, folders, { imap: endpoint, smtp }, !!smtp, previous, operationId);
  }

  function session(owner: string, id: string) {
    const session = sessions.get(id);
    if (!session || session.owner !== owner) throw new Error("MAIL_CODE_EXPIRED");
    if (session.public.expiresAt <= Date.now()) { sessions.delete(id); throw new Error("MAIL_CODE_EXPIRED"); }
    return session;
  }
  async function start(owner: string, input: Extract<MailChange, { action: "device_start" }>) {
    if (!microsoft(input.provider)) throw new Error("MAIL_CONNECTION_FAILED");
    const existing = input.id ? await hostGet(input.id) : undefined;
    if (input.revision && existing?.generation !== input.revision) throw new Error("MAIL_CONNECTION_CHANGED");
    if (existing && (existing.provider !== input.provider || existing.address !== input.address)) throw new Error("MAIL_ACCOUNT_MISMATCH");
    const tenant = input.provider === "outlook" ? "consumers" : "organizations";
    const id = randomUUID();
    const send = !!input.send || !!existing?.sendGeneration;
    const write = !!input.write || !!(existing && "token" in existing.secret && existing.secret.token.write);
    const result = graphDevice.parse(await oauth("devicecode", tenant, {
      scope: scopes(write) + (send ? "https://graph.microsoft.com/Mail.Send " : "") + "offline_access",
    }));
    const url = new URL(result.verification_uri);
    if (url.protocol !== "https:" || !["microsoft.com", "www.microsoft.com", "login.microsoftonline.com", "microsoftonline.com"].includes(url.hostname)) {
      throw new Error("MAIL_CONNECTION_FAILED");
    }
    const now = Date.now();
    for (const [key, entry] of sessions) if (entry.public.expiresAt <= now) sessions.delete(key);
    const device = { id, url: url.href, code: result.user_code, expiresAt: now + result.expires_in * 1000, interval: result.interval * 1000 };
    sessions.set(id, { owner, provider: input.provider, address: input.address, connectionId: existing?.id,
      generation: existing?.generation, tenant, send, write, public: device, deviceCode: result.device_code, next: now + device.interval });
    return device;
  }
  function poll(owner: string, id: string, bind?: boolean, operationId?: string) {
    return exclusive(id)(async () => {
      const active = session(owner, id);
      if (!active.authorized) {
        if (active.next > Date.now()) return { device: active.public };
        active.next = Date.now() + active.public.interval;
        let token: GraphToken;
        try {
          token = graphToken.parse(await oauth("token", active.tenant, {
            grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: active.deviceCode,
          }));
        } catch (error) {
          const code = mailError(error);
          if (code === "MAIL_AUTH_SLOW_DOWN") {
            active.public.interval += 5000;
            active.next = Date.now() + active.public.interval;
          }
          if (code === "MAIL_AUTH_PENDING" || code === "MAIL_AUTH_SLOW_DOWN") return { device: active.public };
          throw error;
        }
        if (!token.refresh || (active.send && !token.send) || (active.write && !token.write)) throw new Error("MAIL_ORGANIZATION_BLOCKED");
        const me = graphIdentity.parse(await (await graphRequest(graphRoot + "/me?$select=id,mail,userPrincipalName", token.access)).json());
        const mail = address.parse(me.mail || me.userPrincipalName);
        active.authorized = { address: mail, identity: me.id, token };
        if (mail !== active.address) active.public.actualAddress = mail;
      }
      if (active.public.actualAddress && !bind) return { device: active.public };
      const { address: mail, identity, token } = active.authorized;
      const folders = await graphFolders(token.access);
      session(owner, id);
      const previous = active.connectionId ? await hostGet(active.connectionId) : undefined;
      if (previous && previous.generation !== active.generation) throw new Error("MAIL_CONNECTION_CHANGED");
      if (previous && active.public.actualAddress) throw new Error("MAIL_ACCOUNT_MISMATCH");
      const connection = await save(active.provider, mail, folders, { tenant: active.tenant, identity, token },
        active.send, previous, operationId);
      sessions.delete(id);
      return { connection };
    });
  }

  async function smtp(id: string, input: MailEndpoint) {
    const existing = await hostGet(id);
    if (!("imap" in existing.secret)) throw new Error("MAIL_CONNECTION_FAILED");
    const preset = mailPresets[existing.provider as keyof typeof mailPresets];
    const endpoint: MailEndpoint = preset
      ? { ...input, host: preset.smtp, port: preset.port, tls: preset.port === 465 ? "implicit" : "starttls", user: existing.address }
      : input;
    const transport = mailTransport(endpoint);
    try {
      await transport.verify();
    } finally {
      transport.close();
    }
    return change((items) => {
      const current = items.find((item) => item.id === id && item.generation === existing.generation);
      if (!current || !("imap" in current.secret)) throw new Error("MAIL_CONNECTION_CHANGED");
      current.secret.smtp = endpoint;
      current.sendGeneration = randomUUID();
      return visible(current);
    });
  }

  async function folders(connection: StoredMailConnection) {
    const values = "imap" in connection.secret ? await (pool ? pool.use(connection.secret.imap, false, imapFolders) : withImap(connection.secret.imap, imapFolders))
      : await graphFolders(await access(undefined, connection.id));
    await change((items) => {
      const item = items.find(({ id, generation }) => id === connection.id && generation === connection.generation);
      if (!item) throw new Error("MAIL_CONNECTION_CHANGED");
      item.folders = values;
    });
    return values;
  }
  function edit(id: string, revision: string | undefined, apply: (item: StoredMailConnection) => void, operationId?: string) {
    return change((items) => {
      const item = items.find((item) => item.id === id);
      if (!item) throw new Error("MAIL_CONNECTION_NOT_FOUND");
      if (revision && revision !== item.generation) throw new Error("MAIL_CONNECTION_CHANGED");
      apply(item);
      item.generation = randomUUID();
      return visible(item);
    }, operationId);
  }

  return {
    get, hostGet, require, authorization, access, status, folders, imap, start, poll, smtp, migrate,
    applied: async (id: string) => Object.hasOwn((await load()).applied, id),
    configured: () => !!microsoftClientId(),
    listHost: async () => {
      const items = await read();
      return items.map((item) => ({ ...visible(item), mergeCandidates: items.filter((other) => canMerge(item, other)).map(({ id }) => id) }));
    },
    links: async () => (await read()).flatMap((item) => (item.aliases ?? []).map((alias) => ({
      from: alias.id, to: item.id, sendFrom: alias.sendGeneration, sendTo: item.sendGeneration,
    }))),
    merge: (input: Extract<MailChange, { action: "merge" }>) => change((items) => {
      const source = items.find(({ id }) => id === input.id);
      const target = items.find(({ id }) => id === input.target);
      if (!source || !target || source.generation !== input.revision || target.generation !== input.targetRevision)
        throw new Error("MAIL_CONNECTION_CHANGED");
      if (!canMerge(source, target)) throw new Error("MAIL_ACCOUNT_MISMATCH");
      for (const grant of source.grants) {
        const previous = target.grants.find(({ botId, folder }) => botId === grant.botId && folder === grant.folder);
        if (!previous) target.grants.push(grant);
        else {
          const added = grant.capabilities.filter((capability) => !previous.capabilities.includes(capability));
          previous.epochs = { ...previous.epochs, ...Object.fromEntries(added.map((capability) =>
            [capability, grant.epochs?.[capability] ?? "legacy"])) };
          previous.capabilities.push(...added);
        }
      }
      const knownFolders = new Set(target.folders.map(({ id }) => id));
      target.folders.push(...source.folders.filter(({ id }) => !knownFolders.has(id)));
      target.aliases = [...target.aliases ?? [], ...source.aliases ?? [], { id: source.id, sendGeneration: source.sendGeneration }];
      target.generation = randomUUID();
      items.splice(items.indexOf(source), 1);
      for (const [key, active] of sessions) {
        if (active.connectionId === source.id || active.connectionId === target.id) sessions.delete(key);
      }
    }),
    defaultIssue: async (_botId: string, id: string) => {
      const item = (await read()).find((connection) => connection.id === id);
      return item ? sendConnectionIssue(item) : "disconnected" as const;
    },
    senders: async (_botId: string) => (await read()).filter(canSendMail).map((item) => visible(item, true)),
    list: async (_botId: string) => (await read()).map((item) => visible(item, true)),
    setReviewExemptions: ({ id, revision, exemption }: Extract<MailChange, { action: "review_exemptions" }>) =>
      edit(id, revision, (item) => {
        item.reviewExemptions = [...(item.reviewExemptions ?? []).filter(({ botId }) => botId !== exemption.botId),
          { botId: exemption.botId, actions: [...new Set(exemption.actions)] }];
      }),
    cancel(owner: string, id: string) { if (sessions.get(id)?.owner === owner) sessions.delete(id); },
    removeBot(botId: string) {
      return change((items) => { for (const item of items) {
        item.grants = item.grants.filter((grant) => grant.botId !== botId);
        item.reviewExemptions = item.reviewExemptions?.filter((entry) => entry.botId !== botId);
      } });
    },
    remove(id: string, revision?: string, operationId?: string) {
      return change((items) => {
        const index = items.findIndex((item) => item.id === id);
        if (index < 0) throw new Error("MAIL_CONNECTION_NOT_FOUND");
        if (revision && items[index].generation !== revision) throw new Error("MAIL_CONNECTION_CHANGED");
        items.splice(index, 1);
        for (const [key, active] of sessions) if (active.connectionId === id) sessions.delete(key);
      }, operationId);
    },
    rename: (id: string, revision: string, alias: string, operationId?: string) => edit(id, revision, (item) => { item.alias = alias || undefined; }, operationId),
    revoke: (id: string) => edit(id, undefined, (item) => {
      delete item.sendGeneration;
      for (const alias of item.aliases ?? []) delete alias.sendGeneration;
      if ("imap" in item.secret) delete item.secret.smtp;
    }),
  };
}
export type MailConnections = ReturnType<typeof createMailConnections>;
