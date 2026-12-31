// The ships' jobs, their two paths each, and what a refit brings.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readItem } from "../shared/checks.ts";
import { bonus } from "../space/rides.mjs";
import { did, does, FLEET, fleet, FLOWN, flight, flights, gearCost, MARKS, nameOf, refitCost, satellites, SIX, speed, STEPS, TOP } from "../space/refits.mjs";
import { PARTS, refit, refitting, reshape, settle, SHIPS, shipState, STOPS, takeOff, voyages } from "../space/rules.mjs";
import { finish } from "../space/shape.mjs";
import { works } from "../space/works.mjs";

const DAY = 86400000;
const START = new Date("2027-01-04T18:00:00").getTime();
const at = (day) => START + day * DAY;
const [PLANE, ROCKET, HAULER, RING] = [0, 1, 2, 3];
/** The first ships with all their parts. */
const ships = (count) =>
  Object.fromEntries(SHIPS.slice(0, count).flatMap(({ id }, i) => SIX.map((part) => [`part-${id}-${part}`, { at: START + i, paid: {} }])));
const rich = { "week-gift": { at: START, fuel: 1e6, alloy: 1e6, crystal: 1e6 } };
/** So many full weeks on one ship. */
const flown = (ship, weeks, day = 1) => ({ [`ride-${ship}-${day}`]: { at: at(day), week: "2027-01-04", sec: 3600, of: 60 / weeks, fuel: 0, alloy: 0, crystal: 0, ship } });
const made = (ship, path, ...steps) => Object.fromEntries(steps.map((step) => [`refit-${FLEET[ship].id}-${FLEET[ship].paths[path].id}-${step}`, { at: at(1), paid: {} }]));
const all = (ship) => ({ ...made(ship, 0, 1, 2, 3), ...made(ship, 1, 1, 2, 3) });
const fly = (ship, day = 0) => ({ ["fly-" + at(day)]: { at: at(day), ship } });
/** What a ship does on a ride that is a quarter of the week. */
const does4 = (book, ship, hours = 1, day = 40) => flight({ ...book, ...fly(ship, 1) }, { start: at(day), hours, part: 0.25, week: "2027-02-08" });
const names = (book) => Object.keys(does4(book[0], book[1]).plus).sort();
/** The entry for a ride on a day, as the app writes it. */
function ridden(book, day, hours = 1, minutes = hours * 60) {
  const label = new Date(at(day)).toLocaleDateString("sv");
  const one = { id: "r" + day, day: label, start: at(day), seconds: hours * 3600, time: hours * 3600, minutes };
  return settle(book, { rides: [one], plans: {}, planMeta: null, now: at(day + 0.5), today: label })["ride-r" + day];
}

test("Every ship has two paths of three steps, and nothing is on two ships", () => {
  assert.deepEqual(FLEET.map(({ id }) => id), SHIPS.map(({ id }) => id));
  assert.deepEqual(SIX, PARTS.map(({ id }) => id));
  assert.equal(MARKS.length, STEPS);
  const gear = FLEET.flatMap(({ paths }) => paths.flatMap(({ gear }) => gear));
  assert.ok(FLEET.every(({ paths }) => paths.length === 2 && paths.every(({ gear }) => gear.length === STEPS)));
  for (const key of ["id", "name"]) assert.equal(new Set(gear.map((one) => one[key])).size, 24);
  // An entry's id is split at the dashes.
  assert.ok(gear.every(({ id }) => /^[a-z]+$/.test(id)));
  assert.equal(does("probes", 1), "Atlas finds come 30% faster");
  assert.equal(does("probes", 1, 2), "Atlas finds come 30 → 36% faster");
  assert.equal(does("containers", 1), "Every hour brings 1 more hour of cargo");
  assert.equal(nameOf(RING, { path: 1, step: 3 }), "City Mk IV");
});

