// The plans for a run (docs/running.md): 5K, 10K, half marathon and marathon.
import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN } from "../builtin.mjs";
import { raceTime, readRace, thresholdOf, timeText } from "../paces.mjs";
import { addDaysStr, daysBetween, generateTrainingPlan, planWeeks, riderLevels } from "../planner.mjs";
import { calendarOf, nextSession, onlyHere, withSports } from "../sessions.mjs";
import { AFTERWARDS, easyAfter, paceText, partsOf, pausedCount, pauseSessions, planSports, replaceSessions, runPaces, sportWorkout } from "../sports.mjs";
import { comeBack, daysAway, takeTimeOff, withoutTimeOff } from "../timeoff.mjs";
import { workout } from "../training.mjs";
import { isRunning, levelFor, longerRides, RACE_DAY, runLevel, runWarning, sportOfGoal, usualWeeks } from "../volume.mjs";

const library = BUILTIN.map(workout);
const START = "2027-01-04"; // A Monday
const GOALS = ["run_5k", "run_10k", "run_half", "run_marathon"];
const RACE = { run_5k: "five", run_10k: "ten", run_half: "half", run_marathon: "marathon" };
const paces = { runPace: 285 };
const LEVELS = riderLevels({ ftp: 200, weightKg: 70, experience: "intermediate" });

function make({ minutes = 210, longest = 70, now, from = START, ...more } = {}) {
  const config = {
    startDate: START, dayMinutes: { 5: 60 }, totalWeeks: 12, disciplineId: "run_half", ftp: 200, weightKg: 70,
    experience: "intermediate", retest: true, includeRampTest: true, runDays: [2, 3, 4, 6, 0], ...more,
  };
  const plan = generateTrainingPlan(config, library, LEVELS, { from, now: now ?? { ride: 60, run: { minutes, longest } } });
  const all = Object.values(planSports(plan, { longest, paces })).sort((a, b) => (a.day < b.day ? -1 : 1));
  const sessions = all.filter((s) => s.phase !== AFTERWARDS);
  const weeks = plan.weeks.map((week) => {
    const days = week.days.map((d) => ({ ...d, ride: d.workout, run: sessions.find((s) => s.day === d.date) }));
    const list = days.filter((d) => d.run).map((d) => ({ ...partsOf(d.run.workout), id: d.run.workout, day: d.date, dow: d.dow, hard: sportWorkout(d.run.workout).isHard, mediumLong: !!d.run.mediumLong }));
    return { ...week, days, runs: list, run: list.reduce((n, r) => n + r.minutes, 0), long: Math.max(0, ...list.map((r) => r.minutes)) };
  });
  return { plan, sessions, weeks, after: all.filter((s) => s.phase === AFTERWARDS) };
}
/** The minutes of a run that are hard */
const fastOf = (run) => sportWorkout(run.id).steps.reduce((n, s) => n + (s.set ? s.sec / 60 : 0), 0);
/** The longest run of a week */
const longOf = (week) => week.runs.reduce((a, b) => (b.minutes > a.minutes ? b : a));

const STARTS = [[0, 0], [45, 20], [120, 45], [225, 80], [330, 110]];
const DAYS = [
  [[2, 4, 0], { 3: 60, 6: 60 }],
  [[2, 3, 4, 6, 0], { 5: 60 }],
  [[1, 2, 3, 4, 5, 6, 0], {}],
  [[1, 3, 5, 6], { 2: 90, 4: 45, 0: 120 }],
  [[1, 2, 4, 6], { 1: 60, 2: 45, 3: 60, 4: 30, 5: 60, 6: 60, 0: 90 }],
  [[5, 6, 0], { 1: 60 }],
];

