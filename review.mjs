// After the ride: what was planned against what was done, for each interval, and one plain
// sentence about it. It all comes from the seconds of the ride, so old rides have it too.
import { kindOf, PROGRESS, workRuns } from "./levels.mjs";
import { findIntervals } from "./outside.mjs";

const hasPower = (row) => Number.isFinite(row[1]);
const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : null);
/** Targets are whole watts, so 55% can come back as 55.2%. */
import { zone } from "./power.mjs";
const zoneOf = (pct, ftp) => zone(Math.abs(pct - Math.round(pct)) <= 60 / ftp ? Math.round(pct) : pct);
/** A trainer needs some seconds to get to a new target. */
const SETTLE = 10;
/** An interval with less than this share of its power wasn't held. */
const HELD = 0.95;

/** The seconds of a workout, each with its planned % of FTP. */
const seconds = (intervals) => intervals.flatMap((b) => Array.from({ length: b.durationSec }, () => b.pctFtp));

/** The ride in blocks of the same planned power, as { at, seconds, pct, rows }. `pct` is
 * what the workout has, before the rider changed its intensity. */
function ridden(samples, workout, ftp) {
  const plan = seconds(workout.intervals);
  const blocks = [];
  samples.forEach((row, i) => {
    // Rides from before 0.4.8 have no targets, and then the workout knows.
    const known = row[5] > 0 && row[6] > 0;
    const intensity = known ? row[6] : 100;
    const pct = known ? row[5] / (ftp * intensity * 1e-4) : (plan[i] ?? 0);
    const last = blocks.at(-1);
    // Targets are whole watts, so the same block can differ a little.
    if (last && Math.abs(last.pct - pct) < 0.6 + 60 / ftp) last.rows.push(row);
    else blocks.push({ at: i, pct, rows: [row] });
  });
  return blocks.map((block) => ({ ...block, seconds: block.rows.length }));
}

const settled = (rows) => (rows.length >= 30 ? rows.slice(SETTLE) : rows);
const round = (value) => (value == null ? null : Math.round(value));
const known = (value) => value != null;
/** The heart rate of a second, or null if the sensor sent nonsense. */
const beats = (row) => (row[2] > 40 && row[2] < 240 ? row[2] : null);
/** The cadence of a second, or null while the rider coasts. */
const turns = (row) => (row[3] >= 20 ? row[3] : null);
const heart = (rows) => round(mean(rows.map(beats).filter(known)));

/** The average power, after the first seconds, and the average heart rate and cadence of some rows. */
export const averages = (rows) => ({
  watts: round(mean(settled(rows).filter(hasPower).map((row) => row[1]))),
  hr: heart(rows),
  rpm: round(mean(rows.map(turns).filter(known))),
});

/** The seconds of the ride that goes on, from the points of its chart. After going back,
 * only the last time through counts. */
export function rowsSoFar(points) {
  const rows = [];
  for (const { t, watts, hr, rpm } of points) rows[t - 1] = [t, watts, hr, rpm];
  return Array.from(rows, (row) => row ?? []);
}

/** Heart rate and cadence for the chart, each as lines of [second, value]. A point stands for
 * `step` seconds. Where most of them are unknown, a line ends and a new one starts. */
export function perMinute(rows, step) {
  const lines = (read) => {
    const all = [];
    let line = null;
    for (let i = 0; i < rows.length; i += step) {
      const part = rows.slice(i, i + step);
      const values = part.map(read).filter(known);
      if (2 * values.length < part.length) line = null;
      else {
        if (!line) all.push((line = []));
        line.push([i + part.length / 2, mean(values)]);
      }
    }
    return all;
  };
  return { hr: lines(beats), rpm: lines(turns) };
}

/** What the rider did in some rows. `late` is the heart rate at the end, when it has
 * followed the power. */
function measure(rows, pct, ftp) {
  const target = (row) => (row[5] > 0 ? row[5] : (pct * ftp) / 100);
  return {
    target: Math.round(mean(settled(rows).map(target))),
    ...averages(rows),
    late: rows.length >= 60 ? heart(rows.slice(rows.length >> 1)) : null,
  };
}

/** So many seconds are one point of a line, so that it has at most 360. */
const stepOf = (total) => Math.max(1, Math.ceil(total / 360));
/** The ridden power as [second, watts], with a point for every `step` seconds. */
export function powerLine(rows, step) {
  const line = [];
  for (let i = 0; i < rows.length; i += step) {
    const part = rows.slice(i, i + step);
    const watts = part.filter(hasPower).map((row) => row[1]);
    if (watts.length) line.push([i + part.length / 2, mean(watts)]);
  }
  return line;
}

/** What was ridden between two seconds of the chart. */
const did = (samples) => (from, to) => averages(samples.slice(from, to));

