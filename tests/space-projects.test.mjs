// The projects that rides build, and what each kind of world does for its colony.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readItem } from "../shared/checks.ts";
import { better, BUILDINGS, PLACES, WORLDS } from "../space/outposts.mjs";
import { BEST, COMPLETE, costOf, does, FUEL, gain, payable, PROJECTS, projects, weeksOf } from "../space/projects.mjs";
import { begin, burn, settle, shipState, STOPS } from "../space/rules.mjs";
import { salvage } from "../space/salvage.mjs";
import { gives, growthOf, supplies, upgrade, works } from "../space/works.mjs";

const HOUR = 3600000;
const DAY = 24 * HOUR;
const START = new Date("2027-01-04T18:00:00").getTime();
const at = (day) => START + day * DAY;
/** A ride of an hour that is this part of the rider's own week. */
const ride = (day, part = 1, more = {}) => ({ ["ride-" + day]: { at: at(day), week: "2027-01-04", sec: 3600, of: 60 / part, fuel: 0, alloy: 0, crystal: 0, ...more } });
const moon = { "stop-moon": { at: START } };
const everywhere = Object.fromEntries(STOPS.map(({ id }) => ["stop-" + id, { at: START }]));
const rich = { "week-gift": { at: START, fuel: 1e6, alloy: 1e6, crystal: 1e6 }, "work-oort-0-60": { at: START, paid: { cargo: 0 } } };
/** Levels that are there already. */
const built = (id, levels, when = START) =>
  Object.fromEntries(Array.from({ length: levels }, (_, i) => [[`project-${id}-${i + 1}`, { at: when, paid: {} }], [`built-${id}-${i + 1}`, { at: when }]]).flat());
/** Levels that were ridden for. */
const earned = (id, levels) => ({
  ...built(id, levels),
  ...ride(0.1, Array.from({ length: levels }, (_, i) => weeksOf(i + 1)).reduce((sum, n) => sum + n, 0)),
});
const settled = (book, day) => ({ ...book, ...settle(book, { rides: [], plans: {}, planMeta: null, now: at(day), today: "2027-01-05" }) });
const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

test("Every project has its drawing, a price for each level, and says what it does", () => {
  const rows = JSON.parse(readFileSync(new URL("../space/art/projects.json", import.meta.url)));
  assert.equal(Object.keys(rows).length, PROJECTS.length);
  assert.equal(new Set(PROJECTS.map(({ id }) => id)).size, PROJECTS.length);
  for (const [index, { at }] of PROJECTS.entries()) {
    assert.ok(typeof at === "number" || STOPS.some(({ id }) => id === at));
    for (let level = 1; level <= BEST; level++) {
      const cost = Object.entries(costOf(index, level));
      assert.ok(cost.length && cost.every(([, n]) => n > 0) && weeksOf(level) >= 1);
    }
    for (let level = COMPLETE + 1; level <= BEST; level++) assert.ok(costOf(index, level).crystal > costOf(index, level - 1).crystal);
  }
  assert.equal(does(0, 1), "Outposts +0.5% for every find");
  assert.equal(does(0, 1, 2), "Outposts +0.5 → 1% for every find");
});

test("The first project comes with the Moon, and the others with their places", () => {
  const ids = (book) => projects(book, at(1))?.list.map(({ id }) => id);
  assert.equal(ids({}), undefined);
  assert.deepEqual(ids(moon), ["telescope"]);
  assert.deepEqual(ids({ ...moon, "stop-mars": { at: START } }), ["telescope", "elevator"]);
  assert.equal(ids(everywhere).length, PROJECTS.length - 1, "The market needs a second star");
  const all = projects({ ...everywhere, "stop-vega": { at: START + 1 } }, at(1)).list;
  assert.deepEqual(all.slice(-2).map(({ site }) => [site.id, site.number]), [["centauri", 0], ["vega", 1]]);
});

test("The rider pays once, and one is built at a time", () => {
  const book = { ...everywhere, ...rich, ...ride(0) };
  const now = at(3);
  assert.deepEqual(begin({ ...moon, ...ride(0) }, "telescope", now), {}, "There's no cargo for it");
  assert.deepEqual(begin(book, "market", now), {}, "There's no second star");
  const begun = { ...book, ...begin(book, "elevator", now) };
  assert.deepEqual(begun["project-elevator-1"], { at: now, paid: costOf(1, 1) });
  close(works(book, now).cargo - works(begun, now).cargo, costOf(1, 1).cargo);
  assert.deepEqual([projects(begun, now).next.id, projects(begun, now).next.name], ["elevator", "Space elevator"]);
  assert.deepEqual(begin(begun, "telescope", now), {});
  assert.deepEqual(begin(begun, "elevator", now), {});
  // From level 3 on it's crystal and alloy from the ship.
  const third = begin({ ...book, ...built("telescope", 2) }, "telescope", now)["project-telescope-3"];
  assert.deepEqual(third.paid, costOf(0, 3));
  const has = (book) => shipState(book, now).has;
  assert.equal(has({ ...book, "project-telescope-3": third }).crystal, has(book).crystal - third.paid.crystal);
  assert.ok(payable({ crystal: 5 }, { crystal: 5 }) && !payable({ crystal: 5, alloy: 1 }, { crystal: 5, alloy: 0 }) && !payable(null, {}));
});

