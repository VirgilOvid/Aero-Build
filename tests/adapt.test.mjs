import assert from "node:assert/strict";
import test from "node:test";
import { adaptPlan, applyChanges, countOn } from "../adapt.mjs";
import { BUILTIN } from "../builtin.mjs";
import { FOCUSED } from "../focused.mjs";
import { kindOf, STRONG } from "../levels.mjs";
import { defaultProgressionLevels, generateTrainingPlan, movePlanned } from "../planner.mjs";
import { readSettings } from "../shared/checks.ts";
import { findWorkout, workout as buildWorkout } from "../training.mjs";

// Threshold, sweet spot and VO2 max in steps, as in a real library.
const made = (kind, n, minutes, power, rest) => ({
  id: `t:${kind}-${n}x${minutes}-${power}`,
  source: "Test",
  name: `${kind} ${n}x${minutes} ${power}`,
  description: "",
  blocks: [["warmup", 480, 60, null], ...Array.from({ length: n }, () => [["work", minutes * 60, power, null], ["rest", rest * 60, 50, null]]).flat(), ["cooldown", 300, 45, null]],
});
const rows = [];
for (const power of [96, 98, 100, 102]) for (const [n, m] of [[2, 8], [3, 8], [2, 12], [4, 8], [3, 10], [2, 15], [3, 12], [2, 18], [4, 10], [3, 15], [2, 20]]) rows.push(made("Threshold", n, m, power, 4));
for (const power of [88, 90, 92]) for (const [n, m] of [[2, 10], [3, 10], [2, 15], [3, 12], [2, 20], [3, 15], [4, 12]]) rows.push(made("Sweet", n, m, power, 4));
for (const power of [108, 112, 116]) for (const [n, m] of [[4, 2], [5, 2], [4, 3], [6, 2], [5, 3], [4, 4], [6, 3], [5, 4]]) rows.push(made("VO2", n, m, power, 3));
const library = [...BUILTIN, ...rows].map(buildWorkout);

const start = "2027-01-04";
const levels = defaultProgressionLevels(250, 75, "intermediate");
const plan = generateTrainingPlan(
  { startDate: start, totalWeeks: 12, dayMinutes: { 2: 60, 4: 60, 6: 90 }, disciplineId: "gran_fondo", experience: "intermediate", ftp: 250, weightKg: 75 },
  library,
  levels,
);
const planMeta = { config: plan.config, phases: plan.phases, dayMeta: plan.dayMeta, levels: plan.levels, createdAt: 1 };
const plans = plan.planMap;
const at = (id) => findWorkout(library, id);
const keys = (kind) => Object.keys(plans).filter((d) => plan.dayMeta[d].slot.startsWith("Key") && plan.dayMeta[d].weekRole === "Build" && kindOf(at(plans[d])) === kind);
const kind = "threshold";
const rowsOf = (kind) => library.filter((w) => kindOf(w) === kind);
const today = keys(kind)[2];
/** The rider's levels after the hardest ride of each kind so far. */
const after = (day, change = {}) => {
  const now = { ...levels };
  for (const k of Object.keys(now)) for (const d of keys(k)) if (d < day) now[k] = Math.max(now[k], at(plans[d]).level);
  for (const [k, by] of Object.entries(change)) now[k] = +(now[k] + by).toFixed(1);
  return now;
};
const ask = (change, rest = {}) => adaptPlan({ plans, planMeta, library, levels: after(rest.today ?? today, change), today, ...rest });

test("a new plan asks nothing", () => {
  assert.equal(adaptPlan({ plans, planMeta, library, levels, today: start }), null);
  assert.equal(adaptPlan({ plans: {}, planMeta: null, library, levels, today: start }), null);
});

test("after a ride that was too hard, only the coming rides of that kind get easier", () => {
  const change = ask({ [kind]: -0.8 });
  assert.deepEqual(change.kinds.map((k) => k.kind), [kind]);
  assert.ok(change.changes.length >= 2);
  for (const { day, from, to } of change.changes) {
    assert.ok(day >= today);
    assert.equal(from.id, plans[day]);
    assert.ok(to.level < from.level, `${from.name} → ${to.name}`);
    assert.equal(to.durationMin, from.durationMin);
    assert.equal(kindOf(to), kind);
    assert.equal(plan.dayMeta[day].weekRole, "Build");
  }
  assert.ok(change.changes[0].to.level <= after(today, { [kind]: -0.8 })[kind] + 0.8);
});

test("a rider who got better gets harder rides, but not when tired", () => {
  const change = ask({ [kind]: 1 });
  assert.ok(change.changes.length);
  for (const { from, to } of change.changes) {
    assert.ok(to.level > from.level);
    assert.equal(to.durationMin, from.durationMin);
  }
  assert.equal(ask({ [kind]: 1 }, { tired: true }), null);
});

