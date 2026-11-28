import { diffLines } from "diff";

type DiffRow = {
  kind: "context" | "add" | "remove";
  before: number | null;
  after: number | null;
  text: string;
} | { kind: "gap" };

const contextLines = 3;

export function skillDiff(before: string, after: string): DiffRow[] {
  if (before === after) return [];
  const changes = diffLines(before, after, { timeout: 100 }) ?? [
    { removed: true, added: false, value: before },
    { removed: false, added: true, value: after },
  ];
  const rows: DiffRow[] = [];
  let oldLine = 1;
  let newLine = 1;
  for (const [index, { value, added, removed }] of changes.entries()) {
    if (!value) continue;
    const lines = value.replace(/\r?\n$/, "").split(/\r?\n/);
    if (added || removed) {
      for (const text of lines) rows.push({
        kind: added ? "add" : "remove", before: added ? null : oldLine++, after: removed ? null : newLine++, text,
      });
      continue;
    }
    const head = index > 0 ? Math.min(contextLines, lines.length) : 0;
    const tail = index < changes.length - 1 ? Math.max(head, lines.length - contextLines) : lines.length;
    function appendContext(start: number, end: number) {
      for (let offset = start; offset < end; offset++) rows.push({
        kind: "context", before: oldLine + offset, after: newLine + offset, text: lines[offset],
      });
    }
    appendContext(0, head);
    if (tail > head) rows.push({ kind: "gap" });
    appendContext(tail, lines.length);
    oldLine += lines.length;
    newLine += lines.length;
  }
  return rows;
}
