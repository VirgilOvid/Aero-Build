import assert from "node:assert/strict";
import test from "node:test";
import { BUILTIN } from "../builtin.mjs";
import { kindOf, levelsLost, lostIn } from "../levels.mjs";
import { addDaysStr, createRampTestWorkout, daysBetween, defaultProgressionLevels, generateTrainingPlan, movePlanned, planOver, planWeeks, recountLevels, riderLevels, weekAt } from "../planner.mjs";
import { fromItems, toItems } from "../shared/account.ts";
import { readSettings } from "../shared/checks.ts";
import { comeBack, daysAway, keepGoing, keepTimeOff, replacePlan, spanOf, takeTimeOff, withoutTimeOff } from "../timeoff.mjs";
import { findWorkout, workout as buildWorkout } from "../training.mjs";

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
const library = [...[...BUILTIN, ...rows].map(buildWorkout), createRampTestWorkout(250)];

const start = "2027-01-04"; // A Monday
const levels = defaultProgressionLevels(250, 75, "intermediate");
const setup = (config = {}) => {
  const plan = generateTrainingPlan(
    { startDate: start, totalWeeks: 12, dayMinutes: { 2: 60, 4: 60, 6: 90 }, disciplineId: "gran_fondo", experience: "intermediate", ftp: 250, weightKg: 75, ...config },
    library,
    levels,
  );
  return { plans: plan.planMap, planMeta: { config: plan.config, phases: plan.phases, dayMeta: plan.dayMeta, levels: plan.levels, createdAt: 1 }, library, experience: "intermediate" };
};
const at = (id) => findWorkout(library, id);
const daysOf = (plans) => Object.keys(plans).filter((day) => plans[day]).sort();
const from = "2027-02-01"; // The fifth week
const off = (n, rest = {}, plan = setup()) => ({ before: plan, after: takeTimeOff({ ...plan, from, to: addDaysStr(from, n - 1), ...rest }) });

test("without an event, the plan waits for whole weeks", () => {
  for (const [days, weeks] of [[3, 0], [6, 0], [7, 1], [10, 1], [14, 2], [30, 4]]) {
    const { before, after } = off(days);
    assert.equal(after.weeks, weeks);
    assert.equal(after.planMeta.config.totalWeeks, 12 + weeks);
    const to = addDaysStr(from, days - 1);
    assert.deepEqual(daysOf(after.plans).filter((d) => d >= from && d <= to), []);
    // Every ride is where it was, or as many weeks later on the same day of the week.
    const want = daysOf(before.plans).map((d) => (d < from ? d : addDaysStr(d, weeks * 7))).filter((d) => d < from || d > to);
    assert.deepEqual(daysOf(after.plans), want);
    assert.equal(after.dropped, daysOf(before.plans).length - want.length);
    for (const day of daysOf(after.plans)) {
      const meta = after.planMeta.dayMeta[day];
      assert.equal(meta.id, after.plans[day]);
      assert.equal(meta.week, Math.floor(daysBetween(start, day) / 7) + 1);
    }
  }
});

test("an event stays where it is", () => {
  const eventDate = addDaysStr(start, 12 * 7 - 1);
  const { before, after } = off(14, {}, setup({ eventDate }));
  assert.equal(after.weeks, 0);
  assert.equal(after.planMeta.config.eventDate, eventDate);
  assert.deepEqual(daysOf(after.plans), daysOf(before.plans).filter((d) => d < from || d > "2027-02-14"));
});

