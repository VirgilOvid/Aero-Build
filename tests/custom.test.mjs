import assert from "node:assert/strict";
import test from "node:test";
import { ADD, add, autoName, blank, canMove, change, clock, copy, edit, familyOf, find, group, isOwn, LIMITS, move, newId, nextLength, problem, readCadence, readClock, repeat, replaceIn, seconds, step, stepsOf, toBlocks, toSteps, ungroup, versions } from "../custom.mjs";
import { FOCUSED } from "../focused.mjs";
import { BUILTIN } from "../builtin.mjs";
import { readWorkout } from "../shared/checks.ts";
import { partsOf, workout } from "../training.mjs";

const bare = (steps) =>
  steps.map(({ key, steps, ...rest }) => (steps ? { ...rest, steps: bare(steps) } : rest));
const again = (steps) => bare(toSteps(toBlocks(steps), true));

test("steps come back as they were", () => {
  const steps = [
    ADD.warmup[1](),
    step(300, 95),
    step(300, 95), // Two of the same aren't a repeat
    repeat(3, [step(240, 110, 110, { cadence: "95" }), step(60, 120), step(180, 55)]),
    repeat(3, [step(240, 110), step(180, 55)]), // The next one starts its own rounds
    repeat(2, [step(60, 60, 90), step(45, 50)]),
    step(300, 60, 90),
    step(300, 90, 60),
    ADD.cooldown[1](),
  ];
  assert.deepEqual(again(steps), bare(steps));
});

test("random workouts come back as they were", () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const one = () => {
    const sec = 5 * (1 + random(400));
    const from = 40 + random(120);
    // Under 16 seconds there is no room for a ramp.
    return step(sec, from, random(3) || sec < 60 ? from : from + 5 + random(60), { cadence: random(4) ? null : String(80 + random(20)) });
  };
  for (let i = 0; i < 400; i++) {
    const steps = Array.from({ length: 1 + random(6) }, () =>
      random(3) ? one() : repeat(2 + random(12), Array.from({ length: 1 + random(4) }, one)),
    );
    assert.deepEqual(toBlocks(toSteps(toBlocks(steps), true)), toBlocks(steps));
    assert.deepEqual(again(steps), bare(steps));
  }
});

test("a copy of every Aero workout rides the same", () => {
  for (const w of [...FOCUSED, ...BUILTIN].map(workout)) {
    const ride = (blocks) => blocks.map(([, sec, pct, cadence]) => [sec, pct, cadence || null]);
    const steps = stepsOf(w);
    assert.deepEqual(ride(toBlocks(steps)), w.intervals.map((b) => [b.durationSec, b.pctFtp, b.cadenceTarget || null]), w.name);
    assert.ok(steps.length <= w.intervals.length);
  }
});

test("repeats of a file are found", () => {
  const blocks = [["Warmup", 600, 50, null], ...Array.from({ length: 5 }, (_, i) => [[`Effort ${i + 1}`, 180, 115, null], ["Recovery", 180, 50, null]]).flat(), ["Steady", 300, 50, null]];
  const steps = toSteps(blocks);
  assert.deepEqual(steps.map((s) => s.times ?? 1), [1, 5, 1]);
  assert.equal(steps[1].steps.length, 2);
});

test("a saved workout passes the checks of the account and the phone", () => {
  const steps = [...blank(), repeat(99, [step(20, 150), step(10, 50)])];
  const row = { id: newId(), source: "Local", name: "Test", description: "", blocks: toBlocks(steps) };
  assert.deepEqual(readWorkout(row), row);
  const w = workout(row);
  assert.equal(w.durationSec, seconds(steps));
  assert.ok(w.level >= 1);
  // The ride has a warm-up as one interval, and one for each step.
  assert.equal(partsOf(w.intervals).length, 2 + 99 * 2);
});

test("steps are added, moved, copied and removed", () => {
  let steps = blank();
  const [warm, cool] = steps;
  const main = ADD.intervals[1]();
  steps = add(steps, main);
  assert.deepEqual(steps.map((s) => s.key), [warm.key, main.key, cool.key]); // Before the cool-down
  const steady = ADD.steady[1]();
  steps = add(steps, steady, main.steps[0].key); // After the whole repeat
  assert.equal(steps[2], steady);
  assert.ok(!canMove(steps, warm.key, -1) && canMove(steps, warm.key, 1));
  assert.equal(move(steps, steady.key, -1)[1], steady);
  assert.equal(move(steps, main.steps[1].key, -1)[1].steps[1], main.steps[0]);
  assert.equal(move(steps, warm.key, -1), steps);
  const [twice, last] = copy(steps, main.key);
  assert.equal(twice.length, 5);
  assert.equal(new Set(twice.flatMap((s) => [s.key, ...(s.steps ?? []).map((t) => t.key)])).size, 9);
  assert.equal(find(twice, last).times, 4);
  // A repeat without steps goes too.
  const gone = main.steps.reduce((list, s) => edit(list, s.key, () => []), steps);
  assert.ok(!gone.some((s) => s.key === main.key));
  const grouped = group(steps, steady.key);
  assert.equal(grouped[2].times, 4);
  assert.deepEqual(bare(ungroup(grouped, grouped[2].key)).slice(2, 4).map((s) => s.from), [65, 50]);
});

