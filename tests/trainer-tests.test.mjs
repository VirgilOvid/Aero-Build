import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trainerTests } from "../workouts/trainer-tests.mjs";
import { workout } from "../training.mjs";
import { coachQuery, recommend, alternativesFor } from "../search.mjs";

test("Trainer Check variants preserve the benchmark, recovery and file targets", () => {
  const family = trainerTests.map(workout);
  assert.deepEqual(
    family.map((w) => w.durationSec),
    [900, 1800, 2700],
  );
  assert.equal(new Set(family.map((w) => w.id)).size, 3);
  assert.equal(new Set(family.map((w) => JSON.stringify(w.intervals))).size, 3);
  for (const [index, row] of trainerTests.entries()) {
    const ride = family[index];
    assert.ok(ride.ifVal <= 0.76 && ride.peak <= 110);
    assert.ok(index === 0 || ride.level > family[index - 1].level);
    assert.deepEqual(
      row.blocks.slice(0, 14),
      trainerTests[0].blocks.slice(0, 14),
    );
    assert.deepEqual(row.blocks.slice(-2), trainerTests[0].blocks.slice(-2));
    for (const [i, [, duration, power]] of row.blocks.entries())
      if (power >= 100) {
        assert.ok(duration <= 30);
        assert.ok(
          row.blocks[i + 1][1] >= duration && row.blocks[i + 1][2] <= 55,
        );
      }
    const xml = readFileSync(
      new URL("../workouts/" + row.id + ".zwo", import.meta.url),
      "utf8",
    );
    const blocks = [
      ...xml.matchAll(/Duration="(\d+)" Power="([.\d]+)" Cadence="(\d+)"/g),
    ].map(([, s, p, r]) => [+s, Math.round(p * 100), r]);
    assert.deepEqual(
      blocks,
      row.blocks.map((b) => b.slice(1)),
    );
  }
  assert.deepEqual(
    recommend(family, coachQuery("any duration hard")).matches,
    [],
  );
  assert.deepEqual(alternativesFor(family, family[1], "Shorter"), [family[0]]);
});
