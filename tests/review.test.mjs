import assert from "node:assert/strict";
import test from "node:test";
import { averages, intervalRows, perMinute, reviewRide, rowsSoFar } from "../review.mjs";
import { workout } from "../training.mjs";

const FTP = 200;
const make = (blocks, more = {}) =>
  workout({ id: "w", name: "Test", zone: 4, ...more, intervals: blocks.map(([durationSec, pctFtp]) => ({ name: "Block", durationSec, pctFtp, zone: 1 })) });
/** Three times ten minutes at threshold in an hour. */
const LONG = make([[600, 55], [600, 98], [300, 50], [600, 98], [300, 50], [600, 98], [600, 45]]);
const SHORT = make([[600, 55], ...Array.from({ length: 12 }, () => [[30, 125], [90, 50]]).flat(), [300, 45]], { zone: 6 });
const EASY = make([[3600, 65]], { zone: 2 });
/** The seconds of a ride through some blocks, each [index of the block, seconds, more]:
 * the `share` of the power that the rider held, the `intensity`, and the heart rate. */
function ride(w, parts, ftp = FTP) {
  let at = 1.7e12;
  return parts.flatMap(([index, seconds, { share = 1, intensity = 100, hr = 140 } = {}]) =>
    Array.from({ length: seconds ?? w.intervals[index].durationSec }, (_, i) => {
      const target = Math.round((ftp * w.intervals[index].pctFtp * intensity) / 1e4);
      return [(at += 1000), Math.round(target * share), typeof hr === "function" ? hr(i) : hr, 90, null, target, intensity];
    }),
  );
}
const all = (w, change = () => ({})) => w.intervals.map((b, i) => [i, b.durationSec, change(i)]);
const review = (w, parts) => reviewRide({ samples: ride(w, parts), workout: w, ftp: FTP });

test("every interval has what was planned and what was done", () => {
  const { intervals, wanted, full, text, chart } = review(LONG, all(LONG));
  assert.deepEqual([wanted, full, intervals.length], [3, 3, 3]);
  assert.deepEqual(intervals[0], { seconds: 600, target: 196, watts: 196, hr: 140, late: 140, intensity: 100, held: true });
  assert.equal(text, "All 3 intervals held, heart rate steady.");
  assert.equal(chart.reduce((sum, b) => sum + b.durationSec, 0), 3600);
  assert.equal(chart.length, 7);
});

test("the sentence says what matters most", () => {
  const say = (change) => review(LONG, all(LONG, change)).text;
  assert.equal(say((i) => (i === 5 ? { share: 0.9 } : {})), "Interval 3 was 10% under target, the others held.");
  assert.equal(say((i) => (i > 1 ? { share: 0.88 } : {})), "2 of 3 intervals under target, the last by 12%.");
  assert.equal(say(() => ({ share: 0.9 })), "All intervals under target, the last by 10%.");
  assert.equal(say(() => ({ intensity: 92 })), "All 3 intervals held, power turned down to 92%.");
  assert.equal(say((i) => (i === 5 ? { intensity: 90 } : {})), "All 3 intervals finished, with less power in interval 3.");
  assert.equal(say(() => ({ intensity: 105 })), "All 3 intervals held, power turned up to 105%.");
  assert.equal(say((i) => ({ hr: 150 + i * 3 })), "All 3 intervals held. Heart rate 12 beats higher in the last.");
  assert.equal(say((i) => ({ hr: 150 + i })), "All 3 intervals held.");
  assert.equal(say(() => ({ hr: null })), "All 3 intervals held.");
});

test("a highlighted interval has its average power, heart rate and cadence", () => {
  const { did, intervals } = review(LONG, all(LONG, (i) => ({ hr: (second) => 120 + i * 5 + (second < 300 ? 0 : 10) })));
  assert.deepEqual(did(600, 1200), { watts: 196, hr: 130, rpm: 90 });
  assert.deepEqual(did(2400, 3000).hr, 150);
  assert.deepEqual(intervals.map(({ hr, late }) => [hr, late]), [[130, 135], [140, 145], [150, 155]], "the table has the same average");
  const early = review(LONG, [[0], [1, 200, { hr: null }]]);
  assert.deepEqual(early.did(600, 1200), { watts: 196, hr: null, rpm: 90 });
  assert.deepEqual(early.did(1500, 2100), { watts: null, hr: null, rpm: null }, "not ridden");
});

