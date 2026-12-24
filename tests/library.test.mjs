// The free workouts that come with the app (workouts/library.dat).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readLibrary } from "../library.mjs";
import { copyOf } from "../search.mjs";
import { workout } from "../training.mjs";

const packed = readFileSync(new URL("../workouts/library.dat", import.meta.url));

test("every workout in the app can be ridden", async () => {
  const rows = await readLibrary(new Response(packed));
  assert.ok(rows.length > 4000);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  for (const row of rows) {
    assert.match(row.id, /^Domestique:.+\.zwo$/);
    assert.equal(row.source, "Domestique");
    assert.ok(row.name && row.blocks.length);
    for (const [, seconds, percent] of row.blocks)
      assert.ok(seconds > 0 && percent > 0 && percent <= 400, row.id);
    assert.ok(workout(row).durationSec > 0);
  }
});

test("a missing file says what to do", async () => {
  await assert.rejects(readLibrary(new Response("", { status: 404 })), /Install Aero again/);
});

test("only workouts that are the same in every block count as one", async () => {
  const rows = (await readLibrary(new Response(packed))).map(workout);
  const blocks = (w) => w.name + JSON.stringify(w.intervals.map((b) => [b.durationSec, b.pctFtp, b.cadenceTarget ?? null]));
  const once = new Set(rows.map(copyOf)).size;
  assert.equal(once, new Set(rows.map(blocks)).size);
  assert.ok(once > 3500 && once < rows.length);
});
