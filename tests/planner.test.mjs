import test from "node:test";
import assert from "node:assert/strict";
import { workout, computeAerobicDecoupling, findWorkout, fitWorkout } from "../training.mjs";
import { BUILTIN } from "../builtin.mjs";
import {
  DISCIPLINES,
  addDaysStr,
  createRampTestWorkout,
  daysToPick,
  freeDay,
  goodLong,
  longWarning,
  startWarning,
  guessFtp,
  calculateRampTestResult,
  computeLocalLoadState,
  evaluateReadiness,
  hardWeek,
  defaultDayMinutes,
  defaultProgressionLevels,
  generateTrainingPlan,
  mergeSchedule,
  movePlanned,
  riderLevels,
  evaluatePostRideAdaptation,
} from "../planner.mjs";
import { FOCUSED as rows } from "../focused.mjs";
import { difficulty, intervalEffort, kindOf, STRONG } from "../levels.mjs";
import { styleOf, variants } from "../variety.mjs";
import { coachQuery, libraryId, recommend } from "../search.mjs";

const RIDING = DISCIPLINES.filter((d) => d.group !== "Running"); // The others are in running.test.mjs.
const library = BUILTIN.map(workout);
const FOCUSED = rows.map(workout);

test("Ramp Test calculates peak 1-minute MAP and 75% FTP accurately", () => {
  const ramp = createRampTestWorkout(200);
  assert.equal(ramp.isRampTest, true);
  // 5-min warmup @ 92W + 6 steps climbing to 320W peak minute
  const samples = [
    ...Array.from({ length: 300 }, (_, i) => [i * 1000, 92, 115, 88]),
    ...Array.from({ length: 120 }, (_, i) => [300000 + i * 1000, 240, 155, 90]),
    ...Array.from({ length: 60 }, (_, i) => [420000 + i * 1000, 320, 182, 92]),
  ];
  const res = calculateRampTestResult(samples, 0.75);
  assert.equal(res.mapWatts, 320);
  assert.equal(res.calculatedFtp, 240);
  assert.equal(res.peakHr, 182);
  assert.equal(res.sufficientData, true);
});

test("Plan Builder honors the start, the days, their limits and 0 consecutive key days", () => {
  const plan = generateTrainingPlan(
    {
      startDate: "2026-12-21", // Monday
      dayMinutes: { 2: 60, 3: 45, 4: 60, 6: 120, 0: 60 }, // Mon & Fri rest
      totalWeeks: 12,
      disciplineId: "gran_fondo",
      baseStyle: "general",
      experience: "intermediate",
      mastersMode: false,
      includeRampTest: true,
      ftp: 240,
      weightKg: 75,
    },
    library,
  );
  assert.equal(plan.weeks.length, 12);
  assert.ok(plan.phases.base > 0 && plan.phases.build > 0);
  const allDays = plan.weeks.flatMap((w) => w.days);
  assert.equal(allDays[0].date, "2026-12-21");
  // Rest days (Mon=1, Fri=5) have zero workouts, and every other day has one
  for (const d of allDays) assert.equal(!d.workout, d.dow === 1 || d.dow === 5);
  assert.deepEqual(plan.shape.long, [6]);
  assert.deepEqual(plan.shape.hard, [2, 4]);
  // The long ride builds up to its length, an easy week is like the one before, and the taper halves it.
  const saturdays = allDays.filter((d) => d.dow === 6).map((d) => d.workout.durationMin);
  assert.deepEqual(saturdays, [90, 105, 105, 105, 105, 120, 120, 120, 120, 120, 120, 60]);
  // Day 1 Ramp Test placed on first open riding day (Tue 2026-12-22)
  assert.equal(plan.planMap["2026-12-22"], "aero-ramp-test@60");
  // Zero consecutive key-stress rides across entire 12-week plan
  for (let i = 1; i < allDays.length; i++) {
    if (
      allDays[i - 1].workout?.isKeyStress &&
      allDays[i].workout?.isKeyStress
    ) {
      assert.fail(
        `Consecutive key rides on ${allDays[i - 1].date} and ${allDays[i].date}`,
      );
    }
  }
  // Week 4 is a Deload week with lower TSS than Week 3
  assert.equal(plan.weeks[3].weekRole, "Deload");
  assert.ok(plan.weeks[3].totalTss < plan.weeks[2].totalTss);
});

test("All 15 Training Plans.docx disciplines generate valid plans", () => {
  for (const disc of RIDING) {
    const plan = generateTrainingPlan(
      {
        startDate: "2027-01-04",
        dayMinutes: { 1: 60, 4: 60, 6: 90, 0: 90 },
        totalWeeks: 12,
        disciplineId: disc.id,
        ftp: 220,
        weightKg: 72,
      },
      library,
    );
    assert.ok(Object.keys(plan.planMap).length >= 30, disc.id);
  }
});

test("Offline normalized ATL/CTL ratio triggers YELLOW/RED on a hard-week spike", () => {
  const today = "2026-12-19";
  const logs = [];
  const d0 = new Date(today + "T12:00:00");
  // 50 days steady moderate training (45 TSS every other day)
  for (let off = -55; off <= -6; off += 2) {
    const d = new Date(d0);
    d.setDate(d.getDate() + off);
    const dk = [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
    logs.push({
      dateLabel: dk,
      start: d.getTime(),
      tss: 45,
      rpe: 5,
      ifVal: 0.72,
    });
  }
  const steady = computeLocalLoadState(logs, [], today, null);
  assert.equal(evaluateReadiness(steady, [], false).state, "GREEN");

  // Inject 5 consecutive hard 95-TSS days
  for (let off = -4; off <= 0; off++) {
    const d = new Date(d0);
    d.setDate(d.getDate() + off);
    const dk = [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
    logs.push({
      dateLabel: dk,
      start: d.getTime(),
      tss: 95,
      rpe: 8,
      ifVal: 0.92,
    });
  }
  const spiked = computeLocalLoadState(logs, [], today, null);
  assert.ok(spiked.loadRatio > 1.4, `Expected >1.4, got ${spiked.loadRatio}`);
  const ready = evaluateReadiness(spiked, logs.slice(-2), false);
  assert.ok(ready.state === "YELLOW" || ready.state === "RED");
});

test("A ride that was too hard says nothing about a rider who was ill or tired", () => {
  const w = library.find((x) => x.id === "w-ss-3x12");
  const profile = {
    ftp: 250,
    weightKg: 75,
    experience: "intermediate",
    ftpToMapRatio: 0.75,
    progressionLevels: { ...defaultProgressionLevels(250, 75), sweet: w.level },
    levelsFtp: 250,
  };

  // External cause (illness) freezes level and does NOT count toward FTP overestimate
  const ill = evaluatePostRideAdaptation(
    { seconds: 1200, rpe: 9, failureCauseCode: "illness", ergBailoutCount: 1 },
    w,
    profile,
  );
  assert.equal(ill.levelDelta, 0);
  assert.equal(ill.uncorroboratedHard, false);

  // A tired rider who takes it easier keeps the level, and it says nothing about FTP.
  for (const ride of [{ minIntensityPct: 90 }, { seconds: 600 }, { rpe: 9 }]) {
    const easier = evaluatePostRideAdaptation(
      { seconds: w.durationSec, rpe: 5, feeling: "tired", ...ride },
      w,
      profile,
    );
    assert.equal(easier.levelDelta, 0);
    assert.equal(easier.uncorroboratedHard, false);
  }
});

test("Aerobic decoupling computes positive Pa:Hr drift when HR rises at constant power", () => {
  const samples = [
    ...Array.from({ length: 400 }, (_, i) => [i * 1000, 180, 135, 88]),
    ...Array.from({ length: 400 }, (_, i) => [400000 + i * 1000, 180, 148, 88]),
  ];
  const drift = computeAerobicDecoupling(samples);
  assert.ok(drift > 8 && drift < 10, `Unexpected drift: ${drift}`);
});

test("Limits of each day, hard-day spacing and Masters cap across disciplines", () => {
  for (let i = 0; i < 140; i++) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => d === i % 7 || (i * 5 + d * 3) % 4 > 1);
    const dayMinutes = Object.fromEntries(days.map((d) => [d, 30 + 15 * ((i + d) % 15)]));
    const config = {
      startDate: "2027-01-04",
      dayMinutes,
      totalWeeks: 4 + (i % 24),
      disciplineId: RIDING[i % RIDING.length].id,
      baseStyle: ["general", "traditional", "polarized"][i % 3],
      mastersMode: !!(i % 3),
      includeRampTest: !!(i % 2),
    };
    const plan = generateTrainingPlan(config, library);
    const { long: [long], hard: hardDays, maxHard } = plan.shape;
    const total = Object.values(dayMinutes).reduce((n, m) => n + m);
    assert.equal(maxHard, config.mastersMode || days.length <= 4 || total <= 240 ? 2 : 3);
    if (days.length > 1) assert.equal(dayMinutes[long], Math.max(...Object.values(dayMinutes)));
    assert.ok(hardDays.length >= 1 && !hardDays.includes(long));
    const longEnough = days.some((d) => dayMinutes[d] >= 38);
    const ramps = Object.values(plan.planMap).filter((id) => id.startsWith("aero-ramp-test")).length;
    assert.equal(ramps, config.includeRampTest && longEnough ? 1 : 0);
    let hard = false;
    for (const week of plan.weeks) {
      assert.equal(week.days.length, 7);
      assert.ok(week.days.filter((d) => d.workout?.isKeyStress).length <= maxHard);
      for (const day of week.days) {
        assert.equal(!!day.workout, day.dow in dayMinutes);
        if (day.workout && week.weekRole !== "Taper" && (dayMinutes[day.dow] <= 90 || hardDays.includes(day.dow))) assert.equal(day.workout.durationMin, dayMinutes[day.dow]);
        else if (day.workout) assert.ok(day.workout.durationMin >= 30 && day.workout.durationMin <= dayMinutes[day.dow]);
        assert.ok(!(hard && day.workout?.isKeyStress));
        hard = !!day.workout?.isKeyStress;
      }
    }
  }
});

