import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Bot } from "../shared/bots";

export type Portrait = "bean" | "square" | "sprout" | "pebble";
export type Profile = { name: string; role: string; portrait: Portrait; color: string };
export type Memory = { id: string; text: string; source: "bot" | "user"; updated: string; revision: number };
export type Assistant = Profile & {
  id: string;
  primary: boolean;
  agentId: string | null;
  history: string[];
  scheduleIds?: string[];
  memories: Memory[];
  unread?: Bot["unread"];
};

const initial: Profile = { name: "Ally", role: "", portrait: "square", color: "#89D3AE" };

export function createStore(root: string) {
  const file = join(root, "assistants.json");
  let queue = Promise.resolve();
  function serialized<T>(work: () => Promise<T>) {
    const result = queue.then(work);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }
  async function save(bots: Assistant[]) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const draft = file + ".tmp";
    await writeFile(draft, JSON.stringify(bots, null, 2), { mode: 0o600 });
    await rename(draft, file);
  }
  async function read(): Promise<Assistant[]> {
    try {
      const bots: Assistant[] = JSON.parse(await readFile(file, "utf8"));
      for (const bot of bots) for (const memory of bot.memories) memory.revision ??= 1;
      return bots;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const bots = [{ ...initial, id: "primary", primary: true, agentId: null, history: [], memories: [] }];
      await save(bots);
      return bots;
    }
  }
  function find(bots: Assistant[], id: string) {
    const bot = bots.find((item) => item.id === id);
    if (!bot) throw new Error("ASSISTANT_NOT_FOUND");
    return bot;
  }
  function mutate<T>(work: (bots: Assistant[]) => Promise<T> | T) {
    return serialized(async () => {
      const bots = await read();
      const result = await work(bots);
      if (result !== false) await save(bots);
      return result;
    });
  }
  return {
    list: () => serialized(read),
    get: (id: string) => serialized(async () => find(await read(), id)),
    workspace: (id: string) => join(root, "bots", id, "workspace"),
    create: (profile: Pick<Profile, "name"> & Partial<Profile>) => mutate((bots) => {
      const bot: Assistant = { ...initial, portrait: "bean", color: "#89D3AE", ...profile,
        id: randomUUID(), primary: false, agentId: null, history: [], memories: [] };
      bots.push(bot);
      return bot;
    }),
    update: (id: string, profile: Partial<Profile>) => mutate((bots) => Object.assign(find(bots, id), profile)),
    remove: (id: string) => mutate((bots) => {
      const bot = find(bots, id);
      if (bot.primary) throw new Error("PRIMARY_ASSISTANT");
      bots.splice(bots.indexOf(bot), 1);
      return bot;
    }),
    bind: (id: string, agentId: string) => mutate((bots) => {
      const bot = find(bots, id);
      if (bot.agentId && bot.agentId !== agentId) {
        bot.history.unshift(bot.agentId);
        delete bot.unread;
      }
      bot.agentId = agentId;
      return bot;
    }),
    setSchedule: (id: string, scheduleId: string, owned: boolean) => mutate((bots) => {
      const bot = find(bots, id);
      const ids = bot.scheduleIds ?? [];
      if (ids.includes(scheduleId) === owned) return false;
      bot.scheduleIds = owned ? [...ids, scheduleId] : ids.filter((value) => value !== scheduleId);
      return true;
    }),
    recordResult: (id: string, agentId: string, failed: boolean) => mutate((bots) => {
      const bot = bots.find((item) => item.id === id);
      if (bot?.agentId !== agentId) return false;
      bot.unread = { id: randomUUID(), failed };
      return true;
    }),
    markViewed: (id: string, agentId: string, resultId: string) => mutate((bots) => {
      const bot = find(bots, id);
      if (bot.agentId !== agentId || bot.unread?.id !== resultId) return false;
      delete bot.unread;
      return true;
    }),
    memory: (id: string, input: { id?: string; text?: string; revision?: number }, source: Memory["source"] = "user") => mutate((bots) => {
      const bot = find(bots, id);
      const existing = input.id && bot.memories.findIndex((item) => item.id === input.id);
      if (input.id && existing === -1) throw new Error("MEMORY_NOT_FOUND");
      const previous = typeof existing === "number" ? bot.memories[existing] : undefined;
      if (previous && previous.revision !== input.revision) throw new Error("MEMORY_CONFLICT");
      if (input.text === undefined) {
        if (typeof existing === "number") bot.memories.splice(existing, 1);
      } else {
        const entry = { id: input.id ?? randomUUID(), text: input.text, source, updated: new Date().toISOString(), revision: (previous?.revision ?? 0) + 1 };
        if (typeof existing === "number") bot.memories.splice(existing, 1);
        bot.memories.unshift(entry);
      }
      return bot.memories;
    }),
  };
}
