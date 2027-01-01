// Data from outside: a backup, the rider's other devices or the account. Anything
// could be in it, and one wrong type can stop a screen from opening. So every value
// the app uses is checked.
import { loadControls } from "./controls.ts";

/** What the screens keep in localStorage and a backup has. API keys are never there:
 * they stay in KeyVault.java. Sensors are paired again on a new phone. A new entry
 * needs a check in `readers`. */
export const SETTINGS = ["profile", "favorites", "plans", "planMeta", "sessions", "route", "controls", "space"];

export type Ride = { id: string; updated: number; data: Record<string, any> };
/** An imported workout. Row in mobile/catalog.ts. */
export type Workout = {
  id?: string;
  source: string;
  name: string;
  description: string;
  blocks: [string, number, number, string | null][];
};

type Check = (value: any) => boolean;
const number =
  (min = -1e9, max = 1e9): Check =>
  (v) =>
    typeof v === "number" && v >= min && v <= max;
export const text =
  (max = 1000): Check =>
  (v) =>
    typeof v === "string" && v.length <= max;
const flag: Check = (v) => typeof v === "boolean";
const optional =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const plain: Check = (v) => v === null || number(-1e15, 1e15)(v) || text()(v) || flag(v);
export const object: Check = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const list =
  (check: Check, max = 100): Check =>
  (v) =>
    Array.isArray(v) && v.length <= max && v.every(check);
const map =
  (check: Check, key = /^\w{1,40}$/): Check =>
  (v) =>
    object(v) && Object.entries(v).every(([k, value]) => key.test(k) && check(value));

const DAY = /^\d{4}-\d\d-\d\d$/;
const day: Check = (v) => typeof v === "string" && DAY.test(v);
const moment = number(946684800000, 4102444800000); // 2000 to 2100
const amount = optional(number());

/** The fields with a fitting value. A field without a check, for example from a
 * newer version, can only be a plain value. */
function pick(source: any, checks: Record<string, Check>): Record<string, any> {
  return Object.fromEntries(
    Object.entries(object(source) ? source : {}).filter(([key, value]) =>
      (Object.hasOwn(checks, key) ? checks[key] : plain)(value),
    ),
  );
}

const timeOff: Check = (v) =>
  object(v) &&
  day(v.from) &&
  day(v.to) &&
  flag(v.ill) &&
  number(0, 100)(v.weeks) &&
  list((ride) => map(plain)(ride) && day(ride.day) && text()(ride.id), 200)(v.dropped) &&
  Object.values(v).every((field) => plain(field) || field === v.dropped);

/** A planned run or swim (sports.mjs). */
const session: Check = (v) =>
  map(plain)(v) && day(v.day) && text(60)(v.workout) && /^(run|swim)\./.test(v.workout) && moment(v.plan) &&
  number(0, 200)(v.week) && [v.on, v.was].every((d) => d === undefined || day(d)) &&
  [v.by, v.not, v.pick, v.wasId, v.phase, v.weekRole].every((t) => t === undefined || text()(t)) &&
  [v.part, v.seconds, v.meters, v.tss, v.took, v.went].every((n) => n === undefined || number(0)(n));

/** An entry in the log book of the space game (space/rules.mjs). */
const entry: Check = (v) => {
  if (!object(v)) return false;
  const { at, week = "2000-01-01", place = null, paid = {}, ...rest } = v;
  const { cargo = 0, ...stores } = object(paid) ? paid : { cargo: null };
  // The best machines of the outposts cost trillions.
  return (
    moment(at) && day(week) && optional(text(40))(place) && number(0, 1e30)(cargo) && map(number(0))(stores) &&
    map((n) => number(0)(n) || flag(n))(rest)
  );
};

