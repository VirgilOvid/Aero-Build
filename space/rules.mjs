// The rules of the space game. Nothing here knows about screens or storage.
//
// Everything that happens is one entry in a log book: a ride that was paid, a full
// week, a supply crate, a stop that was reached, a star that was chosen, a part that was
// built or upgraded, a project, an expedition that was flown. Entries are only ever added, and
// what the rider has is their sum. So two devices can both add some while they are offline,
// and nothing is lost or counted twice.
//
// Time on the bike is what counts. Every minute pays the same, easy or hard, planned or not,
// so riding more always pays more and riding harder doesn't. docs/space-game.md has more.
import { dayKey } from "../training.mjs";
import { EXPEDITIONS, LEAST, NEEDED, WEEKS } from "./expeditions.mjs";
import { BUILDINGS, cost, PLACES, sizePay } from "./outposts.mjs";
import { gain, payable, projects } from "./projects.mjs";
import { fleet, flight as fly, gearCost, gearId, helps, mirrored, nameOf, refitCost, refitId, satellites, speed, STEPS, TOP } from "./refits.mjs";
import { finished, hoursOf, isOther, plus, share } from "./rides.mjs";
import { LENGTHS, STARS } from "./stars.mjs";
import { help, supplies, works } from "./works.mjs";

const DAY = 86400000;

export const RESOURCES = ["fuel", "alloy", "crystal"];

/** In the order in which they are drawn: part 0 is bit 1 of a ship's picture. `perk` says
 * what a part does, and `up` writes its numbers. */
const VOYAGE = 3;
export const PARTS = [
  { id: "engine", name: "Engine", perk: (up, beyond) => (beyond ? `Voyages go ${up(VOYAGE)}% faster` : `Fly ${up(10)}% further per workout`) },
  { id: "tanks", name: "Tanks", perk: (up) => `${up(10)}% more fuel from training` },
  { id: "power", name: "Power", perk: (up) => `${up(10)}% more alloy from training` },
  { id: "habitat", name: "Habitat", perk: (up) => `${up(15)}% bigger bonus for full weeks` },
  { id: "shield", name: "Shield", perk: (up) => `Miss one workout, keep ${up(25)}% of the bonus` },
  { id: "comms", name: "Comms", perk: (up) => `${up(CRATE.alloy)} alloy and ${up(CRATE.crystal)} crystal every week with a workout` },
];

/** A part starts at level 1. When its ship has all six, it can go up to level 5, and
 * looks different every time (art/levels.py). `alloy` is what a level costs, as a part of
 * the part's own price. A little crystal comes with it. */
export const LEVELS = [
  { name: "New", alloy: 1 },
  { name: "Light trim", alloy: 1.5 },
  { name: "Carbon", alloy: 2.5 },
  { name: "Gold", alloy: 3.5 },
  { name: "Black gold", alloy: 6.5 },
];
const SHARE = 0.15;
/** How many new parts a part of this level is worth. */
const worth = (level) => (level ? 1 + 0.2 * (level - 1) : 0);
/** What a part does at a level, or what changes from there to the `next` one. `beyond`
 * is after Alpha Centauri. */
export const perk = (part, level, next, beyond) =>
  PARTS[part].perk((n) => [level, next].filter(Boolean).map((l) => +(n * worth(l)).toFixed(n < 5 ? 1 : 0)).join(" → "), beyond);

/** What the parts of the first ship cost, as [alloy, crystal]. */
const PRICES = [
  [100, 90],
  [80, 60],
  [90, 50],
  [110, 70],
  [130, 60],
  [70, 70],
];
export const SHIPS = [
  { id: "plane", name: "Spaceplane", times: 1, parts: ["Wing boosters", "Wing tanks", "Solar wings", "Open cargo bay", "Heat shield", "Long-range dish"] },
  { id: "rocket", name: "Heavy rocket", times: 2.2, parts: ["Strap-on boosters", "Tank ring", "Solar wings", "Wide crew deck", "Dust shield", "Long-range dish"] },
  { id: "hauler", name: "Cargo hauler", times: 3.4, parts: ["Quad drive", "Side tanks", "Solar wings", "Crew cabins", "Front plate", "Dish and beacon"] },
  { id: "ring", name: "Ring ship", times: 4.6, parts: ["Fusion drive", "Six-pack tanks", "Solar cross", "Second ring", "Dust shield", "Long-range dish"] },
];
/** What a level of a part costs. Level 1 is the part itself. `off` is the part of the alloy
 * that the workshop on the Moon saves. */
