import assert from "node:assert/strict";
import test from "node:test";
import {
  BESTS,
  bestsSince,
  digest,
  firstDay,
  fitnessDays,
  formName,
  ftpSteps,
  levelChanges,
  moved,
  periods,
  pulseTrend,
  pulseZonesSince,
  split,
  ZONE_TOPS,
  zonesSince,
} from "../progress.mjs";
import { addDaysStr, computeLocalLoadState, defaultProgressionLevels, evaluatePostRideAdaptation, riderLevels } from "../planner.mjs";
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
const MINUTE = BESTS.findIndex(([seconds]) => seconds === 60);
const easy = (watts, bpm) => digest(ride([[600, 100, 110], [2400, watts, bpm]]));

/** The best powers of the times in the list. */
const listed = (list) => list.filter((_, i) => BESTS[i][2]);

test("best powers are the best unbroken seconds", () => {
  const { best } = digest(ride([[600, 100], [300, 250], [60, 300], [300, 100], [5, 700], [600, 100]]));
  assert.deepEqual(listed(best), [700, 300, 260, 150, 0], "5 s, 1 min, 5 min, 20 min, and no hour");
  assert.equal(best.length, BESTS.length);
  assert.ok(best.every((watts, i) => !i || watts <= best[i - 1]), "a longer effort isn't harder");
  // The minute goes on after the pause, but the effort doesn't.
  assert.equal(digest(ride([[40, 400], [40, 400, null, 60], [60, 100]])).best.at(MINUTE), 300);
  assert.equal(digest(ride([[40, 400], [40, 400, null, 2], [60, 100]])).best.at(MINUTE), 400, "a gap of two seconds is no pause");
});

test("a sensor's mistake, a trainer test and a ride without power are no best", () => {
  assert.deepEqual(digest(ride([[60, 100], [2, 9000], [60, 100]])).best.slice(0, 2), [100, 100]);
  assert.equal(digest({ ...ride([[600, 300]]), workout: { isTrainerTest: true } }).best, undefined);
  assert.equal(digest(ride([[600, null, 120]])).best, undefined);
  assert.equal(digest({ log: {}, samples: [] }).best, undefined);
  assert.equal(digest({ log: {} }).best, undefined);
});

