import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN } from "../builtin.mjs";
import { addDaysStr, daysBetween, generateTrainingPlan, riderLevels } from "../planner.mjs";
import { readItem } from "../shared/checks.ts";
import { byHand, calendarOf, matchSessions, recordingsFor, stateOf } from "../sessions.mjs";
import {
  aimOf, byDay, linesOf, partsOf, pauseSessions, planSports, recentSport, replaceSessions, sportOf, sportWorkout,
} from "../sports.mjs";
import { takeTimeOff, withoutTimeOff } from "../timeoff.mjs";
import { workout } from "../training.mjs";
import { fitRides, mostFor, runDaysFor, runLevel, runWarning } from "../volume.mjs";

const library = BUILTIN.map(workout);
const START = "2027-01-04"; // A Monday
const paces = { runPace: 285, swimPace: 105 };
const NOW = { ride: 200, run: { minutes: 90, longest: 35 }, swim: { minutes: 60, longest: 30 } };

function make({ now = NOW, from = START, ...more } = {}) {
  const config = {
    startDate: START, dayMinutes: { 2: 60, 4: 60, 6: 120 }, totalWeeks: 12, disciplineId: "tri_olympic", ftp: 250, weightKg: 75,
    experience: "intermediate", runDays: [0, 2, 4], swimDays: [1, 5], ...more,
  };
  const plan = generateTrainingPlan(config, library, riderLevels({ ftp: 250, weightKg: 75, experience: config.experience }), { from, now });
  return { plan, sessions: planSports(plan, { longest: now.run?.longest, paces }) };
}
const runs = (sessions) => Object.values(sessions).filter((s) => sportOf(s) === "run").sort((a, b) => (a.day < b.day ? -1 : 1));
const minutesOf = (s) => partsOf(s.workout).minutes;
const isHard = (s) => sportWorkout(s.workout).isHard;
const isHardSwim = (s) => ["speed", "threshold"].includes(partsOf(s.workout).kind) && sportOf(s) === "swim";
const sum = (list) => list.reduce((n, m) => n + m, 0);
/** The weeks as the athlete has them: the time of each sport and the hard workouts of each day. */
const weeksOf = ({ plan, sessions }) =>
  plan.weeks.map((week) => {
    const days = week.days.map(({ date, dow, workout: ride }) => {
      const own = Object.values(sessions).filter((s) => s.day === date);
      const run = own.find((s) => sportOf(s) === "run");
      const swim = own.find((s) => sportOf(s) === "swim");
      return { date, dow, ride, run, swim, legs: +!!(ride?.isKeyStress || ride?.isRampTest) + +!!(run && isHard(run)), swims: +!!(swim && isHardSwim(swim)) };
    });
    const [ride, run, swim] = [days.map((d) => d.ride?.durationMin ?? 0), days.map((d) => (d.run ? minutesOf(d.run) : 0)), days.map((d) => (d.swim ? minutesOf(d.swim) : 0))].map(sum);
    return { ...week, days, ride, run, swim, all: ride + run + swim };
  });

test("Without runs and swims the plan is the same, and there is nothing to add", () => {
  const { plan, sessions } = make({ runDays: [], swimDays: [] });
  const { plan: before } = make({ runDays: undefined, swimDays: undefined, now: {} });
  assert.deepEqual(plan.planMap, before.planMap);
  assert.equal(plan.sports, null);
  assert.deepEqual(sessions, {});
});

