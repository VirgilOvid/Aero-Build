import assert from "node:assert/strict";
import test from "node:test";
import { levelAfter, levelOf } from "../levels.mjs";
import { asPlanned, candidates, dayShows, daysRidden, findIntervals, isDone, isSecret, longestRide, nameOf, outsideId, recentMinutes, sameRide, toSamples } from "../outside.mjs";
import { digest } from "../progress.mjs";
import { reviewRide } from "../review.mjs";
import { readRide } from "../shared/checks.ts";
import { workout } from "../training.mjs";

const FTP = 200;
const START = Date.parse("2026-12-20T09:00:00Z");
const make = (id, blocks, more = {}) =>
  workout({ id, name: id, zone: 4, ...more, intervals: blocks.map(([durationSec, pctFtp]) => ({ name: "Block", durationSec, pctFtp, zone: 1 })) });
/** Three times ten minutes at threshold in an hour. */
const LONG = make("long", [[600, 55], [600, 98], [300, 50], [600, 98], [300, 50], [600, 98], [600, 45]]);
const EASY = make("easy", [[3600, 65]], { zone: 2 });
/** What Intervals.icu has of a ride through some blocks of [seconds, percent of FTP]. */
function streams(blocks, { power = true } = {}) {
  const watts = blocks.flatMap(([seconds, pct]) => Array.from({ length: seconds }, () => (pct * FTP) / 100));
  const same = (value) => watts.map(() => value);
  return { time: watts.map((_, i) => i), ...(power && { watts }), heartrate: same(140), cadence: same(85), velocity_smooth: same(8) };
}
const activity = (more) => ({ id: "i77", type: "Ride", day: "2026-12-20", start: "2026-12-20T09:00:00Z", name: "Along the river", seconds: 3600, ...more });
const ridden = (blocks, w = LONG, { power, ...more } = {}) => asPlanned(activity(more), streams(blocks, { power }), w, FTP);
const plan = (w) => w.intervals.map((b) => [b.durationSec, b.pctFtp]);

test("the seconds of a ride: short gaps are filled, long ones and stops are pauses", () => {
  const samples = toSamples(
    { time: [0, 1, 4, 5, 60, 61, 62], watts: [100, 110, null, 120, 130, 0, 0], heartrate: [90, null, 92, 93, 94, 95, 96], velocity_smooth: [5, 5, 5, 5, 5, 0, 2] },
    START,
  );
  assert.deepEqual(samples.map((row) => (row[0] - START) / 1000), [1, 2, 3, 4, 5, 6, 61, 63]);
  assert.deepEqual(samples.map((row) => row[1]), [100, 110, 110, 110, 0, 120, 130, 0]);
  assert.deepEqual(samples[0], [START + 1000, 100, 90, null, 18, null, null, null]);
  assert.deepEqual(samples[1].slice(2), [null, null, 18, null, null, null]);
  assert.equal(toSamples({ time: [0, 1], heartrate: [90, 91] }, START)[0][1], null, "no power meter");
  assert.deepEqual([toSamples({}, START), toSamples(undefined, START), toSamples({ time: "x" }, START)], [[], [], []]);
});

test("the planned intervals count wherever they are in the ride", () => {
  const found = findIntervals(toSamples(streams([[1500, 60], [600, 98], [900, 40], [600, 105], [30, 0], [600, 93], [300, 50]]), START), LONG, FTP);
  assert.deepEqual(found.map(({ at, seconds }) => [at, seconds]), [[1500, 600], [3000, 600], [3630, 600]]);
  assert.deepEqual(found.map(({ share }) => +share.toFixed(2)), [1, 1.07, 0.95]);
  const less = findIntervals(toSamples(streams([[600, 60], [600, 98], [1800, 60]]), START), LONG, FTP);
  assert.equal(less.filter(Boolean).length, 1);
});

test("one long effort isn't counted twice", () => {
  const found = findIntervals(toSamples(streams([[600, 60], [900, 98], [600, 60]]), START), LONG, FTP);
  assert.equal(found.filter(Boolean).length, 1);
});

