import test from "node:test";
import assert from "node:assert/strict";
import {
  findWorkout,
  needsUpdate,
  workout,
  stats,
  preferences,
  recommend,
  tcx,
  addEffort,
  addMinute,
  partsOf,
  stepAt,
  wattsOf,
  targetPower,
  rideSummary,
  dayKey,
  rideKcal,
  workoutKcal,
} from "../training.mjs";
import { BUILTIN } from "../builtin.mjs";
import { createRampTestWorkout } from "../planner.mjs";
const library = BUILTIN.map(workout);
const seconds = (list) => list.reduce((sum, b) => sum + b.durationSec, 0);
/** The target of every second before `end`. */
const targets = (intervals, end) => intervals.flatMap((b) => Array(Math.round(b.durationSec)).fill(b.pctFtp)).slice(0, end);
test("Recovered rides keep the recorded FTP, start date, active time and modified intervals", () => {
  const start = new Date(2026, 2, 10, 23, 59, 59).getTime();
  const samples = [
    [start + 1000, 200],
    [start + 120000, 100],
  ];
  const workout = library[0];
  const intervals = [{ durationSec: 60, pctFtp: 75 }];
  const result = rideSummary({ samples, ftp: 200, workout, intervals });
  assert.equal(result.ftp, 200);
  assert.equal(result.start, start);
  assert.equal(dayKey(0, result.start), "2026-03-10");
  assert.equal(result.elapsedSec, 2);
  assert.equal(result.ifVal, 0.75);
  assert.equal(result.avgWatts, 150);
  assert.deepEqual(result.workout.intervals, intervals);
  assert.throws(() => rideSummary({ samples: [] }));
});
test("The target changes at each interval boundary, including one-second steps", () => {
  const steps = [
    { durationSec: 2, pctFtp: 50 },
    { durationSec: 1, pctFtp: 115 },
    { durationSec: 3, pctFtp: 80 },
  ];
  const series = Array.from({ length: 7 }, (_, s) => stepAt(steps, s));
  assert.deepEqual(
    series.map((s) => s.blockRemaining),
    [2, 1, 1, 3, 2, 1, 0],
  );
  assert.deepEqual(
    series.map((s) => targetPower(s.currentBlock, 200, 100)),
    [100, 100, 230, 160, 160, 160, 160],
  );
  assert.equal(targetPower(series[3].currentBlock, 200, 105), 168);
});
test("On the ride screen, a slope is one interval", () => {
  const block = (name, durationSec, pctFtp) => ({ name, durationSec, pctFtp, cadenceTarget: null });
  const slope = (name, from, to, seconds) => {
    const n = Math.min(60, Math.ceil(seconds / 15));
    return Array.from({ length: n }, (_, i) => block(name, seconds / n, +(from + ((to - from) * (i + 0.5)) / n).toFixed(2)));
  };
  const micro = Array.from({ length: 8 }, (_, i) => block("Steady", 15, i % 2 ? 50 : 130));
  const intervals = [...slope("Warmup", 50, 75, 600), block("Steady", 300, 100), ...micro, ...slope("Cooldown", 70, 40, 1800)];
  const parts = partsOf(intervals);
  assert.deepEqual(parts.map((p) => p.durationSec), [600, 300, ...Array(8).fill(15), 1800]);
  assert.equal(parts.at(-1).end, 2820);
  assert.equal(wattsOf(parts[0], 200, 100), "101–149 W");
  assert.equal(wattsOf(parts[1], 200, 90), "180 W");
  // One more minute in the middle of a slope doesn't cut it.
  const longer = intervals.map((b, i) => (i === 20 ? { ...b, durationSec: b.durationSec + 60 } : b));
  assert.equal(partsOf(longer)[0].durationSec, 660);
  assert.equal(partsOf(longer).length, parts.length);
  // Each step of a ramp test counts, and every other ride of the app stays as it was.
  const ramp = createRampTestWorkout(200).intervals;
  assert.equal(partsOf(ramp).length, ramp.length);
  for (const w of library) assert.equal(partsOf(w.intervals).at(-1).end, w.durationMin * 60, w.name);
});
test("One more minute is a minute of the ride, not of the cool-down", () => {
  const block = (name, durationSec, pctFtp) => ({ name, durationSec, pctFtp, cadenceTarget: null });
  const down = Array.from({ length: 20 }, (_, i) => block("Cooldown", 15, 60 - i));
  const ride = [block("Warm-up", 300, 50), block("Steady", 1200, 62), ...down];
  // During the ride, the interval gets longer.
  assert.equal(addMinute(ride, 400)[1].durationSec, 1260);
  assert.equal(addMinute(ride, 10)[0].durationSec, 360);
  // In the cool-down, the ride goes on for a minute, and then the cool-down does.
  const at = 1500 + 20;
  const more = addMinute(ride, at);
  assert.equal(seconds(more), seconds(ride) + 60);
  assert.equal(seconds(more.slice(0, 4)), at);
  assert.deepEqual([more[4].name, more[4].durationSec, more[4].pctFtp, more[4].zone], ["Steady", 60, 62, 2]);
  assert.deepEqual([more[5].durationSec, more[5].pctFtp], [10, 59]);
  assert.equal(stepAt(more, at).currentIdx, 4);
  // Once more in that minute makes it two.
  assert.equal(addMinute(more, at + 30)[4].durationSec, 120);
  // Nobody has to do a hard minute in the cool-down.
  const hard = [block("Warm-up", 300, 50), block("Work", 600, 100), block("Easy", 180, 50), ...down];
  assert.equal(addMinute(hard, 1080)[3].pctFtp, 75);
  // An easy ride only gets longer.
  assert.deepEqual(addMinute([block("Easy", 600, 50)], 30), [block("Easy", 660, 50)]);
  for (const w of library) {
    const end = w.durationSec - 1;
    assert.equal(Math.round(seconds(addMinute(w.intervals, end))), w.durationSec + 60, w.name);
  }
});
test("One more interval comes with its rest, and the rest after it starts over", () => {
  const block = (name, minutes, pctFtp) => ({ name, durationSec: minutes * 60, pctFtp });
  const short = (list) => partsOf(list).map((p) => `${p.name} ${p.durationSec / 60}`).join(", ");
  const work = block("Work", 4, 95), rest = block("Rest", 2, 50), cool = block("Cool-down", 6, 45);
  const ride = [block("Warm-up", 8, 60), work, rest, { ...work, pctFtp: 97 }, rest, work, cool];
  const minute = (n) => n * 60;
  // In an interval, the next one is the same again. The time so far stays as it is.
  const more = addEffort(ride, minute(15));
  assert.equal(short(more), "Warm-up 8, Work 4, Rest 2, Work 4, Rest 2, Work 4, Rest 2, Work 4, Cool-down 6");
  assert.deepEqual(more.filter((b) => b.name === "Work").map((b) => b.pctFtp), [95, 97, 97, 95]);
  assert.deepEqual(targets(more, minute(15)), targets(ride, minute(15)));
  // Halfway through a rest, the other half comes first, and then a whole rest.
  assert.equal(short(addEffort(ride, minute(13))), "Warm-up 8, Work 4, Rest 1, Rest 1, Work 4, Rest 1, Rest 1, Work 4, Rest 2, Work 4, Cool-down 6");
  // In the warm-up and in the last interval, it's one more at the end.
  const atEnd = "Warm-up 8, Work 4, Rest 2, Work 4, Rest 2, Work 4, Rest 2, Work 4, Cool-down 6";
  assert.equal(short(addEffort(ride, 30)), atEnd);
  assert.equal(short(addEffort(ride, minute(20))), atEnd);
  // In the cool-down, there are at least ten seconds to get ready, and it starts over.
  const late = addEffort(ride, minute(27));
  assert.deepEqual(late.slice(-5).map((b) => [b.name, b.durationSec]), [["Cool-down", 180], ["Rest", 10], ["Work", 240], ["Cool-down", 180], ["Cool-down", 180]]);
  // The last one of a set gets the short rest, not the one between the sets.
  const set = [work, rest, work];
  assert.equal(short(addEffort([...set, block("Rest", 8, 50), ...set], minute(9))), "Work 4, Rest 2, Work 4, Rest 2, Work 4, Rest 8, Work 4, Rest 2, Work 4");
  // Over and under without a rest is one interval.
  const waves = [block("Over", 1, 105), block("Under", 2, 90)];
  assert.equal(short(addEffort([...waves, rest, ...waves, cool], 10)), "Over 1, Under 2, Rest 2, Over 1, Under 2, Rest 2, Over 1, Under 2, Cool-down 6");
  // Nothing repeats in a steady ride, in a single interval and in a ramp test.
  for (const list of [[block("Steady", 60, 65)], [block("Warm-up", 9, 80), work, cool], createRampTestWorkout(200).intervals])
    assert.equal(addEffort(list, 30), undefined);
  // In every ride, the time so far stays the same, and it only gets longer by an interval and rests.
  let added = 0;
  for (const w of library)
    for (let at = 0; at < w.durationSec; at += 157) {
      const next = addEffort(w.intervals, at);
      if (!next) continue;
      added++;
      assert.ok(next.every((b) => b.durationSec > 0), w.name);
      assert.deepEqual(targets(next, at), targets(w.intervals, at), w.name);
      assert.ok(seconds(next) > w.durationSec, w.name);
    }
  assert.ok(added > 500, `${added} times`);
});
test("Training load for an hour at threshold and half-power", () => {
  assert.deepEqual(stats([[3600, 220]], 220), {
    durationMin: 60,
    avgWatts: 220,
    ifVal: 1,
    tss: 100,
  });
  assert.equal(stats([[3600, 110]], 220).tss, 25);
});
test("Block and sample calculations agree across all starter rides", () => {
  for (const ride of library) {
    const steps = ride.intervals.flatMap((b) =>
      Array(b.durationSec).fill([1, b.pctFtp]),
    );
    assert.equal(stats(steps, 100).tss, ride.tss);
    assert.equal(stats(steps, 100).ifVal, ride.ifVal);
  }
});
test("Sleep hours do not add to available time", () => {
  assert.deepEqual(
    preferences("Slept 5 hours, only 40 minutes for Z2", "60m", "vo2"),
    { minutes: 40, zone: 2, tired: true },
  );
  assert.equal(preferences("1h30m tempo", "45m", "vo2").minutes, 90);
  assert.equal(
    preferences("30 min easy", "60m", "vo2", { minutes: 90, zone: 5 }).zone,
    1,
  );
});
test("Recovery always overrides intensity, no longer workout substituted", () => {
  for (const [tired, load, logs] of [
    [true, {}, []],
    [false, { shortSleep: true }, []],
    [false, { lowHrv: true }, []],
    [false, { highRhr: true }, []],
    [false, { tsb: -20, lowForm: true }, []],
    [false, {}, [{ start: Date.now(), rpe: 9 }]],
  ]) {
    const rec = recommend(library, { minutes: 45, zone: 5, tired }, load, logs);
    assert.equal(rec.primaryId, "w-z1-rec-30");
  }
  assert.equal(
    recommend(library, { minutes: 10, zone: 2 }, {}, []).primaryId,
    undefined,
  );
});
test("Brief bursts do not qualify a ride as VO2 or easy", () => {
  const ride = workout({
    blocks: [
      ["steady", 3500, 65],
      ["burst", 40, 115],
    ],
  });
  for (const zone of [2, 5])
    assert.equal(
      recommend([ride], { minutes: 60, zone }, {}, []).matches.length,
      0,
    );
});
test("TCX omits missing sensors and preserves measured zero power", () => {
  const xml = tcx({
    start: 0,
    samples: [
      [1000, 0, null, null],
      [2000, 200, 142, 90],
    ],
    rpe: 6,
  });
  assert.match(xml, /<Watts>0<\/Watts>/);
  assert.equal(xml.match(/<HeartRateBpm>/g).length, 1);
  assert.match(xml, /<TotalTimeSeconds>2</);
});