test("The rules hold for every goal, set of days and starting point", () => {
  const sets = [
    [{ 2: 60, 4: 60, 6: 120 }, [0, 2, 4], [1, 5]],
    [{ 2: 60, 4: 60, 6: 180, 0: 90 }, [1, 3, 5, 0], [1, 3, 5]],
    [{ 1: 60, 2: 60, 3: 60, 4: 60, 5: 60, 6: 150, 0: 90 }, [0, 1, 2, 3, 4, 5, 6], [1, 3, 5]],
    [{ 1: 60, 3: 60, 5: 60, 6: 90 }, [2, 4], []],
    [{ 3: 45, 0: 120 }, [1, 2, 4, 5, 6], [3]],
    [{ 6: 120 }, [6], [2, 4]],
    [{ 2: 75, 4: 75, 6: 240 }, [], [1, 3]],
  ];
  const nows = [
    { ride: null, run: { minutes: 0, longest: 0 } },
    { ride: 60, run: { minutes: 0, longest: 0 }, swim: { minutes: 0, longest: 0 } },
    NOW,
    { ride: 420, run: { minutes: 240, longest: 90 }, swim: { minutes: 150, longest: 60 } },
  ];
  const seen = { hard: 0, free: 0, long: 0 };
  for (const disciplineId of ["tri_sprint", "tri_olympic", "tri_half", "tri_full", "gran_fondo"])
    for (const [dayMinutes, runDays, swimDays] of sets)
      for (const now of nows)
        for (const experience of ["beginner", "intermediate", "experienced"])
          for (const [totalWeeks, eventDate] of [[12, ""], [16, addDaysStr(START, 109)]]) {
            const made = make({ disciplineId, dayMinutes, runDays, swimDays, now, experience, totalWeeks, eventDate });
            const name = JSON.stringify({ disciplineId, dayMinutes, runDays, swimDays, now, experience, eventDate });
            const { plan } = made;
            const weeks = weeksOf(made);
            const list = runs(made.sessions);
            const level = runLevel(now.run);
            const most = experience === "beginner" ? 2 : 3;
            const tri = disciplineId.startsWith("tri");
            assert.equal(list.length > 0, runDays.length > 0, name);
            const before = { run: 0, all: 0 };
            weeks.forEach((week, i) => {
              const at = `${name} week ${week.week}`;
              // A free day, one hard workout a day, and few in a week
              assert.ok(week.days.some((d) => !d.ride && !d.run && !d.swim), at + " has no free day");
              for (const d of week.days) assert.ok(d.legs + d.swims <= 1, `${at} ${d.date} has two hard workouts`);
              const hard = sum(week.days.map((d) => d.legs + d.swims));
              assert.ok(hard <= most, `${at} has ${hard} hard workouts`);
              if (week.weekRole === "Deload") assert.equal(hard, 0, at);
              seen.hard += hard;
              seen.free += week.days.filter((d) => !d.ride && !d.run && !d.swim).length;
              // Never more than a tenth over the biggest week so far, but for the steps of the minutes
              if (i && week.weekRole !== "Taper") {
                assert.ok(week.run <= Math.max(before.run * 1.1, before.run + 3 * week.days.filter((d) => d.run).length) + 6, `${at}: runs ${before.run} -> ${week.run}`);
                if (tri) assert.ok(week.all <= before.all * 1.1 + 35, `${at}: ${before.all} -> ${week.all}`);
              }
              // An easy week is as long as the week before.
              if (i && week.weekRole === "Deload" && tri) assert.ok(Math.abs(week.all - weeks[i - 1].all) <= 45, `${at}: easy ${weeks[i - 1].all} -> ${week.all}`);
              for (const key of ["run", "all"]) before[key] = Math.max(before[key], week[key]);
              const days = week.days.filter((d) => d.run).map((d) => d.dow);
              assert.ok(days.length <= 3 + level, at);
              if (!level) assert.ok(days.every((a) => !days.includes((a + 1) % 7)), at + " runs in a row");
              if (days.length > 2 && level) assert.ok(Math.max(...week.days.map((d) => (d.run ? minutesOf(d.run) : 0))) <= week.run * 0.56 + 5, at + " long run");
            });
            // The legs have a day between two hard ones.
            const all = weeks.flatMap((w) => w.days);
            all.forEach((d, i) => assert.ok(!(d.legs && all[i + 1]?.legs), `${name} ${d.date} hard days in a row`));
            for (const s of list) {
              const day = new Date(s.day + "T12:00:00").getDay();
              assert.ok(runDays.includes(day), name);
              assert.ok(sportWorkout(s.workout, paces), name + s.workout);
              if (eventDate) assert.ok(daysBetween(s.day, eventDate) > 1, name);
              if (!tri || !level) assert.ok(!isHard(s), `${name} ${s.workout}`);
              assert.ok(!s.workout.includes("walk"), name);
              // No run is much longer than the longest one of the 30 days before.
              const last = list.filter((o) => o.day < s.day && daysBetween(o.day, s.day) <= 30).map(minutesOf);
              const longest = Math.max(20, ...last, daysBetween(START, s.day) <= 30 ? now.run.longest || 30 : 0);
              assert.ok(minutesOf(s) <= Math.max(longest * 1.1, longest + 3) + 1e-9, `${name} ${s.day} ${minutesOf(s)} > ${longest}`);
              seen.long = Math.max(seen.long, minutesOf(s));
            }
            if (tri) assert.ok(plan.sports.most <= Math.max({ tri_sprint: 420, tri_olympic: 600, tri_half: 810, tri_full: 1080 }[disciplineId], (now.ride ?? 0) + now.run.minutes + (now.swim?.minutes ?? 0)), name);
          }
  assert.ok(seen.hard > 5000, JSON.stringify(seen));
  assert.ok(seen.long <= 160, JSON.stringify(seen));
});

