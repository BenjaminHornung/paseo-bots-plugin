import assert from "node:assert/strict";
import { test } from "node:test";

test("edits show signed line changes and omit unchanged sections", async () => {
  const { skillDiff } = await import("../client/review-content.ts");
  assert.deepEqual(skillDiff(
    "name: weekly\ndescription: Before\n\n# Weekly\n\nKeep the summary.\n",
    "name: weekly\ndescription: After\n\n# Weekly\n\nKeep the summary.\nAdd next steps.\n",
  ), [
    { sign: "−", lines: ["description: Before"] },
    { sign: "+", lines: ["description: After"] },
    { sign: "+", lines: ["Add next steps."] },
  ]);
});

test("the preview is centered above the composer and shrinks toward the top of the pane", async () => {
  const { reviewPosition } = await import("../client/review-position.ts");
  assert.deepEqual(reviewPosition({ left: 420, width: 800, top: 310, boundaryTop: 60 }, 900),
    { left: 520, bottom: 606, width: 600, maxHeight: 218 });
  assert.deepEqual(reviewPosition({ left: 16, width: 370, top: 610, boundaryTop: 72 }, 874),
    { left: 16, bottom: 280, width: 370, maxHeight: 506 });
});
