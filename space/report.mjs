// The flight report: a year of rides, parts and finds. Report.jsx draws it as a picture.
// It has no power and no heart rate in it, because it's made for others to see.
import { atlas } from "./atlas.mjs";
import { patches } from "./patches.mjs";
import { expeditions, shipState, STOPS } from "./rules.mjs";
import { STARS } from "./stars.mjs";

const DAY = 86400000;
/** This many patches fit on the picture. */
const PATCHES = 12;

const yearOf = (day) => +day.slice(0, 4);
/** The years with rides, the newest first. */
export const years = (logs) => [...new Set(logs.filter((log) => log.seconds).map((log) => yearOf(log.dateLabel)))].sort((a, b) => b - a);
/** In January, the year that just ended is the one to look at. */
export const firstYear = (all, now = new Date()) => (now.getMonth() === 0 && all.includes(now.getFullYear() - 1) ? now.getFullYear() - 1 : all[0]);

/** The place that the rider reached last, or Earth. */
function place(book, until) {
  const reached = [...STOPS, ...STARS]
    .filter(({ id }) => book["stop-" + id]?.at < until)
    .sort((a, b) => book["stop-" + a.id].at - book["stop-" + b.id].at);
  return reached.at(-1) ?? STOPS[0];
}

export function report(book, logs, year, now = Date.now()) {
  const start = new Date(year, 0, 1).getTime();
  const end = Math.min(new Date(year + 1, 0, 1).getTime(), now + 1);
  const during = ({ at }) => at >= start && at < end;
  const rides = logs.filter((log) => log.seconds && yearOf(log.dateLabel) === year);
  // The ship as it was at the end of the year.
  const then = Object.fromEntries(Object.entries(book).filter(([, entry]) => !(entry.at >= end)));
  const { ships, next, beyond } = shipState(then, end);
  const ship = ships.findLast((one) => one.count) ?? ships[0];
  const weeks = Array(53).fill(0);
  for (const { dateLabel, seconds } of rides) {
    const day = Math.round((new Date(dateLabel + "T12:00:00") - new Date(year, 0, 1, 12)) / DAY);
    weeks[Math.floor(day / 7)] += seconds / 3600;
  }
  const flown = expeditions(then).flatMap(({ id, times }, index) => (times.some((at) => during({ at })) ? [{ id, index, years: times.length }] : []));
  const round = patches(then, logs.filter((log) => log.start < end)).filter(during);
  const from = place(book, start);
  const to = place(book, end);
  return {
    year,
    rides: rides.length,
    hours: rides.reduce((sum, log) => sum + log.seconds, 0) / 3600,
    /** Parts, their upgrades, and buildings. */
    built: Object.entries(then).filter(([id, entry]) => /^(part|up\d|base)-/.test(id) && during(entry)).length,
    finds: atlas(then).found.filter(during),
    /** Hours for each seven days of the year. */
    weeks,
    expeditions: flown.slice(0, PATCHES),
    patches: round.slice(0, PATCHES - flown.length),
    from,
    to,
    /** What comes after the last place, for a year that ends where it started. */
    next: next ?? beyond?.next ?? null,
    ship,
  };
}
