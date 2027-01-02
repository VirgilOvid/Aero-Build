// Rides that Aero didn't record, through Intervals.icu: which one is the planned ride of
// its day, and how hard it was. A road isn't a trainer, so this looks for the planned
// intervals anywhere in the ride instead of comparing it second by second.
import {match} from "./riderData.mjs";
import { kindOf, levelFrom, PROGRESS, riddenLevel, workRuns } from "./levels.mjs";
import { addDaysStr } from "./planner.mjs";
import { rideSummary } from "./training.mjs";

/** The days in which a ride may still be found for the plan. */
export const LOOK_BACK = 28;
/** An interval with less than this share of its power is something else. */
const FOUND = 0.9;
/** The same for its first and its last quarter. */
const EDGE = 0.75;
/** An interval with less than this share of its power wasn't held, as in review.mjs. */
const HELD = 0.95;
/** The part of the planned work that has to be in the ride. */
const ENOUGH = 0.75;
/** Seconds without a pedal stroke or a signal that an interval may have, for a crossing. */
const BREAK = 60;

/** Which app a ride of the plan came from, when Aero didn't record it. Its id tells. */
export const sourceOf = ({ id }) => (String(id).startsWith("icu-coros-") ? "COROS" : "Intervals.icu");
export const outsideId = (activity) => "icu-" + String(activity.id).replace(/[^\w-]/g, "");

/** What to call a ride of another app. */
export const nameOf = ({ name, source }) => name || (source === "STRAVA" ? "Strava ride" : "Ride");
/** Strava doesn't let Intervals.icu share anything but the day. */
export const isSecret = ({ seconds, source }) => source === "STRAVA" && !seconds;
export const SECRET = "Strava doesn’t share the details";

export const BIKES = /Ride$|^(Cyclocross|Handcycle|Velomobile)$/;
/** Whether the rider was on a bike. Strava doesn't say what it was, so it can be. */
export const onBike = ({ type }) => !type || BIKES.test(type);
/** A ride that can be the planned one. E-bikes help too much. */
const isRide = ({ type }) => !!type && BIKES.test(type) && !type.startsWith("E");
/** The days with a ride, also with another app. */
export const daysRidden = (logs, activities, today) =>
  [...logs.map((log) => log.dateLabel), ...activities.filter(onBike).map((a) => a.day)].filter((day) => day && day <= today).sort();

/** The minutes a week on the bike in the last four weeks, or null if nobody can tell. */
export function recentMinutes(logs, activities, today) {
  const from = addDaysStr(today, -27);
  const rides = activities.filter((a) => onBike(a) && a.day >= from && a.day <= today);
  const first = daysRidden(logs, activities, today)[0];
  if (!first || first > from || rides.some(isSecret)) return null;
  const seconds = [...logs.filter((log) => log.dateLabel >= from && log.dateLabel <= today), ...rides].map((ride) => ride.seconds || 0);
  return seconds.reduce((sum, n) => sum + n, 0) / 60 / 4;
}

/** The minutes of the longest ride in the last four weeks. */
export function longestRide(logs, activities, today) {
  const recent = (day) => day > addDaysStr(today, -28) && day <= today;
  const rides = [...logs.filter((log) => recent(log.dateLabel)), ...activities.filter((a) => isRide(a) && recent(a.day))];
  return Math.round(Math.max(0, ...rides.map((ride) => ride.seconds || 0)) / 60);
}

/** Whether both are the same ride: one that Aero uploaded, or that a second device saw. */
export function sameRide(log, activity) {
  if (log.id === outsideId(activity)) return true;
  if (activity.id?.toString().startsWith("import-")) {
    if(activity.externalId && activity.source==="Intervals.icu" && log.id===outsideId({id:activity.externalId}))return true;
    return !activity.separate && Number.isFinite(log.start) && match({...log,start:new Date(log.start).toISOString()},activity)==="same";
  }
  const at = Date.parse(activity.start);
  const time = (activity.seconds || 0) * 1000;
  const shared = Math.min(at + time, log.start + log.seconds * 1000) - Math.max(at, log.start);
  return shared > 0.5 * Math.min(time, log.seconds * 1000) || Math.abs(at - log.start) < 5000;
}

