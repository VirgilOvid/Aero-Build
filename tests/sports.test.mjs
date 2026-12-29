import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN } from "../builtin.mjs";
import { addDaysStr, daysBetween, generateTrainingPlan, riderLevels } from "../planner.mjs";
import { byHand, matchSessions, stateOf } from "../sessions.mjs";
import {
  aimOf, byDay, linesOf, partsOf, pauseSessions, planSports, recentSport, replaceSessions, runDaysFor, sportOf, sportWorkout,
} from "../sports.mjs";
import { takeTimeOff, withoutTimeOff } from "../timeoff.mjs";
import { workout } from "../training.mjs";

const library = BUILTIN.map(workout);
const START = "2027-01-04"; // A Monday
const paces = { runPace: 285, swimPace: 105 };

function make({ history = { run: { minutes: 90, longest: 35 } }, ...more } = {}) {
  const config = {
    startDate: START, dayMinutes: { 2: 60, 4: 60, 6: 120 }, totalWeeks: 12, disciplineId: "tri_olympic", ftp: 250, weightKg: 75,
    experience: "intermediate", runDays: [0, 2, 4], runHours: 3, swimDays: [1, 5], swimHours: 2, ...more,
  };
  const plan = generateTrainingPlan(config, library, riderLevels({ ftp: 250, weightKg: 75, experience: config.experience }), { from: START });
  return { plan, sessions: planSports(plan, { history, paces }) };
}
const runs = (sessions) => Object.values(sessions).filter((s) => sportOf(s) === "run").sort((a, b) => (a.day < b.day ? -1 : 1));
const minutesOf = (s) => partsOf(s.workout).minutes;
const isHard = (s) => sportWorkout(s.workout).isHard;

test("Without runs and swims the plan is the same, and there is nothing to add", () => {
  const { plan, sessions } = make({ runDays: [], swimDays: [] });
  const { plan: before } = make({ runDays: undefined, swimDays: undefined });
  assert.deepEqual(plan.planMap, before.planMap);
  assert.deepEqual(sessions, {});
});

test("The rules hold for every goal, set of days and starting point", () => {
  const days = [
    [{ 2: 60, 4: 60, 6: 120 }, [0, 2, 4]],
    [{ 2: 60, 3: 60, 4: 60, 6: 180, 0: 90 }, [0, 2, 4, 6]],
    [{ 1: 60, 3: 60, 5: 60, 6: 90 }, [2, 4]],
    [{ 3: 45, 0: 120 }, [1, 2, 4, 5, 6]],
    [{ 1: 60, 2: 60, 3: 60, 4: 60, 5: 60, 6: 150 }, [0, 3]],
    [{ 6: 120 }, [6]],
  ];
  const histories = [{}, { run: { minutes: 0, longest: 0 } }, { run: { minutes: 90, longest: 35 } }, { run: { minutes: 220, longest: 90 } }];
  let hard = 0;
  for (const disciplineId of ["tri_sprint", "tri_olympic", "tri_half", "tri_full", "general_fitness"])
    for (const [dayMinutes, runDays] of days)
      for (const history of histories)
        for (const experience of ["beginner", "intermediate"])
          for (const eventDate of ["", addDaysStr(START, 83)]) {
            const { plan, sessions } = make({ disciplineId, dayMinutes, runDays, history, experience, eventDate, runHours: 4 });
            const name = JSON.stringify({ disciplineId, dayMinutes, runDays, history, experience, eventDate });
            const rides = new Map(plan.weeks.flatMap((w) => w.days.map((d) => [d.date, d.workout])));
            const list = runs(sessions);
            assert.ok(list.length > 0, name);
            for (const s of list) {
              assert.ok(runDays.includes(new Date(s.day + "T12:00:00").getDay()), name);
              assert.ok(sportWorkout(s.workout, paces), name + s.workout);
              if (eventDate) assert.ok(daysBetween(s.day, eventDate) > 1, name);
              if (isHard(s)) {
                hard++;
                // Never the day before or after a hard ride, and never in an easy week.
                for (const by of [-1, 1]) assert.ok(!rides.get(addDaysStr(s.day, by))?.isKeyStress, name + s.day);
                assert.equal(s.weekRole === "Deload", false, name);
              }
              // At most a tenth longer than the longest run of the 30 days before.
              const before = list.filter((o) => o.day < s.day && daysBetween(o.day, s.day) <= 30).map(minutesOf);
              const known = history.run ? [Math.max(20, history.run.longest)] : [];
              const most = Math.max(...before, ...(daysBetween(START, s.day) <= 30 ? known : []));
              if (Number.isFinite(most)) {
                const first = !history.run && s.week === 1;
                if (!first) assert.ok(minutesOf(s) <= most * 1.1 + 1e-9, `${name} ${s.day} ${minutesOf(s)} > ${most}`);
              }
            }
            for (const week of plan.weeks) {
              const legs = week.days.filter((d) => d.workout?.isKeyStress).length + list.filter((s) => s.week === week.week && isHard(s)).length;
              assert.ok(legs <= (experience === "beginner" ? 2 : 3), `${name} week ${week.week}: ${legs}`);
            }
          }
  assert.ok(hard > 500);
});

test("An easy week is as long as the week before, and easy", () => {
  const { sessions } = make();
  const week = (n) => runs(sessions).filter((s) => s.week === n);
  const minutes = (n) => week(n).reduce((sum, s) => sum + minutesOf(s), 0);
  assert.ok(week(4).every((s) => s.weekRole === "Deload" && !isHard(s)));
  assert.ok(Math.abs(minutes(4) - minutes(3)) <= 5);
  assert.ok(minutes(10) > minutes(5));
  assert.ok(minutes(12) < minutes(10) * 0.6);
});

test("The long run isn't on the day of the long ride, and that day has a short one after it", () => {
  assert.deepEqual(runDaysFor([0, 2, 4], { hard: [2, 4], long: [6] }), { long: 0, hard: 2 });
  assert.equal(runDaysFor([3], { hard: [2, 4], long: [6] }).hard, null);
  // Wednesday is between two hard rides.
  assert.equal(runDaysFor([0, 3], { hard: [2, 4], long: [6] }).hard, null);
  const { sessions } = make({ runDays: [0, 2, 6] });
  const saturdays = runs(sessions).filter((s) => new Date(s.day + "T12:00:00").getDay() === 6 && s.weekRole !== "Taper");
  assert.ok(saturdays.length > 8 && saturdays.every((s) => partsOf(s.workout).kind === "brick" && minutesOf(s) <= 25));
});

test("The first week is what the athlete does now", () => {
  const first = (history) => runs(make({ history }).sessions).filter((s) => s.week === 1).reduce((n, s) => n + minutesOf(s), 0);
  assert.ok(first({ run: { minutes: 0, longest: 0 } }) <= 66);
  assert.ok(Math.abs(first({ run: { minutes: 120, longest: 60 } }) - 120) <= 15);
  assert.ok(first({ run: { minutes: 400, longest: 120 } }) <= 180);
  const activities = [
    { type: "Run", day: "2027-01-01", seconds: 3600 },
    { type: "TrailRun", day: "2026-12-20", seconds: 1800 },
    { type: "Ride", day: "2026-12-20", seconds: 9000 },
    { type: "Run", day: "2026-11-01", seconds: 9000 },
  ];
  assert.deepEqual(recentSport(activities, "run", START), { minutes: 22.5, longest: 60 });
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
