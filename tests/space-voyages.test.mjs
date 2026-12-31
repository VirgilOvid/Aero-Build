import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { depart, perk, settle, shipState, voyages } from "../space/rules.mjs";
import { LENGTHS, STARS } from "../space/stars.mjs";

const DAY = 86400000;
const FROM = new Date("2027-06-07T08:00:00").getTime();
const NOW = FROM + 400 * DAY;
/** A rider at Alpha Centauri with full weeks of `goal` rides since then. */
function book(weeks, goal = 3, more = {}) {
  const rides = Array.from({ length: weeks * goal }, (_, i) => [
    "ride-" + i,
    { at: FROM + ((i + 1) * 7 * DAY) / goal, week: "2027-01-04", fuel: 100, alloy: 50, far: 100, crystal: Math.round(70 / goal) },
  ]);
  return { "start-2027-01-01": { at: 1 }, "stop-centauri": { at: FROM, alloy: 0, crystal: 0 }, ...Object.fromEntries(rides), ...more };
}
const chosen = (id, at = FROM) => ({ ["voyage-" + id]: { at } });
const pay = (log, now = NOW) => settle(log, { rides: [], now });

test("Every star has a drawing, a short fact and a length, and no two are the same", () => {
  const drawn = JSON.parse(readFileSync(new URL("../space/art/stars.json", import.meta.url)));
  assert.ok(existsSync(new URL("../space/art/stars.png", import.meta.url)));
  assert.deepEqual([...drawn].sort(), STARS.map((star) => star.id).sort());
  assert.equal(new Set(STARS.map((star) => star.name)).size, STARS.length);
  for (const { id, fact, weeks, lightYears } of STARS) {
    assert.match(id, /^[a-z0-9]+$/);
    assert.ok(fact.length <= 65 && fact.endsWith("."), fact);
    assert.ok(LENGTHS.includes(weeks) && lightYears > 4);
  }
  // Long voyages must not run out before short ones.
  for (const weeks of LENGTHS) assert.equal(STARS.filter((star) => star.weeks === weeks).length, STARS.length / LENGTHS.length);
});

test("Voyages start at Alpha Centauri, with one star of each length", () => {
  assert.equal(voyages({}), null);
  assert.equal(shipState({}).beyond, null);
  assert.deepEqual(voyages(book(0)).choice.map((star) => star.weeks), LENGTHS);
  assert.deepEqual(depart({}, "sirius"), {});
  assert.deepEqual(depart(book(0), "vega"), {}, "not offered yet");
  assert.deepEqual(depart(book(0), "sirius", 5), { "voyage-sirius": { at: 5 } });
  assert.deepEqual(depart(book(1, 3, chosen("sirius")), "altair"), {}, "one at a time");
});

test("A full week is a week of the way, however many rides the plan has", () => {
  for (const goal of [2, 3, 4, 5, 6, 7, 8, 9]) {
    const { next } = voyages(book(11, goal, chosen("sirius")), NOW);
    assert.ok(Math.abs(next.part - 11 / 12) < 0.01 && next.left === 1, `${goal} rides: ${next.part}`);
    assert.ok(pay(book(12, goal, chosen("sirius")))["stop-sirius"], `${goal} rides`);
    assert.ok(!pay(book(11, goal, chosen("sirius")))["stop-sirius"], `${goal} rides`);
  }
});

test("Longer and harder rides, and rides beyond the plan, fly no further", () => {
  const usual = book(5, 3, chosen("sirius"));
  const huge = Object.fromEntries(
    Object.entries(usual).map(([id, e]) => [id, id.startsWith("ride-") ? { ...e, fuel: 9000, alloy: 9000, far: 9000 } : e]),
  );
  huge["ride-extra"] = { at: FROM + 9 * DAY, week: "2027-01-04", fuel: 500, alloy: 500, far: 500, crystal: 0 };
  assert.equal(voyages(huge, NOW).next.part, voyages(usual, NOW).next.part);
});

test("An arrival pays once, at the time of the ride that got there", () => {
  const log = book(12, 3, chosen("sirius"));
  const added = pay(log);
  assert.deepEqual(added["stop-sirius"], { at: FROM + 84 * DAY, alloy: 300, crystal: 120 });
  const after = { ...log, ...added };
  assert.ok(!pay(after)["stop-sirius"]);
  assert.deepEqual(voyages(after, NOW).reached.map((star) => star.id), ["sirius"]);
  assert.ok(!voyages(after, NOW).choice.some((star) => star.id === "sirius"));
});

test("Every length pays the same for a week", () => {
  for (const star of STARS) assert.deepEqual([star.alloy / star.weeks, star.crystal / star.weeks], [25, 10]);
});

test("Waiting with the choice loses nothing, and rides carry over to the next star", () => {
  const late = book(10);
  assert.ok(Math.abs(voyages(late, NOW).ahead - 10) < 0.01);
  const log = { ...late, ...depart(late, "barnard", NOW) };
  assert.equal(pay(log)["stop-barnard"].at, NOW, "not before it was chosen");
  const next = { ...log, ...pay(log), ...chosen("sirius", NOW + 1) };
  assert.ok(Math.abs(voyages(next, NOW + 2).next.part - 2 / 12) < 0.01);
});

test("Two devices that each chose a star fly to both, and agree", () => {
  const log = book(9, 3, { ...chosen("sirius", FROM + 5), ...chosen("barnard", FROM + 2) });
  const turned = Object.fromEntries(Object.entries(log).reverse());
  assert.deepEqual(pay(log), pay(turned));
  assert.ok(pay(log)["stop-barnard"]);
  assert.equal(voyages({ ...log, ...pay(log) }, NOW).next.id, "sirius");
});

test("Without rides the ship waits, and nothing is lost", () => {
  const log = book(4, 3, chosen("altair"));
  assert.equal(voyages(log, NOW).next.part, voyages(log, NOW + 900 * DAY).next.part);
});

test("Engines make voyages a little faster, from when they were built", () => {
  const engine = (ship, at) => ({ [`part-${ship}-engine`]: { at } });
  const all = { ...engine("plane", 1), ...engine("rocket", 1), ...engine("hauler", 1), ...engine("ring", 1) };
  const part = (more) => voyages(book(5, 3, { ...chosen("sirius"), ...more }), NOW).next.part;
  assert.ok(Math.abs(part(all) / part({}) - 1.12) < 1e-9);
  assert.equal(part(engine("plane", NOW)), part({}), "not for the rides before");
  assert.equal(perk(0, 1, 2), "Fly 10 → 12% further per workout");
  assert.equal(perk(0, 1, 2, true), "Voyages go 3 → 3.6% faster");
  // Even with the best ones, a voyage is still about as long as a plan.
  assert.ok(8 / (1 + 4 * 1.8 * 0.03) > 6.5);
});

test("After the last star there's nothing left to choose, and rides still pay", () => {
  const reached = STARS.flatMap(({ id }, i) => [["voyage-" + id, { at: FROM + i }], ["stop-" + id, { at: FROM + i }]]);
  const { next, choice, reached: stars } = shipState(book(3, 3, Object.fromEntries(reached)), NOW).beyond;
  assert.deepEqual([next, choice, stars.length], [null, [], STARS.length]);
});
