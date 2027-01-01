// Holidays, illness, and weeks without a ride. A missed ride or two change nothing: the
// plan goes on, and the rider doesn't catch up. After a week or more, a plan without an
// event goes on where it stopped, and the first days back are easy. After an illness they
// are also short.
import { adaptPlan, applyChanges } from "./adapt.mjs";
import { addDaysStr, daysBetween, mergeSchedule, pickWorkout } from "./planner.mjs";
import { findWorkout, shortest } from "./training.mjs";

/** How many days back are easy: after an illness as many as it took, up to a week. */
export const easyDays = (off, ill) => (ill ? Math.min(7, Math.max(2, off)) : off < 7 ? 0 : off < 14 ? 3 : 7);

/** The most minutes for an easy ride on this day after an illness. The rides get longer
 * again step by step, and after a long illness the week after the easy days is still one. */
function mostAfter(day, { to, off, minutes }) {
  const back = daysBetween(to, day);
  const easy = easyDays(off, true);
  if (back <= easy) return back <= Math.ceil(easy / 2) ? 45 : 60;
  return off >= 7 && back <= easy + 7 ? Math.max(90, Math.round((minutes * 2) / 45) * 15) : minutes;
}

/** A ride that is still as the plan made it. Plans from an earlier version have no ids. */
export const untouched = (plans, day, meta) => !!plans[day] && (!meta.id || meta.id === plans[day]);

/** What a day was before the time off is in its meta: its date (was, and `by`
 * how many days the rider moved it since), and for a ride that
 * became easy also its workout and its kind. This takes it out again. */
function plainMeta({ was, by, wasId, wasSlot, wasRole, wasTest, ...meta }) {
  return { meta, was, by, ...(wasId && { hard: { id: wasId, slot: wasSlot, weekRole: wasRole, ...(wasTest && { isRampTest: true }) } }) };
}

/** The plan as it was before its time off. What the rider changed since stays. */
export function withoutTimeOff(plans, planMeta) {
  const { timeOff, ...rest } = planMeta;
  if (!timeOff) return { plans, planMeta };
  const next = { ...plans };
  const dayMeta = {};
  const back = timeOff.dropped.map(({ day, ...meta }) => [day, meta]);
  for (const [day, all] of Object.entries(rest.dayMeta)) {
    const { meta, was, by, hard } = plainMeta(all);
    if ((was || hard) && untouched(plans, day, meta)) {
      delete next[day];
      back.push([addDaysStr(was ?? day, by ?? 0), { ...meta, ...hard }, was]);
    } else dayMeta[day] = meta;
  }
  for (const [day, meta, was] of back) {
    const free = [day, was].find((one) => one && !next[one]);
    if (!free) continue;
    next[free] = meta.id;
    dayMeta[free] = { ...meta, week: Math.floor(daysBetween(rest.config.startDate, free) / 7) + 1 };
  }
  return { plans: next, planMeta: { ...rest, config: longer(rest.config, -timeOff.weeks), dayMeta } };
}
const longer = (config, weeks) => ({ ...config, totalWeeks: config.totalWeeks + weeks });

/** A time off that is over: the plan stays as it is now. */
function settled({ timeOff, ...planMeta }) {
  const dayMeta = Object.fromEntries(Object.entries(planMeta.dayMeta).map(([day, meta]) => [day, plainMeta(meta).meta]));
  return { ...planMeta, dayMeta };
}

/** The plan with time off on these days, and what that means for the rider. `instead`
 * changes the time off that the plan has. `swapped` is the plan's ride of a day (id, day)
 * that the rider wanted to replace, which a day off undoes. The library needs the ramp test
 * too. */