test("The first week is what the athlete does now", () => {
  const first = (now) => weeksOf(make({ now }))[0];
  assert.ok(Math.abs(first(NOW).all - 350) <= 20);
  assert.ok(Math.abs(first({ ...NOW, run: { minutes: 120, longest: 60 } }).run - 120) <= 10);
  // Who runs more than the plan has keeps it, as far as three runs have room for it.
  assert.ok(Math.abs(first({ ...NOW, run: { minutes: 240, longest: 100 } }).run - 240) <= 15);
  const activities = [
    { type: "Run", day: "2027-01-01", seconds: 3600 },
    { type: "TrailRun", day: "2026-12-20", seconds: 1800 },
    { type: "Ride", day: "2026-12-20", seconds: 9000 },
    { type: "Run", day: "2026-11-01", seconds: 9000 },
  ];
  assert.deepEqual(recentSport(activities, "run", START), { minutes: 22.5, most: 60, longest: 60 });
});

test("Runs and swims take their time from the rides", () => {
  const alone = weeksOf(make({ disciplineId: "gran_fondo", runDays: [], swimDays: [] }));
  const both = weeksOf(make({ disciplineId: "gran_fondo", runDays: [0, 3], swimDays: [] }));
  both.forEach((week, i) => {
    if (week.weekRole === "Taper") return;
    assert.ok(week.ride < alone[i].ride && week.all <= alone[i].ride + 10, `${week.week}: ${alone[i].ride} -> ${week.all}`);
  });
  // The long ride is the last one to get shorter.
  assert.deepEqual(fitRides({ 2: 75, 4: 75, 6: 240, 0: 120 }, 380, [6]), { 2: 45, 4: 45, 6: 240, 0: 45 });
  assert.deepEqual(fitRides({ 2: 60, 4: 45, 6: 120 }, 165, [6]), { 2: 45, 4: 45, 6: 75 });
  assert.deepEqual(fitRides({ 2: 60, 4: 45, 6: 120 }, 300, [6]), { 2: 60, 4: 45, 6: 120 });
});

test("The time grows to one peak, right before the taper", () => {
  const weeks = weeksOf(make({ totalWeeks: 20, eventDate: addDaysStr(START, 139) }));
  const training = weeks.filter((w) => w.weekRole === "Build");
  const top = Math.max(...weeks.map((w) => w.all));
  assert.equal(training.at(-1).all, top);
  assert.ok(weeks.filter((w) => w.all > 0.95 * top).length <= 4);
  assert.ok(weeks.at(-1).all < 0.55 * top);
});

test("The longest run is about three weeks before a long event", () => {
  for (const [disciplineId, totalWeeks] of [["tri_half", 16], ["tri_full", 16], ["tri_full", 20], ["tri_half", 12]]) {
    const eventDate = addDaysStr(START, totalWeeks * 7 - 1);
    const list = runs(make({ disciplineId, totalWeeks, eventDate, dayMinutes: { 2: 60, 4: 60, 6: 180 }, now: { ...NOW, run: { minutes: 180, longest: 75 } } }).sessions);
    const top = Math.max(...list.map(minutesOf));
    const left = daysBetween(list.findLast((s) => minutesOf(s) === top).day, eventDate);
    assert.ok(left >= 18 && left <= 35, `${disciplineId} ${totalWeeks}: ${left} days`);
  }
});

