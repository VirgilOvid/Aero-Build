import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkPicture } from "../shell/desktop/picture.js";
import { firstYear, report, years } from "../space/report.mjs";

const at = (day, hour = 18) => new Date(`${day}T${hour}:00:00`).getTime();
const log = (day, seconds = 3600) => ({ id: "l" + day, start: at(day), dateLabel: day, seconds, avgWatts: 200, avgHr: 150 });
/** A planned ride, as the log book has it. Its crystal is one of five rides of a full week. */
const paid = (day) => ({ ["ride-l" + day]: { at: at(day, 19), week: day, fuel: 60, alloy: 40, crystal: 14, far: 60 } });
const now = at("2027-06-01");

describe("The flight report", () => {
  const book = {
    "start-2026-01-01": { at: at("2026-01-01") },
    ...paid("2026-03-02"),
    ...paid("2027-01-01"),
    "part-plane-engine": { at: at("2026-03-03"), paid: { alloy: 10, crystal: 0 } },
    "up2-plane-engine": { at: at("2026-12-31", 23), paid: { alloy: 10, crystal: 0 } },
    "part-plane-tanks": { at: at("2027-01-02"), paid: { alloy: 10, crystal: 0 } },
    "base-centauri-pad": { at: at("2027-02-02"), paid: { fuel: 500, alloy: 10, crystal: 0 } },
    "paint-cherry": { at: at("2026-05-02"), paid: { alloy: 10, crystal: 0 } },
    "stop-moon": { at: at("2026-04-01"), alloy: 1, crystal: 1 },
    "stop-mars": { at: at("2027-03-01"), alloy: 1, crystal: 1 },
    "expedition-2026-03": { at: at("2026-03-28") },
    "expedition-2027-03": { at: at("2027-03-28") },
  };
  const logs = [log("2026-01-01"), log("2026-03-02", 5400), log("2026-12-31"), log("2027-01-01", 7200)];

  test("a year has its own rides, parts, finds and patches", () => {
    const old = report(book, logs, 2026, now);
    assert.equal(old.rides, 3);
    assert.equal(old.hours, 3.5);
    assert.equal(old.built, 2);
    assert.deepEqual(old.expeditions, [{ id: "giotto", index: 2, years: 1 }]);
    const young = report(book, logs, 2027, now);
    assert.equal(young.rides, 1);
    assert.equal(young.built, 2);
    assert.equal(young.expeditions[0].years, 2);
  });

  test("the ship and the place are those of the end of the year", () => {
    const old = report(book, logs, 2026, now);
    assert.deepEqual([old.from.id, old.to.id, old.ship.count], ["earth", "moon", 1]);
    const young = report(book, logs, 2027, now);
    assert.deepEqual([young.from.id, young.to.id, young.ship.count], ["moon", "mars", 2]);
  });

  test("every hour is in its week, also on the last day of a leap year", () => {
    const { weeks, hours } = report({}, [log("2028-01-01"), log("2028-01-07"), log("2028-01-08"), log("2028-12-31")], 2028, at("2029-02-01"));
    assert.equal(weeks.length, 53);
    assert.deepEqual([weeks[0], weeks[1], weeks[52]], [2, 1, 1]);
    assert.equal(weeks.reduce((sum, week) => sum + week), hours);
  });

  test("a scan that began last year finds something this year", () => {
    const five = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"];
    const scans = Object.assign({}, ...five.map(paid));
    assert.equal(report(scans, five.map((day) => log(day)), 2026, now).finds.length, 0);
    assert.equal(report(scans, five.map((day) => log(day)), 2027, now).finds.length, 1);
  });

  test("a full year of patches fits on the picture", () => {
    const all = Object.fromEntries(Array.from({ length: 12 }, (_, m) => [`expedition-2026-${String(m + 1).padStart(2, "0")}`, { at: at(`2026-${String(m + 1).padStart(2, "0")}-26`) }]));
    const { expeditions, patches } = report({ ...book, ...all }, logs, 2026, now);
    assert.equal(expeditions.length, 12);
    assert.equal(patches.length, 0);
  });

  test("nothing on it tells how strong the rider is", () => {
    const text = JSON.stringify(report(book, logs, 2026, now));
    assert.doesNotMatch(text, /watts|Hr|ftp|weight/i);
  });

  test("in January the year that ended comes first", () => {
    assert.deepEqual(years([...logs, { ...log("2025-01-01"), seconds: 0 }]), [2027, 2026]);
    assert.equal(firstYear([2027, 2026], new Date(2027, 0, 20)), 2026);
    assert.equal(firstYear([2027, 2026], new Date(2027, 1, 1)), 2027);
    assert.equal(firstYear([2027], new Date(2027, 0, 20)), 2027);
    assert.equal(firstYear([], new Date(2027, 0, 20)), undefined);
  });
});

test("the desktop saves and copies only pictures", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
  assert.deepEqual([...checkPicture(png)], [...png]);
  for (const wrong of [null, "text", new Uint8Array(3), new Uint8Array(100), [...png], new Uint8Array(21 * 1024 * 1024)])
    assert.throws(() => checkPicture(wrong), /Not a picture/);
});
