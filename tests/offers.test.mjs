import assert from "node:assert/strict";
import test from "node:test";
import { addOwn, MINUTES_TODAY, offerId, offersOf, otherLength, RUNS_TODAY } from "../offers.mjs";
import { calendarOf, matchSessions } from "../sessions.mjs";
import { partsOf, replaceSessions, sportWorkout } from "../sports.mjs";

const paces = { runPace: 300, swimPace: 110 };

test("the Library has every kind at every length, with at least two sets", () => {
  for (const sport of ["run", "swim"])
    for (const minutes of [0, 90, 300, 600])
      for (const first of offersOf(sport, { recent: { minutes, longest: minutes / 3 }, paces })) {
        for (const way of [-1, 1])
          for (let id = first; id; id = otherLength(id, way, { recent: { minutes }, paces })) {
            const w = sportWorkout(id, paces);
            assert.ok(w, `${first}: ${id}`);
            assert.equal(partsOf(id).minutes % 5, 0);
            assert.ok(Math.abs(w.durationMin - partsOf(id).minutes) < 7, `${id} has ${w.durationMin} min`);
            if (!/\.(easy|long)\./.test(id)) assert.ok(w.steps.filter((s) => s.set).length >= 2, id);
            assert.ok(w.steps.every((s) => s.sec > 0));
          }
      }
});

test("the Library goes from easy to hard", () => {
  const hard = offersOf("run", { paces }).slice(4).map((id) => sportWorkout(id, paces).main.effort);
  assert.deepEqual(hard, [...hard].sort((a, b) => a - b));
});

test("an easy run fits the runner", () => {
  const easy = (longest) => partsOf(offerId("run", "easy", { recent: longest && { minutes: 100, longest } })).minutes;
  assert.deepEqual([undefined, 20, 60, 90, 180].map(easy), [45, 30, 35, 55, 60]);
  assert.equal(offerId("run", "long", { recent: { minutes: 300, longest: 118 } }), "run.long.120");
  // Each choice of Today is a workout, and the longer ones don't get longer than chosen.
  for (const [kind] of RUNS_TODAY) for (const minutes of MINUTES_TODAY) assert.ok(sportWorkout(offerId("run", kind, { minutes })));
});

test("more running has more sets", () => {
  const sets = (minutes) => partsOf(offerId("run", "threshold", { minutes: 60, recent: { minutes, longest: 60 } })).reps;
  assert.ok(sets(400) > sets(0));
});

test("one that was chosen takes the place of the one before, and never of one that is done", () => {
  const first = addOwn({}, "2027-01-04", "run.easy.45", 1);
  const second = addOwn(first.sessions, "2027-01-04", "run.threshold.45.3x5", 2);
  assert.deepEqual(Object.values(second.sessions).map((s) => s.workout), ["run.threshold.45.3x5"]);
  const swim = addOwn(second.sessions, "2027-01-04", "swim.easy.30.10x100", 3);
  assert.equal(Object.keys(swim.sessions).length, 2);
  const done = { [first.id]: { ...first.sessions[first.id], done: true } };
  assert.equal(Object.keys(addOwn(done, "2027-01-04", "run.easy.30", 4).sessions).length, 2);
});

test("it is matched like a planned one, and a new plan leaves it unless it has the day", () => {
  const { id, sessions } = addOwn({}, "2027-01-04", "run.easy.45", 1);
  const activity = { id: "i1", day: "2027-01-04", start: "2027-01-04T08:00:00Z", type: "Run", seconds: 2600, meters: 8000 };
  const found = matchSessions(sessions, [activity], { from: "2027-01-01", today: "2027-01-04" });
  assert.equal(found[id].by, "i1");
  assert.equal(calendarOf(found, paces, "2027-01-04")["2027-01-04"][0].state, "done");

  const plan = (day) => ({ p1: { day, workout: "run.long.60", plan: 9e11, week: 1 } });
  assert.deepEqual(Object.keys(replaceSessions(sessions, plan("2027-01-05"), "2027-01-02")).sort(), [id, "p1"].sort());
  assert.deepEqual(Object.keys(replaceSessions(sessions, plan("2027-01-04"), "2027-01-02")), ["p1"]);
});
