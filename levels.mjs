// How hard a workout is, from level 1 to 10, and which level a rider has. Both use one
// scale: a rider with threshold level 5 can finish threshold workouts of level 5.

const KINDS = ["", "recovery", "endurance", "tempo", "threshold", "vo2", "anaerobic", "sprint"];
/** The kind of ride that a workout trains. */
export const kindOf = (w) => (w.isSweetSpot ? "sweet" : KINDS[w.zone] || "endurance");

/** The workout of every kind that is closest to the rider's level, then the next one of
 * every kind, and so on. */
export function byLevel(list, levels) {
  const off = (w) => Math.abs(w.level - (levels[kindOf(w)] ?? w.level));
  const count = {};
  const place = new Map();
  for (const w of [...list].sort((a, b) => off(a) - off(b))) {
    const kind = kindOf(w);
    count[kind] = (count[kind] ?? 0) + !w.isTrainerTest;
    const first = count[kind] * 10 + ["endurance", ...Object.keys(PROGRESS), "recovery"].indexOf(kind);
    place.set(w, w.isTrainerTest ? Infinity : first);
  }
  return [...place].sort(([, a], [, b]) => (a === b ? 0 : a - b)).map(([w]) => w);
}

/** From the lowest level to the highest. Rides of just the chosen length go before those that
 * are only near it, and the tests of a trainer go last. */
export function lowestFirst(list, minutes = null) {
  const group = (w) => (w.isTrainerTest ? 2 : +(minutes != null && w.durationMin !== minutes));
  return [...list].sort((a, b) => group(a) - group(b) || a.level - b.level);
}

/** Each kind of hard ride from level 1 to level 10: the minutes at work, the minutes
 * of an interval, and its power in % of FTP. `floor` is the power that counts as work,
 * `core` the power that most of the work should have,
 * `step` the rise in power for a new block, `share` the most work in a ride, and
 * `rest` the minutes between two intervals. */
export const PROGRESS = {
  tempo: { floor: 76, core: 76, step: 2, work: [16, 100], minutes: [8, 40], power: [78, 87], share: 0.67, rest: 4 },
  sweet: { floor: 84, core: 86, step: 1.5, work: [15, 80], minutes: [5, 25], power: [88, 94], share: 0.67, rest: 4 },
  threshold: { floor: 91, core: 95, step: 1.5, work: [12, 60], minutes: [4, 20], power: [95, 102], share: 0.6, rest: 5 },
  vo2: { floor: 106, core: 106, step: 2.5, work: [8, 30], minutes: [1, 5], power: [108, 118], share: 0.33, rest: 3.5 },
  anaerobic: { floor: 118, core: 121, step: 7, work: [2, 10], minutes: [0.4, 1.2], power: [122, 150], share: 0.15, rest: 4 },
  sprint: { floor: 121, core: 140, step: 10, work: [1, 5], minutes: [0.15, 0.6], power: [150, 200], share: 0.08, rest: 4 },
};

/** From this level on, hardly anyone can finish a ride at a right FTP: threshold level 7 is
 * about 45 minutes at FTP in long intervals. Riders with more experience last longer. */
export const STRONG = { beginner: 6, intermediate: 7, experienced: 8 };
/** The first level that a plan leaves out. Only a rider who is above it gets such rides. */
export const tooMuchFor = (experience, level = 0) => Math.max(STRONG[experience] ?? STRONG.intermediate, level + 0.1);

/** The usual interval of some work in minutes, its power, and the minutes at work.
 * A row has its seconds, its power in % of FTP, and whether it counts as work. */
function effortOf(rows) {
  let run = 0;
  let squares = 0;
  let work = 0;
  let power = 0;
  for (const [seconds, pct, counts] of rows) {
    if (counts) {
      run += seconds;
      work += seconds;
      power += seconds * pct;
    } else {
      squares += run * run;
      run = 0;
    }
  }
  squares += run * run;
  return {
    minutes: work ? squares / work / 60 : 0,
    power: work ? power / work : 0,
    work: work / 60,
  };
}

const efforts = new WeakMap();
/** The intervals of a workout, as one of its kind. */
export function intervalEffort(w, kind) {
  const known = efforts.get(w) || {};
  efforts.set(w, known);
  const { floor } = PROGRESS[kind];
  return (known[kind] ??= effortOf(w.intervals.map((b) => [b.durationSec, b.pctFtp, b.pctFtp >= floor && (!b.phase || b.phase === "work")])));
}