test("The rules hold for every race, set of days and starting point", () => {
  const seen = { hard: 0, rides: 0, doubles: 0, mediumLong: 0 };
  for (const disciplineId of GOALS)
    for (const [runDays, dayMinutes] of DAYS)
      for (const [minutes, longest] of STARTS)
        for (const mastersMode of [false, true])
          for (const [totalWeeks, eventDate] of [[8, ""], [12, addDaysStr(START, 83)], [18, addDaysStr(START, 120)], [24, ""]]) {
            const { plan, sessions, weeks } = make({ disciplineId, runDays, dayMinutes, minutes, longest, mastersMode, totalWeeks, eventDate });
            const name = JSON.stringify({ disciplineId, runDays, dayMinutes, minutes, mastersMode, totalWeeks, eventDate });
            const level = runLevel({ minutes }, disciplineId);
            const mostHard = Math.min({ run_5k: [1, 1, 2], run_10k: [1, 1, 2], run_half: [1, 1, 2], run_marathon: [1, 2, 2] }[disciplineId][level], mastersMode || plan.sports.run.length < 4 ? 1 : 2);
            const biggest = { run: 0, long: 0 };
            weeks.forEach((week, i) => {
              const at = `${name} week ${week.week}`;
              // One day has no run, and is free if the runner doesn't ride on all of the others.
              assert.ok(week.runs.length < 7, at);
              if (new Set([...runDays, ...Object.keys(dayMinutes).map(Number)]).size < 7 || !Object.keys(dayMinutes).length)
                assert.ok(week.days.some((d) => !d.ride && !d.run), at + " has no free day");
              // The bike is easy, and on the runner's days, also those with a run.
              for (const d of week.days) {
                if (weeks[i + 1]) assert.equal(!!d.ride, !!dayMinutes[d.dow], `${at}: ${d.date}`);
                if (d.ride && week.weekRole === "Build") assert.equal(d.ride.durationMin, Math.min(90, dayMinutes[d.dow]), `${at}: ${d.date}`);
                assert.ok(!(d.ride?.durationMin > 90), `${at}: ${d.date}`);
                seen.doubles += !!(d.ride && d.run);
                assert.ok(!d.ride?.isKeyStress && !d.ride?.isRampTest && !(d.ride?.zone > 2), `${at}: ${d.ride?.id}`);
                seen.rides += !!d.ride;
              }
              const hard = week.runs.filter((r) => r.hard);
              // Four fifths of the running are easy, and new runners have no short, fast pieces.
              const inSets = hard.reduce((n, r) => n + fastOf(r), 0);
              assert.ok(inSets <= week.run * 0.21 + 1, `${at}: ${inSets} hard minutes of ${week.run}`);
              if (!level) assert.ok(week.runs.every((r) => !["fast", "ladder"].includes(r.kind)), at);
              const quick = week.runs.filter((r) => ["strides", "hills"].includes(r.kind));
              if (!level) assert.ok(quick.length <= (weeks[i + 1] ? 2 : 3), `${at}: ${quick.length} runs with strides`);
              // A medium-long run is an easy one beside the long run, in a week with room for it.
              const longDay = week.runs.find((r) => r.dow === plan.sports.longRun);
              const second = week.runs.filter((r) => r.mediumLong);
              assert.ok(second.length <= 1, at);
              for (const r of second) {
                const rest = week.runs.filter((o) => o !== r && o !== longDay);
                assert.ok(week.weekRole !== "Taper" && disciplineId !== "run_5k" && plan.sports.run.length >= 4, `${at}: ${r.id}`);
                assert.ok([1, 6].includes((r.dow - longDay.dow + 7) % 7) && !plan.sports.hardRuns.includes(r.dow), `${at}: ${r.id}`);
                assert.ok(r.minutes >= 45 && r.minutes <= longDay.minutes * 0.75, `${at}: ${r.id} beside ${longDay.id}`);
                assert.ok(r.minutes > rest.reduce((n, o) => n + o.minutes, 0) / rest.length, `${at}: ${week.runs.map((o) => o.id)}`);
                assert.ok(!longDay.hard || r.dow === (longDay.dow + 1) % 7, `${at}: ${r.id} before ${longDay.id}`);
                seen.mediumLong++;
              }
              // After the long run, strides are only for a week with nothing else that is fast.
              const next = longDay && week.runs.find((r) => r.day === addDaysStr(longDay.day, 1));
              if (next && week.weekRole !== "Taper" && ["strides", "hills"].includes(next.kind) && !plan.sports.hardRuns.includes(next.dow))
                assert.ok(!week.runs.some((r) => r !== next && ["strides", "hills"].includes(r.kind)) && !hard.length, `${at}: ${next.id} after ${longDay.id}`);
              assert.ok(hard.length <= (week.weekRole === "Deload" ? 0 : week.weekRole === "Taper" ? Math.min(1, mostHard) : mostHard), `${at}: ${hard.length} hard runs`);
              seen.hard += hard.length;
              if (week.weekRole !== "Taper" && i) {
                assert.ok(week.run <= biggest.run + 40, `${at}: ${biggest.run} -> ${week.run}`);
                assert.ok(week.long <= biggest.long + 15, `${at}: long ${biggest.long} -> ${week.long}`);
              }
              if (week.weekRole === "Deload" && i) assert.ok(week.long <= weeks[i - 1].long, `${at}: a longer long run in an easy week`);
              for (const r of week.runs) biggest.long = Math.max(biggest.long, r.minutes);
              biggest.run = Math.max(biggest.run, week.run);
            });
            const all = weeks.flatMap((w) => w.days);
            const isHard = (d) => !!d?.run && sportWorkout(d.run.workout).isHard;
            all.forEach((d, i) => assert.ok(!(isHard(d) && isHard(all[i + 1])), `${name} ${d.date}: hard runs in a row`));
            for (const s of sessions) {
              assert.ok(runDays.includes(new Date(s.day + "T12:00:00").getDay()), name);
              assert.ok(partsOf(s.workout).minutes <= 160, `${name}: ${s.workout}`);
              if (eventDate) assert.ok(daysBetween(s.day, eventDate) > 1, name);
              assert.ok(!s.workout.includes("walk"), name);
            }
            // The last three days are easy.
            const ends = eventDate || addDaysStr(START, totalWeeks * 7);
            assert.ok(sessions.filter((s) => daysBetween(s.day, ends) <= 3).every((s) => !sportWorkout(s.workout).isHard), name);
            assert.ok(sessions.length > totalWeeks, name);
          }
  assert.ok(seen.hard > 5000 && seen.rides > 5000 && seen.doubles > 5000 && seen.mediumLong > 1000, JSON.stringify(seen));
});

