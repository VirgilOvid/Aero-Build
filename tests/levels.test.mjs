import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN } from "../builtin.mjs";
import { causeQuestion } from "../causes.mjs";
import { brokenOff, cutShort, difficulty, EFFORTS, feltEasy, intervalEffort, kindOf, PROGRESS, riddenLevel, shortfall, toExplain, USUAL_EFFORT } from "../levels.mjs";
import { defaultProgressionLevels, evaluatePostRideAdaptation, LEVEL_RULES, recountLevels } from "../planner.mjs";
import { fitWorkout, rideSummary, workout } from "../training.mjs";

const intervals = (name, times, seconds, power, rest) =>
  workout({
    id: name,
    name,
    blocks: [
      ["Warm-up", 600, 55, null],
      ...Array.from({ length: times }, () => [["On", seconds, power, null], ["Off", rest, 50, null]]).flat(),
      ["Cool-down", 600, 50, null],
    ],
  });
const threshold = intervals("3x10", 3, 600, 97, 300);

/** A ride as Ride.jsx records it. `scale` is the intensity, `held` the share of the
 * target at the pedals, each for a block. `pauses` are seconds. */
function ride(w, { ftp = 250, scale = () => 100, held = () => 1, stop = Infinity, pauses = [], ...answers } = {}) {
  const samples = [];
  let at = 1.8e12;
  w.intervals.forEach((b, i) => {
    for (let n = 0; n < b.durationSec && samples.length < stop; n++) {
      at += pauses.includes(samples.length) ? 31000 : 1000;
      const target = Math.round((ftp * b.pctFtp * scale(i)) / 10000);
      samples.push([at, Math.round(target * held(i)), 140, 88, null, target, scale(i)]);
    }
  });
  const minIntensityPct = Math.min(...samples.map((s) => s[6]));
  const { avgWatts, ifVal } = rideSummary({ workout: w, samples, ftp });
  const log = { start: samples[0][0], workoutId: w.id, seconds: samples.length, ftp, avgWatts, ifVal, minIntensityPct, ergBailoutCount: pauses.length, rpe: 6, ...answers };
  return { log, workout: w, samples };
}
const rider = (levels) => ({ ftp: 250, weightKg: 75, progressionLevels: { ...defaultProgressionLevels(250, 75), ...levels }, levelsFtp: 250 });
const after = (level, options, w = threshold) => {
  const { log, samples } = ride(w, options);
  const { updatedLevels, uncorroboratedHard, summary } = evaluatePostRideAdaptation(log, w, rider({ [kindOf(w)]: level }), samples);
  return { level: updatedLevels[kindOf(w)], tooHard: uncorroboratedHard, summary };
};

test("The library and the plan count a workout as the same level", () => {
  const long = (w, kind = kindOf(w)) => PROGRESS[kind] && intervalEffort(w, kind).minutes >= PROGRESS[kind].minutes[0];
  const list = [...BUILTIN.map(workout), threshold].filter((w) => long(w));
  assert.ok(list.length > 20);
  for (const w of list) {
    const level = Math.max(1, Math.min(10, difficulty(intervalEffort(w, kindOf(w)), kindOf(w))));
    assert.equal(w.level, +level.toFixed(1), w.name);
  }
});

test("Within its kind, a workout with more power, longer intervals or more work has a higher level", () => {
  const rises = (list) => list.reduce((last, w) => (assert.ok(w.level > last, `${w.name}: ${w.level} after ${last}`), w.level), 0);
  rises([88, 90, 91, 92, 94].map((p) => intervals("sweet " + p, 3, 900, p, 300)));
  rises([95, 98, 102].map((p) => intervals("threshold " + p, 3, 600, p, 300)));
  rises([6, 8, 10, 14].map((m) => intervals("threshold " + m, 3, m * 60, 97, 300)));
  rises([3, 4, 5].map((n) => intervals("vo2 " + n, n, 240, 112, 240)));
  // Short intervals count for their work.
  const [few, many] = [10, 60].map((n) => intervals(`${n}x15 s`, n, 15, 115, 15));
  assert.equal(few.level, 1);
  assert.ok(many.level > 3, `${many.level}`);
  const easy = workout({ id: "z2", name: "Endurance 45", blocks: [["Steady", 2700, 65, null]] });
  assert.ok(fitWorkout(easy, 120).level > fitWorkout(easy, 60).level);
});