export const price = (ship, part, level = 1, off = 0) => {
  const round = (n, to) => Math.round(n / to) * to;
  const [alloy, crystal] = PRICES[part].map((n) => round(n * SHIPS[ship].times, 10));
  if (level === 1) return { fuel: 0, alloy: Math.round(alloy * (1 - off)), crystal };
  const more = round(alloy * LEVELS[level - 1].alloy, 10);
  return { fuel: 0, alloy: Math.round(more * (1 - off)), crystal: round(more * SHARE, 5) };
};

/** How far each stop is from Earth, and what waits there. */
export const STOPS = [
  { id: "earth", name: "Earth", at: 0 },
  { id: "moon", name: "Moon", at: 300, alloy: 40, crystal: 20 },
  { id: "mars", name: "Mars", at: 3000, alloy: 80, crystal: 40 },
  { id: "belt", name: "Asteroid belt", at: 7000, alloy: 120, crystal: 60 },
  { id: "jupiter", name: "Jupiter", at: 13000, alloy: 160, crystal: 80 },
  { id: "saturn", name: "Saturn", at: 21000, alloy: 200, crystal: 100 },
  { id: "uranus", name: "Uranus", at: 26000, alloy: 100, crystal: 40 },
  { id: "neptune", name: "Neptune", at: 31000, alloy: 240, crystal: 120 },
  { id: "pluto", name: "Pluto", at: 34000, alloy: 100, crystal: 40 },
  { id: "voyager", name: "Voyager 1", at: 37000, alloy: 100, crystal: 40 },
  { id: "oort", name: "Oort cloud", at: 40000, alloy: 100, crystal: 40 },
  { id: "centauri", name: "Alpha Centauri", at: 43000, alloy: 0, crystal: 0 },
];

/** A ride's fuel burns evenly over a week, so the ship keeps flying on rest days. */
export const BURN = 7 * DAY;
/** Rides from the two weeks before the first launch are on board already. */
export const HEAD_START = 13;

/** What an hour on the bike pays. Power makes no difference. */
export const HOUR = { fuel: 90, alloy: 45, crystal: 15 };
/** The part that makes it more. No part makes more crystal. */
const PAID_BY = { fuel: 1, alloy: 2, crystal: -1 };
/** After so many seconds without pedaling or rolling, the bike stands still. */
const STILL = 60;
/** Without a plan, three finished workouts are a full week. */
const USUAL = 3;
/** For a week that is full. */
const WEEK = { fuel: 150, alloy: 40, crystal: 50 };
const CRATE = { alloy: 15, crystal: 5 };
/** The hours of a week, for a rider whose plan or last weeks have fewer. */
const LEAST_HOURS = 3;

/** Counts the seconds on the bike, from the rows of a recording: time, power, heart rate,
 * cadence and speed. A ride without power counts too. Coasting does, but not a bike that
 * stands still. */
export function rideMeter() {
  let seconds = 0;
  let still = 0;
  return {
    seconds: () => seconds,
    add([, watts, , cadence, speed]) {
      still = watts > 0 || cadence > 0 || speed > 1 || watts == null ? 0 : still + 1;
      if (still <= STILL) seconds++;
    },
  };
}
/** The same for a whole recording, with one row per second. */
export function rideTime(samples) {
  const meter = rideMeter();
  for (const row of samples) meter.add(row);
  return meter.seconds();
}

/** The Monday of the week with this day. */
export function weekStart(day) {
  const date = new Date(day + "T12:00:00");
  return dayKey(-((date.getDay() + 6) % 7), date.getTime());
}
const later = (day, days) => dayKey(days, new Date(day + "T12:00:00").getTime());

/** Entries never change, so each one is read once. */
const named = new WeakMap();
export function entries(book, kind) {
  const start = kind + "-";
  const list = [];
  for (const key in book) {
    if (!key.startsWith(start)) continue;
    const id = key.slice(start.length);
    let entry = named.get(book[key]);
    if (entry?.id !== id) named.set(book[key], (entry = { ...book[key], id }));
    list.push(entry);
  }
  return list;
}

const PART_IDS = SHIPS.map((ship) =>
  PARTS.map((part) => LEVELS.map((_, i) => (i ? `up${i + 1}-` : "part-") + `${ship.id}-${part.id}`)),
);
const partId = (ship, part, level) => PART_IDS[ship][part][level - 1];
/** The level of a part: 0 until it's built. Nothing is lost if one entry is late. */
const levelOf = (book, ship, part) =>
  book[partId(ship, part, 1)] ? LEVELS.filter((_, i) => book[partId(ship, part, i + 1)]).length : 0;
