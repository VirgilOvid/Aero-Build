import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN } from "../builtin.mjs";
import { minuteSteps, topWatts, wattSteps } from "../scale.mjs";
import { workout } from "../training.mjs";

test("the FTP line stays at one height, and only sprints need a taller scale", () => {
  const steady = (pctFtp) => [{ durationSec: 600, pctFtp }];
  for (const pct of [50, 90, 120, 140]) assert.equal(topWatts(steady(pct), 250), 375);
  assert.equal(topWatts(steady(200), 250), 530);
  assert.equal(topWatts(steady(140), 250, 110), 408);
  // A free block has no power.
  assert.equal(topWatts([{ durationSec: 600, pctFtp: 300, free: true }], 250), 375);
});

test("every workout has watts beside its FTP, and no label touches another or is cut off", () => {
  for (const w of BUILTIN.map(workout))
    for (const ftp of [80, 120, 200, 281, 450])
      for (const height of [76, 92, 130, 300]) {
        const top = topWatts(w.intervals, ftp);
        const at = (watts) => (watts / top) * height;
        const steps = wattSteps(top, height);
        assert.ok(steps.length, `${w.name} at ${ftp} W`);
        assert.ok(steps.every((n) => height - at(n) >= 8) && height - at(ftp) >= 12);
        assert.ok(steps.slice(1).every((n, i) => at(n) - at(steps[i]) >= 18));
      }
});

test("the time has round steps with room between them", () => {
  assert.deepEqual(minuteSteps(60, 240), [15, 30, 45]);
  assert.deepEqual(minuteSteps(300, 240), [120, 240]);
  for (const minutes of [5, 20, 45, 61, 90, 180, 360])
    for (const width of [190, 330, 900]) {
      const steps = minuteSteps(minutes, width);
      assert.ok(steps.length, `${minutes} min in ${width}`);
      assert.ok((steps[0] / minutes) * width >= 58);
    }
});
