// Days when a rider isn't ready for a hard ride: how to notice them, and what happens to
// the hard ride. It moves to a better day of the same week, and an easy ride takes its
// place. Every day keeps its length.
import { intervalEffort, kindOf, PROGRESS } from "./levels.mjs";
import { addDaysStr, cutOf, daysBetween, MOST_WORK, pickWorkout } from "./planner.mjs";
import { libraryId } from "./search.mjs";
import { easyRide, untouched } from "./timeoff.mjs";
import { findWorkout, fitWorkout, shortest } from "./training.mjs";

/** How far back a rider's own normal looks, and how many mornings it needs. */
export const USUAL_DAYS = 60;
const FEWEST = 14;

const mean = (values) => values.reduce((sum, x) => sum + x, 0) / values.length;

/** What is normal for this rider, without the last week: { mean, spread }, or null. */
function usual(days, read) {
  const values = days.filter((d) => d.ago > 6 && d.ago <= USUAL_DAYS).map(read).filter(Boolean);
  if (values.length < FEWEST) return null;
  const middle = mean(values);
  return { mean: middle, spread: Math.sqrt(mean(values.map((x) => (x - middle) ** 2))) };
}

/** What last night says, against the rider's own normal: shortSleep, lowHrv and highRhr.
 * `wellness` is today's from Intervals.icu, with the days before in `past`. */
export function recoverySigns(wellness, today) {
  if (wellness?.day !== today) return {};
  const days = [...(wellness.past ?? []).filter((d) => d.day < today), wellness].map((d) => ({ ...d, ago: daysBetween(d.day, today) }));

  const hours = wellness.sleepSecs / 3600;
  const sleep = usual(days, (d) => d.sleepSecs / 3600);
  // Some riders always sleep less than six hours, and some need more than seven.
  const shortSleep = hours > 0 && (sleep ? hours < 5 || (hours < 7 && hours <= sleep.mean - 1.5) : hours < 6);

  // It changes a lot from day to day. So it is low when it was far below normal last night,
  // or when the whole week was below normal and last night too.
  const hrv = (d) => d.hrv > 0 && Math.log(d.hrv);
  const normal = usual(days, hrv);
  const now = hrv(wellness);
  const week = days.filter((d) => d.ago <= 6).map(hrv).filter(Boolean);
  const below = (value, spreads) => value < normal.mean - spreads * normal.spread;
  const lowHrv = !!normal && !!now && (below(now, 2) || (week.length >= 3 && below(mean(week), 0.75) && below(now, 0.5)));

  const rest = usual(days, (d) => d.restingHR);
  const highRhr = !!rest && wellness.restingHR >= rest.mean + Math.max(5, 2 * rest.spread);
  return { shortSleep, lowHrv, highRhr };
}

/** The same ride for a day with another length, or null when it doesn't fit in there. */
function fitTo(hard, limit, library, experience, profile) {
  const base = findWorkout(library, libraryId(hard.id)) ?? hard;
  limit = Math.floor(Math.min(limit, 240) / 15) * 15;
  if (hard.durationMin === limit) return hard;
  if (hard.isRampTest && shortest(base) <= limit) return fitWorkout(base, limit);
  const kind = kindOf(hard);
  if (hard.isRampTest || !PROGRESS[kind]) return null;
  const rider = MOST_WORK[experience] ? experience : "intermediate";
  const most = Math.min(MOST_WORK[rider][kind], PROGRESS[kind].share * limit);
  const [found] = pickWorkout({
    rider: profile,
    library,
    fits: (w) => shortest(w) <= limit && kindOf(w) === kind,
    category: kind,
    limit,
    aim: () => ({ ...intervalEffort(hard, kind), most, level: hard.level }),
    cut: cutOf(hard),
    recent: {},
    last: {},
    experience: rider,
    levels: { [kind]: hard.level },
    only: true,
  });
  return found && found.level <= hard.level + 0.3 && found.level >= hard.level - 1 && found.durationMin === limit ? found : null;
}

/** All ways to choose `count` of these days. */
const choose = (days, count) =>
  count === 0 ? [[]] : days.flatMap((day, i) => choose(days.slice(i + 1), count - 1).map((rest) => [day, ...rest]));