test("A plan by weekly time builds up to that time, and has long rides on the chosen days", () => {
  for (let i = 0; i < 140; i++) {
    const rideDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => d === i % 7 || (i * 5 + d * 3) % 4 > 1);
    const longRideDays = rideDays.filter((d) => (i + d) % 3 === 0);
    const n = rideDays.length;
    const weeklyHours = Math.min(n * 4, n / 2 + (i % 21) / 2);
    const config = { startDate: "2027-01-04", rideDays, longRideDays, weeklyHours, totalWeeks: 4 + (i % 24), disciplineId: RIDING[i % RIDING.length].id, mastersMode: !!(i % 3), includeRampTest: i % 4 === 0 };
    const plan = generateTrainingPlan(config, library);
    const about = JSON.stringify(config);
    const { long, hard, testFits } = plan.shape;
    if (n > 1) assert.deepEqual([...long].sort(), longRideDays, about);
    assert.ok(hard.length >= 1, about);
    assert.equal(Object.values(plan.planMap).some((id) => id.startsWith("aero-ramp-test")), config.includeRampTest && testFits, about);
    let before;
    for (const week of plan.weeks) {
      const rides = week.days.filter((d) => d.workout);
      const minutes = Object.fromEntries(rides.map((d) => [d.dow, d.workout.durationMin]));
      assert.deepEqual(rides.map((d) => d.dow).sort(), rideDays, about);
      assert.ok(Object.values(minutes).every((m) => m >= 30 && m <= 240 && m % 15 === 0), about);
      if (week.weekRole === "Taper") {
        assert.ok(week.totalMin <= weeklyHours * 60, about);
        continue;
      }
      assert.ok(week.totalMin <= weeklyHours * 60 && week.totalMin >= weeklyHours * 60 * 0.7, about);
      if (Object.values(minutes).every((m) => m < 90)) assert.equal(week.totalMin, weeklyHours * 60, about);
      const others = rideDays.filter((d) => !longRideDays.includes(d)).map((d) => minutes[d]);
      if (n > 1) for (const d of longRideDays) assert.ok(minutes[d] >= Math.max(0, ...others), about);
      if (week.weekRole !== "Build" && before) assert.deepEqual(minutes, before, about);
      before = minutes;
    }
    assert.equal(plan.weeks.findLast((week) => week.weekRole === "Build").totalMin, weeklyHours * 60, about);
    assert.deepEqual(generateTrainingPlan(plan.config, library).planMap, plan.planMap, about);
  }
});

test("With a weekly time, hard rides get longer with their intervals and long rides give the time", () => {
  // This rider is used to more, so the long ride has nothing to build up to.
  const plan = generateTrainingPlan({ startDate: "2027-01-04", rideDays: [2, 4, 6], longRideDays: [6], longFrom: 180, weeklyHours: 4, totalWeeks: 12, disciplineId: "climbing_road" }, library);
  const minutes = (dow) => plan.weeks.slice(0, 3).map((w) => w.days.find((d) => d.dow === dow).workout.durationMin);
  assert.ok(minutes(2)[2] > minutes(2)[0] || minutes(4)[2] > minutes(4)[0]);
  assert.ok(minutes(6)[2] < minutes(6)[0] && minutes(6)[2] > 90);
  assert.equal(plan.config.dayMinutes, undefined);
  // Only long days: one of them still gets intervals.
  const weekend = generateTrainingPlan({ startDate: "2027-01-04", rideDays: [6, 0], longRideDays: [6, 0], weeklyHours: 4 }, library).shape;
  assert.deepEqual([weekend.long, weekend.hard], [[6, 0], [0]]);
  // Without long days, all rides are about as long.
  const even = generateTrainingPlan({ startDate: "2027-01-04", rideDays: [1, 3, 5], longRideDays: [], weeklyHours: 3 }, library);
  assert.deepEqual(even.shape.long, []);
  for (const d of even.weeks[0].days) if (d.workout) assert.ok(d.workout.durationMin >= 50 && d.workout.durationMin <= 70);
});

/** Interval sessions of 45 to 90 minutes in small steps, in no useful order. */
const sessions = [];
for (const minutes of [12, 1, 20, 8, 3, 6, 16, 2, 10, 4, 5, 15])
  for (const power of [101, 90, 113, 95, 92, 110, 98, 88, 117])
    for (const repeats of [4, 2, 8, 3, 6, 5])
      for (const total of [60, 90, 45]) {
        const spare = total - 10 - repeats * (minutes + 3);
        if (spare < 0 || (power > 105 && minutes > 5)) continue;
        const work = Array.from({ length: repeats }, () => [["On", minutes * 60, power, 90], ["Off", 180, 50, 85]]).flat();
        sessions.push(workout({ id: `${repeats}x${minutes}x${power}x${total}`, name: `${repeats}×${minutes}min (${total}min)`, blocks: [["Warm-up", (spare + 5) * 60, 60, 85], ...work, ["Cool-down", 300, 45, 80]] }));
      }
const wide = [...library.filter((w) => !w.isKeyStress), ...sessions];
/** The effort of each hard ride of a kind, without easy weeks and the taper. */
const steps = (plan, kind, role = "Build") =>
  plan.weeks
    .filter((w) => w.weekRole === role)
    .flatMap((w) => w.days)
    .filter((d) => d.slot === "Key " + kind.toUpperCase())
    .map((d) => intervalEffort(d.workout, kind));

test("Hard rides start at the rider's level and go up in small steps", () => {
  for (const experience of ["beginner", "intermediate", "experienced"]) {
    const plan = generateTrainingPlan(
      { startDate: "2027-01-04", dayMinutes: { 2: 60, 4: 60, 6: 120 }, totalWeeks: 12, disciplineId: "climbing_road", experience },
      wide,
    );
    const levels = defaultProgressionLevels(200, 75, experience);
    for (const kind of ["sweet", "threshold"]) {
      const rides = steps(plan, kind);
      const hard = rides.map((r) => difficulty(r, kind));
      assert.ok(rides.length >= 5, kind);
      assert.ok(Math.abs(hard[0] - levels[kind]) < 1.2, `${experience} ${kind} starts at ${hard[0]}`);
      for (let i = 1; i < rides.length; i++) {
        const step = hard[i] - hard[i - 1];
        // At the limit, another workout may be a little easier.
        assert.ok(step > -0.5 && step < 1, `${experience} ${kind} step ${i}: ${step}`);
      }
      assert.ok(hard.at(-1) > hard[0] + 1, `${experience} ${kind} ends at ${hard.at(-1)}`);
      const late = (what) => Math.max(...rides.slice(-3).map((r) => r[what]));
      assert.ok(late("work") > rides[0].work && late("power") > rides[0].power, `${experience} ${kind}`);
    }
  }
});

