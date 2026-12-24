import assert from "node:assert/strict";
import test from "node:test";
import { bestsSince, digest, firstDay, ftpSteps, levelChanges, pulseTrend } from "../progress.mjs";
import { addDaysStr, defaultProgressionLevels, evaluatePostRideAdaptation, riderLevels } from "../planner.mjs";
import { workout } from "../training.mjs";

const TODAY = "2026-06-30";
const START = Date.parse("2026-06-30T17:00:00");
/** Seconds of a ride from [seconds, watts, bpm] blocks. `pause` is before the block. */
function ride(blocks, log = {}) {
  let at = START;
  const samples = blocks.flatMap(([seconds, watts, bpm = null, pause = 0]) => {
    at += pause * 1000;
    return Array.from({ length: seconds }, () => [(at += 1000), watts, bpm, 90, null, watts, 100]);
  });
  return { samples, log: { avgWatts: 150, seconds: samples.length, ...log } };
}
const day = (ago) => addDaysStr(TODAY, -ago);
const easy = (watts, bpm) => digest(ride([[600, 100, 110], [2400, watts, bpm]]));

test("best powers are the best unbroken seconds", () => {
  const { best } = digest(ride([[600, 100], [300, 250], [60, 300], [300, 100], [5, 700], [600, 100]]));
  assert.deepEqual(best, [700, 300, 260, 150, 0], "5 s, 1 min, 5 min, 20 min, and no hour");
  // The minute goes on after the pause, but the effort doesn't.
  assert.equal(digest(ride([[40, 400], [40, 400, null, 60], [60, 100]])).best[1], 300);
  assert.equal(digest(ride([[40, 400], [40, 400, null, 2], [60, 100]])).best[1], 400, "a gap of two seconds is no pause");
});

test("a sensor's mistake, a trainer test and a ride without power are no best", () => {
  assert.deepEqual(digest(ride([[60, 100], [2, 9000], [60, 100]])).best.slice(0, 2), [100, 100]);
  assert.equal(digest({ ...ride([[600, 300]]), workout: { isTrainerTest: true } }).best, undefined);
  assert.equal(digest(ride([[600, null, 120]])).best, undefined);
  assert.equal(digest({ log: {}, samples: [] }).best, undefined);
  assert.equal(digest({ log: {} }).best, undefined);
});

test("the heart rate counts only in steady riding with nothing harder before", () => {
  const steady = digest(ride([[600, 100, 110], [1800, 150, 130]])).pulse;
  // The first four minutes at a new power are for the heart to follow.
  assert.deepEqual(steady, [[150, 26, 130]]);
  const hard = digest(ride([[600, 100, 110], [300, 300, 170], [1800, 150, 145]])).pulse;
  assert.deepEqual(hard, [[300, 1, 170]], "not at 150 W, where the heart still recovers");
  assert.deepEqual(digest(ride([[600, 100, 110], [1800, 150, null]])).pulse, []);
  // From the second hour on, the heart rate drifts up.
  assert.deepEqual(digest(ride([[7200, 150, 130]])).pulse, [[150, 50, 130]]);
});

test("the FTP is a list of its changes", () => {
  const rides = [[200, 200], [150, 200], [80, 210], [79, 210], [3, 215]].map(([ago, ftp]) => ({ log: { dateLabel: day(ago), ftp } }));
  assert.deepEqual(ftpSteps(rides, 215, day(200), TODAY).map(({ value }) => value), [200, 210, 215]);
  const season = firstDay("season", TODAY);
  assert.deepEqual(ftpSteps(rides, 220, season, TODAY), [
    { day: season, value: 200 },
    { day: day(80), value: 210 },
    { day: day(3), value: 215 },
    { day: TODAY, value: 220 },
  ]);
  // A ramp test today: the ride has the FTP from before it.
  assert.deepEqual(ftpSteps([{ log: { dateLabel: TODAY, ftp: 200 } }], 214, TODAY, TODAY), [{ day: TODAY, value: 214 }]);
});

test("the best powers of a time stand beside the best ever", () => {
  const rides = [
    { log: { dateLabel: day(200) }, digest: { best: [900, 300, 260, 0, 0] } },
    { log: { dateLabel: day(10) }, digest: { best: [800, 320, 250, 0, 0] } },
    { log: { dateLabel: day(5) }, digest: { v: 1 } },
    { log: { dateLabel: day(4) } },
  ];
  const rows = bestsSince(rides, firstDay("season", TODAY));
  assert.deepEqual(rows.map((r) => [r.name, r.now.watts, r.ever.watts]), [["5 s", 800, 900], ["1 min", 320, 320], ["5 min", 250, 260]]);
  assert.equal(rows[0].ever.day, day(200));
  assert.equal(bestsSince(rides, day(3))[0].now, null, "none lately");
});