test("A plan that goes on doesn't add the weeks that are over", () => {
  const from = addDaysStr(START, 56);
  const now = { ride: 220, run: { minutes: 110, most: 125, longest: 50 }, swim: { minutes: 70, most: 80, longest: 40 } };
  const [first, second] = weeksOf(make({ totalWeeks: 20, from, now }));
  assert.ok(first.run <= 135 && second.run <= 145, `${first.run} ${second.run}`);
  assert.ok(first.all <= 420, first.all);
});

test("Who doesn't run yet runs from the first day, and hears when there is too little time", () => {
  const now = { ride: 180, run: { minutes: 0, longest: 0 }, swim: { minutes: 0, longest: 0 } };
  const { plan, sessions } = make({ now, totalWeeks: 16 });
  const kinds = runs(sessions).map((s) => partsOf(s.workout));
  assert.equal(Math.max(...kinds.slice(0, 3).map((k) => k.minutes)), 30);
  assert.ok(kinds.every((k) => k.minutes >= 20));
  assert.match(runWarning({ disciplineId: "tri_half", sports: make({ now, disciplineId: "tri_half" }).plan.sports }), /Too few weeks/);
  assert.equal(runWarning({ disciplineId: "tri_sprint", sports: plan.sports }), "");
  assert.equal(runWarning({ disciplineId: "tri_half", sports: null }), "");
  // The runs with walks of an older plan are easy runs now.
  const walk = sportWorkout("run.walk.30.6x2", paces);
  assert.deepEqual([walk.name, walk.durationMin, linesOf(walk, paces).length], ["Easy run", 30, 1]);
});

test("Speed comes first, then threshold, then the pace of the event in the long run", () => {
  const { plan, sessions } = make({ disciplineId: "tri_half", totalWeeks: 18, runDays: [0, 2, 4], swimDays: [1, 3], dayMinutes: { 2: 60, 6: 180 }, now: { ...NOW, run: { minutes: 150, longest: 60 } } });
  const hard = runs(sessions).filter(isHard).map((s) => [s.phase, partsOf(s.workout).kind]);
  const of = (phase) => [...new Set(hard.filter(([p]) => p === phase).map(([, kind]) => kind))];
  assert.deepEqual([of("Base"), of("Build"), of("Specialty")], [["fast"], ["threshold"], ["tempo"]]);
  const long = runs(sessions).filter((s) => isHard(s) && new Date(s.day + "T12:00:00").getDay() === plan.sports.longRun);
  assert.ok(long.length > 0 && long.every((s) => s.phase === "Specialty" && minutesOf(s) >= 70));
  // Strides or short hills in every other week, also the easy ones
  for (const week of plan.weeks) assert.ok(runs(sessions).some((s) => s.week === week.week && ["strides", "hills"].includes(partsOf(s.workout).kind)), week.week);
});

test("The big days of a week don't come in a row", () => {
  const sets = [[0, 2, 4], [0, 3], [1, 3, 5], [0, 1, 4, 5], [2, 4, 5], [0, 1, 2, 3, 4, 5, 6]];
  for (const dayMinutes of [{ 2: 60, 4: 60, 6: 120 }, { 2: 60, 4: 60, 6: 90, 0: 90 }, { 1: 60, 3: 60, 6: 120 }, { 3: 60, 5: 60, 0: 150 }, { 1: 60, 2: 60, 4: 60, 6: 180 }])
    for (const runDays of sets) {
      const { plan } = make({ dayMinutes, runDays, now: { ...NOW, run: { minutes: 150, longest: 50 } }, totalWeeks: 4 });
      const { longRun, hardRuns } = plan.sports;
      const big = [...plan.shape.hard, ...plan.shape.long, longRun, ...hardRuns];
      for (let d = 0; d < 7; d++) assert.ok([0, 1, 2].some((n) => !big.includes((d + n) % 7)), JSON.stringify({ dayMinutes, runDays, big }));
    }
});