/** A ride of another app, which has the intervals of its workout anywhere. */
function reviewOutside(samples, workout, ftp) {
  const kind = kindOf(workout);
  const all = PROGRESS[kind] && !workout.isRampTest ? findIntervals(samples, workout, ftp) : [];
  const found = all.filter(Boolean);
  const intervals = found.map(({ at, seconds: time, pct, share }) => {
    const { hr } = measure(samples.slice(at, at + time), pct, ftp);
    const target = Math.round((pct * ftp) / 100);
    return { seconds: time, target, watts: Math.round((pct * ftp * share) / 100), hr, intensity: 100, held: time < 60 ? null : share >= HELD };
  });
  const chart = [];
  const add = (durationSec, pctFtp) => {
    if (durationSec) chart.push({ name: "Planned", durationSec, pctFtp, zone: zoneOf(pctFtp, ftp), free: !pctFtp });
  };
  let at = 0;
  for (const interval of found) {
    add(interval.at - at, 0);
    add(interval.seconds, interval.pct);
    at = interval.at + interval.seconds;
  }
  // An easy ride has one power, its usual one.
  add(samples.length - at, all.length ? 0 : 100 * workout.ifVal);
  const total = workout.durationSec;
  const text = !all.length
    ? `${minutes(samples.length)} min ridden, ${minutes(total)} planned.`
    : !found.length
      ? "No planned intervals found."
      : found.length < all.length
        ? `${found.length} of ${all.length} planned intervals found.`
        : `${all.length === 1 ? "Planned interval" : `All ${all.length} planned intervals`} found.`;
  return { kind, intervals, wanted: all.length, full: found.length, total, ridden: samples.length, chart, line: powerLine(samples, stepOf(samples.length)), pulse: perMinute(samples, stepOf(samples.length)), did: did(samples), text };
}

/** `log` only matters for a ride from another app. */
export function reviewRide({ samples, workout, ftp, log }) {
  if (!samples?.length || !workout?.intervals?.length || !(ftp > 0)) return null;
  // The connection may drop for some seconds, but without most of the power there's nothing to say.
  if (workout.isTrainerTest || samples.filter(hasPower).length < 0.9 * samples.length) return null;
  if (log?.outside) return reviewOutside(samples, workout, ftp);
  const blocks = ridden(samples, workout, ftp);
  const kind = kindOf(workout);
  const floor = workout.isRampTest ? null : PROGRESS[kind]?.floor;
  const plan = seconds(workout.intervals);
  const total = plan.length;
  // Whether the rider went through the workout from its start, without skipping any of it.
  const straight = blocks.every((block) =>
    [block.at, block.at + block.seconds - 1].every((i) => Math.abs((plan[i] ?? -99) - block.pct) < 1.2 + 120 / ftp),
  );

  const wanted = floor ? workRuns(workout.intervals.map((b) => ({ seconds: b.durationSec, pct: b.pctFtp })), floor) : [];
  const shortest = Math.min(...wanted.map(([, time]) => time));
  const runs = straight ? wanted.map(([at, time]) => [at, Math.min(time, samples.length - at)]) : workRuns(floor ? blocks : [], floor);
  const full = runs.filter(([, time], i) => time >= 0.9 * (straight ? wanted[i][1] : shortest)).length;
  // One that had just begun when the rider stopped, or skipped it, says nothing.
  const intervals = runs.filter(([, time]) => time >= Math.min(30, 0.5 * shortest)).map(([at, time]) => {
    const rows = samples.slice(at, at + time);
    const { target, watts, hr, late } = measure(rows, mean(plan.slice(at, at + time)) ?? 0, ftp);
    const intensity = Math.round(mean(rows.map((row) => (row[6] > 0 ? row[6] : 100))));
    // Some are too short to judge, when a trainer needs seconds to get there.
    return { seconds: time, target, watts, hr, late, intensity, held: time < 60 || watts == null ? null : watts >= target * HELD };
  });

  let before = 0;
  const rest = (straight ? workout.intervals : []).flatMap((b) => {
    const left = before + b.durationSec - Math.max(before, samples.length);
    before += b.durationSec;
    return left > 0 ? [{ name: b.name, durationSec: left, pctFtp: b.pctFtp, zone: b.zone, missed: true }] : [];
  });

  const chart = blocks.map((block) => {
    const { target } = measure(block.rows, block.pct, ftp);
    const pctFtp = (100 * target) / ftp;
    return { name: "Planned", durationSec: block.seconds, pctFtp, zone: zoneOf(pctFtp, ftp) };
  });
  const step = stepOf(Math.max(samples.length, total));
  const review = { kind, intervals, wanted: wanted.length, full: Math.min(full, wanted.length), total, ridden: samples.length, chart: [...chart, ...rest], line: powerLine(samples, step), pulse: perMinute(samples, step), did: did(samples) };
  return { ...review, text: sentence(review, samples, workout, ftp) };
}