test("the first days back are easy, and as long as before unless the rider was ill", () => {
  for (const [n, ill, easy] of [[4, false, 0], [7, false, 3], [14, false, 7], [3, true, 3], [1, true, 2], [20, true, 7]]) {
    const { before, after } = off(n, { ill });
    const to = addDaysStr(from, n - 1);
    assert.equal(after.easyDays, easy);
    let eased = 0;
    let shorter = 0;
    for (const day of daysOf(after.plans).filter((d) => d > to)) {
      const now = at(after.plans[day]);
      const was = at(before.plans[addDaysStr(day, -7 * after.weeks)]);
      const back = daysBetween(to, day);
      // Short at first after an illness, and long rides wait for another week after a long one.
      const most = !ill || back > easy + 7 ? Infinity : back <= Math.ceil(easy / 2) ? 45 : back <= easy ? 60 : n >= 7 ? Math.max(90, was.durationMin * 0.7) : Infinity;
      if (most === Infinity) assert.equal(now.durationMin, was.durationMin);
      else assert.ok(now.durationMin <= Math.min(most, was.durationMin), `${n} days: ${now.durationMin} min on ${day}`);
      if (back <= easy) assert.ok(!now.isKeyStress, `${n} days: ${now.name} on ${day}`);
      else if (now.durationMin === was.durationMin) assert.equal(now.id, was.id);
      if (now.id !== was.id) back <= easy ? eased++ : shorter++;
    }
    assert.deepEqual([after.eased, after.shorter], [eased, shorter]);
  }
});

test("after two weeks of illness the long ride comes back in steps", () => {
  const plan = setup({ dayMinutes: { 0: 120, 2: 60, 4: 60, 6: 240 } });
  const after = takeTimeOff({ ...plan, from, to: addDaysStr(from, 13), ill: true });
  const minutes = (n) => at(after.plans[addDaysStr(from, 13 + n)]).durationMin;
  const saturdays = Array.from({ length: 28 }, (_, i) => i + 1).filter((n) => new Date(addDaysStr(from, 13 + n) + "T12:00:00").getDay() === 6);
  // The recovery steps respect the same 15-minute grid as the scheduled ride.
  assert.deepEqual(saturdays.map(minutes), [60, 150, 240, 240]);
  assert.deepEqual([after.ill, after.shorter], [true, 2], "Saturday and Sunday of the week after");
  const holiday = takeTimeOff({ ...plan, from, to: addDaysStr(from, 13) });
  assert.deepEqual([holiday.ill, holiday.shorter], [false, 0]);
});

test("a ramp test waits after an illness, but not after a holiday", () => {
  const plan = setup({ includeRampTest: true });
  const day = daysOf(plan.plans).find((d) => plan.planMeta.dayMeta[d].isRampTest);
  const days = { from: addDaysStr(day, -7), to: addDaysStr(day, -1) };
  const holiday = takeTimeOff({ ...plan, ...days });
  assert.equal(holiday.plans[addDaysStr(day, 7 * holiday.weeks)], plan.plans[day]);
  const ill = takeTimeOff({ ...plan, from: addDaysStr(day, -3), to: addDaysStr(day, -1), ill: true });
  assert.equal(at(ill.plans[day]).isKeyStress, false);
  assert.equal(ill.planMeta.dayMeta[day].isRampTest, undefined);
  const back = withoutTimeOff(ill.plans, ill.planMeta);
  assert.equal(back.plans[day], plan.plans[day]);
  assert.equal(back.planMeta.dayMeta[day].isRampTest, true);
});

test("taking it back gives the same plan again", () => {
  for (const config of [{}, { eventDate: addDaysStr(start, 83) }])
    for (const n of [1, 3, 7, 10, 28])
      for (const ill of [false, true]) {
        const { before, after } = off(n, { ill }, setup(config));
        const back = withoutTimeOff(after.plans, after.planMeta);
        assert.deepEqual(daysOf(back.plans).map((d) => [d, back.plans[d]]), daysOf(before.plans).map((d) => [d, before.plans[d]]));
        assert.deepEqual(back.planMeta.config, before.planMeta.config);
        assert.equal(back.planMeta.timeOff, undefined);
        for (const day of daysOf(before.plans)) assert.deepEqual(back.planMeta.dayMeta[day], { ...before.planMeta.dayMeta[day], id: before.plans[day] });
        // And another length is the same as choosing it at first.
        const change = { ...before, from, to: addDaysStr(from, 8), ill };
        const direct = takeTimeOff(change);
        const changed = takeTimeOff({ ...change, plans: after.plans, planMeta: after.planMeta, instead: true });
        assert.deepEqual(daysOf(changed.plans).map((d) => [d, changed.plans[d]]), daysOf(direct.plans).map((d) => [d, direct.plans[d]]));
      }
});

