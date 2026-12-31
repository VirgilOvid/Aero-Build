import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarOf, matchSessions } from "../sessions.mjs";
import { deeds, distance, hasRoute, kindOf, loadDone, missing, totals } from "../totals.mjs";

const at = (day, time = "08:00") => day + `T${time}:00Z`;
const activity = (id, day, type, more) => ({ id, day, start: at(day), seconds: 3600, type, ...more });
const ride = (id, day, more) => ({ id, dateLabel: day, start: Date.parse(at(day)), seconds: 3600, ...more });
const december = (logs, activities) => totals(deeds({ logs, activities, from: "2026-12-01", to: "2026-12-31" }));
const counts = (rows) => rows.map(({ kind, count }) => [kind, count]);

test("every type of Intervals.icu has a name", () => {
  const kinds = {
    Ride: "outdoor", GravelRide: "outdoor", MountainBikeRide: "outdoor", EBikeRide: "outdoor", VirtualRide: "indoor",
    Run: "run", TrailRun: "run", VirtualRun: "run", Swim: "swim", OpenWaterSwim: "swim", Walk: "walk", Hike: "walk",
    WeightTraining: "strength", NordicSki: "ski", Rowing: "row", Yoga: "other", Workout: "other",
  };
  for (const [type, kind] of Object.entries(kinds)) assert.equal(kindOf({ type }), kind, type);
  assert.equal(kindOf({ type: "Ride", trainer: true }), "indoor");
  assert.equal(kindOf({ type: "Run", trainer: true }), "run");
  assert.equal(kindOf({ type: null, source: "STRAVA" }), "strava");
  assert.equal(kindOf({ type: "Run", source: "STRAVA" }), "run");
  assert.equal(kindOf({}), "other");
});

test("a month counts Aero's rides and everything else once", () => {
  const logs = [
    ride("a", "2026-12-02"),
    ride("b", "2026-12-04"),
    ride("before", "2026-11-30"),
    // The planned ride of its day, but outside
    ride("icu-i5", "2026-12-06", { outside: "Along the river" }),
    ride("icu-gone", "2026-12-07", { outside: "No longer there" }),
  ];
  const activities = [
    activity("i1", "2026-12-02", "VirtualRide"), // The upload of "a"
    activity("i2", "2026-12-02", "Run", { start: at("2026-12-02", "17:00") }),
    activity("i3", "2026-12-03", "Swim"),
    activity("i4", "2026-12-31", "TrailRun"),
    activity("i5", "2026-12-06", "GravelRide"),
    activity("i6", "2027-01-01", "Run"),
  ];
  assert.deepEqual(counts(december(logs, activities)), [["indoor", 2], ["outdoor", 2], ["run", 2], ["swim", 1]]);
  assert.deepEqual(december([], []), []);
});

test("each kind has its time and its distance", () => {
  const logs = [
    ride("a", "2026-12-02", { seconds: 3500 }),
    ride("icu-i5", "2026-12-06", { seconds: 7000, outside: "Along the river" }),
  ];
  const activities = [
    activity("i1", "2026-12-02", "VirtualRide", { meters: 30000 }), // The upload of "a"
    activity("i5", "2026-12-06", "GravelRide", { seconds: 7000, meters: 41000 }),
    activity("i6", "2026-12-09", "Ride", { seconds: 5000, meters: 20000 }),
    activity("i7", "2026-12-10", "Run", { seconds: 2314, meters: 8047 }),
    activity("i8", "2026-12-11", "WeightTraining", { seconds: null, meters: null }),
  ];
  assert.deepEqual(december(logs, activities), [
    { kind: "indoor", count: 1, seconds: 3500, meters: 30000 },
    { kind: "outdoor", count: 2, seconds: 12000, meters: 61000 },
    { kind: "run", count: 1, seconds: 2314, meters: 8047 },
    { kind: "strength", count: 1, seconds: 0, meters: 0 },
  ]);
});

test("a day knows which activity a ride is", () => {
  const river = activity("i5", "2026-12-06", "GravelRide", { meters: 41000 });
  const run = activity("i6", "2026-12-06", "Run", { start: at("2026-12-06", "17:00") });
  // Another device saw the same ride. It isn't shown again.
  const watch = activity("i7", "2026-12-06", "Ride", { meters: 40000 });
  const log = ride("icu-i5", "2026-12-06", { outside: "Along the river" });
  const day = deeds({ logs: [log], activities: [watch, river, run], from: "2026-12-06", to: "2026-12-06" });
  assert.deepEqual(day.map((d) => [d.id, d.kind, d.activity]), [["icu-i5", "outdoor", river], ["i6", "run", run]]);
});

