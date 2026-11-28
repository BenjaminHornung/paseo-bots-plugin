import { strict as assert } from "node:assert";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("initializes one protected assistant and persists its edited name", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "paseo-bots-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createStore } = await import("../server/store.ts");
  const store = createStore(root);
  const [primary] = await store.list();
  assert.equal(primary.name, "Ally");
  assert.equal(primary.portrait, "square");
  assert.equal(primary.color, "#89D3AE");
  assert.equal(primary.primary, true);
  await store.update(primary.id, { name: "小爱" });
  await assert.rejects(store.remove(primary.id), /PRIMARY_ASSISTANT/);
  assert.deepEqual((await createStore(root).list()).map((bot) => bot.name), ["小爱"]);
});

test("serializes creation and keeps memory scoped to its assistant", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "paseo-bots-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createStore } = await import("../server/store.ts");
  const store = createStore(root);
  const [first, second] = await Promise.all([store.create({ name: "周报" }), store.create({ name: "研究" })]);
  await store.memory(first.id, { text: "周报使用中文" });
  assert.equal((await store.get(first.id)).memories[0].text, "周报使用中文");
  assert.equal((await store.get(second.id)).memories.length, 0);
  assert.equal((await store.list()).length, 3);
});

test("a stale edit cannot overwrite a newer memory", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "paseo-bots-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createStore } = await import("../server/store.ts");
  const store = createStore(root);
  const { id: botId } = (await store.list())[0];
  const [initial] = await store.memory(botId, { text: "First" });
  await store.memory(botId, { id: initial.id, revision: initial.revision, text: "Newer" }, "bot");
  await assert.rejects(store.memory(botId, { id: initial.id, revision: initial.revision, text: "Stale" }), /MEMORY_CONFLICT/);
  assert.equal((await store.get(botId)).memories[0].text, "Newer");
});

test("keeps a completed turn unread until that result is viewed", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "paseo-bots-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createStore } = await import("../server/store.ts");
  const store = createStore(root);
  await store.bind("primary", "chat");
  await store.recordResult("primary", "chat", false);
  const { unread: first } = await createStore(root).get("primary");
  assert.ok(first);
  await store.recordResult("primary", "chat", true);
  const file = join(root, "assistants.json");
  const current = await stat(file);
  assert.equal(await store.markViewed("primary", "chat", first.id), false);
  assert.equal((await stat(file)).ino, current.ino);
  const { unread: latest } = await store.get("primary");
  assert.ok(latest?.failed);
  await store.markViewed("primary", "chat", latest.id);
  assert.equal((await store.get("primary")).unread, undefined);
  await store.bind("primary", "new-chat");
  await store.recordResult("primary", "chat", false);
  assert.equal((await store.get("primary")).unread, undefined);
});
