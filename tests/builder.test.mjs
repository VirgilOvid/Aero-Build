import assert from "node:assert/strict";
import test from "node:test";
import { listed } from "../filters.mjs";
import { FOCUSED, ROWS, originalRide } from "../focused.mjs";
import { extractRecipe } from "../builder.mjs";
import { limits, reserve, response, suitsRider, withinLoad } from "../dose.mjs";
import { kindOf, PROGRESS } from "../levels.mjs";
import { namedRecipe, rename } from "../names.mjs";
import { copyOf, isTest, libraryId, parseQuery, recommend, searchLibrary } from "../search.mjs";
import { readSettings } from "../shared/checks.ts";
import { STELLAR } from "../stellar.mjs";
import { findWorkout, fitWorkout, stepLength, workout, zone } from "../training.mjs";

const catalog = FOCUSED.map(workout);
const byId = (key) => findWorkout(catalog, "aero-" + key);
const phase = (w, name) => w.intervals.filter((b) => b.phase === name);
const seconds = (blocks) => blocks.reduce((s, b) => s + b.durationSec, 0);

test("Sagitta changes work, recovery, sets and power together, even with nine reps", () => {
  const hour = byId("sagitta");
  const long = fitWorkout(hour, 90);
  assert.equal(phase(stepLength(hour, -1), "work").length, 4);
  for (const [ride, count, duration, power, rest] of [[hour, 5, 360, 100, 150], [long, 9, 300, 96, 135]]) {
    assert.equal(phase(ride, "work").length, count);
    assert.ok(phase(ride, "work").every((b) => b.durationSec === duration && b.pctFtp === power));
    assert.ok(phase(ride, "recovery").every((b) => b.durationSec === rest));
    assert.equal(ride.intervals[0].phase, "warmup");
    assert.equal(ride.intervals.at(-1).phase, "cooldown");
    assert.equal(ride.intervals[ride.intervals.findLastIndex((b) => b.phase === "work") + 1].phase, "taper");
    assert.equal(ride.zones[4], count * duration);
  }
  const split = long.intervals.findIndex((b) => b.phase === "set-rest");
  assert.equal(phase(long, "set-rest").length, 1);
  assert.equal(long.intervals[split].durationSec, 300);
  assert.equal(long.intervals.slice(0, split).filter((b) => b.phase === "work").length, 5);
  assert.equal(phase(long, "recovery").length, 7);
  assert.equal(long.durationSec, 5400);
  assert.deepEqual([hour.ifVal, hour.tss, long.ifVal, long.tss], [.86, 74, .82, 102]);
  assert.ok(long.tss <= limits("threshold", 90).maxTss);
  assert.strictEqual(fitWorkout(fitWorkout(hour, 105), 90), long);
  assert.strictEqual(fitWorkout(long, 60), hour);
});

test("long VO₂ workouts have a finite core and deliberately placed easy work", () => {
  const ride = fitWorkout(byId("milky-way"), 75);
  assert.equal(ride.durationSec, 4500);
  assert.equal(ride.zones[5], 1200);
  assert.ok(seconds(phase(ride, "preload")) <= 600);
  assert.ok(seconds(phase(ride, "endurance")) > 0);
  assert.ok(phase(ride, "endurance").every((b) => b.zone === 2 && b.durationSec <= 302));
  assert.equal(ride.intervals.at(-1).phase, "cooldown");
  assert.ok(withinLoad(ride.intervals, "vo2"));
  assert.deepEqual([ride.ifVal, ride.tss], [.80, 81]);
});

test("clusters and over-unders keep whole cycles with no extra float after the last effort", () => {
  for (const [id, on, off] of [["carina-nebula", 30, 15], ["soul-nebula", 30, 30], ["crescent-nebula", 40, 20]]) {
    const ride = fitWorkout(byId(id), 75);
    const work = phase(ride, "work");
    assert.ok(work.length >= 10 && work.every((b) => b.durationSec === on));
    assert.equal(phase(ride, "recovery").length, work.length - 1);
    assert.ok(phase(ride, "recovery").every((b) => b.durationSec === off || b.durationSec >= 180));
    assert.equal(ride.zones[5], work.length * on);
  }
  const steps = phase(fitWorkout(byId("cetus"), 75), "work");
  assert.ok(steps.length && steps.length % 2 === 0);
  steps.forEach((b, i) => assert.ok(i % 2 ? b.pctFtp > 100 && b.durationSec === 60 : b.pctFtp === 95 && b.durationSec === 120));
});