test("Rides build it, by the rider's own week, and the one that finishes it has its time", () => {
  const book = { ...moon, ...earned("telescope", 1), "project-telescope-2": { at: at(0.2), paid: {} } };
  const part = (more, day = 20) => projects({ ...book, ...more }, at(day)).next.part;
  const weeks = weeksOf(2);
  assert.equal(part({}), 0, "Without rides it waits");
  close(part(ride(1, 0.5)), 0.5 / weeks);
  close(part(ride(1, 0.5, { fuel: 900, done: true })), 0.5 / weeks);
  close(part({ ...ride(1, 0.5), ...ride(2, 0.9) }), 1.4 / weeks);
  const all = Object.assign({}, ...Array.from({ length: weeks }, (_, i) => ride(i + 1)));
  const done = settled({ ...book, ...all }, 20);
  assert.equal(done["built-telescope-2"].at, at(weeks));
  assert.equal(settled({ ...book, ...all }, weeks - 0.5)["built-telescope-2"], undefined);
  assert.equal(projects(done, at(20)).next, null);
  assert.equal(projects(done, at(20)).list[0].level, 2);
});

test("Of the riding before the choice, at most half a week counts", () => {
  const book = { ...moon, ...built("telescope", 1), ...ride(1), ...ride(2), "project-telescope-2": { at: at(3), paid: {} } };
  close(projects(book, at(4)).next.part, 0.5 / weeksOf(2));
  // What one project had, the next one doesn't get again.
  const next = { ...book, ...ride(4, weeksOf(2) - 0.5), "built-telescope-2": { at: at(4) }, "project-telescope-3": { at: at(5), paid: {} } };
  assert.equal(projects(next, at(6)).next.part, 0);
});

test("Two devices that each chose one build both, one after the other", () => {
  const book = { ...everywhere, "project-elevator-1": { at: at(2), paid: {} }, "project-telescope-1": { at: at(1), paid: {} }, ...ride(3) };
  const both = settled(book, 4);
  assert.equal(both["built-telescope-1"].at, at(3));
  assert.equal(projects(both, at(4)).next.id, "elevator");
  assert.equal(settled({ ...both, ...ride(5) }, 6)["built-elevator-1"].at, at(5));
  assert.deepEqual(projects(Object.fromEntries(Object.entries(both).reverse()), at(4)).next, projects(both, at(4)).next);
});

test("From Alpha Centauri on, fuel makes a level a week shorter, and more each time", () => {
  const fuel = (n) => ({ "week-fuel": { at: at(0.5), fuel: n, far: n, alloy: 0, crystal: 0 } });
  const book = { ...everywhere, ...fuel(1e6), ...earned("telescope", 3), "project-telescope-4": { at: at(0.2), paid: {} } };
  const now = at(1);
  const { "stop-centauri": _, ...before } = book;
  assert.deepEqual(burn(before, now), {});
  const once = { ...book, ...burn(book, now) };
  assert.deepEqual(once["burn-telescope-4-1"].paid, { fuel: FUEL });
  close(projects(once, now).next.part, 1 / weeksOf(4));
  const twice = burn(once, now);
  assert.deepEqual(twice["burn-telescope-4-2"].paid, { fuel: 2 * FUEL });
  // The last week is always ridden.
  let all = once;
  while (Object.keys(burn(all, now)).length) all = { ...all, ...burn(all, now) };
  assert.equal(projects(all, now).next.left, 1);
  assert.deepEqual(burn({ ...book, ...fuel(FUEL - 1) }, now), {});
});

