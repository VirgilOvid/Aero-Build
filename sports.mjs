// Runs and swims around the rides of a plan. The planner makes the rides first
// (planner.mjs), and this makes the workouts of the other two sports. How much there is and
// on which days comes from volume.mjs. The rules and where they come from are in
// docs/running.md and docs/multisport.md.
import { easyDays } from "./timeoff.mjs";
import { addDaysStr, daysBetween } from "./planner.mjs";
import { zone } from "./power.mjs";
import { EASY_MOST, longerRun, SHORTEST } from "./volume.mjs";

export const SPORTS = { run: "Run", swim: "Swim" };
/** Until the athlete's own pace is known: seconds a km for a run, and 100 m for a swim. */
const USUAL = { run: 330, swim: 130 };

/** What each workout is made of. `pace` is the share of threshold speed, `effort` the same
 * as a % of FTP for the colors of the chart, `rest` in seconds. `cap` is the most of a week's
 * running or swimming that its sets take. */
const RUNS = {
  easy: { name: "Easy run", pace: 0.8, effort: 65 },
  long: { name: "Long run", pace: 0.8, effort: 70 },
  brick: { name: "Off the bike", pace: 0.82, effort: 72 },
  walk: { name: "Run and walk", pace: 0.78, effort: 65, rest: 90 },
  strides: { name: "Strides", pace: 1.15, effort: 130, rest: 60, sec: 20 },
  hills: { name: "Short hills", pace: 1.02, effort: 125, rest: 120, sec: 30 },
  steady: { name: "Steady", pace: 0.88, effort: 80, rep: 10, rest: 120, most: 60, cap: 0.2 },
  tempo: { name: "Tempo", pace: 0.94, effort: 88, rep: 8, rest: 120, most: 45, cap: 0.15 },
  threshold: { name: "Threshold", pace: 1, effort: 100, rep: 5, rest: 90, most: 30, cap: 0.1 },
  fast: { name: "Fast", pace: 1.06, effort: 115, rep: 2, rest: 120, most: 16, cap: 0.08 },
};
const SWIMS = {
  easy: { name: "Easy swim", pace: 0.86, effort: 65, meters: 100, rest: 15 },
  endurance: { name: "Endurance", pace: 0.93, effort: 75, meters: 200, rest: 20 },
  threshold: { name: "Threshold", pace: 1, effort: 100, meters: 100, rest: 15, most: 16 },
  speed: { name: "Speed", pace: 1.08, effort: 125, meters: 50, rest: 30, most: 16 },
};
const EASY = { run: 0.78, swim: 0.86 };
const WALK = 0.45;

const ID = /^(run|swim)\.([a-z]+)\.(\d{1,3})(?:\.(\d{1,2})(?:x(\d{1,3}))?)?$/;
/** The parts of an id like "run.threshold.50.4x5", or null. */
export const partsOf = (id) => {
  const [, sport, kind, minutes, reps = 0, size = 0] = ID.exec(id) ?? [];
  const all = sport === "run" ? RUNS : SWIMS;
  return kind && Object.hasOwn(all, kind) && +minutes ? { sport, kind, minutes: +minutes, reps: +reps, size: +size, ...all[kind] } : null;
};
export const sportOf = (session) => session.workout.slice(0, session.workout.indexOf("."));

/** A run or a swim from its id, which has everything about it. `paces` are the athlete's
 * threshold paces: { runPace, swimPace }, in seconds a km and 100 m. In a pool of yards the
 * same numbers are yards. Null for an id from a newer version. */
