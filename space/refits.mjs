// What makes the ships different. Each one has a job of its own, and does it on every ride
// that the rider flies with it. The longer it's flown, the more often it can be refitted, up
// to six times. Every refit takes a step on one of the ship's two paths: another shape, and
// something that no other ship can do, which then goes up to level 10.
//
// It's all by time, never by watts. The rider's choices are entries in the log
// book: `fly-<time>` is the ship for the rides from then on, `refit-<ship>-<path>-<step>` a
// refit, `gear-<id>-<level>` a level, and `hull-<time>` the shape to show. What a ship did
// on a ride is in the entry of the ride (`plus_…`), so later changes don't touch it.
// docs/space-game.md has more.
import { atlas } from "./atlas.mjs";
import { bonus, share } from "./rides.mjs";

const DAY = 86400000;
/** The ids of the six parts (PARTS in rules.mjs). */
export const SIX = ["engine", "tanks", "power", "habitat", "shield", "comms"];
export const STEPS = 3;
/** The highest level of what a refit brings. */
export const TOP = 10;

/** The satellites of a full week of the rider's own. */
const ORBIT = 4;
/** In the order of SHIPS (rules.mjs). `job` is what the ship does by itself. `gear` is what
 * each step of a path brings: `first` at level 1, and `each` more with every level. What is
 * `always` on also helps on rides with another ship. */
export const FLEET = [
  {
    id: "plane",
    job: { does: 20, say: (n) => `Flies ${n}% further` },
    paths: [
      {
        id: "racer",
        name: "Racer",
        gear: [
          { id: "afterburner", name: "Afterburner", first: 20, each: 3, say: (n) => `First hour of a workout: ${n}% further` },
          { id: "slingshot", name: "Slingshot", first: 20, each: 3, say: (n) => `Two weeks after an arrival: ${n}% further` },
          { id: "warp", name: "Warp drive", first: 0.5, each: 0.15, say: (n) => `${n}% further for every place reached` },
        ],
      },
      {
        id: "explorer",
        name: "Explorer",
        gear: [
          { id: "probes", name: "Probes", first: 30, each: 6, say: (n) => `Atlas finds come ${n}% faster` },
          { id: "drones", name: "Drones", first: 30, each: 6, say: (n) => `Crew finds come ${n}% faster` },
          { id: "lab", name: "Laboratory", first: 5, each: 2, say: (n) => `${n} crystal for every atlas find` },
        ],
      },
    ],
  },
  {
    id: "rocket",
    job: { does: 20, say: (n) => `Projects go ${n}% faster` },
    paths: [
      {
        id: "builder",
        name: "Builder",
        gear: [
          { id: "cranes", name: "Cranes", first: 20, each: 4, say: (n) => `Projects go ${n}% faster` },
          { id: "welders", name: "Welders", first: 40, each: 8, say: (n) => `After the first hour: projects ${n}% faster` },
          { id: "prefab", name: "Prefab parts", always: true, first: 200, each: 80, say: (n) => `${n} alloy for every finished project level` },
        ],
      },
      {
        id: "launcher",
        name: "Launcher",
        gear: [
          { id: "satellites", name: "Satellites", first: 0.1, each: 0.03, say: (n) => `${ORBIT} every full week. Each: outposts +${n}% for good` },
          { id: "relays", name: "Relays", always: true, first: 10, each: 10, say: (n) => `Satellites also help colonies, ${n}% as much` },
          { id: "mirrors", name: "Mirrors", always: true, first: 2, each: 1, say: (n) => `100 satellites send ${n} crystal a week` },
        ],
      },
    ],
  },
  {
    id: "hauler",
    job: { does: 1, say: (n) => `Every hour brings ${n === 1 ? "one hour" : n + " hours"} of cargo` },
    paths: [
      {
        id: "tanker",
        name: "Tanker",
        gear: [
          { id: "bunkers", name: "Bunkers", first: 20, each: 4, say: (n) => `Training pays ${n}% more fuel` },
          { id: "generators", name: "Generators", first: 30, each: 6, say: (n) => `Training gives ${n}% more power` },
          { id: "refinery", name: "Refinery", always: true, first: 10, each: 4, say: (n) => `Fuel for projects ${n}% cheaper` },
        ],
      },
      {
        id: "trader",
        name: "Trader",
        gear: [
          { id: "containers", name: "Containers", first: 1, each: 1, say: (n) => `Every hour brings ${n} more ${n === "1" ? "hour" : "hours"} of cargo` },
          { id: "auction", name: "Auction", first: 20, each: 4, say: (n) => `Training pays ${n}% more alloy` },
          { id: "route", name: "Trade route", first: 2, each: 0.5, say: (n) => `Every hour brings ${n} crystal` },
        ],
      },
    ],
  },
  {
    id: "ring",
    job: { does: 20, say: (n) => `Pays up to ${n}% more as the week fills` },
    paths: [
      {
        id: "garden",
        name: "Garden",
        gear: [
          { id: "greenhouses", name: "Greenhouses", first: 2, each: 1, say: (n) => `Every hour brings ${n} hours of colony cargo` },
          { id: "seeds", name: "Seed bank", always: true, first: 20, each: 8, say: (n) => `Colonies learn ${n}% more from each other` },
          { id: "cradle", name: "Cradle", always: true, first: 20, each: 10, say: (n) => `Growing colonies pay ${n}% more` },
        ],
      },
      {
        id: "city",
        name: "City",
        gear: [
          { id: "plaza", name: "Plaza", first: 10, each: 4, say: (n) => `Another ${n}% as the week fills` },
          { id: "theater", name: "Theater", always: true, first: 30, each: 10, say: (n) => `Full weeks pay ${n}% more` },
          { id: "academy", name: "Academy", always: true, first: 10, each: 3, say: (n) => `Crew helps ${n}% more at outposts` },
        ],
      },
    ],
  },
];
const [PLANE, ROCKET, HAULER, RING] = [0, 1, 2, 3];
const PART_IDS = FLEET.map(({ id }) => SIX.map((part) => `part-${id}-${part}`));
const GEAR = new Map(FLEET.flatMap(({ paths }, ship) => paths.flatMap(({ gear }, path) => gear.map((one, i) => [one.id, { ...one, ship, path, step: i + 1 }]))));

