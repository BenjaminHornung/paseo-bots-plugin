import { strict as assert } from "node:assert";
import { test } from "node:test";

test("edits the same native heartbeat and rejects tasks from another assistant", async () => {
  const { editTask } = await import("../server/schedules.ts");
  const records = [
    { id: "own", target: { type: "agent", agentId: "a" }, name: "Week", prompt: "Old",
      cadence: { type: "cron", expression: "0 9 * * 1" }, status: "active", nextRunAt: null },
    { id: "other", target: { type: "agent", agentId: "b" }, name: "Private", prompt: "Other",
      cadence: { type: "cron", expression: "0 9 * * 1" }, status: "active", nextRunAt: null },
  ];
  const daemon = {
    scheduleList: async () => ({ schedules: records }),
    scheduleInspect: async ({ id }) => ({ schedule: records.find((record) => record.id === id) }),
    scheduleUpdate: async ({ id, ...changes }) => {
      const record = records.find((item) => item.id === id);
      return { schedule: Object.assign(record, changes) };
    },
  };
  const input = { action: "save", id: "own", name: "周报", prompt: "Summarize", cron: "30 9 * * 1", timezone: "Asia/Shanghai" };
  assert.equal((await editTask(daemon, { agentIds: ["a"] }, input))[0].id, "own");
  assert.equal(records[0].prompt, "Summarize");
  await assert.rejects(editTask(daemon, { agentIds: ["a"] }, { ...input, id: "other" }), /TASK_NOT_FOUND/);
  assert.equal(records[1].prompt, "Other");
});

test("reports failure when the daemon accepted a run request but the heartbeat failed", async () => {
  const { editTask } = await import("../server/schedules.ts");
  const schedule = { id: "id", target: { type: "agent", agentId: "a" } };
  const daemon = {
    scheduleInspect: async () => ({ schedule }),
    scheduleRunOnce: async () => ({ schedule: { ...schedule, runs: [{ status: "failed", error: "Agent busy" }] }, error: null }),
  };
  await assert.rejects(editTask(daemon, { agentIds: ["a"] }, { action: "run", id: "id" }), /TASK_OPERATION_FAILED/);
});

test("lists owned schedules from one summary request", async () => {
  const { editTask } = await import("../server/schedules.ts");
  const schedule = { id: "own", target: { type: "agent", agentId: "a" }, name: "Weekly", prompt: "Summarize",
    cadence: { type: "cron", expression: "0 9 * * 1", timezone: "UTC" }, status: "active", nextRunAt: null };
  const daemon = {
    scheduleList: async () => ({ schedules: [schedule, { ...schedule, id: "other", target: { type: "agent", agentId: "b" } }] }),
    scheduleInspect: async () => assert.fail("list must not fetch individual schedule details"),
  };
  assert.deepEqual(await editTask(daemon, { agentIds: ["a"] }, { action: "list" }), [{
    id: "own", name: "Weekly", prompt: "Summarize", cron: "0 9 * * 1", timezone: "UTC", status: "active", nextRunAt: null,
  }]);
});

test("creates a native independent runner with the selected permissions", async (t) => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { editTask } = await import("../server/schedules.ts");
  const directory = await mkdtemp(join(tmpdir(), "paseo-scheduled-bot-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const schedules = [];
  const daemon = {
    listProviderModes: async () => ({ modes: [{ id: "full-access" }] }),
    scheduleCreate: async (input) => {
      assert.equal(input.target.type, "new-agent");
      assert.equal(input.target.config.cwd, directory);
      assert.equal(input.target.config.modeId, "full-access");
      assert.equal(input.target.config.archiveOnFinish, true);
      const schedule = { ...input, id: "new", status: "active" };
      schedules.push(schedule);
      return { schedule };
    },
    scheduleList: async () => ({ schedules }),
  };
  const agent = { provider: "codex", model: "test", modeId: "full-access" };
  const input = { action: "save", prompt: "Summarize", cron: "0 9 * * 1", timezone: "UTC", agent };
  const owner = { agentIds: ["bot-chat"], directory, scheduleIds: [], setSchedule: async () => {} };
  assert.deepEqual((await editTask(daemon, owner, input))[0].agent, agent);
  assert.deepEqual(await editTask(daemon, { agentIds: [], directory, scheduleIds: [] }, { action: "list" }), []);
});
