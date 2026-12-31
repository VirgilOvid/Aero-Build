// The Android service's ports must reproduce the Python service exactly.
// Vectors come from tests/test_vectors.py.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PowerBuffer, PowerMatch } from "../mobile/powermatch.ts";
import {
  Revolutions,
  bikeData,
  control,
  ftmsFeatures,
  heartRate,
} from "../mobile/protocol.ts";
import { mean, pyRound, pyRound1 } from "../mobile/pymath.ts";

const vectors = (name) =>
  JSON.parse(readFileSync(new URL(`./vectors/${name}`, import.meta.url)));
const bytes = (hex) => Uint8Array.from(Buffer.from(hex, "hex"));

test("Python rounding", () => {
  assert.deepEqual(
    [0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 2.4, -2.6].map(pyRound),
    [0, 2, 2, 0, -2, -2, 2, -3],
  );
  assert.deepEqual([0.25, 0.75, 0.15, 2.675, 31.05].map(pyRound1), [
    0.2, 0.8, 0.1, 2.7, 31.1,
  ]);
  // Exact means, where adding in a loop gives 0.09999999999999999.
  assert.equal(mean(Array(10).fill(0.1)), 0.1);
  assert.equal(mean([-3, -4]), -3.5);
  assert.equal(mean([5, -5]), 0);
});

test("PowerMatch replays the Python class", () => {
  for (const [r, ride] of vectors("powermatch.json").rides.entries()) {
    const match = new PowerMatch(ride.profile);
    for (const [i, step] of ride.steps.entries()) {
      if (step === "pause") {
        match.pause();
        continue;
      }
      const [target, trainer, meter, now, stamps, cadence, aligned, out, phase] = step;
      const got = match.correct(target, trainer, meter, now, { stamps, cadence, aligned });
      assert.deepEqual([got, match.phase], [out, phase], `ride ${r} step ${i}`);
    }
    assert.deepEqual(
      [match.ratio, match.learned, match.holds],
      [ride.ratio, ride.learned, ride.holds],
    );
    for (const [target, now, watts] of ride.fit)
      assert.equal(match.fit(target, now), watts);
  }
});

test("PowerBuffer replays the Python class", () => {
  for (const [r, steps] of vectors("powermatch.json").buffers.entries()) {
    const buffer = new PowerBuffer();
    for (const [i, [now, watts, start, end, average, frame]] of steps.entries()) {
      buffer.add(now, watts);
      assert.equal(buffer.average(start, end), average, `run ${r} step ${i}`);
      assert.deepEqual(buffer.frame(start, end), frame, `run ${r} step ${i}`);
    }
  }
});

test("FTMS Indoor Bike Data", () => {
  for (const [hex, expected] of vectors("protocol.json").bike) {
    let got;
    try {
      got = bikeData(bytes(hex));
    } catch {
      got = null;
    }
    assert.deepEqual(got, expected, hex);
  }
});

test("Cycling Power and CSC revolutions", () => {
  for (const [r, run] of vectors("protocol.json").revolutions.entries()) {
    const counter = new Revolutions();
    for (const [hex, now, expected] of run.packets) {
      let got;
      try {
        got = counter.parse(bytes(hex), run.power, run.wheel, now);
      } catch {
        got = null;
      }
      assert.deepEqual(got, expected, `run ${r} ${hex}`);
    }
  }
});

test("Heart Rate Measurement", () => {
  assert.equal(heartRate(Uint8Array.of(0, 132)), 132);
  assert.equal(heartRate(Uint8Array.of(1, 0x2c, 0x01)), 300);
  assert.equal(heartRate(Uint8Array.of(1, 90)), undefined);
  // Stored readings (range filter included) are checked in mobile-trainer.
});

test("FTMS features and control frames", () => {
  assert.deepEqual(ftmsFeatures(Uint8Array.of(0, 0, 0, 0, 8, 0, 0, 0)), {
    erg: true,
    grade: false,
    resistance: false,
  });
  assert.deepEqual(ftmsFeatures(Uint8Array.of(0, 0, 0, 0, 12, 32, 0, 0)), {
    erg: true,
    grade: true,
    resistance: true,
  });
  assert.equal(ftmsFeatures(Uint8Array.of(0, 0, 0, 0)), null);
  // Frames match tests/test_integration.py.
  assert.deepEqual([...control.power(200)], [5, 200, 0]);
  assert.deepEqual([...control.power(252)], [5, 252, 0]);
  assert.deepEqual([...control.resistance(12.5)], [4, 125, 0]);
  assert.deepEqual(
    [...control.grade(-1.5)],
    [17, ...Buffer.from(Int16Array.of(0, -150).buffer), 40, 51],
  );
  assert.deepEqual([...control.stop()], [8, 1]);
});
