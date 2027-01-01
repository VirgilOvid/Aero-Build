import test from "node:test";
import assert from "node:assert/strict";
import { generate, objectives, signature, selections } from "../compose.mjs";
import { fillUp, findWorkout, workout } from "../training.mjs";
import { kindOf, intervalEffort } from "../levels.mjs";
import { suitsRider, withinLoad } from "../dose.mjs";
import { pickWorkout } from "../planner.mjs";
import { createHash } from "node:crypto";
import { profiles } from "../compose.mjs";
import { variants } from "../variety.mjs";
test("desktop prescription checks support aerobic work blocks without interval bands", () => {
  const rides = generate(workout, { kind: "endurance", min: 60 });
  assert.ok(rides.length > 0);
  for (const w of rides) {
    assert.ok(w.structure.work > 0);
    assert.ok(withinLoad(w.intervals, kindOf(w)), w.id);
  }
  const steady = (minutes, pctFtp) => [{ durationSec: minutes * 60, pctFtp }];
  assert.equal(withinLoad(steady(60, 75), "endurance"), false);
  assert.equal(withinLoad(steady(60, 50), "recovery"), true);
  assert.equal(withinLoad(steady(61, 50), "recovery"), false);
  assert.equal(withinLoad(steady(60, 50), "unknown"), false);
});

const make = (opts = {}) => generate(workout, { kind: "sweet", min: 60, ...opts });
const main = (w) => w.intervals.filter((b) => b.phase === "work").map((b) => [b.durationSec, b.pctFtp]);
const riderFor = (style) => ({
  experience: "intermediate",
  ftp: 250,
  variety: { mode: "Familiar", scores: { ["sweet/" + style]: 5 } },
});
test("one objective, one hour, at least 20 different main efforts even if all rests are ignored", () => {
  const a = make();
  assert.ok(new Set(a.map((w) => JSON.stringify(main(w)))).size >= 20);
  assert.ok(new Set(a.map((w) => signature(w).replaceAll(/r\d+/g, ""))).size >= 20);
  assert.ok(new Set(a.map((w) => w.styleName)).size >= 8);
  const previous = new Set(a.map(signature));
  const next = make({ recent: a, seed: 1 });
  assert.ok(next.length >= 10);
  assert.ok(next.every((w) => !previous.has(signature(w))));
});
test("preferences alter construction, including time distribution, before ranking", () => {
  const a = make({ rider: riderFor("Ramped") }),
    b = make({ rider: riderFor("Sustained") });
  assert.equal(a[0].styleName, "Ramped");
  assert.equal(b[0].styleName, "Sustained");
  assert.notDeepEqual(a.map((w) => w.id).sort(), b.map((w) => w.id).sort());
  const dose = (min) => make({ min, style: "Ramped" })[0].structure.work;
  assert.ok(dose(45) < dose(60) && dose(60) < dose(90));
  const clustered = make({ style: "Clustered" });
  assert.ok(clustered.length);
  for (const w of clustered)
    assert.ok(w.intervals.some((b) => b.phase === "recovery" && b.durationSec <= 45 && b.pctFtp === 62));
  const peaks = make({ style: "Peaking" });
  assert.ok(peaks.length);
  for (const w of peaks) {
    const power = main(w).map((e) => e[1]);
    assert.ok(Math.max(...power) > Math.max(power[0], power.at(-1)));
  }
});
test("a composed ride that a plan made longer is found again, also on another device", () => {
  const rider = { ftp: 220, weightKg: 75, experience: "intermediate" };
  const levels = { endurance: 3.5, tempo: 3, sweet: 3, threshold: 2.6, vo2: 2.4, anaerobic: 2.2, sprint: 2.4 };
  let longer = 0;
  for (const ride of selections(workout, rider, levels, 20820))
    for (const minutes of [75, 120, 180]) {
      const fitted = fillUp(ride, minutes);
      if (fitted.id === ride.id) continue;
      longer++;
      const found = findWorkout([], fitted.id);
      assert.deepEqual([found?.id, found?.intervals], [fitted.id, fitted.intervals], fitted.id);
    }
  assert.ok(longer > 50);
  assert.equal(findWorkout([], "gen1-sweet-60-1-9999-600-0-90~f1@120"), undefined);
});
test("planner considers a later preferred effort with the same work and intensity", () => {
  const a = findWorkout([], "gen1-sweet-60-1-3-600-0-91");
  const b = findWorkout([], "gen1-sweet-60-3-3-600-0-91");
  assert.ok(a && b);
  const pick = (style) =>
    pickWorkout({
      library: [a, b],
      category: "sweet",
      limit: 60,
      only: true,
      experience: "intermediate",
      recent: {},
      last: {},
      aim: () => intervalEffort(a, "sweet"),
      fits: () => true,
      rider: riderFor(style),
    })[0];
  assert.equal(pick("Ramped").id, a.id);
  assert.equal(pick("Pyramid").id, b.id);
});
test("every duration and experience respects full trace, correct category, original playback and rider limits", () => {
  for (const experience of ["beginner", "intermediate", "experienced"]) {
    const rider = { experience, ftp: 250 };
    const rows = selections(workout, rider, {}, 20814);
    assert.deepEqual(new Set(rows.map(kindOf)), new Set(Object.keys(objectives)));
    assert.equal(rows.length, new Set(rows.map((w) => w.id)).size);
    for (const w of rows) {
      assert.equal(w.id.split("-")[1], kindOf(w));
      assert.equal(
        w.intervals.reduce((s, b) => s + b.durationSec, 0),
        w.least * 60,
      );
      assert.ok(w.intervals.every((b) => Number.isInteger(b.durationSec) && b.durationSec > 0));
      assert.ok(suitsRider(w, rider, {}));
      assert.deepEqual(findWorkout([], w.id).intervals, w.intervals);
    }
  }
  assert.equal(findWorkout([], "gen1-sweet-60-1-9999-600-0-90"), undefined);
  assert.deepEqual(make({ kind: "sprint", min: 90 }), []);
  assert.deepEqual(make({ kind: "sweet", style: "Microbursts" }), []);
  assert.deepEqual(make({ kind: "vo2", rider: { ftp: 300, cpWatts: 160, wPrime: 1000 } }), []);
});

// A plan and a ride only keep the ID. If this fails, saved rides changed: make a new version of the ID.
test("saved rides keep their steps in every later version", () => {
  const steps = (w) => w.id + w.intervals.map((b) => [b.durationSec, b.pctFtp, b.phase].join()).join(";");
  const digest = (rows) => createHash("sha256").update(rows.map(steps).join("\n")).digest("hex").slice(0, 16);
  const saved = Object.entries(objectives).flatMap(([kind, [, low, high, , styles]]) =>
    styles.flatMap((style) =>
      Array.from({ length: 12 }, (_, pattern) => {
        const [sets, seconds] = { vo2: [4, 180], anaerobic: [6, 30], sprint: [6, 15] }[kind] ?? [3, 480];
        const id = ["gen1", kind, 60, profiles.indexOf(style), sets, seconds, pattern, Math.round((low + high) / 2)].join("-");
        return findWorkout([], id) ?? [];
      }).flat(),
    ),
  );
  assert.equal(saved.length, 648);
  assert.equal(digest(saved), "7c79aadb5a8219c3");
  const recipes = variants(workout);
  assert.equal(recipes.length, 39);
  assert.equal(digest(recipes), "a5ca2bb2cc331607");
});
