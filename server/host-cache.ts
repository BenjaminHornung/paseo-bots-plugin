import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Bot } from "../shared/bots";
import { createSerialQueue } from "./serial-queue.ts";

export type HostCacheEntry = { bots: Bot[]; at: number };

export function createHostCache(root: string) {
  const file = join(root, "host-bots-cache.json");
  const serialized = createSerialQueue();
  async function save(entries: Record<string, HostCacheEntry>) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const draft = file + ".tmp";
    await writeFile(draft, JSON.stringify(entries, null, 2), { mode: 0o600 });
    await rename(draft, file);
  }
  async function read(): Promise<Record<string, HostCacheEntry>> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Record<string, HostCacheEntry>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return {};
    }
  }
  return {
    put: (hostId: string, bots: Bot[]) => serialized(async () => {
      const entries = await read();
      const preview = bots.map((bot) => ({ ...bot, role: "", running: false, waiting: false }));
      if (JSON.stringify(entries[hostId]?.bots) === JSON.stringify(preview)) return;
      entries[hostId] = { bots: preview, at: Date.now() };
      await save(entries);
    }),
    get: (hostId: string) => serialized(async () => (await read())[hostId]),
  };
}
