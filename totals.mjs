// What the rider did in some days: Aero's rides and the activities on Intervals.icu.
import { BIKES, onBike, outsideId, sameRide } from "./outside.mjs";
import { addDaysStr } from "./planner.mjs";

/** In this order on the screen. Whatever isn't here is "Other". */
export const KINDS = {
  indoor: "Indoor ride",
  outdoor: "Outdoor ride",
  run: "Run",
  swim: "Swim",
  walk: "Walk",
  strength: "Strength",
  row: "Row",
  ski: "Ski",
  strava: "Strava",
  other: "Other",
};
const TYPES = [
  ["outdoor", BIKES],
  ["run", /Run$/],
  ["swim", /Swim$/],
  ["walk", /^(Walk|Hike|Snowshoe)$/],
  ["strength", /^(WeightTraining|Crossfit)$/],
  ["row", /^(Rowing|VirtualRow)$/],
  ["ski", /Ski$|^Snowboard$/],
];
export function kindOf({ type, trainer, source }) {
  // Strava lets Intervals.icu share the day, but not what it was.
  if (!type) return source === "STRAVA" ? "strava" : "other";
  const kind = TYPES.find(([, types]) => types.test(type))?.[0] ?? "other";
  return kind === "outdoor" && (trainer || type === "VirtualRide") ? "indoor" : kind;
}

/** What to ask Intervals.icu for, to know everything from a day on. `since` is the first
 * day that is known, or empty. */
export const missing = (from, since) => (since && from < since ? { from, day: addDaysStr(since, -1) } : null);

/** Whether an activity can have a route to show. A virtual one isn't a place. */
export const hasRoute = (activity) => activity.map && !!activity.type && !activity.trainer && !activity.type.startsWith("Virtual");

/** Everything from one day to another: { id, day, kind, seconds, meters, log, activity }.
 * `logs` are Aero's rides, and `activities` is what Intervals.icu has. A ride that both have
 * is there once, with its `log` and its `activity`. */
export function deeds({ logs, activities, from, to }) {
  const near = activities.filter(({ day }) => day >= from && day <= to);
  const list = [];
  for (const log of logs) {
    if (log.dateLabel < from || log.dateLabel > to) continue;
    const both = near.filter((activity) => sameRide(log, activity));
    // A ride outside that is the planned one of its day.
    const activity = both.find((a) => outsideId(a) === log.id) ?? both[0];
    const kind = !log.outside ? "indoor" : activity ? kindOf(activity) : "outdoor";
    list.push({ id: log.id, day: log.dateLabel, kind, seconds: log.seconds, meters: activity?.meters, log, activity });
  }
  for (const activity of near)
    if (!logs.some((log) => sameRide(log, activity)))
      list.push({ id: activity.id, day: activity.day, kind: kindOf(activity), seconds: activity.seconds, meters: activity.meters, activity });
  return list;
}

/** The TSS that was done in some days, next to what was planned: { did, sessions } of each,
 * with its deeds and its runs and swims of the plan (calendarOf in sessions.mjs).
 * Every ride counts, and one that both have counts with what Aero measured. A run or a swim
 * only counts with its session, so it's never there twice, and an extra one isn't there. */
export function loadDone(days) {
  const rides = days.flatMap(({ did }) => did).flatMap(({ log, activity }) => log ?? (onBike(activity) ? activity : []));
  const sessions = days.flatMap(({ sessions }) => sessions).map((s) => (s.by ? s : s.done ? s.workout : {}));
  return Math.round([...rides, ...sessions].reduce((sum, { tss }) => sum + (tss || 0), 0)); // A file can have decimals.
}

/** { kind, count, seconds, meters } of each kind that there is. */
export function totals(list) {
  const rows = {};
  for (const { kind, seconds, meters } of list) {
    const row = (rows[kind] ??= { kind, count: 0, seconds: 0, meters: 0 });
    row.count++;
    row.seconds += seconds || 0;
    row.meters += meters || 0;
  }
  return Object.keys(KINDS).flatMap((kind) => rows[kind] ?? []);
}

/** Meters as [18.2, "mi"], or null. Swimmers count shorter ones. */
export function distance(meters, imperial, kind) {
  const [unit, length] = kind === "swim" ? (imperial ? ["yd", 0.9144] : ["m", 1]) : imperial ? ["mi", 1609.344] : ["km", 1000];
  const far = (meters || 0) / length;
  const shown = far < 99.95 && kind !== "swim" ? Math.round(far * 10) / 10 : Math.round(far);
  return shown ? [shown.toLocaleString(), unit] : null;
}
