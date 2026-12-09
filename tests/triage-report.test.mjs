import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readTriageReport } from "../server/triage-report.ts";
import { restoreScheduleTimeline } from "../server/schedule-reports.ts";
import { triageReportLinks } from "../shared/triage-report.ts";

test("quiet scheduled results stay out of chat after recovery while errors remain visible", async () => {
  const appended = [];
  const timeline = {
    refetch: async () => ({ entries: [] }),
    append: async (item) => { appended.push(item.id); },
  };
  const report = (id, state, text) => ({
    id, agentId: "chat", at: "2030-01-01T00:00:00Z",
    data: { scheduleId: "demo", name: "Example", state, text },
  });
  await restoreScheduleTimeline(timeline, [
    report("quiet", "completed", "TRIAGE_NO_ACTION"),
    report("result", "completed", "Review ready"),
    report("error", "failed", "TRIAGE_NO_ACTION"),
  ]);
  assert.deepEqual(appended, ["result", "error"]);
});

test("a relative receipt resolves to the saved report for its own analysis agent", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "paseo-triage-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const day = "2030-01-01";
  const file = "ado-pr-7-11-1.md";
  const report = join(root, day, file);
  const agentId = "00000000-0000-4000-8000-000000000001";
  const otherAgentId = "00000000-0000-4000-8000-000000000002";

  await mkdir(join(root, day));
  await writeFile(report, "# Example");
  await writeFile(join(root, "index.jsonl"), JSON.stringify({ agentId, status: "done", report, title: otherAgentId }));

  const receipt = triageReportLinks("Report: reports/" + day + "/" + file + " - Model: example - Agent: " + agentId);
  assert.equal(receipt.links.length, 1);
  assert.equal(receipt.text.trim(), "");
  const saved = await readTriageReport(root, receipt.links[0]);
  assert.equal(saved?.text, "# Example");
  assert.equal(saved?.path.endsWith(file), true);
  assert.equal(await readTriageReport(root, {
    ...receipt.links[0], agentId: otherAgentId,
  }), null);
});
