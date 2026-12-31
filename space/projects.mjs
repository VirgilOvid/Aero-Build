// The projects: a large thing at some of the places, like a telescope on the Moon. The rider
// chooses one, and every workout builds a part of it. It's complete at level 5, and then five
// golden ones follow. Each level takes some weeks of the rider's own, as for a voyage
// (rules.mjs): riding more than usual gets it done sooner, and power makes no difference. The
// last rides before the choice count too, so a ride that finishes a level isn't lost on the
// next one.
//
// Choosing is the entry `project-<id>-<level>` in the log book, and `built-<id>-<level>` says
// when it was done. docs/space-game.md has more.
import { PLACES } from "./outposts.mjs";
import { helps, speed } from "./refits.mjs";
import { plus, share } from "./rides.mjs";

/** The level with which the drawing is complete, and the highest one. */
export const COMPLETE = 5;
export const BEST = 10;
const WEEKS = [1, 3, 4, 5, 5];
/** The weeks that a level takes. Golden ones only cost more each time. */
export const weeksOf = (level) => WEEKS[level - 1] ?? 4;
/** What the levels cost after the first two, which the outposts pay with cargo. Every
 * project costs more than the one before it, and so does every golden level. */
const LATER = [{ crystal: 250 }, { crystal: 500 }, { crystal: 1200, alloy: 1000 }];
const [MORE, GOLDEN] = [0.15, 1.25];
/** So many weeks at most from before the choice. */
const BEFORE = 0.5;
/** From Alpha Centauri on, fuel is left over. It makes a level a week shorter, and each time
 * costs this much more than the one before. */
export const FUEL = 2000;

/** `at` is the outpost where it stands, or the number of the colony. `each` is what a level
 * does, and `say` writes it. New ones go at the end, and so does the drawing
 * (art/projects.py). */
export const PROJECTS = [
  { id: "telescope", name: "Telescope", at: "moon", cargo: [2e3, 1e5], each: 0.5, say: (n) => `Outposts +${n}% for every find` },
  { id: "elevator", name: "Space elevator", at: "mars", cargo: [2e6, 2e7], each: 2, say: (n) => `Every hour of training brings ${n} hours of cargo` },
  { id: "shipyard", name: "Shipyard", at: "belt", cargo: [6e7, 4e8], each: 0.5, say: (n) => `Outposts +${n}% for every ship level` },
  { id: "reactor", name: "Reactor", at: "jupiter", cargo: [3e8, 2e9], each: 50, say: (n) => `Outposts +${n}%` },
  { id: "station", name: "Ring station", at: "saturn", cargo: [1.5e9, 1e10], each: 5, say: (n) => `Training pays ${n}% more` },
  { id: "hangar", name: "Drone hangar", at: "uranus", cargo: [5e9, 4e10], each: 10, say: (n) => `Crew finds come ${n}% faster` },
  { id: "gate", name: "Star gate", at: 0, cargo: [5e10, 5e11], each: 25, say: (n) => `Colonies +${n}%` },
  { id: "market", name: "Star market", at: 1, cargo: [5e11, 5e12], each: 5, say: (n) => `Colonies +${n}% for every city` },
];
const INDEX = new Map(PROJECTS.map(({ id }, i) => [id, i]));

/** What a project does at a level, or what changes from there to the `next` one. */
export const does = (index, level, next) =>
  PROJECTS[index].say([level, next].filter(Boolean).map((l) => +(PROJECTS[index].each * l).toFixed(1)).join(" → "));
export const costOf = (index, level) => {
  const { cargo } = PROJECTS[index];
  if (level <= cargo.length) return { cargo: cargo[level - 1] };
  const times = (1 + MORE * index) * GOLDEN ** Math.max(0, level - COMPLETE);
  return Object.fromEntries(Object.entries(LATER[Math.min(level, COMPLETE) - 1 - cargo.length]).map(([name, n]) => [name, Math.round((n * times) / 50) * 50]));
};

