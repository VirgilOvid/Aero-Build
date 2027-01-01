// Runs and swims around the rides of a plan. The planner makes the rides first
// (planner.mjs), and this makes the workouts of the other two sports. How much there is and
// on which days comes from volume.mjs. The rules and where they come from are in
// docs/running.md and docs/multisport.md.
import { easyDays } from "./timeoff.mjs";
import { RACES, raceTime, shareOf, timeText } from "./paces.mjs";
import { addDaysStr, daysBetween } from "./planner.mjs";
import { zone } from "./power.mjs";
import { AFTER, biggestWeek, EASY_MOST, FIRST, inSteps, isRunning, longerRun, RACE_DAY, SHORTEST } from "./volume.mjs";

export const SPORTS = { run: "Run", swim: "Swim" };
/** Until the athlete's own pace is known: seconds a km for a run, and 100 m for a swim. */
const USUAL = { run: 330, swim: 130 };

/** What each workout is made of. `pace` is the share of threshold speed. A run can have an
 * `aim` instead, which gives the pace for the runner (paces.mjs): a part of the greatest
 * oxygen uptake, or a race. `effort` is a % of FTP for the colors of the chart, `rest` in
 * seconds. `cap` is the most of a week's running or swimming that its sets take. `feel` is for
 * what has no pace to aim for. `rep` is the usual length of a piece, and `pieces` has all that a
 * plan uses. `whole` ones have a single piece at the end, and `part` is the name of it. */
const RUNS = {
  easy: { name: "Easy run", aim: 0.67, effort: 65 },
  long: { name: "Long run", aim: 0.67, effort: 70 },
  brick: { name: "Off the bike", aim: 0.69, effort: 72 },
  strides: { name: "Strides", pace: 1.15, effort: 130, rest: 60, sec: 20 },
  hills: { name: "Short hills", pace: 1.02, effort: 125, rest: 120, sec: 30, feel: "Hard, uphill" },
  steady: { name: "Steady", aim: 0.75, effort: 80, rep: 10, rest: 120, most: 60, cap: 0.2 },
  progression: { name: "Progression run", part: "Tempo", aim: 0.82, effort: 88, whole: true, most: 20, cap: 0.1 },
  tempo: { name: "Tempo", aim: 0.82, effort: 88, rep: 8, rest: 120, most: 45, cap: 0.15 },
  threshold: { name: "Threshold", pace: 1, effort: 100, rep: 5, pieces: [5, 8, 10], rest: 90, most: 30, cap: 0.1 },
  finish: { name: "Fast finish", part: "Marathon pace", aim: "marathon", effort: 83, whole: true, most: 30, cap: 0.1 },
  marathon: { name: "Marathon pace", aim: "marathon", effort: 83, rep: 15, pieces: [10, 15, 20, 30], rest: 120, most: 60, cap: 0.15 },
  half: { name: "Half pace", aim: "half", effort: 92, rep: 8, pieces: [5, 8, 10, 12, 15], rest: 120, most: 48, cap: 0.15 },
  ten: { name: "10K pace", aim: "10k", effort: 103, rep: 5, pieces: [3, 5, 8], rest: 120, most: 30, cap: 0.1 },
  five: { name: "5K pace", aim: "5k", effort: 112, rep: 3, pieces: [2, 3, 4], rest: 120, most: 18, cap: 0.08 },
  ladder: { name: "Ladder", part: "Fast", aim: 0.975, effort: 115, rest: 90, most: 16, cap: 0.08 },
  fast: { name: "Fast", aim: 0.975, effort: 115, rep: 2, pieces: [1, 2, 3], rest: 120, most: 16, cap: 0.08 },
};
/** The cool-down after the single piece of a run, in minutes */
const HOME = 5;
const SWIMS = {
  easy: { name: "Easy swim", pace: 0.86, effort: 65, meters: 100, rest: 15 },
  endurance: { name: "Endurance", pace: 0.93, effort: 75, meters: 200, rest: 20 },
  threshold: { name: "Threshold", pace: 1, effort: 100, meters: 100, rest: 15, most: 16 },
  speed: { name: "Speed", pace: 1.08, effort: 125, meters: 50, rest: 30, most: 16 },
};
/** The ones with a `cap` */
const HARD_RUNS = Object.keys(RUNS).filter((kind) => RUNS[kind].cap);
const EASY_SWIM = 0.86;
/** The pieces of a ladder: one minute, two and so on up to `top`, and down again */
const rungs = (top) => Array.from({ length: 2 * top - 1 }, (_, i) => top - Math.abs(top - 1 - i));
/** Longer pieces have a longer rest, and those of a minute a short one. */
const restOf = (kind, size) => (size === 1 ? 60 : size >= 8 ? Math.max(120, RUNS[kind].rest) : RUNS[kind].rest);
/** The minutes from the first piece of a hard run to the last */
function fastPart({ kind, reps, size }) {
  if (kind === "progression") return size * 2.5; // With the steady part before it
  if (kind === "ladder") return size ** 2 + ((2 * size - 2) * RUNS.ladder.rest) / 60;
  return reps * size + ((reps - 1) * (reps > 1 ? restOf(kind, size) : 0)) / 60;
}

const ID = /^(run|swim)\.([a-z]+)\.(\d{1,3})(?:\.(\d{1,2})(?:x(\d{1,3}))?)?$/;
/** The parts of an id like "run.threshold.50.4x5", or null. The runs with walks of an older
 * plan are easy runs. */