test("Beginners get less work in a hard ride than experienced riders", () => {
  const most = (experience, kind) =>
    Math.max(
      ...steps(
        generateTrainingPlan(
          { startDate: "2027-01-04", dayMinutes: { 2: 90, 4: 90, 6: 180 }, totalWeeks: 24, disciplineId: "climbing_road", experience },
          wide,
        ),
        kind,
      ).map((r) => r.work),
    );
  const beginner = [most("beginner", "threshold"), most("beginner", "vo2")];
  assert.ok(beginner[0] <= 42 && beginner[1] <= 16, `${beginner}`);
  assert.ok(most("experienced", "threshold") > most("beginner", "threshold"));
});

test("Easy weeks are full aerobic weeks without intensity", () => {
  for (const experience of ["beginner", "intermediate", "experienced"])
    for (const [rideDays, weeklyHours] of [[[2, 4, 6], 3], [[0, 2, 4, 6], 7], [[0, 2, 3, 4, 5, 6], 15]])
      for (const { id: disciplineId } of RIDING) {
        const { weeks } = generateTrainingPlan({ startDate: "2027-01-04", rideDays, longRideDays: [6], weeklyHours, disciplineId, experience, totalWeeks: 16 }, FOCUSED);
        weeks.forEach((week, i) => {
          if (week.weekRole !== "Deload") return;
          const about = `${experience} ${weeklyHours} h ${disciplineId}, week ${week.week}`;
          const before = weeks[i - 1];
          assert.equal(week.totalMin, before.totalMin, about);
          const less = 1 - week.totalTss / before.totalTss;
          assert.ok(less > 0.05 && less < 0.4, `${about}: ${Math.round(100 * less)}% less load`);
          week.days.forEach(({ workout: ride, slot }, day) => {
            if (!ride) return;
            assert.ok(ride.zone === 2 && ride.ifVal >= 0.55 && ride.ifVal <= 0.72, `${about}: ${ride.name} at ${ride.ifVal}`);
            assert.ok(ride.ifVal <= before.days[day].workout.ifVal, about);
            assert.ok(["Endurance", "Long Ride"].includes(slot), slot);
          });
        });
      }
});

test("The endurance of an easy week matches the rider's level", () => {
  const easyWeek = (endurance, more = {}) => {
    const levels = { ...defaultProgressionLevels(250, 75), endurance };
    const { weeks } = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 45, 4: 45, 6: 45 }, disciplineId: "climbing_road", totalWeeks: 12, ...more }, FOCUSED, levels);
    return weeks.find((w) => w.weekRole === "Deload").days.filter((d) => d.workout).map((d) => d.workout);
  };
  const intensity = (rides) => Math.max(...rides.map((w) => w.ifVal));
  const [low, middle, high] = [2, 3.5, 5].map((level) => intensity(easyWeek(level)));
  assert.ok(low < middle && middle < high && high >= 0.68, `${low} ${middle} ${high}`);
  // Long rides raise the level, also those of the plan. At the same level, a longer ride is easier.
  assert.ok(intensity(easyWeek(2, { dayMinutes: { 2: 45, 4: 45, 6: 120 } })) >= 0.68);
  const [short, , long] = easyWeek(5, { dayMinutes: { 2: 45, 4: 45, 6: 180 } });
  assert.ok(short.ifVal > long.ifVal + 0.05);
});

test("Easy weeks keep the ride length at a lower intensity, and the taper is short but not easier", () => {
  for (const [disciplineId, all] of [["climbing_road", wide], ["criterium", wide], ["gran_fondo", library], ["gravity", library]]) {
    const dayMinutes = { 0: 90, 2: 60, 4: 60, 6: 120 };
    const plan = generateTrainingPlan({ startDate: "2027-01-04", eventDate: "2027-04-25", dayMinutes, disciplineId }, all);
    assert.deepEqual([...new Set(plan.weeks.map((w) => w.weekRole))], ["Build", "Deload", "Taper"]);
    const training = {}; // The latest training ride on each day of the week
    for (const { weekRole, days } of plan.weeks) {
      const rides = days.filter((d) => d.workout);
      for (const { dow, date, workout: ride, slot } of rides) {
        const about = `${disciplineId} ${date} ${ride.name}`;
        if (weekRole === "Deload" || (weekRole === "Build" && dow !== 6)) assert.equal(ride.durationMin, dow === 6 ? training[6].ride.durationMin : dayMinutes[dow], about);
        if (weekRole === "Build") {
          training[dow] = { ride, slot };
          continue;
        }
        if (weekRole === "Deload") assert.ok(ride.zone === 2 && !ride.isKeyStress && ride.ifVal <= training[dow].ride.ifVal, about);
        else if (!slot.startsWith("Key")) assert.ok(!ride.isKeyStress && ride.ifVal < Math.min(0.56, training[dow].ride.ifVal - 0.02), about);
        else {
          // The intervals of that day in training, with the same power.
          const effort = (r, s) => intervalEffort(r, s.slice(4).toLowerCase()).power;
          assert.equal(weekRole, "Taper", about);
          assert.equal(slot, training[dow].slot, about);
          assert.ok(effort(ride, slot) > 0.92 * effort(training[dow].ride, training[dow].slot), about);
          assert.ok(date <= "2027-04-21", about);
        }
      }
      if (weekRole === "Deload") assert.ok(!rides.some((d) => d.slot.startsWith("Key")));
    }
    const [first, last] = plan.weeks.slice(-2);
    assert.deepEqual([first.weekRole, last.weekRole], ["Taper", "Taper"]);
    assert.ok(first.totalMin >= 0.6 * 330 && first.totalMin <= 0.8 * 330, `${disciplineId}: ${first.totalMin} min`);
    // Without the day of the event
    assert.ok(last.totalMin >= 0.4 * 240 && last.totalMin <= 0.6 * 240, `${disciplineId}: ${last.totalMin} min`);
    assert.ok(last.days.some((d) => d.slot.startsWith("Key")), "the last week still has intervals");
  }
});

test("Right before an event no ride is long, and none is hard", () => {
  // A Sunday, with a long ride on the day before it.
  const eventDate = "2027-03-28";
  const plan = generateTrainingPlan({ startDate: "2027-01-04", eventDate, dayMinutes: { 0: 120, 2: 60, 4: 60, 5: 150, 6: 240 }, disciplineId: "gran_fondo" }, library);
  const days = plan.weeks.flatMap((w) => w.days).filter((d) => d.workout);
  const on = (left) => days.find((d) => d.date === addDaysStr(eventDate, -left))?.workout;
  assert.equal(on(1).durationMin, 30);
  assert.ok(on(2).durationMin <= 60 && on(3).durationMin <= 60);
  for (const left of [1, 2, 3]) assert.ok(!on(left).isKeyStress && on(left).ifVal < 0.56);
});

test("Long plans keep some progress for the last weeks", () => {
  const plan = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 90, 4: 90, 6: 120 }, totalWeeks: 24, disciplineId: "tri_olympic", experience: "beginner" }, wide);
  for (const kind of ["sweet", "threshold"]) {
    const hard = steps(plan, kind).map((r) => difficulty(r, kind));
    const half = Math.floor(hard.length / 2);
    const about = `${kind} ${hard.map((n) => n.toFixed(1)).join(" ")}`;
    assert.ok(hard.length >= 8, about);
    assert.ok(hard[half] > hard[0] + 0.5 && Math.max(...hard.slice(half + 1)) > hard[half] + 0.5, about);
  }
});

test("A long plan reaches its hardest rides at the end, not halfway", () => {
  for (const experience of ["intermediate", "experienced"]) {
    const plan = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 0: 110, 2: 95, 3: 110, 4: 95, 6: 180 }, totalWeeks: 28, disciplineId: "time_trial", experience }, FOCUSED);
    const hard = steps(plan, "threshold").map((r) => difficulty(r, "threshold"));
    const about = `${experience} ${hard.map((n) => n.toFixed(1)).join(" ")}`;
    const half = Math.floor(hard.length / 2);
    assert.ok(Math.max(...hard) > STRONG[experience] - 0.6, about);
    assert.ok(Math.max(...hard) > Math.max(...hard.slice(0, half)) + 0.5, about);
  }
});

