// Runs and swims around the rides of a plan. The planner makes the rides first
// (planner.mjs), and this puts the other two sports on the days that suit them. The rules
// and where they come from are in docs/multisport.md.
import { easyDays } from "./timeoff.mjs";
import { addDaysStr, daysBetween } from "./planner.mjs";
import { zone } from "./power.mjs";

export const SPORTS = { run: "Run", swim: "Swim" };
/** Until the athlete's own pace is known: seconds a km for a run, and 100 m for a swim. */
const USUAL = { run: 330, swim: 130 };

/** What each workout is made of. `pace` is the share of threshold speed, `effort` the same
 * as a % of FTP for the colors of the chart, `rest` in seconds. */
const RUNS = {
  easy: { name: "Easy run", pace: 0.8, effort: 65 },
  long: { name: "Long run", pace: 0.8, effort: 70 },
  brick: { name: "Off the bike", pace: 0.82, effort: 72 },
  strides: { name: "Strides", pace: 1.15, effort: 130, rest: 60 },
  steady: { name: "Steady", pace: 0.88, effort: 80, rep: 15, rest: 180, most: 60, share: 0.55 },
  tempo: { name: "Tempo", pace: 0.94, effort: 88, rep: 8, rest: 120, most: 45, share: 0.5 },
  threshold: { name: "Threshold", pace: 1, effort: 100, rep: 5, rest: 90, most: 35, share: 0.45 },
  fast: { name: "Fast", pace: 1.05, effort: 112, rep: 3, rest: 120, most: 18, share: 0.35 },
};
const SWIMS = {
  easy: { name: "Easy swim", pace: 0.86, effort: 65, meters: 100, rest: 15 },
  endurance: { name: "Endurance", pace: 0.93, effort: 75, meters: 200, rest: 20 },
  threshold: { name: "Threshold", pace: 1, effort: 100, meters: 100, rest: 15, most: 16 },
  speed: { name: "Speed", pace: 1.08, effort: 125, meters: 50, rest: 30, most: 16 },
};
const EASY = { run: 0.78, swim: 0.86 };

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
      const hard = kind === "strides" ? 20 : size * 60;
      const main = reps * hard + (reps - 1) * rest;
      // Strides come at the end of the run. Other sets have more time before than after.
      const before = kind === "strides" ? total - main - 180 : Math.round((total - main) * 0.6);
      step(kind === "strides" ? "Easy" : "Warm-up", before, EASY.run, 62);
      for (let i = 0; i < reps; i++) {
        step(name, hard, pace, effort, { set: true });
        if (i < reps - 1) step("Easy", rest, 0.7, 50);
      }
      step("Cool-down", total - main - before, EASY.run, 60);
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
  const sets = !reps ? "" : kind === "strides" ? `${reps}×20 s` : `${reps}×${size}`;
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
      rest: pause && `${pause.sec % 60 ? pause.sec + " s" : pause.sec / 60 + " min"} ${pause.pace ? "easy" : "rest"}`,
    });
  });
  return lines;
}

// The plan

/** The longest run, and the longest run after a ride, in minutes. Other goals are like the
 * Olympic distance. */
const LONGEST = { tri_sprint: [70, 20], tri_olympic: [95, 25], tri_half: [120, 35], tri_full: [150, 45] };
/** The hard run of the last weeks before the event is close to its pace. */
const EVENT_RUN = { tri_sprint: "fast", tri_olympic: "threshold", tri_half: "tempo", tri_full: "steady" };
/** Hours a week for a new plan. */
export const usualHours = (disciplineId) =>
  ({ tri_sprint: { run: 2, swim: 1.5 }, tri_olympic: { run: 3, swim: 2 }, tri_half: { run: 4, swim: 2.5 }, tri_full: { run: 5, swim: 3 } })[disciplineId] ?? { run: 2, swim: 1 };
export const isTriathlon = (disciplineId) => disciplineId in EVENT_RUN;
const SHORTEST = 20;
/** A run is at most this much longer than the longest one of the last 30 days. */
const MORE = 1.1;
const DAYS = 30;

/** Runs or swims of the last four weeks: { minutes } a week and the { longest } one.
 * `activities` is everything that is known of these weeks. */
export function recentSport(activities, sport, today) {
  const type = sport === "run" ? /Run$/ : /Swim$/;
  const list = activities.filter((a) => type.test(a.type ?? "") && a.day > addDaysStr(today, -28) && a.day <= today);
  const minutes = list.map((a) => (a.seconds || 0) / 60);
  return { minutes: minutes.reduce((n, m) => n + m, 0) / 4, longest: Math.max(0, ...minutes) };
}

const near = (a, b) => [1, 6].includes((a - b + 7) % 7);
const after = (a, b) => (a - b + 7) % 7 === 1;