/** The weeks that a ship has to be flown before each of its refits. As for a voyage, they are
 * weeks of the rider's own, so riding more gets there sooner. */
export const FLOWN = [3, 8, 16, 28, 44, 62];
/** What each refit costs on the first ship, as [alloy, crystal]. */
const REFITS = [[150, 50], [350, 100], [700, 200], [1200, 350], [1800, 500], [2600, 700]];
/** What level 2 of the first gear costs is LEVEL times 2 to the power of STEEP. The gear of
 * later steps costs FARTHER more, and a little crystal comes with it. */
const [LEVEL, STEEP, FARTHER, CRYSTAL] = [55, 1.3, 0.35, 0.3];
/** The other ships cost so many times as much. */
const TIMES = [1, 1.2, 1.4, 1.6];

const round = (n, to) => Math.round(n / to) * to;
/** `number` is 0 for a ship's first refit. `off` is what the workshop on the Moon saves. */
export const refitCost = (ship, number, off = 0) => {
  const [alloy, crystal] = REFITS[number].map((n) => round(n * TIMES[ship], 10));
  return { fuel: 0, alloy: Math.round(alloy * (1 - off)), crystal };
};
export const gearCost = (id, level, off = 0) => {
  const { ship, step } = GEAR.get(id);
  const alloy = round(LEVEL * level ** STEEP * TIMES[ship] * (1 + FARTHER * (step - 1)), 10);
  return { fuel: 0, alloy: Math.round(alloy * (1 - off)), crystal: round(alloy * CRYSTAL, 5) };
};

