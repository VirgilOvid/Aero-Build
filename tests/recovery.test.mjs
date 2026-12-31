// Days when a rider isn't ready for a hard ride, and where that ride goes.
import assert from "node:assert/strict";
import test from "node:test";
import { withinLoad } from "../dose.mjs";
import { BUILTIN } from "../builtin.mjs";
import { FOCUSED } from "../focused.mjs";
import { kindOf } from "../levels.mjs";
import { addDaysStr, createRampTestWorkout, daysBetween, evaluateReadiness, generateTrainingPlan } from "../planner.mjs";
import { moveHard, recoverySigns, undoMove } from "../recovery.mjs";
import { easyRide } from "../timeoff.mjs";
import { findWorkout, shortest, workout } from "../training.mjs";

const today = "2027-03-01";
/** Mornings with these values around a normal one: 60 ms, 50 bpm and 7.5 hours. */
const mornings = (count, change = () => ({})) =>
  Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i * 1.7);
    return { day: addDaysStr(today, -i - 1), hrv: 60 * Math.exp(0.1 * wave), restingHR: 50 + wave, sleepSecs: (7.5 + 0.4 * wave) * 3600, ...change(i + 1) };
  });
const signs = (now, past = mornings(50)) => {
  const all = recoverySigns({ day: today, hrv: 60, restingHR: 50, sleepSecs: 27000, ...now, past }, today);
  return Object.keys(all).filter((key) => all[key]);
};

test("sleep, heart rate variability and resting heart rate count against the rider's own normal", () => {
  assert.deepEqual(signs({}), []);
  assert.deepEqual(signs({ sleepSecs: 5.7 * 3600 }), ["shortSleep"]);
  const short = mornings(50, () => ({ sleepSecs: 5.8 * 3600 }));
  assert.deepEqual(signs({ sleepSecs: 5.7 * 3600 }, short), [], "a rider who always sleeps that long");
  assert.deepEqual(signs({ sleepSecs: 4.8 * 3600 }, short), ["shortSleep"]);
  const long = mornings(50, () => ({ sleepSecs: 9 * 3600 }));
  assert.deepEqual(signs({ sleepSecs: 7.2 * 3600 }, long), [], "seven hours are enough for a hard ride");
  assert.deepEqual(signs({ sleepSecs: 6.5 * 3600 }, long), ["shortSleep"]);

  assert.deepEqual(signs({ hrv: 50 }), ["lowHrv"], "far below normal");
  assert.deepEqual(signs({ hrv: 55 }), [], "one morning a little below");
  assert.deepEqual(signs({ hrv: 55 }, mornings(50, (ago) => (ago < 7 ? { hrv: 55 } : {}))), ["lowHrv"], "a whole week below");
  assert.deepEqual(signs({ hrv: 90 }), []);

  assert.deepEqual(signs({ restingHR: 56 }), ["highRhr"]);
  assert.deepEqual(signs({ restingHR: 53 }), []);
});

test("without enough mornings there is no normal, and only very short sleep counts", () => {
  const few = mornings(12);
  assert.deepEqual(signs({ hrv: 30, restingHR: 70 }, few), []);
  assert.deepEqual(signs({ sleepSecs: 5.7 * 3600 }, few), ["shortSleep"]);
  assert.deepEqual(signs({ hrv: null, restingHR: null, sleepSecs: null }), []);
  assert.deepEqual(recoverySigns(null, today), {});
  assert.deepEqual(recoverySigns({ day: "2027-02-28", sleepSecs: 3600 }, today), {}, "yesterday's");
  assert.equal(evaluateReadiness({ lowHrv: true }).state, "YELLOW");
  assert.equal(evaluateReadiness({ lowHrv: true, highRhr: true, shortSleep: true }).state, "RED");
  assert.equal(evaluateReadiness({}).state, "GREEN");
});

const library = [...BUILTIN.map(workout), createRampTestWorkout(250)];
const make = (dayMinutes, more) => {
  const { planMap: plans, ...meta } = generateTrainingPlan(
    { startDate: "2027-01-04", dayMinutes, totalWeeks: 12, disciplineId: "gran_fondo", ftp: 250, weightKg: 75, ...more },
    library,
  );
  return { plans, planMeta: { config: meta.config, dayMeta: meta.dayMeta, levels: meta.levels }, library };
};
const on = (plans, day) => (plans[day] ? findWorkout(library, plans[day]) : null);
const move = (plan, day) => moveHard({ ...plan, today: day, easy: easyRide(on(plan.plans, day), library, "intermediate") });
const hardDays = (plans) => Object.keys(plans).filter((day) => on(plans, day).isKeyStress).sort();

