import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarOf } from "../sessions.mjs";
import { readItem } from "../shared/checks.ts";
import { CREW } from "../space/crew.mjs";
import { kindBy, otherRides, withRuns } from "../space/others.mjs";
import { paints } from "../space/paint.mjs";
import { report } from "../space/report.mjs";
import { withOthers } from "../space/rides.mjs";
import { expedition, settle, weekGoal, weekState } from "../space/rules.mjs";
import { addDaysStr } from "../planner.mjs";

const MONDAY = "2026-11-02";
const day = (n) => addDaysStr(MONDAY, n);
const at = (day, hour = 9) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();
const activity = (n, more = {}) => ({ id: "i" + n, type: "Run", day: day(n), start: new Date(at(day(n))).toISOString(), seconds: 3600, tss: 60, name: "Along the river", ...more });
const begun = { ["start-" + MONDAY]: { at: at(MONDAY, 0) } };
const NOW = at(day(20));
/** What the game pays for these activities and sessions. */
function pay({ activities = [], sessions = {}, rides = [], book = begun, plans = {}, planMeta = null, waits, now = NOW }) {
  const days = calendarOf(sessions, {}, day(20));
  const plan = withRuns(planMeta, days);
  const others = otherRides({ activities, days, book, plans, planMeta: plan, waits, now });
  return settle(book, { rides: [...rides, ...others], plans, planMeta: plan, now, today: addDaysStr(MONDAY, 20) });
}
const paid = (added) => Object.keys(added).filter((id) => id.startsWith("ride-"));
const amounts = ({ fuel, alloy, crystal, sec }) => [fuel, alloy, crystal, sec];
const inAero = (n, more) => ({ id: "aero" + n, day: day(n), start: at(day(n)), seconds: 3600, minutes: 60, time: 3600, crew: 1, ...more });
const session = (n, workout, more) => ({ day: day(n), workout, plan: 1, week: 1, ...more });

test("an hour of any sport pays like an hour on the bike, and harder doesn't pay more", () => {
  const added = pay({
    activities: [activity(0), activity(1, { type: "Ride", tss: 95 }), activity(2, { type: "OpenWaterSwim", tss: null }), activity(3, { type: "NordicSki", tss: 20 })],
    rides: [inAero(4)],
  });
  assert.equal(paid(added).length, 5);
  for (const id of paid(added)) assert.deepEqual(amounts(added[id]), [90, 45, 15, 3600], id);
  assert.deepEqual(paid(added).map((id) => added[id].sport), [1, 0, 2, 3, undefined]);
  assert.equal(added["week-" + MONDAY].full, true, "three of them are a full week without a plan");
  // Another Aero can read them.
  for (const id of paid(added)) assert.deepEqual(readItem("space/" + id, structuredClone(added[id])), added[id]);
});

test("walks, strength and what has no time pay nothing", () => {
  const activities = [activity(0, { type: "Walk" }), activity(1, { type: "WeightTraining" }), activity(2, { type: undefined, source: "STRAVA", seconds: null }), activity(3, { start: "" })];
  assert.deepEqual(paid(pay({ activities })), []);
  assert.deepEqual(paid(pay({ activities: [activity(-3)] })), [], "from before the game");
  assert.deepEqual(paid(pay({ activities: [activity(0, { type: "Ride" })], waits: () => true })), [], "still compared with the plan");
});

test("the load tells who of the crew it was for", () => {
  const who = (tss) => CREW.find(({ kinds }) => kinds.includes(kindBy({ tss, seconds: 3600 }))).name;
  assert.deepEqual([25, 50, 70, 90, null].map(who), ["Juno", "Ines", "Otto", "Mika", "Ines"]);
});

test("the same workout never pays twice", () => {
  const start = (minutes) => new Date(at(day(0)) + minutes * 60000).toISOString();
  // A ride in Aero that a watch recorded too, and two apps with the same run.
  const watch = activity(0, { type: "Ride", start: start(-2), seconds: 3700 });
  assert.deepEqual(paid(pay({ rides: [inAero(0)], activities: [watch] })), ["ride-aero0"]);
  const both = pay({ activities: [activity(0), activity(0, { id: "import-9", start: start(1) })] });
  assert.equal(paid(both).length, 1);
  // The ride in Aero comes from another device after its copy from the watch was paid.
  const book = { ...begun, ...pay({ activities: [activity(0, { type: "Ride" })] }) };
  assert.deepEqual(paid(pay({ book, rides: [inAero(0)] })), []);
  // Two in a row are two, also when both are in Aero.
  assert.equal(paid(pay({ activities: [activity(0), activity(0, { id: "later", start: start(60) })] })).length, 2);
  assert.equal(paid(pay({ rides: [inAero(0), { ...inAero(0), id: "second" }] })).length, 2);
  // A file from Intervals.icu is the same as there.
  assert.deepEqual(paid(pay({ activities: [activity(0, { id: "import-1", externalId: "i5", source: "Intervals.icu" })] })), ["ride-icu-i5"]);
});

