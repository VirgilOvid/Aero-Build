// Runs and swims without a plan: what the Library has of each sport, and the run that Today
// suggests. sports.mjs makes the workout from its id.
import { hardRun, partsOf, sportOf, swim } from "./sports.mjs";

/** From easy to hard: the kind, and the least and the most minutes */
const KINDS = {
  run: [
    ["easy", 20, 120],
    ["long", 45, 180],
    ["strides", 25, 90],
    ["hills", 30, 90],
    ["steady", 40, 120],
    ["finish", 60, 180],
    ["marathon", 50, 150],
    ["progression", 45, 90],
    ["tempo", 35, 90],
    ["half", 35, 120],
    ["threshold", 30, 90],
    ["ten", 30, 90],
    ["five", 30, 75],
    ["ladder", 35, 75],
    ["fast", 30, 75],
  ],
  swim: [
    ["easy", 20, 60],
    ["endurance", 20, 90],
    ["threshold", 20, 75],
    ["speed", 20, 60],
  ],
};
/** The ones that Today has to choose from */
export const RUNS_TODAY = [
  ["easy", "Easy"],
  ["long", "Long"],
  ["hills", "Hills"],
  ["tempo", "Tempo"],
  ["threshold", "Threshold"],
  ["fast", "Fast"],
];
export const MINUTES_TODAY = [30, 45, 60, 75, 90];

const between = (n, least, most) => Math.max(least, Math.min(most, n));
const five = (n) => Math.round(n / 5) * 5;
const limits = (sport, kind) => KINDS[sport].find(([name]) => name === kind) ?? [kind, 20, 180];

/** The shortest run of this kind */
export const leastOf = (kind) => limits("run", kind)[1];

/** The length of this kind until the athlete says: for an easy and a long run from the
 * longest one of the last weeks. `recent` is from recentSport(), if that is known. */
function usual(sport, kind, recent) {
  const [, least, most] = limits(sport, kind);
  const longest = recent?.longest || 75;
  const minutes = kind === "long" || kind === "finish" ? longest : sport === "run" && kind === "easy" ? between(longest * 0.6, 30, 60) : sport === "run" ? 45 : 30;
  return between(five(minutes), least, Math.min(most, 150));
}

/** The id of a workout for sportWorkout(). Its sets fit the week of the athlete, as in a plan. */
export function offerId(sport, kind, { minutes, recent, paces = {} } = {}) {
  const [, least, most] = limits(sport, kind);
  const time = between(five(minutes ?? usual(sport, kind, recent)), least, most);
  if (sport === "swim") return swim(kind, time, paces);
  if (kind === "easy" || kind === "long") return `run.${kind}.${time}`;
  if (kind === "strides" || kind === "hills") return `run.${kind}.${time}.${kind === "hills" ? 6 : 4}`;
  return hardRun(kind, time, Math.max(recent?.minutes ?? 0, time * 3), 1);
}
/** All of a sport, from easy to hard */
export const offersOf = (sport, options) => KINDS[sport].map(([kind]) => offerId(sport, kind, options));

/** The same workout, five minutes shorter or longer, or null at the end */
export function otherLength(id, way, options) {
  const { sport, kind, minutes } = partsOf(id);
  const [, least, most] = limits(sport, kind);
  const next = minutes + 5 * way;
  return next < least || next > most ? null : offerId(sport, kind, { ...options, minutes: next });
}

/** A run or a swim that the athlete put on a day. It has the fields of one from a plan. */
export const ownSession = (day, workout, now = Date.now()) => ({ day, workout, plan: now, week: 0, own: true });

/** One more on that day. It takes the place of one that the athlete had chosen for the same
 * sport and hasn't done. */
export function addOwn(sessions, day, workout, now = Date.now()) {
  const sport = sportOf({ workout });
  const rest = Object.entries(sessions).filter(([, s]) => !(s.own && !s.done && !s.by && !s.gone && s.day === day && sportOf(s) === sport));
  const id = "own." + now.toString(36);
  return { id, sessions: { ...Object.fromEntries(rest), [id]: ownSession(day, workout, now) } };
}
