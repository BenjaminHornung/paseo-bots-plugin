import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createPaseoApi } from "@getpaseo/client";
import { createHostClient } from "@getpaseo/client/node";

const { listen, home } = JSON.parse(execFileSync("paseo", ["daemon", "status", "--json"], { encoding: "utf8" }));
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
try {
  await client.connect();
  const { bots } = await rpc({ op: "list" });
  const primary = bots.filter((entry) => entry.primary);
  assert.equal(primary.length, 1);
  assert.equal((await call({ op: "delete", id: primary[0].id })).error, "PRIMARY_ASSISTANT");
  console.log("PASS 主助手唯一性与删除保护");

  const { bot } = await rpc({ op: "create", profile: { name: tag, role: "This is an integration test, only do the explicit requested actions." } });
  cleanup.push(bot.id);
  const { bot: renamed } = await rpc({ op: "update", id: bot.id, profile: { name: tag + " renamed" } });
  assert.equal(renamed.name, tag + " renamed");
  const { memories } = await rpc({ op: "memory", id: bot.id, change: { action: "save", category: "facts", l2: tag } });
  assert.equal(memories[0].l2, tag);
  assert.ok(!(await rpc({ op: "get", id: primary[0].id })).memories.some((memory) => memory.l2 === tag));
  const skill = await rpc({ op: "skills", id: bot.id, change: {
    action: "create", id: "verify-local", description: "Test private skill", body: "Say verified.",
  } });
  assert.equal(skill.skills[0].id, "verify-local");
  assert.ok(!(await rpc({ op: "skills", id: primary[0].id, change: { action: "list" } })).skills.some((item) => item.id === "verify-local"));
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
  assert.ok(workspace?.projectRootPath.endsWith("/plugin-data/personal-assistants/bots"));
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

  const task = (await rpc({ op: "tasks", id: bot.id, change: { action: "save",
    prompt: "Reply with " + tag + " only.", name: tag, cron: "27 4 * * 1", timezone: "Asia/Shanghai", agent: scheduledAgent } })).tasks[0];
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
        if (timeline.entries.some(({ item }) => item.type === "plugin" && item.kind === "bot-schedule-result" && item.data?.text?.includes(tag))) {
          console.log("PASS 独立 Agent 执行 Heartbeat 并将结果写回 Bot 聊天");
          break;
        }
      }
      const failed = payload.runs?.find((item) => item.error);
      if (failed) throw new Error("Heartbeat failed: " + failed.error);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    assert.ok(Date.now() < deadline, "Heartbeat did not complete before deadline");
  }

} finally {
  try {
    for (const id of cleanup.reverse()) await rpc({ op: "delete", id });
  } finally {
    await client.close();
  }
}
