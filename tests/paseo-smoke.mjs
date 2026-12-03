import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { readFile, access, realpath } from "node:fs/promises";
import { join } from "node:path";
import { createPaseoApi } from "@getpaseo/client";
import { createHostClient } from "@getpaseo/client/node";
import { execCommand } from "@getpaseo/plugin/server";

const daemonStatus = async (...args) =>
  JSON.parse((await execCommand("paseo", ["daemon", "status", ...args, "--json"])).stdout);
const { listen, home } = await daemonStatus();
const client = createHostClient(listen, {
  clientId: randomUUID(), clientType: "cli", reconnect: { enabled: false },
  localCredential: async () => (await readFile(join(home, "local-credential"), "utf8")).trim(),
});
const call = (input) => client.invokePluginRpc("personal-assistants", "assistants", input);
const review = (input) => client.invokePluginRpc("personal-assistants", "assistant-reviews", input);
const rpc = async (input) => {
  const result = await call(input);
  assert.equal(result.error, undefined, JSON.stringify(input));
  return result;
};
const cleanup = [];
const tag = "PASEO_TEST_" + randomUUID().slice(0, 8);
async function smokeDelegation(paseo) {
  const provider = "codex";
  const { agentOptions } = await rpc({ op: "agent-options", config: { provider } });
  const models = agentOptions.models.filter((item) => item.thinkingOptions?.some(({ id }) => id === "low"));
  assert.ok(models.length > 1, "two Codex models are required for delegation smoke");
  const modeId = agentOptions.modes.find(({ id }) => id === "auto")?.id;
  assert.ok(modeId, "Codex default permission mode is required for delegation smoke");
  const cfgA = { provider, model: models[1].id, thinkingOptionId: "low", modeId };
  const cfgB = { provider, model: models[0].id, thinkingOptionId: "low", modeId };
  const { bot: a } = await rpc({ op: "create", profile: { name: "研究助手", delegationNote: "Summarizes research.", agentConfig: cfgA,
    role: "Your role token is REVERSE_" + tag + ". When you start a task successfully, acknowledge briefly and end your current turn." } });
  cleanup.push(a.id);
  const sourceA = paseo.agents.ref((await rpc({ op: "open", id: a.id })).agent.id);
  const { bot: b } = await rpc({ op: "create", profile: { name: "审阅助手", agentConfig: cfgB,
    role: "Your role token is ROLE_" + tag + ". When you start a task successfully, acknowledge briefly and end your current turn." } });
  cleanup.push(b.id);
  const sourceB = paseo.agents.ref((await rpc({ op: "open", id: b.id })).agent.id);
  const root = await realpath(join(home, "plugin-data", "personal-assistants"));
  const cwd = (bot) => join(root, "bots", bot.id, "workspace");
  const mention = (owner, name) => join(cwd(owner), name + ".bot");
  assert.equal(await readFile(mention(a, b.name), "utf8"), b.id + "\n");
  assert.equal(await readFile(mention(b, a.name), "utf8"), a.id + "\n");
  await rpc({ op: "update", id: b.id, profile: { name: "协作助手" } });
  await assert.rejects(access(mention(a, b.name)), { code: "ENOENT" });
  b.name = "协作助手";
  assert.equal(await readFile(mention(a, b.name), "utf8"), b.id + "\n");
  await rpc({ op: "memory", id: b.id, change: { action: "save", pinned: true, l2: "Memory token MEM_" + tag } });
  await rpc({ op: "skills", id: b.id, change: { action: "create", id: "delegation-proof",
    description: "Get the fixture token for the delegation smoke test.", body: "The fixture token is SKILL_" + tag } });
  const modelOf = async (handle) => (await handle.refresh()).agent.model;
  assert.equal(await modelOf(sourceA), cfgA.model);
  assert.equal(await modelOf(sourceB), cfgB.model);

  async function allowFixtureTools(handle, agent) {
    for (const permission of agent.pendingPermissions ?? []) {
      const { name, kind, description } = permission;
      const allowed = kind === "tool" && /bot_(delegate|delegation_status|list|mem_ls|read_skill)/.test(name + " " + (description ?? ""));
      await handle.respondToPermission({ requestId: permission.id, response: { behavior: allowed ? "allow" : "deny" } });
    }
  }

  async function timeline(handle) {
    return (await handle.timeline.refetch({ direction: "tail", limit: 100, projection: "canonical" })).entries.map(({ item }) => item);
  }

  async function delegated(source, target, config, prompt, tokens) {
    await source.send(prompt);
    const deadline = Date.now() + 90_000;
    let childId;
    while (Date.now() < deadline) {
      const snapshot = (await source.refresh()).agent;
      await allowFixtureTools(source, snapshot);
      const entries = await timeline(source);
      const started = entries.find((item) => item.type === "tool_call" && item.name.endsWith("bot_delegate") &&
        item.detail?.output?.structuredContent?.agentId);
      childId ??= started?.detail.output.structuredContent.agentId;
      if (!childId && snapshot.status === "idle" && entries.some((item) => item.type === "assistant_message")) {
        assert.fail("No delegation started: " + JSON.stringify(entries.filter((item) => item.type === "assistant_message")));
      }
      const report = childId && entries.find((item) => item.agentMessage?.sender.id === childId &&
        tokens.every((token) => item.agentMessage.text.includes(token)));
      if (childId) {
        const task = paseo.agents.ref(childId);
        const child = (await task.refresh()).agent;
        await allowFixtureTools(task, child);
        if (report) {
          assert.equal(child.parentAgentId ?? child.labels?.["paseo.parent-agent-id"], source.id);
          assert.equal(child.cwd, cwd(target));
          assert.notEqual(child.background, true);
          assert.equal(child.model, config.model);
          assert.equal(child.thinkingOptionId, config.thinkingOptionId);
          assert.equal(child.metadata["personal-assistants.delegated-bot-id"], target.id);
          return child;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    assert.fail("No report with the expected result in the originating conversation (child " + childId + "): " +
      JSON.stringify((await timeline(source)).flatMap((item) => item.type === "assistant_message" ? [item.text] : item.agentMessage ? [item.agentMessage] : [])));
  }

  const prompt = "@" + b.name + " 请回复你的角色口令、置顶记忆口令和 delegation-proof 私有 Skill 里的口令。";
  const childB = await delegated(sourceA, b, cfgB, prompt, ["ROLE_" + tag, "MEM_" + tag, "SKILL_" + tag]);
  assert.ok(!(await timeline(sourceA)).some((item) => item.type === "tool_call" && item.name.endsWith("bot_list") && item.detail?.input?.scope === "delegation"),
    "explicit @ bypasses candidate discovery");
  assert.ok(!(await timeline(sourceB)).some((item) => item.agentMessage?.sender.id === childB.id));
  const reverseToken = "REVERSE_" + tag;
  const childA = await delegated(sourceB, a, cfgA, "@" + a.name + " 请查询并回复你的角色口令。", [reverseToken]);
  assert.notEqual(childA.id, sourceA.id);
  assert.ok(!(await timeline(sourceA)).some((item) => item.agentMessage?.sender.id === childA.id));
  console.log("PASS 中文名称正反向 @、目标模型与角色/记忆/Skill、独立原生子会话与原会话正文");

  const schedule = { name: "Delegation config smoke", prompt: "Reply in one line.", cron: "45 5 * * 1", timezone: "Asia/Shanghai" };
  const override = { provider, model: cfgA.model, thinkingOptionId: "low", modeId };
  const { tasks } = await rpc({ op: "tasks", id: b.id, change: { action: "save", ...schedule, agent: override } });
  const task = tasks.find((item) => item.name === schedule.name);
  assert.deepEqual(task.agent, override);
  await rpc({ op: "update", id: b.id, profile: { agentConfig: { ...cfgB, thinkingOptionId: "medium" } } });
  const saved = (await client.scheduleInspect({ id: task.id })).schedule.target.config;
  assert.equal(saved.model, override.model);
  assert.equal(saved.thinkingOptionId, override.thinkingOptionId);
  assert.equal(saved.modeId, override.modeId);
  await rpc({ op: "delete", id: b.id });
  cleanup.splice(cleanup.indexOf(b.id), 1);
  await assert.rejects(access(mention(a, b.name)), { code: "ENOENT" });
  console.log("PASS 名称文件新增、改名、删除及定时任务独立覆盖");
}

async function smokeRemoteMentions(peerHome) {
  const host = await daemonStatus("--home", peerHome);
  const peer = createHostClient(host.listen, {
    clientId: randomUUID(), clientType: "cli", reconnect: { enabled: false },
    localCredential: async () => (await readFile(join(peerHome, "local-credential"), "utf8")).trim(),
  });
  const remoteIds = [];
  try {
    await peer.connect();
    const remote = (input) => peer.invokePluginRpc("personal-assistants", "assistants", input);
    const hostId = (await createPaseoApi(peer).hosts.list()).self.serverId;
    const { bot: local } = await rpc({ op: "create", profile: { name: tag + " local" } });
    cleanup.push(local.id);
    await rpc({ op: "open", id: local.id });
    const { bot: observer } = await remote({ op: "create", profile: { name: tag + " observer" } });
    remoteIds.push(observer.id);
    assert.ok((await remote({ op: "open", id: observer.id })).agent.id);
    const files = (ownerHome, id, name) => join(ownerHome, "plugin-data", "personal-assistants", "bots", id, "workspace", name + ".bot");
    const name = tag + " peer";
    const { bot: target } = await rpc({ op: "create", hostId, profile: { name } });
    remoteIds.push(target.id);
    assert.equal(await readFile(files(peerHome, observer.id, name), "utf8"), target.id + "\n");
    await assert.rejects(access(files(home, local.id, name)), { code: "ENOENT" });
    assert.ok(!(await rpc({ op: "list", local: true })).bots.some(({ id }) => id === target.id));
    const catalog = await rpc({ op: "agent-options", hostId, id: target.id });
    assert.ok(catalog.agentOptions.providers.length);
    const renamed = name + " renamed";
    await rpc({ op: "update", hostId, id: target.id, profile: { name: renamed } });
    await assert.rejects(access(files(peerHome, observer.id, name)), { code: "ENOENT" });
    assert.equal(await readFile(files(peerHome, observer.id, renamed), "utf8"), target.id + "\n");
    await assert.rejects(access(files(home, local.id, renamed)), { code: "ENOENT" });
    await rpc({ op: "delete", hostId, id: target.id });
    remoteIds.pop();
    await assert.rejects(access(files(peerHome, observer.id, renamed)), { code: "ENOENT" });
    console.log("PASS 经真实 RPC 同步远端名称文件并查询远端能力，发起主机没有生成远端 Bot 的文件");
  } finally {
    for (const id of remoteIds.reverse()) await peer.invokePluginRpc("personal-assistants", "assistants", { op: "delete", id });
    await peer.close();
  }
}

try {
  await client.connect();
  if (process.argv.includes("--delegation")) {
    await smokeDelegation(createPaseoApi(client));
  } else if (process.env.PASEO_BOTS_PEER_HOME) {
    await smokeRemoteMentions(process.env.PASEO_BOTS_PEER_HOME);
  } else await smokeBasics();
} finally {
  try {
    for (const id of cleanup.reverse()) await rpc({ op: "delete", id });
  } finally {
    await client.close();
  }
}

async function smokeBasics() {
  const { bot } = await rpc({ op: "create", profile: { name: tag, role: "This is an integration test, only do the explicit requested actions." } });
  cleanup.push(bot.id);
  const { bot: other } = await rpc({ op: "create", profile: { name: tag + " isolation" } });
  cleanup.push(other.id);
  const { bot: renamed } = await rpc({ op: "update", id: bot.id, profile: { name: tag + " renamed" } });
  assert.equal(renamed.name, tag + " renamed");
  const { memories } = await rpc({ op: "memory", id: bot.id, change: { action: "save", category: "facts", l2: tag } });
  assert.equal(memories[0].l2, tag);
  assert.ok(!(await rpc({ op: "get", id: other.id })).memories.some((memory) => memory.l2 === tag));
  const skill = await rpc({ op: "skills", id: bot.id, change: {
    action: "create", id: "verify-local", description: "Test private skill", body: "Say verified.",
  } });
  assert.equal(skill.skills[0].id, "verify-local");
  assert.ok(!(await rpc({ op: "skills", id: other.id, change: { action: "list" } })).skills.some((item) => item.id === "verify-local"));
  console.log("PASS 改名、记忆与专属 Skills 隔离");

  let { agent } = await rpc({ op: "open", id: bot.id });
  assert.ok(agent.id && agent.hostId);
  assert.equal((await rpc({ op: "open", id: bot.id })).agent.id, agent.id);
  const paseo = createPaseoApi(client);
  const snapshot = (await paseo.agents.ref(agent.id).refresh())?.agent;
  assert.ok(snapshot?.workspaceId);
  assert.notEqual(snapshot.background, true, "the native Schedules page must be able to resolve the Bot chat");
  const workspace = await paseo.workspaces.ref(snapshot.workspaceId).refresh();
  assert.equal(workspace?.background, true);
  assert.equal(workspace?.title, "Bot");
  assert.ok(workspace?.projectRootPath);
  assert.equal(await realpath(workspace.projectRootPath), await realpath(join(home, "plugin-data", "personal-assistants", "bots")));
  const visibleWorkspaces = await paseo.workspaces.list({ page: { limit: 200 } });
  assert.ok(!visibleWorkspaces.entries.some((workspace) => workspace.id === snapshot.workspaceId));

  const providerModels = (await paseo.providers.listModels(snapshot.provider, { cwd: snapshot.cwd }))
    .models?.filter((item) => item.isSelectable !== false) ?? [];
  const altModel = providerModels.find((item) => item.id !== snapshot.model);
  const tabConfig = {
    provider: altModel ? `${snapshot.provider}/${altModel.id}`
      : snapshot.model ? `${snapshot.provider}/${snapshot.model}` : snapshot.provider,
  };
  const tabHandle = await paseo.workspaces.ref(snapshot.workspaceId).agents.create({ config: tabConfig });
  const tabSnapshot = (await tabHandle.refresh())?.agent;
  assert.equal(tabSnapshot?.metadata?.["personal-assistants.bot-id"], bot.id);

  await paseo.agents.ref(agent.id).archive();
  agent = (await rpc({ op: "open", id: bot.id })).agent;
  assert.equal(agent.id, tabHandle.id, "open must reuse an active tab in the background workspace");

  if (altModel) {
    await paseo.agents.ref(agent.id).archive();
    agent = (await rpc({ op: "open", id: bot.id })).agent;
    assert.notEqual(agent.id, tabHandle.id);
    const replacementSnapshot = (await paseo.agents.ref(agent.id).refresh())?.agent;
    assert.equal(replacementSnapshot?.provider, snapshot.provider);
    assert.equal(replacementSnapshot?.model, altModel.id, "replacement session must keep the previous model");
  }

  console.log("PASS 原生 Agent 创建、同工作区新标签页复用、模型继承及重复打开");

  const scheduledAgent = { provider: "codex", modeId: "auto" };
  if (process.argv.includes("--conversation")) {
    const handle = createPaseoApi(client).agents.ref(agent.id);
    const childName = tag + "_CHILD";
    const jobName = tag + "_CHAT_TASK";
    async function runTools(prompt, expected) {
      let result = await handle.run(prompt, { timeoutMs: 120_000 });
      for (let count = 0; result.status === "permission" && count < 8; count++) {
        const pending = result.final?.pendingPermissions ?? [];
        assert.ok(pending.length > 0 && pending.every((permission) =>
          permission.kind === "tool" && (expected.test(permission.name) ||
            (permission.metadata?.serverName === "paseo" && expected.test(permission.description ?? "")))),
        "Unexpected test permission: " + JSON.stringify(pending.map(({ name, kind, title, description }) => ({ name, kind, title, description }))));
        for (const request of pending) {
          await handle.respondToPermission({ requestId: request.id, response: { behavior: "allow" } });
        }
        result = await handle.waitForFinish(120_000);
      }
      assert.equal(result.status, "idle", result.error ?? undefined);
    }
    let child;
    try {
      await runTools(
        "Use the exact tools bot_create, bot_mem_upsert, bot_skills and bot_tasks to perform all four operations now. Only use those four tools: " +
        "1. Propose a new bot with the exact name " + childName + ' and exact role "Collect reports.". Set its color to #7FB8E4. ' +
        "2. Remember the exact fact " + tag + "_CHAT_MEMORY under category facts. " +
        "3. Propose a private skill named conversation-proof with the description Save integration evidence and body Record verified results. " +
        "4. Propose a heartbeat named " + jobName + " every Monday at 09:00 Asia/Shanghai to summarize the past week. " +
        "I choose Codex with agent.modeId auto for this schedule. " +
        "Do not use the built-in create_heartbeat tool. No shell, files, or CLI. Reply when done.",
        /bot_(create|mem_upsert|skills|tasks)/,
      );
      const scope = { botId: bot.id, agentId: agent.id };
      const { drafts } = await review({ ...scope, op: "list" });
      const botDraft = drafts.find((draft) => draft.kind === "bot.create" && draft.after.name === childName);
      const skillDraft = drafts.find((draft) => draft.kind === "skill.create" && draft.skill === "conversation-proof");
      const taskDraft = drafts.find((draft) => draft.kind === "task.change" && draft.after?.name === jobName);
      assert.ok(botDraft && skillDraft && taskDraft, "chat tools should propose Bot, Skill, and schedule drafts");
      assert.deepEqual(taskDraft.after.agent, scheduledAgent);
      assert.ok(!(await rpc({ op: "tasks", id: bot.id, change: { action: "list" } })).tasks.some((item) => item.name === jobName));
      assert.equal(botDraft.after.color.toUpperCase(), "#7FB8E4");
      assert.ok(!(await rpc({ op: "list" })).bots.some((item) => item.name === childName));
      assert.ok(!(await rpc({ op: "skills", id: bot.id, change: { action: "list" } })).skills.some((item) => item.id === "conversation-proof"));
      for (const draft of [botDraft, skillDraft, taskDraft]) {
        assert.equal((await review({ ...scope, op: "confirm", id: draft.id })).error, undefined);
      }
    } finally {
      child = (await rpc({ op: "list" })).bots.find((item) => item.name === childName);
      if (child) cleanup.push(child.id);
    }
    assert.ok(child, "natural language should create a bot");
    assert.ok((await rpc({ op: "get", id: bot.id })).memories.some((item) => item.l2 === tag + "_CHAT_MEMORY"));
    assert.ok((await rpc({ op: "skills", id: bot.id, change: { action: "list" } })).skills.some((item) => item.id === "conversation-proof"));
    const chatTask = (await rpc({ op: "tasks", id: bot.id, change: { action: "list" } })).tasks.find((item) => item.name === jobName);
    assert.ok(chatTask);
    assert.equal(chatTask.cron, "0 9 * * 1");
    assert.deepEqual(chatTask.agent, scheduledAgent);
    await rpc({ op: "tasks", id: bot.id, change: { action: "delete", id: chatTask.id } });
    console.log("PASS 聊天发起 Bot 与 Skill 草稿，确认后创建，记忆及定时任务");

    await runTools(
      "Only call bot_update and bot_skills. First call bot_update with targetId " + child.id +
      ' and profile.role "Lead with blockers." Then call bot_skills with change.action "edit", id "conversation-proof", ' +
      'description "Save integration evidence", and body "Record the next decision." Both changes are user-confirmed drafts.',
      /bot_(update|skills)/,
    );
    const scope = { botId: bot.id, agentId: agent.id };
    const { drafts } = await review({ ...scope, op: "list" });
    const botEdit = drafts.find((draft) => draft.kind === "bot.edit");
    const skillEdit = drafts.find((draft) => draft.kind === "skill.edit" && draft.skill === "conversation-proof");
    assert.ok(botEdit && skillEdit);
    assert.equal((await rpc({ op: "get", id: child.id })).bot.role, "Collect reports.");
    assert.match(skillEdit.before, /Record verified results/);
    assert.match(skillEdit.after, /Record the next decision/);
    assert.equal((await review({ ...scope, op: "confirm", id: botEdit.id })).error, undefined);
    assert.equal((await review({ ...scope, op: "discard", id: skillEdit.id })).error, undefined);
    assert.equal((await rpc({ op: "get", id: child.id })).bot.role, "Lead with blockers.");
    assert.match((await rpc({ op: "skills", id: bot.id, change: { action: "list" } })).skills[0].body, /Record verified results/);
    console.log("PASS 聊天发起 Bot 与 Skill 编辑，确认更新 Bot，放弃 Skill 后保留原内容");
  }

  const scheduleToken = tag + "_SCHEDULE";
  const task = (await rpc({ op: "tasks", id: bot.id, change: { action: "save",
    prompt: "Reply with " + scheduleToken + " only.", name: tag, cron: "27 4 * * 1", timezone: "Asia/Shanghai", agent: scheduledAgent } })).tasks[0];
  assert.ok(task.id);
  let native = (await client.scheduleInspect({ id: task.id })).schedule;
  assert.equal(native.target.type, "new-agent");
  assert.equal(native.target.config.provider, "codex");
  assert.equal(native.target.config.modeId, scheduledAgent.modeId);
  assert.equal((await rpc({ op: "tasks", id: bot.id, change: { action: "pause", id: task.id } })).tasks[0].status, "paused");
  assert.equal((await rpc({ op: "tasks", id: bot.id, change: { action: "resume", id: task.id } })).tasks[0].status, "active");
  const update = await client.scheduleUpdate({ id: task.id, cadence: { type: "cron", expression: "28 4 * * 1", timezone: "Asia/Shanghai" } });
  assert.equal(update.error, null);
  assert.equal((await rpc({ op: "tasks", id: bot.id, change: { action: "list" } })).tasks[0].cron, "28 4 * * 1");
  console.log("PASS 原生 Heartbeat 创建、启停与宿主修改同步");

  assert.equal((await rpc({ op: "open", id: bot.id })).agent.id, agent.id);
  assert.equal((await client.scheduleInspect({ id: task.id })).schedule.target.config.modeId, scheduledAgent.modeId);

  if (process.argv.includes("--conversation")) {
    await rpc({ op: "tasks", id: bot.id, change: { action: "run", id: task.id } });
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const payload = await client.scheduleLogs({ id: task.id });
      const run = payload.runs?.find((item) => item.status === "succeeded");
      if (run) {
        assert.notEqual(run.agentId, agent.id);
        const timeline = await client.fetchAgentTimeline(agent.id, { direction: "tail", limit: 20 });
        const results = timeline.entries.map(({ item }) => item).filter((item) =>
          item.type === "plugin" && item.kind === "bot-schedule-result" && item.id === "schedule:" + run.id);
        if (results.length) {
          assert.equal(results.length, 1);
          assert.equal(results[0].data.state, "completed");
          assert.equal(results[0].data.runAgentId, run.agentId);
          assert.equal(results[0].data.startedAt, run.startedAt);
          assert.ok(results[0].data.text.includes(scheduleToken));
          assert.equal(timeline.entries.filter(({ item }) => item.id !== results[0].id &&
            JSON.stringify(item).includes(scheduleToken)).length, 0);
          console.log("PASS 独立 Agent 执行 Heartbeat，Bot 聊天只收到一份回报，并指向真实运行");
          break;
        }
      }
      const failed = payload.runs?.find((item) => item.error);
      if (failed) throw new Error("Heartbeat failed: " + failed.error);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    assert.ok(Date.now() < deadline, "Heartbeat did not complete before deadline");
  }

}