/** The seconds of a ride as Aero saves them, from the lists of Intervals.icu. Standing
 * still is a pause. */
export function toSamples({ time, watts, heartrate, cadence, velocity_smooth: speed } = {}, start) {
  if (!Array.isArray(time)) return [];
  const whole = (list, i) => (Number.isFinite(list?.[i]) ? Math.round(list[i]) : null);
  const power = Array.isArray(watts) && watts.some((w) => w > 0);
  const samples = [];
  let next = 0; // The first second that has no row yet
  time.forEach((second, i) => {
    if (!Number.isFinite(second)) return;
    // Some devices only save a row when something changes.
    const gap = Math.round((time[i + 1] ?? second + 1) - second);
    const kph = Number.isFinite(speed?.[i]) ? +(speed[i] * 3.6).toFixed(1) : null;
    // Without a signal for a moment, the legs probably rest.
    const effort = power ? Math.max(0, whole(watts, i) ?? 0) : null;
    const until = Math.round(second) + (gap <= 10 ? gap : 1);
    for (let s = Math.max(next, Math.round(second)); s < until; s++) {
      next = s + 1;
      if (kph != null && kph < 1.5 && !effort) continue;
      samples.push([start + next * 1000, effort, whole(heartrate, i), whole(cadence, i), kph, null, null, null]);
    }
  });
  return samples;
}

/** The planned intervals of a workout, as { at, seconds, pct }, or [] for an easy one. */
function planned({ intervals, ...workout }) {
  const floor = PROGRESS[kindOf(workout)]?.floor;
  if (!floor) return [];
  const pcts = intervals.flatMap((b) => Array.from({ length: b.durationSec }, () => b.pctFtp));
  return workRuns(intervals.map((b) => ({ seconds: b.durationSec, pct: b.pctFtp })), floor).map(([at, seconds]) => ({
    at,
    seconds,
    pct: pcts.slice(at, at + seconds).reduce((sum, pct) => sum + pct, 0) / seconds,
  }));
}

/** Where the planned intervals are in a ride, in their order: { at, seconds, pct, share },
 * or null for one that isn't there. `share` is the part of its power. It's the best way to
 * put all of them in, not only the best place for each. */
export function findIntervals(samples, workout, ftp) {
  const wanted = planned(workout);
  const n = samples.length;
  const sums = new Float64Array(n + 1);
  samples.forEach((row, i) => (sums[i + 1] = sums[i] + (row[1] ?? 0)));
  const part = (from, end, pct) => (100 * (sums[end] - sums[from])) / (end - from) / (ftp * pct);
  const shareAt = ({ seconds, pct }, end) => {
    const from = end - seconds;
    if (from < 0 || samples[end - 1][0] - samples[from][0] > (seconds + BREAK) * 1000) return 0;
    const share = part(from, end, pct);
    if (share < FOUND) return 0;
    // One long effort isn't two intervals that both begin or end with easy riding.
    const quarter = Math.floor(seconds / 4);
    const whole = quarter < 30 || (part(from, from + quarter, pct) >= EDGE && part(end - quarter, end, pct) >= EDGE);
    return whole ? share : 0;
  };
  let before = new Float64Array(n + 1);
  const steps = wanted.map((interval) => {
    const best = Float64Array.from(before);
    const here = new Uint8Array(n + 1);
    for (let end = 1; end <= n; end++) {
      if (best[end - 1] > best[end]) best[end] = best[end - 1];
      const share = shareAt(interval, end);
      // More than planned is no better, except to choose between two places.
      const value = share && before[end - interval.seconds] + interval.seconds * (Math.min(1, share) + 0.001 * Math.min(2, share));
      if (value > best[end] + 1e-9) {
        best[end] = value;
        here[end] = 1;
      }
    }
    const row = { best, here, before };
    before = best;
    return row;
  });
  const found = wanted.map(() => null);
  let end = n;
  for (let k = wanted.length - 1; k >= 0; k--) {
    const { best, here, before: less } = steps[k];
    if (best[end] <= less[end] + 1e-9) continue; // Better without it
    while (!here[end]) end--;
    found[k] = { ...wanted[k], at: end - wanted[k].seconds, share: shareAt(wanted[k], end) };
    end -= wanted[k].seconds;
  }
  return found;
}