test("calories are about one for each kJ at the pedals", () => {
  const hour = workout({ id: "k", name: "K", blocks: [["Easy", 1800, 50], ["Hard", 1800, 100]] });
  // 1800 s at 100 W and 1800 s at 200 W are 540 kJ.
  assert.equal(workoutKcal(hour, 200), 540);
  assert.equal(workoutKcal(hour, 300), 810);
  assert.equal(workoutKcal(hour, 200, 90), 490);
  assert.equal(rideKcal(150, 3600), 540);
  assert.equal(rideKcal(0, 60), 0);
  assert.equal(rideKcal(null, 3600), null);
  // Riders stop the ramp test long before its last step.
  const ramp = createRampTestWorkout(200);
  assert.ok(workoutKcal(ramp, 200) < workoutKcal({ ...ramp, isRampTest: false }, 200) / 2);
});

test("a workout is found by its id, also in another length, and the first of two wins", () => {
  const rides = BUILTIN.slice(0, 3).map(workout);
  const again = { ...rides[0], name: "Second" };
  const library = [...rides, again];
  assert.equal(findWorkout(library, rides[0].id), rides[0]);
  assert.equal(findWorkout(library, "nothing"), undefined);
  assert.equal(findWorkout(library, undefined), undefined);
  const long = findWorkout(library, `${rides[1].id}@${rides[1].durationMin + 15}`);
  assert.equal(long.durationMin, rides[1].durationMin + 15);
  // A new library has its own workouts.
  assert.equal(findWorkout([again], rides[0].id), again);
  assert.equal(findWorkout([], rides[0].id), undefined);
});

