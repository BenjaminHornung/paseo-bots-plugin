import { readFile, realpath, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export async function readTriageReport(root: string, { day, file, agentId }: {
  day: string; file: string; agentId: string;
}) {
  const base = await realpath(root);
  const target = await realpath(join(base, day, file)).catch(() => undefined);
  if (!target || relative(base, target).toLowerCase() !== (day + sep + file).toLowerCase()) return null;

  const index = await readFile(join(base, "index.jsonl"), "utf8");
  for (const line of index.split(/\r?\n/).reverse()) {
    if (!line.includes(agentId)) continue;
    try {
      const row = JSON.parse(line.replace(/^\uFEFF/, ""));
      if (row.agentId !== agentId || row.status !== "done" || typeof row.report !== "string" ||
          (await realpath(row.report)) !== target) continue;
      const info = await stat(target);
      if (!info.isFile() || info.size > 256_000) return null;
      return { path: target, title: typeof row.title === "string" ? row.title : file, text: (await readFile(target, "utf8")).replace(/^\uFEFF/, "") };
    } catch { /* An incomplete index line does not identify a report. */ }
  }
  return null;
}