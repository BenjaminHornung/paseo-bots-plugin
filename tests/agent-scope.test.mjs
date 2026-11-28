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
  const transport = new Map([
    ["node:child_process", 'export function execFile(_command, _args, _options, callback) { callback(null, { stdout: JSON.stringify({ listen: "127.0.0.1:6767" }) }); }'],
    ["@getpaseo/client/node", "export const createHostClient = () => globalThis.assistantTestDaemon;"],
  ]);
  t.after(() => { delete globalThis.assistantTestDaemon; });
  const loader = registerHooks({ resolve(specifier, context, nextResolve) {
    const mock = context.parentURL === repo + "server/schedules.ts" && transport.get(specifier);
    if (mock) return nextResolve("data:text/javascript," + encodeURIComponent(mock), context);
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
  let savedSettings = {};
  t.after(contribute({
    addHook: (name, handler) => hooks.set(name, handler),
    handle: ({ name }, handler) => handlers.set(name, handler),
    registerSettings: ({ schema }) => ({
      read: async () => ({ status: "ready", revision: "current", values: schema.parse(savedSettings) }),
    }),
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
      listAvailable: async () => ({ providers: [{ available: true, provider: "test" }] }),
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
  assert.ok(reopened.tools.some(({ name }) => name === "bot_read_skill"));
  assert.ok(reopened.appendSystemPrompt?.length);

  await t.test("Skill changes apply by default and require confirmation after enabling approval", async () => {
    const agent = { id: reopened.agentId, cwd, metadata, workspaceId: "workspace" };
    const call = (name, input) => reopened.tools.find((tool) => tool.name === name).execute(input, { agent, paseo });
    const skills = (change) => call("bot_skills", { change });
    const review = (op, id) => handlers.get("assistant-reviews")({
      op, id, botId: "primary", agentId: agent.id,
    }, { paseo });
    paseo.agents = { ref: () => ({ timeline: { append: async () => {} } }) };

    const memory = await call("bot_memory", { text: "Use a concise summary." });
    assert.equal(memory.structuredContent.memories[0].text, "Use a concise summary.");
    const skill = { id: "report", description: "Summarize releases", body: "Include blockers." };
    assert.equal((await skills({ action: "create", ...skill })).structuredContent.status, "applied");
    assert.equal((await skills({ action: "list" })).structuredContent.skills[0].id, skill.id);
    assert.deepEqual((await review("list")).drafts, []);

    savedSettings = { approveSkillChanges: true };
    skill.id = "release-notes";
    const created = (await skills({ action: "create", ...skill })).structuredContent;
    assert.equal(created.status, "pending_user_confirmation");
    assert.ok(!(await skills({ action: "list" })).structuredContent.skills.some(({ id }) => id === skill.id));
    assert.equal((await review("confirm", created.draftId)).error, undefined);

    const toggle = (await skills({ action: "toggle", id: skill.id, enabled: false })).structuredContent;
    assert.equal(toggle.status, "pending_user_confirmation");
    const pending = (await skills({ action: "list" })).structuredContent;
    assert.equal(pending.skills.find(({ id }) => id === skill.id).enabled, true);
    assert.ok(pending.pendingDrafts.some((draft) => draft.id === toggle.draftId));
    assert.equal((await review("discard", toggle.draftId)).error, undefined);
    const afterDiscard = (await skills({ action: "list" })).structuredContent;
    assert.equal(afterDiscard.skills.find(({ id }) => id === skill.id).enabled, true);
    assert.deepEqual(afterDiscard.pendingDrafts, []);
    assert.ok(afterDiscard.discardedDrafts.some((draft) => draft.id === toggle.draftId));

    const deleted = (await skills({ action: "delete", id: skill.id })).structuredContent;
    assert.equal(deleted.status, "pending_user_confirmation");
    assert.equal((await review("confirm", deleted.draftId)).error, undefined);
    assert.equal((await review("confirm", deleted.draftId)).error, "REVIEW_NOT_FOUND");
    assert.deepEqual((await skills({ action: "list" })).structuredContent.skills.map(({ id }) => id), ["report"]);
  });

  await t.test("Schedule changes require approval by default and apply after turning it off", async () => {
    const records = [];
    globalThis.assistantTestDaemon = {
      connect: async () => {}, close: async () => {},
      listProviderModes: async () => ({ modes: [{ id: "yolo" }] }),
      scheduleList: async () => ({ schedules: records }),
      scheduleCreate: async (input) => {
        const schedule = { ...input, id: "weekly-job", status: "active" };
        records.push(schedule);
        return { schedule };
      },
    };
    const agent = { id: reopened.agentId, cwd, metadata, workspaceId: "workspace" };
    const tasks = (change) => reopened.tools.find(({ name }) => name === "bot_tasks").execute({ change }, { agent, paseo });
    const request = { action: "save", name: "Weekly summary", prompt: "Summarize releases", cron: "0 9 * * 1",
      timezone: "UTC", agent: { provider: "test" } };
    const proposed = (await tasks(request)).structuredContent;
    assert.equal(proposed.status, "pending_user_confirmation");
    assert.deepEqual(records, []);

    savedSettings = { ...savedSettings, approveTaskChanges: false };
    const applied = (await tasks({ ...request, name: "Direct schedule" })).structuredContent;
    assert.equal(applied.status, "applied");
    assert.equal(records[0].name, "Direct schedule");
    assert.equal(records[0].target.type, "new-agent");
    const pending = await handlers.get("assistant-reviews")({ op: "list", botId: "primary", agentId: agent.id }, { paseo });
    assert.deepEqual(pending.drafts.map(({ id }) => id), [proposed.draftId]);
  });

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