test("The long run isn't on the day of the long ride, and that day has a short one after it", () => {
  const pick = (days, week) => { const { long, hard } = runDaysFor(days, week); return [long, hard]; };
  // Not on Tuesday or Thursday, the days of hard rides, and not on the days beside them
  assert.deepEqual(pick([0, 2, 4], { hard: [2], long: [6] }), [0, [4]]);
  assert.deepEqual(pick([0, 2, 4], { hard: [2, 4], long: [6] }), [0, []]);
  assert.deepEqual(pick([0, 3], { hard: [2, 4], long: [6] }), [0, []]);
  assert.deepEqual(pick([], { hard: [2], long: [6] }), [null, []]);
  const { sessions } = make({ runDays: [0, 2, 6] });
  const saturdays = runs(sessions).filter((s) => new Date(s.day + "T12:00:00").getDay() === 6 && s.weekRole !== "Taper");
  assert.ok(saturdays.length > 8 && saturdays.every((s) => partsOf(s.workout).kind === "brick" && minutesOf(s) <= 25));
});

test("The most for a week comes from the running of the last weeks, not from the experience", () => {
  const most = (minutes, more) => mostFor("run", { disciplineId: "tri_olympic", experience: "experienced", ...more }, { minutes });
  assert.deepEqual([most(0), most(100), most(220), most(300)], [120, 165, 240, 300]);
  assert.equal(mostFor("run", { disciplineId: "gran_fondo" }, undefined), 90);
});

test("A workout is made from its id, with paces or by feel", () => {
  const run = sportWorkout("run.threshold.50.4x5", paces);
  assert.equal(run.durationMin, 50);
  assert.equal(run.name, "Threshold 4×5");
  assert.equal(run.steps.filter((s) => s.set).length, 4);
  assert.deepEqual(linesOf(run, paces).map((l) => l.size), ["15 min", "4 × 5 min", "10 min"]);
  assert.equal(aimOf("run", { pace: 1 }, paces), "4:40–4:50 /km");
  assert.equal(aimOf("run", { pace: 1 }), "Hard");
  assert.equal(aimOf("run", { pace: 0.8 }), "Easy");
  // A few seconds of strides or hills leave a run easy, with the color of an easy one.
  const easy = sportWorkout("run.easy.35").zone;
  for (const id of ["run.strides.35.4", "run.hills.35.6"]) {
    const { zone, main, isHard, steps } = sportWorkout(id);
    assert.deepEqual([zone, isHard, main.name, aimOf("run", main)], [easy, false, "Easy", "Easy"], id);
    assert.ok(steps.some((s) => s.set), id);
  }
  for (const id of ["run.fast.35.4x2", "run.threshold.50.4x5"]) assert.ok(sportWorkout(id).zone > easy && sportWorkout(id).main.set, id);
  assert.match(aimOf("run", { pace: 1 }, { ...paces, imperial: true }), /^7:3\d–7:4\d \/mi$/);
  const swim = sportWorkout("swim.threshold.45.10x100", paces);
  assert.equal(swim.far % 50, 0);
  assert.ok(Math.abs(swim.durationMin - 45) <= 3, swim.durationMin);
  // From another device or a newer version.
  for (const id of ["run.hop.30", "run.constructor.30", "row.easy.30", "run.easy.0", "run.easy.9999", "swim.easy.30.999x100", "", null])
    assert.equal(sportWorkout(id), null, id);
});

// Imported runs and swims

const session = (day, workout, more) => ({ day, workout, plan: 1, phase: "Build", week: 1, weekRole: "Build", ...more });
const run = (id, day, minutes, more) => ({ id, day, start: day + "T07:00:00", type: "Run", seconds: minutes * 60, meters: minutes * 200, tss: minutes, ...more });
const match = (sessions, activities, more) => matchSessions(sessions, activities, { from: "2027-01-01", today: "2027-01-10", profile: paces, ...more });

