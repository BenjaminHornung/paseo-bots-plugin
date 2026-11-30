import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PaseoAgentTimelineHandle } from "@getpaseo/client";
import type { z } from "zod";
import { SCHEDULE_RESULT_KIND, type scheduledResult } from "../shared/bots.ts";

type ReportTimeline = Pick<PaseoAgentTimelineHandle, "append" | "refetch">;

export type ScheduleReport = {
  id: string;
  agentId: string;
  at: string;
  data: z.infer<typeof scheduledResult>;
};

export function createScheduleReportStore(root: string) {
  const directory = (botId: string) => join(root, "bots", botId);
  const file = (botId: string) => join(directory(botId), "schedule-reports.json");
  return {
    async read(botId: string): Promise<ScheduleReport[]> {
      try {
        return JSON.parse(await readFile(file(botId), "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return [];
      }
    },
    async write(botId: string, reports: ScheduleReport[]) {
      await mkdir(directory(botId), { recursive: true, mode: 0o700 });
      const draft = file(botId) + ".tmp";
      await writeFile(draft, JSON.stringify(reports), { mode: 0o600 });
      await rename(draft, file(botId));
    },
  };
}

export function appendScheduleReport(timeline: ReportTimeline, report: ScheduleReport) {
  return timeline.append({ type: "plugin", kind: SCHEDULE_RESULT_KIND, version: 1, id: report.id, data: report.data });
}

export async function restoreScheduleTimeline(timeline: ReportTimeline, reports: ScheduleReport[]) {
  const missing = new Map(reports.map((report) => [report.id, report]));
  if (!missing.size) return;
  let page = await timeline.refetch({ direction: "tail", projection: "canonical" });
  for (;;) {
    if (page.error) throw new Error(page.error);
    for (const { item } of page.entries) {
      if (item.type === "plugin" && item.kind === SCHEDULE_RESULT_KIND) missing.delete(item.id);
    }
    if (!missing.size || !page.hasOlder || !page.startCursor) break;
    page = await timeline.refetch({ direction: "before", cursor: page.startCursor, projection: "canonical" });
  }
  for (const report of [...missing.values()].sort((a, b) => a.at.localeCompare(b.at))) {
    await appendScheduleReport(timeline, report);
  }
}

export async function readScheduleReportText(timeline: ReportTimeline, turnId?: string | null) {
  const page = await timeline.refetch({ direction: "tail", limit: turnId ? 1 : 200, wholeTurns: Boolean(turnId) });
  if (page.error) throw new Error(page.error);
  return page.entries.flatMap(({ item, turnId: entryTurn }) =>
    item.type === "assistant_message" && (!turnId || !entryTurn || entryTurn === turnId) ? [item.text] : []).join("\n\n");
}
