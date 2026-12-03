import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createStore } from "../server/store.ts";
import { resolveMention } from "../server/bot-mentions.ts";

test("Bot names that are Windows device names have usable mention files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "bot-mentions-device-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createStore(root);
  const cwd = store.workspace("primary");
  await mkdir(cwd, { recursive: true });
  for (const name of ["NUL", "Con.notes", "LPT¹"]) {
    const bot = await store.create({ name });
    assert.equal(await readFile(join(cwd, `_${name}.bot`), "utf8"), bot.id + "\n");
    assert.equal((await resolveMention(store, "primary", name)).id, bot.id);
  }
});

test("Bot names follow profile changes and preserve user files and links", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "bot-mentions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createStore(root);
  const cwd = store.workspace("primary");
  await mkdir(cwd, { recursive: true });
  await writeFile(join(cwd, "研究助手.bot"), "my notes");
  await symlink("研究助手.bot", join(cwd, "审阅助手.bot"));
  const bot = await store.create({ name: "研究助手" });
  const fallback = `研究助手-${bot.id}.bot`;
  assert.equal(await readFile(join(cwd, fallback), "utf8"), bot.id + "\n");
  assert.equal((await resolveMention(store, "primary", "研究助手")).id, bot.id);
  await store.update(bot.id, { name: "审阅助手" });
  await assert.rejects(resolveMention(store, "primary", "研究助手"), /BOT_DELEGATION_TARGET_NOT_FOUND/);
  const renamed = `审阅助手-${bot.id}.bot`;
  assert.equal(await readFile(join(cwd, renamed), "utf8"), bot.id + "\n");
  await writeFile(join(cwd, renamed), "edited by user");
  await store.remove(bot.id);
  assert.deepEqual((await readdir(cwd)).sort(), ["审阅助手.bot", renamed, "研究助手.bot"].sort());
  assert.equal(await readFile(join(cwd, "审阅助手.bot"), "utf8"), "my notes");
  assert.equal(await readFile(join(cwd, renamed), "utf8"), "edited by user");
});

test("upgrading replaces plugin-owned Markdown mentions with .bot mentions", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "bot-mentions-upgrade-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createStore(root);
  const target = await store.create({ name: "小爱同学" });
  const edited = await store.create({ name: "研究助手" });
  const cwd = store.workspace("primary");
  await mkdir(cwd, { recursive: true });
  await writeFile(join(cwd, "小爱同学.md"), target.id + "\n");
  await writeFile(join(cwd, "研究助手.md"), "my notes");
  await writeFile(join(cwd, "..", "bot-mentions.json"), JSON.stringify([
    { file: "小爱同学.md", botId: target.id },
    { file: "研究助手.md", botId: edited.id },
  ]));

  await store.syncMentions();
  assert.deepEqual((await readdir(cwd)).sort(), ["小爱同学.bot", "研究助手.bot", "研究助手.md"].sort());
  assert.equal(await readFile(join(cwd, "小爱同学.bot"), "utf8"), target.id + "\n");
  assert.equal(await readFile(join(cwd, "研究助手.md"), "utf8"), "my notes");
  assert.equal((await resolveMention(store, "primary", "小爱同学")).id, target.id);
});
