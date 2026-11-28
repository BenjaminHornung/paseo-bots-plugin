import assert from "node:assert/strict";
import { test } from "node:test";

test("edits keep nearby context with independent old and new line numbers", async () => {
  const { skillDiff } = await import("../client/review-content.ts");
  assert.deepEqual(skillDiff(
    "First\nSecond\nThird\nFourth\nBefore\nLast\n",
    "First\nSecond\nThird\nFourth\nAfter\nNew\nLast\n",
  ), [
    { kind: "gap" },
    { kind: "context", before: 2, after: 2, text: "Second" },
    { kind: "context", before: 3, after: 3, text: "Third" },
    { kind: "context", before: 4, after: 4, text: "Fourth" },
    { kind: "remove", before: 5, after: null, text: "Before" },
    { kind: "add", before: null, after: 5, text: "After" },
    { kind: "add", before: null, after: 6, text: "New" },
    { kind: "context", before: 6, after: 7, text: "Last" },
  ]);
});

test("unchanged skill text has no diff rows", async () => {
  const { skillDiff } = await import("../client/review-content.ts");
  assert.deepEqual(skillDiff("Same\n", "Same\n"), []);
});

test("the preview shares the draft pill's bottom edge at desktop and compact widths", async () => {
  const { reviewPosition } = await import("../client/review-position.ts");
  assert.deepEqual(reviewPosition({ left: 420, width: 800, bottom: 300, boundaryTop: 60 }, 900),
    { left: 520, bottom: 600, width: 600, maxHeight: 224 });
  assert.deepEqual(reviewPosition({ left: 16, width: 370, bottom: 602, boundaryTop: 72 }, 874),
    { left: 16, bottom: 272, width: 370, maxHeight: 514 });
});
