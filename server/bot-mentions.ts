import { constants } from "node:fs";
import { lstat, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Assistant, createStore } from "./store";
import { isWindowsDeviceName } from "./windows-filenames.ts";

type MentionStore = Pick<ReturnType<typeof createStore>, "workspace" | "list">;
type Mention = { file: string; botId: string };

async function existing(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

async function owns(path: string, id: string) {
  const stat = await existing(path);
  if (!stat?.isFile() || stat.size !== Buffer.byteLength(id) + 1) return false;
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT" && error.code !== "ELOOP") throw error;
    });
  if (!file) return false;
  try {
    const current = await file.stat();
    return current.isFile() && current.ino === stat.ino && current.dev === stat.dev &&
      (await file.readFile("utf8")) === id + "\n";
  } finally {
    await file.close();
  }
}

function filename(name: string, id: string, suffix: number) {
  const end = `${suffix ? "-" + id : ""}${suffix > 1 ? "-" + suffix : ""}.bot`;
  const sanitized = name.normalize("NFC").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_");
  let stem = isWindowsDeviceName(sanitized + end) ? "_" : "";
  let size = Buffer.byteLength(stem + end);
  for (const character of sanitized) {
    size += Buffer.byteLength(character);
    if (size > 255) break;
    stem += character;
  }
  return stem + end;
}

async function workspaceExists(cwd: string) {
  return (await existing(dirname(cwd)))?.isDirectory() && (await existing(cwd))?.isDirectory();
}

async function readManifest(cwd: string): Promise<Mention[]> {
  const path = join(dirname(cwd), "bot-mentions.json");
  const stat = await existing(path);
  if (!stat?.isFile()) return [];
  const entries: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!Array.isArray(entries)) return [];
  return entries.filter((entry): entry is Mention => typeof entry?.file === "string" &&
    basename(entry.file) === entry.file && /\.(?:bot|md)$/.test(entry.file) &&
    !(process.platform === "win32" && isWindowsDeviceName(entry.file)) &&
    typeof entry.botId === "string" && /^(?:primary|[0-9a-f-]{36})$/.test(entry.botId));
}

async function writeManifest(cwd: string, entries: Mention[]) {
  const path = join(dirname(cwd), "bot-mentions.json");
  const draft = path + "." + process.pid + ".tmp";
  await writeFile(draft, JSON.stringify(entries), { mode: 0o600 });
  await rename(draft, path);
}

export async function syncMentions(workspace: (id: string) => string, bots: Assistant[], removed?: string) {
  for (const owner of removed ? [...bots.map(({ id }) => id), removed] : bots.map(({ id }) => id)) {
    const cwd = workspace(owner);
    if (!await workspaceExists(cwd)) continue;
    const saved = await readManifest(cwd);
    let entries = [...saved];
    const retained = new Set<string>();
    for (const bot of bots) {
      if (owner === bot.id || owner === removed) continue;
      let suffix = 0;
      for (;;) {
        const file = filename(bot.name, bot.id, suffix++);
        if (retained.has(file)) continue;
        const path = join(cwd, file);
        if (entries.some((entry) => entry.file === file && entry.botId === bot.id) && await owns(path, bot.id)) {
          retained.add(file);
          break;
        }
        if (await existing(path)) continue;
        // Reserve before writing so a restart can recognize a file created before the final manifest update.
        entries = [...entries.filter((entry) => entry.file !== file), { file, botId: bot.id }];
        await writeManifest(cwd, entries);
        try {
          await writeFile(path, bot.id + "\n", { flag: "wx", mode: 0o600 });
          retained.add(file);
          break;
        } catch (error) {
          entries = entries.filter((entry) => entry.file !== file);
          await writeManifest(cwd, entries);
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      }
    }
    for (const { file, botId } of saved) {
      if (!retained.has(file) && await owns(join(cwd, file), botId)) {
        await unlink(join(cwd, file)).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        });
      }
    }
    const current = entries.filter(({ file }) => retained.has(file));
    if (JSON.stringify(current) !== JSON.stringify(entries)) await writeManifest(cwd, current);
  }
}

export async function resolveMention(store: MentionStore, owner: string, name: string, expectedId?: string) {
  const bots = await store.list();
  const matches = bots.filter((bot) => bot.name.normalize("NFC") === name.normalize("NFC") &&
    (expectedId === undefined || bot.id === expectedId));
  if (matches.length > 1) throw new Error("BOT_DELEGATION_AMBIGUOUS_TARGET");
  const [target] = matches;
  if (!target) throw new Error("BOT_DELEGATION_TARGET_NOT_FOUND");
  if (target.id === owner) throw new Error("BOT_DELEGATION_SELF");
  const cwd = store.workspace(owner);
  if (!await workspaceExists(cwd)) throw new Error("BOT_DELEGATION_TARGET_NOT_FOUND");
  const entries = await readManifest(cwd);
  const entry = entries.find(({ file, botId }) => {
    if (botId !== target.id) return false;
    const suffix = file.match(/-(\d+)\.bot$/)?.[1];
    return file === filename(target.name, target.id, 0) || file === filename(target.name, target.id, 1) ||
      (suffix && file === filename(target.name, target.id, Number(suffix)));
  });
  if (!entry || !(await owns(join(cwd, entry.file), target.id))) throw new Error("BOT_DELEGATION_TARGET_NOT_FOUND");
  return target;
}
