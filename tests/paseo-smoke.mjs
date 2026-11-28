import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createPaseoApi } from "@getpaseo/client";
import { createHostClient } from "@getpaseo/client/node";
import { unattendedMode } from "../shared/task-permissions.ts";

const hostArgs = process.env.PASEO_SMOKE_HOME ? ["--home", process.env.PASEO_SMOKE_HOME] : [];
const { listen, home } = JSON.parse(execFileSync("paseo", [...hostArgs, "daemon", "status", "--json"], { encoding: "utf8" }));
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
  const { memories } = await rpc({ op: "memory", id: bot.id, change: { text: tag } });
  assert.equal(memories[0].text, tag);
  assert.ok(!(await rpc({ op: "get", id: primary[0].id })).memories.some((memory) => memory.text === tag));
  const skill = await rpc({ op: "skills", id: bot.id, change: {
    action: "create", id: "verify-local", description: "Test private skill", body: "Say verified.",
  } });
  assert.equal(skill.skills[0].id, "verify-local");
  assert.ok(!(await rpc({ op: "skills", id: primary[0].id, change: { action: "list" } })).skills.some((item) => item.id === "verify-local"));
  console.log("PASS 改名、记忆与专属 Skills 隔离");

  const { agent } = await rpc({ op: "open", id: bot.id });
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

  console.log("PASS 原生 Agent 创建及重复打开");

  if (process.argv.includes("--conversation")) {
    const approvals = await client.invokePluginRpc("personal-assistants", "settings.approvals.read", {});
    assert.equal(approvals.status, "ready");
    const { approveSkillChanges, approveTaskChanges } = approvals.values;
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
        "Use the exact tools bot_create, bot_memory, bot_skills and bot_tasks to perform all four operations now. Only use those four tools: " +
        "1. Propose a new bot with the exact name " + childName + ' and exact role "Collect reports.". Set its color to #7FB8E4. ' +
        "2. Remember the exact fact " + tag + "_CHAT_MEMORY. " +
        "3. Propose a private skill named conversation-proof with the description Save integration evidence and body Record verified results. " +
        "4. Schedule a heartbeat named " + jobName + " every Monday at 09:00 Asia/Shanghai to summarize the past week. " +
        "Do not use the built-in create_heartbeat tool. No shell, files, or CLI. Reply when done.",
        /bot_(create|memory|skills|tasks)/,
      );
      const scope = { botId: bot.id, agentId: agent.id };
      const { drafts } = await review({ ...scope, op: "list" });
      const botDraft = drafts.find((draft) => draft.kind === "bot.create" && draft.after.name === childName);
      const skillDraft = drafts.find((draft) => draft.kind === "skill.create" && draft.skill === "conversation-proof");
      const taskDraft = drafts.find((draft) => draft.kind === "task.change" && draft.action === "create" && draft.after.name === jobName);
      assert.ok(botDraft);
      assert.equal(Boolean(skillDraft), approveSkillChanges);
      assert.equal(Boolean(taskDraft), approveTaskChanges);
      assert.equal((await rpc({ op: "tasks", id: bot.id, change: { action: "list" } })).tasks.some((item) => item.name === jobName), !approveTaskChanges);
      assert.equal(botDraft.after.color.toUpperCase(), "#7FB8E4");
      assert.ok(!(await rpc({ op: "list" })).bots.some((item) => item.name === childName));
      assert.equal((await rpc({ op: "skills", id: bot.id, change: { action: "list" } })).skills.some((item) => item.id === "conversation-proof"), !approveSkillChanges);
      for (const draft of [botDraft, skillDraft, taskDraft].filter(Boolean)) {
        assert.equal((await review({ ...scope, op: "confirm", id: draft.id })).error, undefined);
      }
    } finally {
      child = (await rpc({ op: "list" })).bots.find((item) => item.name === childName);
      if (child) cleanup.push(child.id);
    }
    assert.ok(child, "natural language should create a bot");
    assert.ok((await rpc({ op: "get", id: bot.id })).memories.some((item) => item.text === tag + "_CHAT_MEMORY"));
    assert.ok((await rpc({ op: "skills", id: bot.id, change: { action: "list" } })).skills.some((item) => item.id === "conversation-proof"));
    const chatTask = (await rpc({ op: "tasks", id: bot.id, change: { action: "list" } })).tasks.find((item) => item.name === jobName);
    assert.ok(chatTask);
    assert.equal(chatTask.cron, "0 9 * * 1");
    assert.equal(chatTask.timezone, "Asia/Shanghai");
    await rpc({ op: "tasks", id: bot.id, change: { action: "delete", id: chatTask.id } });
    console.log("PASS 聊天中的 Skill 和定时任务按插件设置处理，Bot 草稿确认后创建");

    await runTools(
      "Only call bot_update and bot_skills. First call bot_update with targetId " + child.id +
      ' and profile.role "Lead with blockers." Then call bot_skills with change.action "edit", id "conversation-proof", ' +
      'description "Save integration evidence", and body "Record the next decision."',
      /bot_(update|skills)/,
    );
    const scope = { botId: bot.id, agentId: agent.id };
    const { drafts } = await review({ ...scope, op: "list" });
    const botEdit = drafts.find((draft) => draft.kind === "bot.edit");
    const skillEdit = drafts.find((draft) => draft.kind === "skill.edit" && draft.skill === "conversation-proof");
    assert.ok(botEdit);
    assert.equal(Boolean(skillEdit), approveSkillChanges);
    assert.equal((await rpc({ op: "get", id: child.id })).bot.role, "Collect reports.");
    if (skillEdit) {
      assert.match(skillEdit.before, /Record verified results/);
      assert.match(skillEdit.after, /Record the next decision/);
      assert.equal((await review({ ...scope, op: "discard", id: skillEdit.id })).error, undefined);
    }
    assert.equal((await review({ ...scope, op: "confirm", id: botEdit.id })).error, undefined);
    assert.equal((await rpc({ op: "get", id: child.id })).bot.role, "Lead with blockers.");
    const skill = (await rpc({ op: "skills", id: bot.id, change: { action: "list" } })).skills.find((item) => item.id === "conversation-proof");
    assert.match(skill.body, approveSkillChanges ? /Record verified results/ : /Record the next decision/);
    console.log("PASS 聊天编辑 Bot 和 Skill，按插件设置验证提交或放弃");
  }

  const verifyUnattended = process.argv.includes("--scheduled-permissions");
  const task = (await rpc({ op: "tasks", id: bot.id, change: { action: "save",
    prompt: verifyUnattended ? `Use the shell tool to execute printf '%s\\n' '${tag}' and reply with the output only.`
      : "Reply with " + tag + " only.", name: tag, cron: "27 4 * * 1", timezone: "Asia/Shanghai" } })).tasks[0];
  assert.ok(task.id);
  const native = (await client.scheduleInspect({ id: task.id })).schedule;
  assert.equal(native.target.type, "new-agent");
  assert.equal(native.target.config.provider, snapshot.provider);
  const { modes } = await paseo.providers.listModes(snapshot.provider, { cwd: native.target.config.cwd });
  assert.ok(native.target.config.modeId);
  assert.equal(native.target.config.modeId, unattendedMode(modes ?? [], native.target.config.modeId));
  assert.equal((await rpc({ op: "tasks", id: bot.id, change: { action: "pause", id: task.id } })).tasks[0].status, "paused");
  assert.equal((await rpc({ op: "tasks", id: bot.id, change: { action: "resume", id: task.id } })).tasks[0].status, "active");
  const update = await client.scheduleUpdate({ id: task.id, cadence: { type: "cron", expression: "28 4 * * 1", timezone: "Asia/Shanghai" } });
  assert.equal(update.error, null);
  assert.equal((await rpc({ op: "tasks", id: bot.id, change: { action: "list" } })).tasks[0].cron, "28 4 * * 1");
  console.log("PASS 原生 Heartbeat 创建、启停与宿主修改同步");

  assert.equal((await rpc({ op: "open", id: bot.id })).agent.id, agent.id);
  assert.equal((await client.scheduleInspect({ id: task.id })).schedule.target.config.modeId, native.target.config.modeId);

  if (verifyUnattended) {
    assert.equal((await client.scheduleUpdate({ id: task.id, newAgentConfig: { modeId: null } })).error, null);
    assert.equal((await client.scheduleInspect({ id: task.id })).schedule.target.config.modeId ?? null, null);
    execFileSync("paseo", [...hostArgs, "plugin", "reload", "personal-assistants"], { encoding: "utf8" });
    const deadline = Date.now() + 15_000;
    let mode;
    do {
      mode = (await client.scheduleInspect({ id: task.id })).schedule.target.config.modeId;
      if (mode === native.target.config.modeId) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    } while (Date.now() < deadline);
    assert.equal(mode, native.target.config.modeId);
    assert.equal((await paseo.agents.ref(agent.id).refresh())?.agent.currentModeId, snapshot.currentModeId);
    console.log("PASS 插件重载后补齐已有任务的免审批模式，Bot 聊天权限保持原样");
  }

  if (verifyUnattended || process.argv.includes("--conversation")) {
    await rpc({ op: "tasks", id: bot.id, change: { action: "run", id: task.id } });
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const payload = await client.scheduleLogs({ id: task.id });
      const run = payload.runs?.find((item) => item.status === "succeeded");
      if (run) {
        assert.notEqual(run.agentId, agent.id);
        if (verifyUnattended) {
          const runnerTimeline = await client.fetchAgentTimeline(run.agentId, { direction: "tail", limit: 80 });
          assert.ok(runnerTimeline.entries.some(({ item }) => item.type === "tool_call" && JSON.stringify(item).includes(tag)),
            "The scheduled Agent must run the requested shell command");
          assert.equal((await paseo.agents.ref(run.agentId).refresh())?.agent.currentModeId, native.target.config.modeId);
        }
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
