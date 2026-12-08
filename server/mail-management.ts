import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { MailboxManage, MailChange } from "../shared/mail.ts";
import type { MailConnections } from "./mail-connections.ts";
import { readJson, writeJson } from "./json-file.ts";
import { createKeyedSerialQueue } from "./serial-queue.ts";

type Draft = {
  botId: string; agentId: string; request: MailboxManage; revision?: string;
  status: "pending" | "completed" | "cancelled";
};
export function createMailManagement(root: string, connections: MailConnections) {
  const queue = createKeyedSerialQueue<string>();
  const path = (id: string) => join(root, "mail", "management", id + ".json");
  async function get(botId: string, agentId: string, id: string) {
    const draft = await readJson<Draft | null>(path(id), null);
    if (!draft || draft.botId !== botId || draft.agentId !== agentId) throw new Error("MAIL_DRAFT_NOT_FOUND");
    if (draft.status !== "pending") return draft;
    if (await connections.applied(id)) return { ...draft, status: "completed" as const };
    if (draft.request.action === "grant") return { ...draft, status: "cancelled" as const };
    return draft;
  }
  async function create(botId: string, agentId: string, request: MailboxManage) {
    const id = randomUUID();
    const connection = "connectionId" in request && request.connectionId ? await connections.get(botId, request.connectionId) : undefined;
    const draft: Draft = { botId, agentId, request, revision: connection ? connection.generation : undefined, status: "pending" };
    await writeJson(path(id), draft, { flush: true });
    return id;
  }
  function update(botId: string, agentId: string, id: string, change: MailChange | "cancel") {
    return queue(id)(async () => {
      const draft = await get(botId, agentId, id);
      if (draft.status !== "pending") return {};
      const owner = "management:" + id;
      const request = draft.request;
      const finish = (status: Draft["status"]) => writeJson(path(id), { ...draft, status }, { flush: true });
      if (change === "cancel") { await finish("cancelled"); return {}; }
      if (change.action === "device_start" && change.send) throw new Error("MAIL_PERMISSION_DENIED");
      if (change.action === "device_cancel") { connections.cancel(owner, change.session); return {}; }
      if (change.action === "device_poll" && (request.action === "connect" || request.action === "reconnect")) {
        const result = await connections.poll(owner, change.session, change.bind, id);
        if (result.connection) await finish("completed");
        return result;
      }
      const target = "id" in change ? change.id : undefined;
      if (request.action === "connect") {
        if (target || (change.action !== "device_start" && change.action !== "imap")) throw new Error("MAIL_PERMISSION_DENIED");
        if (change.action === "device_start") return { device: await connections.start(owner, change) };
        const connection = await connections.imap(change, id);
        await finish("completed");
        return { connection };
      }
      if (typeof target !== "string" || (request.connectionId && request.connectionId !== target)) throw new Error("MAIL_PERMISSION_DENIED");
      const revision = draft.revision ?? ("revision" in change ? change.revision : undefined);
      if (typeof revision !== "string" || !revision || !("revision" in change) || revision !== change.revision) throw new Error("MAIL_CONNECTION_CHANGED");
      if (request.action === "reconnect") {
        if (change.action === "device_start") return { device: await connections.start(owner, change) };
        if (change.action !== "imap") throw new Error("MAIL_PERMISSION_DENIED");
        const connection = await connections.imap(change, id);
        await finish("completed");
        return { connection };
      }
      if (change.action === "rename" && request.action === "rename") await connections.rename(target, revision, change.alias, id);
      else if (change.action === "remove" && request.action === "remove") await connections.remove(target, revision, id);
      else throw new Error("MAIL_PERMISSION_DENIED");
      await finish("completed");
      return {};
    });
  }
  return { create, get, update };
}