const readers: Record<string, (value: any) => unknown> = {
  profile: (v) =>
    pick(v, {
      name: (n) => text(80)(n) && n.trim() !== "",
      riderType: text(100),
      ftp: number(50, 600),
      weightKg: number(20, 300),
      maxHr: number(90, 240),
      restingHr: number(25, 160),
      lthr: number(60, 240),
      wPrime: number(1, 200000),
      workoutNames: map(text(48), /^aero-[a-z0-9-]{1,80}$/),
      ftpToMapRatio: number(0.5, 1),
      cueVolume: number(0, 100),
      smoothing: number(0, 60),
      experience: text(40),
      motionSignal: text(40),
      progressionLevels: map(number(0, 20)),
      levelsFtp: number(50, 600),
      levelRules: number(0, 1000),
      levelsDay: day, // Of the last ride that counted for the levels
      ftpKept: day, // When the rider last kept their FTP (ftp.mjs)
      notPlanned: text(2000), // Rides that the rider took off the plan (useOutside.js)
      runPace: number(120, 900), // At threshold: seconds a km, and 100 m
      swimPace: number(40, 400),
      runRace: (v) => /^(5k|10k|half|marathon)$/.test(v), // The race that the pace comes from (paces.mjs)
      sport: text(10), // "ride", "run" or "tri": what a new plan starts with
      look: text(200), // The paint of the ship (space/paint.mjs)
      saved: flag,
      imperial: flag,
      audioCues: flag,
      autoStart: flag,
      autoResume: flag,
      autoUploadIntervals: flag,
      sendPlan: flag, // To the calendar of Intervals.icu (useIcuPlan.js)
      mastersMode: flag,
      useSpace: flag,
      fullCatalog: flag,
    }),
  favorites: (v) => (list(text(), 20000)(v) ? v : undefined),
  plans: (v) => (map(optional(text()), DAY)(v) ? v : undefined),
  planMeta(v) {
    const { config, phases, dayMeta, ...rest } = object(v) ? v : ({} as any);
    if (!object(config) || !map(plain)(phases)) return undefined;
    if (!map(map(plain), DAY)(dayMeta)) return undefined;
    const days = list(number(0, 6), 7);
    return {
      // The rider's levels that the plan counts on, and since when. And its time off, with
      // the rides that it took out (timeoff.mjs).
      ...pick(rest, { levels: map(number(0, 20)), levelsFrom: map(day), timeOff }),
      phases,
      dayMeta,
      config: pick(config, {
        disciplineId: text(40),
        baseStyle: text(40),
        dayMinutes: map(number(0, 600), /^[0-6]$/),
        rideDays: days, // Instead of dayMinutes in a plan by weekly time
        weeklyHours: number(0, 40),
        totalWeeks: number(0, 200), // Time off makes a plan longer.
        eventDate: text(10),
        firstWorkoutDay: number(0, 6), // This and restDays are from older plans.
        longRideDays: days,
        longFrom: number(0, 1440),
        restDays: days,
        runDays: days,
        runHours: number(0, 40),
        runNow: number(0, 40),
        runLevel: number(0, 2), // How much the runner ran when the plan began (volume.mjs)
        longRunDay: number(0, 6),
        swimDays: days,
        swimHours: number(0, 40),
        swimNow: number(0, 40),
      }),
    };
  },
  space: (v) =>
    object(v)
      ? Object.fromEntries(Object.entries(v).filter(([id, value]) => /^[\x21-\x7e]{1,200}$/.test(id) && entry(value)))
      : undefined,
  sessions: (v) =>
    object(v)
      ? Object.fromEntries(Object.entries(v).filter(([id, value]) => /^[\w.-]{1,80}$/.test(id) && session(value)))
      : undefined,
  // trainer.ts checks these again before it uses them.
  route: (v) => (map(plain)(v) ? v : undefined),
  controls: (v) =>
    object(v) && object(v.workoutMap)
      ? { workoutMap: loadControls({ workoutMap: v.workoutMap }).workoutMap }
      : undefined,
};

export function readSettings(source: any): Record<string, any> {
  const result: Record<string, any> = {};
  for (const key of SETTINGS) {
    // null is a setting too: a calendar without a training plan, for example.
    const value = source[key] === null ? null : readers[key](source[key]);
    if (value !== undefined) result[key] = value;
  }
  return result;
}

/** An activity in the history: its id, its day and when it began come first (past.mjs). */
const activity: Check = (row) =>
  Array.isArray(row) && row.length >= 3 && row.length <= 40 && row.slice(0, 3).every(text(60)) && day(row[1]) && !Number.isNaN(Date.parse(row[2])) && row.every(plain);