test("The same ride again doesn't raise the level any further", () => {
  let profile = rider();
  for (let n = 0; n < 30; n++) {
    const { log, workout: w, samples } = ride(threshold);
    const { updatedLevels } = evaluatePostRideAdaptation(log, w, profile, samples);
    profile = { ...profile, progressionLevels: updatedLevels };
  }
  assert.equal(profile.progressionLevels.threshold, threshold.level);
  // And an easy one says nothing about a rider who can do more.
  assert.deepEqual(after(7, { rpe: 4 }), { level: 7, tooHard: false, summary: "Threshold level stays 7" });
});

test("A finished ride at or above the level raises it, one level at most", () => {
  assert.equal(after(4.2).level, 4.6);
  assert.equal(after(4.2).summary, "Threshold level 4.2 → 4.6");
  assert.equal(after(4.6, { rpe: 4 }).level, 5.1);
  assert.equal(after(2).level, 3);
  assert.equal(after(4.6, { scale: () => 105 }).level, 5.6);
  // It took everything, so the limit is between the two.
  assert.deepEqual([after(4, { rpe: 10 }).level, after(4, { rpe: 10 }).tooHard], [4.3, true]);
  // Very hard is what VO₂ max is meant to feel like.
  const vo2 = intervals("5x3", 5, 180, 112, 180);
  assert.deepEqual([after(vo2.level - 0.5, { rpe: 8 }, vo2).level, after(3, { rpe: 8 }, vo2).tooHard], [vo2.level, false]);
  // All out too: the rider's limit is here, but that says nothing against the FTP.
  const allOut = after(vo2.level - 1, { rpe: 10 }, vo2);
  assert.deepEqual([allOut.level, allOut.tooHard], [+(vo2.level - 0.5).toFixed(1), false]);
  // Not finished, or with less power, it does.
  assert.ok(after(vo2.level, { rpe: 10, stop: 1500 }, vo2).tooHard);
  assert.ok(after(vo2.level, { rpe: 10, scale: () => 90 }, vo2).tooHard);
});

test("The level drops by how far the rider fell short", () => {
  const drop = (options) => +(4.6 - after(4.6, { failureCauseCode: "too_hard", ...options }).level).toFixed(1);
  const last = drop({ scale: (i) => (i === 5 ? 90 : 100) });
  const all = drop({ scale: () => 93 });
  assert.ok(last > 0 && all > last && all <= 1, `${last} ${all}`);
  assert.ok(drop({ stop: 2400, rpe: 10 }) > 0);
  // Power that wasn't held, in a ride that was finished, needs no answer.
  assert.ok(drop({ held: (i) => (i === 5 ? 0.85 : 1), failureCauseCode: null }) > 0);
  assert.ok(drop({ stop: 2400, pauses: [2300] }) > 0);
  assert.equal(drop({ stop: 30, rpe: 10 }), 1);
  // An easier warm-up or a short pause changes nothing.
  assert.equal(drop({ scale: (i) => (i ? 100 : 80) }), 0);
  assert.equal(drop({ pauses: [900], failureCauseCode: null }), 0);
});

