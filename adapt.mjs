// The plan follows the rider. A plan counts on a level for each kind of hard ride: the
// one it started with, then the hardest of its rides so far. When the rider's own level
// is no longer close to that, the coming rides of this kind get easier or harder by the
// difference. Their day, their length and their kind stay.
import { intervalEffort, kindOf, PROGRESS } from "./levels.mjs";
import { addDaysStr, cutOf, MOST_WORK, pickWorkout } from "./planner.mjs";
import { findWorkout, shortest } from "./training.mjs";

/** How far apart the levels may be. A ride that is too hard is worse than one that is
 * too easy, so the plan gets easier sooner than harder. */
const EASIER = 0.3;
const HARDER = 0.5;
/** The next ride may be this much above the rider's level, after a ride that they finished
 * (kept) or not (short). A bigger step is brought down to AIM above it. */
const STEP = { kept: 0.8, short: 0.6 };
const AIM = 0.3;
/** A plan that was too hard also climbs more slowly from there. */
const SLOWER = 0.6;

/** The hard rides in order. `own` ones are still as the plan made them. */
function hardRides({ plans, planMeta, library }) {
  return Object.entries(planMeta.dayMeta)
    .filter(([day, meta]) => plans[day] && meta.weekRole === "Build" && meta.slot?.startsWith("Key "))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, { id }]) => ({ day, own: !id || id === plans[day], workout: findWorkout(library, plans[day]) }))
    .filter(({ workout }) => workout && PROGRESS[kindOf(workout)])
    .map((ride) => ({ ...ride, kind: kindOf(ride.workout) }));
}

/** An effort some levels higher or lower: more or less work, longer or shorter intervals
 * and more or less power, each by its part. */
function shift({ work, minutes, power }, levels, kind, most) {
  const { work: w, minutes: m, power: p } = PROGRESS[kind];
  const by = levels / 9;
  const goal = Math.min(most, Math.max(w[0] * 0.8, work + by * (w[1] - w[0])));
  return {
    most,
    work: goal,
    minutes: Math.min(goal, minutes * (m[1] / m[0]) ** by),
    power: power + by * (p[1] - p[0]),
  };
}

/** The first day that hasn't had its ride yet. */
const firstOpen = (today, ridden) => (ridden ? addDaysStr(today, 1) : today);

/** What should change in the plan, or null. `levels` are the rider's (riderLevels), and
 * `ridden` says whether today's ride is done. Nothing gets harder for a `tired` rider. */
export function adaptPlan({ plans, planMeta, library, levels, experience = "intermediate", rider = planMeta?.config, today, ridden = false, tired = false }) {
  if (!planMeta?.dayMeta) return null;
  const from = firstOpen(today, ridden);
  const all = hardRides({ plans, planMeta, library });
  const rides = all.filter((r) => r.own);
  const kinds = [];
  const changes = [];
  for (const kind of new Set(rides.filter((r) => r.day >= from).map((r) => r.kind))) {
    const counted = planMeta.levels?.[kind];
    const since = planMeta.levelsFrom?.[kind] ?? "";
    const done = rides.filter((r) => r.kind === kind && r.day >= since && r.day < from);
    const expected = Math.max(counted ?? -Infinity, ...done.map((r) => r.workout.level));
    let off = levels[kind] - expected;
    // The next ride can also be a big step, although the level is right. One that the rider
    // chose instead comes first, and its result can change the level.
    const { own } = all.find((r) => r.kind === kind && r.day >= from);
    const next = rides.find((r) => r.kind === kind && r.day >= from).workout.level;
    if (own && done.length && next - levels[kind] > (off < 0 ? STEP.short : STEP.kept)) off = Math.min(off, levels[kind] + AIM - next);
    // A plan from before 0.4.12 doesn't say what it counted on, so it can only get easier.
    if (!(off <= -EASIER || (off >= HARDER && counted != null && !tired)) || !Number.isFinite(off)) continue;

    const recent = {};
    const last = {};
    const before = changes.length;
    for (const { day, workout } of rides.filter((r) => r.kind === kind && r.day >= from)) {
      const limit = workout.durationMin;
      const most = Math.min((MOST_WORK[experience] ?? MOST_WORK.intermediate)[kind], PROGRESS[kind].share * limit);
      const climbed = Math.max(0, workout.level - expected);
      const by = off < 0 ? off - climbed * (1 - SLOWER) : off;
      const goal = { ...shift(intervalEffort(workout, kind), by, kind, most), level: Math.max(1, workout.level + by) };
      const [picked] = pickWorkout({
        rider,
        library,
        fits: (w) => shortest(w) <= limit && kindOf(w) === kind,
        category: kind,
        limit,
        aim: () => goal,
        cut: cutOf(workout),
        recent,
        last,
        levels,
        experience: MOST_WORK[experience] ? experience : "intermediate",
        only: true,
      });
      if (!picked) continue;
      last[kind] = { ...intervalEffort(picked, kind), limit, ifVal: picked.ifVal };
      recent[kind] = [picked.id, ...(recent[kind] ?? [])].slice(0, 4);
      // Only in the right direction.
      if ((picked.level - workout.level) * off > 0) changes.push({ day, kind, from: workout, to: picked });
    }
    if (changes.length > before) kinds.push({ kind, from: +expected.toFixed(1), to: levels[kind], easier: off < 0 });
  }
  if (!changes.length) return null;
  return { kinds, changes: changes.sort((a, b) => (a.day < b.day ? -1 : 1)), from };
}

/** From now on the plan counts on the rider's levels: after it changed, and also when
 * the rider keeps it as it is. Then there is a new question only after the next ride. */
export function countOn(planMeta, { kinds, from }) {
  const levels = { ...planMeta.levels };
  const levelsFrom = { ...planMeta.levelsFrom };
  for (const { kind, to } of kinds) {
    levels[kind] = to;
    levelsFrom[kind] = from;
  }
  return { ...planMeta, levels, levelsFrom };
}

/** The plan with these changes. */
export function applyChanges(plans, planMeta, adaptation) {
  const next = { ...plans };
  const dayMeta = { ...planMeta.dayMeta };
  for (const { day, to } of adaptation.changes) {
    next[day] = to.id;
    dayMeta[day] = { ...dayMeta[day], id: to.id };
  }
  return { plans: next, planMeta: countOn({ ...planMeta, dayMeta }, adaptation) };
}