test("during the ride it has the seconds so far", () => {
  const averagesSoFar = (points, from, to) => averages(rowsSoFar(points).slice(from, to));
  const points = Array.from({ length: 90 }, (_, i) => ({ t: i + 1, watts: i < 60 ? 100 : 200, hr: i < 60 ? 120 : 150, rpm: i < 60 ? 80 : 95 }));
  assert.deepEqual(averagesSoFar(points, 0, 60), { watts: 100, hr: 120, rpm: 80 });
  assert.deepEqual(averagesSoFar(points, 60, 360), { watts: 200, hr: 150, rpm: 95 });
  assert.deepEqual(averagesSoFar(points, 360, 420), { watts: null, hr: null, rpm: null });
  // Back to the start of the interval: the second try counts.
  const again = [...points, ...Array.from({ length: 30 }, (_, i) => ({ t: 61 + i, watts: 210, hr: 160, rpm: 85 }))];
  assert.deepEqual(averagesSoFar(again, 60, 360), { watts: 210, hr: 160, rpm: 85 });
  // A ride saved by an older Aero has no heart rate or cadence in its chart.
  assert.deepEqual(averagesSoFar([{ t: 3, watts: 100, hrNorm: 60 }], 0, 60), { watts: 100, hr: null, rpm: null });
});

test("the chart has heart rate and cadence as they are, and gaps where there is none", () => {
  const row = (hr, rpm) => [0, 200, hr, rpm];
  const rows = [...Array(20).fill(row(150, 90)), ...Array(20).fill(row(null, 0)), ...Array(20).fill(row(160, 80))];
  const { hr, rpm } = perMinute(rows, 10);
  assert.deepEqual(hr, [[[5, 150], [15, 150]], [[45, 160], [55, 160]]]);
  assert.deepEqual(rpm, [[[5, 90], [15, 90]], [[45, 80], [55, 80]]]);
  // A few lost seconds are no gap, and neither they nor nonsense change the line.
  const few = perMinute([...Array(6).fill(row(150, 90)), row(0, 0), row(255, 3), ...Array(4).fill(row(150, 90))], 6);
  assert.deepEqual([few.hr, few.rpm], [[[[3, 150], [9, 150]]], [[[3, 90], [9, 90]]]]);
  assert.deepEqual(perMinute([], 5), { hr: [], rpm: [] });
  // The review after the ride has the same.
  const { pulse } = review(LONG, all(LONG));
  assert.ok(pulse.hr.length === 1 && pulse.hr[0].every(([, bpm]) => bpm === 140));
  assert.ok(pulse.rpm.length === 1 && pulse.rpm[0].every(([, rpm]) => rpm === 90));
});

test("intervals of a few seconds are finished, not held", () => {
  const { text, intervals } = review(SHORT, all(SHORT, () => ({ share: 0.9 })));
  assert.equal(text, "All 12 intervals finished.");
  assert.ok(intervals.every((interval) => interval.held === null));
});

test("a ride that ended early shows what is left", () => {
  const early = review(LONG, all(LONG).slice(0, 4));
  assert.equal(early.text, "2 of 3 intervals finished.");
  assert.deepEqual(early.chart.filter((b) => b.missed).map((b) => b.durationSec), [300, 600, 600]);
  assert.equal(review(LONG, [[0], [1, 200]]).text, "Stopped during the interval.");
  assert.equal(review(LONG, [[0, 400]]).text, "Stopped before the intervals.");
  // Only the easy end is missing.
  assert.match(review(LONG, all(LONG).slice(0, 6)).text, /^All 3 intervals held/);
  assert.equal(review(EASY, [[0, 2400]]).text, "40 of 60 min ridden.");
  assert.equal(review(EASY, [[0, 2]]).text, "Under a minute.");
});

test("skipping and going back are no riddle", () => {
  // The rider skips the second interval at once, and later repeats the third.
  const skipped = review(LONG, [[0], [1], [2], [3, 5], [4], [5], [6]]);
  assert.deepEqual([skipped.full, skipped.text], [2, "2 of 3 intervals finished."]);
  assert.deepEqual(skipped.chart.filter((b) => b.missed), []);
  const again = review(LONG, [[0], [1], [2], [3], [4], [5], [4], [5], [6]]);
  assert.deepEqual([again.full, again.intervals.length], [3, 4]);
  assert.match(again.text, /^All 3 intervals held/);
});

