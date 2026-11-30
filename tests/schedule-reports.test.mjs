import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createScheduleReportStore, restoreScheduleTimeline } from "../server/schedule-reports.ts";

test("saved reports survive a new plugin instance and only missing timeline rows are restored", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "paseo-schedule-reports-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const botId = "primary";
  const reports = [
    { id: "schedule:first", agentId: "chat", at: "2026-11-30T01:00:00Z", data: { name: "周报", state: "completed", text: "First report" } },
    { id: "schedule:second", agentId: "chat", at: "2026-11-30T02:00:00Z", data: { name: "周报", state: "completed", text: "# Second report\n\n正文" } },
  ];
  await createScheduleReportStore(root).write(botId, reports);
  const saved = await createScheduleReportStore(root).read(botId);
  assert.deepEqual(saved, reports);
  assert.deepEqual(await createScheduleReportStore(root).read("another-bot"), []);

  const current = [];
  const older = [{ item: { type: "plugin", kind: "bot-schedule-result", id: "schedule:first", data: reports[0].data } }];
  const timeline = {
    async refetch({ direction }) {
      return direction === "before"
        ? { entries: older, hasOlder: false }
        : { entries: current, hasOlder: true, startCursor: { seq: 10, epoch: "current" } };
    },
    async append(item) { current.push({ item }); },
  };
  await restoreScheduleTimeline(timeline, saved);
  await restoreScheduleTimeline(timeline, saved);
  assert.deepEqual(current, [{
    item: { type: "plugin", kind: "bot-schedule-result", version: 1, id: "schedule:second", data: reports[1].data },
  }]);
});
