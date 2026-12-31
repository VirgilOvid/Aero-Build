// The outposts that work: one at every stop from the Moon to the Oort cloud, and then a new
// colony at each star. They make cargo day and night, also on rest days, and cargo buys more
// of them. Each colony has cargo of its own and starts from nothing (outposts.mjs). Everything that happens is
// an entry in the log book (rules.mjs), and the cargo follows from the entries. So two
// devices always agree. docs/space-game.md has more.
//
// Every ride powers them, by its time and not by its watts: an hour is power for two and a
// half days, so three hours are enough for a week. What is left over is kept for a holiday.
// Once nothing more can be kept, they work overtime, so more riding always makes more.
// Without power they wait, and nothing is lost.
import { FINDS } from "./atlas.mjs";
import { better, BUILDINGS, PLACES, sizeOf, supply, WORLDS } from "./outposts.mjs";
import { PROJECTS } from "./projects.mjs";
import { helps as geared } from "./refits.mjs";
import { bonus, hoursOf, plus, share } from "./rides.mjs";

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
/** The highest level of what makes cargo, and of a machine. */
const TOP = 100;
export const most = (machine) => (machine === HELP ? 5 : TOP);

/** What the first level makes in an hour and costs, on the Moon. At each further place both
 * are so many times more, and each level costs so many times more than the one before.
 * Costs grow faster, so a level takes longer and longer, and new places stay welcome. */
const MAKES = [10, 36];
const COSTS = [150, 900, 12000];
const FARTHER = { makes: 3.5, costs: 6 };
const MORE = [1.5, 1.5, 8];

/** Somebody of the crew makes a place this much better, or so much where they feel at home. */
const CREW = { any: 1, home: 2 };
/** Each building at a star makes all of these places better. */
export const STAR = 4;