export function sportWorkout(id, { runPace, swimPace, imperial } = {}) {
  const parts = partsOf(id);
  if (!parts) return null;
  const { sport, kind, name, minutes, reps, size, pace, effort, rest } = parts;
  const steps = [];
  const total = minutes * 60;
  const step = (label, sec, share, look, more) => sec > 0 && steps.push({ name: label, sec: Math.round(sec), pace: share, effort: look, ...more });
  if (sport === "run") {
    if (!reps) step(name, total, pace, effort);
    else {
      const { sec } = parts;
      const walks = kind === "walk";
      const hard = sec ?? size * 60;
      const main = reps * hard + (reps - 1) * rest;
      // Short ones come at the end of the run. Other sets have more time before than after.
      const before = sec ? total - main - 180 : Math.round((total - main) * 0.6);
      step(walks ? "Walk" : sec ? "Easy" : "Warm-up", before, walks ? WALK : EASY.run, walks ? 40 : 62);
      for (let i = 0; i < reps; i++) {
        step(walks ? "Run" : name, hard, pace, effort, { set: true });
        if (i < reps - 1) step(walks ? "Walk" : "Easy", rest, walks ? WALK : 0.7, walks ? 40 : 50);
      }
      step(walks ? "Walk" : "Cool-down", total - main - before, walks ? WALK : EASY.run, walks ? 40 : 60);
    }
  } else {
    // A swimmer counts lengths, so the distances are whole and the time follows.
    const hundred = (swimPace || USUAL.swim) * (imperial ? 0.9144 : 1);
    const swum = (meters, share) => ((meters / 100) * hundred) / share;
    const main = reps * swum(size, pace) + (reps - 1) * rest;
    const spare = Math.max(0, total - main) / swum(50, EASY.swim);
    const after = Math.max(1, Math.floor(spare * 0.3));
    const before = Math.max(2, Math.floor(spare - after));
    step("Warm-up", swum(before * 50, EASY.swim), EASY.swim, 60, { meters: before * 50 });
    for (let i = 0; i < reps; i++) {
      step(name, swum(size, pace), pace, effort, { set: true, meters: size });
      if (i < reps - 1) step("Rest", rest, 0, 8);
    }
    step("Cool-down", swum(after * 50, EASY.swim), EASY.swim, 58, { meters: after * 50 });
  }
  const seconds = steps.reduce((n, s) => n + s.sec, 0);
  const power = sport === "run" ? 2 : 3; // Water gets heavier faster.
  const tss = Math.round(steps.reduce((n, s) => n + (s.sec / 36) * s.pace ** power, 0));
  const sets = !reps ? "" : parts.sec ? `${reps}×${parts.sec} s` : `${reps}×${size}`;
  const threshold = sport === "run" ? runPace : swimPace;
  return {
    id,
    sport,
    kind,
    name: sets && !(sport === "swim" && kind === "easy") ? `${name} ${sets}` : name,
    durationMin: Math.round(seconds / 60),
    tss,
    isHard: ["steady", "tempo", "threshold", "fast"].includes(kind) && sport === "run",
    zone: zone(effort),
    steps,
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
  [0.4, "Walk"],
  [0.5, "Easy"],
  [0.87, "Steady"],
  [0.92, "Comfortably hard"],
  [0.97, "Hard"],
  [1.03, "Very hard"],
  [1.1, "Quick and relaxed"],
];
/** What to aim for in a step: a range of paces, or how it feels when the pace isn't known. */
export function aimOf(sport, step, { runPace, swimPace, imperial } = {}) {
  const own = sport === "run" ? runPace : swimPace;
  const feel = FEEL.findLast(([from]) => step.pace >= from)[1];
  if (!own || !step.pace || step.pace > 1.1) return feel;
  const [seconds, unit] = shownPace(sport, own, imperial);
  // Nobody runs to the second, but in a pool two of them are a lot.
  const steps = sport === "run" ? 5 : 1;
  const round = (share) => Math.round(seconds / share / steps) * steps;
  // An easy pace is wide. A hard one is what the training is about.
  const wide = step.pace < 0.9 ? 0.04 : 0.012;
  return `${paceText(round(step.pace + wide))}–${paceText(round(step.pace - wide))} ${unit}`;
}

/** The steps as the athlete reads them: the same ones in a row are one line. */
export function linesOf({ sport, steps }, paces) {
  const lines = [];
  const sets = steps.filter((s) => s.set);
  const size = (s) => (s.meters ? `${s.meters} ${paces.imperial ? "yd" : "m"}` : s.sec < 60 ? `${s.sec} s` : `${Math.round(s.sec / 60)} min`);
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
      size: `${sets.length} × ${size(s)}`,
      aim: aimOf(sport, s, paces),
      rest: pause && `${pause.sec % 60 ? pause.sec + " s" : pause.sec / 60 + " min"} ${!pause.pace ? "rest" : pause.pace === WALK ? "walk" : "easy"}`,
    });
  });
  return lines;
}