test("what the rider planned stays", () => {
  const plan = setup();
  const own = "w-z2-flush-45";
  // On a free day in the time off, and on a day that a ride of the plan would move to.
  const free = "2027-02-03";
  const taken = "2027-02-13";
  const plans = { ...plan.plans, [free]: own, [taken]: own };
  const after = takeTimeOff({ ...plan, plans, from, to: "2027-02-07" });
  assert.equal(after.plans[free], own);
  assert.equal(after.plans[taken], own);
  assert.equal(after.planMeta.dayMeta[taken]?.id === own, false);
  // A ride that the rider moved during the time off is also in the plan without it.
  const day = daysOf(after.plans).find((d) => d > "2027-02-07" && after.planMeta.dayMeta[d]);
  const to = addDaysStr(day, 1);
  const moved = movePlanned(after.plans, after.planMeta, day, to, after.plans[day]);
  const back = withoutTimeOff(moved.plans, moved.planMeta);
  assert.equal(daysOf(back.plans).length, daysOf(plans).length);
});

test("a break that nobody announced: only a week or more, and once", () => {
  const plan = setup();
  const lastRide = "2027-01-30";
  const ask = (today, rest = {}) => daysAway({ ...plan, lastRide, today, ...rest });
  assert.equal(ask("2027-02-06"), null); // 6 days
  assert.deepEqual(ask("2027-02-07"), { from: "2027-01-31", to: "2027-02-06", ill: false, instead: false });
  assert.equal(ask("2027-02-07", { lastRide: "2027-02-07" }), null);
  assert.equal(daysAway({ plans: {}, planMeta: null, lastRide, today: "2027-02-20" }), null);
  // No question before the plan starts.
  assert.equal(ask(start, { lastRide: "2026-11-01" }), null);
  // The rider keeps the plan: nothing for another week.
  const kept = keepGoing(plan.planMeta, ask("2027-02-07"));
  assert.equal(ask("2027-02-10", { planMeta: kept }), null);
  assert.equal(ask("2027-02-14", { planMeta: kept }).from, "2027-02-07");
  // Announced: nothing until a week after its last day, then it gets longer.
  const { planMeta, plans } = takeTimeOff({ ...plan, from: "2027-01-31", to: "2027-02-09" });
  assert.equal(ask("2027-02-05", { planMeta, plans }), null);
  assert.equal(ask("2027-02-12", { planMeta, plans }), null);
  assert.deepEqual(ask("2027-02-17", { planMeta, plans }), { from: "2027-01-31", to: "2027-02-16", ill: false, instead: true });
});

test("coming back after three weeks: easy first, then rides at the level that is left", () => {
  const plan = setup();
  const today = "2027-02-21";
  const away = daysAway({ ...plan, lastRide: "2027-01-30", today });
  const lost = levelsLost(["2027-01-30"], "2027-01-30", today);
  // The rider had reached the hardest ride of each kind so far.
  const reached = { ...levels };
  for (const day of daysOf(plan.plans).filter((d) => d <= "2027-01-30")) {
    const w = at(plan.plans[day]);
    if (w.isKeyStress && kindOf(w) in reached) reached[kindOf(w)] = Math.max(reached[kindOf(w)], w.level);
  }
  const now = riderLevels({ ftp: 250, weightKg: 75, progressionLevels: reached, levelsFtp: 250 }, { lost });
  const back = comeBack({ ...plan, ...away, levels: now, today });
  assert.equal(back.weeks, 3);
  assert.ok(back.easier > 0);
  const hard = daysOf(back.plans).filter((d) => d >= today && at(back.plans[d]).isKeyStress && back.planMeta.dayMeta[d].slot.startsWith("Key"));
  assert.ok(hard[0] > addDaysStr(today, 6));
  for (const kind of ["threshold", "sweet", "vo2"]) {
    const first = hard.map((d) => at(back.plans[d])).find((w) => kindOf(w) === kind);
    const easiest = Math.min(...library.filter((w) => kindOf(w) === kind).map((w) => w.level));
    if (first) assert.ok(first.level <= Math.max(easiest, now[kind] + 0.6), `${first.name} is level ${first.level}, the rider has ${now[kind]}`);
  }
});

