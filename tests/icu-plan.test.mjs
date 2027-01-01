// The plan as text for the calendar of Intervals.icu. What the text can say is from its guide:
// https://forum.intervals.icu/t/123701
import assert from "node:assert/strict";
import test from "node:test";
import { BUILTIN } from "../builtin.mjs";
import { FOCUSED } from "../focused.mjs";
import { codeOf, eventsOf, planned, rideText, sportText, stateOfPlan, timeText, withoutPace } from "../icuPlan.mjs";
import { offersOf } from "../offers.mjs";
import { createRampTestWorkout } from "../planner.mjs";
import { calendarOf } from "../sessions.mjs";
import { sportWorkout } from "../sports.mjs";
import { workout as buildWorkout } from "../training.mjs";
import { variants } from "../variety.mjs";

const paces = { runPace: 285, swimPace: 105 };
const TIME = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/;
const AIM = new RegExp(
  "^(?:" +
    [
      "(?<free>free)", "(?<rest>intensity=rest)", "(?<at>\\d+)w(?: \\d+(?:-\\d+)?rpm)?", "ramp (?<from>\\d+)w-(?<to>\\d+)w(?: \\d+(?:-\\d+)?rpm)?",
      "\\d+-\\d+% pace", "\\d+:\\d\\d/(?:km|mi|100m|100y) pace",
    ].join("|") + ")$",
);
/** Reads the text as Intervals.icu does: [{ sec, meters, …what it aims for }] */
function read(text) {
  const steps = [];
  for (const block of text.split("\n\n")) {
    const lines = block.split("\n");
    const head = lines[0].startsWith("- ") ? "" : lines.shift();
    assert.match(head, /^(?:|Warmup|Main|Cooldown|Main \d+x)$/);
    assert.ok(lines.length);
    const some = lines.map((line) => {
      const words = line.match(/^- (.+)$/)[1].split(" ");
      const at = words.findIndex((word) => /^(?:\d+(?:mtr|yrd)|(?:\d+[hms])+)$/.test(word));
      assert.ok(at >= 0, line);
      const label = words.slice(0, at).join(" ");
      // Anything with a number would be read as a length.
      assert.doesNotMatch(label, /\d/);
      const aim = words.slice(at + 1).join(" ");
      assert.ok(label ? !aim : AIM.test(aim), line);
      const [, h = 0, m = 0, s = 0] = TIME.exec(words[at]) ?? [];
      return { sec: h * 3600 + m * 60 + +s, meters: parseInt(words[at]) * /mtr|yrd/.test(words[at]), label, aim, ...AIM.exec(aim)?.groups };
    });
    for (let i = 0; i < (Number(head.match(/(\d+)x$/)?.[1]) || 1); i++) steps.push(...some);
  }
  return steps;
}

test("a length is in hours, minutes and seconds", () => {
  assert.deepEqual([45, 60, 90, 3600, 3900, 3725].map(timeText), ["45s", "1m", "1m30s", "1h", "1h5m", "1h2m5s"]);
});

test("every ride keeps its time and its work", () => {
  for (const w of [...[...FOCUSED, ...BUILTIN].map(buildWorkout), ...variants(buildWorkout)]) {
    const steps = read(rideText(w, 237));
    const sum = (list, of) => list.reduce((n, x) => n + of(x), 0);
    assert.equal(sum(steps, (s) => s.sec), sum(w.intervals, (b) => b.durationSec), w.name);
    const work = sum(steps, (s) => s.sec * (s.at ? +s.at : (+s.from + +s.to) / 2));
    const planned = sum(w.intervals, (b) => (b.durationSec * b.pctFtp * 237) / 100);
    assert.ok(Math.abs(work / planned - 1) < 0.005, `${w.name}: ${work / planned}`);
  }
});