test("The long ride grows to its length by a tenth a week at most", () => {
  const saturdays = (more) =>
    generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 60, 4: 60, 6: 240 }, disciplineId: "tri_full", ...more }, library)
      .weeks.filter((w) => w.weekRole === "Build").map((w) => w.days.find((d) => d.dow === 6).workout.durationMin);
  for (let totalWeeks = 4; totalWeeks <= 28; totalWeeks++) {
    for (const experience of ["beginner", "intermediate"]) {
      const minutes = saturdays({ totalWeeks, experience });
      const about = `${totalWeeks} weeks: ${minutes}`;
      assert.ok(minutes[0] >= 165 && minutes[0] <= 220, about);
      for (let i = 1; i < minutes.length; i++) assert.ok(minutes[i] >= minutes[i - 1] && minutes[i] <= minutes[i - 1] * 1.1 + 5, about);
      assert.ok(minutes.slice(-Math.max(1, Math.floor(minutes.length / 5))).every((m) => m === 240), about);
    }
  }
  // Not below what the rider is used to, nor above the length of the day.
  assert.equal(saturdays({ longFrom: 210 })[0], 210);
  assert.deepEqual([...new Set(saturdays({ longFrom: 400 }))], [240]);
  // An hour and a half needs no weeks to get there.
  assert.deepEqual([...new Set(saturdays({ dayMinutes: { 2: 60, 4: 60, 6: 90 } }))], [90]);
  // A second long ride builds up too.
  const two = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 0: 300, 2: 60, 4: 60, 6: 300 } }, library);
  assert.deepEqual(two.growth, { minutes: 480, long: [180, 240], longest: 240 });
  const { growth } = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 60, 4: 60, 6: 240 } }, library);
  assert.deepEqual(growth, { minutes: 300, long: [180, 240], longest: 240 });
});

test("A goal with long events gets more of the week for its long ride, and says when that is short", () => {
  const longest = (disciplineId, weeklyHours) =>
    generateTrainingPlan({ startDate: "2027-01-04", totalWeeks: 20, rideDays: [1, 2, 3, 4, 6, 0], longRideDays: [6], weeklyHours, disciplineId }, library).growth.longest;
  assert.ok(longest("tri_full", 12) >= longest("criterium", 12) + 30);
  assert.ok(Math.abs(longest("tri_full", 4) - longest("criterium", 4)) <= 5, "short rides stay long enough");
  assert.match(longWarning({ disciplineId: "tri_full", longest: 170 }), /One of 4 h or more/);
  assert.equal(longWarning({ disciplineId: "tri_full", longest: 240 }), "");
  assert.match(longWarning({ disciplineId: "gran_fondo", longest: 90 }), /One of 3 h or more/);
  assert.equal(longWarning({ disciplineId: "criterium", longest: 60 }), "");
});

test("Many hours don’t change the goal or the choice of the base training", () => {
  const kinds = (hours, more) => {
    const plan = generateTrainingPlan({ startDate: "2027-01-04", rideDays: [1, 2, 3, 4, 6, 0], longRideDays: [6], weeklyHours: hours, disciplineId: "tri_full", experience: "beginner", ...more }, library);
    return [...new Set(plan.weeks.filter((w) => w.phase === "Base" || w.phase === "Build").flatMap((w) => w.days).filter((d) => d.slot.startsWith("Key")).map((d) => d.slot))].sort();
  };
  assert.deepEqual(kinds(12), kinds(9));
  assert.ok(!kinds(12).includes("Key VO2"));
  assert.ok(kinds(12, { baseStyle: "polarized" }).includes("Key VO2"));
});

test("No planned ride is one that hardly anyone can finish", () => {
  for (const all of [library, wide, FOCUSED])
    for (const { id: disciplineId } of RIDING)
      for (const experience of ["beginner", "intermediate", "experienced"]) {
        const plan = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 90, 4: 90, 6: 180, 0: 90 }, totalWeeks: 24, disciplineId, experience }, all);
        for (const { workout: ride, slot, date } of plan.weeks.flatMap((w) => w.days))
          if (slot.startsWith("Key") && slot !== "Key ENDURANCE") assert.ok(difficulty(intervalEffort(ride, slot.slice(4).toLowerCase()), slot.slice(4).toLowerCase()) < STRONG[experience], `${disciplineId} ${experience} ${date} ${ride.name}`);
      }
  // Short sprints by its slot, but much longer efforts in all
  const efforts = Array.from({ length: 6 }, () => [["Sprint", 30, 150, 90], ["On", 60, 120, 90], ["Off", 240, 50, 85]]).flat();
  const mixed = workout({ id: "mixed", name: "mixed", blocks: [["Warm-up", 900, 55, 85], ...efforts, ["Cool-down", 300, 45, 80]] });
  assert.ok(kindOf(mixed) === "anaerobic" && mixed.level >= STRONG.intermediate && difficulty(intervalEffort(mixed, "sprint"), "sprint") < STRONG.intermediate);
  const gravity = (experience, levels) => Object.values(generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 60, 4: 60, 6: 120 }, disciplineId: "gravity", experience }, [...library.filter((w) => !w.isKeyStress), mixed], levels).planMap);
  assert.ok(!gravity("intermediate").some((id) => id.startsWith("mixed")));
  assert.ok(gravity("intermediate", { ...defaultProgressionLevels(250, 75, "intermediate"), anaerobic: 10 }).some((id) => id.startsWith("mixed")), "a rider who can");
  // A rider who can do more gets rides of that level, not harder ones.
  const levels = { ...defaultProgressionLevels(250, 75, "intermediate"), threshold: 7.6 };
  const plan = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 90, 4: 90, 6: 180 }, totalWeeks: 12, disciplineId: "climbing_road" }, FOCUSED, levels);
  const hard = steps(plan, "threshold").map((effort) => difficulty(effort, "threshold"));
  assert.ok(Math.max(...hard) > 7 && Math.max(...hard) < 7.75, hard.join(" "));
});

test("The taper has about half the work of the last hard rides", () => {
  const above = (ride) => ride.intervals.reduce((n, b) => n + (b.pctFtp >= 84 ? b.durationSec / 60 : 0), 0);
  for (const experience of ["beginner", "intermediate", "experienced"]) {
    const plan = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 60, 4: 60, 6: 120 }, totalWeeks: 12, disciplineId: "climbing_road", experience }, wide);
    const hard = (role) => plan.weeks.filter((w) => w.weekRole === role).flatMap((w) => w.days).filter((d) => d.slot.startsWith("Key")).map((d) => above(d.workout));
    const last = Math.max(...hard("Build").slice(-4));
    for (const minutes of hard("Taper")) assert.ok(minutes <= last * 0.7, `${experience}: ${minutes} after ${last} min`);
  }
});

test("Hard rides have the work that their name promises, and no more", () => {
  const ride = (id, easy, ...blocks) => workout({ id, name: id, blocks: [["Warm-up", 1200, easy, 85], ...blocks, ["Cool-down", 300, 45, 80]] });
  const reps = (rest, ...on) => on.flatMap(([minutes, pct]) => [["On", minutes * 60, pct, 90], ["Off", rest * 60, 50, 85]]);
  const keys = (experience, ...hard) =>
    generateTrainingPlan(
      { startDate: "2027-01-04", dayMinutes: { 2: 90, 4: 90, 6: 120 }, totalWeeks: 12, disciplineId: "climbing_road", experience },
      [...library.filter((w) => !w.isKeyStress), ...hard],
    )
      .weeks.flatMap((w) => w.days)
      .filter((d) => /^Key (THRESHOLD|VO2|ANAEROBIC)/.test(d.slot))
      .map((d) => libraryId(d.workout.id));
  const three = [[8, 95], [8, 95], [8, 95]];
  // A little VO2 work, and 45 minutes just under threshold with it.
  const both = ride("both", 55, ...reps(2, [2, 108], [2, 108], [2, 108], [2, 108]), ["Long", 2700, 97, 90]);
  assert.equal(both.zone, 5);
  assert.ok(!keys("beginner", both).length);
  // Even an experienced rider should not get the 115 TSS version at this duration.
  assert.ok(!keys("experienced", both).length);
  const mixed = ride("mixed", 55, ...reps(2, ...Array(4).fill([1.5, 106])), ["Long", 2460, 95, 90]);
  assert.ok(!keys("beginner", mixed).length);
  assert.ok(keys("experienced", mixed).includes("mixed"));
  // Threshold by its average power, but most of it is below threshold.
  const nearly = ride("nearly", 55, ...reps(4, [8, 92], [8, 92], [8, 101]));
  assert.deepEqual(intervalEffort(nearly, "threshold"), intervalEffort(ride("real", 55, ...reps(4, ...three)), "threshold"));
  assert.equal(keys("intermediate", nearly, ride("real", 55, ...reps(4, ...three)))[0], "real");
  // The same intervals next week, but the easy part isn't easy any more.
  const next = [[9, 95], [9, 95], [9, 95]];
  assert.deepEqual(keys("intermediate", ride("first", 55, ...reps(4, ...three)), ride("harder", 88, ...reps(4, ...next)), ride("second", 55, ...reps(4, ...next))).slice(0, 2), ["first", "second"]);
  // A minute of easy riding isn't enough for the next minute at 150%.
  const minutes = Array.from({ length: 6 }, () => [1, 150]);
  assert.deepEqual([...new Set(keys("experienced", ride("short rest", 55, ...reps(1, ...minutes)), ride("long rest", 55, ...reps(3, ...minutes))))], ["long rest"]);
});