test("Every shape has a picture, another flame, and the parts that go up", () => {
  for (const { id } of FLEET) {
    const png = readFileSync(new URL(`../space/art/forms-${id}.png`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [6 * 206, 3 * 252], id);
  }
});

test("Every refit and every level costs more than the one before", () => {
  for (const ship of [0, 1, 2, 3]) {
    FLOWN.forEach((weeks, i) => {
      if (!i) return;
      assert.ok(weeks > FLOWN[i - 1]);
      for (const name of ["alloy", "crystal"]) assert.ok(refitCost(ship, i)[name] > refitCost(ship, i - 1)[name]);
    });
    for (const { gear } of FLEET[ship].paths)
      gear.forEach(({ id }, i) => {
        for (let level = 3; level <= TOP; level++) assert.ok(gearCost(id, level).alloy > gearCost(id, level - 1).alloy);
        if (i) assert.ok(gearCost(id, 2).alloy > gearCost(gear[i - 1].id, 2).alloy);
      });
  }
  assert.equal(refitCost(0, 0, 0.5).alloy, refitCost(0, 0).alloy / 2);
});

test("The newest finished ship flies until the rider chooses one", () => {
  assert.equal(flights({})(START), PLANE);
  assert.equal(flights(ships(3))(at(1)), HAULER);
  assert.equal(flights(ships(3))(START - 1), PLANE);
  const book = { ...ships(3), ...takeOff(ships(3), PLANE, at(2)) };
  assert.equal(flights(book)(at(1)), HAULER);
  assert.equal(flights(book)(at(3)), PLANE);
  assert.equal(shipState(book, at(3)).flyer.id, "plane");
  assert.deepEqual(takeOff(book, PLANE, at(3)), {}, "It flies already");
  assert.deepEqual(takeOff(book, RING, at(3)), {}, "It isn't finished");
  // A ship that was built later doesn't change what the rider chose.
  assert.equal(flights({ ...ships(4), ...takeOff(ships(3), PLANE, at(2)) })(at(3)), PLANE);
});

test("Each ship has a job of its own, from its last part on", () => {
  const book = ships(4);
  assert.deepEqual([PLANE, ROCKET, HAULER, RING].map((ship) => names([book, ship])), [["way"], ["build"], ["cargo"], ["week"]]);
  assert.deepEqual(does4(book, PLANE).plus, { way: 20 });
  assert.deepEqual(does4(book, HAULER, 2).plus, { cargo: 2 });
  const { ["part-plane-comms"]: _, ...without } = ships(1);
  assert.deepEqual(does4(without, PLANE), { ship: PLANE, plus: {}, pay: { fuel: 1, alloy: 1, crystal: 0 } });
});

test("The entry of a ride keeps what the ship did, and the account takes it", () => {
  const book = { ...ships(4), ...all(HAULER), ...fly(HAULER, 1) };
  const plain = ridden({ ...ships(4), ...fly(HAULER, 1) }, 2);
  const entry = ridden(book, 2);
  assert.equal(entry.ship, HAULER);
  assert.equal(entry.plus_cargo, 2);
  assert.equal(entry.plus_power, 30);
  assert.ok(entry.fuel > plain.fuel && entry.alloy > plain.alloy && entry.crystal > plain.crystal);
  const entries = {
    ["ride-r2"]: entry,
    ...fly(HAULER, 1),
    ...refit({ ...ships(1), ...rich, ...flown(PLANE, 3) }, PLANE, 0, 1, at(2)),
    ...reshape({ ...ships(1), ...all(PLANE) }, PLANE, 0, 1, at(2)),
  };
  assert.equal(Object.keys(entries).length, 4);
  for (const [id, entry] of Object.entries(entries)) assert.deepEqual(readItem("space/" + id, JSON.parse(JSON.stringify(entry))), entry, id);
});

test("A longer ride always brings more, and rides of the same time pay the same", () => {
  for (const ship of [PLANE, ROCKET, HAULER, RING]) {
    const book = { ...ships(4), ...all(ship), ...fly(ship, 1) };
    let last = {};
    for (const hours of [0.5, 1, 1.5, 2, 4]) {
      const entry = ridden(book, 2, hours);
      for (const name of ["fuel", "alloy", "crystal", "far"]) assert.ok(entry[name] > (last[name] ?? 0), `${ship} ${hours} h ${name}`);
      // The first hour goes further, but the hours after it still add to the way.
      const got = (name) => (entry.sec / 60 / entry.of) * (1 + bonus(entry, name) / 100);
      for (const name of ["way", "build", "scan"]) {
        assert.ok(got(name) > (last["got" + name] ?? 0), `${ship} ${hours} h ${name}`);
        entry["got" + name] = got(name);
      }
      last = entry;
    }
  }
});

test("A refit asks for weeks on its ship, and for the step before", () => {
  const why = (book, ship, path, step) => refitting(shipState(book, at(30)), ship, path, step).why;
  const base = { ...ships(2), ...rich };
  assert.equal(why({ ...rich }, PLANE, 0, 1), "built");
  assert.equal(why(base, PLANE, 0, 1), "weeks");
  assert.equal(why({ ...base, ...flown(ROCKET, 5) }, PLANE, 0, 1), "weeks", "Only its own weeks count");
  const ready = { ...base, ...flown(PLANE, FLOWN[0]) };
  assert.equal(why(ready, PLANE, 0, 1), "");
  assert.equal(why(ready, PLANE, 0, 2), "before");
  assert.equal(why({ ...ships(2), ...flown(PLANE, FLOWN[0]) }, PLANE, 0, 1), "short");
  const first = { ...ready, ...refit(ready, PLANE, 0, 1, at(30)) };
  assert.deepEqual(first["refit-plane-racer-1"], { at: at(30), paid: refitCost(PLANE, 0) });
  assert.equal(why(first, PLANE, 0, 2), "weeks", "The next one needs more weeks");
  // The same button then brings its next levels.
  assert.deepEqual(Object.keys(refit(first, PLANE, 0, 1, at(30))), ["gear-afterburner-2"]);
  // Either path goes on.
  const second = { ...first, ...flown(PLANE, FLOWN[1], 2) };
  assert.equal(why(second, PLANE, 0, 2), "");
  assert.equal(why(second, PLANE, 1, 1), "");
});

test("Gear goes up to level 10, and everything can be had in the end", () => {
  let book = { ...ships(4), ...rich, ...Object.assign({}, ...[0, 1, 2, 3].map((ship) => flown(ship, FLOWN.at(-1)))) };
  for (const ship of [0, 1, 2, 3])
    for (const path of [0, 1])
      for (let step = 1; step <= STEPS; step++)
        for (let level = 1; level <= TOP; level++) {
          const got = refit(book, ship, path, step, at(30));
          assert.equal(Object.keys(got).length, 1, `${ship} ${path} ${step} ${level}`);
          book = { ...book, ...got };
        }
  const state = shipState(book, at(31));
  assert.ok(state.ships.every(({ refits, needs, paths }) => refits === 6 && needs === null && paths.every(({ gear }) => gear.every(({ level }) => level === TOP))));
  assert.equal(refitting(state, 0, 0, 1).why, "best");
  assert.deepEqual(refit(book, 0, 0, 1, at(31)), {});
  assert.equal(state.level, 1 + 24 + 240);
});

test("A refit shows at once, and the rider can go back to an older shape", () => {
  const first = { ...ships(1), ...made(PLANE, 0, 1), "refit-plane-explorer-1": { at: at(2), paid: {} } };
  const form = (book) => fleet(book, at(9))[PLANE].form;
  assert.equal(form(ships(1)), null);
  assert.deepEqual(form(first), { path: 1, step: 1 });
  assert.equal(shipState(first, at(9)).ships[PLANE].name, "Explorer Mk II");
  const back = { ...first, ...reshape(first, PLANE, 0, 1, at(3)) };
  assert.deepEqual(form(back), { path: 0, step: 1 });
  assert.deepEqual(reshape(back, PLANE, 0, 1, at(4)), {}, "It has that shape");
  assert.deepEqual(reshape(back, PLANE, 0, 2, at(4)), {}, "It isn't built");
  // The next refit is seen again.
  assert.deepEqual(form({ ...back, "refit-plane-racer-2": { at: at(5), paid: {} } }), { path: 0, step: 2 });
  assert.deepEqual(reshape(ships(1), PLANE, 0, 1, at(4)), {});
});

test("Gear only works on its own ship, but some of it helps on every ride", () => {
  const book = { ...ships(4), ...all(PLANE), ...all(ROCKET), ...all(HAULER), ...all(RING) };
  assert.deepEqual(names([book, PLANE]), ["finds", "scan", "way"]);
  assert.deepEqual(names([book, ROCKET]), ["build", "sat"]);
  assert.deepEqual(names([book, HAULER]), ["cargo", "power"]);
  assert.deepEqual(names([book, RING]), ["grow", "week"]);
  // The slingshot is for the two weeks after an arrival, and the warp drive for all of them.
  const stops = { "stop-moon": { at: at(3) }, "stop-mars": { at: at(39) } };
  assert.equal(does4({ ...ships(1), ...made(PLANE, 0, 1, 2, 3), ...stops }, PLANE).plus.way, 20 + 20 + 20 + 1);
  assert.equal(does4({ ...ships(1), ...made(PLANE, 0, 1, 2, 3), "stop-moon": { at: at(3) } }, PLANE).plus.way, 20 + 20 + 0.5);
  // The first hour of two is half of the ride, and so is the other one.
  assert.equal(does4({ ...ships(1), ...made(PLANE, 0, 1) }, PLANE, 2).plus.way, 20 + 10);
  assert.equal(does4({ ...ships(2), ...made(ROCKET, 0, 1, 2) }, ROCKET, 2).plus.build, 20 + 20 + 20);
});

test("The ring ship pays more the fuller the week is", () => {
  const book = { ...ships(4), ...fly(RING, 1) };
  const week = (part) => flight(book, { start: at(40), hours: 1, part, week: "2027-02-08" }).plus.week;
  assert.deepEqual([week(0.25), week(0.5), week(1), week(2)], [5, 10, 20, 20]);
  const before = { ...book, "ride-x": { at: at(39), week: "2027-02-08", sec: 3600, of: 120 } };
  assert.equal(flight(before, { start: at(40), hours: 1, part: 0.25, week: "2027-02-08" }).plus.week, 15);
});

test("Satellites stay in orbit, and make the outposts faster", () => {
  const sat = (day, more) => ({ ["ride-s" + day]: { at: at(day), week: "2027-01-04", sec: 3600, of: 60, fuel: 0, alloy: 0, crystal: 0, ...more } });
  const book = { "stop-moon": { at: START }, "work-moon-0-10": { at: START, paid: {} }, ...sat(1, { plus_sat: 10 }), ...sat(2, { plus_sat: 15 }), ...sat(3, {}) };
  assert.deepEqual(satellites(book), { count: 8, percent: 25 });
  assert.deepEqual(satellites(book, at(1)), { count: 4, percent: 10 });
  const rate = (book) => works(book, at(3)).places[0].rate;
  const { ["ride-s1"]: _, ["ride-s2"]: __, ...rest } = book;
  const none = rate({ ...rest, ...sat(1, {}), ...sat(2, {}) });
  assert.ok(Math.abs(rate(book) / none - 1.25) < 1e-6, `${rate(book)} and ${none}`);
});

test("The spaceplane is sooner at a star, and what is left counts with it", () => {
  const there = Object.fromEntries(STOPS.map(({ id }) => ["stop-" + id, { at: START }]));
  const book = { ...ships(4), ...there, "voyage-sirius": { at: START } };
  const left = (ship) => voyages({ ...book, ...fly(ship, 1) }, at(2)).next.left;
  assert.ok(left(PLANE) < left(RING));
  assert.equal(speed({ ...book, ...fly(PLANE, 1) }, "way", at(20)), 1.2);
  const way = (more) => voyages({ ...book, "ride-a": { at: at(1), week: "2027-01-04", sec: 3600, of: 60, fuel: 0, alloy: 0, crystal: 0, ...more } }, at(2)).next.part;
  assert.ok(Math.abs(way({ plus_way: 50 }) / way({}) - 1.5) < 1e-6);
});

test("After a ride, the screen says what the ship did", () => {
  const said = (plus, more = { building: true, colonies: 1 }) => did(Object.fromEntries(Object.entries(plus).map(([name, n]) => ["plus_" + name, n])), more);
  assert.deepEqual(said({}), []);
  assert.deepEqual(said({ way: 32.4 }), ["32% further"]);
  assert.deepEqual(said({ build: 20, sat: 0.12 }), ["Project 20% faster", "Outposts +0.1%"]);
  assert.deepEqual(said({ build: 20 }, { building: false }), []);
  assert.deepEqual(said({ cargo: 1 }), ["1 hour of cargo"]);
  assert.deepEqual(said({ week: 15, grow: 1.5 }), ["15% more", "1.5 hours of colony cargo"]);
  assert.deepEqual(did({ sec: 3600, fuel: 90 }, {}), [], "Rides before the refits");
});

test("Upgraded parts of a refitted ship change their colors, and nothing else does", () => {
  // Five pixels in a row: the engine, the tanks, the hull, the shape's own part, and nothing.
  const picture = () => new Uint8ClampedArray([200, 200, 200, 255, 40, 90, 200, 255, 200, 200, 200, 255, 200, 200, 200, 255, 0, 0, 0, 0]);
  const parts = new Uint8ClampedArray([0, 0, 0, 255, 30, 30, 30, 255, 180, 180, 180, 255, 210, 210, 210, 255, 0, 0, 0, 0]);
  const look = (levels, more = {}) => {
    const data = picture();
    finish(data, parts, 5, { levels, paint: null, trim: null, ...more });
    return Array.from({ length: 5 }, (_, i) => [...data.subarray(i * 4, i * 4 + 4)].join());
  };
  const as = Array.from({ length: 5 }, (_, i) => [...picture().subarray(i * 4, i * 4 + 4)].join());
  assert.deepEqual(look([1, 1, 1, 1, 1, 1]), as);
  const seen = new Set();
  for (const level of [2, 3, 4, 5]) {
    const now = look([level, 1, 1, 1, 1, 1]);
    if (level === 4) assert.notEqual(now[0], as[0]);
    assert.deepEqual(now.slice(1, 4), as.slice(1, 4), `Level ${level}`);
    seen.add(now.join());
  }
  assert.ok(seen.size >= 3);
  // For the preview only that part is drawn.
  assert.deepEqual(look([4, 1, 1, 1, 1, 1], { only: 0 }).slice(1), Array(4).fill("0,0,0,0"));
});
