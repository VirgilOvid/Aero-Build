// The outposts that work: one at every stop from the Moon to the Oort cloud. They make cargo
// day and night, also on rest days, and cargo buys more of them. Everything that happens is
// an entry in the log book (rules.mjs), and the cargo follows from the entries. So two
// devices always agree. docs/space-game.md has more.
//
// Every ride powers them, by its time and not by its watts: an hour is power for two and a
// half days, so three hours are enough for a week. What is left over is kept for a holiday.
// Once nothing more can be kept, they work overtime, so more riding always makes more.
// Without power they wait, and nothing is lost.
import { hoursOf, share } from "./rides.mjs";

const HOUR = 3600000;
const DAY = 24 * HOUR;
/** The days of power from an hour on the bike, and how many can be kept. */
export const POWER = 2.5;
export const STORE = 14;
/** Until 0.5.3 all planned rides of a week gave so many together. */
const WEEK = 9;

/** The places in the order of the trip. Each one has two machines that make cargo, and one
 * that helps the rest of the game. `home` are the two of the crew (their places in CREW)
 * who like it there. A new place goes at the end, and so does its drawing (art/works.py). */
export const WORKS = [
  { id: "moon", name: "Moon", machines: ["Drill", "Smelter", "Workshop"], home: [2, 5] },
  { id: "mars", name: "Mars", machines: ["Rovers", "Brickworks", "Greenhouse"], home: [4, 1] },
  { id: "belt", name: "Asteroid belt", machines: ["Harpoon", "Crusher", "Foundry"], home: [3, 2] },
  { id: "jupiter", name: "Jupiter", machines: ["Balloon", "Gas works", "Fuel scoop"], home: [5, 0] },
  { id: "saturn", name: "Saturn", machines: ["Ice cutter", "Ring mill", "Laboratory"], home: [1, 4] },
  { id: "uranus", name: "Uranus", machines: ["Pump", "Bottling hall", "Batteries"], home: [0, 3] },
  { id: "neptune", name: "Neptune", machines: ["Kites", "Compressor", "Wind farm"], home: [3, 5] },
  { id: "pluto", name: "Pluto", machines: ["Sled", "Kiln", "Cold store"], home: [2, 0] },
  { id: "voyager", name: "Voyager 1", machines: ["Museum", "Gift shop", "Relay"], home: [1, 5] },
  { id: "oort", name: "Oort cloud", machines: ["Comet net", "Snowplow", "Lighthouse"], home: [4, 0] },
];
/** The machine that helps. */
export const HELP = 2;

/** Every fifth level doubles what a machine makes. */
export const DOUBLE = 5;
/** The highest level of a machine. */
export const most = (machine) => (machine === HELP ? 5 : 50);

/** What the first level makes in an hour and costs, on the Moon. At each further place both
 * are so many times more, and each level costs so many times more than the one before.
 * Costs grow faster, so a level takes longer and longer, and new places stay welcome. */
const MAKES = [10, 36];
const COSTS = [150, 900, 12000];
const FARTHER = { makes: 3.5, costs: 6 };
const MORE = [1.5, 1.5, 8];

/** Somebody of the crew makes a place this much better, or so much where they feel at home. */
const CREW = { any: 1, home: 2 };
/** Each building at a star (outposts.mjs) makes all of these places better. */
export const STAR = 4;

/** What the machines that help do with every level: percent, days or pieces. */
const HELPS = {
  moon: { each: 2, say: (n) => `Ship parts ${n}% cheaper` },
  mars: { each: 10, say: (n) => `Crew +${n}%` },
  belt: { each: 40, say: (n) => `Moon & Mars +${n}%` },
  jupiter: { each: 3, say: (n) => `Rides fly ${n}% further`, beyond: [1, (n) => `Voyages ${n}% faster`] },
  saturn: { each: 40, say: (n) => `Belt & Jupiter +${n}%` },
  uranus: { each: 8, say: (n) => `Rides give ${n}% more power` },
  neptune: { each: 15, say: (n) => `All outposts +${n}%` },
  pluto: { each: 3, say: (n) => `Machines ${n}% cheaper` },
  voyager: { each: 1, say: (n) => `+${n} crystal a week` },
  oort: { each: 8, say: (n) => `+${n} alloy a week` },
};
/** What a machine that helps does at a level, or what changes from there to the `next` one.
 * `beyond` is after Alpha Centauri. */