test("A longer day keeps its kind of intervals, and endurance riding fills the rest", () => {
  const hard = (disciplineId, minutes, experience) =>
    generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: minutes, 4: minutes, 6: 240, 0: 90 }, totalWeeks: 12, disciplineId, experience }, FOCUSED)
      .weeks.filter((w) => w.phase !== "Base" && w.weekRole === "Build").flatMap((w) => w.days).filter((d) => d.workout?.isKeyStress).map((d) => d.workout);
  for (const disciplineId of ["criterium", "gran_fondo", "gravity"])
    for (const experience of ["beginner", "intermediate", "experienced"]) {
      const kinds = hard(disciplineId, 60, experience).map(kindOf);
      assert.ok(kinds.some((kind) => ["vo2", "anaerobic"].includes(kind)));
      for (const minutes of [75, 90, 105, 150, 180]) {
        const about = `${disciplineId}, ${experience}, ${minutes} min`;
        const rides = hard(disciplineId, minutes, experience);
        assert.deepEqual(rides.map(kindOf), kinds, about);
        for (const ride of rides) {
          assert.equal(ride.durationMin, minutes, about);
          assert.equal(findWorkout(FOCUSED, ride.id).tss, ride.tss, "The calendar finds it again");
        }
      }
    }
});

test("Cyclocross keeps VO₂ max rides and its load until the taper", () => {
  for (const [experience, rideDays, weeklyHours] of [["intermediate", [2, 4, 6], 3], ["beginner", [0, 2, 4, 6], 5], ["experienced", [0, 2, 3, 4, 5, 6], 10]]) {
    const config = { startDate: "2027-01-04", eventDate: "2027-04-25", rideDays, longRideDays: [6], weeklyHours, disciplineId: "cyclocross", experience };
    const { weeks } = generateTrainingPlan(config, FOCUSED);
    const training = (phase) => weeks.filter((w) => w.phase === phase && w.weekRole === "Build");
    const load = (phase) => training(phase).reduce((n, w) => n + w.totalTss, 0) / training(phase).length;
    assert.ok(load("Specialty") > 0.93 * load("Build"), `${experience}: ${load("Specialty")} after ${load("Build")} TSS`);
    assert.ok(training("Specialty").length >= 3);
    for (const { week, days } of training("Specialty")) {
      const about = `${experience}, week ${week}`;
      assert.ok(days.some((d) => d.slot === "Key VO2"), about);
      assert.ok(days.some((d) => d.slot === "Key ANAEROBIC"), about);
    }
  }
});

const ROAD = DISCIPLINES.filter((d) => !["Running", "Triathlon (Bike Split)"].includes(d.group)).map((d) => d.id);
const usualLibrary = [...FOCUSED, ...variants(workout)];
const onBike = (disciplineId, more = {}) => {
  const totalWeeks = more.totalWeeks ?? 12;
  const config = { startDate: "2027-01-04", eventDate: addDaysStr("2027-01-04", totalWeeks * 7 - 1), dayMinutes: { 0: 90, 2: 60, 4: 60, 6: goodLong(disciplineId) }, disciplineId, experience: "intermediate", ...more };
  return generateTrainingPlan(config, usualLibrary);
};
const hardOf = (plan, ...phases) => plan.weeks.filter((w) => phases.includes(w.phase) && w.weekRole === "Build").flatMap((w) => w.days.filter((d) => d.slot.startsWith("Key")).map((d) => d.workout));

test("Every goal on the bike has hard rides of its own, also with two a week and in a short plan", () => {
  for (const totalWeeks of [8, 12, 16]) {
    const seen = new Map();
    for (const id of ROAD) {
      const rides = hardOf(onBike(id, { totalWeeks }), "Build", "Specialty").map((w) => w.id).join(" ");
      assert.ok(!seen.has(rides), `${id} is the same as ${seen.get(rides)} with ${totalWeeks} weeks`);
      seen.set(rides, id);
    }
  }
});

test("The intervals are cut for the goal", () => {
  const minutes = (id, kind, ...phases) => hardOf(onBike(id, { totalWeeks: 16 }), ...phases).filter((w) => kindOf(w) === kind).map((w) => intervalEffort(w, kind).minutes);
  for (const id of ["criterium", "cyclocross"]) assert.ok(minutes(id, "vo2", "Build", "Specialty").every((m) => m < 1), id);
  for (const id of ["time_trial", "climbing_road"]) {
    assert.ok(minutes(id, "vo2", "Build", "Specialty").every((m) => m >= 2.5), id);
    assert.ok(minutes(id, "threshold", "Build", "Specialty").every((m) => m >= 8), id);
  }
  const over = hardOf(onBike("cyclocross", { totalWeeks: 16 }), "Build").filter((w) => kindOf(w) === "threshold");
  assert.ok(over.length > 1 && over.every((w) => styleOf(w) === "Over-unders"));
});

test("An easy week ends a phase, and the last weeks before the taper are for the goal", () => {
  for (const mastersMode of [false, true])
    for (let totalWeeks = 4; totalWeeks <= 28; totalWeeks++) {
      const { weeks, phases } = onBike("rolling_road", { totalWeeks, mastersMode });
      const about = `${totalWeeks} weeks: ${weeks.map((w) => w.phase[0] + w.weekRole[0]).join(" ")}`;
      weeks.forEach((w, i) => assert.ok(w.weekRole !== "Deload" || weeks[i - 1]?.phase === w.phase, about));
      if (totalWeeks >= 8) assert.ok(weeks.filter((w) => w.phase === "Specialty" && w.weekRole === "Build").length >= 2, about);
      assert.notEqual(weeks.filter((w) => w.phase === "Base" && w.weekRole === "Build").length, 1, about);
      assert.equal(Object.values(phases).reduce((n, w) => n + w), totalWeeks);
    }
});

test("Long rides grow for goals that take hours, and every second one near the event has tempo", () => {
  for (const id of ["gran_fondo", "climbing_road"]) {
    const long = onBike(id, { totalWeeks: 16 }).weeks.filter((w) => w.weekRole === "Build").map((w) => ({ phase: w.phase, ride: w.days.find((d) => d.dow === 6).workout }));
    assert.ok(long[0].ride.durationMin <= 0.8 * goodLong(id), id);
    assert.equal(long.at(-1).ride.durationMin, goodLong(id));
    const tempo = long.map(({ ride }) => kindOf(ride) === "tempo");
    const near = long.findIndex((w) => w.phase !== "Base");
    assert.ok(!tempo.slice(0, near).includes(true), id);
    assert.deepEqual(tempo.slice(near).reverse(), long.slice(near).map((_, i) => i % 2 === 0), id);
  }
  assert.ok(goodLong("gran_fondo") === 180 && goodLong("tri_full") === 240 && goodLong("general_fitness") === 90);
});

test("The day before an event has a short ride with a few hard minutes", () => {
  for (const [id, dayMinutes, left] of [["time_trial", { 2: 60, 4: 60, 6: 120 }, 1], ["cyclocross", { 2: 60, 4: 60, 5: 60 }, 2], ["general_fitness", { 2: 60, 4: 60, 6: 90 }, 0]]) {
    const plan = onBike(id, { dayMinutes });
    const days = plan.weeks.at(-1).days.filter((d) => d.slot === "Opener");
    assert.deepEqual(days.map((d) => d.date), left ? [addDaysStr(plan.config.eventDate, -left)] : [], id);
    for (const { workout: w } of days) assert.ok(w.durationMin === 30 && intervalEffort(w, kindOf(w)).work <= 5, id);
  }
  // Two days before an event, the ride is easy if there is one on the day before it too.
  const { weeks } = onBike("gran_fondo", { dayMinutes: { 2: 60, 4: 60, 5: 60, 6: 180 } });
  assert.deepEqual(weeks.at(-1).days.filter((d) => d.workout).map((d) => d.slot), ["Key SWEET", "Recovery", "Recovery", "Opener"]);
});

