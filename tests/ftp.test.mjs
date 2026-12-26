import assert from "node:assert/strict";
import test from "node:test";
import { adaptPlan, applyChanges } from "../adapt.mjs";
import { BUILTIN } from "../builtin.mjs";
import { doubtTest, ftpAdvice, learnRatio, rampRatio } from "../ftp.mjs";
import { FOCUSED } from "../focused.mjs";
import { kindOf } from "../levels.mjs";
import { addDaysStr, calculateRampTestResult, createRampTestWorkout, daysBetween, defaultProgressionLevels, endRamp, evaluatePostRideAdaptation, generateTrainingPlan, riderLevels } from "../planner.mjs";
import { readRide, readSettings } from "../shared/checks.ts";
import { findWorkout, fitWorkout, workout } from "../training.mjs";

const today = "2027-03-01";
const profile = { ftp: 250, weightKg: 75, experience: "intermediate", saved: true };
const usual = defaultProgressionLevels(250, 75, "intermediate");
let count = 0;
/** A ride some days ago: threshold at the FTP of today, finished, and hard but not too hard. */
const ride = (ago, more) => ({ id: "r" + ++count, dateLabel: addDaysStr(today, -ago), start: -ago * 864e5, ftp: 250, rpe: 6, kind: "threshold", level: 3, uncorroboratedHard: false, ...more });
const tooHard = { uncorroboratedHard: true, level: 2, rpe: 9 };
const easyDay = { kind: "endurance", level: 3 };
const advice = (logs, { levels = usual, ...more } = {}) => ftpAdvice({ logs, profile: { ...profile, ...more }, levels, today });

test("three of the last five hard rides that were too hard ask for a lower FTP", () => {
  const logs = [ride(1, tooHard), ride(3), ride(5, tooHard), ride(8, tooHard), ride(10)];
  assert.deepEqual(advice(logs), { ftp: 240, up: false });
  // Easy rides in between don't matter.
  assert.deepEqual(advice(logs.flatMap((l) => [l, ride(l.start / -864e5, easyDay)])), { ftp: 240, up: false });
  assert.equal(advice([ride(1), ...logs]), null, "the last ride went well");
  assert.equal(advice([ride(1, tooHard), ride(3, tooHard)]), null, "two are not enough");
  assert.equal(advice(logs, { levels: { ...usual, threshold: 5 } }), null, "a strong rider needs an easier plan");
});

test("rides that shouldn't be possible ask for a higher FTP", () => {
  const strong = { level: 7.2 };
  assert.deepEqual(advice([ride(1, strong), ride(4, strong)]), { ftp: 260, up: true });
  assert.deepEqual(advice([ride(1, { level: 5.6, rpe: 4 }), ride(4, strong)]), { ftp: 260, up: true }, "it felt easy");
  assert.equal(advice([ride(1, strong)]), null, "one ride is not enough");
  assert.equal(advice([ride(1, { level: 5.6 }), ride(4, { level: 5.6 })]), null, "possible at a right FTP");
  assert.equal(advice([ride(1, { ...strong, uncorroboratedHard: true }), ride(4, strong)]), null, "at the limit");
  assert.equal(advice([ride(1, { ...strong, kind: "vo2", rpe: 10 }), ride(4, { ...strong, kind: "vo2", rpe: 10 })]), null, "all out, but finished");
  assert.equal(advice([ride(1, strong), ride(4, strong)], { experience: "experienced" }), null);
  assert.equal(advice([ride(1, { level: 8, kind: "endurance" }), ride(2, { level: 8, kind: "endurance" })]), null, "long easy rides");
});

test("VO₂ max rides that were done to the end don't lower the FTP, however hard they felt", () => {
  const w = FOCUSED.map(workout).find((item) => kindOf(item) === "vo2" && Math.abs(item.level - usual.vo2) < 0.2);
  const rides = (more) =>
    [1, 4, 7].map((ago) => {
      const log = ride(ago, { kind: "vo2", rpe: 10, seconds: w.durationSec, minIntensityPct: 100, ergBailoutCount: 0, ...more });
      const { uncorroboratedHard, ridden } = evaluatePostRideAdaptation(log, w, { ...profile, progressionLevels: usual, levelsFtp: 250 });
      return { ...log, uncorroboratedHard, level: ridden };
    });
  assert.equal(advice(rides()), null);
  assert.deepEqual(advice(rides({ minIntensityPct: 80 })), { ftp: 240, up: false }, "with less power");
});