test("a break costs levels, slowly, and rides in other apps count", () => {
  assert.equal(lostIn(7), 0);
  assert.ok(lostIn(14) > 0.5 && lostIn(14) < 1);
  assert.ok(lostIn(28) > 1.5 && lostIn(28) < 2.5);
  assert.equal(lostIn(400), 4);
  assert.equal(levelsLost([], undefined, "2027-03-01"), 0);
  assert.equal(levelsLost([], "2027-02-01", "2027-02-08"), 0);
  assert.ok(levelsLost([], "2027-02-01", "2027-03-01") > 1.5);
  assert.equal(levelsLost(["2027-02-07", "2027-02-14", "2027-02-20", "2027-02-26"], "2027-02-01", "2027-03-01"), 0);
  const profile = { ftp: 250, weightKg: 75, progressionLevels: { ...levels, threshold: 6 }, levelsFtp: 250 };
  assert.equal(riderLevels(profile, { lost: 2 }).threshold, 4);
  // A ramp test after the break measured a part of it: 5% less FTP is one level.
  assert.equal(riderLevels({ ...profile, ftp: 237.5 }, { lost: 2 }).threshold, 5);
  assert.equal(riderLevels({ ...profile, ftp: 225 }, { lost: 2 }).threshold, 6);
  assert.ok(Object.values(riderLevels(profile, { lost: 4 })).every((level) => level >= 1));
});

test("counting all rides again also counts the breaks", () => {
  const w = library.find((x) => kindOf(x) === "threshold" && x.level > 4);
  const log = (dateLabel) => ({ dateLabel, seconds: w.durationSec, ftp: 250, avgWatts: 180, rpe: 7, minIntensityPct: 100 });
  const profile = { ftp: 250, weightKg: 75 };
  const once = recountLevels(profile, [{ log: log("2027-01-04"), workout: w }]);
  assert.equal(once.levelsDay, "2027-01-04");
  const easy = library.find((x) => !x.isKeyStress && x.durationMin >= 45);
  const ride = { ...log("2027-02-15"), seconds: easy.durationSec };
  const later = recountLevels(profile, [{ log: log("2027-01-04"), workout: w }, { log: ride, workout: easy }]);
  assert.ok(later.progressionLevels.threshold < once.progressionLevels.threshold - 2);
  assert.equal(later.levelsDay, "2027-02-15");
});

test("time off is kept in settings and in the account", () => {
  const { after } = off(10, { ill: true });
  const { plans, planMeta } = after;
  const read = readSettings({ plans, planMeta, profile: { ftp: 250, levelsDay: "2027-01-30" } });
  assert.deepEqual(read.planMeta, planMeta);
  assert.equal(read.profile.levelsDay, "2027-01-30");
  assert.equal(readSettings({ planMeta: { ...planMeta, timeOff: { ...planMeta.timeOff, from: "soon" } } }).planMeta.timeOff, undefined);
  const long = { ...planMeta, config: { ...planMeta.config, totalWeeks: 40 } };
  assert.equal(readSettings({ planMeta: long }).planMeta.config.totalWeeks, 40);
  const items = toItems({ profile: {}, favorites: [], plans, planMeta, workouts: [], rides: [], space: null });
  assert.deepEqual(fromItems(items, { profile: {}, favorites: [], plans: {}, planMeta: null, workouts: [], rides: [], space: null }).planMeta.timeOff, planMeta.timeOff);
});

/** The same plan made again on a day, as when a rider edits it. */
const again = (plan, day, config = {}) => {
  const began = spanOf(plan.planMeta, day);
  const preview = generateTrainingPlan(
    { ...plan.planMeta.config, eventDate: "", ...began, ...config, ftp: 250, weightKg: 75 },
    library,
    levels,
    { from: day },
  );
  const after = replacePlan({ ...plan, library, experience: "intermediate", soon: day }, preview, false);
  return { preview, plans: after.plans, planMeta: after.planMeta };
};