/** The weekdays for the long and the hard run (0=Sun), next to the rides of a normal week.
 * null for one that has no good day. */
export function runDaysFor(days, { hard = [], long = [] }) {
  const free = days.filter((d) => !long.includes(d));
  let best = { long: null, hard: null, cost: Infinity };
  const longCost = (d) =>
    (hard.includes(d) ? 3 : 0) + (hard.some((h) => after(h, d)) ? 2 : 0) + (hard.some((h) => after(d, h)) ? 1 : 0) +
    (long.some((l) => after(l, d)) ? 1 : 0) + ([0, 6].includes(d) ? -1.5 : 0);
  // The legs need a day between two hard ones. On the same day they get it afterwards.
  const hardCost = (d, longRun) =>
    hard.some((h) => near(d, h)) ? Infinity : (hard.includes(d) ? 2.5 : 0) + (long.some((l) => near(d, l)) ? 1 : 0) + (near(d, longRun) ? 1.5 : 0);
  for (const a of free) {
    const one = { long: a, hard: null, cost: longCost(a) + 4 };
    if (one.cost < best.cost) best = one;
    for (const b of days.length > 1 ? free : []) {
      const cost = b === a ? Infinity : longCost(a) + hardCost(b, a);
      if (cost < best.cost) best = { long: a, hard: b, cost };
    }
  }
  return { long: best.long, hard: best.hard };
}

const five = (minutes) => Math.floor(minutes / 5) * 5;

/** The sets of a hard run. `part` goes from 0 to 1 while its phase goes on. */
function hardRun(kind, minutes, part, experience) {
  const { rep, rest, most, share } = RUNS[kind];
  const factor = experience === "beginner" ? 0.7 : 1;
  const room = Math.max(0, minutes - 15); // Easy running before and after
  const wanted = Math.min(most, minutes * share * (0.65 + 0.35 * part)) * factor;
  const size = minutes < 35 && rep > 5 ? 5 : rep;
  const reps = Math.min(Math.round(wanted / size), Math.floor((room + rest / 60) / (size + rest / 60)));
  return reps > 1 ? `run.${kind}.${minutes}.${reps}x${size}` : `run.strides.${minutes}.4`;
}

function swim(kind, minutes, { swimPace }, long) {
  const { meters, rest, pace, most = 40 } = SWIMS[kind];
  const size = kind === "endurance" && long ? 400 : meters;
  const one = ((size / 100) * (swimPace || USUAL.swim)) / pace + rest;
  const share = kind === "speed" ? 0.45 : 0.65;
  const reps = Math.max(2, Math.min(most, Math.floor((minutes * 60 * share) / one)));
  return `swim.${kind}.${minutes}.${reps}x${size}`;
}

/** The runs and swims for a plan from generateTrainingPlan(), by id. The config has
 * { runDays, runHours, swimDays, swimHours }, where the hours are the most for a week.
 * `history` has what the athlete does now (recentSport), or null when nobody can tell.
 * Runs start from there and grow by a tenth a week. */