test("a recording in an unknown form has no summary, and doesn't stop the others", () => {
  assert.deepEqual(digest({ log: { ftp: 200 }, samples: [{ t: 0, note: "x" }] }), digest({ log: {}, samples: [] }));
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
    { log: { dateLabel: day(200) }, digest: { best: [950, 900, 0, 0, 0, 300, 0, 0, 260] } },
    { log: { dateLabel: day(10) }, digest: { best: [850, 800, 0, 0, 0, 320, 0, 0, 250] } },
    { log: { dateLabel: day(5) }, digest: { v: 1 } },
    { log: { dateLabel: day(4) } },
  ];
  const every = bestsSince(rides, firstDay("season", TODAY));
  assert.deepEqual(every.map(({ seconds }) => seconds), [1, 5, 60, 300], "only times that a ride has");
  const rows = every.filter((row) => row.listed);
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

test("the seconds of a ride go to the zones of its FTP", () => {
  const { zones, beats } = digest(ride([[600, 100, 112], [300, 190, 158], [60, 260, 171], [10, 600, null]], { ftp: 200 }));
  assert.deepEqual(zones, [600, 0, 0, 300, 0, 60, 10]);
  assert.equal(ZONE_TOPS.length, zones.length - 1);
  assert.deepEqual(split(zones), [600, 300, 70]);
  assert.deepEqual(beats, [[110, 600], [155, 300], [170, 60]]);
  assert.equal(digest(ride([[600, 100]])).zones, undefined, "no FTP, no zones");
  // The top of a zone belongs to it, as in the list of the zones.
  assert.deepEqual(digest(ride([[1, 109], [1, 110], [1, 150], [1, 151], [1, 189], [1, 190], [1, 300], [1, 301]], { ftp: 200 })).zones, [1, 2, 2, 1, 0, 1, 1]);
  // Without power, the heart rate still counts.
  const pulse = digest(ride([[600, null, 120]], { ftp: 200 }));
  assert.deepEqual([pulse.beats, pulse.zones], [[[120, 600]], undefined]);
});

test("the zones add up over a time", () => {
  const rides = [100, 40, 3].map((ago) => ({ log: { dateLabel: day(ago) }, digest: digest(ride([[600, 100, 112], [300, 190, 158]], { ftp: 200 })) }));
  rides.push({ log: { dateLabel: day(2) }, digest: { v: 2 } }, { log: { dateLabel: day(1) } });
  assert.deepEqual(zonesSince(rides, day(50)), [1200, 0, 0, 600, 0, 0, 0]);
  assert.deepEqual(zonesSince(rides, day(50), day(30)), [600, 0, 0, 300, 0, 0, 0]);
  assert.deepEqual(zonesSince([], ""), [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(pulseZonesSince(rides, "", 190), [1800, 0, 0, 900, 0], "114, 133, 152 and 171 bpm");
  assert.deepEqual(pulseZonesSince(rides, "", 170), [0, 1800, 0, 0, 900], "with another highest heart rate");
});

test("the distance of runs and swims adds up by sport", () => {
  const run = (ago, meters, type = "Run") => ({ day: day(ago), type, meters, seconds: meters / 3 });
  const list = [run(0, 5000), run(3, 12000, "TrailRun"), run(7, 8000), run(1, 1500, "Swim"), run(2, 40000, "Ride"), { day: day(1), type: "Run", seconds: 1800 }];
  assert.deepEqual(moved(list, "run", day(6), TODAY), { meters: 17000, seconds: 17000 / 3 + 1800, longest: 12000 });
  assert.equal(moved(list, "swim", day(6), TODAY).meters, 1500);
  assert.deepEqual(moved([], "run", day(6), TODAY), { meters: 0, seconds: 0, longest: 0 });
});

test("fitness follows the load, and form needs six weeks", () => {
  const logs = Array.from({ length: 60 }, (_, i) => ({ dateLabel: day(59 - i), tss: 70 }));
  const days = fitnessDays(logs, [], null, day(59), TODAY);
  assert.equal(days.length, 60);
  assert.ok(days.every(({ fitness }, i) => !i || fitness > days[i - 1].fitness), "it rises with the same load each day");
  assert.deepEqual([days[41].form, days[42].form !== null], [null, true]);
  // The same numbers as everywhere in Aero.
  const now = computeLocalLoadState(logs, [], TODAY);
  assert.deepEqual([Math.round(days.at(-1).fitness), Math.round(days.at(-1).form)], [now.ctl, now.tsb]);
  // A shorter time starts with the fitness from before it.
  const season = fitnessDays(logs, [], null, day(9), TODAY);
  assert.equal(season.length, 10);
  assert.equal(season.at(-1).fitness, days.at(-1).fitness);
  assert.deepEqual(fitnessDays([], [], null, day(9), TODAY), []);
});

test("the days of Intervals.icu count before Aero's own", () => {
  const logs = [{ dateLabel: day(3), tss: 50 }];
  const run = { day: day(2), tss: 40, id: 1 };
  const known = [
    { day: day(3), ctl: 60, atl: 70, load: 90 },
    { day: day(2), ctl: 61, atl: 66, load: null },
    { day: day(1), ctl: null, atl: null, load: null },
  ];
  const days = fitnessDays(logs, [run], known, day(3), TODAY);
  assert.deepEqual(days.map(({ load }) => load), [90, 40, 0, 0]);
  assert.deepEqual(days.slice(0, 2).map(({ fitness, form }) => [fitness, form]), [[60, -10], [61, -5]]);
  // The days that it doesn't have go on from there.
  assert.ok(days[2].fitness < 61 && days[3].fitness < days[2].fitness && days[3].fitness > 57);
  // Rides from before Aero's first one count too.
  assert.equal(fitnessDays(logs, [], [{ day: day(20), ctl: 55, atl: 50, load: 0 }], day(20), TODAY)[0].fitness, 55);
});

test("the form has a name for its size against the fitness", () => {
  const names = (fitness, ...forms) => forms.map((form) => formName({ form, fitness }));
  assert.deepEqual(names(60, 15, 6, 0, -6, -12, -20), ["Very fresh", "Fresh", "Balanced", "Balanced", "Building", "Overloaded"]);
  assert.deepEqual(names(2, 0.5, -1), ["Balanced", "Balanced"], "hardly any load isn't a state");
  assert.deepEqual(names(30, -10, -16), ["Building", "Overloaded"], "a long run isn't too much for low fitness");
  assert.equal(formName({ form: -20, fitness: 40, hard: false }), "Building", "in a week with less than usual");
  const loads = [...Array(60).fill(60), ...Array(7).fill(40), ...Array(7).fill(150)].map((tss, i) => ({ dateLabel: day(73 - i), tss }));
  const days = fitnessDays(loads, [], null, day(20), TODAY);
  assert.deepEqual([days[13].hard, days.at(-1).hard, formName(days.at(-1))], [false, true, "Overloaded"]);
});

test("a time is in whole weeks, months or years", () => {
  const weeks = periods(firstDay("season", TODAY), TODAY, day(400)); // 2026-03-31, a Tuesday
  assert.deepEqual([weeks.length, weeks[0], weeks.at(-1)], [13, { day: "2026-04-06", end: "2026-04-12" }, { day: "2026-06-29", end: "2026-07-05" }]);
  assert.equal(periods(day(20), TODAY, day(20))[0].day, "2026-06-08", "the first week of a new rider");
  const months = periods(firstDay("year", TODAY), TODAY, day(900));
  assert.deepEqual([months.length, months[0], months.at(-1)], [12, { day: "2025-07-01", end: "2025-07-31" }, { day: "2026-06-01", end: "2026-06-30" }]);
  const years = periods("2023-02-01", TODAY, "2023-02-01");
  assert.deepEqual(years.map(({ day, end }) => [day, end]), [2023, 2024, 2025, 2026].map((y) => [y + "-01-01", y + "-12-31"]));
});