test("Hard running starts with speed, goes on with threshold and ends with the pace of the race", () => {
  const eventDate = addDaysStr(START, 18 * 7 - 1);
  for (const disciplineId of GOALS)
    for (const [minutes, longest] of [[205, 70], [330, 110]]) {
      const { weeks } = make({ disciplineId, minutes, longest, eventDate });
      const hard = (phase) => weeks.filter((w) => w.phase === phase).flatMap((w) => w.runs.filter((r) => r.hard && r !== longOf(w)));
      const kinds = (phase) => new Set(hard(phase).map((r) => r.kind));
      const race = RACE[disciplineId];
      const isLong = ["run_half", "run_marathon"].includes(disciplineId);
      assert.ok(kinds("Base").has("fast") && kinds("Base").has("ladder"), disciplineId);
      assert.equal(kinds("Base").has("progression"), isLong, disciplineId);
      assert.ok([...kinds("Base")].every((kind) => ["fast", "ladder", "progression"].includes(kind)), disciplineId);
      assert.ok(kinds("Build").has("threshold") && !kinds("Build").has(race), disciplineId);
      assert.equal(kinds("Build").has("tempo"), isLong, disciplineId);
      assert.ok(weeks.some((w) => w.phase === "Specialty" && w.runs.some((r) => r.kind === race)), disciplineId);
      // Not the same run every week
      for (const phase of ["Base", "Build"]) assert.ok(new Set(hard(phase).map((r) => `${r.kind} ${r.size}`)).size >= 3, `${disciplineId}: ${hard(phase).map((r) => r.id)}`);
      // Only the long races have hard parts in long runs: in every second one from the threshold
      // weeks on, first as a fast finish, and never in the last one.
      const long = weeks.filter((w) => w.weekRole === "Build").map(longOf);
      const inLong = long.map((r, i) => (r.hard ? i : -1)).filter((i) => i >= 0);
      if (!isLong) assert.deepEqual(inLong, [], disciplineId);
      else {
        assert.ok(inLong.length >= 3 && inLong.every((at, i) => !i || at - inLong[i - 1] === 2), `${disciplineId}: ${inLong}`);
        assert.deepEqual(inLong.map((at) => long[at].kind), ["finish", ...inLong.slice(1).map(() => race)], disciplineId);
        const fast = inLong.map((at) => fastOf(long[at]));
        assert.deepEqual(fast, [...fast].sort((a, b) => a - b), disciplineId);
      }
      assert.equal(long.at(-1).kind, "long", disciplineId);
    }
});

test("The week of the race has its own time, and the race is a part of it", () => {
  const last = (disciplineId, totalWeeks, more) => make({ disciplineId, totalWeeks, minutes: 205, longest: 70, eventDate: addDaysStr(START, totalWeeks * 7 - 1), ...more });
  for (const [disciplineId, totalWeeks, part] of [["run_5k", 10, 0.55], ["run_10k", 10, 0.55], ["run_half", 14, 0.35], ["run_marathon", 18, 0.3]]) {
    const { weeks } = last(disciplineId, totalWeeks);
    const most = Math.max(...weeks.map((w) => w.run));
    const all = weeks.at(-1).run + RACE_DAY[disciplineId];
    assert.ok(Math.abs(all / most - part) < 0.05, `${disciplineId}: ${all} of ${most}`);
    assert.ok(weeks.at(-1).runs.every((r) => r.minutes <= 50), disciplineId);
    // Its pace once more, and strides before the race
    assert.equal(weeks.at(-1).runs.filter((r) => r.kind === RACE[disciplineId]).length, 1, disciplineId);
    assert.equal(weeks.at(-1).runs.at(-1).kind, "strides", disciplineId);
  }
  // Without a race, all of the week is for the runs.
  assert.ok(last("run_10k", 10, { eventDate: "" }).weeks.at(-1).run > last("run_10k", 10).weeks.at(-1).run + 30);
});

