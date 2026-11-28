import assert from "node:assert/strict";
import { test } from "node:test";

test("maps color picker coordinates to colors and restores the exact saved color", async () => {
  const { toHex, toHsv } = await import("../client/colors.ts");
  assert.equal(toHex({ hue: 0, saturation: 1, value: 1 }), "#FF0000");
  assert.equal(toHex({ hue: 120, saturation: 1, value: 1 }), "#00FF00");
  assert.equal(toHex({ hue: 240, saturation: 1, value: 1 }), "#0000FF");
  assert.equal(toHex({ hue: 180, saturation: 0, value: 1 }), "#FFFFFF");
  assert.equal(toHex({ hue: 90, saturation: 0.7, value: 0 }), "#000000");
  for (const color of ["#89D3AE", "#003514", "#727272", "#FF00FF"]) {
    assert.equal(toHex(toHsv(color)), color);
  }
});