test("After a ride that was cut short or turned down, only “Too hard” or a very hard effort counts against the rider", () => {
  const said = { failureCauseCode: "too_hard" };
  for (const options of [
    ...[1, 5, 7].flatMap((rpe) => [{ stop: 30, rpe }, { stop: 2400, rpe }, { scale: () => 95, rpe }, { scale: () => 85, rpe }]),
    { stop: 2400, pauses: [2300] },
    { stop: 2400, scale: () => 85 },
  ]) {
    const { level, tooHard } = after(4.6, options);
    assert.deepEqual([level, tooHard], [4.6, false], JSON.stringify(options));
    assert.deepEqual([after(4.6, { ...options, ...said }).level < 4.6, after(4.6, { ...options, ...said }).tooHard], [true, true], JSON.stringify(options));
    assert.deepEqual(after(4.6, { ...options, ...said, feeling: "tired" }).level, 4.6);
  }
  // Without a reason, the effort answers. Any other reason excuses the rider.
  for (const options of [{ stop: 2400, rpe: 10 }, { scale: () => 85, rpe: 8 }, { scale: () => 85, rpe: 10 }]) {
    assert.ok(after(4.6, options).tooHard && after(4.6, options).level < 4.6, JSON.stringify(options));
    for (const failureCauseCode of ["time", "hardware", "nutrition", "sleep", "illness"])
      assert.deepEqual([after(4.6, { ...options, failureCauseCode }).level, after(4.6, { ...options, failureCauseCode }).tooHard], [4.6, false]);
  }
  // It never raises the level. And what was done still counts.
  assert.equal(after(3, { pauses: [900], ...said }).level, 3);
  assert.ok(after(2, { stop: 2400 }).level > 2);
});

/** Turned down from this block on. The hard ones of `threshold` are 1, 3 and 5. */
const from = (block, pct) => (i) => (i < block ? 100 : pct);
/** Turned down for some seconds of the ride. */
const press = (at, seconds, pct = 95, w = threshold) => {
  const { log, samples } = ride(w);
  for (const row of samples.slice(at, at + seconds)) [row[5], row[6]] = [Math.round((row[5] * pct) / 100), pct];
  return { log: { ...log, minIntensityPct: pct }, samples };
};

test("What a ride lacked decides which question its end asks", () => {
  const is = (options) => {
    const { log, samples } = ride(threshold, options);
    return toExplain(log, threshold, samples);
  };
  assert.deepEqual(
    [{}, { stop: 2400 }, { scale: from(1, 90) }, { scale: from(5, 95) }, { scale: from(1, 99) }, { pauses: [900] }, { held: (i) => (i === 5 ? 0.85 : 1) }].map(is),
    ["", "early", "eased", "eased", "", "paused", "low"],
  );
  // Without the seconds of the ride, its lowest intensity decides.
  assert.deepEqual([95, 99].map((pct) => shortfall(ride(threshold, { scale: () => pct }).log, threshold)), ["eased", ""]);
});

test("A ride without its cool-down isn't cut short", () => {
  const is = (w, options) => {
    const { log, samples } = ride(w, options);
    return [toExplain(log, w, samples), shortfall(log, w)];
  };
  // The last interval of `threshold` ends after 50 minutes, then come a rest and the cool-down.
  assert.deepEqual([3000, 3001, 3300, 3500].map((stop) => is(threshold, { stop }).join()), [",", ",", ",", ","]);
  assert.deepEqual([1500, 2400, 2900].map((stop) => is(threshold, { stop })[0]), ["early", "early", "early"]);
  // A hard ride without it says what the whole ride says.
  const vo2 = intervals("5x3", 5, 180, 112, 180);
  for (const rpe of [5, 8, 10]) assert.deepEqual(after(4, { stop: 2400, rpe }, vo2), after(4, { rpe }, vo2), `effort ${rpe}`);
  // Endurance after the hard part, and easy spinning alone, still have to be ridden.
  const blocks = (...rows) => workout({ id: "long", name: "Long", blocks: rows });
  const long = blocks(["Warm-up", 600, 55, null], ["On", 900, 97, null], ["Off", 300, 50, null], ["On", 900, 97, null], ["Steady", 2700, 65, null], ["Cool-down", 600, 45, null]);
  assert.deepEqual([2700, 4000, 5400].map((stop) => is(long, { stop })[0]), ["early", "early", ""]);
  const easy = blocks(["Warm-up", 300, 45, null], ["Steady", 1200, 50, null], ["Cool-down", 300, 40, null]);
  assert.deepEqual([900, 1500].map((stop) => is(easy, { stop })[0]), ["early", ""]);
  // Without a part of the warm-up too, as long as all of the work is there.
  const { log, samples } = ride(threshold, { stop: 3100 });
  const skips = (from, seconds) => {
    const rows = samples.filter((_, i) => i < from || i >= from + seconds);
    return toExplain({ ...log, seconds: rows.length }, threshold, rows);
  };
  assert.deepEqual([skips(0, 300), skips(1200, 200), skips(700, 200)], ["", "", "early"]);
});