test("a ride in the words of Intervals.icu", () => {
  const block = (name, durationSec, pctFtp, more) => ({ name, durationSec, pctFtp, cadenceTarget: null, zone: 2, ...more });
  const sets = [1, 2, 3].flatMap((n) => [block("VO₂ max " + n, 240, 110, { cadenceTarget: "95" }), block("Recovery", 180, 50)]);
  const ride = { id: "x", intervals: [block("Warm-up", 600, 55), ...sets, block("Endurance", 900, 70), block("Cool-down", 300, 45)] };
  assert.equal(rideText(ride, 200), "Warmup\n- 10m 110w\n\nMain 3x\n- 4m 220w 95rpm\n- 3m 100w\n\nMain\n- 15m 140w\n\nCooldown\n- 5m 90w");
  assert.equal(rideText({ id: "x", intervals: [block("Endurance", 3600, 65)] }, 200), "- 1h 130w");
  assert.equal(rideText({ id: "x", intervals: [block("Warm-up", 600, 50), block("Free", 1200, 60, { free: true })] }, 200), "Warmup\n- 10m 100w\n\nMain\n- 20m free");
  // No watch can end a ramp test.
  assert.equal(rideText(createRampTestWorkout(200), 200), "");
});

test("runs have one exact pace when it counts, and a range when it's easy", () => {
  const text = (id, more, theirs) => sportText(sportWorkout(id, { ...paces, ...more }), { ...paces, ...more }, theirs);
  assert.equal(text("run.easy.40", {}, { runPace: 285 }), "- 40m 76-84% pace");
  assert.equal(
    text("run.threshold.50.4x5", {}, { runPace: 285 }),
    "Warmup\n- 15m 76-84% pace\n\nMain 4x\n- 5m 4:45/km pace\n- 1m30s 66-74% pace\n\nCooldown\n- 9m 76-84% pace",
  );
  // Somebody who has a slower threshold there runs the same easy pace at more percent of it.
  assert.match(text("run.threshold.50.4x5", {}, { runPace: 300 }), /- 15m 80-89% pace/);
  assert.match(text("run.threshold.50.4x5", { imperial: true }, {}), /- 5m 7:39\/mi pace/);
  // The pieces of a ladder aren't alike, so each has a line. A single one has no number.
  assert.match(text("run.ladder.50.1x3", {}, { runPace: 285 }), /- 1m \S+ pace\n- 1m30s [^\n]+\n- 2m \S+ pace\n[^]+- 3m \S+ pace\n[^]+- 2m \S+ pace\n[^]+- 1m \S+ pace/);
  assert.match(text("run.tempo.50.1x25", {}, { runPace: 285 }), /\n- 25m \S+ pace\n/);
  // Strides and hills have no pace, and neither has anybody without a race time.
  assert.match(text("run.strides.40.6", {}, { runPace: 285 }), /Main 6x\n- Quick and relaxed 20s\n- 1m 66-74% pace/);
  assert.match(text("run.hills.45.6"), /- Hard, uphill 30s/);
  assert.match(text("run.threshold.50.4x5", { runPace: undefined }), /- Hard 5m\n- Easy 1m30s/);
});

test("swims are in meters or yards, with a real rest", () => {
  const swim = (more) => sportText(sportWorkout("swim.threshold.40.8x100", { ...paces, ...more }), { ...paces, ...more }, { swimPace: 105 });
  assert.match(swim(), /Main 8x\n- 100mtr 1:45\/100m pace\n- 15s intensity=rest\n\nCooldown\n- \d+mtr \d+-\d+% pace$/);
  assert.match(swim({ imperial: true }), /- 100yrd 1:36\/100y pace/);
});

test("every run and swim can be read, and takes about as long", () => {
  for (const sport of ["run", "swim"])
    for (const more of [{}, { imperial: true }, { runPace: undefined, swimPace: undefined }])
      for (const id of offersOf(sport, { recent: { minutes: 300, longest: 90 }, paces })) {
        const profile = { ...paces, ...more };
        const w = sportWorkout(id, profile);
        const steps = read(sportText(w, profile, { runPace: 280 }));
        if (sport === "swim") assert.equal(steps.reduce((n, s) => n + s.meters, 0), w.far, id);
        else assert.ok(Math.abs(steps.reduce((n, s) => n + s.sec, 0) - w.durationMin * 60) <= 90, id);
      }
});