/** What this part was worth at a moment on all ships together, in new ones. */
function power(book, part, when) {
  let sum = 0;
  for (const parts of PART_IDS) {
    const levels = parts[part] ?? [];
    if (book[levels[0]]?.at <= when) sum += worth(levels.filter((id) => book[id]?.at <= when).length);
  }
  return sum;
}
/** How many times more a ride pays of something: its part on each ship, and the ring station. */
const better = (book, name, when) => 1 + 0.1 * power(book, PAID_BY[name], when) + gain(book, "station", when) / 100;
/** How much further a ride flies the ship: the engines, and the fuel scoop at Jupiter. */
const reach = (book, when) => 1 + 0.1 * power(book, 0, when) + help(book, "jupiter", when) / 100;

/** The minutes of the rider's own week: those of the plan, or else a usual week of the last
 * four. So a voyage takes everybody about as long, and riding more gets there sooner. A
 * week with little in it is no full one, unless the whole plan is that short. */
function weekMinutes(book, monday, plans, planMeta, minutesOf) {
  const { byPlan } = weekGoal(monday, plans, planMeta);
  const { dayMinutes, weeklyHours } = planMeta?.config ?? {};
  if (byPlan) {
    const planned = Array.from({ length: 7 }, (_, i) => asked(later(monday, i), plans, planMeta, minutesOf)).flat();
    const whole = dayMinutes ? Object.values(dayMinutes).reduce((sum, n) => sum + (n || 0), 0) : 60 * (weeklyHours ?? 0);
    return Math.max(planned.reduce((sum, minutes) => sum + minutes, 0), Math.min(60 * LEAST_HOURS, whole || Infinity));
  }
  const before = new Map();
  for (const ride of entries(book, "ride"))
    if (ride.week < monday && ride.week >= later(monday, -28)) before.set(ride.week, (before.get(ride.week) ?? 0) + 60 * hoursOf(ride));
  return Math.max(60 * LEAST_HOURS, [...before.values()].reduce((sum, n) => sum + n, 0) / (before.size || 1));
}

/** The minutes of what is planned on a day: the ride, and the runs and swims (withRuns). */
const asked = (day, plans, planMeta, minutesOf = () => 60) => [
  ...(plans?.[day] ? [minutesOf(plans[day])] : []),
  ...(planMeta?.sports?.[day] ?? []),
];

/** The workouts that a week asks for. Only a training plan can ask for more or fewer. */
export function weekGoal(monday, plans, planMeta) {
  const days = Array.from({ length: 7 }, (_, i) => later(monday, i));
  const planned = days.filter((day) => plans?.[day]);
  const byPlan = planned.some((day) => planMeta?.dayMeta?.[day]) || days.some((day) => planMeta?.sports?.[day]);
  return {
    goal: byPlan ? days.flatMap((day) => asked(day, plans, planMeta)).length : USUAL,
    byPlan,
    easy: byPlan && (planned.some((day) => planMeta.dayMeta?.[day]?.weekRole === "Deload") || days.some((day) => planMeta.easyDays?.includes(day))),
  };
}

/** No training plan is shorter (planner.mjs). */
const PLAN_WEEKS = 4;
/** The training plan, once it's over and the rider did three of every four rides. Days
 * from before the game don't count. A ride on another day of its week does. */
function planDone(book, plans, planMeta, today, from) {
  const sports = Object.entries(planMeta?.sports ?? {}).flatMap(([day, list]) => list.map(() => day));
  const all = [...Object.keys(planMeta?.dayMeta ?? {}).filter((day) => plans?.[day]), ...sports]
    .filter((day) => day >= (planMeta.config?.startDate ?? ""))
    .sort();
  const last = all.at(-1);
  if (!last || last > today || new Set(all.map(weekStart)).size < PLAN_WEEKS) return null;
  const days = all.filter((day) => day >= from);
  const rides = entries(book, "ride").filter(finished);
  const weeks = [...new Set(days.map(weekStart))].map((week) => {
    const done = rides.filter((ride) => ride.week === week);
    const planned = days.filter((day) => weekStart(day) === week).length;
    return { done: Math.min(planned, done.length), at: Math.max(0, ...done.map((ride) => ride.at)) };
  });
  const done = weeks.reduce((sum, week) => sum + week.done, 0);
  const at = Math.max(0, ...weeks.map((week) => week.at));
  // On its last day it's over with the last ride.
  if (last === today && dayKey(0, at) !== today) return null;
  return done && done >= 0.75 * days.length ? { last, at, rides: done } : null;
}