test("Easy rides between the hard ones have a little more power for a fitter rider", () => {
  const first = (endurance) => {
    const levels = { ...defaultProgressionLevels(200, 75, "intermediate"), endurance };
    return generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 0: 90, 2: 60, 4: 60, 6: 90 }, disciplineId: "general_fitness" }, usualLibrary, levels).weeks[0].days.find((d) => d.dow === 0).workout.ifVal;
  };
  assert.ok(first(6) > first(3) + 0.03 && first(6) < 0.68);
});

test("Easy weeks come about every third or fourth week, and never just before the taper", () => {
  for (const mastersMode of [false, true])
    for (let totalWeeks = 4; totalWeeks <= 28; totalWeeks++) {
      const plan = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: 60, 6: 90 }, totalWeeks, disciplineId: "criterium", mastersMode }, library);
      const weeks = plan.weeks.map((w) => w.weekRole[0]).join("");
      const about = `${totalWeeks} weeks: ${weeks}`;
      assert.match(weeks, /^[BD]+T{1,2}$/, about);
      assert.doesNotMatch(weeks, /^D|DT|DD|B{5}/, about);
      if (mastersMode) assert.doesNotMatch(weeks, /B{4}/, about);
      // Five weeks with extra recovery have no room for two.
      if (!(mastersMode && totalWeeks === 5)) assert.doesNotMatch(weeks, /DB[DT]/, about);
      assert.deepEqual(plan.shape.easyWeeks, plan.weeks.filter((w) => w.weekRole === "Deload").map((w) => w.week));
      assert.equal(Object.values(plan.phases).reduce((n, w) => n + w), totalWeeks);
    }
});

test("The taper takes 7 to 14 days before any event", () => {
  const startDate = "2027-01-04";
  for (let days = 28; days <= 196; days++) {
    const eventDate = addDaysStr(startDate, days);
    for (const disciplineId of ["general_fitness", "gran_fondo"]) {
      const plan = generateTrainingPlan({ startDate, eventDate, dayMinutes: { 1: 60, 3: 60, 5: 60, 6: 90 }, disciplineId }, library);
      const taper = plan.weeks.find((w) => w.weekRole === "Taper").days[0].date;
      assert.ok(taper <= addDaysStr(eventDate, -7) && taper >= addDaysStr(eventDate, -14), `${disciplineId} ${days} days: from ${taper}`);
    }
  }
  const open = generateTrainingPlan({ startDate, dayMinutes: { 1: 60 }, totalWeeks: 12 }, library);
  assert.equal(open.phases.taper, 0);
});

test("Riders don't get the same hard workout three times in a row", () => {
  for (const [level, minutes] of [[1, 45], [10, 60], [10, 90]]) {
    const levels = Object.fromEntries(Object.keys(defaultProgressionLevels()).map((kind) => [kind, level]));
    const plan = generateTrainingPlan({ startDate: "2027-01-04", dayMinutes: { 2: minutes, 4: minutes, 6: 120 }, totalWeeks: 24, disciplineId: "climbing_road" }, wide, levels);
    const rides = {};
    for (const { slot, workout: ride } of plan.weeks.flatMap((w) => w.days)) if (slot.startsWith("Key")) (rides[slot] ??= []).push(ride.id);
    for (const [slot, ids] of Object.entries(rides))
      for (let i = 2; i < ids.length; i++) assert.ok(ids[i] !== ids[i - 1] || ids[i] !== ids[i - 2], `${slot} ${ids[i]}`);
  }
});

test("A plan leaves out workouts that nobody can finish", () => {
  const ride = (id, minutes, pct) => workout({ id, name: id, blocks: [["Warm-up", 600, 55, 85], ["On", minutes * 60, pct, 90], ["Cool-down", 600, 45, 80]] });
  const plan = generateTrainingPlan(
    { startDate: "2027-01-04", dayMinutes: { 2: 60, 4: 60, 6: 90 }, totalWeeks: 12, disciplineId: "criterium" },
    [...library.filter((w) => !w.isKeyStress), ride("too hard", 40, 120), ride("hard", 4, 112)],
  );
  const ids = Object.values(plan.planMap).map(libraryId);
  assert.ok(ids.includes("hard") && !ids.includes("too hard"));
});

test("Levels go down with a higher FTP and follow the experience", () => {
  const rider = { ftp: 200, weightKg: 75, experience: "intermediate", levelsFtp: 200, progressionLevels: { ...defaultProgressionLevels(200, 75), threshold: 6, vo2: 2.6 } };
  assert.deepEqual(riderLevels(rider), rider.progressionLevels);
  assert.equal(riderLevels(rider, { ftp: 210 }).threshold, 5);
  assert.equal(riderLevels({ ...rider, ftp: 210 }).threshold, 5);
  for (const ftp of ["", 0, NaN, undefined]) assert.deepEqual(riderLevels(rider, { ftp }), rider.progressionLevels);
  // Not below the start of a new rider, and back again for the old FTP.
  assert.equal(riderLevels(rider, { ftp: 400 }).threshold, defaultProgressionLevels(400, 75).threshold);
  assert.equal(riderLevels(rider, { ftp: 210 }).vo2, 2.4);
  // Riding with a lower FTP is meant to be easier.
  assert.equal(riderLevels(rider, { ftp: 190 }).threshold, 6);
  assert.equal(riderLevels({ ...rider, levelsFtp: undefined }, { ftp: 210 }).threshold, 6);
  assert.equal(riderLevels(rider, { experience: "beginner" }).threshold, 1.5);
  assert.equal(riderLevels(rider, { experience: "experienced" }).threshold, 6);
  assert.equal(riderLevels(rider, { experience: "experienced" }).vo2, 3.5);
  assert.deepEqual(riderLevels({ ftp: 200, weightKg: 75 }), defaultProgressionLevels(200, 75));
  // A ride with the new FTP starts from the lower level.
  const hard = library.filter((w) => w.zone === 4 && !w.isSweetSpot).sort((a, b) => b.level - a.level)[0];
  const after = evaluatePostRideAdaptation({ seconds: hard.durationSec, rpe: 6 }, hard, { ...rider, ftp: 210 });
  assert.ok(hard.level > 5);
  assert.equal(after.updatedLevels.threshold, Math.min(6, hard.level));
});

test("A repeated imported workout is rebuilt, with its original still available", () => {
  const short = workout({
    id: "Domestique:over 45min.zwo",
    name: "Threshold 45min — 2×10min @ 98%",
    blocks: [["Warm-up", 600, 60, 85], ["On", 600, 98, 90], ["Off", 300, 50, 85], ["On", 600, 98, 90], ["Cool-down", 300, 70, 85], ["Cool-down", 300, 40, 80]],
  });
  const full = fitWorkout(short, 90);
  assert.equal(full.name, full.brief + " · 90 min");
  assert.deepEqual([full.durationMin, full.durationSec, full.zone, full.isKeyStress], [90, 5400, short.zone, true]);
  const work = full.intervals.filter((b) => b.phase === "work");
  assert.ok(work.length > 2 && work.every((b) => b.cadenceTarget === 90 && b.pctFtp >= 95 && b.pctFtp <= 98));
  assert.equal(full.intervals[full.intervals.lastIndexOf(work.at(-1)) + 1].phase, "taper");
  assert.equal(full.intervals.at(-1).phase, "cooldown");
  assert.equal(full.zones.reduce((n, s) => n + s), 5400);
  assert.ok(full.tss > short.tss && full.ifVal < short.ifVal);
  assert.equal(short.intervals.length, 6);
  const named = (name) => fitWorkout({ ...short, name }, 90, true).name;
  assert.equal(named("Easy Endurance 45"), "Easy Endurance 90");
  assert.equal(named("Over-Under 45 min"), "Over-Under 90 min");
  assert.equal(named("Cruise 2x45"), "Cruise 2x45");
  assert.equal(named("Bursts 30/45"), "Bursts 30/45");
  assert.equal(named("Threshold 45min/5min × 3"), "Threshold 45min/5min × 3");
  // The calendar keeps the id only.
  assert.equal(findWorkout([short], full.id), full);
  assert.equal(findWorkout([short], short.id), short);
  assert.equal(findWorkout([], full.id), undefined);
  assert.equal(findWorkout([short], undefined), undefined);
  // Nothing to add, or too long already.
  assert.equal(fitWorkout(short, 45), short);
  assert.equal(fitWorkout(short, 30), short);
  // An endurance ride goes on at its own power, and a recovery ride stays easy.
  const steady = (pct) => fitWorkout(workout({ id: "s" + pct, name: "Steady", blocks: [["Easy", 600, 45, 85], ["Steady", 3000, pct, 85], ["Easy", 300, 40, 85]] }), 120);
  assert.deepEqual(steady(68).intervals.map((b) => [b.durationSec, b.pctFtp]), [[600, 45], [6300, 68], [300, 40]]);
  assert.equal(steady(50).zone, 1);
  assert.equal(Math.max(...steady(50).intervals.map((b) => b.pctFtp)), 50);
});