/** What the machines that help do with every level: percent, days or pieces. */
const HELPS = {
  moon: { each: 2, say: (n) => `Ship parts ${n}% cheaper` },
  mars: { each: 10, say: (n) => `Crew +${n}%` },
  belt: { each: 40, say: (n) => `Moon & Mars +${n}%` },
  jupiter: { each: 3, say: (n) => `Training flies ${n}% further`, beyond: [1, (n) => `Voyages ${n}% faster`] },
  saturn: { each: 40, say: (n) => `Belt & Jupiter +${n}%` },
  uranus: { each: 8, say: (n) => `Training gives ${n}% more power` },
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

/** Where a place takes one of two ways, and from which level on: of its best machine, or of
 * a whole colony (SIZES). Whatever the rider chose stays. A new colony chooses again. */
export const PATHS = [
  { level: 10, ways: [{ name: "Night shift", note: "Always 50% more" }, { name: "Race crew", note: "Double for a day after each workout" }] },
  { level: 20, ways: [{ name: "Cabins", note: "Crew helps twice as much" }, { name: "Convoy", note: "Neighbors make 30% more" }] },
  { level: 35, ways: [{ name: "Tool shop", note: "Levels cost 30% less" }, { name: "Overdrive", note: "Overtime makes double" }] },
];
/** A colony has no neighbors, so its convoy goes home. */
export const wayOf = (path, way, colony) => (colony && path === 1 && way === 1 ? { name: "Convoy", note: "Outposts back home make 10% more" } : PATHS[path].ways[way]);
const [SHIFT, RACE, CABINS, CONVOY, HOME, TOOLS, OVERDRIVE] = [1.5, 2, 2, 1.3, 0.1, 0.3, 2];

/** What the first level of a building makes in an hour, and what its second level costs. The
 * power plant and the observatory only help. */
const GROWS = { makes: [16, 60, 220], costs: [600, 3600, 21000, 18000, 90000], more: [1.5, 1.5, 1.5, 4, 8] };
export const PLANT = 3;
export const DISH = 4;
/** The highest level of a building. */
export const tallest = (building) => (building === PLANT ? 10 : building === DISH ? 5 : TOP);
/** What one level of the power plant does for its own colony. */
const PLANT_HELPS = 0.2;
/** Every colony has to be built further away from home, so its levels cost more. */
const REMOTE = 0.12;
/** Stars further away have better ground, by the weeks of the way. */
export const groundOf = (weeks = 0) => (weeks >= 16 ? 1.5 : weeks >= 12 ? 1.25 : 1);
/** What the crew has learned: from each level back home, and from each one of a colony. */
const LEARNED = { home: 0.001, colony: 0.004 };
/** Who likes it there, by the number of the colony. */
const settlers = (number) => [number % 6, (number + 2) % 6];

const grows = (building, level) => (GROWS.makes[building] ?? 0) * level * 2 ** Math.floor(level / DOUBLE);
/** What the level after the first one costs, in the colony's own cargo. */
export const growthOf = (building, level, number = 0, off = 0) =>
  round(GROWS.costs[building] * GROWS.more[building] ** (level - 2) * (1 + REMOTE * number) * (1 - off));
/** What a level of a building that helps does, at a kind of world. */
export const gives = (building, level, next, world = 0) => {
  const times = better(world, building);
  const say = (by) => [level, next].filter(Boolean).map(by).join(" → ");
  return building === PLANT ? `Colony +${say((l) => 100 * PLANT_HELPS * times * l)}%` : building === DISH ? `${say((l) => times * supply(l))} crystal a week` : "";
};

/** The size that the star market counts (SIZES). */
const CITY = 3;
const city = ({ sizes }) => sizes.length > CITY;

const PLACE = new Map(WORKS.map(({ id }, i) => [id, i]));
const STAR_PLACE = new Map(PLACES.map((place) => [place.id, place]));
const BUILDING = new Map(BUILDINGS.map(({ id }, i) => [id, i]));

/** The entry as a step of the story below, or null if it doesn't matter here. */
function step(id, entry) {
  const { at } = entry;
  const [kind, where, what, level] = id.split("-");
  if (kind === "ride")
    return {
      at,
      power: (entry.sec === undefined ? WEEK * share(entry) : POWER * hoursOf(entry)) * plus(entry, "power"),
      hours: hoursOf(entry),
      scan: share(entry) * plus(entry, "scan"),
      sat: bonus(entry, "sat"),
      cargo: bonus(entry, "cargo"),
      grow: bonus(entry, "grow"),
    };
  if (kind === "part" || /^up\d$/.test(kind)) return { at, level: 1 };
  if (kind === "refit" || kind === "gear") return { at, level: 1, gear: true };
  if (kind === "project") return { at, spent: entry.paid?.cargo ?? 0 };
  if (kind === "built") return { at, built: where };
  if (kind === "stop") return STAR_PLACE.has(where) ? { at, opens: where } : null;
  if (kind === "job") return { at, who: entry.who, place: entry.place ?? null };
  if (kind === "salvage") return entry.hours || entry.days || entry.boost ? { at, ...entry } : null;
  if (!PLACE.has(where) && !STAR_PLACE.has(where)) return null;
  if (kind === "base") return { at, place: where, machine: BUILDING.get(what), level: 1, paid: 0 };
  if (kind === "path") return { at, place: where, path: +what, way: +level };
  return kind === "work" || kind === "grow" ? { at, place: where, machine: +what, level: +level, paid: entry.paid?.cargo ?? 0 } : null;
}
/** Entries never change, so each one is read once. */
const steps = new WeakMap();
/** What happened, in its order. */
function story(book) {
  const list = [];
  for (const id in book) {
    const entry = book[id];
    let read = steps.get(entry);
    if (read?.id !== id) steps.set(entry, (read = { id, known: step(id, entry) }));
    const { known } = read;
    if (!known) continue;
    // Nothing happens at a star before the arrival, even if the clocks of two devices differ.
    const arrival = STAR_PLACE.has(known.place) ? (book["stop-" + known.place]?.at ?? Infinity) : 0;
    list.push(known.at < arrival ? { ...known, at: arrival } : known);
  }
  return list.sort((a, b) => a.at - b.at || !!b.opens - !!a.opens);
}

/** What the machine that helps had done at a moment: its number for all of its levels. */
export function help(book, id, when) {
  let level = 0;
  while (book[`work-${id}-${HELP}-${level + 1}`]?.at <= when) level++;
  return HELPS[id].each * level;
}
/** The crystal that all observatories send in a week. */
export function supplies(book, when) {
  let sum = 0;
  for (const { id, world } of PLACES) {
    if (!(book[`base-${id}-dish`]?.at <= when)) continue;
    let level = 1;
    while (book[`grow-${id}-${DISH}-${level + 1}`]?.at <= when) level++;
    sum += better(world, DISH) * supply(level);
  }
  return sum;
}

/** Everything about the outposts and colonies at a moment, or null before the Moon. `since`
 * is an earlier moment: each place then says what it `made` from there on. */
export function works(book, now = Date.now(), since = now) {
  if (last?.book !== book || last.now !== now || last.since !== since) last = { book, now, since, state: replay(book, now, since) };
  return last.state;
}
/** The same is asked for several times in a row: by a page, by a purchase and by the rules. */
let last = null;

function replay(book, now, since) {
  if (!(book["stop-moon"]?.at <= now)) return null;
  /** `alone` is what a place makes by itself, `more` how many times more it is with
   * everything that helps, and `rate` both together. `over` is the rate of overtime. */
  const blank = (id, machines) => ({ id, levels: Array(machines).fill(0), ways: [], total: 0, alone: 0, more: 1, rate: 0, over: 0, made: 0, sizes: [] });
  const homes = WORKS.map(({ id }) => blank(id, 3));
  const colonies = [];
  const all = [...homes];
  const byId = new Map(homes.map((spot) => [spot.id, spot]));
  const jobs = new Map();
  let [cargo, ever, stars, boost, ship, scanned, finds] = [0, 0, 0, 0, 0, 0, 0];
  /** What the projects do (projects.mjs), by their ids. */
  const built = Object.fromEntries(PROJECTS.map(({ id }) => [id, 0]));
  /** What the ships' gear does that is always on, and the percent from satellites (refits.mjs). */
  const gear = { relays: 0, seeds: 0, academy: 0 };
  let sat = 0;
  let [from, until, race] = [-Infinity, -Infinity, -Infinity];
  let racing = false;
  /** Whether the rates have to be found again. Many levels are often bought at one moment. */
  let stale = true;

  /** Who works where. Two devices can each send somebody to a place, and then the later one stays. */
  const workers = () => {
    const at = new Map();
    for (const [who, job] of jobs) if (!(at.get(job.place)?.at > job.at)) at.set(job.place, { who, at: job.at });
    return (id) => at.get(id)?.who ?? null;
  };
  const helped = (id) => 1 + (HELPS[id].each * byId.get(id).levels[HELP]) / 100;
  const training = () => helped("mars") * (1 + gear.academy / 100);
  /** How many times more somebody makes at a place. */
  const times = (spot, who, people = training()) =>
    1 + (who === null ? 0 : (spot.home.includes(who) ? CREW.home : CREW.any) * people * (spot.ways[1] === 0 ? CABINS : 1));
  homes.forEach((spot, i) => (spot.home = WORKS[i].home));

  function refresh() {
    stale = false;
    const worker = workers();
    const [neptune, belt, saturn] = ["neptune", "belt", "saturn"].map(helped);
    const people = training();
    const convoys = colonies.filter(({ ways }) => ways[1] === 1).length;
    const home = (1 + built.telescope * finds) * (1 + built.shipyard * ship) * (1 + built.reactor) * (1 + sat / 100);
    const away = (1 + built.gate) * (1 + built.market * colonies.filter(city).length) * (1 + (sat * gear.relays) / 10000);
    let known = 0;
    for (const [i, spot] of homes.entries()) {
      known += LEARNED.home * (spot.levels[0] + spot.levels[1]);
      spot.more =
        home * neptune * (1 + (STAR * stars) / 100) * (i < 2 ? belt : i < 4 ? saturn : 1) * (1 + HOME * convoys) *
        (homes[i - 1]?.ways[1] === 1 ? CONVOY : 1) * (homes[i + 1]?.ways[1] === 1 ? CONVOY : 1);
    }
    for (const spot of colonies) {
      spot.known = 1 + known;
      known += LEARNED.colony * (1 + gear.seeds / 100) * spot.total;
      spot.more = away * spot.known * spot.ground * (1 + PLANT_HELPS * better(spot.world, PLANT) * spot.levels[PLANT]);
    }
    for (const spot of all) {
      spot.more *= (1 + boost / 100) * times(spot, worker(spot.id), people) * (spot.ways[0] === 0 ? SHIFT : spot.ways[0] === 1 && racing ? RACE : 1);
      spot.rate = spot.alone * spot.more;
      spot.over = spot.rate * (spot.ways[2] === 1 ? OVERDRIVE : 1);
    }
  }
  const make = (hours, late, over, first = 0) => {
    if (stale) refresh();
    for (const [i, spot] of all.entries()) {
      if (i < first) continue;
      const sum = (over ? spot.over : spot.rate) * hours;
      if (i < homes.length) cargo += sum;
      else spot.cargo += sum;
      ever += sum;
      if (late) spot.made += sum;
    }
  };
  /** Lets them work until a moment. */
  const work = (to) => {
    if (racing && race < to) {
      run(race);
      racing = false;
      stale = true;
    }
    run(to);
  };
  const run = (to) => {
    const end = Math.min(to, until);
    const middle = Math.max(from, Math.min(end, since));
    if (middle > from) make((middle - from) / HOUR, false);
    if (end > middle) make((end - middle) / HOUR, true);
    from = Math.max(from, to);
  };
  /** More power. What doesn't fit into the store is made at once. */
  const charge = (at, days) => {
    until = Math.max(until, at) + DAY * days * helped("uranus");
    const over = until - (at + STORE * DAY);
    if (over <= 0) return;
    until -= over;
    make(over / HOUR, at >= since, true);
  };

  for (const step of story(book)) {
    if (step.at > now) break;
    work(step.at);
    const spot = byId.get(step.place);
    if (step.power !== undefined) {
      race = step.at + DAY;
      if (!racing && all.some(({ ways }) => ways[0] === 1)) {
        racing = true;
        stale = true;
      }
      // The rides also scan the sky (atlas.mjs).
      scanned += step.scan;
      const found = Math.min(FINDS.length, Math.floor(scanned + 1e-6));
      stale ||= found > finds && built.telescope > 0;
      finds = found;
      if (step.sat) {
        sat += step.sat;
        stale = true;
      }
      charge(step.at, step.power);
      const brings = built.elevator * 100 * step.hours + step.cargo;
      if (brings) make(brings, step.at >= since);
      // The garden ship's cargo is for the colonies. Before the first one, it's for everybody.
      if (step.grow) make(step.grow, step.at >= since, false, colonies.length ? homes.length : 0);
      continue;
    }
    if (step.opens) {
      const { name, weeks, world } = STAR_PLACE.get(step.opens);
      const number = colonies.length;
      const colony = { ...blank(step.opens, BUILDINGS.length), name, number, at: step.at, cargo: 0, world, ground: groundOf(weeks), home: settlers(number), sizes: [step.at] };
      colonies.push(colony);
      all.push(colony);
      byId.set(step.opens, colony);
    } else if (step.built) built[step.built] += PROJECTS.find(({ id }) => id === step.built).each / 100;
    else if (step.spent !== undefined) cargo -= step.spent;
    else if (step.level && !step.place) {
      ship++;
      if (step.gear) for (const id in gear) gear[id] = geared(book, id, step.at);
    }
    else if (step.hours) make(step.hours, step.at >= since);
    else if (step.days) charge(step.at, step.days);
    else if (step.boost) boost += step.boost;
    else if (step.who !== undefined) jobs.set(step.who, { place: step.place, at: step.at });
    else if (step.path !== undefined) {
      if (spot) spot.ways[step.path] ??= step.way;
      if (step.path === 0 && step.way === 1) racing = race > step.at;
    } else if (step.level) {
      // A star that isn't reached on this device yet.
      if (!spot) continue;
      if (spot.number === undefined) cargo -= step.paid;
      else {
        spot.cargo -= step.paid;
        if (step.level === 1) stars++;
      }
      const had = spot.levels[step.machine];
      if (step.level <= had) continue;
      spot.levels[step.machine] = step.level;
      spot.total += step.level - had;
      spot.alone = spot.levels.reduce((sum, level, i) => sum + (spot.number === undefined ? makes(PLACE.get(spot.id), i, level) : better(spot.world, i) * grows(i, level)), 0);
      if (spot.number !== undefined) for (let size = spot.sizes.length; size <= sizeOf(spot.total); size++) spot.sizes[size] = step.at;
    }
    stale = true;
  }
  work(now);
  if (stale) refresh();
  const worker = workers();

  const saves = (spot) => (spot.ways[2] === 0 ? TOOLS : 0);
  /** The choice that a place has to make now, or null. */
  const asks = (spot, reached) => {
    const path = PATHS.findIndex((_, i) => spot.ways[i] === undefined);
    return path >= 0 && reached(path) ? path : null;
  };
  const shown = (spot) => ({
    id: spot.id,
    levels: spot.levels,
    ways: PATHS.map((_, i) => spot.ways[i] ?? null),
    rate: spot.rate,
    made: spot.made,
    who: worker(spot.id),
    /** How many times more each of the crew makes here. */
    times: (who) => times(spot, who),
  });
  /** What the next level costs, and how many there's cargo for now, up to the one that makes
   * twice as much. What only helps gets one at a time. */
  const prices = (level, last, cargo, helps, costOf) => {
    if (level >= last) return { cost: null, many: 0, sum: 0 };
    const cost = costOf(level + 1);
    const end = helps ? level + 1 : Math.min(last, (Math.floor(level / DOUBLE) + 1) * DOUBLE);
    let [many, sum] = [1, cost];
    while (level + many < end && sum + costOf(level + many + 1) <= cargo) sum += costOf(level + ++many);
    return { cost, many, sum };
  };
  const cold = (HELPS.pluto.each * byId.get("pluto").levels[HELP]) / 100;
  const places = homes.map((spot, index) => {
    const at = book["stop-" + spot.id]?.at ?? null;
    return {
      ...WORKS[index],
      ...shown(spot),
      index,
      at,
      open: at !== null && at <= now,
      asks: asks(spot, (path) => Math.max(spot.levels[0], spot.levels[1]) >= PATHS[path].level),
      /** What each machine makes in an hour now, and what its next level would add. */
      machines: WORKS[index].machines.map((name, machine) => {
        const level = spot.levels[machine];
        return {
          name,
          level,
          makes: makes(index, machine, level) * spot.more,
          more: (makes(index, machine, level + 1) - makes(index, machine, level)) * spot.more,
          ...prices(level, most(machine), cargo, machine === HELP, (level) => priceOf(index, machine, level, 1 - (1 - cold) * (1 - saves(spot)))),
        };
      }),
    };
  });
  return {
    cargo: Math.max(0, cargo),
    /** Everything that was ever made. */
    all: ever,
    rate: homes.reduce((sum, { rate }) => sum + rate, 0),
    places,
    /** Until when there is power, and whether there is some now. */
    until,
    on: until > now,
    /** Until when a race crew makes more. */
    race: race > now ? race : null,
    boost,
    /** What some of the projects count. */
    finds,
    ship,
    cities: colonies.filter(city).length,
    /** In the order in which the rider reached their stars. */
    colonies: colonies.map((spot) => ({
      ...STAR_PLACE.get(spot.id),
      ...shown(spot),
      number: spot.number,
      at: spot.at,
      cargo: Math.max(0, spot.cargo),
      total: spot.total,
      size: spot.sizes.length - 1,
      /** When it got each of its sizes. */
      sizes: spot.sizes,
      ground: spot.ground,
      known: spot.known,
      asks: asks(spot, (path) => spot.sizes.length > path + 1),
      machines: BUILDINGS.map(({ name }, building) => {
        const level = spot.levels[building];
        return {
          name,
          level,
          makes: better(spot.world, building) * grows(building, level) * spot.more,
          more: better(spot.world, building) * (grows(building, level + 1) - grows(building, level)) * spot.more,
          /** The first level costs fuel, alloy and crystal instead (rules.mjs). */
          ...prices(level || Infinity, tallest(building), spot.cargo, building >= PLANT, (level) => growthOf(building, level, spot.number, 1 - (1 - saves(spot)) * (1 - (WORLDS[spot.world].off ?? 0)))),
        };
      }),
    })),
  };
}

const find = (state, id) => state?.places.find((spot) => spot.id === id && spot.open) ?? state?.colonies.find((spot) => spot.id === id);
/** The entry for the next level of a machine at a place, or of a building of a colony.
 * `all` buys as many as there's cargo for, up to the one that makes twice as much. */
export function upgrade(book, id, machine, all = false, now = Date.now()) {
  const state = works(book, now);
  const spot = find(state, id);
  const { cost, many, sum, level } = spot?.machines[machine] ?? { cost: null };
  if (cost === null || cost > (spot.cargo ?? state.cargo)) return {};
  return { [`${spot.number === undefined ? "work" : "grow"}-${id}-${machine}-${level + (all ? many : 1)}`]: { at: now, paid: { cargo: all ? sum : cost } } };
}

/** The entry for the way that a place takes. */
export function choose(book, id, way, now = Date.now()) {
  const spot = find(works(book, now), id);
  return (spot?.asks ?? null) === null || !PATHS[spot.asks].ways[way] ? {} : { [`path-${id}-${spot.asks}-${way}`]: { at: now } };
}

/** The entries that send somebody to a place. Whoever worked there takes over their old one. */
export function send(book, who, id, now = Date.now()) {
  const state = works(book, now);
  const spot = find(state, id);
  if (!spot || spot.who === who) return {};
  const old = [...state.places, ...state.colonies].find((spot) => spot.who === who);
  return {
    [`job-${who}-${now}`]: { at: now, who, place: id },
    ...(spot.who !== null && { [`job-${spot.who}-${now}`]: { at: now, who: spot.who, place: old?.id ?? null } }),
  };
}

/** 950, 1.2k, 34k, 5.6M: large numbers in a few letters. With `digits`, always so many
 * behind the point. */
export function short(n, digits) {
  if (n < 1000) return String(Math.floor(n));
  const size = Math.min(SHORT.length - 1, Math.floor(Math.log10(n) / 3 + 1e-9));
  const part = n / 1000 ** size;
  // Never more than there is, or something would seem affordable too early.
  const cut = (d) => Math.floor(part * 10 ** d + 1e-6) / 10 ** d;
  return (digits ? cut(digits).toFixed(digits) : String(cut(part < 100 ? 1 : 0))) + SHORT[size];
}
const SHORT = ["", "k", "M", "B", "T", "Q", "Qi", "Sx", "Sp", "Oc"];