/** Not rides: the unfinished one, and the desktop's imported workouts (storage.py). */
const HELD = ["pending", "custom"];
const sample: Check = (row) =>
  Array.isArray(row) &&
  row.length >= 4 &&
  row.length <= 20 &&
  moment(row[0]) &&
  row.slice(1, 7).every(amount) &&
  (row[7] == null || object(row[7]));

/** The summary of a ride. */
function readLog(source: any): Record<string, any> | null {
  const log = pick(source, {
    start: moment,
    dateLabel: day,
    seconds: number(0),
    ...Object.fromEntries(
      ["tss", "avgWatts", "ifVal", "rpe", "ftp", "minIntensityPct", "ergBailoutCount",
        "decouplingPct", "rampMapWatts", "rampCalculatedFtp", "level"].map((key) => [key, amount]),
    ),
  });
  const { id, name } = log;
  if (!text(100)(id) || !/^[\w-]+$/.test(id) || HELD.includes(id)) return null;
  if (typeof name !== "string") return null;
  return ["start", "dateLabel", "seconds"].every((key) => log[key] != null) ? log : null;
}

export function readRide(source: any): Ride | null {
  if (!object(source) || !object(source.data)) return null;
  const { id, updated } = source;
  const { samples, workout } = source.data;
  const log = readLog(source.data.log);
  if (!log || log.id !== id || !number(0, 1e18)(updated)) return null;
  if (!list(sample, 500000)(samples) || !samples.length) return null;
  return { id, updated, data: { samples, workout: object(workout) ? workout : null, log } };
}

const block: Check = (v) =>
  Array.isArray(v) &&
  v.length === 4 &&
  text()(v[0]) &&
  Number.isInteger(v[1]) &&
  number(1, 43200)(v[1]) &&
  number(0.01, 400)(v[2]) &&
  optional(text())(v[3]);

export function readWorkout(v: any): Workout | null {
  if (!object(v) || !/^Local:[0-9a-f]{32}$/.test(v.id) || v.source !== "Local") return null;
  const { id, source, name, description, blocks } = v;
  if (!text()(name) || !text(5000)(description)) return null;
  if (!list(block, 1500)(blocks) || !blocks.length) return null;
  if (blocks.reduce((sum: number, b: any) => sum + b[1], 0) > 43200) return null;
  return { id, source, name, description, blocks };
}

/** An item of the account (shared/account.ts), by "kind/id". Undefined if this Aero
 * can't use it, for example from a newer version. */
export function readItem(key: string, value: any): unknown {
  if (value === null) return null;
  const at = key.indexOf("/");
  const id = key.slice(at + 1);
  const mine = (row: { id?: string } | null) => (row?.id === id ? row : undefined);
  switch (key.slice(0, at)) {
    case "profile": {
      const fields = readers.profile(value) as object;
      return Object.keys(fields).length ? fields : undefined;
    }
    case "favorite":
      return value === true && text()(id) ? true : undefined;
    case "plan": {
      const plan = readers.planMeta(object(value) && { ...value, dayMeta: {} });
      if (!plan) return undefined;
      const { dayMeta, ...rest } = plan as Record<string, unknown>;
      return rest;
    }
    case "day": {
      if (!day(id) || !object(value)) return undefined;
      const { workout = null, meta, plan } = value;
      if (!optional(text())(workout)) return undefined;
      if (meta === undefined) return { workout };
      return map(plain)(meta) && number(0, 1e15)(plan) ? { workout, meta, plan } : undefined;
    }
    case "session":
    case "own":
      return (readers.sessions({ [id]: value }) as Record<string, unknown>)[id];
    case "workout":
      return mine(readWorkout(value));
    case "ride":
      return mine(readLog(value));
    case "past": {
      const rows = object(value) && Array.isArray(value.rows) ? value.rows.filter(activity).slice(0, 2000) : [];
      return /^\d{4}-\d\d$/.test(id) && rows.length ? { rows } : undefined;
    }
    case "space":
      return (readers.space({ [id]: value }) as Record<string, unknown>)[id];
  }
  return undefined;
}
