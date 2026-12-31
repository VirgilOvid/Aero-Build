import test from "node:test";
import assert from "node:assert/strict";
import { miniLayout, miniTimeline } from "../miniLayout.mjs";
import { miniBounds, opacityPercent, LEAST } from "../shell/desktop/mini.js";

test("The same window reflows at both mockups and through the intermediate sizes", () => {
  for (const [width, height, mode] of [
    [1962, 148, "strip"], [960, 125, "strip"], [888, 244, "stack"], [700, 390, "chart"],
    [396, 630, "pip"], [340, 470, "pip"], [440, 104, "compact"], [340, 96, "compact"],
  ]) assert.equal(miniLayout(width, height).mode, mode);
  for (let w = LEAST.width; w <= 3840; w += 19)
    for (let h = LEAST.height; h <= 2160; h += 29)
      assert.ok(miniLayout(w, h).unit >= 9);
});

test("The plot follows the live clock, with no empty space before or after a ride", () => {
  assert.equal(miniTimeline(3600, 0, 5).marker, 0);
  assert.equal(miniTimeline(3600, 1500, 5).marker, 25);
  assert.equal(miniTimeline(3600, 3600, 5).marker, 100);
  assert.equal(miniTimeline(3600, 1800, 0).marker, 50);
  assert.equal(miniTimeline(900, 910, 15).marker, 100);
  assert.equal(miniTimeline(900, 0, 5).scale, 1);
});

test("Restore strips and tall panels on either screen, recover runaway sizes and removed displays", () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const other = { ...area, x: -1920 };
  const defaults = miniBounds(undefined, area);
  assert.equal(miniLayout(defaults.width, defaults.height).mode, "strip");
  for (const saved of [area, { ...area, height: 1000 }, { ...area, width: 15 }, { ...area, x: NaN }])
    assert.deepEqual(miniBounds(saved, area), defaults);
  const portrait = { ...other, width: 396, height: 630 };
  assert.deepEqual(miniBounds(portrait, area), defaults);
  for (const saved of [portrait, { ...other, width: 400 }, { ...area, height: 148 }])
    assert.deepEqual(miniBounds(saved, area, [area, other]), saved);
});

test("The overlay always stays visible, including after reading invalid settings", () => {
  assert.deepEqual([null, undefined, NaN, -1, 0, 64, 999].map(opacityPercent), [95, 95, 95, 40, 40, 64, 100]);
});
