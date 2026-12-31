import test from "node:test";
import assert from "node:assert/strict";
import { kindOf } from "../levels.mjs";
import { CREW, crew, promoted, RANKS, seat } from "../space/crew.mjs";
import { settle } from "../space/rules.mjs";
import { readSettings } from "../shared/checks.ts";

const DAY = 86400000;
const START = new Date("2027-01-04T18:00:00").getTime();
const place = (id) => CREW.findIndex((member) => member.id === id);
/** A log book with `count` rides of one person, one a day. */
const book = (count, id, more = {}) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`ride-${id}${i}`, { at: START + i * DAY, crystal: 23, crew: place(id), ...more }]));
const none = () => null;
const find = (people, id) => people.find((member) => member.id === id);

test("Every kind of ride has exactly one person, also a ramp test", () => {
  for (const kind of [...[1, 2, 3, 4, 5, 6, 7].map((zone) => kindOf({ zone })), "sweet", "ramp"])
    assert.equal(CREW.filter((member) => member.kinds.includes(kind)).length, 1, kind);
  assert.equal(seat({ zone: 4 }), place("mika"));
  assert.equal(seat({ zone: 4, isSweetSpot: true }), place("otto"));
  assert.equal(seat({ zone: 6, isRampTest: true }), place("kit"));
  assert.equal(seat(null), place("ines"));
  assert.equal(seat({ zone: 2 }), place("ines"));
  assert.equal(seat({ zone: 2 }, true), place("juno"), "an easy week");
  assert.equal(seat({ zone: 6, isRampTest: true }, true), place("kit"));
});

test("Everybody has a short story for each rank", () => {
  for (const { name, story } of CREW) {
    assert.equal(story.length, RANKS.length, name);
    for (const line of story) assert.ok(line.length <= 60, line);
  }
});

test("Rides bring somebody aboard and give them a rank", () => {
  const at = (count) => find(crew(book(count, "ines"), [], none), "ines");
  assert.deepEqual([at(0).steps.length, at(0).next, at(0).left], [0, "Cadet", 1]);
  assert.deepEqual([at(1).steps.at(-1).name, at(1).next, at(1).left], ["Cadet", "Flyer", 4]);
  assert.deepEqual([at(4).steps.at(-1).name, at(4).left, at(4).part], ["Cadet", 1, 0.75]);
  assert.deepEqual([at(5).steps.at(-1).name, at(5).part, at(5).steps.at(-1).at], ["Flyer", 0, START + 4 * DAY]);
  assert.deepEqual([at(120).steps.length, at(120).next, at(120).left, at(120).part], [7, null, 0, 1]);
  assert.equal(at(500).steps.length, 7);
  assert.ok(crew(book(3, "ines"), [], none).every((member) => member.id === "ines" || !member.rides));
});

test("Only finished rides help the crew, however many there are in a week", () => {
  const rides = (more) => find(crew(book(10, "mika", more), [], none), "mika").rides;
  assert.equal(rides({ sec: 3600 }), 0);
  assert.equal(rides({ sec: 3600, done: true }), 10);
  // Before, only the planned ones counted.
  assert.equal(rides({ crystal: 0 }), 0);
});

test("Rides from before the crew count for the person of their workout", () => {
  const old = { "ride-a": { at: START, crystal: 23 }, "ride-b": { at: START, crystal: 23 }, "ride-gone": { at: START, crystal: 23 }, "ride-kind": { at: START, crystal: 23 }, "ride-ramp": { at: START, crystal: 23 } };
  const logs = [{ id: "a", workoutId: "hard" }, { id: "b", workoutId: "easy" }, { id: "kind", workoutId: "deleted", kind: "threshold" }, { id: "ramp", workoutId: "deleted", rampMapWatts: 300 }];
  const people = crew(old, logs, (id) => ({ hard: { zone: 5 }, easy: { zone: 1 } })[id]);
  assert.deepEqual(people.filter((member) => member.rides).map((member) => [member.id, member.rides]), [["juno", 1], ["ines", 1], ["mika", 1], ["amara", 1], ["kit", 1]]);
});

test("A ride saves whose it is", () => {
  const ride = (id, day) => ({
    id, day, start: new Date(day + "T18:00:00").getTime(), seconds: 3600, minutes: 60, time: 3600, crew: 3,
  });
  const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"];
  const added = settle({}, { rides: days.map((day, i) => ride("r" + i, day)), plans: {}, planMeta: null, today: "2027-01-07", now: START + 4 * DAY });
  assert.deepEqual([0, 1, 2, 3].map((i) => added["ride-r" + i].crew), [3, 3, 3, 3]);
  assert.deepEqual(readSettings({ space: added }).space, added, "the account keeps it");
});

test("After a ride, only new ranks are news", () => {
  const all = book(5, "otto");
  const { "ride-otto4": last, ...before } = all;
  assert.deepEqual(promoted(before, { "ride-otto4": last }, [], none).map((member) => [member.id, member.steps.at(-1).name]), [["otto", "Flyer"]]);
  const { "ride-otto3": other, ...rest } = before;
  assert.deepEqual(promoted(rest, { "ride-otto3": other }, [], none), []);
});
