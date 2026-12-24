// What the rides say about a rider over time: FTP, levels, best powers, and the heart rate
// at the same power. digest() reads the seconds of a ride once, and useDigests.js keeps
// that small summary on the device.
import { riddenLevel } from "./levels.mjs";
import { addDaysStr, defaultProgressionLevels, KINDS, recountLevels, riderLevels } from "./planner.mjs";

/** Another number here reads every ride again. */
export const DIGEST = 1;
export const SPANS = [
  ["season", "3 months", 91],
  ["year", "1 year", 365],
  ["all", "All", 0],
];
export const BESTS = [
  [5, "5 s"],
  [60, "1 min"],
  [300, "5 min"],
  [1200, "20 min"],
  [3600, "60 min"],
];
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

/** Everything that this page needs from the seconds of a ride. */
export function digest({ log, workout, samples }) {
  const known = !workout?.isTrainerTest && samples?.length && samples.every((row) => Number.isFinite(row[1]));
  if (!known) return { v: DIGEST };
  const pieces = parts(samples.map((row) => (row[1] >= 0 && row[1] <= MOST_WATTS ? row : [row[0], 0, row[2]])));
  const did = log.level ?? (workout?.intervals?.length && !workout.isRampTest ? riddenLevel(log, workout, samples) : null);
  // Outside, the heart also follows the wind and the weather.
  return { v: DIGEST, best: bestPowers(pieces), pulse: log.outside ? [] : steadyPulse(pieces), ...(Number.isFinite(did) && { did }) };
}

/** The first day of a span, or "" for all. */
export const firstDay = (span, today) => {
  const days = SPANS.find(([id]) => id === span)[2];
  return days ? addDaysStr(today, -days) : "";
};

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

/** The best power for each time, since `from` and ever: { name, now, ever }, both as
 * { watts, day }. */
export function bestsSince(rides, from) {
  return BESTS.map(([, name], i) => {
    const best = (list) =>
      list.reduce((top, { log, digest }) => {
        const watts = digest?.best?.[i];
        return watts > (top?.watts ?? 0) ? { watts, day: log.dateLabel } : top;
      }, null);
    return { name, now: best(rides.filter(({ log }) => log.dateLabel >= from)), ever: best(rides) };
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
