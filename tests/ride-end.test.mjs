import assert from "node:assert/strict";
import { test } from "node:test";
import { endOf } from "../rideEnd.js";

test("the end of a ride stays while the ride goes on", () => {
  const start = 1_800_000_000_000;
  const end = endOf(3600, 0, start);
  assert.equal(end, start + 3_600_000);
  // The seconds of a ride come a little early or late.
  assert.equal(endOf(3599, end, start + 1900), end);
  assert.equal(endOf(3000, end, start + 599_000), end);
});

test("a pause, a skip or more time moves the end of a ride", () => {
  const start = 1_800_000_000_000;
  const end = endOf(3600, 0, start);
  assert.equal(endOf(3600, end, start + 60_000), end + 60_000);
  assert.equal(endOf(3300, end, start), end - 300_000);
  assert.equal(endOf(3660, end, start), end + 60_000);
});
