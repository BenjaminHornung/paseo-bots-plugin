import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { MailDraft } from "../shared/mail.ts";
import { readJson, writeJson } from "./json-file.ts";
import { createSerialQueue } from "./serial-queue.ts";

export type MailActivation = { id: string; taskId: string; line: string };

type Entry = { id: string; botId: string; agentId: string; draft: MailDraft };

export function createMailDrafts(root: string) {
  const file = join(root, "mail", "drafts.json");
  const queue = createSerialQueue();
  const read = () => readJson<Entry[]>(file, []);
  function get(entries: Entry[], botId: string, agentId: string, id: string) {
    const entry = entries.find((item) => item.id === id && item.botId === botId && item.agentId === agentId);
    if (!entry) throw new Error("MAIL_DRAFT_NOT_FOUND");
    return entry;
  }
  return {
    async get(botId: string, agentId: string, id: string) {
      return get(await read(), botId, agentId, id).draft;
    },
    publishActivations: (botId: string, agentId: string, publish: (pending: MailActivation[]) => Promise<void>) => queue(async () => {
      const entries = await read();
      const confirmed = entries.filter((entry) => entry.botId === botId && entry.agentId === agentId && !entry.draft.activationPublished);
      const pending = confirmed.flatMap(({ id, draft }) => draft.taskId && !draft.cancelled
        ? [{ id, taskId: draft.taskId, line: draft.activeLabel ?? "" }]
        : []);
      if (!pending.length) return;
      await publish(pending);
      for (const { draft } of confirmed) {
        if (draft.taskId && !draft.cancelled) draft.activationPublished = true;
      }
      await writeJson(file, entries, { flush: true });
    }),
    save: (botId: string, agentId: string, draft: MailDraft) => queue(async () => {
      const entries = await read();
      const existing = entries.find((item) => item.botId === botId && item.agentId === agentId &&
        !item.draft.cancelled && !item.draft.taskId && JSON.stringify(item.draft) === JSON.stringify(draft));
      if (existing) return existing.id;
      const entry = { id: randomUUID(), botId, agentId, draft };
      await writeJson(file, [...entries, entry], { flush: true });
      return entry.id;
    }),
    update: (botId: string, agentId: string, id: string, change: (draft: MailDraft) => Promise<MailDraft> | MailDraft) => queue(async () => {
      const entries = await read();
      const entry = get(entries, botId, agentId, id);
      if (entry.draft.cancelled || entry.draft.taskId) return entry.draft;
      entry.draft = await change(entry.draft);
      await writeJson(file, entries, { flush: true });
      return entry.draft;
    }),
  };
}