// The plan

/** The longest run after a ride, in minutes */
const BRICK = { tri_sprint: 20, tri_olympic: 25, tri_half: 35, tri_full: 40 };
/** The hard run of the last weeks before the event is close to its pace. */
const EVENT_RUN = { tri_sprint: "fast", tri_olympic: "threshold", tri_half: "tempo", tri_full: "steady" };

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

/** The sets of a hard run in a week of `all` minutes. `part` goes from 0 to 1 in its phase. */
function hardRun(kind, minutes, all, part) {
  const { rep, rest, most, cap } = RUNS[kind];
  const room = Math.max(0, minutes - 15); // Easy running before and after
  const wanted = Math.min(most, all * cap) * (0.7 + 0.3 * part);
  const reps = Math.min(Math.round(wanted / rep), Math.floor((room + rest / 60) / (rep + rest / 60)));
  return reps > 1 ? `run.${kind}.${minutes}.${reps}x${rep}` : `run.hills.${minutes}.6`;
}

function swim(kind, minutes, { swimPace }, long) {
  const { meters, rest, pace, most = 40 } = SWIMS[kind];
  const size = kind === "endurance" && long ? 400 : meters;
  const one = ((size / 100) * (swimPace || USUAL.swim)) / pace + rest;
  const share = kind === "speed" ? 0.45 : 0.65;
  const reps = Math.max(2, Math.min(most, Math.floor((minutes * 60 * share) / one)));
  return `swim.${kind}.${minutes}.${reps}x${size}`;
}

/** The minutes of running in a run. With walks it's only a part of the time. */
export const runningIn = ({ kind, minutes, reps, size }) => (kind === "walk" ? reps * size : minutes);

/** The runs and swims for a plan from generateTrainingPlan(), by id. `longest` is the longest
 * run of the last weeks, in minutes. */