/** What a ride of Intervals.icu was, compared with a workout: { log, samples, done }.
 * `done` says that it's close enough to be this workout. */
export function asPlanned(activity, streams, workout, ftp) {
  const start = Date.parse(activity.start);
  if (!Number.isFinite(start)) return null;
  const known = toSamples(streams, start);
  // A ride that someone typed in only has its time.
  const time = Math.min(86400, activity.seconds || 0);
  const samples = known.length ? known : Array.from({ length: time }, (_, i) => [start + (i + 1) * 1000, null, null, null]);
  if (!samples.length) return null;
  const { avgWatts, ifVal, tss, decouplingPct } = rideSummary({ samples, workout, ftp });
  const power = avgWatts != null;
  const load = tss ?? activity.tss ?? null;
  const log = {
    id: outsideId(activity),
    workoutId: workout.id,
    name: workout.name,
    dateLabel: activity.day,
    start,
    tss: load,
    avgWatts,
    ifVal: ifVal ?? (activity.intensity > 0 ? +(activity.intensity / 100).toFixed(2) : null),
    rpe: activity.rpe ?? null,
    seconds: samples.length,
    ftp,
    minIntensityPct: 100,
    ergBailoutCount: 0,
    decouplingPct: decouplingPct ?? null,
    kind: kindOf(workout),
    level: null,
    outside: activity.name || "Ride",
    uploaded: true,
  };
  const long = samples.length >= 0.9 * workout.durationSec;
  const effort = load == null ? null : load / workout.tss;
  const hard = !!PROGRESS[log.kind];
  if (hard && power) {
    const wanted = planned(workout);
    const found = findIntervals(samples, workout, ftp).filter(Boolean);
    const work = found.reduce((sum, { seconds, share }) => sum + seconds * Math.min(1, share), 0);
    const enough = work >= ENOUGH * wanted.reduce((sum, { seconds }) => sum + seconds, 0);
    if (enough) {
      const rows = found.flatMap(({ seconds, pct, share }) => [[seconds, share < HELD ? pct * share : pct, true], [1, 0, false]]);
      log.level = levelFrom(rows, log.kind);
    }
    return { log, samples, done: long && enough && effort < 2 };
  }
  const close = effort == null ? !hard && samples.length < 1.5 * workout.durationSec : effort >= 0.75 && effort <= 1.5;
  if (power && close && !workout.isRampTest) log.level = riddenLevel(log, workout);
  return { log, samples, done: long && close && !workout.isRampTest };
}

/** The rides that could be a planned one, as [workout, activity]. `compared` has the workout
 * that a ride was compared with before, and `off` the rides that the rider doesn't want. */
export function candidates({ activities, logs, plans, find, today, from, compared = {}, off = [] }) {
  return activities
    .filter((a) => isRide(a) && a.day >= from && a.day <= today && a.seconds > 0 && Number.isFinite(Date.parse(a.start)))
    .filter((a) => !off.includes(outsideId(a)) && !logs.some((log) => sameRide(log, a)))
    .map((a) => [find(plans[a.day]), a])
    .filter(([w, a]) => w && !w.isTrainerTest && compared[outsideId(a)] !== w.id && !isDone(w, a.day, logs))
    .sort(([, a], [, b]) => Date.parse(a.start) - Date.parse(b.start));
}
/** Whether the planned ride of a day is done already. */
export const isDone = (workout, day, logs) => !!workout && logs.some((log) => log.dateLabel === day && log.workoutId === workout.id);
/** What a day stands for: its planned ride, or what was ridden instead once the day is over.
 * A walk doesn't take the place of a ride. One that was cut short counts too: its time is
 * beside it. */
export function dayShows({ key, plan, rides, external }, today) {
  const ridden = rides[0] ?? external.find(onBike) ?? (plan ? undefined : external[0]);
  const tried = plan ? rides.filter((log) => isDone(plan, key, [log])) : [];
  if (plan && (tried.length || !ridden || key >= today))
    return { plan, done: tried.length > 0 };
  return { ridden, done: !!ridden };
}