test("Each question that offers “Too hard” also takes “I didn’t struggle”", () => {
  const asks = (options) => {
    const { log, samples } = ride(threshold, options);
    const { label, options: answers } = causeQuestion({ ...log, elapsedSec: log.seconds, workout: threshold, samples });
    return [label, answers.some(([id]) => id === "too_hard"), answers.some(([id]) => id === "none")];
  };
  assert.deepEqual(asks({}), ["Anything wrong?", false, false]);
  assert.deepEqual(asks({ stop: 3100 }), ["Anything wrong?", false, false]);
  assert.deepEqual(asks({ stop: 2400 }), ["Why cut short?", true, true]);
  assert.deepEqual(asks({ scale: from(1, 90) }), ["Why did you struggle?", true, true]);
});

test("A wrong key, an easier warm-up or rest, and a ride that began with less aren't a struggle", () => {
  const asks = ({ log, samples }, w = threshold) => toExplain(log, w, samples);
  assert.equal(asks(press(900, 1)), "", "a second of an interval");
  assert.equal(asks(press(900, 170)), "", "less than a tenth of the work");
  assert.equal(asks(press(900, 181)), "eased");
  assert.equal(asks(ride(threshold, { scale: (i) => (i % 2 ? 100 : 85) })), "", "everything but the work");
  for (const pct of [90, 80]) assert.equal(asks(ride(threshold, { scale: () => pct })), "", `began at ${pct}%`);
  assert.equal(asks(ride(threshold, { scale: (i) => (i < 3 ? 90 : 80) })), "eased", "began at 90%, and turned down again");
  // None of them says anything about the rider.
  for (const { log, samples } of [press(900, 1), press(900, 170), ride(threshold, { scale: () => 90 })]) {
    const { updatedLevels, uncorroboratedHard } = evaluatePostRideAdaptation(log, threshold, rider({ threshold: 4.6 }), samples);
    assert.deepEqual([updatedLevels.threshold, uncorroboratedHard], [4.6, false]);
  }
  // An easy ride has no hard part, so all of it counts, without its warm-up.
  const easy = workout({ id: "easy", name: "Easy", blocks: [["Warm-up", 600, 50, null], ["Steady", 3000, 68, null], ["Cool-down", 300, 45, null]] });
  assert.equal(kindOf(easy), "endurance");
  assert.deepEqual([press(0, 500, 90, easy), press(900, 200, 90, easy), press(900, 400, 90, easy)].map((r) => asks(r, easy)), ["", "", "eased"]);
});

test("“I didn’t struggle” takes the mark off, and what was ridden still counts", () => {
  const fine = { failureCauseCode: "none" };
  for (const options of [{ scale: from(1, 85), rpe: 8 }, { scale: from(1, 85), rpe: 10 }, { held: () => 0.85 }, { pauses: [900], rpe: 10 }]) {
    assert.deepEqual([after(4.6, { ...options, ...fine }).level, after(4.6, { ...options, ...fine }).tooHard], [4.6, false], JSON.stringify(options));
  }
  assert.ok(after(4.6, { held: () => 0.85 }).tooHard);
  assert.ok(after(2, { scale: from(5, 90), ...fine }).level > 2);
});

