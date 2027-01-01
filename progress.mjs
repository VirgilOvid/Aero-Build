// What the rides say about a rider over time: fitness, load, time in the zones, FTP, levels,
// best powers, and the heart rate at the same power. digest() reads the seconds of a ride once, and useDigests.js keeps
// that small summary on the device.
import { PULSE_TOPS, ZONE_TOPS } from "./power.mjs";
import { riddenLevel } from "./levels.mjs";
import { kindOf } from "./totals.mjs";
import { aAtl, aCtl, addDaysStr, daysBetween, defaultProgressionLevels, FORM_AFTER, hardWeek, isLowForm, KINDS, loadByDay, recountLevels, riderLevels } from "./planner.mjs";

/** Another number here reads every ride again. */
export const DIGEST = 3;
export const SPANS = [
  ["season", "3 months", 91],
  ["year", "1 year", 365],
  ["all", "All", 0],
];
/** The times of the power curve. Those with `true` are in the list below it, too. */
export const BESTS = [
  [1, "1 s"],
  [5, "5 s", true],
  [10, "10 s"],
  [15, "15 s"],
  [30, "30 s"],
  [60, "1 min", true],
  [120, "2 min"],
  [180, "3 min"],
  [300, "5 min", true],
  [480, "8 min"],
  [720, "12 min"],
  [1200, "20 min", true],
  [1800, "30 min"],
  [3600, "60 min", true],
  [5400, "90 min"],
  [7200, "2 h"],
];
export { PULSE_TOPS, ZONE_TOPS };
/** More than anyone holds, so it is a sensor's mistake. */
const MOST_WATTS = 2500;

/** The parts of a ride without a pause, as lists of seconds. */
function parts(samples) {
  const found = [];
  let last = -Infinity;
  for (const row of samples) {
    if (row[0] - last > 5000 || row[0] < last) found.push([]);
    found.at(-1).push(row);
    last = row[0];
  }
  return found;
}

/** The best power for each time in BESTS, or 0. A pause ends an effort. */
function bestPowers(pieces) {
  return BESTS.map(([seconds]) => {
    let best = 0;
    for (const rows of pieces) {
      let sum = 0;
      for (let i = 0; i < rows.length; i++) {
        sum += rows[i][1];
        if (i >= seconds) sum -= rows[i - seconds][1];
        if (i >= seconds - 1) best = Math.max(best, sum);
      }
    }
    return Math.round(best / seconds);
  });
}

const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
/** The heart rate in steady minutes, as [watts, minutes, bpm]. The heart needs some minutes
 * to follow the power, stays high after hard work, and drifts up in a long ride. So only
 * minutes 11 to 60 count, after four others at the same power and nothing harder. */
function steadyPulse(pieces) {
  const found = new Map();
  let ridden = 0;
  let hardest = 0;
  for (const rows of pieces) {
    const before = [];
    for (let i = 0; i + 60 <= rows.length && ridden < 60; i += 60, ridden++) {
      const minute = rows.slice(i, i + 60);
      const watts = mean(minute.map((row) => row[1]));
      const beats = minute.map((row) => row[2]).filter((bpm) => bpm > 40 && bpm < 240);
      const steady = before.length > 3 && before.slice(-4).every((w) => Math.abs(w - watts) <= watts * 0.07);
      if (steady && ridden >= 10 && watts >= 50 && beats.length >= 50 && hardest <= watts * 1.15) {
        const at = Math.round(watts / 5) * 5;
        const [minutes, bpm] = found.get(at) ?? [0, 0];
        found.set(at, [minutes + 1, bpm + mean(beats)]);
      }
      before.push(watts);
      hardest = Math.max(hardest, watts);
    }
  }
  return [...found].map(([watts, [minutes, sum]]) => [watts, minutes, +(sum / minutes).toFixed(1)]);
}

/** The seconds in each power zone, with the FTP of that day. */
function zoneSeconds(samples, ftp) {
  const tops = ZONE_TOPS.map((pct) => Math.round((ftp * pct) / 100));
  tops[0] = Math.round(ftp * 0.55) - 1;
  tops[2] = Math.round(ftp * 0.95) - 1;
  const zones = Array(tops.length + 1).fill(0);
  for (const [, watts] of samples) {
    const at = tops.findIndex((top) => watts <= top);
    zones[at < 0 ? tops.length : at]++;
  }
  return zones;
}
/** The seconds at each heart rate, as [bpm, seconds] in steps of 5: the zones can change. */
function pulseSeconds(samples) {
  const found = new Map();
  for (const [, , bpm] of samples)
    if (bpm > 40 && bpm < 240) found.set(Math.floor(bpm / 5) * 5, (found.get(Math.floor(bpm / 5) * 5) ?? 0) + 1);
  return [...found].sort(([a], [b]) => a - b);
}