/** The Mondays of an expedition, from its month like "2027-01". */
function mondays(month) {
  const first = month + "-0" + ((8 - new Date(month + "-01T12:00:00").getDay()) % 7 + 1);
  return Array.from({ length: WEEKS }, (_, i) => later(first, 7 * i));
}
/** How an expedition is going: every finished ride counts, so one beyond the plan makes up
 * for one that was missed. Length and power change nothing. A week of holidays in the
 * middle of a training plan asks for nothing. */
function flight(book, month, plans, planMeta, today) {
  const weeks = mondays(month);
  const planned = [...Object.keys(planMeta?.dayMeta ?? {}).filter((day) => plans?.[day]), ...Object.keys(planMeta?.sports ?? {})];
  const away = (monday) => planned.some((day) => day < monday) && planned.some((day) => day >= later(monday, 7));
  const rides = entries(book, "ride")
    .filter((ride) => finished(ride) && weeks.includes(ride.week))
    .sort((a, b) => a.at - b.at);
  let asked = 0;
  let ofPlan = false;
  for (const monday of weeks) {
    const { goal, byPlan } = weekGoal(monday, plans, planMeta);
    ofPlan ||= byPlan;
    asked += !byPlan && away(monday) ? 0 : goal;
  }
  const end = later(weeks[0], 7 * WEEKS);
  // One ride a day could still do it.
  const open = Array.from({ length: 7 * WEEKS }, (_, i) => later(weeks[0], i)).filter((day) => day >= today && day < end).length;
  const goal = Math.max(LEAST, Math.ceil(NEEDED * asked));
  return {
    ...EXPEDITIONS[+month.slice(5) - 1],
    month,
    byPlan: ofPlan,
    from: weeks[0],
    /** The day after its last one. */
    to: end,
    goal,
    done: Math.min(goal, rides.length),
    /** Whether the rides that are left can still reach the goal. */
    open: asked > 0 && rides.length + open >= goal,
    /** When the ride that reached the goal ended, or null. */
    at: rides[goal - 1]?.at ?? null,
  };
}
const monthOf = (monday) => (+monday.slice(8) <= 7 * WEEKS ? monday.slice(0, 7) : null);
const nextMonth = (month) => dayKey(0, new Date(month + "-01T12:00:00").setMonth(+month.slice(5))).slice(0, 7);

/** The expedition for the rider's screens: the current one, also when its patch is earned
 * already, or the next one. One that can't be reached anymore makes way for the next. */
export function expedition(book, plans, planMeta, today) {
  const month = monthOf(weekStart(today));
  const now = month && flight(book, month, plans, planMeta, today);
  if (now && (now.open || book["expedition-" + month])) return { ...now, on: true, earned: !!book["expedition-" + month] };
  const next = flight(book, nextMonth(month ?? weekStart(today).slice(0, 7)), plans, planMeta, today);
  return { ...next, on: false, earned: false };
}
/** All twelve, with when the rider earned each patch, one time for every year. */
export const expeditions = (book) =>
  EXPEDITIONS.map((one, i) => ({
    ...one,
    times: entries(book, "expedition")
      .filter(({ id }) => +id.slice(5) === i + 1)
      .map(({ at }) => at)
      .sort((a, b) => a - b),
  }));

/** Finished means nearly all of the workout. A test ends when the rider can't go on, so
 * it has no minutes to reach. */
export const isFinished = (seconds, minutes) => seconds >= 0.9 * minutes * 60;

/** The entry of a rider who has seen the guide (Guide.jsx). It pays nothing. */
export const GUIDE = "guide-seen";

/** The day on which the game counts from. Two devices can each have started it. */
export const firstDay = (book) => entries(book, "start").map((s) => s.id).sort()[0] ?? null;

/** Whether a ride is in the book as another one: Aero and a watch recorded it, or two apps
 * have it. Rides in Aero are only compared with those from elsewhere. */
function twice(ride, others) {
  const end = ride.start + ride.seconds * 1000;
  return others.some((other) => {
    // What the rider checked off has no time of day.
    if (other.id.startsWith("hand-") || (!isOther(other) && ride.sport === undefined)) return false;
    const time = hoursOf(other) * 3600000;
    return Math.min(end, other.at) - Math.max(ride.start, other.at - time) > 0.5 * Math.min(ride.seconds * 1000, time);
  });
}