test("a hard ride moves within its week, and every day keeps its length", () => {
  let moved = 0;
  let all = 0;
  for (const days of [{ 2: 60, 4: 60, 6: 90 }, { 1: 45, 2: 60, 3: 60, 4: 60, 5: 45, 6: 120, 0: 90 }, { 2: 45, 3: 90, 5: 45, 0: 180 }]) {
    const plan = make(days, { includeRampTest: true, retest: true });
    for (const day of hardDays(plan.plans)) {
      const meta = plan.planMeta.dayMeta[day];
      const next = move(plan, day);
      all++;
      if (!next) continue;
      moved++;
      const hard = hardDays(next.plans);
      assert.equal(hard.length, hardDays(plan.plans).length, "none is lost");
      assert.ok(!hard.includes(day));
      assert.ok(hard.every((d, i) => !i || daysBetween(hard[i - 1], d) >= 2), "never two days in a row");
      for (const d of Object.keys(plan.plans)) {
        assert.equal(on(next.plans, d).durationMin, on(plan.plans, d).durationMin);
        assert.equal(next.planMeta.dayMeta[d].id, next.plans[d]);
        assert.equal(next.planMeta.dayMeta[d].week, plan.planMeta.dayMeta[d].week);
        if (d < day) assert.equal(next.plans[d], plan.plans[d]);
      }
      const { day: to, workout: ride } = next.moves[0];
      assert.equal(next.planMeta.dayMeta[to].week, meta.week);
      assert.equal(next.planMeta.dayMeta[to].slot, meta.slot);
      assert.equal(!!next.planMeta.dayMeta[to].isRampTest, !!meta.isRampTest);
      assert.ok(Math.abs(ride.level - on(plan.plans, day).level) <= 1);
      assert.deepEqual(undoMove(next.plans, next.planMeta, next.back, day), { plans: plan.plans, planMeta: plan.planMeta });
    }
  }
  assert.ok(moved / all > 0.5, `${moved} of ${all}`);
});

test("moving a very hard ride to a shorter day respects the new load limit", () => {
  const all = FOCUSED.map(workout);
  const hard = all.find((w) => kindOf(w) === "threshold" && w.level >= 7.4 && w.level < 8 && shortest(w) > 65);
  assert.ok(hard, "a ride that needs more than 65 minutes");
  const day = (n) => addDaysStr(today, n);
  const easy = all.find((w) => kindOf(w) === "endurance");
  const ids = { [day(0)]: `${hard.id}@90`, [day(3)]: `${easy.id}@65` };
  const dayMeta = Object.fromEntries(Object.entries(ids).map(([d, id], i) => [d, { id, week: 1, phase: "Build", weekRole: "Build", slot: i ? "Endurance" : "Key THRESHOLD" }]));
  const moved = moveHard({ plans: ids, planMeta: { dayMeta }, library: all, today, easy: findWorkout(all, `${easy.id}@90`) });
  const next = moved.moves[0].workout;
  assert.equal(next.durationMin, 60);
  assert.equal(kindOf(next), "threshold");
  assert.ok(withinLoad(next.intervals, "threshold"));
  assert.ok(next.level <= hard.level && next.level >= hard.level - 1);
});

test("when the week has no room, the hard ride doesn't move", () => {
  const twoDays = make({ 6: 90, 0: 90 });
  for (const day of hardDays(twoDays.plans)) assert.equal(move(twoDays, day), null);
  const plan = make({ 2: 60, 4: 60, 6: 90 });
  const first = hardDays(plan.plans).find((day) => move(plan, day));
  const { day: to } = move(plan, first).moves[0];
  // The rider's own rides stay, and a hard one next to it is in the way.
  const own = { ...plan, plans: { ...plan.plans, [to]: "w-ss-3x12" } };
  assert.notEqual(move(own, first)?.moves[0].day, to);
  const beside = { ...plan, plans: { ...plan.plans, [addDaysStr(to, 1)]: "w-ss-3x12" } };
  assert.notEqual(move(beside, first)?.moves[0].day, to);
  const easyDay = Object.keys(plan.plans).find((day) => !on(plan.plans, day).isKeyStress);
  assert.equal(moveHard({ ...plan, today: easyDay, easy: on(plan.plans, easyDay) }), null);
});

test("after a change on the other day, the move stays", () => {
  const plan = make({ 2: 60, 4: 60, 6: 90 });
  const day = hardDays(plan.plans).find((d) => move(plan, d));
  const next = move(plan, day);
  const changed = { ...next.plans, [next.moves[0].day]: "w-ss-3x12" };
  assert.equal(undoMove(changed, next.planMeta, next.back, day), null);
  // Another easy ride for today changes nothing about the other day.
  const shorter = { ...next.plans, [day]: "w-z1-rec-30" };
  assert.deepEqual(undoMove(shorter, next.planMeta, next.back, day).plans, plan.plans);
  assert.equal(undoMove(next.plans, next.planMeta, undefined, day), null);
});