test("Leaving early, a tired day and a bad day don't lower the level", () => {
  for (const options of [
    { stop: 1500 },
    { stop: 1500, rpe: 10, failureCauseCode: "illness" },
    { stop: 1500, rpe: 10, feeling: "tired" },
    { scale: () => 85, feeling: "exhausted" },
    { rpe: 10, failureCauseCode: "sleep" },
  ]) {
    const { level, tooHard } = after(4.6, options);
    assert.deepEqual([level, tooHard], [4.6, false], JSON.stringify(options));
  }
});

test("The summary of a ride is close to its seconds", () => {
  for (const options of [{}, { stop: 2400 }, { scale: () => 95 }]) {
    const { log, samples } = ride(threshold, options);
    assert.ok(Math.abs(riddenLevel(log, threshold, samples) - riddenLevel(log, threshold)) < 0.8, JSON.stringify(options));
  }
  const { log, samples } = ride(threshold);
  const old = samples.map((s) => s.slice(0, 3)); // From before a ride had its targets.
  assert.equal(riddenLevel(log, threshold, old), threshold.level);
});

test("Levels are counted again from every ride", () => {
  const vo2 = intervals("5x3", 5, 180, 112, 180);
  const rides = [ride(threshold), ride(threshold), ride(threshold), ride(vo2, { stop: 1200, rpe: 10 })];
  const inflated = { ...rider({ threshold: 10, endurance: 10 }), levelRules: undefined };
  const counted = recountLevels(inflated, rides);
  assert.equal(counted.progressionLevels.threshold, threshold.level);
  assert.equal(counted.progressionLevels.endurance, defaultProgressionLevels(250, 75).endurance);
  assert.deepEqual([counted.levelsFtp, counted.levelRules], [250, LEVEL_RULES]);
  // After a higher FTP the same rides are worth less, as for riderLevels().
  assert.ok(recountLevels({ ...inflated, ftp: 275 }, rides).progressionLevels.threshold < threshold.level);
  // What can't be read doesn't count.
  const odd = [{ log: rides[0].log }, { log: rides[0].log, workout: {} }, { log: { ...rides[0].log, avgWatts: null }, workout: threshold }];
  assert.deepEqual(recountLevels(inflated, odd).progressionLevels, defaultProgressionLevels(250, 75));
});

test("the answer that is there from the start changes no level", () => {
  assert.equal(new Map(EFFORTS).get(USUAL_EFFORT), "Moderate");
  for (const kind of Object.keys(PROGRESS)) {
    assert.equal(feltEasy({ kind, rpe: USUAL_EFFORT }), false, kind);
    assert.equal(feltEasy({ kind, rpe: EFFORTS[0][0] }), true, kind);
  }
  assert.deepEqual(after(4.6, { rpe: USUAL_EFFORT }), after(4.6, { rpe: undefined }));
  assert.ok(after(4.6, { rpe: EFFORTS[0][0] }).level > after(4.6, { rpe: USUAL_EFFORT }).level);
});

test("A ride of a second is a ride, and says nothing about the level", () => {
  for (const w of BUILTIN.map(workout)) {
    const kind = kindOf(w);
    for (const stop of [1, 59]) {
      const { log, samples } = ride(w, { stop });
      assert.equal(log.seconds, stop);
      assert.ok(brokenOff(log, w) && cutShort(log, w, samples), w.id);
      const { updatedLevels, uncorroboratedHard } = evaluatePostRideAdaptation(log, w, rider({}), samples);
      assert.deepEqual([updatedLevels[kind], uncorroboratedHard], [rider({}).progressionLevels[kind], false], w.id);
    }
  }
  // Without its seconds, a ride that stopped just before the end of the work may have all of it.
  const end = threshold.durationSec - 900;
  assert.equal(brokenOff({ seconds: end - 30 }, threshold), false);
  assert.equal(brokenOff({ seconds: end - 600 }, threshold), true);
});
