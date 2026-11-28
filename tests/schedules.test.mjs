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
  assert.equal((await editTask(daemon, "a", input))[0].id, "own");
  assert.equal(records[0].prompt, "Summarize");
  await assert.rejects(editTask(daemon, "a", { ...input, id: "other" }), /TASK_NOT_FOUND/);
  assert.equal(records[1].prompt, "Other");
});

test("reports failure when the daemon accepted a run request but the heartbeat failed", async () => {
  const { editTask } = await import("../server/schedules.ts");
  const schedule = { id: "id", target: { type: "agent", agentId: "a" } };
  const daemon = {
    scheduleInspect: async () => ({ schedule }),
    scheduleRunOnce: async () => ({ schedule: { ...schedule, runs: [{ status: "failed", error: "Agent busy" }] }, error: null }),
  };
  await assert.rejects(editTask(daemon, "a", { action: "run", id: "id" }), /TASK_OPERATION_FAILED/);
});

test("lists owned schedules from one summary request", async () => {
  const { editTask } = await import("../server/schedules.ts");
  const schedule = { id: "own", target: { type: "agent", agentId: "a" }, name: "Weekly", prompt: "Summarize",
    cadence: { type: "cron", expression: "0 9 * * 1", timezone: "UTC" }, status: "active", nextRunAt: null };
  const daemon = {
    scheduleList: async () => ({ schedules: [schedule, { ...schedule, id: "other", target: { type: "agent", agentId: "b" } }] }),
    scheduleInspect: async () => assert.fail("list must not fetch individual schedule details"),
  };
  assert.deepEqual(await editTask(daemon, "a", { action: "list" }), [{
    id: "own", name: "Weekly", prompt: "Summarize", cron: "0 9 * * 1", timezone: "UTC", status: "active", nextRunAt: null,
  }]);
});