export function takeTimeOff({ plans: given, planMeta: meta0, library, experience, from, to, ill = false, instead = false, swapped }) {
  const undo = swapped && from <= swapped.day && swapped.day <= to && given[swapped.day] && meta0.dayMeta[swapped.day]?.id === swapped.id;
  const from0 = undo ? { ...given, [swapped.day]: swapped.id } : given;
  const { plans, planMeta } = instead ? withoutTimeOff(from0, meta0) : { plans: from0, planMeta: settled(meta0) };
  const { eventDate, startDate } = planMeta.config;
  const off = daysBetween(from, to) + 1;
  // Days off before a plan starts don't move it.
  const held = Math.max(0, daysBetween(startDate > from ? startDate : from, to) + 1);
  const rides = Object.keys(planMeta.dayMeta)
    .filter((day) => day >= from && untouched(plans, day, planMeta.dayMeta[day]))
    .sort();
  // Runs and swims move with the weeks of the plan (pauseSessions in sports.mjs).
  const { runDays, swimDays, totalWeeks } = planMeta.config;
  const others = !!(runDays?.length || swimDays?.length);
  const left = rides.length > 0 || (others && from < addDaysStr(startDate, totalWeeks * 7));
  // An event doesn't wait. Whole weeks, so that every ride keeps its day of the week.
  const weeks = eventDate || !left ? 0 : Math.floor(held / 7);
  const next = { ...plans };
  const dayMeta = { ...planMeta.dayMeta };
  for (const day of rides) {
    delete next[day];
    delete dayMeta[day];
  }
  const easyUntil = addDaysStr(to, easyDays(off, ill));
  const dropped = [];
  let eased = 0;
  let shorter = 0;
  for (const day of rides) {
    const meta = { ...planMeta.dayMeta[day], id: plans[day] };
    const target = addDaysStr(day, weeks * 7);
    // The rider's own rides stay where they are.
    if (target <= to || next[target]) {
      dropped.push({ day, ...meta });
      continue;
    }
    let now = weeks ? { ...meta, week: meta.week + weeks, was: day } : meta;
    const soon = target <= easyUntil;
    const workout = (soon || ill) && findWorkout(library, meta.id);
    const hard = workout && soon && workout.isKeyStress && (ill || !meta.isRampTest);
    const most = workout && ill && (hard || !workout.isKeyStress) ? mostAfter(target, { to, off, minutes: workout.durationMin }) : Infinity;
    const easy = workout && (hard || workout.durationMin > most) && easyRide(workout, library, experience, most);
    if (easy && !soon) {
      now = { ...now, id: easy.id, wasId: meta.id, wasSlot: meta.slot, wasRole: meta.weekRole };
      shorter++;
    } else if (easy) {
      const { isRampTest, ...others } = now;
      const week = Object.values(planMeta.dayMeta).find((m) => m.week === meta.week && !m.isRampTest);
      now = { ...others, id: easy.id, slot: "Endurance", wasId: meta.id, wasSlot: meta.slot, wasRole: meta.weekRole };
      if (isRampTest) Object.assign(now, { weekRole: week?.weekRole ?? "Build", wasTest: true });
      eased++;
    }
    next[target] = now.id;
    dayMeta[target] = now;
  }
  return {
    plans: next,
    planMeta: {
      ...planMeta,
      config: longer(planMeta.config, weeks),
      dayMeta,
      timeOff: { from, to, ill, weeks, dropped },
    },
    off,
    weeks,
    dropped: dropped.length,
    eased,
    shorter,
    ill,
    easyDays: easyDays(off, ill),
    ends: others ? addDaysStr(startDate, (totalWeeks + weeks) * 7 - 1) : Object.keys(dayMeta).sort().at(-1),
    eventDate: eventDate || "",
  };
}

/** The start and the length of a plan that isn't over on this day, without the weeks that
 * wait for a time off. So an edit goes on from where the rider is. */
export function spanOf(planMeta, day) {
  const { startDate, eventDate, totalWeeks } = planMeta?.config ?? {};
  if (!startDate || !planMeta.phases) return null;
  if (day >= (eventDate || addDaysStr(startDate, totalWeeks * 7))) return null;
  const { base, build, specialty, taper } = planMeta.phases;
  const { timeOff } = planMeta;
  const later = timeOff?.to >= day ? timeOff.weeks : 0;
  const waited = Math.max(0, totalWeeks - (base + build + specialty + taper) - later);
  return { startDate: addDaysStr(startDate, waited * 7), totalWeeks: totalWeeks - waited - later };
}

/** A new plan keeps the time off that the one before had, unless it's over. `old` is the
 * meta of that plan, or null. */