test("values stay within the limits", () => {
  const one = step(60, 100);
  assert.equal(change(one, { sec: 0 }).sec, LIMITS.sec[0]);
  assert.equal(change(one, { from: 900 }).from, LIMITS.pct[1]);
  assert.equal(change(repeat(3, [one]), { times: 1 }).times, 2);
  // Another power has another name, but a warm-up is one at any power.
  const named = { ...one, name: "Over" };
  assert.equal(change(named, { sec: 90 }).name, "Over");
  assert.equal(change(named, { from: 60, to: 60 }).name, undefined);
  assert.equal(change(ADD.warmup[1](), { from: 60 }).name, "Warm-up");
  assert.equal(problem([]), "No steps");
  assert.equal(problem([repeat(99, [step(600, 60)])]), "12 hours at most");
  assert.equal(problem([repeat(99, [step(300, 60, 90)])]), "Too many steps");
  assert.equal(problem(blank()), "");
});

test("lengths and cadences as they are typed", () => {
  for (const [text, sec] of [["4:30", 270], ["1:05:00", 3900], ["5", 300], ["7,5", 450], ["90 s", 90], ["90s", 90], ["10 min", 600], ["1 h 30", 5400], ["1h", 3600], ["2m 30s", 150], ["", null], ["abc", null], ["4:75", null]])
    assert.equal(readClock(text), sec, text);
  for (const sec of [5, 65, 270, 3900, 36000]) assert.equal(readClock(clock(sec)), sec);
  assert.deepEqual([[60, 1], [60, -1], [55, 1], [300, 1], [300, -1], [270, 1], [610, -1]].map(([sec, way]) => nextLength(sec, way)), [75, 55, 60, 360, 285, 285, 600]);
  assert.deepEqual(["90", "85 – 95", "", "abc", "95-85", "900"].map(readCadence), ["90", "85-95", null, undefined, undefined, undefined]);
});

test("a name without the rider's help", () => {
  assert.equal(autoName([...blank(), repeat(5, [step(240, 110), step(180, 55)])]), "VO₂ max 5×4");
  assert.equal(autoName([repeat(10, [step(30, 130), step(30, 50)])]), "Anaerobic 10×30 s");
  assert.equal(autoName([repeat(3, [step(450, 90), step(180, 55)])]), "Sweet spot 3×7:30");
  assert.equal(autoName([step(3600, 65)]), "Endurance 60 min");
  assert.equal(autoName([]), "");
});

test("an edited workout is the next version of the same one", () => {
  const first = newId(undefined, 1790000000000);
  assert.ok(isOwn(first) && /^Local:[0-9a-f]{32}$/.test(first));
  const second = newId(first, 1790000100000);
  assert.equal(familyOf(second), familyOf(first));
  // Also when this device's clock is behind.
  const third = newId(second, 1780000000000);
  const file = "Local:" + "b".repeat(32);
  const row = (id) => ({ id });
  assert.deepEqual(versions([first, third, file, second].map(row)), { rows: [third, file].map(row), older: [first, second].map(row) });
  // A changed file is a workout of its own, so the file can be imported again.
  assert.notEqual(familyOf(newId(file)), familyOf(file));
});

test("the coming days follow an edited workout, and ridden ones don't", () => {
  const before = newId(undefined, 1790000000000);
  const after = newId(before, 1790000100000);
  const plans = { "2027-01-01": before, "2027-01-02": before, "2027-01-03": before, "2027-01-04": "aero-x", "2027-01-05": null };
  const next = (ridden) => replaceIn({ plans, favorites: ["aero-x", before] }, before, after, new Set(ridden), "2027-01-02");
  assert.deepEqual(next([]).plans, { ...plans, "2027-01-02": after, "2027-01-03": after });
  assert.deepEqual(next(["2027-01-02"]).plans, { ...plans, "2027-01-03": after });
  assert.deepEqual(next([]).favorites, ["aero-x", after]);
});