test("a ride with the planned intervals is the planned ride, at its level", () => {
  const { done, log, samples } = ridden([[900, 60], ...plan(LONG), [600, 55]], LONG, { rpe: 7 });
  assert.ok(done);
  assert.equal(log.level, levelOf(LONG));
  const { id, workoutId, name, dateLabel, outside, uploaded, rpe, ftp, kind } = log;
  assert.deepEqual(
    { id, workoutId, name, dateLabel, outside, uploaded, rpe, ftp, kind },
    { id: "icu-i77", workoutId: "long", name: "long", dateLabel: "2026-12-20", outside: "Along the river", uploaded: true, rpe: 7, ftp: FTP, kind: "threshold" },
  );
  // The account takes it like any other ride.
  const sent = JSON.parse(JSON.stringify({ id, updated: 5, data: { samples, workout: LONG, log } }));
  assert.deepEqual(readRide(sent)?.data.log, sent.data.log);
});

test("less than planned is a lower level, and never above the plan", () => {
  const two = ridden([[600, 55], [600, 98], [300, 50], [600, 98], [300, 50], [600, 88], [600, 45]]);
  assert.ok(two.log.level <= levelOf(LONG));
  const strong = ridden(plan(LONG).map(([s, pct]) => [s, pct * 1.1]));
  assert.equal(strong.log.level, levelOf(LONG));
});

test("another ride isn't the planned one", () => {
  assert.equal(ridden([[3600, 65]]).done, false, "easy instead of hard");
  assert.equal(ridden([[600, 60], [600, 98], [2400, 60]]).done, false, "one of three intervals");
  assert.equal(ridden(plan(LONG).slice(0, 6)).done, false, "a bit too short");
  assert.equal(ridden([[600, 60], [2700, 95], [300, 50]], EASY).done, false, "hard instead of easy");
  assert.equal(ridden([[1800, 65]], EASY).done, false, "half as long");
  assert.equal(ridden([[3600, 66]], EASY).done, true);
  assert.equal(ridden([[3600, 66]], { ...EASY, isRampTest: true }).done, false, "a test needs the trainer");
});

test("without a power meter, the load decides, and the level stays", () => {
  const close = ridden([[3600, 98]], LONG, { power: false, tss: LONG.tss * 1.1 });
  assert.deepEqual([close.done, close.log.level, close.log.avgWatts, close.log.tss], [true, null, null, LONG.tss * 1.1]);
  assert.equal(ridden([[3600, 98]], LONG, { power: false, tss: LONG.tss * 0.5 }).done, false);
  assert.equal(ridden([[3600, 98]], LONG, { power: false }).done, false, "nobody knows how hard it was");
  assert.equal(ridden([[3600, 65]], EASY, { power: false }).done, true);
});

test("a ride that was typed in only has its time", () => {
  const { samples, log } = asPlanned(activity({ tss: 50 }), {}, EASY, FTP);
  assert.deepEqual([samples.length, samples[0][1], log.seconds, log.level], [3600, null, 3600, null]);
  assert.equal(asPlanned(activity({ seconds: null }), {}, EASY, FTP), null);
  assert.equal(asPlanned(activity({ start: "soon" }), streams([[60, 50]]), EASY, FTP), null);
});