/** The entries that are missing from the book. `rides` are all rides, each with its day,
 * start, seconds, minutes of its workout and time on the bike (rideTime). Those from
 * elsewhere (others.mjs) have their sport too. Paid entries never
 * change, and a part only counts from when it was built, so a plan or an upgrade from
 * today has no effect on last week. `minutesOf` knows how long a planned workout is. */
export function settle(book, { rides, plans, planMeta, minutesOf = () => 60, now = Date.now(), today = dayKey(0, now) }) {
  const added = {};
  const all = { ...book };
  const add = (id, entry) => {
    if (all[id]) return;
    all[id] = added[id] = entry;
  };

  if (!firstDay(book)) add("start-" + later(today, -HEAD_START), { at: now });
  const from = firstDay(all);

  // Of a ride that a watch recorded too, the one in Aero knows its workout.
  const own = rides.filter((r) => !isOther(r)).map((r) => ({ id: r.id, at: r.start + r.seconds * 1000, sec: r.time }));
  const waiting = rides.filter((r) => r.day >= from).sort((a, b) => a.start - b.start);
  for (const ride of waiting) {
    if (all["ride-" + ride.id] || !(ride.time >= 0)) continue;
    if (!ride.id.startsWith("hand-") && twice(ride, [...entries(all, "ride"), ...(isOther(ride) ? own : [])])) continue;
    const week = weekStart(ride.day);
    const end = ride.start + ride.seconds * 1000;
    const hours = ride.time / 3600;
    const of = Math.round(0.95 * weekMinutes(all, week, plans, planMeta, minutesOf));
    // The ship that flies has a job of its own (refits.mjs).
    const { ship, plus, pay: times } = fly(all, { start: ride.start, hours, part: ride.time / 60 / of, week });
    const pay = (name) => Math.round(HOUR[name] * hours * better(all, name, end) * (name === "crystal" ? 1 : times[name]));
    const fuel = pay("fuel");
    add("ride-" + ride.id, {
      at: end,
      week,
      sec: Math.round(ride.time),
      /** The minutes of a full week. A few less than planned are enough. */
      of,
      ...(isFinished(ride.seconds, ride.minutes) && { done: true }),
      fuel,
      alloy: pay("alloy"),
      crystal: pay("crystal") + Math.round(times.crystal),
      far: Math.round(fuel * reach(all, end) * (1 + (plus.way ?? 0) / 100)),
      ...(ride.crew >= 0 && { crew: ride.crew }),
      ship,
      ...Object.fromEntries(Object.entries(plus).map(([name, n]) => ["plus_" + name, n])),
      ...(ride.sport >= 0 && { sport: ride.sport }),
    });
  }

  const weeks = new Map();
  for (const ride of entries(all, "ride")) {
    const week = weeks.get(ride.week) ?? { done: 0, last: 0 };
    week.done += finished(ride) ? 1 : 0;
    week.last = Math.max(week.last, ride.at);
    weeks.set(ride.week, week);
  }
  for (const [monday, { done, last }] of weeks) {
    if (all["crate-" + monday] && all["week-" + monday]) continue;
    const end = new Date(later(monday, 7) + "T00:00:00").getTime();
    if (!all["crate-" + monday]) {
      const radio = power(all, 5, end);
      const sent = supplies(all, end);
      const [oort, relay] = [help(all, "oort", end), help(all, "voyager", end) + mirrored(all, end)];
      if (radio || sent || oort || relay) {
        add("crate-" + monday, { at: last, alloy: Math.round(CRATE.alloy * radio) + oort, crystal: Math.round(CRATE.crystal * radio) + sent + relay });
      }
    }
    if (all["week-" + monday]) continue;
    const { goal, easy } = weekGoal(monday, plans, planMeta);
    const over = later(monday, 7) <= today;
    // Whoever is ill misses a ride, and the shield helps. Not before the week is over.
    // What is more than one ride's worth helps with a second one.
    const kept = over && done ? 0.25 * power(all, 4, end) - (goal - done - 1) : 0;
    const full = done >= goal;
    const share = full ? 1 : Math.min(1, kept);
    if (share < 0.01) continue;
    const pay = (n) => Math.round(n * share * (1 + 0.15 * power(all, 3, end)) * (1 + helps(all, "theater", end) / 100));
    const fuel = pay(WEEK.fuel);
    add("week-" + monday, {
      at: last,
      fuel,
      alloy: pay(WEEK.alloy),
      crystal: pay(WEEK.crystal),
      far: Math.round(fuel * reach(all, end)),
      ...(full && { full: true }),
      ...(full && easy && { easy: true }),
    });
  }

  const plan = planDone(all, plans, planMeta, today, from);
  if (plan) add("plan-" + plan.last, { at: plan.at, rides: plan.rides });

  for (const month of new Set([...weeks.keys()].map(monthOf))) {
    // Two weeks later, a new plan may have replaced the one that those weeks had.
    if (!month || all["expedition-" + month] || today > later(mondays(month)[0], 7 * WEEKS + 14)) continue;
    const { at } = flight(all, month, plans, planMeta, today);
    if (at) add("expedition-" + month, { at });
  }

  for (const stop of STOPS.slice(1)) {
    if (all["stop-" + stop.id]) continue;
    const at = arrival(burns(all), stop.at, now);
    if (!at) break;
    add("stop-" + stop.id, { at, alloy: stop.alloy, crystal: stop.crystal });
  }
  for (const star of voyages(all)?.due ?? []) add("stop-" + star.id, { at: star.due, alloy: star.alloy, crystal: star.crystal });
  for (const { id, level, due } of projects(all, now)?.due ?? []) {
    const alloy = helps(all, "prefab", due);
    add(`built-${id}-${level}`, { at: due, ...(alloy && { alloy }) });
  }
  if (all["stop-centauri"])
    for (const { id, sizes, weeks } of works(all, now)?.colonies ?? [])
      for (const [size, at] of sizes.entries()) if (size) add(`size-${id}-${size}`, { at, ...sizePay(size, weeks, 1 + helps(all, "cradle", at) / 100) });
  return added;
}

