import test from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { zipSync, strToU8 } from "fflate";
import { workout, findWorkout } from "../training.mjs";
import { kindOf } from "../levels.mjs";
import { reserve, RESERVE_FLOOR, withinLoad, easyEnough } from "../dose.mjs";
import { alternativesFor } from "../search.mjs";
import { variants, styleOf, learn, preference } from "../variety.mjs";
import { reconcile, emptyData, validate, bestEfforts, capability, match } from "../riderData.mjs";
import { activity, parseFile, importFiles } from "../historyImport.mjs";
import { sameRide } from "../outside.mjs";
import { loadByDay } from "../planner.mjs";
test("Aligned duplicate channels preserve the primary power and one load", () => {
  const primary = {
    ...files[0],
    tss: null,
    quality: 90,
    samples: [
      [0, 200, null, 80],
      [1, 210, null, 81],
      [2, 212, null, 82],
    ],
  };
  const watch = {
    ...files[1],
    samples: [
      [0, null, 151, 70],
      [1, null, 152, 72],
    ],
  };
  const [g] = reconcile([primary, watch]);
  assert.equal(g.best.tss, 64);
  assert.deepEqual(g.best.samples, [
    [0, 200, null, 80],
    [1, 210, null, 81],
    [2, 212, 151, 82],
  ]);
  assert.equal(g.best.streams.heart, watch.id);
  assert.equal(reconcile([primary, watch], { [watch.id]: { exclude: true } })[0].best.tss, null);
  assert.equal(primary.samples[2][2], null);
});
test("Backup validation rejects malformed records and time regressions", async () => {
  const a = await activity(
    {
      ...base,
      samples: [
        [0, 211],
        [1, 201],
      ],
    },
    "FIT",
    250,
  );
  const snapshot = JSON.parse(JSON.stringify({ ...emptyData(), rides: { [a.id]: a } }));
  assert.deepEqual(validate(snapshot), snapshot);
  assert.throws(() => validate({ ...snapshot, sync: { Files: null } }));
  assert.throws(() => validate({ ...snapshot, rides: [] }));
  snapshot.rides[a.id].samples.reverse();
  assert.throws(() => validate(snapshot));
});
const rows = variants(workout);
const base = { start: "2026-01-01T12:00:00Z", seconds: 3600, avgWatts: 200, tss: 64 };
const files = [...Array(5)].map((_, i) => ({
  ...base,
  id: "import-" + i,
  type: "Ride",
  quality: i,
  day: "2026-01-01",
  start: new Date(Date.parse(base.start) + i * 2000).toISOString(),
}));
test("All styles have a one-hour variant and pass full-trace constraints", () => {
  assert.equal(new Set(rows.filter((w) => w.durationMin === 60).map(styleOf)).size, 12);
  assert.equal(new Set(rows.map((w) => w.id)).size, rows.length);
  for (const w of rows) {
    assert.equal(w.durationSec, w.least * 60);
    assert.equal(
      Object.values(w.structure.bands).reduce((n, s) => n + s, 0),
      w.structure.work,
    );
    assert.ok(w.intervals.every((b) => b.durationSec > 0));
    assert.ok(w.zone === 2 ? easyEnough(w) : withinLoad(w.intervals, kindOf(w)));
    assert.ok(reserve(w.intervals) >= RESERVE_FLOOR);
    assert.equal(findWorkout(rows, w.id), w);
  }
});
test("Different style keeps category, comparable level and time", () => {
  const anchor = rows.find((w) => w.id === "aero-v1-eclipse-60");
  const other = alternativesFor(rows, anchor, "Different style");
  assert.ok(other.length);
  assert.ok(
    other.every(
      (w) =>
        w.styleName !== anchor.styleName &&
        w.durationMin === 60 &&
        w.zone === 4 &&
        Math.abs(w.level - anchor.level) <= 1,
    ),
  );
});
test("Preference learning stays inside its category and can be reset", () => {
  const w = rows.find((w) => w.id.startsWith("aero-v1-eclipse-")),
    fresh = emptyData().prefs,
    p = learn(fresh, w, 3);
  assert.ok(preference(w, p) > 0);
  assert.equal(preference({ ...w, zone: 5 }, p), 0);
  assert.equal(preference(w, fresh), 0);
});
test("Five copies yield one training contribution and honor overrides", () => {
  const [g] = reconcile(files);
  assert.equal(g.items.length, 5);
  assert.equal(g.best.id, "import-4");
  assert.equal(loadByDay([], [g.best]).get(g.best.day), 64);
  assert.equal(reconcile(files, { "import-2": { primary: true } })[0].best.id, "import-2");
  assert.equal(reconcile(files, { "import-2": { split: true } }).length, 2);
  assert.equal(reconcile(files, { "import-4": { exclude: true } })[0].best.id, "import-3");
  assert.equal(reconcile(files, { "import-4": { load: true } })[0].best.tss, null);
});
test("Partial recordings are reviewed. Back-to-back rides remain separate.", () => {
  const partial = { ...files[1], seconds: 400 };
  assert.equal(match(files[0], partial), "review");
  assert.equal(reconcile([files[0], partial])[1].review, files[0].id);
  assert.equal(reconcile([files[0], partial], { [partial.id]: { merge: files[0].id } }).length, 1);
  assert.equal(match(files[0], { ...files[1], start: "2026-01-01T13:00:00Z" }), "");
  assert.equal(sameRide({ ...base, id: "aero", start: Date.parse(base.start) }, files[1]), true);
});
test("Gaps and missing samples never become invented power", async () => {
  assert.equal(
    bestEfforts([
      [0, 300],
      [1, 300],
      [2, null],
      [3, 300],
      [4, 300],
      [6, 300],
    ])[5],
    undefined,
  );
  const a = await activity(
    { ...base, tss: null, seconds: 300, samples: Array.from({ length: 300 }, (_, i) => [i, 200, 140, 88]) },
    "FIT",
    250,
  );
  assert.equal(a.curve[300], 200);
  assert.equal(a.tss, 5);
  assert.equal(capability([a], Date.parse(a.start)).count, 1);
  assert.equal(capability([a], Date.parse(a.start) + 100 * 86400000).count, 0);
  assert.throws(() => validate({ version: 2 }));
  validate({ ...emptyData(), rides: { [a.id]: a } });
});
test("A CSV inside ZIP imports idempotently and cancellation commits nothing", async () => {
  const bytes = zipSync({ "history.csv": strToU8("start,seconds,avgWatts,tss\n2026-01-01T12:00:00Z,3600,200,64") });
  const f = new File([bytes], "export.zip"),
    c = new AbortController();
  const result = await importFiles([f, f], 250, c.signal, () => {});
  assert.equal(result.rides.length, 2);
  assert.equal(result.rides[0].id, result.rides[1].id);
  c.abort();
  await assert.rejects(importFiles([f], 250, c.signal, () => {}));
  await assert.rejects(parseFile("broken.fit", new Uint8Array(15)));
});
test("TCX reads timestamped cycling records and skips running", async () => {
  globalThis.DOMParser = DOMParser;
  try {
    const [a] = await parseFile(
      "test.tcx",
      strToU8(
        '<Activities><Activity Sport="Running"/><Activity Sport="Biking"><Lap><Trackpoint><Time>2026-01-01T12:00:00Z</Time><Watts>215</Watts></Trackpoint></Lap></Activity></Activities>',
      ),
    );
    assert.equal(a.samples[0][1], "215");
  } finally {
    delete globalThis.DOMParser;
  }
});