test("After a race there are easy weeks that grow, with days off first", () => {
  for (const [disciplineId, count, off] of [["run_5k", 1, 1], ["run_10k", 1, 2], ["run_half", 2, 3], ["run_marathon", 3, 5]])
    for (const runDays of [[2, 4, 0], [2, 3, 4, 6, 0], [1, 2, 3, 4, 5, 6, 0]]) {
      const eventDate = addDaysStr(START, 18 * 7 - 1);
      const { plan, weeks, after } = make({ disciplineId, runDays, totalWeeks: 18, eventDate });
      const name = `${disciplineId} ${runDays}`;
      const most = Math.max(...weeks.map((w) => w.run));
      const each = Array.from({ length: count }, (_, i) => after.filter((s) => Math.ceil(daysBetween(eventDate, s.day) / 7) === i + 1));
      assert.equal(each.flat().length, after.length, name);
      assert.equal(easyAfter(plan.config), addDaysStr(eventDate, count * 7));
      const minutes = each.map((list) => list.reduce((n, s) => n + partsOf(s.workout).minutes, 0));
      assert.ok(minutes[0] > 0 && minutes.at(-1) <= most * 0.65 && minutes.every((m, i) => !i || m > minutes[i - 1]), `${name}: ${minutes} after ${most}`);
      assert.ok(after.every((s) => daysBetween(eventDate, s.day) > off && runDays.includes(new Date(s.day + "T12:00:00").getDay())), name);
      assert.ok(after.every((s) => !sportWorkout(s.workout).isHard && partsOf(s.workout).minutes <= 60 && s.weekRole === "Deload" && s.week > 18), name);
      assert.deepEqual(after.map((s) => partsOf(s.workout).kind), after.map((_, i) => (i < after.length - 1 ? "easy" : "strides")), name);
      assert.equal(new Set(after.map((s) => s.day)).size, after.length, name);
      // The plan shows them below the race, not as one of its weeks.
      const shown = withSports(planWeeks({ config: plan.config, phases: plan.phases, dayMeta: plan.dayMeta }, plan.planMap, library), START, calendarOf(planSports(plan), paces, START));
      assert.equal(shown.length, 18);
      assert.equal(shown.at(-1).after.length, after.length, name);
      assert.ok(shown.flatMap((w) => w.days).every((d) => d.date <= eventDate), name);
    }
  // They are the same if the plan is edited in the last week, but for the steps of five minutes.
  const of = ({ after }) => after.map((s) => partsOf(s.workout).minutes);
  for (const disciplineId of GOALS) {
    const whole = make({ disciplineId, totalWeeks: 18, eventDate: addDaysStr(START, 125), minutes: 260, longest: 90 });
    const most = Math.max(...whole.weeks.map((w) => w.run));
    const late = make({ ...whole.plan.config, from: addDaysStr(START, 119), now: { ride: 0, run: { minutes: most * 0.7, most, longest: 120 } } });
    assert.equal(of(late).length, of(whole).length, disciplineId);
    assert.ok(of(late).every((m, i) => Math.abs(m - of(whole)[i]) <= 5), `${disciplineId}: ${of(late)}, not ${of(whole)}`);
  }
  assert.equal(make().after.length, 0); // Without a race
  assert.equal(easyAfter({ disciplineId: "gran_fondo", eventDate: START }), "");
});

test("The next plan keeps the easy weeks after the race, and the runner's level", () => {
  const until = addDaysStr(START, 13);
  const [normal, rested] = ["", until].map((easyUntil) => make({ disciplineId: "run_10k", minutes: 260, longest: 80, easyUntil }));
  assert.ok(normal.weeks.slice(0, 2).some((w) => w.runs.some((r) => r.hard)));
  assert.ok(rested.sessions.filter((s) => s.day <= until).every((s) => partsOf(s.workout).kind === "easy" && partsOf(s.workout).minutes <= 60));
  const later = (made) => made.sessions.filter((s) => s.day > until).map((s) => s.workout);
  assert.deepEqual(later(rested), later(normal));
  // The quiet weeks say little about the runner.
  assert.deepEqual([0, 1, 2].map((level) => levelFor(level, "run_marathon", "run_marathon")), [0, 1, 2]);
  assert.deepEqual([levelFor(2, "run_marathon", "run_5k"), levelFor(1, "run_5k", "run_marathon"), levelFor(0, "run_5k", "run_10k")], [2, 0, 0]);
  // Until the next plan starts, the easy runs after the race stay.
  const session = (day, phase) => ({ [day]: { day, workout: "run.easy.30", phase } });
  const old = { ...session("2027-01-12", AFTERWARDS), ...session("2027-01-14", "Base"), ...session("2027-01-19", AFTERWARDS) };
  assert.deepEqual(Object.keys(replaceSessions(old, {}, "2027-01-11", "2027-01-18")), ["2027-01-12"]);
  assert.deepEqual(Object.keys(replaceSessions(old, {}, "2027-01-11")), []);
});

test("The hard runs of a week stay the same when the plan is edited in the middle", () => {
  for (const disciplineId of GOALS)
    for (const eventDate of ["", addDaysStr(START, 16 * 7 - 1)]) {
      const whole = make({ disciplineId, totalWeeks: 16, eventDate, minutes: 250, longest: 90 });
      for (const week of [4, 8, 11]) {
        const from = addDaysStr(START, week * 7);
        const done = whole.weeks.slice(0, week);
        const { weeks } = make({ ...whole.plan.config, from, minutes: done.at(-1).run, longest: Math.max(...done.map((w) => w.long)) });
        const kinds = (list) => list.map((w) => w.runs.filter((r) => r.hard).map((r) => `${r.dow} ${r.kind}`).join());
        assert.deepEqual(kinds(weeks), kinds(whole.weeks.slice(week)), `${disciplineId} ${eventDate} from week ${week + 1}`);
      }
    }
});

test("A small week has a hard run too", () => {
  for (const disciplineId of GOALS) {
    const { weeks } = make({ disciplineId, minutes: 95, longest: 35, runDays: [2, 4, 0], dayMinutes: {}, totalWeeks: 12 });
    for (const week of weeks.filter((w) => w.weekRole === "Build" && w.phase !== "Base"))
      assert.ok(week.runs.some((r) => r.hard), `${disciplineId} week ${week.week}: ${week.runs.map((r) => r.id)}`);
  }
});