test("rides count for their own FTP only, for four weeks, and not after the rider kept it", () => {
  const logs = [1, 3, 5].map((ago) => ride(ago, tooHard));
  assert.ok(advice(logs));
  assert.equal(advice(logs, { ftp: 245 }), null);
  assert.equal(advice(logs, { ftpKept: today }), null);
  assert.ok(advice(logs, { ftpKept: addDaysStr(today, -9) }));
  assert.equal(advice([30, 32, 34].map((ago) => ride(ago, tooHard))), null);
  // Rides from before 0.4.12 have no kind.
  assert.equal(advice(logs.map(({ kind, level, ...l }) => l)), null);
  assert.equal(advice([]), null);
});

test("a ramp test learns from the rides after it", () => {
  const after = (ago, more) => [ride(ago, { kind: undefined, rampMapWatts: 333, rampCalculatedFtp: 250, ...more })];
  assert.equal(rampRatio(after(14), profile, 240, today), 0.735);
  assert.ok(rampRatio(after(14), profile, 260, today) > 0.75);
  assert.equal(rampRatio(after(60), profile, 240, today), 0.75, "long ago");
  assert.equal(rampRatio(after(14, { rampCalculatedFtp: 230 }), profile, 240, today), 0.75, "the rider didn't use it");
  assert.equal(rampRatio([], profile, 240, today), 0.75);
});

const ramp = createRampTestWorkout(250);
const hour = fitWorkout(ramp, 60);
const total = (intervals) => intervals.reduce((n, b) => n + b.durationSec, 0);
/** Rides these intervals to the second, at `ftp`. */
const recorded = (intervals, ftp = 250) =>
  intervals.flatMap((b) => Array(b.durationSec).fill(Math.round((ftp * b.pctFtp) / 100))).map((watts, i) => [i * 1000, watts, 150, 90, null, watts, 100]);

test("a low ramp test doesn't count when the rides fit the FTP", () => {
  const doubt = (calculatedFtp, logs, more) => doubtTest({ calculatedFtp }, logs, { ...profile, ...more }, today);
  const fine = [ride(5), ride(8), ride(12, tooHard)];
  assert.equal(doubt(237, fine), "rides");
  assert.equal(doubt(237, fine.slice(1)), "", "two rides don't show enough");
  assert.equal(doubt(237, [ride(3, tooHard), ...fine]), "", "the rides were too hard");
  assert.equal(doubt(237, fine.map((l) => ({ ...l, ftp: 240 }))), "", "rides with another FTP");
  assert.equal(doubt(245, fine), "", "about the same");
  assert.equal(doubt(270, fine), "", "a higher FTP");
  assert.equal(doubt(200, []), "early");
  assert.equal(doubt(200, fine), "early", "teaches nothing about the rider");
  assert.equal(doubt(150, fine, { saved: false }), "", "the FTP was only a guess");
  // 250 W is 79% of this rider's best minute, so the next test counts a bit more of it.
  assert.equal(learnRatio(profile, 250, 316), 0.771);
  assert.equal(learnRatio(profile, 250, 200), 0.775, "never above 80%");
});

test("a ramp test that is over goes on with easy riding, and keeps its length", () => {
  for (const at of [301, 360, 700, 1139, 1140, 1970]) {
    const over = endRamp(hour, hour.intervals, at);
    assert.equal(total(over), 3600);
    const next = over.findIndex((b, i) => total(over.slice(0, i)) === at);
    assert.equal(over[next].name, "Easy");
    assert.equal(endRamp(hour, over, at), null, "only once");
    // Alone, the test is over after its cool-down.
    assert.equal(total(endRamp(ramp, ramp.intervals, at)), at + 300);
  }
  assert.equal(endRamp(hour, hour.intervals, 100), null, "warm-up");
  assert.equal(endRamp(hour, hour.intervals, 2000), null, "easy riding");
  const other = workout(BUILTIN.find((w) => w.id === "w-ss-3x12") ?? BUILTIN[0]);
  assert.equal(endRamp(other, other.intervals, 700), null);
});

test("only the ramp counts for the FTP", () => {
  const over = endRamp(hour, hour.intervals, 1140);
  const result = calculateRampTestResult(recorded(over), 0.75);
  assert.deepEqual(result, calculateRampTestResult(recorded(over).slice(0, 1140), 0.75));
  assert.equal(result.mapWatts, Math.round(2.5 * (52 + 6 * 13)));
  assert.equal(result.sufficientData, true);
  // A rider who skips the ramp and rides easy for an hour hasn't done a test.
  for (const at of [301, 310, 370, 410])
    for (const ftp of [70, 100, 250]) assert.equal(calculateRampTestResult(recorded(endRamp(hour, hour.intervals, at), ftp), 0.75)?.sufficientData ?? false, false);
  // Less intensity isn't the end of the ramp.
  const eased = recorded(over).map((s, i) => (i < 800 ? s : [...s.slice(0, 5), Math.round(s[5] * 0.95), 95]));
  assert.equal(calculateRampTestResult(eased, 0.75).mapWatts, result.mapWatts);
  // Rides from before 0.4.8 have no targets.
  assert.equal(calculateRampTestResult(recorded(over).slice(0, 1140).map((s) => s.slice(0, 4)), 0.75).calculatedFtp, result.calculatedFtp);
});

