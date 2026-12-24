import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fromItems, toItems } from "../shared/account.ts";
import { readItem, readSettings } from "../shared/checks.ts";
import { buyPaint, KINDS, newPaints, painter, PAINTS, paints, readLook, writeLook } from "../space/paint.mjs";
import { settle, shipState } from "../space/rules.mjs";

const DAY = 86400000;
const at = (day, hour = 18) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();
const start = { "start-2026-11-01": { at: at("2026-11-01") } };
const ride = (day, extra = {}) => ({ id: "r" + day, day, start: at(day), seconds: 3600, minutes: 60, work: { fuel: 120, alloy: 0 }, ...extra });
const log = (id, hours, extra = {}) => ({ id, start: at("2026-11-01") + Number(id.slice(1)) * DAY, seconds: hours * 3600, ...extra });
const of = (list, id) => list.find((paint) => paint.id === id);

describe("The paints", () => {
  test("each has its own id and name, and the first of each kind is what a ship comes with", () => {
    assert.equal(new Set(PAINTS.map(({ id }) => id)).size, PAINTS.length);
    for (const { id: kind } of KINDS) {
      const all = PAINTS.filter((paint) => paint.kind === kind);
      assert.equal(new Set(all.map(({ name }) => name)).size, all.length);
      assert.ok(!all[0].price && !all[0].goal);
      for (const paint of all.slice(1)) assert.ok(!paint.price !== !paint.goal, paint.id);
    }
    // The look is one text with spaces between them.
    for (const { id } of PAINTS) assert.match(id, /^[a-z-]+$/);
  });

  test("a new rider has the first ones only", () => {
    assert.deepEqual(paints({}, []).filter((paint) => paint.has).map(({ id }) => id), ["white", "plain", "flame"]);
  });

  test("buying takes its price once", () => {
    const rich = { ...start, "ride-a": { at: at("2026-11-02"), week: "2026-11-02", fuel: 0, alloy: 500, crystal: 50, far: 0 } };
    const now = at("2026-11-03");
    const added = buyPaint(rich, "cherry", now);
    assert.deepEqual(added, { "paint-cherry": { at: now, paid: { fuel: 0, alloy: 150, crystal: 20 } } });
    const book = { ...rich, ...added };
    assert.equal(of(paints(book, []), "cherry").has, true);
    assert.deepEqual([shipState(book, now).has.alloy, shipState(book, now).has.crystal], [350, 30]);
    assert.deepEqual(buyPaint(book, "cherry", now), {});
    assert.deepEqual(buyPaint(book, "sky", now), {}, "too little crystal");
    assert.deepEqual(buyPaint(rich, "aurora", now), {}, "only for 500 hours");
    assert.deepEqual(buyPaint(rich, "nothing", now), {});
    assert.ok(readItem("space/paint-cherry", added["paint-cherry"]));
  });
});

describe("Paints from training", () => {
  test("hours count from all rides, also from before the game", () => {
    const rides = Array.from({ length: 50 }, (_, i) => log("r" + i, 2));
    assert.deepEqual(of(paints({}, rides), "violet").goal, { how: "Ride for 100 hours", so: 100, of: 100 });
    assert.equal(of(paints({}, rides), "violet").has, true);
    assert.equal(of(paints({}, rides.slice(1)), "violet").has, false);
    assert.equal(of(paints({}, rides), "nebula").goal.how, "Ride for 1,000 hours");
  });

  test("full weeks, easy weeks and planned rides come from the log book", () => {
    const book = { ...start };
    for (let i = 0; i < 12; i++) book[`week-${i}`] = { at: 1, full: true, ...(i < 3 && { easy: true }) };
    for (let i = 0; i < 60; i++) book[`ride-${i}`] = { at: 1, crystal: i < 50 ? 23 : 0 };
    const all = paints(book, []);
    assert.deepEqual(["yellow", "rose", "dots"].map((id) => of(all, id).has), [true, true, true]);
    assert.equal(of(all, "green").goal.so, 50, "rides beyond the plan don't help");
  });

  test("a ramp test counts when an earlier one was lower", () => {
    const ramp = (id, rampCalculatedFtp) => log(id, 0.4, { rampCalculatedFtp });
    const has = (...logs) => of(paints({}, logs), "flame-violet").has;
    assert.equal(has(ramp("r1", 220)), false);
    assert.equal(has(ramp("r1", 220), ramp("r9", 215)), false);
    assert.equal(has(ramp("r9", 225), ramp("r1", 220)), true);
    // After a break, coming back counts too.
    assert.equal(has(ramp("r1", 260), ramp("r9", 220), ramp("r20", 235)), true);
  });

  test("after a ride, only what is new is told", () => {
    const logs = Array.from({ length: 49 }, (_, i) => log("r" + i, 2));
    const last = log("r60", 2);
    const added = { "ride-r60": { at: 1, crystal: 23 } };
    const names = (book, logs) => newPaints(book, added, logs, last).map(({ name }) => name);
    assert.deepEqual(names({}, [...logs, last]), ["Violet"]);
    assert.deepEqual(names(added, logs), ["Violet"], "also when the book or the list has the ride already");
    assert.deepEqual(names({}, [...logs, log("r50", 2), last]), []);
  });
});