test("The taper has a part of the biggest week, and the longest run is two or three weeks before a long race", () => {
  for (const [disciplineId, totalWeeks, parts] of [["run_5k", 8, [0.6]], ["run_10k", 10, [0.6]], ["run_half", 12, [0.75, 0.5]], ["run_marathon", 18, [0.8, 0.6, 0.4]]]) {
    const { plan, weeks } = make({ disciplineId, totalWeeks, minutes: 205, longest: 70, eventDate: addDaysStr(START, totalWeeks * 7 - 1) });
    assert.equal(plan.phases.taper, parts.length);
    const before = weeks.at(-1 - parts.length);
    assert.equal(before.run, Math.max(...weeks.map((w) => w.run)), disciplineId);
    assert.equal(before.long, Math.max(...weeks.map((w) => w.long)), disciplineId);
    // The last week also has the race.
    parts.slice(0, -1).forEach((part, i) => assert.ok(Math.abs(weeks.at(i - parts.length).run / before.run - part) < 0.05, `${disciplineId} ${weeks.at(i - parts.length).run} of ${before.run}`));
    assert.ok(weeks.at(-1).run < before.run * parts.at(-1));
  }
  // A race on one of the first days of a week has a longer taper.
  assert.equal(make({ disciplineId: "run_10k", eventDate: addDaysStr(START, 71) }).plan.phases.taper, 2);
});

test("A plan needs no bike, and the bike gets the time of the shorter long run", () => {
  const without = make({ dayMinutes: {}, runDays: [2, 3, 4, 6, 0] });
  assert.deepEqual(without.plan.planMap, {});
  assert.ok(without.sessions.length > 40);
  assert.ok(without.weeks.every((w) => w.totalMin === 0));
  const { weeks } = make({ dayMinutes: { 1: 60, 5: 90 } });
  const ride = (role) => weeks.filter((w) => w.weekRole === role).map((w) => w.totalMin);
  assert.ok(Math.min(...ride("Deload")) > Math.max(...ride("Build")), JSON.stringify([ride("Deload"), ride("Build")]));
  // The runs are the same.
  assert.deepEqual(without.sessions.map((s) => [s.day, s.workout]), make().sessions.map((s) => [s.day, s.workout]));
});

test("A runner can have up to 10 hours a week, and the bike on every day", () => {
  const every = { 0: 45, 1: 45, 2: 45, 3: 45, 4: 45, 5: 45, 6: 45 };
  const most = ({ weeks }) => Math.max(...weeks.map((w) => w.run));
  for (const disciplineId of GOALS)
    for (const mastersMode of [false, true])
      for (const runHours of [8, 10]) {
        const made = make({ disciplineId, mastersMode, runHours, minutes: 300, longest: 100, totalWeeks: 20, runDays: [1, 2, 3, 4, 6, 0], dayMinutes: every });
        const name = `${disciplineId} ${runHours} ${mastersMode}`;
        assert.ok(Math.abs(most(made) - runHours * 60) <= 15, `${name}: ${most(made)}`);
        for (const [i, week] of made.weeks.entries()) {
          assert.equal(week.days.filter((d) => d.ride).length, 7, name);
          assert.ok(week.runs.length === 6 && week.runs.every((r) => r.minutes <= 160), name);
          // No easy run gets very long.
          assert.ok(week.runs.every((r) => r.minutes <= 95 || r.mediumLong || r.dow === made.plan.sports.longRun), `${name}: ${week.runs.map((r) => r.id)}`);
          assert.ok(week.runs.filter((r) => r.hard).reduce((n, r) => n + fastOf(r), 0) <= week.run * 0.21 + 1, name);
          if (i && week.weekRole === "Build") assert.ok(week.run <= Math.max(...made.weeks.slice(0, i).map((w) => w.run)) + 55, `${name} week ${week.week}: ${week.run}`);
        }
      }
  // The days say how much there's room for, and what the wish needs.
  const few = make({ disciplineId: "run_10k", runHours: 10, minutes: 300, longest: 100, totalWeeks: 20, runDays: [2, 4, 6, 0] });
  assert.equal(few.plan.sports.needs, 6);
  assert.ok(most(few) > 390 && most(few) <= 420, most(few));
  assert.equal(make().plan.sports.needs, 0);
  // Not more than 10 hours, but somebody who runs more keeps it.
  const of = (runHours, minutes) => most(make({ disciplineId: "run_marathon", runHours, minutes, longest: 150, totalWeeks: 20, runDays: [1, 2, 3, 4, 6, 0] }));
  assert.ok(of(20, 300) <= 600 && of(undefined, 540) >= 520, `${of(20, 300)} ${of(undefined, 540)}`);
  // Next to a goal on the bike, there is less.
  assert.ok(most(make({ disciplineId: "gran_fondo", runHours: 10, dayMinutes: { 5: 60, 6: 120 } })) <= 240);
});

test("The bike gets longer in easy weeks, first on days without a run", () => {
  assert.deepEqual(longerRides({ 1: 60, 2: 45, 5: 60 }, 200, [2]), { 1: 75, 2: 45, 5: 75 });
  assert.deepEqual(longerRides({ 2: 45, 5: 90 }, 170, [2]), { 2: 75, 5: 90 });
  assert.deepEqual(longerRides({ 2: 90 }, 200, [2]), { 2: 90 });
  assert.deepEqual(longerRides({}, 30, []), {});
});