export const refitId = (ship, path, step) => `refit-${FLEET[ship].id}-${FLEET[ship].paths[path].id}-${step}`;
export const gearId = (id, level) => `gear-${id}-${level}`;

/** The level of a piece of gear at a moment. The refit that brings it is its first one. */
export function gearLevel(book, id, when = Infinity) {
  const { ship, path, step } = GEAR.get(id);
  if (!(book[refitId(ship, path, step)]?.at <= when)) return 0;
  let level = 1;
  while (level < TOP && book[gearId(id, level + 1)]?.at <= when) level++;
  return level;
}
const number = (id, level) => {
  const { first, each } = GEAR.get(id);
  return level ? +(first + each * (level - 1)).toFixed(2) : 0;
};
/** What a piece of gear does at a moment, as a number. 0 without it. */
export const helps = (book, id, when) => number(id, gearLevel(book, id, when));
/** What it does at a level, or what changes from there to the `next` one. */
export const does = (id, level, next) => GEAR.get(id).say([level, next].filter(Boolean).map((l) => number(id, l)).join(" → "));

/** When a ship had all six of its parts, or never. */
const complete = (book, ship) => Math.max(...PART_IDS[ship].map((id) => book[id]?.at ?? Infinity));
/** Which ship flies at a moment, from what the rider chose. Without a choice it's the newest
 * one with all six parts. */
export function flights(book) {
  const ready = FLEET.map((_, ship) => complete(book, ship));
  const chosen = [];
  for (const id in book) if (id.startsWith("fly-")) chosen.push(book[id]);
  chosen.sort((a, b) => a.at - b.at);
  return (when) => chosen.findLast(({ at }) => at <= when)?.ship ?? Math.max(0, ready.findLastIndex((at) => at <= when));
}

/** The hours of a ride that were in its first one, as a part of all. */
const early = (hours) => (hours > 1 ? 1 / hours : 1);

/** What the ship does on a ride, as the ride's entry keeps it: percent more of the `way`,
 * for a project (`build`), of `power`, and for the atlas (`scan`) and the crew (`finds`), hours
 * of `cargo` and of the colonies' (`grow`), and percent from satellites (`sat`). `pay` is how
 * many times more fuel and alloy it pays, and how much crystal comes on top. */
export function flight(book, { start, hours, part, week }) {
  const ship = flights(book)(start);
  const has = (id) => helps(book, id, start);
  const plus = {};
  const pay = { fuel: 1, alloy: 1, crystal: 0 };
  // Its job starts with the last of its six parts.
  if (complete(book, ship) > start) return { ship, plus, pay };
  const { does } = FLEET[ship].job;
  if (ship === PLANE) {
    const places = Object.keys(book).filter((id) => id.startsWith("stop-") && book[id].at <= start);
    const fresh = places.some((id) => book[id].at > start - 14 * DAY);
    plus.way = does + has("afterburner") * early(hours) + (fresh ? has("slingshot") : 0) + has("warp") * places.length;
    plus.scan = has("probes");
    plus.finds = has("drones");
    if (has("lab")) {
      const sky = atlas(book);
      if (!sky.all) pay.crystal = has("lab") * Math.floor(sky.part + part * (1 + plus.scan / 100) + 1e-6);
    }
  } else if (ship === ROCKET) {
    plus.build = does + has("cranes") + has("welders") * (1 - early(hours));
    plus.sat = has("satellites") * ORBIT * part;
  } else if (ship === HAULER) {
    plus.cargo = (does + has("containers")) * hours;
    plus.power = has("generators");
    pay.fuel += has("bunkers") / 100;
    pay.alloy += has("auction") / 100;
    pay.crystal = has("route") * hours;
  } else if (ship === RING) {
    // How full the week is with this ride.
    let full = part;
    for (const id in book) if (id.startsWith("ride-") && book[id].week === week && book[id].at <= start) full += share(book[id]);
    plus.week = (does + has("plaza")) * Math.min(1, full);
    pay.fuel += plus.week / 100;
    pay.alloy += plus.week / 100;
    plus.grow = has("greenhouses") * hours;
  }
  for (const name in plus) if (!(plus[name] = +plus[name].toFixed(2))) delete plus[name];
  return { ship, plus, pay };
}