test("A run on the day of a planned run is that run", () => {
  const plan = { a: session("2027-01-05", "run.easy.40"), b: session("2027-01-05", "swim.easy.30.8x100") };
  const { a, b } = match(plan, [run("i1", "2027-01-05", 42)]);
  assert.deepEqual([a.by, a.part, a.seconds, stateOf(a, "2027-01-10")], ["i1", 105, 2520, "done"]);
  assert.equal(stateOf(b, "2027-01-10"), "missed");
  // Nothing new gives the same object, so nothing is saved.
  const again = match({ a, b }, [run("i1", "2027-01-05", 42)]);
  assert.equal(again.a, a);
  assert.equal(match(again, [run("i1", "2027-01-05", 42)]), again);
});

test("All runs of a day count together, and one from two watches counts once", () => {
  const plan = { a: session("2027-01-05", "run.threshold.50.4x5") };
  const parts = [run("i1", "2027-01-05", 15), run("i2", "2027-01-05", 30, { start: "2027-01-05T07:20:00" })];
  assert.deepEqual([match(plan, parts).a.by, match(plan, parts).a.part], ["i1 i2", 90]);
  const twice = [run("i1", "2027-01-05", 50), run("i2", "2027-01-05", 49, { start: "2027-01-05T07:00:20" })];
  assert.deepEqual([match(plan, twice).a.by, match(plan, twice).a.part], ["i1", 100]);
});

test("A planned run takes a run of the days around it, if nothing else does", () => {
  const plan = { a: session("2027-01-05", "run.easy.40"), b: session("2027-01-07", "run.easy.40") };
  const done = match(plan, [run("i1", "2027-01-06", 38), run("i2", "2027-01-07", 40)]);
  assert.deepEqual([done.a.by, done.a.on, done.b.by, done.b.on], ["i1", "2027-01-06", "i2", undefined]);
  // Too short, too far away, in another week, or before its day is over
  assert.equal(match(plan, [run("i1", "2027-01-06", 20)]).a.by, undefined);
  assert.equal(match({ a: plan.a }, [run("i1", "2027-01-08", 40)]).a.by, undefined);
  assert.equal(match({ a: session("2027-01-03", "run.easy.40") }, [run("i1", "2027-01-04", 40)]).a.by, undefined);
  assert.equal(match({ a: session("2027-01-10", "run.easy.40") }, [run("i1", "2027-01-09", 40)]).a.by, undefined);
});

test("A much shorter run on the day is a short one, but a fitting one from the next day wins", () => {
  const plan = { a: session("2027-01-05", "run.long.80") };
  const short = match(plan, [run("i1", "2027-01-05", 25)]);
  assert.deepEqual([short.a.part, stateOf(short.a, "2027-01-10")], [31, "short"]);
  assert.equal(match(plan, [run("i1", "2027-01-05", 25), run("i2", "2027-01-06", 78)]).a.by, "i2");
});

test("The distance counts for a swim, because a watch leaves out the rests", () => {
  const { far } = sportWorkout("swim.threshold.45.10x100", paces);
  const swim = { id: "s", day: "2027-01-05", start: "2027-01-05T07:00:00", type: "Swim", seconds: 30 * 60, meters: far };
  assert.equal(match({ a: session("2027-01-05", "swim.threshold.45.10x100") }, [swim]).a.part, 100);
});

test("What the athlete says goes first", () => {
  const plan = { a: session("2027-01-05", "run.easy.40", { not: "i1" }) };
  assert.equal(match(plan, [run("i1", "2027-01-05", 40)]), plan);
  assert.equal(match(plan, [run("i1", "2027-01-05", 40), run("i2", "2027-01-05", 41, { start: "2027-01-05T18:00:00" })]).a.by, "i2");
  // Checked off by hand: its planned load counts until the real run is there.
  const hand = { a: session("2027-01-05", "run.easy.40", { done: true }) };
  assert.equal(stateOf(hand.a, "2027-01-10"), "done");
  assert.equal(byHand(hand, paces).length, 1);
  const both = match(hand, [run("i1", "2027-01-05", 40)]);
  assert.equal(byHand(both, paces).length, 0);
  // Deleted on Intervals.icu
  assert.deepEqual(match(both, []), hand);
});