test("the runs and swims of the plan are part of the week", () => {
  const plans = { [day(1)]: "ride", [day(5)]: "ride" };
  const planMeta = { createdAt: 1, config: { startDate: MONDAY }, dayMeta: { [day(1)]: { weekRole: "Build" }, [day(5)]: { weekRole: "Build" } } };
  const sessions = {
    a: session(0, "run.easy.40", { by: "i0", part: 98 }),
    b: session(2, "run.long.60", { by: "i2 i2b", part: 95 }),
    c: session(3, "swim.endurance.45.8x200"),
  };
  const days = calendarOf(sessions, {}, day(6));
  const plan = withRuns(planMeta, days);
  assert.deepEqual(weekGoal(MONDAY, plans, plan), { goal: 5, byPlan: true, easy: false });
  const activities = [activity(0, { seconds: 2400 }), activity(2, { seconds: 1800 }), activity(2, { id: "i2b", seconds: 1800, start: new Date(at(day(2), 18)).toISOString() })];
  const rides = [inAero(1), inAero(5)];
  const added = pay({ activities, sessions, plans, planMeta, rides });
  // Two runs that are one of the plan are one finished workout.
  assert.deepEqual(["ride-icu-i0", "ride-icu-i2", "ride-icu-i2b"].map((id) => added[id].done), [true, true, undefined]);
  assert.equal(added["week-" + MONDAY], undefined, "the swim is missing");
  const book = { ...begun, ...added };
  assert.equal(weekState(book, plans, plan, day(3)).done, 4);
  // The rider checks it off without a watch. It counts at once, and when it does arrive, not again.
  const checked = { ...sessions, c: { ...sessions.c, done: true } };
  const more = pay({ book, activities, sessions: checked, plans, planMeta, rides });
  assert.deepEqual([paid(more), more["ride-hand-c"].sport, more["week-" + MONDAY].full], [["ride-hand-c"], 2, true]);
  const swum = { ...sessions, c: { ...sessions.c, done: true, by: "i3", part: 100 } };
  assert.deepEqual(paid(pay({ book: { ...book, ...more }, activities: [...activities, activity(3, { type: "Swim" })], sessions: swum, plans, planMeta, rides })), []);
  // A short one is paid for its time, and isn't finished.
  const short = pay({ activities: [activity(0, { seconds: 1500 })], sessions: { a: session(0, "run.easy.40", { by: "i0", part: 62 }) }, plans, planMeta });
  assert.deepEqual([short["ride-icu-i0"].done, short["ride-icu-i0"].sec], [undefined, 1500]);
});

test("a plan with nothing but runs is a plan", () => {
  const sessions = Object.fromEntries(Array.from({ length: 28 }, (_, n) => n).filter((n) => n % 7 % 2 === 0).map((n) => ["s" + n, session(n, "run.easy.40", { by: "i" + n, part: 100 })]));
  const planMeta = withRuns({ createdAt: 1, config: { startDate: MONDAY } }, calendarOf(sessions, {}, day(27)));
  assert.equal(weekGoal(MONDAY, {}, planMeta).goal, 4);
  const activities = Object.keys(sessions).map((id) => activity(+id.slice(1), { seconds: 2400 }));
  const rides = otherRides({ activities, days: calendarOf(sessions, {}, day(27)), book: begun, plans: {}, planMeta, now: at(day(28)) });
  const added = settle(begun, { rides, plans: {}, planMeta, now: at(day(28)), today: day(28) });
  assert.equal(Object.keys(added).filter((id) => id.startsWith("week-")).length, 4);
  assert.equal(added["plan-" + day(27)].rides, 16);
  assert.ok(added["expedition-2026-11"]);
  assert.equal(expedition({ ...begun, ...added }, {}, planMeta, day(27)).earned, true);
});

test("an easy week of a run plan is easy in the game", () => {
  const easy = { weekRole: "Deload" };
  const sessions = { a: session(0, "run.easy.40", { ...easy, by: "i0", part: 100 }), b: session(9, "run.easy.40", { weekRole: "Build", by: "i9", part: 100 }) };
  const planMeta = withRuns({ createdAt: 1, config: { startDate: MONDAY } }, calendarOf(sessions, {}, day(13)));
  assert.deepEqual([0, 7].map((n) => weekGoal(day(n), {}, planMeta).easy), [true, false]);
  const added = pay({ activities: [activity(0), activity(9)], sessions, planMeta: { createdAt: 1, config: { startDate: MONDAY } } });
  assert.deepEqual([added["week-" + MONDAY].easy, added["week-" + day(7)].easy], [true, undefined]);
  // Juno, the medic, learns from the easy one.
  assert.deepEqual(["ride-icu-i0", "ride-icu-i9"].map((id) => CREW[added[id].crew].name), ["Juno", "Ines"]);
});

test("the hours of other sports stay in the totals", () => {
  const added = pay({ activities: [activity(0), activity(1)] });
  const book = { ...begun, ...added };
  const logs = [{ id: "a", start: at(day(3)), dateLabel: day(3), seconds: 7200 }];
  assert.deepEqual(withOthers(book, logs).map(({ id, dateLabel, name }) => [id, dateLabel, name]), [["a", day(3), undefined], ["icu-i1", day(1), "Run"], ["icu-i0", day(0), "Run"]]);
  assert.equal(withOthers({}, logs), logs);
  assert.equal(paints(book, logs).find(({ id }) => id === "violet").goal.so, 4);
  const { rides, hours } = report(book, withOthers(book, logs), 2026, NOW);
  assert.deepEqual([rides, hours], [3, 4]);
});