test("an edited plan goes on in the same week, and its past stays", () => {
  const plan = setup();
  const day = "2027-02-10"; // Wednesday of week 6
  assert.deepEqual(spanOf(plan.planMeta, day), { startDate: start, totalWeeks: 12 });
  const { preview, plans, planMeta } = again(plan, day, { dayMinutes: { 2: 60, 4: 60, 6: 120 } });
  assert.equal(preview.weeks[0].week, 6);
  assert.equal(preview.weeks.at(-1).week, 12);
  assert.deepEqual(preview.phases, plan.planMeta.phases);
  for (const [date, id] of Object.entries(plan.plans)) if (date < day) assert.equal(plans[date], id);
  assert.ok(Object.keys(preview.planMap).every((date) => date >= day));
  // Every day has the number of its week, and the page has all weeks.
  for (const [date, meta] of Object.entries(planMeta.dayMeta)) assert.equal(meta.week, weekAt(planMeta.config, date));
  const old = planWeeks(plan.planMeta, plan.plans, library);
  const now = planWeeks(planMeta, plans, library);
  assert.deepEqual(now.map((w) => w.week), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.deepEqual(now.slice(0, 5).map((w) => w.totalTss), old.slice(0, 5).map((w) => w.totalTss));
  assert.ok(now[8].totalMin > old[8].totalMin);
});

test("a plan that hasn't begun keeps its start, and one that is over starts anew", () => {
  const { planMeta } = setup();
  assert.deepEqual(spanOf(planMeta, addDaysStr(start, -12)), { startDate: start, totalWeeks: 12 });
  assert.equal(spanOf(planMeta, addDaysStr(start, 12 * 7)), null);
  assert.equal(spanOf(null, start), null);
  assert.equal(weekAt(planMeta.config, addDaysStr(start, -1)), 0);
  assert.equal(weekAt(planMeta.config, addDaysStr(start, 6)), 1);
  assert.equal(weekAt(planMeta.config, addDaysStr(start, 7)), 2);
});

test("an edit counts the weeks on after a pause that is over", () => {
  const { after } = off(14);
  const day = addDaysStr(from, 21);
  assert.deepEqual(spanOf(after.planMeta, day), { startDate: addDaysStr(start, 14), totalWeeks: 12 });
  const { preview } = again(after, day);
  assert.equal(preview.weeks[0].week, weekAt(after.planMeta.config, day) - 2);
});

test("another plan keeps a pause that isn't over, and the first plan has none", () => {
  const day = addDaysStr(from, -7);
  const parts = { library, experience: "intermediate", day };
  const { after } = off(7);
  const next = setup({ startDate: day });
  const kept = keepTimeOff(after.planMeta, { ...parts, plans: next.plans, planMeta: next.planMeta });
  assert.equal(kept.planMeta.timeOff.from, from);
  assert.ok(daysOf(kept.plans).every((date) => date < from || date > addDaysStr(from, 6)));
  const late = keepTimeOff(after.planMeta, { ...parts, plans: next.plans, planMeta: next.planMeta, day: addDaysStr(from, 7) });
  assert.equal(late.plans, next.plans);
  for (const old of [null, undefined, {}]) assert.equal(keepTimeOff(old, { ...parts, plans: next.plans, planMeta: next.planMeta }).planMeta, next.planMeta);
});

test("a ride that is saved late doesn't bring a break back", () => {
  assert.equal(levelsLost([], "2027-03-01", "2027-02-01"), 0);
});

test("an edit during a pause goes on right after it, and Resume works as before", () => {
  const { after } = off(14, { ill: true });
  const today = addDaysStr(from, 8);
  const days = (one) => daysOf(one.plans).filter((date) => one.plans[date] && date >= from);
  // Its rides since the first day off wait for the end of the pause.
  const edited = again(after, from, { dayMinutes: { 2: 60, 4: 60, 6: 120 } });
  assert.deepEqual(days(edited), days(after));
  assert.deepEqual(edited.planMeta.timeOff.weeks, after.planMeta.timeOff.weeks);
  assert.equal(edited.planMeta.config.totalWeeks, after.planMeta.config.totalWeeks);
  assert.ok(days(edited)[0] > edited.planMeta.timeOff.to);
  // The first days back are easy again.
  assert.equal(findWorkout(library, edited.plans[days(edited)[0]]).isKeyStress, false);
  const early = takeTimeOff({ ...edited, library, experience: "intermediate", from, to: addDaysStr(today, -1), ill: true, instead: true });
  assert.ok(days(early)[0] >= today && days(early)[0] < days(edited)[0]);
});

test("an edit on the last day of a pause, after a ride, doesn't apply it again", () => {
  const { after } = off(14);
  const { to } = after.planMeta.timeOff;
  const edited = again(after, addDaysStr(to, 1), { dayMinutes: { 2: 60, 4: 60, 6: 120 } });
  assert.deepEqual(daysOf(edited.plans), daysOf(after.plans));
  assert.equal(edited.planMeta.timeOff, undefined);
});

test("without the pause, a ride that moved is as far from its old day", () => {
  const { after } = off(7);
  const [day] = daysOf(after.plans).filter((date) => date > after.planMeta.timeOff.to);
  const to = addDaysStr(day, 1);
  assert.equal(after.plans[to], undefined);
  const moved = movePlanned(after.plans, after.planMeta, day, to, after.plans[day]);
  const { was } = after.planMeta.dayMeta[day];
  const back = withoutTimeOff(moved.plans, moved.planMeta);
  assert.equal(back.plans[addDaysStr(was, 1)], setup().plans[was]);
  assert.ok(!back.plans[was]);
  assert.equal(back.planMeta.dayMeta[addDaysStr(was, 1)].by, undefined);
});

test("another plan during a pause starts after it, and doesn't move", () => {
  const { after } = off(14);
  const to = after.planMeta.timeOff.to;
  const fresh = generateTrainingPlan(
    { startDate: addDaysStr(to, 1), totalWeeks: 8, dayMinutes: { 1: 60, 3: 60, 6: 90 }, disciplineId: "gran_fondo", experience: "intermediate", ftp: 250, weightKg: 75 },
    library, levels, { from: addDaysStr(from, 8) },
  );
  const next = replacePlan({ ...after, library, experience: "intermediate", soon: addDaysStr(from, 8) }, fresh, false);
  assert.equal(next.planMeta.timeOff.weeks, 0);
  assert.equal(next.planMeta.config.totalWeeks, 8);
  for (const day of Object.keys(fresh.planMap)) assert.ok(next.plans[day], day);
});

test("a day off undoes a swap from the menu", () => {
  const plan = setup();
  const day = daysOf(plan.plans).find((date) => date >= from);
  const plans = { ...plan.plans, [day]: "w-z2-flush-45" };
  const parts = { plans, planMeta: plan.planMeta, library, experience: "intermediate", from: day, to: addDaysStr(day, 2) };
  const swapped = { day, id: plan.plans[day] };
  assert.equal(takeTimeOff(parts).plans[day], "w-z2-flush-45");
  assert.equal(takeTimeOff({ ...parts, swapped }).plans[day], undefined);
  // Not when the day off is later.
  assert.equal(takeTimeOff({ ...parts, swapped, from: addDaysStr(day, 1) }).plans[day], "w-z2-flush-45");
});

test("a plan is over after its last week, or after its event", () => {
  const config = { startDate: start, totalWeeks: 12 };
  assert.equal(planOver(config, addDaysStr(start, 83)), false);
  assert.equal(planOver(config, addDaysStr(start, 84)), true);
  const eventDate = addDaysStr(start, 80);
  assert.equal(planOver({ ...config, eventDate }, eventDate), false);
  assert.equal(planOver({ ...config, eventDate }, addDaysStr(eventDate, 1)), true);
});
