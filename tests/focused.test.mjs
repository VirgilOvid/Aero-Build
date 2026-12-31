// Aero's own workouts (focused.mjs), and what the app does with them.
import assert from "node:assert/strict";
import test from "node:test";
import { MOST_WORK, reserve, RESERVE_FLOOR, withinLoad } from "../dose.mjs";
import { adaptPlan, applyChanges } from "../adapt.mjs";
import { BUILTIN } from "../builtin.mjs";
import { listed } from "../filters.mjs";
import { FOCUSED, ROWS } from "../focused.mjs";
import { byLevel, kindOf, lowestFirst, PROGRESS } from "../levels.mjs";
import { addDaysStr, DISCIPLINES, generateTrainingPlan } from "../planner.mjs";
import { alternatesFor, alternativesFor, copyOf, isTest, libraryId, parseQuery, recommend, searchLibrary, trainNow } from "../search.mjs";
import { takeTimeOff } from "../timeoff.mjs";
import { findWorkout, fitWorkout, libraryOf, stepLength, workout } from "../training.mjs";

const library = FOCUSED.map(workout);
const others = BUILTIN.map(workout);
const both = libraryOf([...library], others);
const named = (name) => library.find((w) => w.name === name);
const LABELS = {
  recovery: /^Recovery/, endurance: /^Endurance/, tempo: /^Tempo/, sweet: /^Sweet Spot/,
  threshold: /^(Threshold|Over-unders)/, vo2: /^VO₂ max/, anaerobic: /^Anaerobic/, sprint: /^Sprint/,
};

test("every workout is different, and trains the kind that it says", () => {
  assert.equal(library.length, 256);
  for (const of of [(w) => w.id, (w) => w.name, copyOf]) assert.equal(new Set(library.map(of)).size, library.length);
  for (const w of library) {
    assert.match(w.id, /^aero-[a-z0-9-]+$/);
    assert.equal(kindOf(w), ROWS.get(w.id).kind, w.name);
    assert.match(w.brief, LABELS[kindOf(w)], w.name);
    assert.ok(!isTest(w));
    // Nothing gets lost in a file or an account.
    assert.deepEqual(JSON.parse(JSON.stringify(w)).intervals.length, w.intervals.length);
  }
});

test("every kind has workouts from easy to very hard", () => {
  for (const kind of Object.keys(PROGRESS)) {
    const levels = library.filter((w) => kindOf(w) === kind).map((w) => w.level).sort((a, b) => a - b);
    assert.ok(levels[0] <= 3.1, `${kind} starts at level ${levels[0]}`);
    assert.ok(levels.at(-1) >= 8.5, `${kind} ends at level ${levels.at(-1)}`);
    for (let i = 1; i < levels.length; i++)
      assert.ok(levels[i] - levels[i - 1] <= (levels[i] < 7 ? 1 : 1.5), `${kind} from level ${levels[i - 1]} to ${levels[i]}`);
  }
});

test("every length fits to the second and rebuilt efforts respect their zone and load", () => {
  for (const w of library)
    for (let minutes = w.least; minutes <= w.longest; minutes += 15) {
      const ride = fitWorkout(w, minutes);
      const name = `${w.name} for ${minutes} min`;
      assert.equal(ride.durationSec, minutes * 60, name);
      assert.ok(ride.intervals.every((b) => b.durationSec > 0 && b.durationSec % 1 === 0), name);
      assert.equal(kindOf(ride), kindOf(w), name);
      const kind = kindOf(w);
      assert.match(ride.brief, LABELS[kind], name);
      assert.equal(ride.name, w.name, name);
      if (PROGRESS[kind] && ride !== w) {
        assert.ok(ride.intervals.every((b) => b.phase), name);
        assert.ok(withinLoad(ride.intervals, kind), name);
        assert.ok(reserve(ride.intervals) >= RESERVE_FLOOR, name);
        const core = ride.intervals.filter((b) => b.phase === "work").reduce((s, b) => s + b.durationSec, 0);
        assert.ok(core > 0 && core <= MOST_WORK.experienced[kind] * 60, name);
      }
    }
  const orion = named("Orion");
  assert.equal(fitWorkout(orion, orion.least - 1), orion);
  // From a ride that has another length already.
  assert.deepEqual(fitWorkout(fitWorkout(orion, 120), 60), fitWorkout(orion, 60));
  assert.equal(fitWorkout(orion, 75).id, orion.id + "~b1@75");
  assert.equal(libraryId(orion.id + "~b1@75"), orion.id);
});

test("the length goes in quarters of an hour", () => {
  let w = named("Orion");
  const seen = [w.durationMin];
  while ((w = stepLength(w, 1))) seen.push(w.durationMin);
  assert.deepEqual(seen.slice(0, 4), [45, 60, 75, 90]);
  assert.equal(seen.at(-1), 90);
  const odd = findWorkout(library, "aero-orion~b1@50");
  assert.equal(stepLength(odd, 1).durationMin, 60);
  assert.equal(stepLength(odd, -1).durationMin, 45);
  assert.equal(stepLength(named("Orion"), -1), null);
  assert.equal(stepLength(others[0], 1), null);
});