test("historical calendars retain their exact steps while new requests at the same duration use load limits", () => {
  const id = "aero-aquarius";
  const old = findWorkout(catalog, id + "@135");
  const steps = (w) => w.intervals.map((b) => [b.name, b.durationSec, b.pctFtp]);
  assert.deepEqual(steps(old), originalRide(ROWS.get(id), 135));
  const saved = findWorkout(catalog, id + "~b1@135");
  assert.equal(saved.durationMin, 135);
  assert.notDeepEqual(steps(old), steps(saved));
  assert.equal(stepLength(saved, 1), null);
  assert.equal(stepLength(saved, -1).durationMin, 75);
  for (const base of catalog) {
    const w = fitWorkout(base, base.durationMin);
    if (PROGRESS[kindOf(w)]) assert.ok(withinLoad(w.intervals, kindOf(w)), w.id);
    assert.deepEqual(findWorkout(catalog, w.id).intervals, w.intervals);
    assert.strictEqual(findWorkout(catalog, base.id), base);
  }
});

test("the theme and profile overrides cannot rename a prescription, change its category or break IDs", () => {
  assert.deepEqual(Object.keys(STELLAR).sort(), FOCUSED.map((r) => r.id).sort());
  const base = byId("sagitta");
  const long = fitWorkout(base, 90);
  const workoutNames = rename({}, base.id, "  Ramp Test Over-unders  ");
  const saved = readSettings(JSON.parse(JSON.stringify({ profile: { workoutNames } })));
  const fresh = FOCUSED.map((r) => workout(namedRecipe(r, saved.profile.workoutNames)));
  const renamed = findWorkout(fresh, long.id);
  assert.equal(renamed.name, "Ramp Test Over-unders");
  assert.equal(renamed.technicalName, "Threshold 9×5 · 96% FTP · 2:15/5:00 recovery · 90 min");
  assert.equal(renamed.technicalName, long.technicalName);
  assert.equal(libraryId(renamed.id), base.id);
  assert.equal(copyOf(long), copyOf(renamed));
  assert.equal(isTest(renamed), false);
  assert.equal(searchLibrary([renamed], parseQuery("over-unders")).length, 0);
  assert.equal(searchLibrary(fresh, parseQuery('"Ramp Test Over-unders"'))[0].id, base.id);
  assert.equal(stepLength(renamed, 1).name, renamed.name);
  assert.deepEqual(rename(workoutNames, base.id, ""), {});
  assert.equal(base.name, "Sagitta");
});

test("HR zone seconds and high oxygen time match independent one-second simulation including recovery", () => {
  const blocks = [{ durationSec: 240, pctFtp: 120 }, { durationSec: 90, pctFtp: 45 }, { durationSec: 50, pctFtp: 130 }];
  const m = response(blocks, { maxHr: 200, lthr: 180, ftpToMapRatio: .8 });
  let hr = 50, oxygen = 35, high = 0;
  const zones = [0, 0, 0, 0, 0];
  for (const b of blocks) {
    const heart = Math.min(100, 42 + .48 * b.pctFtp);
    const target = Math.min(100, 10 + .72 * b.pctFtp);
    for (let i = 0; i < b.durationSec; i++) {
      hr += (heart - hr) * (1 - Math.exp(-1 / (heart > hr ? 75 : 90)));
      oxygen += (target - oxygen) * (1 - Math.exp(-1 / (target > oxygen ? 38 : 45)));
      if (oxygen >= 90) high++;
      zones[[60, 70, 80, 90].filter((edge) => hr >= edge).length]++;
    }
  }
  assert.deepEqual(m.hrZoneSec, zones);
  assert.ok(high > 0 && high < 290);
  assert.equal(m.vo2At90Sec, high);
  assert.ok(response(blocks, { ftpToMapRatio: .7 }).vo2At90Sec < high);
});

test("a depleted reserve rules out automatic picks without hiding the ride in search", () => {
  const blocks = [120, 50, 120].map((pctFtp) => ({ pctFtp, durationSec: 60 }));
  const profile = { ftp: 250, cpWatts: 250, wPrime: 15000 };
  assert.ok(Math.abs(reserve(blocks, profile) - (1 - .2 * (1 + Math.exp(-.5)))) < 1e-9);
  const rider = { ftp: 250, wPrime: 1000 };
  const w = byId("milky-way");
  const query = parseQuery("45 min vo2");
  assert.ok(suitsRider(w, profile));
  assert.equal(suitsRider(w, rider), false);
  assert.equal(recommend([w], query, {}, [], { rider }).primaryId, undefined);
  assert.equal(searchLibrary([w], query, { rider })[0].id, w.id);
  assert.equal(suitsRider(fitWorkout(byId("sagitta"), 90), { experience: "beginner" }), false);
});