const ride = { id: "ride-1", name: "Sweet spot", intervals: [{ name: "Endurance", durationSec: 3600, pctFtp: 65 }] };
const today = "2027-01-04";
function plan(more = {}) {
  const sessions = more.sessions ?? {
    a: { day: "2027-01-04", workout: "run.easy.40" },
    b: { day: "2027-01-05", workout: "run.threshold.50.4x5" },
    c: { day: "2027-01-05", workout: "run.easy.30" },
    d: { day: "2027-01-06", workout: "swim.easy.30.4x100", gone: true },
    e: { day: "2027-01-03", workout: "run.easy.30" },
  };
  const profile = { ftp: 200, ...paces, ...more.profile };
  return planned({
    today,
    plans: { "2027-01-03": "ride-1", "2027-01-04": "ride-1", "2027-01-07": "ride-1", "2027-01-08": null, ...more.plans },
    days: calendarOf(sessions, profile, today),
    sessions,
    find: (id) => (id === "ride-1" ? ride : undefined),
    nameOf: (w) => w.name,
    rode: more.rode,
    profile,
  });
}

test("what is ahead goes out, and what is done stays as it is there", () => {
  const { list, keep } = plan();
  assert.deepEqual(list.map((w) => [w.day, w.name]), [
    ["2027-01-04", "Sweet spot"], ["2027-01-07", "Sweet spot"], ["2027-01-04", "Easy run"], ["2027-01-05", "Threshold 4×5"], ["2027-01-05", "Easy run"],
  ]);
  assert.deepEqual(keep, []);
  const done = plan({ rode: true, sessions: { a: { day: today, workout: "run.easy.40", by: "i7" } }, plans: { "2027-01-09": "aero-from-the-future" } });
  assert.deepEqual(done.list.map((w) => w.day), ["2027-01-07"]);
  assert.deepEqual(eventsOf(done, {}).keep, ["aero-2027-01-04.ride-", "aero-2027-01-04.run-", "aero-2027-01-09.ride-"]);
  // A run that only a newer Aero knows
  assert.deepEqual(plan({ sessions: { z: { day: "2027-01-06", workout: "run.moon.30" } } }).keep, ["2027-01-06.run"]);
});

test("a workout has its own id, which changes with what is in it", () => {
  const ids = (more, theirs = { runPace: 285, swimPace: 105 }) => eventsOf(plan(more), theirs).events.map((e) => e.id);
  const first = ids();
  assert.equal(new Set(first).size, first.length);
  assert.ok(first.every((id) => /^aero-\d{4}-\d\d-\d\d\.(?:ride|run|swim)-[a-z\d]+$/.test(id)), first.join());
  assert.deepEqual(ids(), first);
  // The units of a device don't count. Otherwise two devices would send everything in turns.
  assert.deepEqual(ids({ profile: { imperial: true } }), first);
  const changed = (more, theirs) => ids(more, theirs).map((id, i) => id !== first[i]);
  assert.deepEqual(changed({ profile: { ftp: 210 } }), [true, true, false, false, false]);
  assert.deepEqual(changed({ profile: { runPace: 280 } }), [false, false, true, true, true]);
  assert.deepEqual(changed({}, { runPace: 290 }), [false, false, true, true, true]);
  const twice = ids({ sessions: { a: { day: "2027-01-05", workout: "run.easy.30" }, b: { day: "2027-01-05", workout: "run.easy.30" } } });
  assert.equal(twice.at(-1), twice.at(-2) + "-2");
  const { events } = eventsOf(plan(), { runPace: 285 });
  assert.deepEqual(events[0], { id: first[0], day: "2027-01-04", type: "Ride", name: "Sweet spot", sec: 3600, text: "- 1h 130w", target: "POWER" });
  assert.deepEqual([events[3].type, events[3].target], ["Run", "PACE"]);
  assert.equal(eventsOf(plan({ profile: { runPace: undefined } }), {}).events[3].target, "AUTO");
});

test("the plan goes out again when it changes, and once a day", () => {
  const state = stateOfPlan(plan(), today);
  assert.equal(stateOfPlan(plan(), today), state);
  assert.notEqual(stateOfPlan(plan(), "2027-01-05"), state);
  for (const more of [{ profile: { ftp: 201 } }, { rode: true }, { plans: { "2027-01-10": "ride-1" } }]) assert.notEqual(stateOfPlan(plan(more), today), state);
  assert.notEqual(codeOf(["a", "b"]), codeOf(["ab"]));
});

test("a watch has no pace without a threshold pace on Intervals.icu", () => {
  assert.deepEqual(withoutPace(plan(), {}), ["run"]);
  assert.deepEqual(withoutPace(plan(), { runPace: 285 }), []);
  assert.deepEqual(withoutPace(plan({ profile: { runPace: undefined } }), {}), [], "Aero has none either");
});