describe("Finishing a training plan", () => {
  // Four weeks with two rides each, the last one on November 28.
  const WEEKS = [2, 9, 16, 23].map((day) => [day + 1, day + 5].map((n) => "2026-11-" + String(n).padStart(2, "0")));
  const DAYS = WEEKS.flat();
  const plan = (days = DAYS, startDate = "2026-11-02") => ({
    plans: Object.fromEntries(days.map((day) => [day, "w"])),
    planMeta: { config: { startDate }, dayMeta: Object.fromEntries(days.map((day) => [day, { weekRole: "Build" }])) },
  });
  const done = (days, today, planned = plan(), book = start) =>
    Object.entries(settle(book, { rides: days.map((day) => ride(day)), ...planned, now: at(today, 20), today })).filter(([id]) => id.startsWith("plan-"));

  test("comes with its last ride", () => {
    const [[id, entry]] = done(DAYS, "2026-11-28");
    assert.deepEqual([id, entry], ["plan-2026-11-28", { at: at("2026-11-28", 19), rides: 8 }]);
    assert.ok(readItem("space/" + id, entry));
    assert.equal(of(paints({ [id]: entry }, []), "rainbow").has, true);
  });

  test("three of four rides are enough, and fewer aren't", () => {
    assert.equal(done(DAYS.slice(0, 6), "2026-11-29").length, 1);
    assert.equal(done(DAYS.slice(0, 5), "2026-11-29").length, 0);
    assert.equal(done([], "2026-11-29").length, 0);
  });

  test("it isn't over before its last day, or on it without the ride", () => {
    assert.equal(done(DAYS.slice(0, 7), "2026-11-27").length, 0);
    assert.equal(done(DAYS.slice(0, 7), "2026-11-28").length, 0);
    assert.equal(done(DAYS.slice(0, 7), "2026-11-29").length, 1);
  });

  test("a ride on another day of its week counts, and extra rides don't", () => {
    assert.equal(done(["2026-11-04", "2026-11-08", ...DAYS.slice(2, 6)], "2026-11-29").length, 1);
    const extra = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"];
    assert.equal(done(extra, "2026-11-29").length, 0);
  });

  test("days before this plan or before the game don't count, and a few days aren't a plan", () => {
    const before = ["2026-10-06", "2026-10-10", "2026-10-13", "2026-10-17", "2026-10-20"];
    const early = { "start-2026-10-01": { at: at("2026-10-01") } };
    assert.equal(done(DAYS, "2026-11-29", plan([...before, ...DAYS]), early).length, 1);
    assert.equal(done(DAYS.slice(4), "2026-11-29", plan(), { "start-2026-11-16": { at: at("2026-11-16") } }).length, 1);
    assert.equal(done(WEEKS[3], "2026-11-29", plan(DAYS, "2026-11-23")).length, 0);
  });

  test("without a plan there's nothing to finish", () => {
    assert.equal(done(DAYS, "2026-11-29", { plans: {}, planMeta: null }).length, 0);
  });
});

describe("Painting", () => {
  const WHITE = [255, 255, 255];
  const paint = (look, color, ship = "plane", trimOnly = false) => painter(readLook(look), ship, trimOnly)(...color, 104, 128);

  test("the ship as it comes isn't painted at all", () => {
    assert.equal(painter(readLook(""), "plane"), null);
    assert.equal(painter(readLook("white plain flame"), "ring"), null);
  });

  test("the hull and the trim get their colors, with their shadows", () => {
    assert.deepEqual(paint("cherry", WHITE), [255, 75, 64]);
    assert.deepEqual(paint("cherry", [119, 119, 122]), [122, 36, 31]);
    assert.deepEqual(paint("cherry", [255, 92, 82]), [255, 255, 255]);
    assert.deepEqual(paint("cherry", [135, 7, 0]), [138, 138, 138]);
  });

  test("windows, black lines, gold and carbon stay", () => {
    for (const color of [[40, 139, 255], [10, 42, 102], [23, 23, 27], [120, 220, 255], [214, 148, 36], [110, 62, 10], [255, 246, 205]])
      assert.equal(paint("cherry", color), null, String(color));
    assert.equal(paint("cherry", [138, 144, 168], "plane", true), null);
  });

  test("flames only change with their own paint", () => {
    const [core, edge] = [[255, 255, 254], [28, 103, 226]];
    assert.equal(paint("cherry checks", core), null);
    assert.deepEqual(paint("flame-green", core), [255, 255, 255]);
    assert.deepEqual(paint("flame-green", edge), [53, 216, 101]);
    assert.equal(paint("flame-green", WHITE), null);
    assert.equal(paint("flame-rainbow", edge).length, 3);
  });

  // art/flames.py marks them. Without it, a new picture would have flames like the hull.
  test("the flames are marked in every picture of a ship", () => {
    for (const ship of ["plane", "rocket", "hauler", "ring"])
      for (const version of "ab") {
        const file = readFileSync(new URL(`../space/art/${ship}-${version}.png`, import.meta.url));
        const from = file.indexOf("PLTE") + 4;
        const palette = file.subarray(from, from + file.readUInt32BE(from - 8));
        const colors = Array.from({ length: palette.length / 3 }, (_, i) => palette.subarray(i * 3, i * 3 + 3).join());
        assert.ok(colors.includes("255,255,254"), ship);
        assert.ok(colors.includes("28,103,226") || colors.includes("246,65,54"), ship);
      }
  });

  test("the look is saved in the profile and goes to every device", () => {
    const look = writeLook(readLook("dots cherry"));
    assert.equal(look, "cherry dots flame");
    assert.equal(writeLook(readLook("from-a-newer-version")), "white plain flame");
    const profile = { name: "Ada", ftp: 200, look };
    const none = { plans: {}, planMeta: null, favorites: [], workouts: {}, rides: {}, space: {} };
    const items = toItems({ ...none, profile });
    assert.deepEqual(items["profile/look"], { look });
    assert.ok(readItem("profile/look", { look }));
    assert.equal(fromItems(items, { ...none, profile: {} }).profile.look, look);
    assert.equal(readSettings({ profile }).profile.look, look);
  });
});
