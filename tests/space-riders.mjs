// Simulated riders who play the space game for years, by its real rules.
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { atlas } from "../space/atlas.mjs";
import { CREW, crew } from "../space/crew.mjs";
import { BUILDINGS, cost } from "../space/outposts.mjs";
import { projects } from "../space/projects.mjs";
import { FLEET, STEPS } from "../space/refits.mjs";
import { affordable, begin, blocked, build, burn, depart, outposts, PARTS, price, refit, refitting, settle, settleIn, shipState, takeOff, voyages } from "../space/rules.mjs";
import { decide, salvage } from "../space/salvage.mjs";
import { LENGTHS } from "../space/stars.mjs";
import { choose, DOUBLE, HELP, PLANT, send, upgrade, works } from "../space/works.mjs";
import { dayKey } from "../training.mjs";

const DAY = 86400000;
const START = new Date("2027-01-04T18:00:00").getTime(); // A Monday.
const DAYS = [0, 2, 4, 5, 1, 3];

/** The kinds of their two hard rides, as most plans have them. They take turns by the week. */
const HARD = [["threshold", "sweet", "threshold", "sweet"], ["sweet", "vo2", "threshold", "vo2"]];
const [RECOVERY, LONG, TEMPO] = [["recovery"], ["endurance"], ["tempo", "endurance"]];
/** Their rides of a week, as [minutes, kinds]. */
export const RIDERS = {
  "3 hours": [[60, HARD[0]], [60, HARD[1]], [60, LONG]],
  "5 hours": [[60, HARD[0]], [60, HARD[1]], [75, RECOVERY], [105, LONG]],
  "8 hours": [[75, HARD[0]], [75, HARD[1]], [90, RECOVERY], [90, TEMPO], [150, LONG]],
  "12 hours": [[90, HARD[0]], [90, HARD[1]], [120, RECOVERY], [120, TEMPO], [90, RECOVERY], [210, LONG]],
};

const played = new Map();
/** The book with new entries. Without any it's the same one, and then works() needn't start again. */
const more = (book, added) => (Object.keys(added).length ? { ...book, ...added } : book);
/** The rider looks at the outposts and colonies: everybody goes where they help the most, and
 * cargo buys what pays for itself first. What helps comes as soon as there is cargo for it.
 * Of two ways they take the one in `ways`, which has one for each choice of a place. */
export function visit(book, people, now, note = () => {}, ways = [0, 1, 0]) {
  const start = works(book, now);
  if (!start) return book;
  const busy = new Set();
  const all = (state) => [...state.places.filter((spot) => spot.open), ...state.colonies];
  const spots = all(start).sort((a, b) => b.rate / b.times(b.who) - a.rate / a.times(a.who));
  for (const spot of spots) {
    const who = people.filter((who) => !busy.has(who)).sort((a, b) => spot.times(b) - spot.times(a))[0];
    if (who === undefined) break;
    busy.add(who);
    if (spot.who !== who) book = more(book, send(book, who, spot.id, now));
  }
  for (const { id } of spots)
    for (;;) {
      const state = works(book, now);
      const spot = all(state).find((spot) => spot.id === id);
      if (spot.asks !== null) {
        note(`path-${id}-${spot.asks}`);
        book = { ...book, ...choose(book, id, ways[spot.asks], now) };
        continue;
      }
      // All outposts share their cargo, so the best buy can be at another one.
      const own = spot.cargo !== undefined;
      const list = (own ? [spot] : state.places.filter((spot) => spot.open))
        .flatMap((spot) => spot.machines.map((one, machine) => ({ ...one, machine, id: spot.id, helps: own ? machine >= PLANT : machine === HELP })))
        .map((one) => ({ ...one, wait: one.helps ? 0 : one.cost / one.more }))
        .filter((one) => one.cost !== null)
        .sort((a, b) => a.wait - b.wait || a.cost - b.cost);
      // They save for something much better.
      const next = list.find((one) => one.cost <= (own ? spot : state).cargo);
      if (!next || next.wait > 2 * (list.find((one) => !one.helps)?.wait ?? Infinity)) break;
      // New are a machine, a level of one that helps, and output that doubles.
      const name = `${next.id}-${next.machine}-${next.level + next.many}`;
      if (!next.level || next.helps) note("work-" + name);
      else if ((next.level + next.many) % DOUBLE === 0) note("double-" + name);
      book = { ...book, ...upgrade(book, next.id, next.machine, true, now) };
    }
  return book;
}