test("every workout can be found by its name", () => {
  for (const w of library) assert.ok(searchLibrary(library, parseQuery(w.name)).some((f) => f.id === w.id), w.name);
});

test("a search gives rides of the length that was asked for", () => {
  function check(minutes, text, filters) {
    const found = searchLibrary(library, parseQuery(text), filters);
    assert.ok(found.length > 10, text);
    for (const w of found.slice(0, 10)) assert.equal(w.durationMin, minutes, `${text}: ${w.name}`);
    // Only what needs more time is longer.
    for (const w of found)
      assert.ok(w.durationMin === minutes || w.least > minutes, `${text}: ${w.name}, ${w.durationMin} min`);
  }
  check(30, "30 min threshold");
  check(45, "50 min threshold");
  check(90, "90 min sweet spot");
  check(120, "2 hour endurance");
  check(105, "", { duration: { min: 105, max: 105, target: 105 } });
  const [best] = searchLibrary(library, parseQuery("over-unders"));
  assert.match(best.brief, /^Over-unders/);
});

test("suggestions and other rides like one have its length", () => {
  const ride = fitWorkout(named("Orion"), 75);
  const same = (w) => w.durationMin === 75 || (w.least > 75 && w.durationMin <= 90);
  for (const [kind, good] of [
    ["Similar", same],
    ["Easier", (w) => same(w) && w.level < ride.level],
    ["Harder", (w) => same(w) && w.level > ride.level],
    ["Shorter", (w) => w.durationMin < 75],
    ["Longer", (w) => w.durationMin > 75],
  ]) {
    const list = alternativesFor(library, ride, kind);
    assert.ok(list.length, kind);
    for (const w of list) {
      assert.ok(good(w), `${kind}: ${w.name}, ${w.durationMin} min`);
      assert.notEqual(libraryId(w.id), "aero-orion");
      assert.equal(kindOf(w), "threshold");
    }
  }
  const found = recommend(library, parseQuery("60 min threshold"), {});
  assert.equal(findWorkout(library, found.primaryId).durationMin, 60);
});

test("a plan takes its rides from the catalog in use, and all of them open", () => {
  for (const [i, { id }] of DISCIPLINES.filter((d) => d.group !== "Running").entries()) {
    const config = { startDate: "2027-01-04", totalWeeks: 12, disciplineId: id, dayMinutes: { 2: 45 + 15 * (i % 4), 4: 60, 6: 120 }, ftp: 220 };
    const plan = generateTrainingPlan(config, both);
    for (const { workout: w, date, dow, weekRole } of plan.weeks.flatMap((week) => week.days.map((day) => ({ ...day, weekRole: week.weekRole })))) {
      if (!w) continue;
      assert.match(w.id, /^aero-/);
      if (weekRole === "Taper") assert.ok(w.durationMin >= 30 && w.durationMin <= config.dayMinutes[dow], `${id} ${date}`);
      else if (dow === 6) assert.ok(w.durationMin >= 90 && w.durationMin <= 120, `${id} ${date}`); // It builds up.
      else assert.equal(w.durationMin, config.dayMinutes[dow], `${id} ${date}`);
      assert.deepEqual(findWorkout(both, plan.planMap[date]).intervals, w.intervals);
    }
    // Back on the other catalog, it still opens, and a new plan has none of them.
    const back = libraryOf([...others], library);
    const day = addDaysStr("2027-01-04", 1);
    assert.equal(findWorkout(back, plan.planMap[day])?.name, findWorkout(both, plan.planMap[day])?.name);
    const old = generateTrainingPlan(config, back);
    assert.ok(Object.values(old.planMap).every((ride) => !ride || !ride.startsWith("aero-")));
  }
});

test("a plan from the other catalog goes on, and its changes come from this one", () => {
  const config = { startDate: "2027-01-04", totalWeeks: 12, disciplineId: "gran_fondo", dayMinutes: { 1: 60, 3: 60, 5: 90 }, ftp: 220, experience: "intermediate" };
  const levels = { endurance: 3, tempo: 3, sweet: 3, threshold: 3, vo2: 3, anaerobic: 3, sprint: 3 };
  for (const [from, to, prefix] of [
    [libraryOf([...others], library), both, /^aero-/],
    [both, libraryOf([...others], library), /^w-/],
  ]) {
    const made = generateTrainingPlan(config, from, levels);
    const plan = { plans: made.planMap, planMeta: { config: made.config, phases: made.phases, dayMeta: made.dayMeta, createdAt: 1, levels, levelsFrom: {} } };
    const today = "2027-01-06";
    for (const by of [-1.5, 1.5]) {
      const now = Object.fromEntries(Object.entries(levels).map(([kind, level]) => [kind, level + by]));
      const change = adaptPlan({ ...plan, library: to, levels: now, today });
      assert.ok(change?.changes.length, `${prefix} ${by}`);
      for (const { from: before, to: after } of change.changes) {
        assert.match(after.id, prefix);
        assert.equal(after.durationMin, before.durationMin);
        assert.equal(kindOf(after), kindOf(before));
      }
      const next = applyChanges(plan.plans, plan.planMeta, change);
      for (const id of Object.values(next.plans)) assert.ok(!id || findWorkout(to, id), id);
    }
    const paused = takeTimeOff({ ...plan, library: to, experience: "intermediate", from: "2027-01-18", to: "2027-01-31", ill: true });
    for (const id of Object.values(paused.plans)) assert.ok(!id || findWorkout(to, id), id);
  }
});