test("a fitter rider's heart beats slower at the same power", () => {
  // Every four days for a year: 140 bpm at 150 W at first, 128 at the end, and never the same power.
  const rides = Array.from({ length: 90 }, (_, i) => {
    const watts = 140 + (i % 3) * 10;
    const bpm = Math.round(140 - (12 * i) / 89 + (95 / 230) * (watts - 150) + [2, -3, 1, 0, -1][i % 5]);
    return { log: { dateLabel: day(360 - i * 4) }, digest: easy(watts, bpm) };
  });
  const year = pulseTrend(rides, 230, day(365), TODAY);
  assert.equal(year.watts, 150);
  assert.equal(year.dots.length, 90);
  assert.ok(Math.abs(year.before.value - 140) < 2, "first " + year.before.value);
  assert.ok(Math.abs(year.now - 128) < 2, "now " + year.now);
  const season = pulseTrend(rides, 230, firstDay("season", TODAY), TODAY);
  assert.equal(season.watts, 150, "the same power for every time");
  assert.ok(season.dots.length < 25 && season.now === year.now);
});

test("the heart rate needs three rides, and two times that are apart", () => {
  const rides = (...ago) => ago.map((n) => ({ log: { dateLabel: day(n) }, digest: easy(150, 130) }));
  assert.equal(pulseTrend([], 230, "", TODAY), null);
  assert.equal(pulseTrend([{ log: { dateLabel: day(3) }, digest: { v: 1 } }], 230, "", TODAY), null);
  assert.equal(pulseTrend(rides(9, 5), 230, day(9), TODAY).now, null);
  const few = pulseTrend(rides(20, 9, 5), 230, day(20), TODAY);
  assert.equal(Math.round(few.now), 130);
  assert.equal(few.before, null);
});

test("the levels show what the rides changed", () => {
  const threshold = workout({ id: "t", name: "3x12", blocks: [["Warm up", 600, 55, 90], ...[1, 2, 3].flatMap(() => [["Work", 720, 98, 90], ["Easy", 300, 55, 90]]), ["Cool down", 300, 50, 90]] });
  let profile = { ftp: 220, weightKg: 75, experience: "intermediate" };
  const usual = defaultProgressionLevels(220, 75, "intermediate");
  const rides = [];
  for (const ago of [60, 53, 46, 39, 32]) {
    const log = { dateLabel: day(ago), start: -ago, ftp: 220, rpe: 6, seconds: threshold.durationSec, avgWatts: 160, ifVal: 0.85, minIntensityPct: 100, ergBailoutCount: 0 };
    const after = evaluatePostRideAdaptation(log, threshold, profile);
    log.level = after.ridden;
    rides.push({ log, workout: threshold, digest: { did: after.ridden } });
    profile = { ...profile, progressionLevels: after.updatedLevels, levelsFtp: 220 };
  }
  const levels = riderLevels(profile);
  const all = Object.fromEntries(levelChanges(rides, profile, levels, 0, day(60)).map((row) => [row.kind, row]));
  assert.ok(all.threshold.level > usual.threshold && all.threshold.ridden);
  assert.equal(all.threshold.change, +(levels.threshold - usual.threshold).toFixed(1));
  assert.deepEqual([all.vo2.level, all.vo2.change, all.vo2.ridden], [usual.vo2, 0, false]);
  // Nothing changed since the last ride, and a break costs every level the same.
  const change = (rows) => rows.find(({ kind }) => kind === "threshold").change;
  assert.equal(change(levelChanges(rides, profile, levels, 0, day(30))), 0);
  assert.equal(change(levelChanges(rides, profile, riderLevels(profile, { lost: 1 }), 1, day(30))), -1);
  // A higher FTP makes the same watts easier, so the level is lower: 5% are about one level.
  const higher = { ...profile, ftp: 231 };
  assert.equal(change(levelChanges(rides, higher, riderLevels(higher), 0, day(30))), -1);
  assert.deepEqual(levelChanges([], profile, levels, 0, ""), []);
});