test("Hard rides keep away from the long ride where they can", () => {
  const hard = (...days) =>
    generateTrainingPlan(
      { startDate: "2027-01-04", totalWeeks: 4, dayMinutes: { 6: 120, ...Object.fromEntries(days.map((d) => [d, 60])) } },
      library,
    ).shape.hard;
  assert.deepEqual(hard(0, 2, 4), [2, 4]);
  assert.deepEqual(hard(0, 2, 3, 4), [2, 4]);
  assert.deepEqual(hard(0, 1, 2, 3, 4, 5), [1, 3]);
  assert.deepEqual(hard(0, 3), [0, 3]);
  assert.deepEqual(hard(0), [0]);
  assert.deepEqual(hard(5, 0).length, 1);
});

test("Weekly hours of an earlier plan become days with limits", () => {
  assert.deepEqual(defaultDayMinutes(), { 0: 90, 2: 60, 4: 60, 6: 90 });
  for (let hours = 2; hours <= 16; hours += 0.5) {
    const days = defaultDayMinutes({ weeklyHours: hours, firstWorkoutDay: 3, longRideDays: [0], restDays: [1, 5] });
    assert.ok(days[3] && days[0] >= days[3] && !days[1] && !days[5]);
    assert.ok(Object.values(days).reduce((n, m) => n + m) <= hours * 60);
  }
});

test("A new plan takes the place of the old one from its start", () => {
  const make = (startDate, dayMinutes) =>
    generateTrainingPlan({ startDate, dayMinutes, totalWeeks: 4 }, library);
  const old = make("2027-01-04", { 1: 60, 3: 60 });
  const first = mergeSchedule({}, old);
  assert.equal(first.added, 8);
  // The rider changed one planned day, removed one, and added a day.
  const plans = { ...first.next, "2027-01-13": "mine", "2027-01-15": "extra" };
  delete plans["2027-01-20"];
  const next = make("2027-01-11", { 2: 60, 3: 60 });
  const { next: merged, dayMeta, added, kept } = mergeSchedule(plans, next, false, first);
  assert.equal(merged["2027-01-04"], first.next["2027-01-04"]); // Before the new start
  assert.equal(dayMeta["2027-01-04"].week, 1);
  assert.equal(merged["2027-01-13"], "mine");
  assert.equal(merged["2027-01-15"], "extra");
  assert.equal(merged["2027-01-11"], undefined);
  assert.equal(merged["2027-01-20"], next.planMap["2027-01-20"]);
  assert.deepEqual([added, kept], [7, 1]);
  assert.equal(mergeSchedule(plans, next, true, first).next["2027-01-13"], next.planMap["2027-01-13"]);
  // Plans from an earlier version don't say which workout was theirs.
  for (const meta of Object.values(first.dayMeta)) delete meta.id;
  assert.equal(mergeSchedule(plans, next, false, first).next["2027-01-13"], next.planMap["2027-01-13"]);
});

test("Event day and unrelated calendar entries stay untouched when applying a plan", () => {
  const eventDate = "2027-02-03";
  const plan = generateTrainingPlan(
    { startDate: "2027-01-04", eventDate },
    library,
  );
  const days = Object.keys(plan.planMap);
  assert.ok(days.length && days.every((day) => day < eventDate));
  const old = {
    [days[0]]: "custom",
    [eventDate]: "event",
    "2028-01-01": "future",
  };
  const keep = mergeSchedule(old, plan);
  assert.equal(keep.next[days[0]], "custom");
  assert.equal(keep.dayMeta[days[0]], undefined);
  const replace = mergeSchedule(old, plan, true);
  assert.equal(replace.next[days[0]], plan.planMap[days[0]]);
  for (const { next } of [keep, replace]) {
    assert.equal(next[eventDate], "event");
    assert.equal(next["2028-01-01"], "future");
  }
});

test("The ramp test works from a guessed FTP", () => {
  // What riders of each level can really do, in W/kg. The guess can be far off.
  const real = { beginner: [1, 2.8], intermediate: [1.5, 3.9], experienced: [2, 5] };
  for (const [experience, [low, high]] of Object.entries(real))
    for (const weightKg of [52, 62, 75, 98])
      for (let perKg = low; perKg <= high + 0.001; perKg += 0.1) {
        const ftp = perKg * weightKg;
        const guess = guessFtp(weightKg, experience);
        const samples = [];
        // The rider stops a few seconds into the first step that is too hard.
        for (const step of createRampTestWorkout(guess).intervals) {
          const watts = (guess * step.pctFtp) / 100;
          const seconds = watts > ftp / 0.75 ? 5 : step.durationSec;
          for (let i = 0; i < seconds; i++) samples.push([samples.length * 1000, watts, 150, 90]);
          if (seconds === 5) break;
        }
        const result = calculateRampTestResult(samples);
        const about = `${experience}, ${weightKg} kg, FTP ${Math.round(ftp)}, guess ${guess}`;
        assert.ok(result?.sufficientData, about);
        // A step is 6% of the guess, and the FTP is 75% of the best minute.
        assert.ok(result.calculatedFtp <= ftp + guess * 0.005 + 1 && result.calculatedFtp >= ftp - guess * 0.046 - 1, about + ", found " + result.calculatedFtp);
      }
  assert.equal(guessFtp(undefined, undefined), 190);
  assert.ok(guessFtp(20, "beginner") >= 50 && guessFtp(300, "experienced") <= 600);
});

test("Missing power and warmup spikes cannot supply a ramp FTP", () => {
  const samples = Array.from({ length: 420 }, (_, i) => [
    i * 1000,
    i < 300 ? 500 : null,
  ]);
  assert.equal(calculateRampTestResult(samples).sufficientData, false);
  for (const sample of samples.slice(-60)) sample[1] = 280;
  assert.equal(calculateRampTestResult(samples).calculatedFtp, 210);
});

test("A planned ride moves with what the plan knows about it", () => {
  const plans = { "2027-03-02": "a", "2027-03-04": "b", "2027-03-09": "c" };
  const build = { week: 1, phase: "Build", weekRole: "Build", role: "key" };
  const planMeta = {
    config: { startDate: "2027-03-01" },
    dayMeta: {
      "2027-03-02": { ...build, id: "a" },
      "2027-03-04": { ...build, id: "b", role: "easy" },
      "2027-03-09": { ...build, id: "c", week: 2, phase: "Peak", weekRole: "Recovery" },
    },
  };
  const before = structuredClone({ plans, planMeta });
  // Into another week: it takes the phase of that week and keeps its own role.
  const moved = movePlanned(plans, planMeta, "2027-03-02", "2027-03-10", "a");
  assert.deepEqual(moved.plans, { "2027-03-02": null, "2027-03-04": "b", "2027-03-09": "c", "2027-03-10": "a" });
  assert.equal(moved.planMeta.dayMeta["2027-03-02"], undefined);
  assert.deepEqual(moved.planMeta.dayMeta["2027-03-10"], {
    id: "a", week: 2, phase: "Peak", weekRole: "Recovery", role: "key",
  });
  // Onto a day with a ride: it takes that ride's place.
  const onto = movePlanned(plans, planMeta, "2027-03-02", "2027-03-04", "a");
  assert.equal(onto.plans["2027-03-04"], "a");
  assert.equal(onto.planMeta.dayMeta["2027-03-04"].role, "key");
  // A ride outside the plan only changes its day.
  // After the plan it is the rider's own.
  const late = movePlanned(plans, { ...planMeta, config: { ...planMeta.config, totalWeeks: 6 } }, "2027-03-02", "2027-08-02", "a");
  assert.equal(late.plans["2027-08-02"], "a");
  assert.equal(late.planMeta.dayMeta["2027-08-02"], undefined);
  assert.equal(late.planMeta.dayMeta["2027-03-02"], undefined);
  const own = movePlanned({ "2027-03-05": "x" }, null, "2027-03-05", "2027-03-06", "x");
  assert.deepEqual(own, { plans: { "2027-03-05": null, "2027-03-06": "x" }, planMeta: null });
  // The rider's own ride in place of the plan's stays the rider's.
  const mine = movePlanned({ ...plans, "2027-03-02": "x" }, planMeta, "2027-03-02", "2027-03-10", "x");
  assert.equal(mine.plans["2027-03-10"], "x");
  assert.equal(mine.planMeta.dayMeta["2027-03-10"], undefined);
  // The same day changes nothing, and the plan that came in stays as it was.
  assert.deepEqual(movePlanned(plans, planMeta, "2027-03-02", "2027-03-02", "a"), { plans, planMeta });
  assert.deepEqual({ plans, planMeta }, before);
});