test("A run without a recording counts as it was planned, or as the athlete entered it", () => {
  const today = "2027-01-10";
  const one = (more, profile = paces, id = "run.easy.40") => {
    const sessions = { a: session("2027-01-05", id, { done: true, ...more }) };
    const [[row], [hand]] = [calendarOf(sessions, profile, today)["2027-01-05"], byHand(sessions, profile)];
    for (const key of ["seconds", "meters", "tss"]) assert.equal(row[key], hand[key], key);
    return row;
  };
  const { workout: planned, ...did } = one();
  assert.deepEqual([did.seconds, did.meters, did.tss, did.state], [2400, planned.far, planned.tss, "done"]);
  // With another time, the distance and the load follow. A distance stays as it was entered.
  const longer = one({ took: 3000 });
  assert.deepEqual([longer.seconds, longer.meters, longer.tss], [3000, Math.round(planned.far * 1.25), Math.round(planned.tss * 1.25)]);
  assert.equal(one({ took: 3000, went: 9000 }).meters, 9000);
  assert.equal(one({ took: 900 }).state, "short");
  // Nobody knows how far it was without a pace. In a pool of yards, the plan is in yards.
  assert.equal(one({}, {}).meters, undefined);
  const yards = one({}, { ...paces, imperial: true }, "swim.easy.30.8x100");
  assert.equal(yards.meters, Math.round(yards.workout.far * 0.9144));
  // What was entered stays when activities arrive, and the real run takes its place.
  const plan = { a: session("2027-01-05", "run.easy.40", { done: true, took: 3000, went: 9000 }) };
  assert.equal(match(plan, []), plan);
  const real = match(plan, [run("i1", "2027-01-05", 41)]);
  assert.equal(calendarOf(real, paces, today)["2027-01-05"][0].seconds, 41 * 60);
  const saved = { ...plan.a, plan: 1798800689729 };
  assert.deepEqual(readItem("session/a", saved), saved);
});

test("Easy is the same pace in every run", () => {
  const easy = sportWorkout("run.easy.40", paces).steps[0].pace;
  for (const id of ["run.threshold.50.4x5", "run.strides.40.6", "run.long.80"])
    for (const step of sportWorkout(id, paces).steps.filter((s) => ["Easy", "Warm-up", "Cool-down", "Long run"].includes(s.name) && s.sec > 180)) assert.equal(step.pace, easy, id);
});

test("The recording that the athlete chose counts, whatever its day and length", () => {
  const plan = { a: session("2027-01-05", "run.easy.40", { pick: "i3" }), b: session("2027-01-08", "run.long.60") };
  const runs = [run("i1", "2027-01-05", 40), run("i3", "2027-01-08", 58)];
  const { a, b } = match(plan, runs);
  assert.deepEqual([a.by, a.on, a.part], ["i3", "2027-01-08", 145]);
  // The other one that would have it takes what is left.
  assert.equal(b.by, undefined);
  assert.equal(match(plan, [...runs, run("i4", "2027-01-08", 61, { start: "2027-01-08T18:00:00" })]).b.by, "i4");
  const again = match(plan, runs);
  assert.equal(match(again, runs), again);
  // Of a run from two watches, the chosen one stays.
  const twin = run("i5", "2027-01-08", 60, { start: "2027-01-08T06:59:00" });
  assert.deepEqual([match(plan, [...runs, twin]).a.by, match(plan, [...runs, twin]).b.by], ["i3", undefined]);
  // Deleted on Intervals.icu, it's as if nobody had chosen.
  assert.equal(match(again, [runs[0]]).a.by, "i1");
  // But one that is older than the list stays.
  const old = { a: session("2027-01-02", "run.easy.40", { pick: "i0", by: "i0", on: "2026-12-30", part: 100, seconds: 2400 }) };
  assert.equal(match(old, [run("i1", "2027-01-02", 40)]), old);
  const saved = { ...plan.a, plan: Date.parse("2027-01-01") };
  assert.deepEqual(readItem("session/a", saved), saved);
});