const burns = (book) => [...entries(book, "ride"), ...entries(book, "week")].filter((e) => e.far);
const burnt = (entry, now) => Math.min(1, Math.max(0, (now - entry.at) / BURN));

/** How far the ship is at a moment. */
export const distance = (book, now, fires = burns(book)) => fires.reduce((sum, e) => sum + e.far * burnt(e, now), 0);

/** When the ship is that far with what it has on board now, or null. */
function arrival(fires, at, now = Infinity) {
  // The speed only changes when a fire starts or ends.
  const changes = fires
    .flatMap((e) => [[e.at, e.far / BURN], [e.at + BURN, -e.far / BURN]])
    .sort((a, b) => a[0] - b[0]);
  let far = 0;
  let speed = 0;
  let from = 0;
  for (const [to, change] of changes) {
    const next = far + speed * (to - from);
    if (next >= at - 1e-6) {
      const when = Math.ceil(from + (at - far) / speed);
      return when <= now ? when : null;
    }
    far = next;
    speed += change;
    from = to;
  }
  return null;
}

/** The voyages of a rider who has reached Alpha Centauri, or null. The rider chooses a
 * star, and every ride flies there: the hours of the rider's own week are one week of the
 * way, and more of them get there sooner. They count from Alpha Centauri on, also while no
 * star is chosen, so nothing is lost by waiting. */
export function voyages(book, now = Date.now()) {
  const from = book["stop-centauri"]?.at;
  if (!from) return null;
  // The scoop makes them a third as much faster as the first trip.
  const pace = (when) => 1 + (VOYAGE / 100) * power(book, 0, when) + help(book, "jupiter", when) / 300;
  let flown = 0;
  const steps = entries(book, "ride")
    .filter((ride) => ride.at >= from)
    .sort((a, b) => a.at - b.at)
    .map((ride) => [ride.at, (flown += share(ride) * pace(ride.at) * plus(ride, "way"))]);
  const fast = pace(now) * speed(book, "way", now);
  // Two devices without a connection can each have chosen a star. The ship flies to both.
  const chosen = STARS.filter((star) => book["voyage-" + star.id])
    .map((star) => ({ ...star, from: book["voyage-" + star.id].at }))
    .sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : 1));
  let ends = 0;
  const way = chosen.map((star) => {
    const start = ends;
    ends += star.weeks;
    // As in the atlas, a tiny bit less is enough.
    const there = steps.find(([, far]) => far > ends - 1e-6);
    const part = Math.min(1, Math.max(0, flown - start) / (ends - start));
    return {
      ...star,
      part,
      /** Full weeks that are left. */
      left: Math.max(1, Math.ceil(((1 - part) * star.weeks) / fast - 1e-6)),
      /** When the ship gets there, or null. The rider can choose after the rides. */
      due: there ? Math.max(there[0], star.from) : null,
      at: book["stop-" + star.id]?.at ?? null,
    };
  });
  const next = way.find((star) => !star.at) ?? null;
  return {
    reached: way.filter((star) => star.at),
    next,
    due: way.filter((star) => star.due && !star.at),
    /** Flown already for the star that the rider chooses now, in full weeks. */
    ahead: next ? 0 : Math.max(0, flown - ends),
    /** The next star of each length, to choose from. */
    choice: next ? [] : LENGTHS.flatMap((weeks) => STARS.find((star) => star.weeks === weeks && !book["voyage-" + star.id]) ?? []),
  };
}