test("the load of a month has every ride once, also from other apps", () => {
  const load = (logs, activities) => loadDone([{ did: deeds({ logs, activities, from: "2026-12-01", to: "2026-12-31" }), sessions: [] }]);
  const aero = ride("a", "2026-12-02", { tss: 50 });
  const outdoor = activity("i2", "2026-12-03", "GravelRide", { tss: 80 });
  const both = ride("b", "2026-12-04", { tss: 60 });
  const upload = activity("i3", "2026-12-04", "VirtualRide", { tss: 63 });
  const river = ride("icu-i4", "2026-12-05", { outside: "Along the river", tss: 70 });
  const planned = activity("i4", "2026-12-05", "Ride", { tss: 72 });
  const unknown = [
    activity("i5", "2026-12-06", "Ride", { tss: null }),
    activity("i6", "2026-12-07", null, { source: "STRAVA", seconds: null, tss: null }),
  ];

  assert.equal(load([aero], []), 50);
  assert.equal(load([], [outdoor]), 80, "a ride that only Intervals.icu has");
  assert.equal(load([both], [upload]), 60, "an upload is the same ride");
  assert.equal(load([river], [planned]), 70, "so is a ride outside that is the planned one");
  assert.equal(load([ride("c", "2026-12-08", { tss: null })], unknown), 0, "nobody knows the load");
  assert.equal(load([aero, both, river], [outdoor, upload, planned, ...unknown]), 260);
  assert.equal(load([], []), 0);

  // The plan has no runs or swims here, so they are extra.
  const others = ["Run", "Swim", "WeightTraining"].map((type, i) => activity("o" + i, "2026-12-09", type, { tss: 40 }));
  assert.equal(load([aero], [outdoor, ...others]), 130);
  // Files can have decimals: 0.1 + 0.2 isn't 0.3.
  assert.equal(load([], [activity("f1", "2026-12-10", "Ride", { tss: 40.1 }), activity("f2", "2026-12-11", "Ride", { tss: 30.2 })]), 70);
});

test("a run of the plan counts once, with its session", () => {
  const profile = { runPace: 285, swimPace: 105 };
  const session = (day, workout, more) => ({ day, workout, plan: 1, phase: "Build", week: 1, weekRole: "Build", ...more });
  const plan = {
    a: session("2026-12-08", "run.easy.40"),
    b: session("2026-12-10", "swim.easy.30.8x100", { done: true }), // Checked off, and no other app has it
    c: session("2026-12-11", "run.easy.40"), // Missed
  };
  const activities = [
    activity("r1", "2026-12-08", "Run", { seconds: 2400, tss: 41 }),
    activity("r2", "2026-12-08", "Ride", { start: at("2026-12-08", "17:00"), tss: 80 }),
    activity("r3", "2026-12-14", "Run", { seconds: 2400, tss: 38 }), // Extra
  ];
  const today = "2026-12-20";
  const sessions = matchSessions(plan, activities, { from: "2026-12-01", today, profile });
  assert.equal(sessions.a.by, "r1");
  const shown = calendarOf(sessions, profile, today);
  const days = Array.from({ length: 20 }, (_, i) => "2026-12-" + String(i + 1).padStart(2, "0")).map((day) => ({
    did: deeds({ logs: [], activities, from: day, to: day }),
    sessions: shown[day] ?? [],
  }));
  const swim = shown["2026-12-10"][0].workout.tss;
  assert.ok(swim > 0);
  assert.equal(loadDone(days), 41 + 80 + swim);
});

test("distances in the rider's units", () => {
  assert.deepEqual(distance(8047, true, "run"), ["5", "mi"]);
  assert.deepEqual(distance(8047, false, "run"), ["8", "km"]);
  assert.deepEqual(distance(29290, true, "outdoor"), ["18.2", "mi"]);
  assert.deepEqual(distance(216300, false, "outdoor"), ["216", "km"]);
  assert.deepEqual(distance(1500, false, "swim"), [(1500).toLocaleString(), "m"]);
  assert.deepEqual(distance(1500, true, "swim"), [(1640).toLocaleString(), "yd"]);
  for (const none of [0, null, undefined, 20]) assert.equal(distance(none, false, "run"), null);
});

test("only an activity outdoors can have a map", () => {
  const known = { map: true, type: "Ride", trainer: false };
  assert.equal(hasRoute(known), true);
  assert.equal(hasRoute({ ...known, type: "Run" }), true);
  for (const change of [{ map: false }, { trainer: true }, { type: "VirtualRide" }, { type: "VirtualRun" }, { type: null }])
    assert.equal(hasRoute({ ...known, ...change }), false, JSON.stringify(change));
});

test("the calendar asks only for the days that aren't there yet", () => {
  assert.equal(missing("2026-11-01", ""), null, "nothing is loaded yet");
  assert.equal(missing("2026-11-01", "2026-09-26"), null);
  assert.equal(missing("2026-09-26", "2026-09-26"), null);
  assert.deepEqual(missing("2026-09-01", "2026-09-26"), { from: "2026-09-01", day: "2026-09-25" });
  assert.deepEqual(missing("2026-02-01", "2026-03-01"), { from: "2026-02-01", day: "2026-02-28" });
});