export function helps(place, level, next, beyond) {
  const { each, say, beyond: later } = HELPS[WORKS[place].id];
  const [by, write] = beyond && later ? later : [each, say];
  return write([level, next].filter(Boolean).map((l) => by * l).join(" → "));
}

/** Two digits are enough for a price. */
function round(n) {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / step) * step;
}
/** What a level costs. The first drill is free, or nothing could start. `off` is the part
 * that the cold store saves. */
export const priceOf = (place, machine, level, off = 0) =>
  place + machine === 0 && level === 1 ? 0 : round(COSTS[machine] * FARTHER.costs ** place * MORE[machine] ** (level - 1) * (1 - off));
/** What a machine makes in an hour by itself. */
export const makes = (place, machine, level) =>
  machine === HELP ? 0 : MAKES[machine] * FARTHER.makes ** place * level * 2 ** Math.floor(level / DOUBLE);

const workId = (place, machine, level) => `work-${WORKS[place].id}-${machine}-${level}`;
const PLACE = new Map(WORKS.map(({ id }, i) => [id, i]));

/** The entry as a step of the story below, or null if it doesn't matter here. */
function step(id, entry) {
  if (id.startsWith("ride-")) return { at: entry.at, power: entry.sec === undefined ? WEEK * share(entry) : POWER * hoursOf(entry) };
  if (id.startsWith("base-")) return { at: entry.at, star: true };
  if (id.startsWith("job-")) return { at: entry.at, who: entry.who, place: PLACE.get(entry.place) };
  if (!id.startsWith("work-")) return null;
  const [, where, machine, level] = id.split("-");
  return PLACE.has(where) ? { at: entry.at, place: PLACE.get(where), machine: +machine, level: +level, paid: entry.paid?.cargo ?? 0 } : null;
}
/** Entries never change, so each one is read once. */
const steps = new WeakMap();
/** What happened, in its order. */
function story(book) {
  const list = [];
  for (const id in book) {
    const entry = book[id];
    let known = steps.get(entry);
    if (known === undefined) steps.set(entry, (known = step(id, entry)));
    if (known) list.push(known);
  }
  return list.sort((a, b) => a.at - b.at);
}

/** What the machine that helps had done at a moment: its number for all of its levels. */
export function help(book, id, when) {
  let level = 0;
  while (book[`work-${id}-${HELP}-${level + 1}`]?.at <= when) level++;
  return HELPS[id].each * level;
}

/** Everything about the outposts at a moment, or null before the Moon. `since` is an
 * earlier moment: each place then says what it `made` from there on. */