test("The long run is on the runner's day", () => {
  const dayOf = (longRunDay, runDays) => make({ longRunDay, runDays }).plan.sports.longRun;
  assert.equal(dayOf(undefined, [2, 4, 6]), 6);
  for (const day of [2, 3, 0]) assert.equal(dayOf(day, [2, 3, 4, 6, 0]), day);
  assert.equal(dayOf(0, [1, 2, 3, 4, 5, 6, 0]), 0);
  assert.equal(dayOf(5, [2, 4, 6]), 6); // Not a day to run any more
});

test("An edited plan keeps the level that it began with", () => {
  const now = { ride: 60, run: { minutes: 150, longest: 60, most: 260 } };
  const begun = make({ disciplineId: "run_10k", minutes: 150, longest: 50, totalWeeks: 12 });
  assert.equal(begun.plan.config.runLevel, 1);
  const { plan, weeks } = make({ ...begun.plan.config, now: { ...now, run: { ...now.run, minutes: 200 } }, from: addDaysStr(START, 42) });
  assert.equal(plan.sports.level, 1);
  assert.equal(plan.sports.hardRuns.length, 1);
  assert.equal(weeks.length, 6);
  assert.equal(make({ disciplineId: "run_10k", minutes: 200 }).plan.sports.level, 2);
});

test("Too little time for a race is said", () => {
  const warning = (more) => runWarning({ disciplineId: more.disciplineId, sports: make(more).plan.sports });
  assert.match(warning({ disciplineId: "run_marathon", minutes: 60, longest: 25, totalWeeks: 12 }), /later event or a shorter distance/);
  assert.equal(warning({ disciplineId: "run_5k", minutes: 0, longest: 0, totalWeeks: 6 }), "");
  assert.equal(warning({ disciplineId: "run_marathon", minutes: 120, longest: 45, runDays: [2, 4, 5, 0], totalWeeks: 20 }), "");
  assert.match(warning({ disciplineId: "run_marathon", minutes: 0, longest: 0, runDays: [2, 4, 5, 0], totalWeeks: 12 }), /safer/);
  assert.equal(warning({ disciplineId: "run_5k", minutes: 0, longest: 0, totalWeeks: 12, runDays: [2, 4, 0] }), "");
  assert.equal(warning({ disciplineId: "run_half", minutes: 120, longest: 50 , runDays: [2, 4, 5, 0] }), "");
});

test("The usual length is enough for a new runner, and from nothing it is for a 5K", () => {
  const starts = { run_5k: [0, 0], run_10k: [75, 30], run_half: [120, 48], run_marathon: [165, 65] };
  for (const disciplineId of GOALS) {
    const [minutes, longest] = starts[disciplineId];
    const { plan } = make({ disciplineId, minutes, longest, runDays: [2, 4, 5, 0], totalWeeks: usualWeeks(disciplineId) });
    assert.equal(plan.sports.level, 0);
    assert.equal(runWarning({ disciplineId, sports: plan.sports }), "", disciplineId);
  }
  assert.equal(usualWeeks("gran_fondo"), undefined);
});

test("Two hard runs need four runs, the second is smaller, and only who runs a lot has a sixth run", () => {
  const of = (runDays, more) => make({ disciplineId: "run_10k", minutes: 240, longest: 80, runDays, dayMinutes: {}, ...more });
  assert.equal(of([2, 4, 0]).plan.sports.hardRuns.length, 1);
  assert.equal(of([2, 4, 6, 0]).plan.sports.hardRuns.length, 2);
  const { plan, weeks } = of([1, 2, 3, 4, 6, 0]);
  assert.equal(plan.sports.hardRuns.length, 2);
  assert.equal(plan.sports.run.length, 5);
  for (const week of weeks.filter((w) => w.phase === "Specialty" && w.weekRole === "Build")) {
    const [first, second] = week.runs.filter((r) => r.hard);
    assert.ok(second.reps * second.size < first.reps * first.size, `${first.id} ${second.id}`);
  }
  assert.equal(of([1, 2, 3, 4, 6, 0], { minutes: 360 }).plan.sports.run.length, 6);
});

test("A medium-long run goes with the long one if the days allow it", () => {
  const of = (more) => make({ minutes: 180, longest: 65, eventDate: addDaysStr(START, 83), ...more });
  const days = ({ weeks }) => [...new Set(weeks.flatMap((w) => w.runs.filter((r) => r.mediumLong).map((r) => r.dow)))];
  const regular = of();
  assert.equal(regular.plan.sports.longRun, 6);
  assert.deepEqual(days(regular), [0]);
  // In every training week near the race, more than half as long as the long run, and the
  // other easy runs are shorter for it
  for (const week of regular.weeks.filter((w) => w.phase === "Specialty" && w.weekRole === "Build")) {
    const { minutes } = week.runs.find((r) => r.mediumLong);
    assert.ok(minutes > week.long / 2 && week.runs.every((r) => r.hard || r.mediumLong || r.minutes === week.long || r.minutes < minutes), JSON.stringify(week.runs.map((r) => r.id)));
  }
  // The time of the week is what it was to be, but for the steps of five minutes.
  regular.weeks.slice(0, -1).forEach((w, i) => assert.ok(Math.abs(w.run - regular.plan.sports.weeks[i].run) < 10, `week ${w.week}: ${w.run}`));
  // Before the long run, if that is on Sunday
  assert.deepEqual(days(of({ longRunDay: 0 })), [6]);
  // Not with three runs, not without a day beside the long run, and not for a 5K
  assert.deepEqual(days(of({ runDays: [2, 6, 0] })), []);
  assert.deepEqual(days(of({ runDays: [1, 2, 4, 6] })), []);
  assert.deepEqual(days(of({ disciplineId: "run_5k", minutes: 330, longest: 110 })), []);
});