/** The satellites, and the percent that they do for the outposts together. */
export function satellites(book, when = Infinity) {
  let [count, percent] = [0, 0];
  for (const id in book) {
    const sat = bonus(book[id], "sat");
    if (!sat || book[id].at > when) continue;
    count += ORBIT * share(book[id]);
    percent += sat;
  }
  return { count: Math.floor(count + 1e-6), percent };
}
/** The crystal that the mirrors send in a week. */
export const mirrored = (book, when) => Math.floor((satellites(book, when).count * helps(book, "mirrors", when)) / 100);

/** How many times faster the ship that flies now gets to a star, or builds a project, on a
 * ride of an hour. */
export function speed(book, name, now) {
  return 1 + (flight(book, { start: now, hours: 1, part: 0 }).plus[name] ?? 0) / 100;
}

/** The ships for the screens: how long each one was flown, and how far it is on its paths. */
export function fleet(book, now = Date.now()) {
  const at = flights(book);
  const weeks = FLEET.map(() => 0);
  for (const id in book) if (id.startsWith("ride-")) weeks[book[id].ship ?? at(book[id].at)] += share(book[id]);
  // The shape is that of the last refit, or what the rider chose after it.
  const shown = FLEET.map(() => null);
  const show = ({ at, ship, path, step }) => {
    if (!(shown[ship]?.at > at)) shown[ship] = { at, path, step };
  };
  for (const { ship, path, step } of GEAR.values()) {
    const refit = book[refitId(ship, path, step)];
    if (refit) show({ at: refit.at, ship, path, step });
  }
  for (const id in book) if (id.startsWith("hull-")) show(book[id]);
  const flying = at(now);
  return FLEET.map(({ job, paths }, ship) => {
    const all = paths.map(({ id, name, gear }, path) => {
      const levels = gear.map((one) => gearLevel(book, one.id));
      return { id, name, path, step: levels.filter(Boolean).length, gear: gear.map((one, i) => ({ ...one, level: levels[i] })) };
    });
    const refits = all.reduce((sum, { step }) => sum + step, 0);
    return {
      flying: ship === flying,
      ready: complete(book, ship) <= now,
      job: job.say(job.does),
      weeks: weeks[ship],
      paths: all,
      refits,
      /** The weeks that the next refit asks for, or null after the last one. */
      needs: FLOWN[refits] ?? null,
      /** The shape that it has: a path and a step, or null before the first refit. */
      form: shown[ship] && { path: shown[ship].path, step: shown[ship].step },
    };
  });
}
/** What the ship did on a ride, in a few words. */
export function did(ride, { building, colonies }) {
  const plus = Object.fromEntries(["way", "build", "sat", "cargo", "week", "grow"].map((name) => [name, bonus(ride, name)]));
  const n = (name) => +plus[name].toFixed(plus[name] < 10 ? 1 : 0);
  const hours = (n) => `${n} ${n === 1 ? "hour" : "hours"}`;
  const words = [
    plus.way && `${n("way")}% further`,
    plus.build && building && `Project ${n("build")}% faster`,
    plus.sat && `Outposts +${n("sat")}%`,
    plus.cargo && `${hours(n("cargo"))} of cargo`,
    plus.week && `${n("week")}% more`,
    plus.grow && `${hours(n("grow"))} of ${colonies ? "colony " : ""}cargo`,
  ];
  return words.filter(Boolean);
}
/** "Racer Mk III": the name of a shape. */
export const nameOf = (ship, { path, step }) => `${FLEET[ship].paths[path].name} Mk ${MARKS[step - 1]}`;
export const MARKS = ["II", "III", "IV"];