/** What a project had done at a moment: its number for all of its levels. */
export function gain(book, id, when) {
  let level = 0;
  while (book[`built-${id}-${level + 1}`]?.at <= when) level++;
  return PROJECTS[INDEX.get(id)].each * level;
}

/** Where a project stands, if the rider was there: an outpost, or a colony with its number. */
function siteOf(book, at, stars) {
  if (typeof at === "number") return stars[at] ? { ...stars[at], number: at } : null;
  return book["stop-" + at] ? { id: at } : null;
}

/** Everything about the projects at a moment, or null before the Moon. */
export function projects(book, now = Date.now()) {
  if (last?.book !== book || last.now !== now) last = { book, now, state: read(book, now) };
  return last.state;
}
/** The same is asked for several times in a row, by the page and by the rules. */
let last = null;

function read(book, now) {
  const from = book["stop-moon"]?.at;
  if (!(from <= now)) return null;
  const rides = [];
  const begun = [];
  let burnt = 0;
  for (const id in book) {
    const { at } = book[id];
    if (!(at <= now)) continue;
    const [kind, what, level] = id.split("-");
    if (kind === "ride" && at >= from) rides.push([at, share(book[id]) * plus(book[id], "build")]);
    if (kind === "burn") rides.push([at, 1]);
    if (kind === "project") begun.push({ index: INDEX.get(what), id: what, name: PROJECTS[INDEX.get(what)].name, level: +level, from: at });
  }
  let done = 0;
  const steps = rides.sort((a, b) => a[0] - b[0]).map(([at, weeks]) => [at, (done += weeks)]);
  // Two devices without a connection can each have chosen one. Then one comes after the other.
  begun.sort((a, b) => a.from - b.from || a.index - b.index || a.level - b.level);
  /** The weeks that were ridden until a moment, without those that a project already has. */
  const before = (when) => Math.max(ends, (steps.findLast(([at]) => at <= when)?.[1] ?? 0) - BEFORE);
  const pace = speed(book, "build", now);
  let ends = 0;
  for (const one of begun) {
    const weeks = weeksOf(one.level);
    const start = before(one.from);
    ends = start + weeks;
    one.part = Math.min(1, Math.max(0, done - start) / weeks);
    /** Full weeks that are left. */
    one.left = Math.max(1, Math.ceil(((1 - one.part) * weeks) / pace - 1e-6));
    // As for a voyage, a tiny bit less is enough.
    const there = steps.find(([, weeks]) => weeks > ends - 1e-6);
    one.due = there ? Math.max(there[0], one.from) : null;
    one.built = !!book[`built-${one.id}-${one.level}`];
  }
  const next = begun.find((one) => !one.built) ?? null;
  if (next) {
    while (book[`burn-${next.id}-${next.level}-${burnt + 1}`]) burnt++;
    /** What a week less costs, if it's still that long. */
    next.fuel = book["stop-centauri"] && (1 - next.part) * weeksOf(next.level) > 1 ? Math.round((FUEL * (burnt + 1) * (100 - helps(book, "refinery", now))) / 1000) * 10 : null;
    next.burnt = burnt;
  }
  const stars = PLACES.filter(({ id }) => book["stop-" + id]?.at <= now).sort((a, b) => book["stop-" + a.id].at - book["stop-" + b.id].at);
  return {
    next,
    due: begun.filter((one) => one.due && !one.built),
    /** Those that the rider can build, the newest last. */
    list: PROJECTS.flatMap(({ id, name, at }, index) => {
      const site = siteOf(book, at, stars);
      if (!site) return [];
      const level = begun.filter((one) => one.id === id && one.built).length;
      const best = level === BEST;
      return {
        id,
        name,
        index,
        site,
        level,
        running: next?.id === id ? next : null,
        /** What the next level costs, and how long it takes. */
        cost: best ? null : costOf(index, level + 1),
        weeks: best ? 0 : weeksOf(level + 1),
      };
    }),
  };
}

/** Whether there's enough of everything that it costs. */
export const payable = (cost, has) => !!cost && Object.entries(cost).every(([name, n]) => n <= has[name]);