test("The recordings to choose from are of the sport and the days around it", () => {
  const plan = { a: session("2027-01-05", "run.easy.40"), b: session("2027-01-07", "run.easy.40") };
  const runs = [
    run("i1", "2027-01-04", 20), run("i2", "2027-01-07", 40), run("i3", "2027-01-13", 40), run("i4", "2026-12-28", 40),
    run("i5", "2027-01-05", 12), run("i6", "2027-01-05", 11, { start: "2027-01-05T07:00:30" }), run("r", "2027-01-05", 60, { type: "Ride" }),
  ];
  const { "2027-01-05": [a], "2027-01-07": [b] } = calendarOf(match(plan, runs), paces, "2027-01-10");
  const ids = (s, today = "2027-01-15") => recordingsFor(s, runs, today).map((x) => x.id);
  assert.deepEqual([a.by, b.by], ["i5", "i2"]);
  assert.deepEqual(ids(a), ["i1", "i2"]); // Not its own, nor the same run from another watch
  assert.deepEqual(ids(b), ["i5", "i1", "i3"]);
  assert.deepEqual(ids(b, "2027-01-10"), ["i5", "i1"]);
});

test("Rides, Strava without details and older days change nothing", () => {
  const plan = { a: session("2027-01-05", "run.easy.40"), old: session("2026-12-20", "run.easy.40", { by: "i0", part: 100, seconds: 2400 }) };
  const activities = [run("i1", "2027-01-05", 40, { type: "Ride" }), { id: "s", day: "2027-01-05", source: "STRAVA" }];
  assert.equal(match(plan, activities), plan);
});

test("Time off takes runs and swims with it, and back", () => {
  const { plan, sessions } = make();
  const { planMap: plans, config, phases, dayMeta, levels, createdAt } = plan;
  const meta = { config, phases, dayMeta, levels, createdAt };
  const [from, to] = [addDaysStr(START, 14), addDaysStr(START, 20)];
  const off = takeTimeOff({ plans, planMeta: meta, library, experience: "intermediate", from, to });
  assert.equal(off.weeks, 1);
  const paused = pauseSessions(sessions, undefined, off.planMeta.timeOff);
  assert.ok(Object.values(paused).filter((s) => !s.paused).every((s) => s.day < from || s.day > to));
  assert.equal(Object.keys(byDay(paused)).length, Object.keys(byDay(sessions)).length);
  const first = runs(paused).find((s) => s.day > to);
  assert.equal(partsOf(first.workout).kind, "easy");
  const back = withoutTimeOff(off.plans, off.planMeta);
  assert.deepEqual(pauseSessions(paused, off.planMeta.timeOff, back.planMeta.timeOff), sessions);
});

test("Another plan takes the place of what is left", () => {
  const old = { past: session("2027-01-05", "run.easy.40"), early: session("2027-01-12", "run.easy.40", { by: "i1" }), next: session("2027-01-12", "swim.easy.30.8x100") };
  assert.deepEqual(Object.keys(replaceSessions(old, { fresh: session("2027-01-12", "run.easy.30") }, "2027-01-10")), ["past", "early"]);
  // Who ran today doesn't get another run for today, but the swim that is still open.
  const fresh = { run: session("2027-01-12", "run.easy.30"), swim: session("2027-01-12", "swim.easy.30.8x100"), later: session("2027-01-14", "run.easy.30") };
  assert.deepEqual(Object.keys(replaceSessions(old, fresh, "2027-01-10")), ["past", "early", "swim", "later"]);
  const moved = { early: session("2027-01-11", "run.easy.40", { by: "i1", on: "2027-01-12" }) };
  assert.deepEqual(Object.keys(replaceSessions(moved, fresh, "2027-01-10")), ["early", "swim", "later"]);
});

test("Hills go by feel, and not by a pace", () => {
  const known = { runPace: 285, imperial: true };
  const aim = (id) => linesOf(sportWorkout(id, known), known).map((l) => l.aim);
  assert.equal(aim("run.hills.45.6")[1], "Hard, uphill");
  assert.match(aim("run.threshold.45.3x5")[1], /^\d:\d\d–\d:\d\d \/mi$/);
});