export const partsOf = (id) => {
  const [, sport, kind, minutes, reps = 0, size = 0] = ID.exec(id?.replace(/^run\.walk\.(\d+).*/, "run.easy.$1")) ?? [];
  const all = sport === "run" ? RUNS : SWIMS;
  if (!kind || !Object.hasOwn(all, kind) || !+minutes) return null;
  const parts = { sport, kind, minutes: +minutes, reps: +reps, size: +size, ...all[kind] };
  return sport === "run" && parts.size ? { ...parts, rest: restOf(kind, parts.size) } : parts;
};
export const sportOf = (session) => session.workout.slice(0, session.workout.indexOf("."));

/** A run or a swim from its id, which has everything about it. `paces` are the athlete's
 * threshold paces: { runPace, swimPace }, in seconds a km and 100 m. In a pool of yards the
 * same numbers are yards. Null for an id from a newer version. */
export function sportWorkout(id, { runPace, swimPace, imperial } = {}) {
  const parts = partsOf(id);
  if (!parts) return null;
  const { sport, kind, name, minutes, reps, size, effort, rest } = parts;
  const pace = parts.pace ?? shareOf(runPace || USUAL.run, parts.aim);
  const easy = sport === "run" && shareOf(runPace || USUAL.run, RUNS.easy.aim);
  const steps = [];
  const total = minutes * 60;
  const step = (label, sec, share, look, more) => sec > 0 && steps.push({ name: label, sec: Math.round(sec), pace: share, effort: look, ...more });
  if (sport === "run") {
    if (!reps) step(name, total, pace, effort);
    else {
      const { sec, feel, whole, part = name } = parts;
      const sets = kind === "ladder" ? rungs(size).map((n) => n * 60) : Array(reps).fill(sec ?? size * 60);
      const main = sec ? reps * sec + (reps - 1) * rest : fastPart(parts) * 60;
      // Short ones and a single one come at the end of the run. Other sets have more time before
      // than after.
      const before = sec ? total - main - 180 : whole ? total - main - HOME * 60 : Math.round((total - main) * 0.6);
      step(sec || whole ? "Easy" : "Warm-up", before, easy, 62);
      if (kind === "progression") step("Steady", size * 90, shareOf(runPace || USUAL.run, RUNS.steady.aim), RUNS.steady.effort);
      sets.forEach((hard, i) => {
        step(part, hard, pace, effort, { set: true, feel });
        if (i < sets.length - 1) step("Easy", rest, 0.7, 50);
      });
      step("Cool-down", total - main - before, easy, 60);
    }
  } else {
    // A swimmer counts lengths, so the distances are whole and the time follows.
    const hundred = (swimPace || USUAL.swim) * (imperial ? 0.9144 : 1);
    const swum = (meters, share) => ((meters / 100) * hundred) / share;
    const main = reps * swum(size, pace) + (reps - 1) * rest;
    const spare = Math.max(0, total - main) / swum(50, EASY_SWIM);
    const after = Math.max(1, Math.floor(spare * 0.3));
    const before = Math.max(2, Math.floor(spare - after));
    step("Warm-up", swum(before * 50, EASY_SWIM), EASY_SWIM, 60, { meters: before * 50 });
    for (let i = 0; i < reps; i++) {
      step(name, swum(size, pace), pace, effort, { set: true, meters: size });
      if (i < reps - 1) step("Rest", rest, 0, 8);
    }
    step("Cool-down", swum(after * 50, EASY_SWIM), EASY_SWIM, 58, { meters: after * 50 });
  }
  const seconds = steps.reduce((n, s) => n + s.sec, 0);
  const power = sport === "run" ? 2 : 3; // Water gets heavier faster.
  const tss = Math.round(steps.reduce((n, s) => n + (s.sec / 36) * s.pace ** power, 0));
  const sets = !reps || parts.whole ? "" : parts.sec ? `${reps}×${parts.sec} s` : kind === "ladder" ? `to ${size} min` : reps > 1 || sport === "swim" ? `${reps}×${size}` : `${size} min`;
  const threshold = sport === "run" ? runPace : swimPace;
  return {
    id,
    sport,
    kind,
    name: sets && !(sport === "swim" && kind === "easy") ? `${name} ${sets}` : name,
    durationMin: Math.round(seconds / 60),
    tss,
    isHard: HARD_RUNS.includes(kind) && sport === "run",
    // Strides and short hills are a few seconds of an easy run.
    zone: zone(parts.sec ? RUNS.easy.effort : effort),
    steps,
    /** The step that the workout is about */
    main: (!parts.sec && steps.find((s) => s.set)) || steps[0],
    /** In m, or yd with `imperial`. A run only has it at the athlete's own pace. */
    far:
      sport === "swim"
        ? steps.reduce((n, s) => n + (s.meters || 0), 0)
        : threshold
          ? Math.round(steps.reduce((n, s) => n + (s.sec * s.pace * 1000) / threshold, 0))
          : null,
    /** The same for the pictures of rides. */
    intervals: steps.map((s) => ({ durationSec: s.sec, pctFtp: s.effort, zone: zone(s.effort) })),
  };
}

