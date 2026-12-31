import test from "node:test";
import assert from "node:assert/strict";
import {
  Pads,
  bindKey,
  loadControls,
  controlDefaults,
  controlLabel,
  padEvent,
  validKey,
} from "../shell/shared/controls.js";

test("Menu navigation is independent of workout and media remapping", () => {
  const cfg = loadControls({
    workoutMap: { a: "more" },
    mediaMap: { a: "mute" },
  });
  const press = (layout, riding, quick) =>
    padEvent("a", cfg, layout, riding, quick);
  assert.deepEqual(press("workout", false, false), {
    type: "navigate",
    key: "a",
    quick: false,
  });
  assert.deepEqual(press("workout", true, true), {
    type: "navigate",
    key: "a",
    quick: true,
  });
  assert.equal(press("workout", true, false).action, "more");
  assert.equal(press("media", false, false).action, "mute");
  assert.equal(press("htpc", true, false).action, "select");
  assert.equal(
    padEvent("switch", cfg, "workout", false, false).action,
    "switch",
  );
  assert.equal(controlLabel(false), "Workout Control");
  assert.equal(controlLabel(true), "Plex Control");
});

test("Legacy custom Xbox bindings survive adding a TV and keyboard layout", () => {
  const c = loadControls({
    workoutMap: { a: "more" },
    mediaMap: { up: "mute" },
    combo: "KeyF",
    padCombo: "x+y",
  });
  assert.equal(c.workoutMap.a, "more");
  assert.equal(c.workoutMap.menu, "pause");
  assert.equal(c.mediaMap.up, "mute");
  assert.equal(c.htpcMap.a, "select");
  assert.equal(c.combo, "KeyF");
  assert.equal(c.padCombo, "x+y");
  assert.equal(c.workoutKeys.settings, "KeyQ");
});
test("Shortcuts move within a layout, leave other layouts alone and reset cleanly", () => {
  const defaults = loadControls();
  const c = bindKey(defaults, "workout", "pause", "Space");
  assert.equal(c.workoutKeys.playPause, "");
  assert.equal(c.workoutKeys.pause, "Space");
  assert.equal(c.mediaKeys.playPause, "Space");
  assert.equal(defaults.workoutKeys.playPause, "Space");
  assert.throws(() => bindKey(c, "workout", "playPause", c.combo));
  const switched = bindKey(c, "workout", "switch", "KeyQ");
  assert.equal(switched.htpcKeys.settings, "");
  assert.equal(switched.workoutKeys.settings, "");
  assert.equal(switched.mediaKeys.settings, "");
  assert.deepEqual(loadControls(), controlDefaults);
  assert.ok(!validKey("Alt+F4"));
  assert.ok(!validKey("Ctrl+KeyW"));
  assert.ok(validKey("Ctrl+Shift+KeyR") === false);
  assert.ok(validKey("Ctrl+Shift+KeyJ"));
});
test("Single presses, overlapping Xbox bumpers and two Zwift Play halves each emit once", () => {
  const events = [];
  const pad = new Pads((k) => events.push(k));
  const set = (id, buttons, name = id) => pad.update({ id, buttons, name });
  set("Xbox", ["lb"]);
  set("Xbox", ["lb"]);
  set("Xbox", []);
  set("Xbox", ["lb", "rb"]);
  set("Xbox", ["rb"]);
  set("Xbox", []);
  set("playLeft", ["lb"]);
  set("playRight", ["rb"]);
  set("playLeft", []);
  set("playRight", []);
  set("Xbox", ["a"]);
  set("Xbox", ["a"]);
  set("Xbox", []);
  set("Xbox", ["rb"]);
  set("Xbox", [], null);
  assert.deepEqual(events, ["lb", "switch", "switch", "a"]);
});
test("A held direction repeats for the menus, until it is let go or another button is pressed", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pressed = [];
  const held = [];
  const pad = new Pads((k) => pressed.push(k), undefined, (k, n) => held.push(k + n));
  const set = (buttons, name = "Xbox") => pad.update({ id: "Xbox", buttons, name });
  set(["down"]);
  t.mock.timers.tick(400);
  assert.deepEqual(held, []);
  t.mock.timers.tick(50);
  t.mock.timers.tick(100);
  assert.deepEqual(held, ["down1", "down2"]);
  set([]);
  t.mock.timers.tick(1000);
  set(["a"]);
  t.mock.timers.tick(1000);
  assert.deepEqual(held, ["down1", "down2"]);
  // Another button ends it, and so does a controller that is gone.
  set(["up"]);
  set(["a", "up"]);
  t.mock.timers.tick(1000);
  set([]);
  set(["up"]);
  set([], null);
  t.mock.timers.tick(1000);
  assert.deepEqual(held, ["down1", "down2"]);
  assert.deepEqual(pressed, ["down", "a", "up", "a", "up"]);
});
test("Invalid controls are discarded instead of being routed to other destinations", () => {
  const c = loadControls({
    combo: "Alt+F4",
    padCombo: "lb+lb",
    htpcMap: { x: "close", lb: "place" },
    workoutKeys: { pause: "Ctrl+KeyW" },
  });
  assert.deepEqual(c, controlDefaults);
});
