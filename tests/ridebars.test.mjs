import assert from "node:assert/strict";
import { test } from "node:test";
import { EFFORTS, effortText } from "../levels.mjs";
import { heardBy } from "../rideBars.mjs";

/** A page with a chart and, over it, a bar with a button. */
const chart = { name: "chart", closest: () => null };
const icon = { name: "icon", closest: () => pause };
const pause = { name: "pause", closest: () => pause, contains: (one) => one === pause || one === icon };
const click = (target, detail = 1) => {
  const e = { type: "click", target, detail, stopped: false, preventDefault() {}, stopPropagation: () => (e.stopped = true) };
  return e;
};

test("the tap that brings the bars back presses nothing", () => {
  let resting = true;
  const { down, clicked } = heardBy(() => resting);
  const tap = (under, target) => {
    down({ target: under });
    resting = false;
    const e = click(target);
    clicked(e);
    return e.stopped;
  };
  assert.equal(tap(chart, icon), true, "a button that nobody saw");
  assert.equal(tap(icon, icon), false, "now they are there");
  resting = true;
  assert.equal(tap(chart, chart), false, "what was there can be tapped");
  resting = true;
  assert.equal(tap(pause, icon), false, "also a button that doesn't hide");
  // A key, a controller or a screen reader clicks without a pointer.
  resting = true;
  down({ target: chart });
  const e = click(pause, 0);
  clicked(e);
  assert.equal(e.stopped, false);
});

test("the effort of a ride has the words that were chosen", () => {
  for (const [rpe, name] of EFFORTS) assert.equal(effortText({ rpe }), name + " effort");
  assert.equal(effortText({ rpe: "5" }), "Moderate effort");
  assert.equal(effortText({ rpe: 6 }), "Moderate effort");
  assert.ok(!effortText({}));
});