test("The name of a medium-long run is only in the calendar, and older apps have an easy run", () => {
  const { sessions } = make({ minutes: 180, longest: 65 });
  const s = sessions.find((s) => s.mediumLong);
  assert.match(s.workout, /^run\.easy\.\d+$/);
  const nameOf = (more) => calendarOf({ a: { ...s, ...more } }, paces, START)[s.day][0].workout.name;
  assert.equal(nameOf(), "Medium-long run");
  assert.equal(nameOf({ mediumLong: undefined }), sportWorkout(s.workout).name);
  assert.equal(nameOf({ workout: "run.strides.45.4" }), sportWorkout("run.strides.45.4").name);
  // A shorter one after an illness
  assert.equal(nameOf({ workout: "run.easy.25", wasId: s.workout }), sportWorkout(s.workout).name);
});

test("Strides are on the day after the long run if there's no other day", () => {
  const { weeks } = make({ disciplineId: "run_5k", runDays: [6, 0], minutes: 60, longest: 30 });
  assert.ok(weeks.slice(0, -1).every((w) => w.runs.length === 2 && w.runs.some((r) => ["strides", "hills"].includes(r.kind))));
});

test("A race gives every pace, as in the published tables", () => {
  const near = (found, wanted, off = 1) => assert.ok(Math.abs(found - wanted) <= off, `${found}, not ${wanted}`);
  const of = (runPace, kind) => {
    const [seconds, minutes] = paceText(runPace, sportWorkout(`run.${kind}`, { runPace }).main.pace).split(":").reverse();
    return minutes * 60 + +seconds;
  };
  // 5K in 20:00: 4:32 for the marathon, 4:16 at threshold and 3:55 for intervals
  const five = thresholdOf("5k", 1200);
  near(five, 256);
  near(of(five, "marathon.120.4x15"), 272);
  near(of(five, "threshold.50.4x5"), 256);
  near(of(five, "fast.35.4x2"), 235);
  // A score of 51: 4:27, 4:11 and 3:51, for a 5K of 19:36
  const better = thresholdOf("5k", 1176);
  near(of(better, "marathon.120.4x15"), 267);
  near(better, 251);
  near(of(better, "fast.35.4x2"), 231);
  // A score of 50: a 5K in 19:57, a 10K in 41:21 and a marathon in 3:10:49
  const fifty = thresholdOf("5k", 1197);
  for (const [race, time] of [["10k", 2481], ["marathon", 11449]]) near(raceTime(race, fifty) / time, 1, 0.001);
  // Easy is wide, and slower than the rest.
  assert.equal(runPaces({ runPace: five })[0][1], "5:05–5:35");
  assert.deepEqual(runPaces({ runPace: five, imperial: true }).map(([name]) => name), ["Easy", "Marathon", "Threshold", "Intervals"]);
});

test("The order of the paces is the same for slow and fast runners", () => {
  for (const runPace of [180, 240, 300, 360, 420, 500]) {
    const shares = ["easy.40", "steady.60.3x10", "marathon.120.4x15", "half.90.3x8", "ten.50.5x5", "five.40.4x3"]
      .map((id) => sportWorkout("run." + id, { runPace }).main.pace);
    assert.deepEqual(shares, [...shares].sort((a, b) => a - b), runPace + ": " + shares);
    assert.ok(shares[0] > 0.78 && shares[0] < 0.82 && sportWorkout("run.fast.35.4x2", { runPace }).main.pace < 1.1);
  }
});

test("A race time can be typed in short, and comes back to the second", () => {
  const read = (race, typed) => {
    const pace = readRace(race, typed);
    return pace && timeText(raceTime(race, pace));
  };
  for (const typed of ["22:15", "2215", "22.15", " 22 15 "]) assert.equal(read("5k", typed), "22:15", typed);
  for (const typed of ["1:45:00", "1:45", "145", "14500"]) assert.equal(read("half", typed), "1:45:00", typed);
  assert.deepEqual([read("10k", "45"), read("marathon", "4"), read("marathon", "3:30:15")], ["45:00", "4:00:00", "3:30:15"]);
  for (const typed of ["", "0", "abc", "5:00", "20:75", "1:2:3:4", "-20", "99:99:99"]) assert.equal(read("5k", typed), null, typed);
  for (let seconds = 3900; seconds < 20000; seconds += 7) assert.equal(Math.round(raceTime("half", thresholdOf("half", seconds) ?? 0)), seconds);
});