test("only rides of a planned day that Aero doesn't have", () => {
  const plans = { "2026-12-20": "long", "2026-12-19": "easy", "2026-11-01": "easy" };
  const find = (id) => ({ long: LONG, easy: EASY })[id];
  const pick = (activities, more) =>
    candidates({ activities, logs: [], plans, find, today: "2026-12-21", from: "2026-11-23", ...more }).map(([w, a]) => w.id + " " + a.id);
  assert.deepEqual(pick([activity(), activity({ id: "i5", day: "2026-12-19", start: "2026-12-19T09:00:00Z" })]), ["easy i5", "long i77"]);
  for (const type of ["Run", "EBikeRide", "EMountainBikeRide", "Walk", null]) assert.deepEqual(pick([activity({ type })]), [], type);
  for (const type of ["VirtualRide", "GravelRide", "MountainBikeRide", "TrackRide", "Cyclocross"]) assert.equal(pick([activity({ type })]).length, 1, type);
  assert.deepEqual(pick([activity({ day: "2026-12-18" }), activity({ day: "2026-11-01" }), activity({ seconds: null })]), []);
  assert.deepEqual(pick([activity()], { compared: { "icu-i77": "long" } }), []);
  assert.deepEqual(pick([activity()], { compared: { "icu-i77": "easy" } }), ["long i77"], "after the plan changed");
  assert.deepEqual(pick([activity()], { off: ["icu-i77"] }), [], "the rider took it off");
  const log = { id: "ride-1", workoutId: "long", dateLabel: "2026-12-20", start: START - 9e6, seconds: 3600 };
  assert.deepEqual(pick([activity()], { logs: [log] }), [], "the planned ride is done");
  assert.ok(isDone(LONG, "2026-12-20", [log]));
});

test("a ride that Aero has isn't another one", () => {
  const log = { id: "ride-1", start: START, seconds: 3500 };
  assert.ok(sameRide(log, activity()));
  assert.ok(sameRide({ ...log, start: START - 60000 }, activity()), "started a minute earlier");
  assert.ok(!sameRide({ ...log, start: START + 3 * 3600e3 }, activity()));
  assert.ok(!sameRide({ ...log, start: START - 3400e3 }, activity()), "right before it");
  assert.ok(sameRide({ id: outsideId(activity()), start: 0, seconds: 1 }, activity()));
  assert.ok(!sameRide(log, activity({ start: undefined, seconds: null })));
});

test("a ride outside confirms or raises a level, but never lowers it", () => {
  const { log } = ridden(plan(LONG).map(([s, pct]) => [s, pct > 80 ? pct * 0.92 : pct]));
  assert.ok(log.level < levelOf(LONG));
  const high = levelOf(LONG) + 2;
  assert.deepEqual(levelAfter(high, log, LONG), { ...levelAfter(high, log, LONG), level: high, tooHard: false });
  assert.ok(levelAfter(1, log, LONG).level > 1);
});

test("the review finds the intervals too", () => {
  const { log, samples } = ridden([[900, 60], ...plan(LONG), [600, 55]]);
  const review = reviewRide({ samples, workout: LONG, ftp: FTP, log });
  assert.equal(review.text, "All 3 planned intervals found.");
  assert.deepEqual(review.intervals[0], { seconds: 600, target: 196, watts: 196, hr: 140, intensity: 100, held: true });
  assert.equal(review.chart.reduce((sum, b) => sum + b.durationSec, 0), samples.length);
  assert.deepEqual(review.chart.map((b) => !!b.free), [true, false, true, false, true, false, true]);
  const one = ridden([[900, 60], [600, 98], [2400, 60]]);
  assert.equal(reviewRide({ ...one, workout: LONG, ftp: FTP }).text, "1 of 3 planned intervals found.");
  const easy = ridden([[4200, 66]], EASY);
  assert.equal(reviewRide({ ...easy, workout: EASY, ftp: FTP }).text, "70 min ridden, 60 planned.");
});

test("best powers count outside, but the heart rate doesn't", () => {
  const blocks = [[3600, 70]];
  const outside = ridden(blocks, EASY);
  const { best, pulse } = digest({ ...outside, workout: EASY });
  assert.equal(best[2], 140);
  assert.equal(pulse.length, 0);
});

test("rides of Strava only show their day", () => {
  assert.equal(nameOf({ name: "", source: "STRAVA" }), "Strava ride");
  assert.equal(isSecret({ source: "STRAVA", seconds: null }), true);
  assert.equal(isSecret({ source: "STRAVA", seconds: 3600 }), false);
  assert.equal(isSecret({ source: "GARMIN_CONNECT", seconds: null }), false);
});