/** How hard intervals are within their kind: mostly their work, then their length and
 * their power. */
export function difficulty({ work, minutes, power }, kind) {
  const range = PROGRESS[kind];
  const level = (value, [from, to]) => 1 + (9 * (value - from)) / (to - from);
  return (
    0.6 * level(work, range.work) +
    0.2 * level(Math.log(minutes), range.minutes.map(Math.log)) +
    0.2 * level(power, range.power)
  );
}

const within = (level) => +Math.max(1, Math.min(10, level)).toFixed(1);
/** Without intervals, a longer ride is harder, and so is more power. */
const steady = (kind, minutes, intensity) =>
  kind === "recovery" ? 1 + Math.min(2.5, minutes / 30) : 1.2 + minutes / 25 + Math.max(0, (intensity - 0.6) * 10);
/** The intensity at which an endurance ride of some minutes is of this level. */
export const steadyAt = (level, minutes) => 0.6 + (level - steady("endurance", minutes, 0)) / 10;

/** Where the intervals are in some blocks ({ seconds, pct }), as [first second, number of
 * seconds]. Blocks of work that follow each other are one. */
export function workRuns(blocks, floor) {
  const found = [];
  let [at, open] = [0, null];
  for (const block of blocks) {
    if (block.pct < floor - 0.4) open = null;
    else if (open) open[1] += block.seconds;
    else found.push((open = [at, block.seconds]));
    at += block.seconds;
  }
  // A few hard seconds in the warm-up aren't one of the intervals.
  const usual = found.reduce((sum, [, time]) => sum + time * time, 0) / found.reduce((sum, [, time]) => sum + time, 0);
  return found.filter(([, time]) => time >= usual * 0.25);
}

/** The level of some work, as rows for effortOf(). */
export const levelFrom = (rows, kind) => levelOfEffort(effortOf(rows), kind);
/** Many very short intervals are still hard work, although a plan prefers longer ones. */
function levelOfEffort(effort, kind) {
  const minutes = Math.max(effort.minutes, PROGRESS[kind].minutes[0]);
  return effort.work ? within(difficulty({ ...effort, minutes }, kind)) : 1;
}

/** The level of a workout from training.mjs. */
export function levelOf(w) {
  const kind = kindOf(w);
  if (!PROGRESS[kind]) return within(steady(kind, w.durationSec / 60, w.ifVal));
  return levelOfEffort(intervalEffort(w, kind), kind);
}

/** The level that a rider did, from the seconds of the ride: less for work that was left
 * out, for less intensity, for power that wasn't held, and for a pause in an interval.
 * It knows what was planned, so 93% of a threshold interval isn't no work at all. */
function riddenEffort(samples, ftp, kind) {
  const { floor } = PROGRESS[kind];
  const rows = [];
  let last = 0;
  for (const [at, watts, , , , target, intensity] of samples) {
    const planned = target / (ftp * intensity * 1e-4);
    // The target is in whole watts.
    const counts = planned >= floor - 0.4;
    const paused = at - last > 5000;
    let row = rows.at(-1);
    if (!row || paused || row.target !== target) {
      if (paused && counts && row?.counts) rows.push({ seconds: 0 });
      rows.push((row = { seconds: 0, pct: (planned * intensity) / 100, counts, target, held: [0, 0] }));
    }
    // A trainer needs some seconds to get there.
    if (++row.seconds > 10) {
      row.held[0] += watts ?? 0;
      row.held[1]++;
    }
    last = at;
  }
  return effortOf(
    rows.map(({ seconds, pct, counts, target, held }) => {
      const share = seconds >= 60 && held[1] ? held[0] / held[1] / target : 1;
      return [seconds, share < 0.95 ? pct * share : pct, counts];
    }),
  );
}
/** The same without its seconds, from the summary of a ride. */
function guessedEffort({ seconds, minIntensityPct: least = 100 }, w, kind) {
  const { floor } = PROGRESS[kind];
  // Somewhere between all of it and none of it was easier.
  const scale = (100 + Math.min(100, least ?? 100)) / 200;
  let left = seconds;
  return effortOf(
    w.intervals.map((b) => {
      const ridden = Math.max(0, Math.min(left, b.durationSec));
      left -= b.durationSec;
      return [ridden, b.pctFtp * scale, b.pctFtp >= floor];
    }),
  );
}

