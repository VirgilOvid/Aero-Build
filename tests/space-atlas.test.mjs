import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { atlas, FINDS, scanned } from "../space/atlas.mjs";
import { SETS } from "../space/finds.mjs";
import { settle } from "../space/rules.mjs";
import { dayKey } from "../training.mjs";

const DAY = 86400000;
const START = new Date("2027-01-04T18:00:00").getTime(); // A Monday.
const ride = (at, crystal) => ({ at, week: "2027-01-04", fuel: 10, alloy: 5, crystal, far: 10 });
const book = (count, crystal = 23) => Object.fromEntries(Array.from({ length: count }, (_, i) => ["ride-" + i, ride(START + i * DAY, crystal)]));

test("There are 156 finds in 12 sets, and every one has a drawing and a short fact", () => {
  assert.equal(SETS.length, 12);
  assert.equal(FINDS.length, 156);
  assert.equal(new Set(FINDS.map((find) => find.id)).size, 156);
  const drawings = JSON.parse(readFileSync(new URL("../space/art/finds.json", import.meta.url), "utf8"));
  assert.deepEqual([...drawings].sort(), FINDS.map((find) => find.id).sort());
  for (const { name, fact } of FINDS) {
    assert.ok(fact.length <= 65 && /[.]$/.test(fact), `${name}: ${fact}`);
    assert.ok(name.length <= 24, name);
  }
});

test("A full week is one find, however many hours the plan has", () => {
  for (let rides = 1; rides <= 14; rides++) {
    let log = {};
    const plans = {};
    const dayMeta = {};
    for (let week = 0; week < 20; week++) {
      const days = Array.from({ length: rides }, (_, i) => ({ day: week * 7 + (i % 7), at: START + (week * 7 + (i % 7)) * DAY + (i >= 7 ? 7200000 : 0) }));
      for (const { day } of days) (plans[dayKey(day, START)] = "workout"), (dayMeta[dayKey(day, START)] = {});
      const done = days.map(({ day, at }, i) => ({ id: `${week}-${i}`, day: dayKey(day, START), start: at, seconds: 3600, minutes: 60, time: 3600 }));
      const now = START + (week * 7 + 6) * DAY + 14400000;
      log = { ...log, ...settle(log, { rides: done, plans, planMeta: { dayMeta }, now, today: dayKey(0, now) }) };
    }
    const { found, part } = atlas(log);
    // Only one ride a day is planned, and more than that finds more. With fewer than 3 hours
    // a week, a find takes 3 hours. A few minutes less are enough.
    const total = (20 * rides) / Math.max(3, Math.min(rides, 7)) / 0.95;
    assert.ok(Math.abs(found.length + part - total) < 0.1, `${rides} rides a week: ${found.length + part} finds`);
  }
});

test("Parts and stops find nothing, and neither do rides beyond the plan from before", () => {
  const extra = { "ride-x": ride(START, 0), "part-plane-engine": { at: START, alloy: -60, crystal: -20 }, "stop-moon": { at: START, crystal: 40 }, "week-2027-01-04": { at: START, crystal: 30 } };
  assert.deepEqual(atlas(extra), { found: [], all: false, part: 0 });
  assert.deepEqual(atlas({ ...book(7), ...extra }), atlas(book(7)));
});

test("More rides never take a find away, and the order of the log doesn't matter", () => {
  let before = [];
  for (let rides = 0; rides < 60; rides++) {
    const { found } = atlas(book(rides));
    assert.deepEqual(found.slice(0, before.length), before);
    before = found;
  }
  assert.deepEqual(atlas(Object.fromEntries(Object.entries(book(60)).reverse())), atlas(book(60)));
});

test("Sets take turns, and one gets complete about every three months", () => {
  const complete = SETS.map((set) => FINDS.findLastIndex((find) => find.set === set.id) + 1);
  assert.deepEqual(complete, [...complete].sort((a, b) => a - b));
  const gaps = complete.map((at, i) => at - (complete[i - 1] ?? 0));
  assert.ok(Math.max(...gaps.slice(1)) <= 13, gaps.join());
  // Somebody who starts sees more than one kind of thing in the first weeks.
  assert.ok(new Set(FINDS.slice(0, 8).map((find) => find.set)).size >= 2);
});

test("The screen after a ride shows the find, a complete set, and the part of the next one", () => {
  const added = (n) => ({ ["ride-" + (n - 1)]: book(n)["ride-" + (n - 1)] });
  const second = scanned(book(2), added(2));
  assert.deepEqual([second.news, second.full, Math.round(second.part * 3)], [[], [], 2]);
  const third = scanned(book(3), added(3));
  assert.deepEqual([third.news.map((find) => find.name), third.part], [["Sea of Tranquility"], 0]);
  const set = scanned(book(75), added(75));
  assert.deepEqual([set.news.length, set.full.map((s) => s.name)], [1, ["Close to home"]]);
  const last = scanned(book(468), added(468));
  assert.deepEqual([last.all, last.full.map((s) => s.name)], [true, ["Galaxies"]]);
  assert.deepEqual(scanned(book(470), added(470)).news, []);
});