test("easy rides", () => {
  const say = (more, w = EASY) => review(w, all(w, () => more)).text;
  assert.equal(say({}), "Heart rate steady all the way.");
  assert.equal(say({ hr: null }), "Ridden as planned.");
  assert.equal(say({ hr: (i) => 130 + i / 200 }), "Ridden as planned.", "a small rise is usual");
  assert.match(say({ hr: (i) => 125 + i / 100 }), /^Heart rate up in the second half/);
  assert.equal(say({ share: 1.2, hr: null }), "20% harder than planned.");
  assert.equal(say({ intensity: 120, hr: null }), "Power turned up to 120%.");
});

test("rides from before the targets were saved use the workout", () => {
  const samples = ride(LONG, all(LONG, (i) => (i === 5 ? { share: 0.9 } : {}))).map((row) => row.slice(0, 5));
  assert.equal(reviewRide({ samples, workout: LONG, ftp: FTP }).text, "Interval 3 was 10% under target, the others held.");
});

test("a ramp in whole watts is still one block after the other", () => {
  const ramp = make([...Array.from({ length: 40 }, (_, i) => [15, 45 + i * 0.4]), [480, 100], [240, 50], [480, 100], [300, 45]]);
  for (const ftp of [90, 147, 333]) {
    const samples = ride(ramp, all(ramp), ftp);
    const whole = reviewRide({ samples, workout: ramp, ftp });
    assert.deepEqual([whole.wanted, whole.full], [2, 2], ftp + " W");
    const part = reviewRide({ samples: samples.slice(0, 900), workout: ramp, ftp });
    assert.equal(part.chart.reduce((sum, b) => sum + b.durationSec, 0), 2100, ftp + " W");
  }
});

test("a lost connection takes nothing away but its own seconds", () => {
  const gone = (from, to) => ride(LONG, all(LONG)).map((row, i) => (i >= from && i < to ? [row[0], null, null, ...row.slice(3)] : row));
  const short = reviewRide({ samples: gone(700, 730), workout: LONG, ftp: FTP });
  assert.deepEqual([short.intervals[0].watts, short.intervals[0].held], [196, true]);
  assert.match(short.text, /^All 3 intervals held/);
  assert.ok(short.line.every(([, watts]) => Number.isFinite(watts)));
  // Most of an interval of its own: nothing can be said about that one.
  const lost = make([[600, 55], [120, 110], [120, 50], [120, 110], [120, 50], [120, 110], [2400, 50]]);
  const samples = ride(lost, all(lost)).map((row, i) => (i >= 840 && i < 960 ? [row[0], null, ...row.slice(2)] : row));
  const { intervals, text } = reviewRide({ samples, workout: lost, ftp: FTP });
  assert.deepEqual([intervals[1].watts, intervals[1].held, text], [null, null, "All 3 intervals finished."]);
  assert.equal(reviewRide({ samples: gone(0, 1000), workout: LONG, ftp: FTP }), null);
});

test("no review without power, without a workout, or for a test of the trainer", () => {
  const samples = ride(EASY, all(EASY));
  assert.equal(reviewRide({ samples: samples.map((row) => [row[0], null]), workout: EASY, ftp: FTP }), null);
  assert.equal(reviewRide({ samples, workout: null, ftp: FTP }), null);
  assert.equal(reviewRide({ samples: [], workout: EASY, ftp: FTP }), null);
  assert.equal(reviewRide({ samples, workout: { ...EASY, isTrainerTest: true }, ftp: FTP }), null);
  assert.equal(reviewRide({ samples, workout: { ...EASY, isRampTest: true }, ftp: FTP }).text, "");
});

test("many equal intervals are one row of the table", () => {
  const { intervals } = review(SHORT, all(SHORT));
  assert.deepEqual(intervalRows(intervals), [{ ...intervals[0], count: 12 }]);
  const few = review(LONG, all(LONG)).intervals;
  assert.deepEqual(intervalRows(few).map((row) => row.count), [1, 1, 1]);
});