test("The paces of the races follow from the pace at threshold", () => {
  const pace = (id) => sportWorkout(id, paces).steps.find((s) => s.set).pace; // Of the speed at threshold
  const [five, ten, half, marathon] = ["run.five.40.4x3", "run.ten.50.5x5", "run.half.90.3x8", "run.marathon.120.4x15"].map(pace);
  assert.ok(five > ten && ten > 1 && 1 > half && half > marathon, JSON.stringify([five, ten, half, marathon]));
  assert.equal(isRunning("tri_half") || isRunning("gran_fondo"), false);
  assert.deepEqual(["run_5k", "tri_half", "gran_fondo", undefined].map(sportOfGoal), ["run", "tri", "ride", "ride"]);
});

/** A plan without any ride, as the app keeps it */
function runOnly(more) {
  const { plan } = make({ dayMinutes: {}, ...more });
  const sessions = planSports(plan, { longest: 70, paces });
  const { planMap: plans, config, phases, dayMeta, levels, createdAt } = plan;
  return { plans, planMeta: { config, phases, dayMeta, levels, createdAt }, sessions, library, experience: "intermediate" };
}

test("The weeks of a plan without rides have their phases and their time", () => {
  const { plans, planMeta, sessions } = runOnly();
  const weeks = withSports(planWeeks(planMeta, plans, library), START, calendarOf(sessions, paces, START));
  assert.deepEqual([...new Set(weeks.map((w) => w.phase))], ["Base", "Build", "Specialty", "Taper"]);
  assert.ok(weeks.some((w) => w.weekRole === "Deload"));
  assert.ok(weeks.every((w) => w.minutes.run > 0 && w.totalTss > 0 && w.totalMin === 0));
});

test("Time off moves a plan without rides, and a break is noticed", () => {
  const plan = runOnly();
  const [from, to] = [addDaysStr(START, 14), addDaysStr(START, 27)];
  const off = takeTimeOff({ ...plan, from, to });
  assert.equal(off.weeks, 2);
  assert.equal(off.planMeta.config.totalWeeks, 14);
  assert.equal(off.ends, addDaysStr(START, 14 * 7 - 1));
  const paused = pauseSessions(plan.sessions, undefined, off.planMeta.timeOff);
  assert.ok(Object.values(paused).every((s) => s.paused || s.day < from || s.day > to));
  // The first week back is easy.
  const count = pausedCount(plan.sessions, undefined, off.planMeta.timeOff);
  assert.equal(count.dropped, 0);
  assert.ok(count.eased >= 4, JSON.stringify(count));
  const back = withoutTimeOff(off.plans, off.planMeta);
  assert.deepEqual(pauseSessions(paused, off.planMeta.timeOff, back.planMeta.timeOff), plan.sessions);
  // An event doesn't wait: the runs of these weeks are gone.
  const race = runOnly({ eventDate: addDaysStr(START, 83) });
  const held = takeTimeOff({ ...race, from, to });
  assert.equal(held.weeks, 0);
  assert.equal(pausedCount(race.sessions, undefined, held.planMeta.timeOff).dropped, Object.values(race.sessions).filter((s) => s.day >= from && s.day <= to).length);

  // The days off after a race are no break.
  const last = addDaysStr(START, 81);
  for (const n of [85, 92, 100])
    assert.equal(daysAway({ ...race, lastRide: last, today: addDaysStr(START, n), others: Object.values(race.sessions).map((s) => s.day) }), null);

  // Nothing was done for two weeks.
  const today = addDaysStr(START, 28);
  const others = Object.values(plan.sessions).map((s) => s.day);
  assert.equal(daysAway({ ...plan, lastRide: addDaysStr(START, 13), today }), null); // Without the runs, nobody would know.
  const away = daysAway({ ...plan, lastRide: addDaysStr(START, 13), today, others });
  assert.deepEqual([away.from, away.to], [from, to]);
  assert.equal(comeBack({ ...plan, ...away, levels: {}, today }).weeks, 2);
});

test("The next run is the first one after today that isn't done", () => {
  const { sessions } = runOnly();
  const days = () => calendarOf(sessions, paces, START);
  const first = nextSession(days(), START);
  assert.equal(first.day, addDaysStr(START, 1));
  sessions[first.id].done = true;
  assert.equal(nextSession(days(), START).day, addDaysStr(START, 2));
  assert.equal(nextSession(days(), addDaysStr(START, 200)), undefined);
});

test("A run that another device found counts once in what somebody runs now", () => {
  const sessions = {
    hand: { day: "2027-01-05", workout: "run.easy.40", done: true },
    found: { day: "2027-01-06", workout: "run.easy.40", by: "i1 i2", on: "2027-01-07", seconds: 2500 },
    known: { day: "2027-01-08", workout: "run.easy.40", by: "i3", seconds: 2400 },
    open: { day: "2027-01-09", workout: "run.easy.40" },
  };
  const list = onlyHere(sessions, paces, [{ id: "i3", day: "2027-01-08" }]);
  assert.deepEqual(list.map((a) => [a.day, a.type, a.seconds]), [["2027-01-05", "Run", 2400], ["2027-01-07", "Run", 2500]]);
});