/** The plan with the hard ride of today on a better day, and `easy` for today. Hard rides
 * never come on two days in a row, so the others of this week move too when they must.
 * Null when the week has no room. `moves` are the hard rides that get another day, and
 * `back` has every changed day as it was. */
export function moveHard({ plans, planMeta, library, today, easy, experience = "intermediate", rider = planMeta?.config }) {
  const dayMeta = planMeta?.dayMeta;
  const own = (day) => dayMeta?.[day] && untouched(plans, day, dayMeta[day]);
  const workoutOn = (day) => (plans[day] ? findWorkout(library, plans[day]) : null);
  const isHard = (day) => !!workoutOn(day)?.isKeyStress;
  if (!easy || !own(today) || !isHard(today) || dayMeta[today].weekRole === "Taper") return null;

  const days = [1, 2, 3, 4, 5, 6]
    .map((n) => addDaysStr(today, n))
    // Easy days after time off stay easy.
    .filter((day) => own(day) && dayMeta[day].week === dayMeta[today].week && !dayMeta[day].wasId && workoutOn(day));
  const later = days.filter(isHard);
  const test = !!dayMeta[today].isRampTest;
  if (later.some((day) => dayMeta[day].isRampTest)) return null;

  let best = null;
  for (const to of choose(days, later.length + 1)) {
    const near = (day, n) => to.includes(addDaysStr(day, n)) || (!later.includes(addDaysStr(day, n)) && addDaysStr(day, n) !== today && isHard(addDaysStr(day, n)));
    if (to.some((day) => near(day, 1) || near(day, -1))) continue;
    const moving = [today, ...later.filter((day) => !to.includes(day))];
    const free = to.filter((day) => !later.includes(day));
    // A test is for the rides after it.
    if (test && free[0] !== to[0]) continue;
    const moves = moving.map((from, i) => ({ from, day: free[i], workout: fitTo(workoutOn(from), workoutOn(free[i]).durationMin, library, experience, rider) }));
    if (moves.some((m) => !m.workout)) continue;
    // As few changes as possible, then soon. But two nights of rest are better than one.
    const wait = (m) => (m.day === addDaysStr(today, 1) ? 2.5 : daysBetween(m.from, m.day));
    const cost = moves.length * 100 + moves.reduce((sum, m) => sum + wait(m), 0);
    if (!best || cost < best.cost) best = { cost, moves };
  }
  if (!best) return null;

  const { moves } = best;
  const next = { ...plans };
  const meta = { ...dayMeta };
  const { slot, weekRole } = dayMeta[moves[0].day];
  for (const { from } of moves) {
    const { isRampTest, ...others } = dayMeta[from];
    const ride = from === today ? easy : easyRide(workoutOn(from), library, experience);
    if (!ride) return null;
    next[from] = ride.id;
    meta[from] = { ...others, slot, weekRole, id: ride.id };
  }
  for (const { from, day, workout } of moves) {
    const { slot, weekRole, isRampTest } = dayMeta[from];
    next[day] = workout.id;
    meta[day] = { ...dayMeta[day], slot, weekRole, id: workout.id, ...(isRampTest && { isRampTest }) };
  }
  const changed = [...new Set(moves.flatMap((m) => [m.from, m.day]))].sort();
  return {
    moves,
    test,
    plans: next,
    planMeta: { ...planMeta, dayMeta: meta },
    back: Object.fromEntries(changed.map((day) => [day, { id: plans[day], meta: dayMeta[day], now: next[day] }])),
  };
}

/** The plan as it was before moveHard, or null when a ride of another day has changed since. */
export function undoMove(plans, planMeta, back, today) {
  if (!back || Object.entries(back).some(([day, { now }]) => day !== today && plans[day] !== now)) return null;
  const next = { ...plans };
  const dayMeta = { ...planMeta.dayMeta };
  for (const [day, { id, meta }] of Object.entries(back)) {
    next[day] = id;
    dayMeta[day] = meta;
  }
  return { plans: next, planMeta: { ...planMeta, dayMeta } };
}