/** Everything that this page needs from the seconds of a ride. */
export function digest({ log, workout, samples }) {
  if (workout?.isTrainerTest || !samples?.length || !samples.every(Array.isArray)) return { v: DIGEST };
  const beats = pulseSeconds(samples);
  if (!samples.every((row) => Number.isFinite(row[1]))) return { v: DIGEST, beats };
  const pieces = parts(samples.map((row) => (row[1] >= 0 && row[1] <= MOST_WATTS ? row : [row[0], 0, row[2]])));
  const did = log.level ?? (workout?.intervals?.length && !workout.isRampTest ? riddenLevel(log, workout, samples) : null);
  // Outside, the heart also follows the wind and the weather.
  return {
    v: DIGEST,
    beats,
    zones: log.ftp > 0 ? zoneSeconds(samples, log.ftp) : undefined,
    best: bestPowers(pieces),
    pulse: log.outside ? [] : steadyPulse(pieces),
    ...(Number.isFinite(did) && { did }),
  };
}

/** The first day of a span, or "" for all. */
export const firstDay = (span, today) => {
  const days = SPANS.find(([id]) => id === span)[2];
  return days ? addDaysStr(today, -days) : "";
};

/** Each day from `from` on, as { day, load, fitness, form, hard }. `known` are the days of
 * Intervals.icu, with activities that Aero doesn't know. Without them, Aero counts its own.
 * `form` is null while there are too few days. `hard` comes after a week above the usual. */
export function fitnessDays(logs, activities, known, from, today) {
  const loads = loadByDay(logs, activities);
  const theirs = new Map((known ?? []).filter(({ ctl, atl }) => ctl != null && atl != null).map((row) => [row.day, row]));
  const first = [...loads.keys()].filter((day) => day <= today).sort()[0];
  const start = first < from || !theirs.size ? first : from;
  if (!start) return [];
  const days = [];
  const past = [];
  let [ctl, atl] = [0, 0];
  for (let day = start; day <= today; day = addDaysStr(day, 1)) {
    const row = theirs.get(day);
    const load = row?.load ?? loads.get(day) ?? 0;
    past.push(load);
    // A day that isn't there yet goes on from the one before.
    ctl = row ? row.ctl : ctl + (load - ctl) * aCtl;
    atl = row ? row.atl : atl + (load - atl) * aAtl;
    if (day >= from)
      days.push({ day, load, fitness: ctl, form: row || daysBetween(start, day) >= FORM_AFTER ? ctl - atl : null, hard: hardWeek(past.slice(-63)) });
  }
  return days;
}

/** What the form means, against the fitness. */
export function formName({ form, fitness, hard = true }) {
  const share = form / Math.max(fitness, 15);
  if (share > 0.2) return "Very fresh";
  if (share > 0.05) return "Fresh";
  if (share >= -0.1) return "Balanced";
  return hard && isLowForm(form, fitness) ? "Overloaded" : "Building";
}

const monday = (day) => addDaysStr(day, -((new Date(day + "T12:00:00").getDay() + 6) % 7));
/** The weeks, months or years of a span, as { day, end }. The first one is whole, unless
 * nothing was before it. */
export function periods(from, today, first) {
  const long = daysBetween(from, today);
  const [start, next] =
    long <= 100
      ? [monday, (day) => addDaysStr(day, 7)]
      : long <= 800
        ? [(day) => day.slice(0, 7) + "-01", (day) => addDaysStr(day, 32).slice(0, 7) + "-01"]
        : [(day) => day.slice(0, 4) + "-01-01", (day) => +day.slice(0, 4) + 1 + "-01-01"];
  const found = [];
  let day = start(from);
  if (day < from && from > first) day = next(day);
  for (; day <= today; day = next(day)) found.push({ day, end: addDaysStr(next(day), -1) });
  return found;
}

/** The seconds in the zones, easy, moderate and hard: up to 75% of FTP, up to 105%, above. */
export const split = (zones) => [zones[0] + zones[1], zones[2] + zones[3], zones[4] + zones[5] + zones[6]];
const add = (rows, size) => Array.from({ length: size }, (_, i) => rows.reduce((sum, row) => sum + row[i], 0));
/** How far and how long the athlete ran or swam in some days: { meters, seconds, longest }. */
export function moved(activities, sport, from, to) {
  const list = activities.filter((a) => a.day >= from && a.day <= to && kindOf(a) === sport);
  const sum = (key) => list.reduce((n, a) => n + (a[key] || 0), 0);
  return { meters: sum("meters"), seconds: sum("seconds"), longest: Math.max(0, ...list.map((a) => a.meters || 0)) };
}
/** The seconds in each power zone since `from`. */
export const zonesSince = (rides, from, to = "9999") =>
  add(rides.filter(({ log, digest }) => digest?.zones && log.dateLabel >= from && log.dateLabel <= to).map(({ digest }) => digest.zones), 7);
