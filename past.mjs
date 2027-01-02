// Everything that the rider did, from the first activity on Intervals.icu: a short row for
// each, by month. A month is one item in the account (shared/account.ts). What came from COROS is
// there too, on its own (corosStore.mjs).
import { isFromCoros } from "./corosData.mjs";
import { addDaysStr } from "./planner.mjs";

/** The values of a row. A new one goes at the end. */
const COLUMNS = ["id", "day", "start", "name", "type", "source", "seconds", "meters", "tss", "rpe", "intensity", "kcal", "trainer", "map"];
/** Nobody has older ones there. */
export const FIRST = "2000-01-01";

const short = (value) =>
  typeof value === "number" ? Math.round(value * 10) / 10 : typeof value === "string" ? value.slice(0, 200) : value === true ? 1 : value || null;
export const toRow = (activity) => COLUMNS.map((name) => short(activity[name]));
/** As the "activities" of the service. `kept` tells that it's from here. */
export function fromRow(row) {
  const activity = Object.fromEntries(COLUMNS.map((name, i) => [name, row[i] ?? null]));
  return { ...activity, trainer: !!activity.trainer, map: !!activity.map, kept: true };
}

/** Strava only shares the day, and only with this device. */
const isStrava = ({ source }) => source === "STRAVA";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const between = (from, to) => ({ day }) => day >= from && day <= to;

// In the same order on every device.
const inOrder = (rows) => rows.sort((a, b) => (a[2] + a[0] < b[2] + b[0] ? -1 : 1));
const ofCoros = ([id]) => isFromCoros({ id });

/** The months with `list`, which is everything that Intervals.icu has from one day to another.
 * Returns the ones that are different now, and an empty one is null. */
export function changedMonths(months, list, from, to) {
  const rows = {};
  for (const activity of list.filter(between(from, to))) if (!isStrava(activity)) (rows[activity.day.slice(0, 7)] ??= []).push(toRow(activity));
  const touched = new Set([...Object.keys(rows), ...Object.keys(months).filter((m) => m >= from.slice(0, 7) && m <= to.slice(0, 7))]);
  const changed = {};
  for (const month of touched) {
    const before = months[month] ?? [];
    const others = before.filter((row) => row[1] < from || row[1] > to || ofCoros(row));
    const next = inOrder([...others, ...(rows[month] ?? [])]);
    if (!same(before, next)) changed[month] = next.length ? next : null;
  }
  return changed;
}
/** The same with single activities: these are new or different, and the ids in `gone` aren't there
 * any more. */
export function patchedMonths(months, list, gone = []) {
  const without = new Set([...gone, ...list.map(({ id }) => id)]);
  const rows = {};
  for (const activity of list) (rows[activity.day.slice(0, 7)] ??= []).push(toRow(activity));
  const changed = {};
  for (const month of new Set([...Object.keys(months), ...Object.keys(rows)])) {
    const before = months[month] ?? [];
    const next = inOrder([...before.filter(([id]) => !without.has(id)), ...(rows[month] ?? [])]);
    if (!same(before, next)) changed[month] = next.length ? next : null;
  }
  return changed;
}
/** What is left of the months without Intervals.icu */
export const onlyCoros = (months) => withMonths({}, Object.fromEntries(Object.entries(months).map(([month, rows]) => [month, rows.filter(ofCoros)]).filter(([, rows]) => rows.length)));
export const withMonths = (months, changed) => Object.fromEntries(Object.entries({ ...months, ...changed }).filter(([, rows]) => rows));

/** The days without details that Strava leaves, with those from `list`. */
export const stravaDays = (days, list, from, to) => [
  ...days.filter(({ day }) => day < from || day > to),
  ...list.filter(between(from, to)).filter(isStrava).map(({ id, day, start }) => ({ id, day, start })),
];
export const fromStrava = ({ id, day, start }) => ({ ...fromRow([id, day, start]), source: "STRAVA", map: false });

/** The activities that aren't a ride in Aero. `isSame` compares a ride with an activity. */
export function notIn(logs, activities, isSame) {
  const byDay = new Map();
  for (const log of logs) byDay.set(log.dateLabel, [...(byDay.get(log.dateLabel) ?? []), log]);
  // A ride at midnight can have another day there.
  const near = (day) => [day, addDaysStr(day, -1), addDaysStr(day, 1)].flatMap((d) => byDay.get(d) ?? []);
  return byDay.size ? activities.filter((activity) => !near(activity.day).some((log) => isSame(log, activity))) : activities;
}

/** The hours of each month, as { year, months: [12 of { month, seconds, count }], seconds, count },
 * the newest year first. */
export function years(list, today) {
  const rows = new Map();
  const add = (day, seconds) => {
    const year = +day.slice(0, 4);
    if (!rows.has(year)) rows.set(year, Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, "0")}`, seconds: 0, count: 0 })));
    const month = rows.get(year)[+day.slice(5, 7) - 1];
    month.seconds += seconds || 0;
    month.count++;
  };
  for (const { day, seconds } of list) if (day <= today) add(day, seconds);
  if (!rows.size) return [];
  const sum = (months, key) => months.reduce((n, month) => n + month[key], 0);
  const [from, to] = [Math.min(...rows.keys()), +today.slice(0, 4)];
  // A year off is there too.
  return Array.from({ length: to - from + 1 }, (_, i) => to - i).map((year) => {
    const months = rows.get(year) ?? Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, "0")}`, seconds: 0, count: 0 }));
    return { year, months, seconds: sum(months, "seconds"), count: sum(months, "count") };
  });
}
