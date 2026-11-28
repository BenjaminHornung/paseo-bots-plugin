import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { test } from "node:test";

test("only the Bot's bound or pending Agent receives its prompt and tools", async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "paseo-bot-scope-")));
  const previousHome = process.env.PASEO_HOME;
  process.env.PASEO_HOME = home;
  t.after(async () => {
    if (previousHome === undefined) delete process.env.PASEO_HOME;
    else process.env.PASEO_HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  });
  const repo = new URL("../", import.meta.url).href;
  const loader = registerHooks({ resolve(specifier, context, nextResolve) {
    return nextResolve(context.parentURL?.startsWith(repo) && !context.parentURL.includes("/node_modules/") &&
      specifier.startsWith(".") && !extname(specifier) ? specifier + ".ts" : specifier, context);
  } });
  let contribute;
  try {
    ({ default: contribute } = await import("../index.server.ts"));
  } finally {
    loader.deregister();
  }
  const hooks = new Map();
  const handlers = new Map();
  t.after(contribute({
    addHook: (name, handler) => hooks.set(name, handler),
    handle: ({ name }, handler) => handlers.set(name, handler),
  }));
  const root = join(home, "plugin-data", "personal-assistants", "bots");
  const cwd = join(root, "primary", "workspace");
  const metadata = { "personal-assistants.bot-id": "primary" };
  const open = hooks.get("agent.open.before");
  function request(agentId, tags = metadata) {
    return { agentId, cwd, metadata: tags, purpose: "interactive", labels: {}, tools: [] };
  }
  let opened;
  const workspace = { agents: { async create({ agentId, metadata }) {
    const extra = request("extra");
    await open({ request: extra });
    assert.equal(extra.tools.length, 0);
    assert.equal(extra.appendSystemPrompt, undefined);
    opened = request(agentId, metadata);
    await open({ request: opened });
    return { id: agentId, address: { serverId: "host" } };
  } } };
  const paseo = {
    providers: {
      listModels: async () => ({ models: [{ id: "model" }] }),
    },
    projects: { list: async () => ({ projects: [{ projectId: "project", projectRootPath: root }] }) },
    workspaces: { create: async () => workspace },
  };

  const beforeBinding = request("extra");
  await open({ request: beforeBinding });
  assert.equal(beforeBinding.tools.length, 0);
  assert.equal(beforeBinding.appendSystemPrompt, undefined);
  const rpc = handlers.get("assistants");
  assert.ok((await rpc({ op: "open", id: "primary" }, { paseo })).agent.id);
  assert.ok(opened.tools.some(({ name }) => name === "bot_memory"));

  for (const extra of [request("extra"), request("ordinary", {})]) {
    await open({ request: extra });
    assert.deepEqual(extra.tools, []);
    assert.equal(extra.appendSystemPrompt, undefined);
  }
  const reopened = request(opened.agentId);
  await open({ request: reopened });
  assert.ok(reopened.tools.some(({ name }) => name === "bot_skills"));
  assert.ok(reopened.appendSystemPrompt?.length);

  await t.test("closing a session clears both kinds of running indicators", async () => {
    const agent = { id: opened.agentId, background: true, metadata };
    const start = hooks.get("agent.turn.before");
    await start({ agent, turnId: "background-turn" });
    await start({ agent: { ...agent, metadata: { ...metadata,
      "personal-assistants.schedule-run": { botId: "primary", runId: "schedule-run" },
    } }, turnId: "scheduled-turn" });
    assert.equal((await rpc({ op: "list" }, { paseo })).bots[0].running, true);
    await hooks.get("agent.close.after")({ agent });
    assert.equal((await rpc({ op: "list" }, { paseo })).bots[0].running, false);
  });
});