export function planSports(plan, { longest = 0, paces = {} } = {}) {
  const { config, weeks, shape, sports, createdAt } = plan;
  if (!sports) return {};
  const { disciplineId, eventDate = "" } = config;
  const sessions = {};
  const tag = createdAt.toString(36);
  const ends = eventDate || addDaysStr(config.startDate, config.totalWeeks * 7);
  // Nothing on the day before the event.
  const open = (day) => day >= plan.from && day < (eventDate ? addDaysStr(eventDate, -1) : ends);
  const add = (day, workout, { phase, week, weekRole }) => {
    sessions[`${day}.${workout.slice(0, workout.indexOf("."))}.${tag}`] = { day, workout, plan: createdAt, phase, week, weekRole };
  };
  const hardRide = new Set(weeks.flatMap((w) => w.days.filter((d) => d.workout?.isKeyStress || d.workout?.isRampTest).map((d) => d.date)));
  const isNearHard = (day) => [-1, 0, 1].some((n) => hardRide.has(addDaysStr(day, n)));
  /** How far a week is into the training weeks of its phase, from 0 to 1. */
  const partOf = (week) => {
    const list = weeks.filter((w) => w.phase === week.phase && w.weekRole === "Build");
    return list.length > 1 ? Math.max(0, list.indexOf(week)) / (list.length - 1) : 0.5;
  };
  const hardDays = new Set(hardRide);

  const { run: runDays, longRun, hardRun: hardDay } = sports;
  const done = [{ day: plan.from, minutes: Math.max(SHORTEST, longest) }];
  const longGoal = ["tri_half", "tri_full"].includes(disciplineId);
  weeks.forEach((week, wk) => {
    if (!runDays.length) return;
    const { run: all, long, walk } = sports.weeks[wk];
    const taper = week.weekRole === "Taper";
    const easyWeek = week.weekRole === "Deload";
    const part = partOf(week);
    const before = [...done]; // A week grows once.
    const roleOf = (dow) => (shape.long.includes(dow) ? "brick" : dow === longRun ? "long" : dow === hardDay ? "hard" : "easy");
    const brick = Math.max(15, Math.min(BRICK[disciplineId] ?? 20, all * 0.15));
    const others = runDays.filter((dow) => ["hard", "easy"].includes(roleOf(dow)));
    const rest = all - (longRun === null ? 0 : long) - (runDays.length - others.length - (longRun === null ? 0 : 1)) * brick;
    const time = { long, brick, easy: Math.min(EASY_MOST, rest / others.length), hard: Math.min(EASY_MOST, rest / others.length) };
    // Near the event, the long run of every second week has the hard part.
    const inLong = longGoal && hardDay !== null && longRun !== null && week.phase === "Specialty" && week.weekRole === "Build" && partOf(week) < 1 && wk % 2 === 0;
    let short = 0; // Runs with strides or short hills
    for (const d of week.days.filter((d) => runDays.includes(d.dow) && open(d.date))) {
      const role = roleOf(d.dow);
      const left = daysBetween(d.date, ends);
      if (walk) {
        add(d.date, `run.walk.30.${walk}`, week);
        done.push({ day: d.date, minutes: runningIn(partsOf(`run.walk.30.${walk}`)) });
        continue;
      }
      const known = before.filter((r) => daysBetween(r.day, d.date) <= 30).map((r) => r.minutes);
      const limit = known.length ? longerRun(Math.max(...known)) : longerRun(SHORTEST);
      const least = role === "brick" ? 15 : SHORTEST;
      // Steps of five minutes, but not if a short run couldn't grow then.
      const wanted = Math.min(time[role], limit);
      let minutes = Math.max(least, wanted < 50 ? Math.floor(wanted + 1e-6) : five(wanted + 1e-6));
      const calm = easyWeek || (taper && left <= 3);
      let id = `run.${role === "brick" && d.workout ? "brick" : role === "long" ? "long" : "easy"}.${minutes}`;
      if (role === "long" && inLong && !isNearHard(d.date)) id = hardRun(EVENT_RUN[disciplineId], minutes, all, part);
      else if (role === "hard" && !calm && !inLong && !isNearHard(d.date)) {
        // Speed comes first, then threshold, then the pace of the event.
        const kind =
          week.phase === "Base" ? (part < 0.5 ? "hills" : "fast") : week.phase === "Build" || taper ? "threshold" : EVENT_RUN[disciplineId] ?? "threshold";
        id = kind === "hills" ? `run.hills.${minutes}.6` : hardRun(kind, minutes, all, taper ? 0 : part);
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

  const swimDays = sports.swim;
  // The hard swim is on a day without a hard ride or run, and one of the others is long.
  const inOrder = [...swimDays].sort(
    (a, b) => shape.hard.includes(a) - shape.hard.includes(b) || (a === hardDay) - (b === hardDay) || ((a + 6) % 7) - ((b + 6) % 7),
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

// Changes to the plan

/** A new plan takes the place of the one before. What is over or done stays, and nobody runs
 * a second time today because the plan changed. */
export function replaceSessions(sessions, fresh, from) {
  const kept = Object.entries(sessions).filter(([, s]) => s.day < from || s.done || s.by);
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

/** Everything that is on the calendar, by day. */
export function byDay(sessions) {
  const days = {};
  for (const [id, session] of Object.entries(sessions))
    if (!session.paused && !session.gone) (days[session.day] ??= []).push({ id, ...session });
  // In the order of a triathlon, but a run off the bike is the last.
  for (const list of Object.values(days)) list.sort((a, b) => (a.workout < b.workout ? 1 : -1));
  return days;
}