test("a slope in short steps is one interval, and its watts are both ends", () => {
  const step = (pctFtp, durationSec = 10, name = "Warmup") => ({ name, durationSec, pctFtp });
  const slope = Array.from({ length: 30 }, (_, i) => step(40 + i));
  const parts = partsOf([...slope, step(95, 600, "Work"), step(50, 300, "Rest")]);
  assert.deepEqual(parts.map((p) => [p.name, p.start, p.end]), [["Warmup", 0, 300], ["Work", 300, 900], ["Rest", 900, 1200]]);
  assert.equal(wattsOf(parts[0], 200, 100), "80–138 W");
  assert.equal(wattsOf(parts[1], 200, 100), "190 W");
  // Two or three real intervals that get harder stay what they are.
  assert.equal(partsOf([step(80, 180, "Work"), step(85, 180, "Work"), step(90, 180, "Work")]).length, 3);
});

test("a generated ramp is one interval, although its target has whole percents", () => {
  const step = (pctFtp, durationSec = 15, name = "Effort") => ({ name, durationSec, pctFtp });
  const ramp = (from, to, n) => Array.from({ length: n }, (_, i) => step(Math.round(from + ((to - from) * i) / (n - 1))));
  const lengths = (list) => partsOf(list).map((p) => p.durationSec);
  assert.deepEqual(lengths([...ramp(88, 94, 48), step(50, 180, "recovery"), ...ramp(88, 94, 48)]), [720, 180, 720]);
  // Up and down are two. The steps at the top belong to the way up.
  assert.deepEqual(lengths([...ramp(88, 94, 24), ...ramp(94, 88, 24)]), [390, 330]);
  // Real changes of power keep their countdown.
  assert.equal(partsOf([step(96, 90), step(102, 90), step(96, 90), step(102, 90)]).length, 4);
  assert.equal(partsOf([step(88, 240), step(91, 240), step(94, 240)]).length, 3);
  assert.equal(partsOf([step(110, 30), step(50, 30, "recovery"), step(110, 30)]).length, 3);
});

test("a planned ride of a newer Aero isn't a rest day", () => {
  assert.equal(needsUpdate(library, "gen9-sweet-60-1"), true);
  assert.equal(needsUpdate(library, "aero-v9-comet-60"), true);
  assert.equal(needsUpdate(library, library[0].id), false);
  assert.equal(needsUpdate(library, "gen1-sweet-60-1-3-600-0-91"), false);
  assert.equal(needsUpdate(library, undefined), false);
});