/** Rides from before 0.4.8 have no targets. */
const hasTargets = ({ ftp }, samples) => ftp > 0 && samples?.length > 0 && samples.every((row) => row[5] > 0 && row[6] > 0);

export function riddenLevel(log, w, samples) {
  const kind = kindOf(w);
  const ftp = log.ftp;
  if (log.outside && Number.isFinite(log.level)) return log.level; // From outside.mjs
  if (!PROGRESS[kind]) return within(steady(kind, log.seconds / 60, Math.min(w.ifVal, log.ifVal ?? w.ifVal)));
  const effort = hasTargets(log, samples) ? riddenEffort(samples, ftp, kind) : guessedEffort(log, w, kind);
  return levelOfEffort(effort, kind);
}

/** How a ride of its kind should not feel (RPE): so easy that the rider can do more, and
 * so hard that this is about the limit. Short, hard intervals are meant to hurt. */
const FEELS = { endurance: [1, 8], tempo: [2, 8], sweet: [4, 8] };
const [EASY, LIMIT] = [4, 9];
/** Kinds that take everything also at a right FTP. */
const HURTS = ["vo2", "anaerobic", "sprint"];
/** Whether the rider could have done more, from the log of a ride with its kind. */
export const feltEasy = ({ kind, rpe }) => (Number(rpe) || 6) <= (FEELS[kind]?.[0] ?? EASY);
/** What the rider answers after a ride (RPE), and the answer until they choose. That one
 * must not say anything about their level. */
export const EFFORTS = [
  [1, "Very easy"],
  [2, "Easy"],
  [5, "Moderate"],
  [7, "Hard"],
  [8, "Very hard"],
  [10, "All out"],
];
export const USUAL_EFFORT = 5;
/** The answer in words. Older rides have numbers in between. */
export const effortText = ({ rpe }) => rpe && `${(EFFORTS.findLast(([value]) => rpe >= value) ?? EFFORTS[0])[1]} effort`;
/** What the workout asked for in a second of the ride, in % of FTP. */
const plannedPct = ({ ftp }, [, , , , , target, pct]) => target / (ftp * pct * 1e-4);
/** Tells the work of a workout from the rest by its power. Targets are in whole watts. */
function workOf(w) {
  const floor = (PROGRESS[kindOf(w)]?.floor ?? 100 * w.ifVal - 5) - 0.4;
  return (pct) => pct >= floor;
}
/** This much less intensity is turned down. */
const EASED = 3;
/** Whether the work of a ride had `less` intensity than planned, and whether the rider
 * turned it down on the way (`eased`): for a tenth of the work, and 30 seconds at least.
 * So a key that was hit by accident doesn't count, and neither does an easier warm-up or
 * rest, or a ride that began with less. */
function easierWork(log, w, samples) {
  const least = log.minIntensityPct ?? 100;
  if (!hasTargets(log, samples)) return { less: least < 100, eased: least <= 100 - EASED };
  const isWork = workOf(w);
  const work = samples.filter((row) => isWork(plannedPct(log, row))).map((row) => row[6]);
  const began = Math.min(100, samples[0][6]);
  const eased = work.filter((pct) => pct <= began - EASED).length;
  return { less: work.some((pct) => pct < 100), eased: eased >= Math.max(30, work.length / 10) };
}
/** The seconds at the end that nobody has to ride: the cool-down, and a rest before it. */
function coolDown({ intervals = [] }) {
  const cool = (b) => b.phase === "cooldown" || b.name === "Cool-down";
  let last = intervals.findLastIndex((b) => !cool(b) && b.pctFtp > 55);
  if (last < 0) last = intervals.findLastIndex((b) => !cool(b)); // A recovery ride
  return last < 0 ? 0 : intervals.slice(last + 1).reduce((sum, b) => sum + b.durationSec, 0);
}
const plannedSeconds = (workout) => workout.durationSec || workout.durationMin * 60 || 1;
/** Whether work is missing for sure, without a look at the seconds of the ride. */
export const brokenOff = (ride, workout) => ride.seconds < plannedSeconds(workout) * 0.9 - coolDown(workout);
/** Whether a ride ended before its workout was done. The cool-down doesn't count, and with
 * all of the work neither does a tenth that was skipped elsewhere, such as in the warm-up. */
