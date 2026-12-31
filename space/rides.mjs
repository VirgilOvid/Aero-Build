import { dayKey } from "../training.mjs";

// What the log book says about a ride. Until 0.5.3 an entry had no time on the bike: then
// only the planned rides of a week paid crystal, 70 for all of them together.
const WEEK = 70;

/** Whether it was finished. Those rides fill the week, earn patches and help the crew. */
export const finished = (ride) => (ride.sec === undefined ? ride.crystal > 0 : ride.done === true);
export const hoursOf = (ride) => (ride.sec === undefined ? ride.fuel / 120 + ride.alloy / 180 : ride.sec / 3600);
/** The part of the rider's own week that it was. More than the week has adds up too. */
export const share = (ride) => (ride.of ? ride.sec / 60 / ride.of : ride.crystal ? 1 / Math.round(WEEK / ride.crystal) : 0);
/** What the ship did on that ride (refits.mjs): in the entry, each one is a number of its own. */
export const bonus = (ride, name) => ride["plus_" + name] ?? 0;
/** The same as a factor: 1.3 for 30% more. */
export const plus = (ride, name) => 1 + bonus(ride, name) / 100;

/** Those that another app recorded have their sport (others.mjs). */
export const isOther = (ride) => ride.sport !== undefined;
const NAMES = ["Ride", "Run", "Swim", "Workout"];
/** The rides in Aero, and what else is in the log book, as if they were rides too. The newest
 * goes first. */
export function withOthers(book, logs) {
  const known = new Set(logs.map((log) => log.id));
  const others = Object.entries(book).flatMap(([key, ride]) => {
    const id = key.slice(5);
    if (!key.startsWith("ride-") || !isOther(ride) || known.has(id)) return [];
    const start = ride.at - ride.sec * 1000;
    return [{ id, start, seconds: ride.sec, dateLabel: dayKey(0, start), name: NAMES[ride.sport] ?? "Workout" }];
  });
  return others.length ? [...logs, ...others].sort((a, b) => b.start - a.start) : logs;
}