export function keepTimeOff(old, { plans, planMeta, library, experience, day }) {
  const timeOff = old?.timeOff;
  if (!timeOff || timeOff.to < day) return { plans, planMeta };
  const { from, to, ill } = timeOff;
  return takeTimeOff({ plans, planMeta, library, experience, from, to, ill });
}

/** A new or an edited plan (generateTrainingPlan) in place of the one before, `planMeta`,
 * with the time off that isn't over on `soon`, the first day that it may use. `added` and `kept` are from mergeSchedule. */
export function replacePlan({ plans, planMeta, library, experience, soon }, preview, replace) {
  const { next, dayMeta, added, kept } = mergeSchedule(plans, preview, replace, planMeta);
  const { config, phases, levels, createdAt, from } = preview;
  // The rides before it don't say how hard the new ones may be.
  const levelsFrom = Object.fromEntries(Object.keys(levels).map((kind) => [kind, from]));
  const meta = { config, phases, dayMeta, levels, levelsFrom, createdAt };
  const now = keepTimeOff(planMeta, { plans: next, planMeta: meta, library, experience, day: soon });
  return { plans: now.plans, planMeta: now.planMeta, added, kept };
}

/** An easy ride of the same length, or of `most` minutes. */
export function easyRide({ durationMin }, library, experience, most = Infinity) {
  const limit = Math.floor(Math.min(durationMin, most, 240) / 15) * 15;
  const [found] = pickWorkout({
    library,
    fits: (w) => shortest(w) <= limit && !w.isKeyStress,
    category: "endurance",
    limit,
    aim: () => ({ intensity: 0.58 }),
    recent: {},
    last: {},
    experience,
  });
  return found;
}

/** The same for a rider who is back today: hard rides also start at the level that is
 * left (levelsLost). `easier` counts them. */
export function comeBack({ levels, today, ...rest }) {
  const back = takeTimeOff(rest);
  if (back.planMeta.timeOff.to !== addDaysStr(today, -1)) return { ...back, easier: 0 };
  const all = adaptPlan({ ...rest, plans: back.plans, planMeta: back.planMeta, levels, today, tired: true });
  const kinds = all?.kinds.filter((k) => k.easier) ?? [];
  if (!kinds.length) return { ...back, easier: 0 };
  const changes = all.changes.filter((c) => kinds.some((k) => k.kind === c.kind));
  return { ...back, ...applyChanges(back.plans, back.planMeta, { ...all, kinds, changes }), easier: changes.length };
}

/** The days without a ride until yesterday, if they are a week or more and the plan had
 * something for them. `lastRide` is the day of the last ride, in Aero or somewhere else, and
 * `others` are the days with a run or a swim in the plan. */
export function daysAway({ plans, planMeta, lastRide = "", today, others = [] }) {
  if (!planMeta?.dayMeta || !planMeta.config?.startDate || lastRide >= today) return null;
  const { timeOff, config, dayMeta } = planMeta;
  if (timeOff && timeOff.to >= today) return null;
  // Time off that the rider told us about doesn't count, and neither does an old answer.
  const longer = !!timeOff && timeOff.to > lastRide;
  const from = [lastRide && addDaysStr(lastRide, 1), longer && addDaysStr(timeOff.to, 1), config.startDate]
    .filter(Boolean)
    .sort()
    .at(-1);
  const to = addDaysStr(today, -1);
  if (daysBetween(from, to) + 1 < 7) return null;
  const rides = [...Object.keys(dayMeta).filter((day) => untouched(plans, day, dayMeta[day])), ...others];
  if (!rides.some((day) => day >= from && day <= to)) return null;
  // Nothing is left of a plan before its event.
  if (config.eventDate && !rides.some((day) => day > to && day < config.eventDate)) return null;
  return longer && !timeOff.kept ? { from: timeOff.from, to, ill: timeOff.ill, instead: true } : { from, to, ill: false, instead: false };
}

/** The rider goes on without a change. Aero asks again after another week. */
export const keepGoing = (planMeta, { from, to }) => ({
  ...settled(planMeta),
  timeOff: { from, to, ill: false, weeks: 0, dropped: [], kept: true },
});