/** The same for the heart rate. */
export function pulseZonesSince(rides, from, maxHr) {
  const zones = Array(PULSE_TOPS.length + 1).fill(0);
  for (const { log, digest } of rides)
    if (log.dateLabel >= from)
      for (const [bpm, seconds] of digest?.beats ?? []) {
        const at = PULSE_TOPS.findIndex((pct) => bpm + 2.5 < (maxHr * pct) / 100);
        zones[at < 0 ? PULSE_TOPS.length : at] += seconds;
      }
  return zones;
}

/** When the FTP changed, as { day, value }. The first is the one at `from`. */
export function ftpSteps(rides, ftp, from, today) {
  const steps = [];
  const add = (day, value) => {
    if (steps.at(-1)?.value === value) return;
    if (steps.at(-1)?.day === day) steps.pop();
    steps.push({ day, value });
  };
  for (const { log } of rides) if (log.ftp > 0) add(log.dateLabel, log.ftp);
  add(today, ftp);
  const before = steps.filter(({ day }) => day <= from).at(-1);
  return before ? [{ ...before, day: from }, ...steps.filter(({ day }) => day > from)] : steps;
}

/** The best power for each time, since `from` and ever: { seconds, name, listed, now, ever },
 * the last two as { watts, day }. */
export function bestsSince(rides, from) {
  return BESTS.map(([seconds, name, listed], i) => {
    const best = (list) =>
      list.reduce((top, { log, digest }) => {
        const watts = digest?.best?.[i];
        return watts > (top?.watts ?? 0) ? { watts, day: log.dateLabel } : top;
      }, null);
    return { seconds, name, listed: !!listed, now: best(rides.filter(({ log }) => log.dateLabel >= from)), ever: best(rides) };
  }).filter(({ ever }) => ever);
}

const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
const WEEKS = 28; // Days for one value of the line. The heart rate of a single ride varies.
const FEW = 3;

/** One ride's heart rate at `watts`. It counts only power close to it, and corrects for the
 * rest: from easy riding to FTP the heart rate rises by about 95 bpm for each FTP. */
function pulseAt(rows, watts, ftp) {
  const near = (rows ?? []).filter(([w]) => Math.abs(w - watts) <= watts * 0.12);
  const minutes = near.reduce((sum, [, n]) => sum + n, 0);
  if (minutes < 5) return null;
  return near.reduce((sum, [w, n, bpm]) => sum + n * (bpm + (95 / ftp) * (watts - w)), 0) / minutes;
}

/** The heart rate at an easy power that the rider often rides. `dots` are the rides since
 * `from`, `line` is their course, `now` and `before` are its ends. Null without such rides. */
export function pulseTrend(rides, ftp, from, today) {
  const recent = addDaysStr(today, -90);
  let watts = 0;
  let most = 0;
  for (let w = Math.ceil(ftp * 0.055) * 10; w <= ftp * 0.78; w += 10) {
    const count = rides.filter(({ log, digest }) => pulseAt(digest?.pulse, w, ftp) && log.dateLabel > recent).length;
    const closer = Math.abs(w - ftp * 0.65) < Math.abs(watts - ftp * 0.65);
    if (count > most || (count === most && closer)) [watts, most] = [w, count];
  }
  const all = rides.flatMap(({ log, digest }) => {
    const value = pulseAt(digest?.pulse, watts, ftp);
    return value ? [{ day: log.dateLabel, value }] : [];
  });
  if (!all.length) return null;
  const dots = all.filter(({ day }) => day >= from);
  const line = dots.flatMap(({ day }) => {
    const near = all.filter((dot) => dot.day <= day && dot.day > addDaysStr(day, -WEEKS));
    return near.length < FEW ? [] : [{ day, value: median(near.map(({ value }) => value)) }];
  });
  const [first, last] = [line[0], line.at(-1)];
  // The two ends have no ride in common.
  const apart = first && last.day >= addDaysStr(first.day, WEEKS);
  return { watts, dots, line, now: last?.value ?? null, before: apart ? first : null };
}

/** The level for each kind now, with its change since `from`. `ridden` is false for the
 * kinds that no ride has shown yet. */
export function levelChanges(rides, profile, levels, lost, from) {
  const [first] = rides;
  if (!first) return [];
  const start = { ...profile, ftp: first.log.ftp || profile.ftp, progressionLevels: null };
  let then = defaultProgressionLevels(start.ftp, profile.weightKg, profile.experience);
  const ridden = new Set();
  const counted = recountLevels(
    profile,
    rides.map(({ log, workout, digest }) => ({ log, workout, did: digest?.did })),
    (log, kind, after) => {
      ridden.add(kind);
      if (log.dateLabel < from) then = after;
    },
  );
  // Both ends come from the same count, so a change is only what the rides changed.
  const now = riderLevels({ ...profile, ...counted }, { lost });
  return Object.entries(KINDS).map(([kind, name]) => ({
    kind,
    name,
    level: levels[kind],
    change: ridden.has(kind) ? +(now[kind] - then[kind]).toFixed(1) : 0,
    ridden: ridden.has(kind),
  }));
}