/** What is new in each week, as a map from the week (1 is the first) to names.
 * `share` is how many of the planned rides the rider does. Every fourth week is easy. */
export function play(rides, share, weeks) {
  const key = JSON.stringify([rides, share, weeks]);
  if (!played.has(key)) played.set(key, simulate(rides, share, weeks));
  return played.get(key);
}
/** The same for a rider in RIDERS on a thread of its own, so that several can play at once. */
export const playing = (name, share, weeks) =>
  new Promise((done, failed) => {
    const thread = new Worker(new URL(import.meta.url), { workerData: { name, share, weeks } });
    thread.once("message", ({ news, book }) => done(Object.assign(news, { book })));
    thread.once("error", failed);
  });
function simulate(rides, share, weeks) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const plans = {};
  const dayMeta = {};
  const days = DAYS.slice(0, rides.length).sort();
  for (let w = 0; w < weeks; w++)
    for (const d of days) {
      const key = dayKey(w * 7 + d, START);
      plans[key] = String(rides[days.indexOf(d)][0]);
      dayMeta[key] = { weekRole: w % 4 === 3 ? "Deload" : "Build" };
    }

  let book = {};
  let recent = [];
  const news = new Map();
  let finds = 0;
  const ranks = {};
  const note = (w, name) => news.set(w + 1, [...(news.get(w + 1) ?? []), name]);
  for (let w = 0; w < weeks; w++)
    for (let d = 0; d < 7; d++) {
      const start = START + (w * 7 + d) * DAY;
      const now = start + DAY / 12;
      const day = dayKey(0, now);
      if (days.includes(d) && random() < share) {
        const [minutes, kinds] = rides[days.indexOf(d)];
        const kind = kinds[w % kinds.length];
        recent = [...recent.slice(-7), { id: `${w}-${d}`, day, start, seconds: minutes * 60, minutes, time: minutes * 60, crew: CREW.findIndex((member) => member.kinds.includes(kind)) }];
      }
      // Nothing else happens on a day without a ride. A stop has the time of its arrival.
      if (d < 6 && recent.at(-1)?.day !== day) continue;
      const added = settle(book, { rides: recent, plans, planMeta: { dayMeta }, minutesOf: Number, now, today: day });
      book = more(book, added);
      for (const id of Object.keys(added)) if (/^(stop|expedition|size|built)-/.test(id)) note(w, id);
      // The rest is once a week, on Sunday.
      if (d < 6) continue;
      const { found } = atlas(book);
      for (const find of found.slice(finds)) note(w, `find-${find.id}`);
      finds = found.length;
      const aboard = crew(book, [], () => null);
      for (const { id, steps } of aboard) {
        if (steps.length > (ranks[id] ?? 0)) note(w, `crew-${id}-${steps.length}`);
        ranks[id] = steps.length;
      }
      while (salvage(book).find) {
        const { number } = salvage(book);
        note(w, `salvage-${number}`);
        book = { ...book, ...decide(book, number % 2, shipState(book, now).pays, now) };
      }
      // The project that costs the least comes first. Parts of the ship need crystal too, so
      // they only spend half of what they have. Fuel that's left over goes into it.
      const { has } = shipState(book, now);
      for (const one of (projects(book, now)?.list ?? []).toSorted((a, b) => a.level - b.level || a.index - b.index)) {
        if ((one.cost?.crystal ?? 0) * 2 > has.crystal || (one.cost?.alloy ?? 0) * 2 > has.alloy) continue;
        const added = begin(book, one.id, now);
        if (!Object.keys(added).length) continue;
        note(w, Object.keys(added)[0]);
        book = { ...book, ...added };
        break;
      }
      for (let old = null; old !== book && shipState(book, now).has.fuel > 8000; ) book = more((old = book), burn(book, now));
      const people = aboard.flatMap(({ steps }, who) => (steps.length ? [who] : []));
      book = visit(book, people, now, (name) => note(w, name));
      // They choose the next star on the Sunday after an arrival, each length in turn.
      const choice = voyages(book)?.choice ?? [];
      if (choice.length) {
        const turn = LENGTHS[Object.keys(book).filter((id) => id.startsWith("voyage-")).length % LENGTHS.length];
        const star = choice.find(({ weeks }) => weeks === turn) ?? choice[0];
        book = { ...book, ...depart(book, star.id, now) };
      }
      // On Sunday the rider builds everything that they can pay for: new parts first, and
      // then the cheapest upgrades and buildings.
      for (;;) {
        const { ships, ...state } = shipState(book, now);
        const parts = ships
          .flatMap((ship) => PARTS.map((_, p) => ({ s: ship.index, p, level: ship.levels[p] + 1 })))
          .filter(({ s, p }) => !blocked({ ships, ...state }, s, p))
          .map((part) => ({ ...part, alloy: price(part.s, part.p, part.level, state.off).alloy, make: () => build(book, part.s, part.p, now) }));
        const buildings = outposts(book)
          .flatMap((base) => BUILDINGS.map((_, i) => ({ base, i, level: 2, ...cost(i, base.number), make: () => settleIn(book, base.id, i, now) })))
          .filter(({ base, i }) => !base.built[i] && affordable(state.has, i, base.number));
        // Every second ship starts with its other path, and goes all the way there first.
        const steps = ships.flatMap((ship) =>
          FLEET[ship.index].paths.flatMap((_, path) =>
            Array.from({ length: STEPS }, (_, i) => ({ path, step: i + 1, ...refitting({ ships, ...state }, ship.index, path, i + 1) }))
              .filter(({ why, level }) => ["", "short"].includes(why) && (level || path === ship.index % 2 || ship.paths[ship.index % 2].step === STEPS))
              .map((one) => ({ ...one, make: () => refit(book, ship.index, one.path, one.step, now) })),
          ),
        );
        // Refits come first, and a level of gear is only a treat: a quarter of what they have.
        const refits = steps
          .filter(({ why, level, cost }) => !why && (!level || ["alloy", "crystal"].every((name) => 4 * cost[name] <= state.has[name])))
          .map(({ level, cost, make }) => ({ level: level + 1, alloy: cost.alloy, make }));
        const [next] = [...parts, ...buildings, ...refits].sort((a, b) => (a.level > 1) - (b.level > 1) || a.alloy - b.alloy);
        if (!next) break;
        const added = next.make();
        book = { ...book, ...added };
        note(w, Object.keys(added)[0]);
      }
      // Next week they fly the ship that can be refitted the soonest.
      const [ship] = shipState(book, now)
        .ships.filter(({ ready, needs, weeks }) => ready && needs > weeks)
        .sort((a, b) => a.needs - a.weeks - (b.needs - b.weeks) || a.index - b.index);
      if (ship) book = more(book, takeOff(book, ship.index, now));
    }
  news.book = book;
  return news;
}

/** The most weeks in a row until something is new, and the last week with something new. */
export function waits(news) {
  const weeks = [0, ...[...news.keys()].sort((a, b) => a - b)];
  return { longest: Math.max(...weeks.slice(1).map((w, i) => w - weeks[i])), last: weeks.at(-1) };
}

if (!isMainThread) {
  const { name, share, weeks } = workerData;
  const news = simulate(RIDERS[name], share, weeks);
  parentPort.postMessage({ news: new Map(news), book: news.book });
}