test("harder rides stay possible, except for a rider who has shown more", () => {
  const all = FOCUSED.map(buildWorkout);
  const long = generateTrainingPlan({ ...plan.config, dayMinutes: { 2: 90, 4: 90, 6: 120 }, disciplineId: "climbing_road" }, all, levels);
  const hardest = (level) => {
    const now = { ...levels, [kind]: level };
    const change = adaptPlan({ plans: long.planMap, planMeta: { ...planMeta, dayMeta: long.dayMeta }, library: all, levels: now, today: start });
    return Math.max(...change.changes.map(({ to }) => to.level));
  };
  assert.ok(hardest(6.8) > 6 && hardest(6.8) < STRONG.intermediate, `${hardest(6.8)}`);
  assert.ok(hardest(7.6) >= STRONG.intermediate && hardest(7.6) <= 7.6, `${hardest(7.6)}`);
});

test("a small difference changes nothing", () => {
  const next = at(plans[today]).level;
  const now = after(today)[kind];
  assert.ok(next - now <= 0.8);
  assert.equal(ask({ [kind]: 0.3 }), null);
});

test("today's ride changes only before it is ridden", () => {
  assert.equal(ask({ [kind]: -0.8 }).changes[0].day, today);
  assert.ok(ask({ [kind]: -0.8 }, { ridden: true }).changes[0].day > today);
});

test("rides that the rider chose, or moved, are treated right", () => {
  const own = { ...plans, [today]: library.find((w) => w.durationMin === 60 && w.id !== plans[today]).id };
  assert.ok(!ask({ [kind]: -0.8 }, { plans: own }).changes.some((c) => c.day === today));
  const to = keys(kind)[2].slice(0, 8) + String(+today.slice(8) + 1).padStart(2, "0");
  const moved = movePlanned(plans, planMeta, today, to, plans[today]);
  assert.ok(ask({ [kind]: -0.8 }, moved).changes.some((c) => c.day === to));
});

test("another ride of the same kind today asks nothing before it is ridden", () => {
  let steep = 0;
  for (const day of keys(kind).slice(1, -1)) {
    const [, next] = keys(kind).filter((d) => d >= day);
    const other = rowsOf(kind).filter(({ id }) => id !== plans[day]).sort((a, b) => Math.abs(a.level - at(plans[day]).level) - Math.abs(b.level - at(plans[day]).level))[0];
    for (const by of [0, -0.1, -0.2]) {
      if (ask({ [kind]: by }, { today: day })) continue;
      if (at(plans[next]).level - after(day, { [kind]: by })[kind] > 0.8) steep++;
      assert.equal(ask({ [kind]: by }, { today: day, plans: { ...plans, [day]: other.id } }), null, `${day} ${by}`);
    }
  }
  assert.ok(steep, "a plan where the ride after it is a big step");
});

test("the plan is asked about once: after yes and after no", () => {
  const now = after(today, { [kind]: -0.8 });
  const change = ask({ [kind]: -0.8 });
  const yes = applyChanges(plans, planMeta, change);
  for (const { day, to } of change.changes) {
    assert.equal(yes.plans[day], to.id);
    assert.equal(yes.planMeta.dayMeta[day].id, to.id);
    assert.equal(yes.planMeta.dayMeta[day].week, planMeta.dayMeta[day].week);
  }
  assert.deepEqual(Object.keys(yes.plans), Object.keys(plans));
  assert.equal(adaptPlan({ ...yes, library, levels: now, today }), null);
  const no = countOn(planMeta, change);
  assert.equal(adaptPlan({ plans, planMeta: no, library, levels: now, today }), null);
  // Too hard again: a new question.
  const later = keys(kind)[3];
  assert.ok(adaptPlan({ plans, planMeta: no, library, levels: now, today: later }));
  // The plan that was given is not changed.
  assert.equal(plans, plan.planMap);
  assert.equal(planMeta.levelsFrom, undefined);
});

test("a plan from before this version can only get easier", () => {
  const { levels: _, ...old } = planMeta;
  assert.equal(ask({ [kind]: 1 }, { planMeta: old }), null);
  assert.ok(ask({ [kind]: -0.8 }, { planMeta: old }));
});

test("the account keeps what a plan counts on", () => {
  const next = countOn(planMeta, ask({ [kind]: -0.8 }));
  const kept = readSettings({ planMeta: JSON.parse(JSON.stringify(next)) }).planMeta;
  assert.deepEqual(kept.levels, next.levels);
  assert.deepEqual(kept.levelsFrom, { [kind]: today });
  assert.equal(readSettings({ planMeta: { ...next, levelsFrom: { [kind]: "soon" } } }).planMeta.levelsFrom, undefined);
});