test("A ride marked too hard asks for an easy one for two days", () => {
  const rest = computeLocalLoadState([], [], "2026-07-20", null);
  const ride = (hours) => [{ start: Date.now() - hours * 3600e3, rpe: 6, failureCauseCode: "too_hard" }];
  assert.equal(evaluateReadiness(rest, ride(40)).state, "YELLOW");
  assert.equal(evaluateReadiness(rest, ride(50)).state, "GREEN");
  assert.equal(recommend(library, coachQuery(""), rest, ride(40)).recovery, true);
  assert.equal(recommend(library, coachQuery(""), rest, ride(50)).recovery, false);
});

test("A second ride of the day counts, however hard it was", () => {
  const day = (n) => addDaysStr("2026-07-20", -n);
  const logs = Array.from({ length: 20 }, (_, i) => ({ dateLabel: day(i), tss: 45 }));
  const load = (other) => computeLocalLoadState(logs, logs.map((l) => ({ day: l.dateLabel, tss: 48, ...other })), "2026-07-20", null).ctl;
  const alone = computeLocalLoadState(logs, [], "2026-07-20", null).ctl;
  assert.ok(load({ start: "2026-07-20T17:00:00", seconds: 3600 }) > alone * 1.8);
  // Without a time, it's the same ride.
  assert.equal(load({}), alone);
});

test("A ride that moves gets the days around it, and a new one the next seven", () => {
  const today = "2026-12-26"; // A Saturday
  assert.deepEqual([daysToPick(today)[0], daysToPick(today)[6]], ["2026-12-26", "2027-01-01"]);
  // Weeks from now, it's the ride's own week, from Monday on.
  const week = daysToPick(today, "2027-02-11");
  assert.deepEqual([week[0], week[6]], ["2027-02-08", "2027-02-14"]);
  assert.equal(daysToPick(today, "2026-12-29")[0], today);

  const plans = { "2027-02-09": "a", "2027-02-11": "b", "2027-02-12": "c", "2026-12-26": "d" };
  assert.equal(freeDay(plans, today, "2027-02-11"), "2027-02-10");
  assert.equal(freeDay({ "2027-02-11": "b" }, today, "2027-02-11"), "2027-02-12");
  assert.equal(freeDay(plans, today), "2026-12-27");
  // A full week has no better day, so the ride stays where it is until the rider chooses.
  const full = Object.fromEntries(week.map((day) => [day, "x"]));
  assert.equal(freeDay(full, today, "2027-02-11"), "2027-02-11");
});

test("Normal training isn't too much for a rider who starts", () => {
  const today = "2026-07-20";
  const rides = (weeks, tss = 65) =>
    Array.from({ length: weeks * 7 }, (_, i) => ({ dateLabel: addDaysStr(today, i + 1 - weeks * 7), tss: [1, 3, 5, 6].includes(i % 7) ? tss : 0 })).filter((l) => l.tss);
  for (const weeks of [1, 2, 3, 5]) {
    const load = computeLocalLoadState(rides(weeks), [], today, null);
    assert.equal(evaluateReadiness(load, []).state, "GREEN", `week ${weeks}`);
    assert.deepEqual([load.tsb, load.loadRatio], ["—", 1]);
    assert.ok(load.ctl > 0 && load.atl > 0);
  }
  // From then on, a much harder week shows.
  const more = [...rides(9), ...rides(1, 200)];
  assert.equal(evaluateReadiness(computeLocalLoadState(more, [], today, null), []).state, "RED");
  // Intervals.icu knows the rider for longer.
  const icu = computeLocalLoadState(rides(1), [], today, { day: today, ctl: 40, atl: 70 });
  assert.deepEqual([icu.tsb, evaluateReadiness(icu, []).state], [-30, "RED"]);
});

test("Training is too hard only against what is usual, and for this fitness", () => {
  const today = "2026-12-31";
  /** Eight weeks and the last one, with most of the load on the last two days, as Intervals.icu has them. */
  const known = (usual, week, ctl, atl) => {
    const past = Array.from({ length: 60 }, (_, i) => ({ day: addDaysStr(today, i - 60), load: 0 }));
    past.forEach((d, i) => i < 54 && i % 7 === 5 && (d.load = usual));
    past.at(-1).load = week;
    const load = computeLocalLoadState([], [], today, { day: today, ctl, atl, past });
    return { ...load, ...evaluateReadiness(load) };
  };
  // Runs on the weekend, in a week with less than usual.
  const less = known(260, 200, 30, 47);
  assert.deepEqual([less.tsb, less.hardWeek, less.lowForm, less.state], [-17, false, false, "GREEN"]);
  // The same numbers after eight weeks with much less.
  const more = known(120, 200, 30, 47);
  assert.deepEqual([more.hardWeek, more.lowForm, more.state], [true, true, "RED"]);
  // For somebody who trains a lot, this is hard training, but not too much.
  const fit = known(700, 850, 110, 130);
  assert.deepEqual([fit.tsb, fit.hardWeek, fit.lowForm, fit.state], [-20, true, false, "GREEN"]);
  assert.equal(known(700, 1100, 110, 150).lowForm, true);

  // A steady rider whose first weeks Aero doesn't know: the fitness is still on its way up.
  const steady = Array.from({ length: 45 }, (_, i) => ({ dateLabel: addDaysStr(today, -i), tss: 70 }));
  const load = computeLocalLoadState(steady, [], today, null);
  assert.ok(load.tsb <= -15 && load.loadRatio > 1.4);
  assert.equal(evaluateReadiness(load).state, "GREEN");
  // Four weeks before the last one are enough to tell.
  assert.deepEqual([hardWeek(Array(35).fill(50)), hardWeek(Array(34).fill(50))], [false, true]);
});

test("Fitness counts every ride, not only those of three months", () => {
  const today = "2026-07-20";
  const logs = Array.from({ length: 365 }, (_, i) => ({ dateLabel: addDaysStr(today, -i), tss: 80 }));
  const load = computeLocalLoadState(logs, [], today, null);
  assert.deepEqual([load.ctl, Math.abs(load.tsb)], [80, 0]);
});

test("A plan that starts with too much says so", () => {
  const warn = (hours, more) => startWarning({ minutes: hours * 60, days: 4, experience: "intermediate", recent: null, ...more });
  // Without rides, the experience tells.
  assert.equal(warn(10), "");
  assert.match(warn(10.5), /^That’s a lot to start with/);
  assert.match(warn(7, { experience: "beginner" }), /a lot/);
  assert.equal(warn(14, { experience: "experienced" }), "");
  // With them, the rides do.
  assert.equal(warn(12, { recent: 600 }), "");
  assert.match(warn(8, { recent: 180 }), /about 3 h a week/);
  assert.equal(warn(5, { recent: 180 }), "");
  assert.equal(warn(4, { recent: 0 }), "", "after a month without a ride");
  assert.match(warn(8, { recent: 0 }), /a lot to start with/);
  // Runs and swims are training too, so eight hours are no big step for who ran six and a half.
  assert.match(warn(8, { recent: 30 }), /about 0.5 h a week/);
  assert.equal(warn(8, { recent: 30, others: 390 }), "");
  assert.match(warn(12, { recent: 30, others: 390 }), /about 7 h a week/);
  // Also when nobody knows the rides.
  assert.deepEqual([warn(12, { others: 500 }), warn(10, { others: 60 })], ["", ""]);
  assert.match(warn(13, { others: 500 }), /a lot to start with/);
  // A week without a day off.
  assert.match(warn(5, { days: 7, experience: "beginner" }), /^A rest day every week helps/);
  assert.equal(warn(5, { days: 7 }), "");
});