const minutes = (seconds) => Math.round(seconds / 60);
const times = (n) => (n === 1 ? "interval" : "intervals");

/** How much less power there was for each heartbeat in the second half, in %. The first ten
 * minutes don't count, and neither does a ride that has different halves. */
function drift(samples, ftp) {
  const rows = samples.slice(600).filter((row) => row[1] > 0.3 * ftp && row[2] > 40 && row[2] < 240);
  if (rows.length < 1800 || rows.length < 0.8 * (samples.length - 600)) return null;
  const half = rows.length >> 1;
  const [first, second] = [rows.slice(0, half), rows.slice(half)].map((part) => [mean(part.map((r) => r[1])), mean(part.map((r) => r[2]))]);
  if (Math.abs(second[0] / first[0] - 1) > 0.05) return null;
  return 100 * (1 - second[0] / second[1] / (first[0] / first[1]));
}

/** One sentence: the most useful thing to know about this ride. */
function sentence({ intervals, wanted, full, total, ridden }, samples, workout, ftp) {
  if (workout.isRampTest) return "";
  const early = ridden < 0.9 * total;
  if (!intervals.length || !wanted) {
    if (wanted) return "Stopped before the intervals.";
    if (ridden < 60) return "Under a minute.";
    if (early) return `${minutes(ridden)} of ${minutes(total)} min ridden.`;
    const { target, watts } = measure(samples, 0, ftp);
    if (samples.every((row) => row[5] > 0) && watts > target * 1.1)
      return `${Math.round(100 * (watts / target - 1))}% harder than planned.`;
    const intensity = mean(samples.map((row) => (row[6] > 0 ? row[6] : 100)));
    if (intensity > 110) return `Power turned up to ${Math.round(intensity)}%.`;
    const more = drift(samples, ftp);
    if (more != null && more <= 3) return "Heart rate steady all the way.";
    if (more > 8) return "Heart rate up in the second half.";
    return "Ridden as planned.";
  }
  if (!full) return wanted > 1 && intervals.length > 1 ? "Intervals cut short." : "Stopped during the interval.";
  if (full < wanted) return `${full} of ${wanted} ${times(wanted)} finished.`;
  const all = wanted === 1 ? "Interval" : wanted === 2 ? "Both intervals" : `All ${wanted} intervals`;
  const held = intervals.every((interval) => interval.held != null) ? "held" : "finished";
  const low = intervals.filter((interval) => interval.held === false);
  if (low.length) {
    const { target, watts } = low.at(-1);
    const less = Math.round(100 * (1 - watts / target));
    if (intervals.length === 1) return `${less}% under target.`;
    if (low.length === 1) return `Interval ${intervals.indexOf(low[0]) + 1} was ${less}% under target, the other${intervals.length > 2 ? "s" : ""} held.`;
    return `${low.length === intervals.length ? (low.length === 2 ? "Both" : "All") : `${low.length} of ${intervals.length}`} intervals under target, the last by ${less}%.`;
  }
  const eased = intervals.filter((interval) => interval.intensity <= 97);
  if (eased.length === intervals.length) return `${all} ${held}, power turned down to ${eased.at(-1).intensity}%.`;
  if (eased.length)
    return `${all} finished, with less power in ${eased.length === 1 ? `interval ${intervals.indexOf(eased[0]) + 1}` : `${eased.length} of them`}.`;
  if (intervals.every((interval) => interval.intensity >= 103))
    return `${all} ${held}, power turned up to ${intervals.at(-1).intensity}%.`;
  // The heart needs about three minutes to follow.
  const beats = intervals.filter((interval) => interval.seconds >= 240 && interval.late);
  if (beats.length === intervals.length && intervals.length > 1) {
    const more = beats.at(-1).late - beats[0].late;
    if (more <= 3) return `${all} ${held}, heart rate steady.`;
    if (more >= 10) return `${all} ${held}. Heart rate ${more} beats higher in the last.`;
  }
  return `${all} ${held}.`;
}

/** The intervals as rows of a table. Many equal ones become one row. */
export function intervalRows(intervals, most = 6) {
  if (intervals.length <= most) return intervals.map((interval) => ({ ...interval, count: 1 }));
  const groups = [];
  for (const interval of intervals) {
    const alike = groups.find(([first]) => Math.abs(first.seconds - interval.seconds) <= 2 && Math.abs(first.target - interval.target) <= 2 && first.held === interval.held && (first.watts == null) === (interval.watts == null));
    if (alike) alike.push(interval);
    else groups.push([interval]);
  }
  return groups.map((group) => {
    const beats = group.map((interval) => interval.hr).filter(Boolean);
    return {
      ...group[0],
      count: group.length,
      watts: group[0].watts == null ? null : Math.round(mean(group.map((interval) => interval.watts))),
      hr: beats.length ? Math.round(mean(beats)) : null,
    };
  });
}