test("rides and favorites of the other catalog are still found", () => {
  assert.equal(findWorkout(both, "w-z2-flush-45@60").durationMin, 60);
  assert.equal(findWorkout(both, "aero-orion@90").durationMin, 90);
  assert.ok(!findWorkout(both, "aero-nothing"));
  // Searches don't show them.
  assert.ok(searchLibrary(both, parseQuery("threshold")).every((w) => w.id.startsWith("aero-")));
  const long = fitWorkout(named("Orion"), 90);
  assert.deepEqual(listed([long, named("Vega")], { favorites: ["aero-orion"], onlyFavorites: true, ranges: {}, copyOf }), [long]);
});

test("the Library goes up in level", () => {
  const check = workout({ id: "check", name: "Check", isTrainerTest: true, blocks: [["Steady", 900, 60]] });
  const list = lowestFirst([check, ...library]);
  assert.equal(list.length, library.length + 1);
  assert.equal(list.at(-1).id, "check");
  const levels = list.slice(0, -1).map((w) => w.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
  assert.ok(levels[0] < 2 && levels.at(-1) > 9);
  // With a length, the rides of just that length go first.
  const row = (id, durationMin, level) => ({ id, durationMin, level });
  const near = [row("c", 60, 1), row("b", 45, 5), row("a", 45, 2)];
  assert.deepEqual(lowestFirst(near, 45).map((w) => w.id), ["a", "b", "c"]);
  assert.deepEqual(lowestFirst(near).map((w) => w.id), ["c", "a", "b"]);
});

test("the best match without a search is every kind at the rider's level", () => {
  const levels = { endurance: 4, tempo: 5, sweet: 5, threshold: 6, vo2: 3, anaerobic: 4, sprint: 2 };
  const check = workout({ id: "check", name: "Check", isTrainerTest: true, blocks: [["Steady", 900, 60]] });
  const list = byLevel([check, ...library], levels);
  assert.equal(list.length, library.length + 1);
  assert.equal(list.at(-1).id, "check");
  assert.equal(new Set(list.slice(0, 8).map(kindOf)).size, 8);
  for (const w of list.slice(1, 7)) assert.ok(Math.abs(w.level - levels[kindOf(w)]) <= 0.7, `${w.name} ${w.level}`);
});

test("the rides beside a planned one train the same, as long and about as hard", () => {
  for (const list of [library, others])
    for (const w of list) {
      for (const minutes of [w.durationMin, 90]) {
        const planned = fitWorkout(w, minutes);
        const found = alternatesFor(list, planned);
        assert.ok(found.length <= 2);
        if (isTest(planned)) assert.equal(found.length, 0);
        for (const other of found) {
          assert.notEqual(libraryId(other.id), libraryId(planned.id));
          assert.equal(kindOf(other), kindOf(planned), planned.name);
          assert.ok(Math.abs(other.durationMin - planned.durationMin) <= 5 && Math.abs(other.level - planned.level) <= 1);
          assert.equal(findWorkout(list, other.id)?.durationMin, other.durationMin);
        }
      }
    }
  assert.equal(alternatesFor(library, fitWorkout(named("Orion"), 60)).length, 2);
});

test("a day without a plan has an endurance, a steady and a punchy ride", () => {
  const levels = { endurance: 4, tempo: 4, sweet: 4, threshold: 4, vo2: 4, anaerobic: 4, sprint: 4 };
  const kinds = [["endurance"], ["tempo", "sweet"], ["vo2", "anaerobic"]];
  for (const list of [library, both, others]) {
    const seen = new Set();
    for (let i = 0; i < 14; i++) {
      const day = addDaysStr("2026-12-26", i);
      const rows = trainNow(list, { levels, day });
      assert.deepEqual(rows.map(([mood]) => mood), ["Endurance", "Steady", "Punchy"]);
      assert.deepEqual(trainNow(list, { levels, day }), rows, "the same all day");
      for (const [at, [, w]] of rows.entries()) {
        assert.ok(kinds[at].includes(kindOf(w)), w.name);
        assert.ok(Math.abs(w.durationMin - 60) <= 15 && Math.abs(w.level - 4) <= 1.5, `${w.name} ${w.durationMin} ${w.level}`);
        seen.add(w.id);
      }
    }
    if (list !== others) assert.ok(seen.size > 20, "they change");
  }
  // The suggestion of the day is one of them.
  const first = fitWorkout(named("Antares"), 60);
  assert.equal(trainNow(library, { levels, day: "2026-12-26", first })[1][1], first);
});