export function cutShort(ride, workout, samples) {
  const planned = plannedSeconds(workout);
  if (ride.seconds >= Math.min(planned * 0.9, planned - coolDown(workout))) return false;
  if (brokenOff(ride, workout) || !hasTargets(ride, samples)) return true;
  const isWork = workOf(workout);
  const work = workout.intervals.reduce((sum, b) => sum + (isWork(b.pctFtp) ? b.durationSec : 0), 0);
  return samples.filter((row) => isWork(plannedPct(ride, row))).length < work * 0.95;
}
/** How a ride differed from its workout: ended "early", turned down ("eased"), "paused" in
 * a hard block, or "" for none of these. */
export function shortfall(ride, workout, samples) {
  if (cutShort(ride, workout, samples)) return "early";
  if (easierWork(ride, workout, samples).eased) return "eased";
  return ride.ergBailoutCount > 0 ? "paused" : "";
}
const missed = (did, w) => did < levelOf(w) - 0.3;
/** What the end of a ride asks about: the same, or power that wasn't held ("low"). So
 * nothing counts against the rider without a question. */
export function toExplain(ride, workout, samples) {
  const short = shortfall(ride, workout, samples);
  if (short || ride.avgWatts == null || easierWork(ride, workout, samples).less) return short;
  return missed(riddenLevel(ride, workout, samples), workout) ? "low" : "";
}

/** From this answer on, a ride that was cut short or turned down needs no reason. */
const VERY_HARD = 8;
/** Reasons that say nothing about a rider's level. */
const EXCUSES = ["sleep", "nutrition", "illness", "time", "hardware"];
/** The answer of a rider who didn't struggle. The ride counts for what was ridden. */
export const FINE = "none";
const MOST = 1; // The most that one ride changes.

/** What a ride says about a rider with this `level` for its kind, and whether it was `tooHard`
 * for a right FTP. */
export function levelAfter(level, log, w, { samples, tired, did = riddenLevel(log, w, samples) } = {}) {
  const kind = kindOf(w);
  if (kind === "recovery") return { level, tooHard: false };
  const rpe = Number(log.rpe) || 6;
  const limit = FEELS[kind]?.[1] ?? LIMIT;
  const said = log.failureCauseCode === "too_hard";
  const fine = log.failureCauseCode === FINE;
  const short = shortfall(log, w, samples);
  const { less } = easierWork(log, w, samples);
  // Only the rider knows why a ride was cut short or turned down (causeQuestion).
  const unsaid = !said && rpe < VERY_HARD && (short === "early" || less);
  // On the road, less power may only be the road.
  const excused = tired || fine || !!log.outside || EXCUSES.includes(log.failureCauseCode || "") || unsaid;
  const struggled = !fine && (short !== "early" || less || log.ergBailoutCount > 0);
  const failed = said || (missed(did, w) && struggled);
  const tooHard = failed || rpe >= limit;
  let next = level;
  if (tooHard) {
    // The rider's limit is about here.
    const change = Math.max(-MOST, Math.min(said ? 0 : MOST, (did - level) / 2));
    if (change > 0 || !excused) next += change;
  } else {
    // Finished, so at least this level. An easier ride says nothing.
    next = Math.max(level, Math.min(level + MOST, did + (feltEasy({ kind, rpe }) ? 0.5 : 0)));
  }
  const finished = HURTS.includes(kind) && !failed && !short;
  return { level: within(next), did, tooHard: tooHard && !excused && !finished };
}

/** What a rider loses in some days without a ride: nothing in the first week, then a level
 * every ten days. That's about 10% of FTP after four weeks. Studies found that trained
 * riders lose 6 to 20% of their VO2 max by then. */
export const lostIn = (days) => Math.min(4, Math.max(0, days - 7) / 10);

const DAY = 86400000;
/** What a rider has lost since the last ride that counted for the levels. `rides` are the
 * days of all rides, also of those in other apps, and `counted` is the day of that one. */
export function levelsLost(rides, counted, today) {
  if (!counted || today <= counted) return 0; // An older ride, saved late
  const days = [counted, ...rides.filter((day) => day > counted && day <= today), today].sort();
  const lost = days.slice(1).reduce((sum, day, i) => sum + lostIn(Math.round((Date.parse(day) - Date.parse(days[i])) / DAY)), 0);
  return Math.min(4, lost);
}