test("zone boundaries and unrounded load limits are applied before display rounding", () => {
  assert.deepEqual([54.9, 55, 75, 76, 87, 88, 94.9, 95, 105, 106, 120, 121, 150, 151].map(zone),
    [1, 2, 2, 3, 3, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
  assert.equal(withinLoad([{ pctFtp: 90.01, durationSec: 3600 }], "threshold"), false);
  const w = byId("sagitta");
  const ladder = { ...w, intervals: w.intervals.map((b, i) => i === 5 ? { ...b, pctFtp: 96 } : b) };
  assert.equal(extractRecipe(ladder, "threshold"), null);
});

test("the long endurance ceiling falls and long easy rides stay out of automatic recovery", () => {
  const long = fitWorkout(byId("hayabusa"), 180);
  assert.ok(long.ifVal <= .66);
  assert.equal(kindOf(long), "endurance");
  assert.equal(suitsRider(findWorkout(catalog, "aero-ceres~b1@90"), {}), false);
  assert.equal(suitsRider(fitWorkout(byId("ceres"), 60), {}), true);
});

test("the duration menu, typed search and IDs agree across the entire native catalog", () => {
  let count = 0, distinct = 0;
  for (let minutes = 15; minutes <= 240; minutes += 15) {
    const rows = searchLibrary(catalog, parseQuery(minutes + " min"));
    assert.deepEqual(rows.map((w) => libraryId(w.id)).sort(),
      catalog.filter((w) => minutes >= w.least && minutes <= w.longest).map((w) => w.id).sort());
    if (minutes < 30) {
      assert.deepEqual(rows.map(kindOf).sort(), ["anaerobic", "sprint", "vo2"]);
      for (const ride of rows) {
        assert.equal(seconds(phase(ride, "warmup")), 360);
        assert.equal(phase(ride, "work").length, 3);
        assert.ok(seconds(phase(ride, "cooldown")) >= 180);
      }
    }
    if (minutes > 180) {
      assert.deepEqual(rows.map((w) => w.name).sort(), ["Galileo", "Magellan", "Rosetta", "Voyager"]);
      assert.ok(rows.every((w) => kindOf(w) === "endurance"));
    }
    for (const ride of rows) {
      assert.equal(ride.durationSec, 60 * minutes);
      assert.equal(findWorkout(catalog, ride.id).durationSec, 60 * minutes);
      assert.ok(ride.zone !== 5 || minutes <= 75);
      assert.ok(ride.zone < 6 || minutes <= 60);
      assert.equal(!!stepLength(ride, -1), minutes > ride.least);
      assert.equal(!!stepLength(ride, 1), minutes < ride.longest);
    }
    count += rows.length;
    distinct += listed(rows, { ranges: {}, favorites: [], copyOf }).length;
  }
  assert.equal(count, 1037);
  assert.equal(distinct, 866);
  for (const q of ["exactly 50 min", "15 min endurance", "3 hours vo2", "4 hours threshold", "5 hours"]) {
    assert.deepEqual(searchLibrary(catalog, parseQuery(q)), [], q);
  }
  for (const ride of catalog) {
    assert.equal(fitWorkout(ride, 50), ride);
    assert.equal(fitWorkout(ride, ride.longest + 15, true), ride);
  }
});

test("convergent profiles share a result but keep their own names, IDs and favorites", () => {
  const pair = ["aquarius", "corvus"].map((key) => fitWorkout(byId(key), 60));
  assert.notEqual(pair[0].id, pair[1].id);
  const options = { favorites: [], ranges: {}, copyOf };
  assert.deepEqual(listed(pair, options), [pair[0]]);
  assert.deepEqual(listed(pair, { ...options, favorites: ["aero-corvus"], onlyFavorites: true }), [pair[1]]);
  assert.equal(searchLibrary(catalog, parseQuery("Corvus 60 min"))[0].id, pair[1].id);
  assert.notEqual(copyOf(byId("aquarius")), copyOf(byId("corvus")));
});