const library = [...BUILTIN.map(workout), ramp];
const make = (more) =>
  generateTrainingPlan({ startDate: "2027-01-04", totalWeeks: 16, dayMinutes: { 2: 60, 4: 60, 6: 90 }, disciplineId: "gran_fondo", ftp: 250, weightKg: 75, retest: true, ...more }, library);
const testsOf = (plan) => Object.keys(plan.planMap).filter((day) => plan.dayMeta[day].isRampTest).sort();

test("a plan has a ramp test in easy weeks, four to six weeks apart, next to no hard ride", () => {
  const weeks = [{ 2: 60, 4: 60, 6: 90 }, { 1: 60, 2: 60 }, { 3: 60 }, { 1: 45, 2: 60, 3: 60, 4: 60, 5: 45, 6: 120, 0: 90 }, { 6: 90, 0: 90 }, { 2: 30, 4: 30, 6: 60 }];
  let tests = 0;
  for (const dayMinutes of weeks)
    for (const startDate of ["2027-01-04", "2027-01-07", "2027-01-10"])
      for (const mastersMode of [false, true])
        for (const includeRampTest of [false, true]) {
          const plan = make({ dayMinutes, startDate, mastersMode, includeRampTest });
          const days = plan.weeks.flatMap((w) => w.days);
          const found = testsOf(plan);
          tests += found.length;
          found.forEach((day, i) => {
            const n = days.findIndex((d) => d.date === day);
            assert.equal(days[n].workout.durationMin, dayMinutes[days[n].dow]);
            if (i) {
              const apart = daysBetween(found[i - 1], day);
              assert.ok(apart >= 19 && apart <= 48, `${apart} days`);
            }
            if (i || !includeRampTest) assert.ok(plan.shape.easyWeeks.includes(plan.dayMeta[day].week));
            for (const other of [days[n - 1], days[n + 1]]) assert.ok(!other?.workout?.isKeyStress);
          });
        }
  assert.ok(tests > 150, `${tests} tests`);
  assert.deepEqual(testsOf(make({ retest: false })), []);
  assert.deepEqual(testsOf(make({ dayMinutes: { 2: 30, 4: 30 } })), [], "no day is long enough");
});

test("nothing else in the plan changes for the tests", () => {
  const [with_, without] = [make(), make({ retest: false })];
  const tests = testsOf(with_);
  assert.equal(tests.length, 3);
  const others = (plan) => Object.fromEntries(Object.entries(plan.planMap).filter(([day]) => !tests.includes(day)));
  assert.deepEqual(others(with_), others(without));
});

test("with a new FTP the plan's hard rides keep about their watts", () => {
  const levels = { ...usual, sweet: 5, threshold: 5, vo2: 5 };
  const plan = generateTrainingPlan({ startDate: "2027-01-04", totalWeeks: 12, dayMinutes: { 2: 75, 4: 75, 6: 90 }, disciplineId: "gran_fondo", ftp: 250, weightKg: 75 }, library, levels);
  const planMeta = { config: plan.config, dayMeta: plan.dayMeta, levels };
  const next = { ...profile, progressionLevels: levels, levelsFtp: 250, ftp: 265 };
  const change = adaptPlan({ plans: plan.planMap, planMeta, library, levels: riderLevels(next), today: "2027-01-04" });
  assert.ok(change.changes.length && change.kinds.every((k) => k.to < k.from), "easier for the new FTP");
  const after = applyChanges(plan.planMap, planMeta, change);
  for (const { day, from } of change.changes) assert.equal(findWorkout(library, after.plans[day]).durationMin, from.durationMin);
  // And then nothing is left to ask.
  assert.equal(adaptPlan({ ...after, library, levels: riderLevels(next), today: "2027-01-04" }), null);
});

test("the account keeps what the FTP needs", () => {
  const settings = readSettings({ profile: { ...profile, ftpKept: today }, planMeta: { config: { retest: true }, phases: {}, dayMeta: {} } });
  assert.equal(settings.profile.ftpKept, today);
  assert.equal(settings.planMeta.config.retest, true);
  const start = Date.parse(today);
  const log = { ...ride(1), id: "abc", name: "Ride", start, seconds: 60 };
  assert.deepEqual(readRide({ id: "abc", updated: 1, data: { samples: [[start, 1, 1, 1]], workout: null, log } }).data.log, log);
});