test("a day shows its plan, or what was ridden instead", () => {
  const today = "2026-12-24";
  const ride = { id: "r", workoutId: "easy", dateLabel: "2026-12-20", seconds: 3600 };
  const day = (key, more) => dayShows({ key, plan: undefined, rides: [], external: [], ...more }, today);
  assert.deepEqual(day("2026-12-20", { plan: LONG }), { plan: LONG, done: false }); // Missed
  assert.deepEqual(day("2026-12-20", { plan: LONG, rides: [ride] }), { ridden: ride, done: true });
  assert.deepEqual(day("2026-12-20", { plan: EASY, rides: [ride] }), { plan: EASY, done: true });
  assert.deepEqual(day(today, { plan: LONG, rides: [{ ...ride, dateLabel: today }] }), { plan: LONG, done: false }); // Still to come
  assert.deepEqual(day("2026-12-20", { external: [{ id: "o" }] }), { ridden: { id: "o" }, done: true });
  assert.deepEqual(day("2026-12-20"), { ridden: undefined, done: false });
  // Cut short, but ridden. Its time is beside it.
  assert.deepEqual(day("2026-12-20", { plan: EASY, rides: [{ ...ride, seconds: 600 }] }), { plan: EASY, done: true });
  assert.deepEqual(day(today, { plan: EASY, rides: [{ ...ride, dateLabel: today, seconds: 600 }] }), { plan: EASY, done: true });
  assert.equal(isDone(undefined, "2026-12-20", [ride]), false);
  // A run or a walk isn't the planned ride, and a ride outside goes before a walk.
  const walk = activity({ id: "w", type: "Walk" });
  const outside = activity({ id: "o", type: "GravelRide" });
  assert.deepEqual(day("2026-12-20", { plan: LONG, external: [walk] }), { plan: LONG, done: false });
  assert.deepEqual(day("2026-12-20", { plan: LONG, external: [walk, outside] }), { ridden: outside, done: true });
  assert.deepEqual(day("2026-12-20", { external: [walk] }), { ridden: walk, done: true });
});

test("A walk doesn't end a break from riding", () => {
  const others = ["Walk", "Run", "Yoga"].map((type, i) => activity({ type, day: "2026-12-1" + i }));
  const rides = ["Ride", "VirtualRide", "EBikeRide", undefined].map((type, i) => activity({ type, day: "2026-12-0" + (i + 1) }));
  const logs = [{ dateLabel: "2026-11-28" }, { dateLabel: undefined }, { dateLabel: "2026-12-25" }];
  // Strava hides what an activity was. That can be a ride.
  assert.deepEqual(daysRidden(logs, [...others, ...rides], "2026-12-24"), ["2026-11-28", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
});

test("the time of the last four weeks, when all of it is known", () => {
  const today = "2026-12-20";
  const logs = [
    { dateLabel: "2026-10-01", seconds: 9000 },
    { dateLabel: "2026-12-01", seconds: 3600 },
    { dateLabel: "2026-12-20", seconds: 3600 },
  ];
  const others = [activity({ day: "2026-12-10", seconds: 7200 }), activity({ day: "2026-12-11", seconds: 7200, type: "Run" })];
  assert.equal(recentMinutes(logs, others, today), 60);
  assert.equal(recentMinutes(logs.slice(1), others, today), null, "rides for less than four weeks");
  assert.equal(recentMinutes([], [], today), null);
  assert.equal(recentMinutes(logs, [activity({ day: "2026-12-12", source: "STRAVA", type: undefined, seconds: null })], today), null, "Strava keeps the time to itself");
  assert.equal(recentMinutes(logs.slice(0, 1), [], today), 0);
  // The longest of them. A motor makes a long ride easier.
  assert.equal(longestRide(logs, others, today), 120);
  assert.equal(longestRide(logs, [activity({ day: "2026-12-10", seconds: 14400, type: "EBikeRide" })], today), 60);
  assert.equal(longestRide([], [], today), 0);
});