/** The entry for a voyage to a star. */
export const depart = (book, id, now = Date.now()) =>
  voyages(book)?.choice.some((star) => star.id === id) ? { ["voyage-" + id]: { at: now } } : {};

const baseId = (place, building) => `base-${place}-${BUILDINGS[building].id}`;
/** The outposts, in the order in which the rider reached their stars, with what each one
 * had at a moment. */
export function outposts(book, when = Infinity) {
  return PLACES.filter(({ id }) => book["stop-" + id])
    .sort((a, b) => book["stop-" + a.id].at - book["stop-" + b.id].at)
    .map((place, number) => {
      const built = BUILDINGS.map((_, i) => book[baseId(place.id, i)]?.at <= when);
      return { ...place, number, at: book["stop-" + place.id].at, built, count: built.filter(Boolean).length };
    });
}
/** Whether the rider can pay for a building. */
export const affordable = (has, building, number) => {
  const paid = cost(building, number);
  return RESOURCES.every((name) => paid[name] <= has[name]);
};
/** The entry for a building at an outpost. */
export function settleIn(book, place, building, now = Date.now()) {
  const { has } = shipState(book, now);
  const base = outposts(book).find(({ id }) => id === place);
  if (!base || base.built[building]) return {};
  if (!affordable(has, building, base.number)) return {};
  return { [baseId(place, building)]: { at: now, paid: cost(building, base.number) } };
}

/** The entry for the next level of a project. One is built at a time. */
export function begin(book, id, now = Date.now()) {
  const state = projects(book, now);
  const one = state?.list.find((one) => one.id === id);
  if (!one || state.next || !payable(one.cost, { ...shipState(book, now).has, cargo: works(book, now).cargo })) return {};
  return { [`project-${id}-${one.level + 1}`]: { at: now, paid: one.cost } };
}
/** The entry for fuel that makes the current one a week shorter. */
export function burn(book, now = Date.now()) {
  const next = projects(book, now)?.next;
  if (!next?.fuel || next.fuel > shipState(book, now).has.fuel) return {};
  return { [`burn-${next.id}-${next.level}-${next.burnt + 1}`]: { at: now, paid: { fuel: next.fuel } } };
}

/** What the screens show. */
export function shipState(book, now = Date.now()) {
  const has = { fuel: 0, alloy: 0, crystal: 0 };
  for (const entry of Object.values(book))
    for (const name of ["alloy", "crystal"]) has[name] += (entry[name] ?? 0) - (entry.paid?.[name] ?? 0);
  const fires = burns(book);
  // Fuel is what still burns. From Alpha Centauri on, it's kept for the outposts.
  const there = book["stop-centauri"]?.at ?? Infinity;
  for (const e of fires) has.fuel += e.fuel * (1 - burnt(e, Math.min(now, there)));
  for (const entry of Object.values(book)) has.fuel -= entry.paid?.fuel ?? 0;
  for (const name of RESOURCES) has[name] = Math.max(0, Math.round(has[name]));

  const paths = fleet(book, now);
  const ships = SHIPS.map((ship, i) => {
    const levels = PARTS.map((_, p) => levelOf(book, i, p));
    const built = levels.reduce((bits, level, p) => bits | (level ? 1 << p : 0), 0);
    return { ...ship, index: i, levels, built, count: levels.filter(Boolean).length, ...paths[i], ...(paths[i].form && { name: nameOf(i, paths[i].form) }) };
  });
  ships.forEach((ship, i) => (ship.open = i === 0 || ships[i - 1].count === PARTS.length));

  const far = distance(book, now, fires);
  const next = STOPS.find((stop) => stop.at > far && !book["stop-" + stop.id]) ?? null;
  const last = next ? STOPS[STOPS.indexOf(next) - 1] : STOPS.at(-1);
  const recent = fires.filter((e) => e.at > now - 14 * DAY && e.at <= now);
  // A ride also stands for the days until the next one, or the first ones would seem to have
  // taken two weeks.
  const since = Math.min(now, ...recent.map((e) => e.at));
  const pace = recent.reduce((sum, e) => sum + e.far, 0) / Math.min(14, (now - since) / DAY + 7 / USUAL);
  const sure = next && arrival(fires, next.at);
  return {
    has,
    ships,
    /** What an hour on the bike pays now. */
    pays: Object.fromEntries(RESOURCES.map((name) => [name, Math.round(HOUR[name] * better(book, name, now))])),
    /** What the workshop on the Moon saves. */
    off: help(book, "moon", now) / 100,
    level: 1 + ships.reduce((n, { levels, paths }) => [...levels, ...paths.flatMap(({ gear }) => gear.map(({ level }) => level))].reduce((sum, level) => sum + level, n), 0),
    /** The ship that flies now. */
    flyer: ships.find((ship) => ship.flying),
    satellites: satellites(book).count,
    far,
    last,
    next,
    progress: next ? Math.max(0, (far - last.at) / (next.at - last.at)) : 1,
    /** Days to the next stop at the pace of the last two weeks. Null: it waits for a ride. */
    days: !next ? 0 : sure ? Math.max(1, Math.ceil((sure - now) / DAY)) : pace > 0 ? Math.max(1, Math.ceil((next.at - far) / pace)) : null,
    /** After Alpha Centauri. Null until then. */
    beyond: voyages(book, now),
    flying: fires.some((e) => e.at <= now && burnt(e, now) < 1),
  };
}

