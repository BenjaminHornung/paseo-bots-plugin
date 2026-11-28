import { diffLines } from "diff";

export function skillDiff(before: string, after: string) {
  const changes = diffLines(before, after, { timeout: 100 }) ?? [
    { removed: true, added: false, value: before },
    { removed: false, added: true, value: after },
  ];
  return changes.filter(({ added, removed }) => added || removed).map(({ value, added }) => ({
    sign: added ? "+" as const : "−" as const,
    lines: value.replace(/\n$/, "").split("\n"),
  }));
}
