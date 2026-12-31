import assert from "node:assert/strict";
import { test } from "node:test";
import { flight } from "../space/flight.mjs";

const HOUR = 3600;
const rides = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ["ride-" + i, { at: i }]));
const names = (book, seconds) => flight(book, seconds).map(({ id }) => id);

test("a ride passes a place every half hour, so a long one passes more", () => {
  assert.deepEqual(flight({}, 20 * 60), []);
  assert.deepEqual(flight({}, HOUR).map(({ id, at }) => [id, at]), [["moon", 1800], ["mars", 3600]]);
  assert.equal(flight({}, 3 * HOUR).length, 6);
  assert.equal(flight({}, 59 * 60).length, 1);
});

test("the next ride goes on where an hour ended", () => {
  assert.deepEqual(names(rides(1), HOUR), ["belt", "jupiter"]);
  assert.deepEqual(names(rides(4), HOUR), ["voyager", "oort"]);
  assert.deepEqual(names(rides(5), HOUR), ["moon", "mars"]);
});

test("stars join in once the ship has been there", () => {
  assert.ok(!names({}, 40 * HOUR).some((id) => id === "centauri" || id === "sirius" || id === "earth"));
  const far = names({ "stop-centauri": { at: 1 }, "stop-sirius": { at: 2 } }, 6.5 * HOUR);
  assert.deepEqual(far.slice(-4), ["oort", "centauri", "sirius", "moon"]);
});