/** What stands between the rider and the next level of a part: "" if nothing does. */
export function blocked(state, ship, part) {
  const { open, count, levels } = state.ships[ship];
  if (levels[part] === LEVELS.length) return "best";
  if (levels[part] && count < PARTS.length) return "built";
  if (!open) return "locked";
  const cost = price(ship, part, levels[part] + 1, state.off);
  return RESOURCES.some((name) => cost[name] > state.has[name]) ? "short" : "";
}

/** The entry for a new part, or for its next level. */
export function build(book, ship, part, now = Date.now()) {
  const state = shipState(book, now);
  if (blocked(state, ship, part)) return {};
  const level = state.ships[ship].levels[part] + 1;
  return { [partId(ship, part, level)]: { at: now, paid: price(ship, part, level, state.off) } };
}

/** What stands between the rider and a step on a ship's path, or the next level of the gear
 * that it brought: "" if nothing does, and else "before" (another step comes first),
 * "built" (it doesn't have all six parts), "weeks" (it has to fly more), "short" or "best". */
export function refitting(state, ship, path, step) {
  const { count, paths, needs, weeks, refits } = state.ships[ship];
  const { step: at, gear } = paths[path];
  const level = gear[step - 1].level;
  if (level === TOP) return { why: "best", level };
  if (count < PARTS.length) return { why: "built", level };
  if (step > at + 1) return { why: "before", level };
  const cost = level ? gearCost(gear[step - 1].id, level + 1, state.off) : refitCost(ship, refits, state.off);
  if (!level && weeks < needs - 1e-6) return { why: "weeks", level, cost };
  return { why: RESOURCES.some((name) => cost[name] > state.has[name]) ? "short" : "", level, cost };
}
/** The entry for a step on a path, or for the next level of its gear. */
export function refit(book, ship, path, step, now = Date.now()) {
  if (!(step >= 1 && step <= STEPS)) return {};
  const state = shipState(book, now);
  const { why, level, cost } = refitting(state, ship, path, step);
  if (why) return {};
  return { [level ? gearId(state.ships[ship].paths[path].gear[step - 1].id, level + 1) : refitId(ship, path, step)]: { at: now, paid: cost } };
}
/** The entry for the ship that flies from now on. It needs all of its parts. */
export function takeOff(book, ship, now = Date.now()) {
  const one = shipState(book, now).ships[ship];
  return one.flying || (ship && one.count < PARTS.length) ? {} : { ["fly-" + now]: { at: now, ship } };
}
/** The entry for another shape that a ship had already. */
export function reshape(book, ship, path, step, now = Date.now()) {
  const { form, paths } = shipState(book, now).ships[ship];
  return !form || step > paths[path].step || (form.path === path && form.step === step) ? {} : { ["hull-" + now]: { at: now, ship, path, step } };
}

/** How the rider's week is going. */
export function weekState(book, plans, planMeta, today) {
  const monday = weekStart(today);
  const { goal, byPlan, easy } = weekGoal(monday, plans, planMeta);
  const done = entries(book, "ride").filter((r) => r.week === monday && finished(r)).length;
  return { goal, byPlan, easy, done: Math.min(done, goal), full: !!book["week-" + monday]?.full };
}