test("Each project does what it says, from when it was built", () => {
  const now = at(2);
  const book = { ...everywhere, "stop-vega": { at: START + 1 }, ...ride(0, 1, { sec: 5 * 3600 }), "work-moon-0-10": { at: START, paid: {} }, "part-rocket-engine": { at: START }, "up2-rocket-engine": { at: START }, "base-vega-pad": { at: START + 2, paid: {} }, "grow-vega-0-70": { at: START + 3, paid: {} } };
  const [home, away] = [(more) => works({ ...book, ...more }, now).places[0].rate, (more) => works({ ...book, ...more }, now).colonies[1].rate];
  const { finds, ship, cities } = works(book, now);
  assert.deepEqual([finds, ship, cities], [5, 2, 1]);
  close(home(built("telescope", 4)), home({}) * (1 + 0.02 * finds));
  close(home(built("shipyard", 4)), home({}) * (1 + 0.02 * ship));
  close(home(built("reactor", 2)), home({}) * 2);
  close(away(built("gate", 2)), away({}) * 1.5);
  close(away(built("market", 2)), away({}) * 1.1);
  close(away(built("reactor", 2)), away({}));
  assert.equal(shipState({ ...book, ...built("station", 2) }, now).pays.crystal, Math.round(shipState(book, now).pays.crystal * 1.1));
  // The elevator needs a ride, and brings what the outposts make in some hours.
  const later = ride(1, 1, { sec: 7200 });
  const cargo = (more) => works({ ...book, ...later, ...more }, now).cargo;
  close(cargo(built("elevator", 3)) - cargo({}), 2 * 6 * home({}));
  close(cargo(built("elevator", 3, at(1.5))), cargo({}));
  const brought = (more) => salvage({ ...moon, ...ride(1, 1, { sec: 8 * 3600 }), ...more }).all;
  assert.deepEqual([brought({}), brought(built("hangar", 5))], [2, 3]);
  assert.deepEqual([gain(built("hangar", 5), "hangar", now), gain(built("hangar", 5), "hangar", START - 1)], [50, 0]);
});

test("The account and a backup keep projects", () => {
  const book = { "project-telescope-1": { at: START, paid: { cargo: 2000 } }, "built-telescope-1": { at: START }, "burn-telescope-4-1": { at: START, paid: { fuel: 2000 } } };
  for (const [id, entry] of Object.entries(book)) assert.deepEqual(readItem("space/" + id, JSON.parse(JSON.stringify(entry))), entry);
});

test("Every star has a kind of world, and no two of a length in a row are the same", () => {
  assert.equal(PLACES[0].world, 0);
  for (const { world } of PLACES.slice(1)) assert.ok(world > 0 && world < WORLDS.length);
  for (let world = 1; world < WORLDS.length; world++) assert.ok(PLACES.filter((place) => place.world === world).length >= 3);
  // The three to choose from are always three kinds, whichever lengths the rider takes.
  for (const weeks of [8, 12, 16]) {
    const kinds = PLACES.filter((place) => place.weeks === weeks).map(({ world }) => world);
    for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1], `${weeks} weeks: ${kinds}`);
  }
});

test("A world does what it says", () => {
  const now = at(5);
  const colony = (star, building, levels, more = {}) =>
    works({ ...everywhere, ...ride(0), ["stop-" + star]: { at: START + 1 }, [`base-${star}-${BUILDINGS[building].id}`]: { at: START + 1, paid: {} }, [`grow-${star}-${building}-${levels}`]: { at: START + 1, paid: {} }, ...more }, now).colonies[1];
  const of = (kind) => PLACES.find(({ world }) => WORLDS[world].id === kind).id;
  /** How much more it makes there than its ground alone would. */
  const times = (kind, building) => {
    const [there, usual] = [colony(of(kind), building, 10), colony(of(kind === "ice" ? "crystal" : "ice"), building, 10)];
    return there.rate / there.known / there.ground / (usual.rate / usual.known / usual.ground);
  };
  close(times("ocean", 1), 3);
  close(times("forest", 2), 3);
  close(times("desert", 0), 10);
  close(times("lava", 0), 1);
  const plant = (kind) => {
    const more = { [`base-${of(kind)}-power`]: { at: START + 1, paid: {} }, [`grow-${of(kind)}-3-5`]: { at: START + 1, paid: {} } };
    return colony(of(kind), 0, 10, more).rate / colony(of(kind), 0, 10).rate;
  };
  close(plant("ice"), 2);
  close(plant("lava"), 3);
  assert.deepEqual([gives(3, 1, 0, 4), gives(4, 1, 0, 6), better(6, 4)], ["Colony +40%", "15 crystal a week", 3]);
  const dish = (star) => supplies({ [`base-${star}-dish`]: { at: START } }, now);
  assert.equal(dish(of("crystal")), 3 * dish(of("ice")));
  // Levels cost less on ice, and buying one takes the same as its price says.
  const ice = of("ice");
  const { machines, cargo } = colony(ice, 0, 10);
  assert.equal(machines[0].cost, growthOf(0, 11, 1, 0.3));
  const book = { ...everywhere, ...ride(0), ["stop-" + ice]: { at: START + 1 }, [`base-${ice}-pad`]: { at: START + 1, paid: {} }, [`grow-${ice}-0-10`]: { at: START + 1, paid: {} } };
  if (cargo >= machines[0].cost) assert.equal(upgrade(book, ice, 0, false, now)[`grow-${ice}-0-11`].paid.cargo, machines[0].cost);
});