export function planSports(plan, { history = {}, paces = {} } = {}) {
  const { config, weeks, shape, createdAt } = plan;
  const { runDays = [], swimDays = [], disciplineId, experience = "intermediate", eventDate = "" } = config;
  const usual = usualHours(disciplineId);
  const sessions = {};
  const tag = createdAt.toString(36);
  const ends = eventDate || addDaysStr(config.startDate, config.totalWeeks * 7);
  // Nothing on the day before the event.
  const open = (day) => day >= plan.from && day < (eventDate ? addDaysStr(eventDate, -1) : ends);
  const add = (day, workout, { phase, week, weekRole }) => {
    sessions[`${day}.${workout.slice(0, workout.indexOf("."))}.${tag}`] = { day, workout, plan: createdAt, phase, week, weekRole };
  };
  const hardRide = new Set(weeks.flatMap((w) => w.days.filter((d) => d.workout?.isKeyStress || d.workout?.isRampTest).map((d) => d.date)));
  const isNearHard = (day) => hardRide.has(addDaysStr(day, -1)) || hardRide.has(addDaysStr(day, 1));

  /** How many minutes each week has. An easy week is as long as the week before. */
  function volumes(days, hours, recent) {
    const target = Math.max(days.length * SHORTEST, hours * 60);
    const least = days.length * SHORTEST;
    let minutes = Math.min(target, Math.max(least, recent ? recent.minutes : target * 0.6));
    let begun = false;
    return weeks.map(({ weekRole }, i) => {
      if (weekRole === "Taper") return minutes * (weeks[i + 1] ? 0.65 : 0.5);
      if (weekRole === "Build" && begun) minutes = Math.min(target, minutes * MORE);
      begun = true;
      return minutes;
    });
  }
  /** How far a week is into the training weeks of its phase, from 0 to 1. */
  const partOf = (week) => {
    const list = weeks.filter((w) => w.phase === week.phase && w.weekRole === "Build");
    return list.length > 1 ? Math.max(0, list.indexOf(week)) / (list.length - 1) : 0.5;
  };

  if (runDays.length) {
    const [longest, brickMost] = LONGEST[disciplineId] ?? LONGEST.tri_olympic;
    const { long, hard } = runDaysFor(runDays, shape);
    const recent = history.run ?? null;
    const minutes = volumes(runDays, config.runHours ?? usual.run, recent);
    const done = recent ? [{ day: plan.from, minutes: Math.max(SHORTEST, recent.longest) }] : [];
    let longRun = 0;
    weeks.forEach((week, wk) => {
      const taper = week.weekRole === "Taper";
      // Harder sets go on from the ones of the phase before.
      const part = week.phase === "Specialty" ? 0.8 + partOf(week) / 5 : partOf(week);
      const before = [...done]; // A week grows once.
      const days = week.days.filter((d) => runDays.includes(d.dow) && open(d.date));
      const roleOf = (d) => (shape.long.includes(d.dow) ? "brick" : d.dow === long && !taper ? "long" : d.dow === hard ? "hard" : "easy");
      const weight = { long: 1.6, hard: 1.1, easy: 1, brick: 0.6 };
      const sum = runDays.reduce((n, dow) => n + weight[roleOf({ dow })], 0);
      const most = (role) => ({ long: longest, brick: brickMost, hard: 75, easy: 75 })[role];
      const share = (role) => Math.min(most(role), (minutes[wk] * weight[role]) / sum);
      // What a long run or one after a ride can't have goes to the others.
      const cut = runDays.reduce((n, dow) => n + (minutes[wk] * weight[roleOf({ dow })]) / sum - share(roleOf({ dow })), 0);
      const others = runDays.filter((dow) => ["hard", "easy"].includes(roleOf({ dow }))).length;
      for (const d of days) {
        const role = roleOf(d);
        const more = others && ["hard", "easy"].includes(role) ? cut / others : 0;
        const known = before.filter((r) => daysBetween(r.day, d.date) <= DAYS).map((r) => r.minutes);
        const limit = known.length ? Math.max(...known) * MORE : Infinity;
        const wanted = Math.min(share(role) + more, most(role));
        const held = role === "long" && week.weekRole === "Deload" && longRun;
        const least = role === "brick" ? 15 : SHORTEST;
        // Steps of five minutes, but not if a short run couldn't grow then.
        const time = Math.max(least, held || (wanted <= limit ? five(wanted) : limit < 50 ? Math.floor(limit) : five(limit)));
        if (role === "long") longRun = time;
        const left = daysBetween(d.date, ends);
        const calm = week.weekRole === "Deload" || (taper && left <= 3);
        let id = `run.easy.${time}`;
        if (role === "brick" && d.workout) id = `run.brick.${time}`;
        else if (role === "long") id = `run.long.${time}`;
        else if (role === "hard" && !calm && !isNearHard(d.date)) {
          const kind =
            week.phase === "Base"
              ? part < 0.5 ? "strides" : "tempo"
              : week.phase === "Build" || taper
                ? disciplineId === "tri_sprint" && wk % 2 ? "fast" : "threshold"
                : EVENT_RUN[disciplineId] ?? "tempo";
          id = kind === "strides" ? `run.strides.${time}.6` : hardRun(kind, time, taper ? 0 : part, experience);
        }
        if (taper && left <= 3) id = `run.strides.${Math.min(time, 25)}.4`;
        done.push({ day: d.date, minutes: partsOf(id).minutes });
        add(d.date, id, week);
      }
    });
  }

  if (swimDays.length) {
    const minutes = volumes(swimDays, config.swimHours ?? usual.swim, history.swim ?? null);
    const goesLong = ["tri_half", "tri_full"].includes(disciplineId);
    // The hard swim is on a day without a hard ride if there is one.
    const inOrder = [...swimDays].sort((a, b) => shape.hard.includes(a) - shape.hard.includes(b) || ((a + 6) % 7) - ((b + 6) % 7));
    weeks.forEach((week, wk) => {
      const time = five(Math.max(SHORTEST, Math.min(goesLong ? 90 : 75, minutes[wk] / swimDays.length)));
      for (const d of week.days) {
        if (!swimDays.includes(d.dow) || !open(d.date)) continue;
        const place = inOrder.indexOf(d.dow) + (swimDays.length === 1 ? wk % 2 : 0);
        const calm = week.weekRole === "Deload" || (week.weekRole === "Taper" && (place > 0 || daysBetween(d.date, ends) <= 3));
        const kind = calm ? "easy" : ["threshold", "endurance", "speed", "endurance"][place % 4];
        add(d.date, swim(kind, time, paces, goesLong && week.phase !== "Base"), week);
      }
    });
  }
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