export function works(book, now = Date.now(), since = now) {
  if (!(book["stop-moon"]?.at <= now)) return null;
  const levels = WORKS.map(() => [0, 0, 0]);
  const jobs = new Map();
  const made = WORKS.map(() => 0);
  let [cargo, all, stars] = [0, 0, 0];
  let [from, until] = [-Infinity, -Infinity];
  const rates = WORKS.map(() => 0);

  /** Who works at a place. Two devices can each send somebody, and then the later one stays. */
  const worker = (place) => {
    let best = null;
    for (const [who, job] of jobs) if (job.place === place && !(best && best.at > job.at)) best = { who, at: job.at };
    return best?.who ?? null;
  };
  const helped = (id) => 1 + (HELPS[id].each * levels[PLACE.get(id)][HELP]) / 100;
  /** How many times more somebody makes at a place. */
  const times = (place, who) => 1 + (who === null ? 0 : (WORKS[place].home.includes(who) ? CREW.home : CREW.any) * helped("mars"));
  const bonus = (place) =>
    helped("neptune") * (1 + (STAR * stars) / 100) * (place < 2 ? helped("belt") : place < 4 ? helped("saturn") : 1);
  // What a place makes by itself, and how many times more with everything that helps.
  const alone = WORKS.map(() => 0);
  const more = WORKS.map(() => 1);
  const make = (hours, late) => {
    const sum = rates.reduce((a, b) => a + b, 0) * hours;
    cargo += sum;
    all += sum;
    if (late) rates.forEach((n, place) => (made[place] += n * hours));
  };
  /** Lets them work until a moment. */
  const work = (to) => {
    const end = Math.min(to, until);
    const middle = Math.max(from, Math.min(end, since));
    if (middle > from) make((middle - from) / HOUR, false);
    if (end > middle) make((end - middle) / HOUR, true);
    from = to;
  };

  for (const step of story(book)) {
    if (step.at > now) break;
    work(step.at);
    if (step.power !== undefined) {
      until = Math.max(until, step.at) + DAY * step.power * helped("uranus");
      const over = until - (step.at + STORE * DAY);
      if (over > 0) {
        until -= over;
        make(over / HOUR, step.at >= since);
      }
      continue;
    }
    if (step.level) {
      const { place, machine } = step;
      const had = levels[place];
      had[machine] = Math.max(had[machine], step.level);
      cargo -= step.paid;
      if (machine !== HELP) {
        alone[place] = makes(place, 0, had[0]) + makes(place, 1, had[1]);
        rates[place] = alone[place] * more[place];
        continue;
      }
    } else if (step.star) stars++;
    else jobs.set(step.who, { place: step.place, at: step.at });
    for (const place of WORKS.keys()) {
      more[place] = bonus(place) * times(place, worker(place));
      rates[place] = alone[place] * more[place];
    }
  }
  work(now);

  const off = (HELPS.pluto.each * levels[PLACE.get("pluto")][HELP]) / 100;
  const places = WORKS.map((place, index) => {
    const at = book["stop-" + place.id]?.at ?? null;
    const who = worker(index);
    return {
      ...place,
      index,
      at,
      open: at !== null && at <= now,
      levels: levels[index],
      rate: rates[index],
      made: made[index],
      who,
      /** How many times more each of the crew makes here. */
      times: (who) => times(index, who),
      /** What each machine makes in an hour now, and what its next level would add. */
      machines: place.machines.map((name, machine) => {
        const level = levels[index][machine];
        return {
          name,
          level,
          makes: makes(index, machine, level) * more[index],
          more: (makes(index, machine, level + 1) - makes(index, machine, level)) * more[index],
          cost: level < most(machine) ? priceOf(index, machine, level + 1, off) : null,
        };
      }),
    };
  });
  return {
    cargo: Math.max(0, cargo),
    /** Everything that was ever made. */
    all,
    rate: rates.reduce((sum, n) => sum + n, 0),
    places,
    /** Until when there is power, and whether there is some now. */
    until,
    on: until > now,
  };
}

/** The entry for the next level of a machine. */
export function upgrade(book, place, machine, now = Date.now()) {
  const state = works(book, now);
  const spot = state?.places[place];
  const cost = spot?.open ? spot.machines[machine].cost : null;
  if (cost === null || cost > state.cargo) return {};
  return { [workId(place, machine, spot.levels[machine] + 1)]: { at: now, paid: { cargo: cost } } };
}

/** The entries that send somebody to a place. Whoever worked there takes over their old one. */
export function send(book, who, place, now = Date.now()) {
  const state = works(book, now);
  if (!state?.places[place].open || state.places[place].who === who) return {};
  const old = state.places.find((spot) => spot.who === who);
  const other = state.places[place].who;
  return {
    [`job-${who}-${now}`]: { at: now, who, place: WORKS[place].id },
    ...(other !== null && { [`job-${other}-${now}`]: { at: now, who: other, place: old?.id ?? null } }),
  };
}

/** 950, 1.2k, 34k, 5.6M: large numbers in a few letters. With `digits`, always so many
 * behind the point. */
export function short(n, digits) {
  if (n < 1000) return String(Math.floor(n));
  const size = Math.min(5, Math.floor(Math.log10(n) / 3 + 1e-9));
  const part = n / 1000 ** size;
  // Never more than there is, or something would seem affordable too early.
  const cut = (d) => Math.floor(part * 10 ** d + 1e-6) / 10 ** d;
  return (digits ? cut(digits).toFixed(digits) : String(cut(part < 100 ? 1 : 0))) + ["", "k", "M", "B", "T", "Q"][size];
}