/** A pace as "4:45". `share` is the part of threshold speed. */
export function paceText(seconds, share = 1) {
  const s = Math.round(seconds / share);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
/** Seconds a km or 100 m, for the units of the athlete. */
export const shownPace = (sport, seconds, imperial) =>
  !imperial ? [seconds, sport === "run" ? "/km" : "/100 m"] : sport === "run" ? [seconds * 1.609344, "/mi"] : [seconds * 0.9144, "/100 yd"];

const FEEL = [
  [0, "Rest"],
  [0.5, "Easy"],
  [0.87, "Steady"],
  [0.92, "Comfortably hard"],
  [0.97, "Hard"],
  [1.03, "Very hard"],
  [1.1, "Quick and relaxed"],
];
/** Whether a step has a pace to aim for, and how far from it is still right. An easy pace is
 * wide. A hard one is what the training is about. */
export const paceOf = (step, own) =>
  !own || !step.pace || step.pace > 1.1 || step.feel ? null : step.pace < 0.9 ? { wide: true, room: 0.04 } : { wide: false, room: 0.012 };
/** What to aim for in a step: a range of paces, or how it feels when the pace isn't known. */
export function aimOf(sport, step, { runPace, swimPace, imperial } = {}) {
  const own = sport === "run" ? runPace : swimPace;
  const pace = paceOf(step, own);
  if (!pace) return step.feel ?? FEEL.findLast(([from]) => step.pace >= from)[1];
  const [seconds, unit] = shownPace(sport, own, imperial);
  // Nobody runs to the second, but in a pool two of them are a lot.
  const steps = sport === "run" ? 5 : 1;
  const round = (share) => Math.round(seconds / share / steps) * steps;
  return `${paceText(round(step.pace + pace.room))}–${paceText(round(step.pace - pace.room))} ${unit}`;
}

/** What a runner trains at, each with its pace: [["Easy", "5:00–5:30"], …] */
export const runPaces = ({ runPace, imperial }) =>
  [["Easy", "easy"], ["Marathon", "marathon"], ["Threshold", "threshold"], ["Intervals", "fast"]].map(([name, kind]) => {
    const pace = RUNS[kind].pace ?? shareOf(runPace, RUNS[kind].aim);
    const [seconds, unit] = shownPace("run", runPace, imperial);
    return [name, kind === "easy" ? aimOf("run", { pace }, { runPace, imperial }).replace(" " + unit, "") : paceText(seconds, pace)];
  });

/** What the runner can expect in each race: [["5K", "22:15", "7:10 /mi"], …] */
export const raceTimes = ({ runPace, imperial }) =>
  Object.entries(RACES).map(([id, [name, meters]]) => {
    const seconds = raceTime(id, runPace);
    const [pace, unit] = shownPace("run", (seconds * 1000) / meters, imperial);
    return [name, timeText(seconds), `${paceText(pace)} ${unit}`];
  });

/** The steps as the athlete reads them: the same ones in a row are one line. */
export function linesOf({ sport, steps }, paces) {
  const lines = [];
  const sets = steps.filter((s) => s.set);
  const size = (s) => (s.meters ? `${s.meters} ${paces.imperial ? "yd" : "m"}` : s.sec < 60 ? `${s.sec} s` : `${Math.round(s.sec / 60)} min`);
  const alike = new Set(sets.map(size)).size < 2;
  let seen = false;
  steps.forEach((s, i) => {
    if (!s.set) {
      const between = seen && steps[i + 1]?.set;
      if (!between) lines.push({ name: s.name, size: size(s), aim: aimOf(sport, s, paces) });
      return;
    }
    if (seen) return;
    seen = true;
    const pause = steps[i + 1]?.set === undefined && steps[i + 2]?.set ? steps[i + 1] : null;
    lines.push({
      name: s.name,
      size: sets.length < 2 ? size(s) : alike ? `${sets.length} × ${size(s)}` : sets.map((one) => one.sec / 60).join("-") + " min",
      aim: aimOf(sport, s, paces),
      rest: pause && `${pause.sec % 60 ? pause.sec + " s" : pause.sec / 60 + " min"} ${pause.pace ? "easy" : "rest"}`,
    });
  });
  return lines;
}

// The plan

/** The longest run after a ride, in minutes */
const BRICK = { tri_sprint: 20, tri_olympic: 25, tri_half: 35, tri_full: 40 };
/** The hard run of the last weeks before the event is close to its pace. */
const EVENT_RUN = {
  tri_sprint: "fast", tri_olympic: "threshold", tri_half: "tempo", tri_full: "steady",
  run_5k: "five", run_10k: "ten", run_half: "half", run_marathon: "marathon",
};

/** Runs or swims of the last four weeks: { minutes } a week, the { most } in one of them and
 * the { longest } one.
 * `activities` is everything that is known of these weeks. */
export function recentSport(activities, sport, today) {
  const type = sport === "run" ? /Run$/ : /Swim$/;
  const list = activities.filter((a) => type.test(a.type ?? "") && a.day > addDaysStr(today, -28) && a.day <= today);
  const weeks = [0, 0, 0, 0];
  for (const a of list) weeks[Math.floor(daysBetween(a.day, today) / 7)] += (a.seconds || 0) / 60;
  return { minutes: weeks.reduce((n, m) => n + m, 0) / 4, most: Math.max(...weeks), longest: Math.max(0, ...list.map((a) => (a.seconds || 0) / 60)) };
}

const five = (minutes) => Math.floor(minutes / 5) * 5;

/** A hard run in a week of `all` minutes, or "" if there is no room for it. `part` goes from 0 to
 * 1 in its phase, and `size` makes it smaller. `piece` is how long its pieces are to be, or 0 for
 * a single one. With little time they are shorter. */
export function hardRun(kind, minutes, all, part, size = 1, piece = RUNS[kind].rep) {
  const { most, cap, whole, rep, pieces = [rep] } = RUNS[kind];
  const room = Math.max(0, minutes - 15); // Easy running before and after
  const limit = Math.min(most, all * cap);
  const wanted = limit * (0.7 + 0.3 * part) * size;
  const id = (reps, long) => `run.${kind}.${minutes}.${reps}x${long}`;
  const fits = (reps, long) => fastPart({ kind, reps, size: long }) <= room + 1e-6;
  if (kind === "ladder") {
    const top = [4, 3].find((n) => n ** 2 <= wanted + 1.5 && fits(1, n));
    return top ? id(1, top) : hardRun("fast", minutes, all, part, size);
  }
  if (whole || !piece) {
    let long = five(Math.min(wanted + 2.5, kind === "threshold" ? 20 : 30));
    while (long >= 10 && !fits(1, long)) long -= 5;
    if (long >= 10) return id(1, long);
    return kind === "progression" ? hardRun("ladder", minutes, all, part, size) : ""; // For a short run
  }
  const shorter = pieces.filter((long) => long <= piece).reverse();
  for (const long of shorter) {
    let reps = Math.min(Math.round(wanted / long), long < 2 ? 12 : Infinity);
    while (reps > 1 && !fits(reps, long)) reps--;
    if (reps > 1) return id(reps, long);
  }
  // A small week has two pieces too, if they aren't too much of it.
  const long = shorter.find((long) => long <= wanted && 2 * long <= limit && fits(2, long));
  return long ? id(2, long) : "";
}

/** A swim of these minutes, with as many sets as fit */
export function swim(kind, minutes, { swimPace }, long) {
  const { meters, rest, pace, most = 40 } = SWIMS[kind];
  const size = kind === "endurance" && long ? 400 : meters;
  const one = ((size / 100) * (swimPace || USUAL.swim)) / pace + rest;
  const share = kind === "speed" ? 0.45 : 0.65;
  const reps = Math.max(2, Math.min(most, Math.floor((minutes * 60 * share) / one)));
  return `swim.${kind}.${minutes}.${reps}x${size}`;
}

/** `total` minutes for some runs, in steps of five from the shortest run, or from `least`, to
 * `most`, which can be a list for each run. A run with a weight of 0 gets no more. */
function divide(total, weights, most, least = weights.map(() => SHORTEST)) {
  const minutes = [...least];
  for (let steps = Math.floor((total - least.reduce((n, m) => n + m, 0)) / 5 + 1e-6); steps > 0; steps--) {
    // The next one goes to the run that has the least of its part.
    const has = weights.map((weight, i) => (!weight || minutes[i] + 5 > (most[i] ?? most) ? Infinity : minutes[i] / weight));
    const next = Math.min(...has);
    if (next < Infinity) minutes[has.indexOf(next)] += 5;
  }
  return minutes;
}

/** The hard runs of a plan for a race, phase by phase: the kind, and how long its pieces are, with
 * 0 for a single one. Each training week has the next one, and after the last it starts again.
 * The second list is for the other hard run of an experienced runner. */
const SHORT = [
  [["hills"], ["fast", 1], ["ladder"], ["fast", 2], ["hills"], ["fast", 3]],
  [["fast", 1], ["hills"], ["hills"], ["hills"]],
];
const LONG = [
  [["hills"], ["fast", 1], ["progression"], ["fast", 2], ["ladder"], ["progression"]],
  [["fast", 1], ["hills"], ["hills"], ["hills"], ["hills"], ["fast", 2]],
];
const threshold = (single) => [
  [["threshold", 5], [single, 0], ["threshold", 8], [single, 0], ["threshold", 10]],
  [["fast", 2], ["ladder"], ["fast", 3]],
];
/** `Taper` has one for each week, and the last is for the week of the race. */
const HARD = {
  run_5k: { Base: SHORT, Build: threshold("threshold"), Specialty: [[["five", 3], ["five", 4]], [["threshold", 5], ["fast", 1]]], Taper: [["five", 3]] },
  run_10k: { Base: SHORT, Build: threshold("threshold"), Specialty: [[["ten", 5], ["ten", 8]], [["threshold", 5], ["five", 3]]], Taper: [["ten", 5]] },
  run_half: { Base: LONG, Build: threshold("tempo"), Specialty: [[["half", 10], ["half", 12]], [["threshold", 5], ["ten", 5]]], Taper: [["half", 8], ["half", 5]] },
  run_marathon: {
    Base: LONG,
    Build: threshold("tempo"),
    // The only hard run of a week has the pace of the race, or else the second one.
    Specialty: [[["threshold", 5], ["threshold", 8], ["threshold", 10]], [["marathon", 15], ["marathon", 20]]],
    Taper: [["threshold", 5], ["marathon", 15], ["marathon", 10]],
  },
};
/** The pieces at the pace of the race in the long runs, one after the other. The first of these
 * runs only ends fast. */
const IN_LONG = { run_half: [8, 10, 12], run_marathon: [15, 20, 30] };

/** Where every week of a plan is, also those that are over: how far it is into the training weeks
 * of its phase, from 0 to 1, its place among them, and the pace in its long run or null. */
function weekPlaces({ phases, shape, config }) {
  const names = ["Base", "Build", "Specialty", "Taper"].flatMap((name) => Array(phases[name.toLowerCase()]).fill(name));
  const training = (...of) => names.map((name, i) => (of.includes(name) && !shape.easyWeeks.includes(i + 1) ? i + 1 : 0)).filter(Boolean);
  const places = new Map();
  for (const name of ["Base", "Build", "Specialty"]) {
    const list = training(name);
    list.forEach((week, nth) => places.set(week, { nth, part: list.length > 1 ? nth / (list.length - 1) : 0.5, inLong: null }));
  }
  const pieces = IN_LONG[config.disciplineId];
  if (pieces) {
    // Every second long run from the threshold weeks on. The last one before the taper is easy.
    const near = training("Build", "Specialty");
    const fast = near.length > 1 ? near.filter((_, i) => (near.length - 1 - i) % 2 === 1) : near;
    fast.forEach((week, i) => {
      const first = i === 0 && fast.length > 1;
      places.get(week).inLong = { kind: first ? "finish" : EVENT_RUN[config.disciplineId], piece: first ? 0 : pieces[Math.min(i - (fast.length > 1 ? 1 : 0), pieces.length - 1)], part: fast.length > 1 ? i / (fast.length - 1) : 1 };
    });
  }
  return places;
}

/** The hard run of a week as [kind, piece], or null for an easy one: speed first, then threshold,
 * then the pace of the race. New runners have short hills for the speed. `second` is for the
 * other hard run of a week, and `left` are the weeks after this one. */
function hardKind({ phase, weekRole }, { goal, level, place, second, only, left }) {
  if (weekRole === "Deload") return null;
  if (weekRole === "Taper") return second ? null : (HARD[goal].Taper.at(-1 - left) ?? HARD[goal].Taper[0]);
  if (phase === "Base" && !level) return place.part < 0.5 ? null : ["hills"];
  // The long run has the pace of the race then.
  if (phase === "Specialty" && place.inLong) return ["threshold", 5];
  const list = HARD[goal][phase][second || (only && phase === "Specialty" && goal === "run_marathon") ? 1 : 0];
  return list[place.nth % list.length];
}

/** What an easy run keeps beside a medium-long one */
const LEAST = 25;

/** The week of the race: its last three days are easy and short, and no run is longer than this. */
const LAST = { easy: 25, most: 50 };

/** The last week of a plan, with what it has on the days that are left. `days` has how many days
 * before the end each of them is. */
function raceDays(week, { sports, wk, goal, level, days, event }) {
  const list = [...days.keys()];
  if (!list.length) return { runs: {}, second: null };
  const all = sports.weeks[wk].run;
  const dow = sports.hardRuns.find((d) => days.get(d) > 3);
  const kind = dow === undefined ? null : hardKind(week, { goal, level, left: 0 });
  // The race is a part of a short week.
  const time = divide(all - (event ? RACE_DAY[goal] : 0), list.map((d) => (d === dow ? 1.1 : 1)), list.map((d) => (days.get(d) > 3 ? LAST.most : LAST.easy)));
  const runs = {};
  list.forEach((d, i) => {
    const hard = d === dow && hardRun(kind[0], time[i], all, 0, level ? 1 : 0.7, kind[1]);
    // Strides before the race, but not on every day
    const last = days.get(d) === Math.min(...days.values());
    runs[d] = hard || `run.${d === dow || last ? `strides.${time[i]}.4` : `easy.${time[i]}`}`;
  });
  return { runs, second: null };
}

/** The runs of a week in a plan for a race: their ids by weekday, and the day of the medium-long
 * one or null. `place` is where the week is in its phase (weekPlaces). */
function raceWeek(week, { sports, wk, place, goal }) {
  const { run: runDays, longRun, hardRuns, secondRun, pair, level, easyMost } = sports;
  const { run: all, long: planned } = sports.weeks[wk];
  const training = week.weekRole === "Build";
  const isAfter = (a, b) => (a - b + 7) % 7 === 1;
  const long = Math.max(SHORTEST, five(planned));
  const inLong = training && hardRuns.length > 0 ? place.inLong : null;
  const kinds = new Map();
  hardRuns.forEach((dow, i) => {
    // The long run then takes the place of one, and there is none on the day before.
    if (inLong && (i === hardRuns.length - 1 || isAfter(longRun, dow))) return;
    const kind = hardKind(week, { goal, level, place, second: i > 0, only: hardRuns.length < 2, left: sports.weeks.length - 1 - wk });
    if (kind) kinds.set(dow, kind);
  });

  // The runs beside the long one are shorter, and none is longer than the long one, or than its
  // usual length in a week with a shorter one.
  const others = runDays.filter((dow) => dow !== longRun);
  const left = all - planned;
  const weights = others.map((dow) => (kinds.has(dow) ? 1.1 : isAfter(dow, longRun) || isAfter(longRun, dow) ? 0.75 : 1));
  const most = Math.min(easyMost, training || long <= 40 ? long : long / 0.75);
  let time = divide(left, weights, most);
  // New runners have less hard running, and so has the second hard run of a week.
  const sizeOf = (dow) => (level ? 1 : 0.7) * (inLong ? 0.5 : hardRuns.indexOf(dow) > 0 ? 0.7 : 1);
  const hardOn = (dow, minutes) => {
    const [kind, piece] = kinds.get(dow) ?? [];
    return kind && kind !== "hills" ? hardRun(kind, minutes, all, training ? place.part : 0, sizeOf(dow), piece) : "";
  };

  // But if there's room, one of them is a medium-long run. The easy ones give it their time,
  // and the hard ones only what their sets don't need. It isn't on the day before race pace.
  let second = null;
  if (secondRun != null && week.weekRole !== "Taper" && !(inLong && isAfter(longRun, secondRun))) {
    const least = others.map((dow, i) => {
      if (dow === secondRun) return 0;
      if (!kinds.has(dow)) return Math.min(time[i], LEAST);
      const hard = partsOf(hardOn(dow, time[i]));
      return Math.min(time[i], hard ? Math.ceil((fastPart(hard) + 20) / 5) * 5 : 35);
    });
    const minutes = five(Math.min(long * pair, left - least.reduce((n, m) => n + m, 0)));
    if (minutes >= 45 && minutes > left / others.length + 2) {
      second = secondRun;
      least[others.indexOf(second)] = minutes;
      time = divide(left, weights.map((w, i) => (others[i] === second ? 0 : w)), most, least);
    }
  }

  // A little fast running for everybody. The best day is not one after a hard run, and the
  // day after the long run only has it in a week without any other fast running.
  const often = level && kinds.size < 2 ? 2 : 1;
  const afterHard = (dow) => [...kinds.keys()].some((hard) => isAfter(dow, hard));
  const beforeHard = (dow) => [...kinds.keys()].some((hard) => isAfter(hard, dow));
  const easy = others.filter((dow) => !kinds.has(dow)).sort((a, b) => afterHard(a) - afterHard(b));
  const best = easy.filter((dow) => !isAfter(dow, longRun) && dow !== second);
  const short = best.length || kinds.size ? best.slice(0, often) : easy.slice(0, 1);
  const hills = training && wk % 2 === 1 && (week.phase === "Build" || (level > 0 && week.phase === "Base"));

  const runs = {};
  others.forEach((dow, i) => {
    const [kind] = kinds.get(dow) ?? [];
    const [name, sets] =
      kind === "hills" ? ["hills", 6]
      : kind || !short.includes(dow) ? [kind ? "strides" : "easy", 4]
      : [hills && !afterHard(dow) && !beforeHard(dow) ? "hills" : "strides", 4];
    runs[dow] = hardOn(dow, time[i]) || `run.${name}.${time[i]}${name === "easy" ? "" : "." + sets}`;
  });
  if (longRun !== null) runs[longRun] = (inLong && hardRun(inLong.kind, long, all, inLong.part, level ? 0.9 : 0.7, inLong.piece)) || `run.long.${long}`;
  return { runs, second };
}

/** The runs and swims for a plan from generateTrainingPlan(), by id. `longest` is the longest
 * run of the last weeks, in minutes. */
export function planSports(plan, { longest = 0, paces = {} } = {}) {
  const { config, weeks, shape, sports, createdAt } = plan;
  if (!sports) return {};
  const { disciplineId, eventDate = "", easyUntil = "" } = config;
  const sessions = {};
  const tag = createdAt.toString(36);
  const ends = eventDate || addDaysStr(config.startDate, config.totalWeeks * 7);
  // Nothing on the day before the event.
  const open = (day) => day >= plan.from && day < (eventDate ? addDaysStr(eventDate, -1) : ends);
  const add = (day, workout, { phase, week, weekRole }, more) => {
    sessions[`${day}.${workout.slice(0, workout.indexOf("."))}.${tag}`] = { day, workout, plan: createdAt, phase, week, weekRole, ...more };
  };
  const hardRide = new Set(weeks.flatMap((w) => w.days.filter((d) => d.workout?.isKeyStress || d.workout?.isRampTest).map((d) => d.date)));
  const isNearHard = (day) => [-1, 0, 1].some((n) => hardRide.has(addDaysStr(day, n)));
  /** How far a week is into the training weeks of its phase, from 0 to 1. */
  const alike = (week) => weeks.filter((w) => w.phase === week.phase && w.weekRole === "Build");
  const partOf = (week) => {
    const list = alike(week);
    return list.length > 1 ? Math.max(0, list.indexOf(week)) / (list.length - 1) : 0.5;
  };
  const hardDays = new Set(hardRide);

  const { run: runDays, longRun, hardRuns } = sports;
  const [hardDay = null] = hardRuns;
  const done = [{ day: plan.from, minutes: longest < SHORTEST ? FIRST : longest }];
  const longGoal = ["tri_half", "tri_full"].includes(disciplineId);
  const places = isRunning(disciplineId) && weekPlaces(plan);
  weeks.forEach((week, wk) => {
    if (!runDays.length) return;
    const { run: all, long } = sports.weeks[wk];
    const taper = week.weekRole === "Taper";
    const easyWeek = week.weekRole === "Deload";
    const part = partOf(week);
    const before = [...done]; // A week grows once.
    const longestOf = (day) => Math.max(SHORTEST, ...before.filter((r) => daysBetween(r.day, day) <= 30).map((r) => r.minutes));
    const days = week.days.filter((d) => runDays.includes(d.dow) && open(d.date));
    if (isRunning(disciplineId)) {
      const to = new Map(days.map((d) => [d.dow, daysBetween(d.date, ends)]));
      const parts = { sports, wk, goal: disciplineId, level: sports.level, place: places.get(week.week), days: to, event: eventDate };
      const { runs, second } = wk === weeks.length - 1 && taper ? raceDays(week, parts) : raceWeek(week, parts);
      for (const d of days) {
        const { kind, minutes } = partsOf(runs[d.dow]);
        const near = to.get(d.dow) <= 3; // The race is early in the next week.
        const calm = d.date <= easyUntil; // The race before this plan isn't long ago.
        const id = near
          ? `run.${["easy", "long"].includes(kind) ? "easy" : "strides"}.${Math.min(minutes, LAST.easy)}${["easy", "long"].includes(kind) ? "" : ".4"}`
          : calm ? `run.easy.${Math.min(minutes, AFTER_LONG)}` : runs[d.dow];
        // An older app shows it as the easy run that it is.
        add(d.date, id, week, d.dow === second && !near && { mediumLong: true });
      }
      return;
    }
    const roleOf = (dow) => (shape.long.includes(dow) ? "brick" : dow === longRun ? "long" : dow === hardDay ? "hard" : "easy");
    const brick = Math.max(15, Math.min(BRICK[disciplineId] ?? 20, all * 0.15));
    const others = runDays.filter((dow) => ["hard", "easy"].includes(roleOf(dow)));
    const rest = all - (longRun === null ? 0 : long) - (runDays.length - others.length - (longRun === null ? 0 : 1)) * brick;
    const time = { long, brick, easy: Math.min(EASY_MOST, rest / others.length), hard: Math.min(EASY_MOST, rest / others.length) };
    // Near the event, the long run of every second week has the hard part.
    const inLong = longGoal && hardDay !== null && longRun !== null && week.phase === "Specialty" && week.weekRole === "Build" && partOf(week) < 1 && wk % 2 === 0;
    let short = 0; // Runs with strides or short hills
    for (const d of days) {
      const role = roleOf(d.dow);
      const left = daysBetween(d.date, ends);
      const minutes = Math.max(role === "brick" ? 15 : SHORTEST, inSteps(Math.min(time[role], longerRun(longestOf(d.date)))));
      const calm = easyWeek || (taper && left <= 3);
      let id = `run.${role === "brick" && d.workout ? "brick" : role === "long" ? "long" : "easy"}.${minutes}`;
      if (role === "long" && inLong && !isNearHard(d.date)) id = hardRun(EVENT_RUN[disciplineId], minutes, all, part) || `run.hills.${minutes}.6`;
      else if (role === "hard" && !calm && !inLong && !isNearHard(d.date)) {
        // Speed comes first, then threshold, then the pace of the event.
        const kind =
          week.phase === "Base" ? (part < 0.5 ? "hills" : "fast") : week.phase === "Build" || taper ? "threshold" : EVENT_RUN[disciplineId] ?? "threshold";
        id = (kind !== "hills" && hardRun(kind, minutes, all, taper ? 0 : part)) || `run.hills.${minutes}.6`;
      } else if (["easy", "hard"].includes(role) && short < 2) {
        // Everybody has a little fast running, twice a week, also in easy weeks.
        const hilly = short > 0 && week.weekRole === "Build" && week.phase !== "Specialty" && !isNearHard(d.date);
        id = `run.${hilly ? "hills" : "strides"}.${minutes}.4`;
        short++;
      }
      if (taper && left <= 3) id = `run.strides.${Math.min(minutes, 25)}.4`;
      if (sportWorkout(id).isHard) hardDays.add(d.date);
      done.push({ day: d.date, minutes });
      add(d.date, id, week);
    }
  });

  if (places && eventDate)
    for (const { day, workout, week } of afterRace(disciplineId, { eventDate, runDays, most: biggestWeek(disciplineId, sports.weeks) }))
      add(day, workout, { phase: AFTERWARDS, weekRole: "Deload", week: config.totalWeeks + week });

  const swimDays = sports.swim;
  // The hard swim is on a day without a hard ride or run, and one of the others is long.
  const inOrder = [...swimDays].sort(
    (a, b) => shape.hard.includes(a) - shape.hard.includes(b) || hardRuns.includes(a) - hardRuns.includes(b) || ((a + 6) % 7) - ((b + 6) % 7),
  );
  weeks.forEach((week, wk) => {
    if (!swimDays.length) return;
    const minutes = five(Math.max(SHORTEST, Math.min(longGoal ? 90 : 75, sports.weeks[wk].swim / swimDays.length)));
    for (const d of week.days) {
      if (!swimDays.includes(d.dow) || !open(d.date)) continue;
      const calm = week.weekRole === "Deload" || daysBetween(d.date, ends) <= 3;
      const hard = sports.hardSwim && !calm && d.dow === inOrder[0] && !hardDays.has(d.date);
      const kind = hard ? (week.phase === "Base" && partOf(week) < 0.5 ? "speed" : "threshold") : calm || week.weekRole === "Taper" ? "easy" : inOrder.indexOf(d.dow) % 2 || !sports.hardSwim ? "endurance" : "easy";
      add(d.date, swim(kind, minutes, paces, longGoal && week.phase !== "Base"), week);
    }
  });
  return sessions;
}

/** The longest run in the easy weeks after a race, in minutes */
const AFTER_LONG = 60;
/** The phase of the easy weeks after a race. They come after the weeks of the plan. */
export const AFTERWARDS = "Recovery";

/** The last day of the easy weeks after the race of a plan, or "" */
export const easyAfter = ({ disciplineId, eventDate } = {}) =>
  isRunning(disciplineId) && eventDate ? addDaysStr(eventDate, AFTER[disciplineId].parts.length * 7) : "";

/** The easy runs of the weeks after a race. They begin with days off and a part of the biggest
 * week (AFTER in volume.mjs), and the last one has strides. */
function afterRace(goal, { eventDate, runDays, most }) {
  const { off, parts } = AFTER[goal];
  return parts.flatMap((part, i) => {
    const open = Array.from({ length: 7 }, (_, n) => addDaysStr(eventDate, i * 7 + n + 1))
      .filter((day, n) => (i || n >= off) && runDays.includes(new Date(day + "T12:00:00").getDay()));
    const number = Math.min(open.length, Math.max(1, Math.floor((most * part) / 25)));
    // Spread over the week, if there are more days than runs
    const days = open.filter((_, n) => Math.floor(((n + 1) * number) / open.length) > Math.floor((n * number) / open.length));
    const minutes = Math.max(SHORTEST, Math.min(AFTER_LONG, five((most * part) / number)));
    const last = i === parts.length - 1 && days.at(-1);
    return days.map((day) => ({ day, week: i + 1, workout: day === last ? `run.strides.${minutes}.4` : `run.easy.${minutes}` }));
  });
}

// Changes to the plan

/** A new plan takes the place of the one before. What is over or done stays, and nobody runs
 * a second time today because the plan changed. One that the athlete chose stays too, unless
 * the plan has one for that day. So do the easy weeks after a race, until the plan `starts`. */
export function replaceSessions(sessions, fresh, from, starts = from) {
  const taken = new Set(Object.values(fresh).map((s) => sportOf(s) + s.day));
  const kept = Object.entries(sessions).filter(([, s]) => s.day < (s.phase === AFTERWARDS ? starts : from) || s.done || s.by || (s.own && !s.gone && !taken.has(sportOf(s) + s.day)));
  const had = new Set(kept.filter(([, s]) => s.done || s.by).map(([, s]) => sportOf(s) + (s.on ?? s.day)));
  return Object.fromEntries([...kept, ...Object.entries(fresh).filter(([, s]) => !had.has(sportOf(s) + s.day))]);
}

/** Time off moves or drops runs and swims like the rides (timeoff.mjs). `before` and
 * `after` are the time off of the plan until now and from now on. */
export function pauseSessions(sessions, before, after) {
  if (after?.kept || (!before && !after)) return sessions;
  const same = before && after && ["from", "to", "ill", "weeks"].every((key) => before[key] === after[key]);
  if (same) return sessions;
  const undo = before && !before.kept && (!after || after.from <= before.to);
  const next = {};
  for (const [id, all] of Object.entries(sessions)) {
    const { was, wasId, ...session } = all;
    if (undo && was && !session.done && !session.by) {
      const { paused, ...back } = session;
      next[id] = { ...back, day: was, week: session.week - Math.round(daysBetween(was, session.day) / 7), workout: wasId ?? session.workout };
    } else next[id] = session;
  }
  if (!after) return next;
  const { from, to, ill, weeks } = after;
  const off = daysBetween(from, to) + 1;
  const easyUntil = addDaysStr(to, easyDays(off, ill));
  for (const [id, session] of Object.entries(next)) {
    if (session.day < from || session.done || session.by || session.paused) continue;
    const day = addDaysStr(session.day, weeks * 7);
    const moved = { ...session, day, week: session.week + weeks, was: session.day };
    if (day <= to) next[id] = { ...moved, paused: true };
    else {
      const { sport, minutes } = partsOf(session.workout) ?? {};
      const soon = day <= easyUntil && sport;
      const easy = soon && `run.easy.${ill ? Math.max(SHORTEST, Math.min(30, minutes)) : minutes}`;
      const change = easy && sport === "run" && !session.workout.startsWith("run.brick") && easy !== session.workout;
      next[id] = { ...moved, ...(change && { workout: easy, wasId: session.workout }) };
    }
  }
  return next;
}

/** What a time off does to the runs and swims, for the athlete to see before. */
export function pausedCount(sessions, before, after) {
  const next = Object.entries(pauseSessions(sessions, before, after));
  const count = (is) => next.filter(([id, s]) => is(s) && !is(sessions[id])).length;
  return { dropped: count((s) => !!s.paused), eased: count((s) => !!s.wasId) };
}

/** Everything that is on the calendar, by day. */
export function byDay(sessions) {
  const days = {};
  for (const [id, session] of Object.entries(sessions))
    if (!session.paused && !session.gone) (days[session.day] ??= []).push({ id, ...session });
  // In the order of a triathlon, but a run off the bike is the last.
  for (const list of Object.values(days)) list.sort((a, b) => (a.workout < b.workout ? 1 : -1));
  return days;
}
