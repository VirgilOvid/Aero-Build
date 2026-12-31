import assert from "node:assert/strict";
import { test } from "node:test";
import { cancel, later, tick } from "../clock.mjs";

test("a timer runs once, by itself or by a tick", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let time = 0;
  t.mock.method(performance, "now", () => time);
  const ran = [];
  later(() => ran.push("a"), 1000);
  later(() => ran.push("b"), 1000);
  cancel(later(() => ran.push("cancelled"), 500));
  time = 900;
  tick();
  assert.deepEqual(ran, []);
  // The page's own timers have stalled. A tick runs what is due.
  time = 1000;
  tick();
  assert.deepEqual(ran, ["a", "b"]);
  t.mock.timers.tick(5000);
  tick();
  assert.deepEqual(ran, ["a", "b"]);
  // Without ticks this is a plain timer. Work can plan the next one.
  later(() => later(() => ran.push("next"), 10), 10);
  t.mock.timers.tick(10);
  t.mock.timers.tick(10);
  assert.deepEqual(ran, ["a", "b", "next"]);
});
