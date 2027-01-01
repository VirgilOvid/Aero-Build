import { signature } from "./compose.mjs";
import {preference,styleOf,fitEvidence} from "./variety.mjs";
import { maxMinutes } from "./focused.mjs";
import { easyEnough, enduranceLimit, minutesFrom, MOST_WORK, overBudget, reserve, RESERVE_FLOOR, responseScore, withinLoad } from "./dose.mjs";
import { difficulty, intervalEffort, kindOf, levelAfter, lostIn, PROGRESS, steadyAt, tooMuchFor } from "./levels.mjs";
import { dayKey, findWorkout, fillUp, fitWorkout, shortest, stepAt, workout as buildWorkout, workoutStats } from "./training.mjs";
import { CROSS, fitRides, isRunning, longerRides, runDaysFor, runLevel, sportDays, sportWeeks, taperWeeks } from "./volume.mjs";

// ============================================================================
// 1. DISCIPLINE & PHASE CATALOG (Aligned with Training Plans.docx)
// ============================================================================
export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Each goal has the hard rides of its Build and Specialty phases: one list for the first, the
 * second and the third hard day of a week. The kinds in a list take turns. The word after the
 * colon is how their intervals are cut (CUTS). */
export const DISCIPLINES = [
  {
    id: "general_fitness",
    group: "General Fitness",
    name: "General Fitness & FTP Growth",
    build: [["vo2:long"], ["threshold"], ["sweet"]],
    specialty: [["threshold"], ["vo2:long"], ["sweet"]],
  },
  // Road Racing
  {
    id: "climbing_road",
    group: "Road Racing",
    name: "Climbing Road Race",
    build: [["threshold:long"], ["sweet:long", "vo2:long"], ["vo2:long", "sweet:long"]],
    specialty: [["threshold:long"], ["vo2:long"], ["sweet:long"]],
  },
  {
    id: "criterium",
    group: "Road Racing",
    name: "Criterium",
    build: [["vo2:short"], ["threshold:over", "anaerobic:short"], ["anaerobic:short", "threshold:over"]],
    specialty: [["anaerobic:short", "sprint"], ["vo2:short"], ["threshold:over"]],
  },
  {
    id: "gran_fondo",
    group: "Road Racing",
    name: "Gran Fondo / Gravel",
    build: [["threshold"], ["sweet:long", "vo2:long"], ["vo2:long", "sweet:long"]],
    specialty: [["sweet:long"], ["threshold:long"], ["vo2:long"]],
  },
  {
    id: "rolling_road",
    group: "Road Racing",
    name: "Rolling Road Race",
    build: [["vo2:long"], ["threshold:over"], ["sweet"]],
    specialty: [["vo2"], ["threshold:over", "anaerobic"], ["anaerobic", "threshold:over"]],
  },
  {
    id: "time_trial",
    group: "Road Racing",
    name: "Time Trial",
    build: [["threshold:long"], ["vo2:long"], ["sweet"]],
    specialty: [["threshold:long"], ["sweet:long", "vo2:long"], ["vo2:long", "sweet:long"]],
  },
  // Off-Road
  {
    id: "xc_marathon",
    group: "Off-Road",
    name: "Cross Country Marathon",
    build: [["sweet:long"], ["vo2:long", "threshold:over"], ["threshold:over", "vo2:long"]],
    specialty: [["sweet:long"], ["threshold:over", "vo2"], ["vo2", "threshold:over"]],
  },
  {
    id: "xc_olympic",
    group: "Off-Road",
    name: "Cross Country Olympic (XCO)",
    build: [["vo2:long"], ["threshold:over"], ["sweet"]],
    specialty: [["vo2"], ["anaerobic", "threshold:over"], ["threshold:over", "anaerobic"]],
  },
  {
    id: "cyclocross",
    group: "Off-Road",
    name: "Cyclocross",
    build: [["vo2:short"], ["threshold:over"], ["anaerobic"]],
    specialty: [["anaerobic:short"], ["vo2:short"], ["sprint"]],
  },
  {
    id: "gravity",
    group: "Off-Road",
    name: "Gravity / Enduro",
    build: [["anaerobic:long"], ["sprint", "vo2"], ["vo2", "sprint"]],
    specialty: [["sprint"], ["anaerobic:long", "vo2"], ["vo2", "anaerobic:long"]],
  },
  {
    id: "short_track_xc",
    group: "Off-Road",
    name: "Short Track Cross-Country (XCC)",
    build: [["vo2"], ["anaerobic:long"], ["threshold:over"]],
    specialty: [["vo2:short"], ["anaerobic:long"], ["threshold:over"]],
  },
  // Triathlon (Bike Split)
  {
    id: "tri_sprint",
    group: "Triathlon (Bike Split)",
    name: "Sprint Triathlon (Bike)",
    build: [["threshold"], ["vo2"], ["sweet"]],
    specialty: [["threshold"], ["vo2"], ["tempo"]],
  },
  {
    id: "tri_olympic",
    group: "Triathlon (Bike Split)",
    name: "Olympic Triathlon (Bike)",
    build: [["threshold"], ["vo2"], ["sweet"]],
    specialty: [["threshold"], ["sweet"], ["tempo"]],
  },
  {
    id: "tri_half",
    group: "Triathlon (Bike Split)",
    name: "Half Distance Triathlon (70.3 Bike)",
    build: [["tempo"], ["sweet"], ["threshold"]],
    specialty: [["tempo"], ["sweet"], ["endurance"]],
  },
  {
    id: "tri_full",
    group: "Triathlon (Bike Split)",
    name: "Full Distance Triathlon (140.6 Bike)",
    build: [["endurance"], ["tempo"], ["sweet"]],
    specialty: [["tempo"], ["endurance"], ["sweet"]],
  },
  // Running, with the bike in between
  {
    id: "run_5k",
    group: "Running",
    name: "5K",
    build: [["endurance"]], // The bike is only for easy rides.
    specialty: [["endurance"]],
  },
  {
    id: "run_10k",
    group: "Running",
    name: "10K",
    build: [["endurance"]], // The bike is only for easy rides.
    specialty: [["endurance"]],
  },
  {
    id: "run_half",
    group: "Running",
    name: "Half Marathon",
    build: [["endurance"]], // The bike is only for easy rides.
    specialty: [["endurance"]],
  },
  {
    id: "run_marathon",
    group: "Running",
    name: "Marathon",
    build: [["endurance"]], // The bike is only for easy rides.
    specialty: [["endurance"]],
  },
];

// ============================================================================
// 2. IN-APP RAMP TEST GENERATOR & MAP CALCULATOR
// ============================================================================
export function createRampTestWorkout(estimatedFtp = 200) {
  const steps = [
    { name: "Warmup Spin", durationSec: 300, pctFtp: 46, cadenceTarget: "85-95" },
    ...Array.from({ length: 28 }, (_, i) => ({
      name: `Step ${i + 1} (${52 + i * 6}% FTP)`,
      durationSec: 60,
      pctFtp: 52 + i * 6,
      cadenceTarget: "85-95",
    })),
    { name: "Cooldown Spin", durationSec: 300, pctFtp: 42, cadenceTarget: "80-90" },
  ];
  const test = {
    ...buildWorkout({
      id: "aero-ramp-test",
      name: "Aero Ramp Test",
      source: "Aero",
      level: 5.0,
      tags: ["Aero", "Ramp Test", "FTP"],
      description:
        "Gets harder every minute. Press Done when it’s too hard.",
      intervals: steps,
    }),
    isRampTest: true,
    estimatedFtp,
  };
  const { tss, ifVal, avgWatts } = workoutStats(test);
  return { ...test, tss, ifVal, avgWatts };
}

/** The intervals of a ramp test for a rider who can't go on after `elapsed` seconds, or
 * null outside its ramp. In a ride that goes on with easy riding, that part gets the time
 * of the steps that are left, so the ride keeps its length. */
export function endRamp({ isRampTest }, intervals, elapsed) {
  const { currentIdx: at } = stepAt(intervals, elapsed);
  const isStep = (b) => b.name.startsWith("Step ");
  if (!isRampTest || !isStep(intervals[at])) return null;
  const after = intervals.findLastIndex(isStep) + 1;
  const before = intervals.slice(0, at);
  const seconds = (list) => list.reduce((n, b) => n + b.durationSec, 0);
  const ridden = elapsed - seconds(before);
  const left = seconds(intervals.slice(at, after)) - ridden;
  const [next, ...rest] = intervals.slice(after);
  return [
    ...before,
    ...(ridden ? [{ ...intervals[at], durationSec: ridden }] : []),
    next.name === "Easy" ? { ...next, durationSec: next.durationSec + left } : next,
    ...rest,
  ];
}

/** Where the ramp test starts for riders who don't know their FTP, and what
 * their rides use until then. It is on the low side: from a start that is too
 * high the test ends before it has measured enough. */
export function guessFtp(weightKg = 75, experience = "intermediate") {
  const perKg = { beginner: 1.8, experienced: 3.2 }[experience] ?? 2.5;
  return Math.max(60, Math.round((Math.min(weightKg, 100) * perKg) / 5) * 5);
}

export function calculateRampTestResult(samples, ftpToMapRatio = 0.75) {
  if (!samples || samples.length < 60) return null;
  const startIdx = samples.length >= 360 ? 300 : 0;
  // The ramp ends where its target goes down, unless the rider changed the intensity.
  // After it there can be easy riding. The targets are in whole watts.
  const goesOn = ([, , , , , target, intensity], [, , , , , before, was]) =>
    !(target > 0 && before > 0) || (intensity === was ? target >= before : target / intensity >= (before / was) * 0.97);
  let endIdx = startIdx + 1;
  while (endIdx < samples.length && goesOn(samples[endIdx], samples[endIdx - 1])) endIdx++;
  const watts = samples.slice(startIdx, endIdx).map((s) => Number(s[1]) || 0);
  if (watts.length < 60) return null;

  let windowSum = 0;
  let best60Sum = 0;
  let measured = 0;
  for (let i = 0; i < watts.length; i++) {
    windowSum += watts[i];
    const power = samples[startIdx + i][1];
    measured = Number.isFinite(power) && power >= 0 ? measured + 1 : 0;
    if (i >= 60) windowSum -= watts[i - 60];
    if (measured >= 60 && windowSum > best60Sum) best60Sum = windowSum;
  }
  const mapWatts = Math.round(best60Sum / 60);
  const ratio = Math.max(0.68, Math.min(0.8, Number(ftpToMapRatio) || 0.75));
  const calculatedFtp = Math.max(50, Math.min(600, Math.round(mapWatts * ratio)));
  const hrs = samples.map((s) => s[2]).filter((h) => h != null && h > 40);
  const peakHr = hrs.length ? Math.max(...hrs) : null;

  return {
    mapWatts,
    ratio,
    calculatedFtp,
    peakHr,
    sufficientData: endIdx >= 420 && mapWatts > 0,
  };
}

// ============================================================================
// 3. W/KG COHORT STARTING PROGRESSION LEVELS
// ============================================================================
export function defaultProgressionLevels(ftp = 200, weightKg = 75, experience = "intermediate") {
  const wkg = ftp / Math.max(35, weightKg);
  if (experience === "beginner" || wkg < 2.3) {
    return { endurance: 2.2, tempo: 1.8, sweet: 1.6, threshold: 1.5, vo2: 1.2, anaerobic: 1.0, sprint: 1.2 };
  }
  if (experience === "experienced" || wkg >= 3.6) {
    return { endurance: 5.0, tempo: 4.5, sweet: 4.5, threshold: 4.0, vo2: 3.5, anaerobic: 3.2, sprint: 3.5 };
  }
  return { endurance: 3.5, tempo: 3.0, sweet: 3.0, threshold: 2.6, vo2: 2.4, anaerobic: 2.2, sprint: 2.4 };
}

// ============================================================================
// 4. OFFLINE NORMALIZED LOAD (CTL / ATL / RATIO) & TRAFFIC LIGHT READINESS
// ============================================================================
export function addDaysStr(isoDate, deltaDays) {
  const d = new Date(isoDate + "T12:00:00");
  d.setDate(d.getDate() + deltaDays);
  return dayKey(0, d.getTime());
}

/** The load of each day, from Aero's rides and the activities that only another app has. */
export function loadByDay(logs, activities) {
  const tssByDay = new Map();
  for (const l of logs) {
    if (!l.dateLabel || l.tss == null) continue;
    tssByDay.set(l.dateLabel, (tssByDay.get(l.dateLabel) || 0) + Number(l.tss));
  }
  for (const a of activities) {
    if (!a.day || a.tss == null) continue;
    // Without its time, only the load can say that it's a ride from Aero (sameRide in outside.mjs).
    const duplicate = !(a.start && a.seconds) && logs.some(
      (l) => l.dateLabel === a.day && Math.abs((l.tss || 0) - Number(a.tss)) <= 8,
    );
    if (!duplicate) {
      tssByDay.set(a.day, (tssByDay.get(a.day) || 0) + Number(a.tss));
    }
  }
  return tssByDay;
}

// Normalized EWMA (alpha = 1 - exp(-1/tau)) so steady-state ATL / CTL == 1.0
export const aCtl = 1 - Math.exp(-1 / 42);
export const aAtl = 1 - Math.exp(-1 / 7);

/** Days until fitness, which starts at zero, says something about form. */
export const FORM_AFTER = 42;

/** The last week is compared with the eight before it, or with four at least. */
const USUAL = 56;
const LEAST_USUAL = 28;
/** Whether the last week was harder than usual. `loads` has every day, today last. With too
 * few days nobody can tell, and it may have been. */
export function hardWeek(loads) {
  const sum = (list) => list.reduce((total, x) => total + x, 0);
  const before = loads.slice(-7 - USUAL, -7);
  return before.length < LEAST_USUAL || sum(loads.slice(-7)) > (1.1 * 7 * sum(before)) / before.length;
}
/** Form that is low, also for this fitness: hard training makes the form of everybody negative. */
export const isLowForm = (form, fitness) => form <= -Math.max(15, 0.3 * fitness);

export function computeLocalLoadState(logs = [], activities = [], todayStr = dayKey(), wellness = null) {
  const tssByDay = loadByDay(logs, activities);
  const first = [...tssByDay.keys()].sort()[0] ?? todayStr;
  let ctl = 0;
  let atl = 0;
  let ctl7Ago = 0;
  for (let offset = -Math.max(7, daysBetween(first, todayStr)); offset <= 0; offset++) {
    const dk = addDaysStr(todayStr, offset);
    const load = tssByDay.get(dk) || 0;
    ctl = ctl * (1 - aCtl) + load * aCtl;
    atl = atl * (1 - aAtl) + load * aAtl;
    if (offset === -7) ctl7Ago = ctl;
  }

  const hasIcuToday = wellness?.day === todayStr && wellness.ctl != null && wellness.atl != null;
  const effCtl = hasIcuToday ? Number(wellness.ctl) : ctl;
  const effAtl = hasIcuToday ? Number(wellness.atl) : atl;
  const hasLoad = hasIcuToday || effCtl > 0.1 || effAtl > 0.1;
  // Until then, normal training would look like far too much of it.
  const hasForm = hasLoad && (hasIcuToday || daysBetween(first, todayStr) >= FORM_AFTER);
  const tsb = Math.round(effCtl - effAtl);
  const loadRatio = hasForm ? +(effAtl / Math.max(effCtl, 15.0)).toFixed(2) : 1.0;
  // Intervals.icu also knows the load of days without an activity that Aero can see.
  const theirs = new Map((hasIcuToday ? (wellness.past ?? []) : []).map((d) => [d.day, d.load]));
  const from = [first, ...theirs.keys()].sort()[0];
  const loads = Array.from({ length: Math.max(0, daysBetween(from, todayStr)) + 1 }, (_, i) => addDaysStr(from, i)).map(
    (day) => theirs.get(day) ?? tssByDay.get(day) ?? 0,
  );
  const hard = hasForm && hardWeek(loads);
  const localRamp = hasLoad ? +(ctl - ctl7Ago).toFixed(1) : "—";

  return {
    source: hasIcuToday ? "Intervals.icu" : "Local",
    ctl: hasLoad ? Math.round(effCtl) : "—",
    atl: hasLoad ? Math.round(effAtl) : "—",
    tsb: hasForm ? tsb : "—",
    loadRatio,
    /** The last week was harder than usual. */
    hardWeek: hard,
    /** And it was too much. */
    lowForm: hard && isLowForm(tsb, effCtl),
    sleepHrs: wellness?.day === todayStr && wellness.sleepSecs ? +(wellness.sleepSecs / 3600).toFixed(1) : "—",
    hrv: wellness?.day === todayStr && wellness.hrv != null ? Math.round(wellness.hrv) : "—",
    rhr: wellness?.day === todayStr && wellness.restingHR != null ? Math.round(wellness.restingHR) : "—",
    rampRate: wellness?.day === todayStr && wellness.rampRate != null ? wellness.rampRate : localRamp,
  };
}

/** The answers to the question before a ride that mean a rider needs rest. */
export const isTired = (feeling) => feeling === "tired" || feeling === "exhausted";

export function evaluateReadiness(loadState, recentLogs = [], tiredFlag = false) {
  const brief = [];
  let risk = 0;
  const now = Date.now();

  // First, so that the rider's own answer is the reason shown.
  const saidTooHard = recentLogs.some(
    (l) => l.failureCauseCode === "too_hard" && now >= l.start && now - l.start < 48 * 3600e3,
  );
  if (saidTooHard) {
    risk += 1.0;
    brief.push("Last ride was too hard");
  }
  if (loadState.hardWeek && loadState.loadRatio > 1.25) {
    const delta = (loadState.loadRatio - 1.25) * 3.5;
    risk += delta;
    brief.push("Hard training lately");
  }
  if (loadState.lowForm) {
    risk += 0.9;
    brief.push("Low form");
  }
  // Against the rider's own normal: recoverySigns (recovery.mjs).
  if (loadState.shortSleep) {
    risk += 1.2;
    brief.push("Short sleep");
  }
  if (loadState.lowHrv) {
    risk += 0.9;
    brief.push("Low heart rate variability");
  }
  if (loadState.highRhr) {
    risk += 0.9;
    brief.push("High resting heart rate");
  }
  const hard36h = recentLogs.some(
    (l) => now >= l.start && now - l.start < 36 * 3600e3 && (l.rpe >= 8 || l.ifVal >= 0.9),
  );
  if (hard36h) {
    risk += 0.85;
    brief.push("Recent hard ride");
  }
  const illnessTag = recentLogs.some(
    (l) =>
      now - l.start < 48 * 3600e3 &&
      (l.failureCauseCode === "illness" || l.failureCauseCode === "sleep"),
  );
  if (illnessTag) {
    risk += 1.6;
    brief.push("Sick or slept badly lately");
  }
  if (tiredFlag) {
    risk += 1.1;
    brief.push("Feeling tired");
  }

  const state = risk >= 1.9 ? "RED" : risk >= 0.85 ? "YELLOW" : "GREEN";
  return {
    state,
    brief: state === "GREEN" ? "" : brief[0] || "",
  };
}

// ============================================================================
// 5. PERIODIZED TRAINING PLAN GENERATOR
// ============================================================================
/** `event` is the number of days before the event in the last week, or 0 without one. Every
 * `cycle` weeks, one is easy. */
function allocatePhases(totalWeeks, disciplineId, event, cycle) {
  if (isRunning(disciplineId)) {
    const taper = taperWeeks(disciplineId, totalWeeks, event);
    const rem = totalWeeks - taper;
    const specialty = rem < 6 ? Math.min(2, Math.floor(rem / 2)) : Math.max(2, Math.round(rem * 0.28));
    const build = rem < 6 ? rem - specialty : Math.max(2, Math.round(rem * 0.35));
    return { base: rem - build - specialty, build, specialty, taper };
  }
  if (disciplineId === "general_fitness" && !event) {
    const base = Math.max(4, Math.round(totalWeeks * 0.55));
    return { base, build: Math.max(0, totalWeeks - base), specialty: 0, taper: 0 };
  }
  // The taper takes 7 to 14 days, also when the event is in the middle of a week.
  const taper = totalWeeks >= 16 || (event && event < 7) ? 2 : 1;
  // The phases share the weeks of training. An easy week ends one, and never begins it.
  const rem = totalWeeks - taper;
  const easy = easyWeeks(rem, cycle, taper);
  const hard = rem - easy.length;
  const specialty = hard < 5 ? 0 : Math.min(6, Math.max(2, Math.round(hard * 0.3)));
  const most = Math.min(8, Math.max(3, Math.round(hard * 0.37)));
  const build = hard - specialty - most < 2 ? hard - specialty : most;
  const until = (weeks) => Array.from({ length: rem }, (_, i) => i + 1).filter((week) => week - easy.filter((w) => w <= week).length <= weeks).length;
  const [first, second] = [until(hard - specialty - build), until(hard - specialty)];
  return { base: first, build: second - first, specialty: rem - second, taper };
}

function workoutMatchesCategory(w, cat) {
  if (w.isRampTest || (!w.least && /\b(?:ftp|ramp) test\b/i.test(w.name))) return false;
  if (w.least) return kindOf(w) === cat;
  if (cat === "recovery") return w.zone === 1;
  if (cat === "endurance") return w.zone === 2 && w.peak <= 78;
  if (cat === "tempo") return w.zone === 3 && !w.isSweetSpot;
  if (cat === "sweet") return w.isSweetSpot || (w.zone === 3 && w.peak >= 85 && w.peak <= 105);
  if (cat === "threshold") return w.zone === 4;
  if (cat === "vo2") return w.zone === 5;
  if (cat === "anaerobic") return w.zone === 6 || (w.zone === 5 && w.peak >= 120);
  if (cat === "sprint") return w.zone === 7 || w.zone === 6;
  return true;
}

/** The hours in a week that a rider can start with when no rides tell more. */
const START_HOURS = { beginner: 6, intermediate: 10, experienced: 15 };
/** What the rider should know before a plan starts with too much, or "". `minutes` is the
 * time of its weeks, `recent` that of the last four on the bike (recentMinutes in outside.mjs),
 * and `others` that of the runs and swims in them: who runs a lot is used to training. */
export function startWarning({ minutes, days, experience, recent, others = 0 }) {
  const usual = (START_HOURS[experience] ?? START_HOURS.intermediate) * 60;
  const all = (recent ?? 0) + others;
  if (minutes > (recent == null ? Math.max(usual, 1.5 * all) : Math.max(1.5 * all, all + 120, usual / 2)))
    return recent != null && all > 0
      ? `That’s a big step up from about ${Math.round(all / 30) / 2} h a week. Start with less, and add more later.`
      : "That’s a lot to start with. Begin with less, and add more later.";
  return experience === "beginner" && days === 7 ? "A rest day every week helps." : "";
}

/** The longest ride that these goals need, in minutes. The events take hours. */
const LONG_GOALS = { gran_fondo: 180, xc_marathon: 180, tri_half: 180, tri_full: 240 };
/** A good long ride for a goal, in minutes, unless the rider says otherwise. */
const GOOD_LONG = { climbing_road: 150, rolling_road: 150, time_trial: 120, criterium: 120, xc_olympic: 120, tri_olympic: 120, ...LONG_GOALS };
export const goodLong = (disciplineId) => GOOD_LONG[disciplineId] ?? 90;
/** The goals with some tempo in every second long ride, as their events have it for hours */
const LONG_TEMPO = ["climbing_road", "rolling_road", "gran_fondo", "xc_marathon"];
/** What the rider should know when the `longest` ride of a plan is short for its goal, or "". */
export function longWarning({ disciplineId, longest }) {
  const needed = LONG_GOALS[disciplineId];
  return needed > longest ? `This goal needs long rides. One of ${needed / 60} h or more a week helps.` : "";
}

/** How long a long, easy ride is in each week of training. It grows by 10% a week at most, up
 * to its `full` length, which it has for the last quarter of them. What the rider is used to
 * (`from`) and an hour and a half are fine from the start. */
const USED_TO = 90;
function longTime(full, { week, weeks, from = 0 }) {
  const steps = Math.max(1, Math.round(0.75 * (weeks - 1)));
  const start = Math.min(full, Math.max(full * Math.max(0.7, 1.1 ** -steps), from, USED_TO));
  return Math.min(full, Math.ceil((start + (full - start) * Math.min(1, week / steps)) / 15) * 15);
}

export { MOST_WORK };
const LEVELS_A_WEEK = 0.5;
const HARD = ["sweet", "threshold", "vo2", "anaerobic", "sprint"];
/** How long a ride of the taper is, `left` days before its end. About half the time with the
 * same power keeps a rider's fitness and takes the fatigue away. Right before an event, no
 * ride is long. */
function taperTime(minutes, { hard, left, event }) {
  const most = !event || left > 3 ? LONGEST : left > 1 ? 60 : SHORTEST;
  const time = Math.min(most, Math.round((minutes * (left > 7 ? 0.7 : 0.5)) / 15) * 15);
  return Math.min(minutes, Math.max(hard ? 45 : SHORTEST, time));
}

/** What a ride of an easy week aims for. These weeks rest from the intensity and keep building
 * the aerobic base, so all their rides are endurance at the rider's `level`. For some relief on
 * every day, they stay a little under the intensity `before`, of that day in training. */
const aimEasy = (minutes, level, before = 1) => ({
  intensity: Math.max(0.56, Math.min(enduranceLimit(minutes), steadyAt(level, minutes), 0.95 * before)),
});

/** A short ride for the day before an event, or two days before it: five minutes at VO₂ max, or a
 * few harder starts for events that have many of them. */
const openerFor = ({ id, group }) =>
  ["Triathlon (Bike Split)", "Running", "General Fitness"].includes(group) ? null
  : ["criterium", "cyclocross", "short_track_xc", "gravity"].includes(id) ? "aero-neowise" : "aero-spindle-galaxy";

/** How long the intervals of a kind are for some goals, in minutes, and the style that they have.
 * Short ones of VO₂ max come in rows with little rest, so they have more `power` at least. */
const CUTS = {
  "threshold:long": { minutes: [8, 20], styles: ["Sustained"] },
  "threshold:over": { styles: ["Over-unders"] },
  "sweet:long": { minutes: [12, 25] },
  "vo2:long": { minutes: [3, 5] },
  "vo2:short": { minutes: [0.5, 0.7], power: 115 },
  "anaerobic:long": { minutes: [0.75, 1.2] },
  "anaerobic:short": { minutes: [0.4, 0.75] },
};
/** The cut of a planned ride, for another one in its place */
export const cutOf = (w) => (styleOf(w) === "Over-unders" ? CUTS["threshold:over"] : null);
/** What speaks against a workout that isn't cut like that */
const notCut = (w, { minutes }, cut) =>
  (cut.minutes ? 8 * Math.max(0, Math.log(cut.minutes[0] / minutes), Math.log(minutes / cut.minutes[1])) : 0) +
  (cut.styles && !cut.styles.includes(styleOf(w)) ? 1.5 : 0);

/** What a ride of `limit` minutes aims for. Within a block of weeks the work and its
 * intervals get longer. The next block adds power. `progress` counts both steps, and `end`
 * is the first level that is too much. */
function aimFor(category, limit, progress, weekRole, experience, cut) {
  const kind = PROGRESS[category];
  if (!kind) {
    const easy = weekRole === "Build" ? progress.easy + 0.1 * progress.part : 0.52;
    return { intensity: category === "recovery" ? 0.5 : easy };
  }
  const at = ([from, to], level) => from + ((to - from) * (Math.min(10, level) - 1)) / 9;
  const most = Math.min(MOST_WORK[experience][category], kind.share * limit);
  const { start, longer, longerInAll, harder, harderInAll, end } = progress;
  const lengths = cut?.minutes ?? kind.minutes;
  const top = 1 + (9 * (most - kind.work[0])) / (kind.work[1] - kind.work[0]);
  // A long plan takes smaller steps, so that it doesn't run out of them.
  const step = Math.max(0, Math.min(LEVELS_A_WEEK, (top - start) / Math.max(1, longerInAll)));
  const goalAt = (longer, harder) => {
    const work = Math.min(most, at(kind.work, start + step * longer));
    return {
      most,
      work,
      minutes: Math.min(work, at(lengths, start + Math.max(step, LEVELS_A_WEEK / 2) * longer)),
      power: Math.min(kind.power[1], Math.max(cut?.power ?? 0, at(kind.power, 1 + (start - 1) / 3)) + kind.step * harder),
    };
  };
  let pace = 1;
  while (pace > 0.1 && difficulty(goalAt(pace * longerInAll, pace * harderInAll), category) > end - 0.2) pace -= 0.05;
  const goal = goalAt(pace * longer, pace * harder);
  const { work } = goal;
  // Before an event: half the work.
  return weekRole === "Taper" ? { ...goal, work: work / 2, minutes: goal.minutes / 2 } : goal;
}

const sorted = new WeakMap();
/** The workouts of a category with their effort. Sorting out thousands of workouts
 * only once keeps the sliders smooth. */
function workoutsIn(library, category, limit) {
  const known = sorted.get(library) || {};
  sorted.set(library, known);
  const key = category + "/" + limit;
  return (known[key] ??= library
    .filter((w) => !w.isTrainerTest && w.durationMin > 0 && workoutMatchesCategory(w, category))
    .filter((w) => shortest(w) <= limit)
    .flatMap((base) => {
      // The intervals of a hard ride don't grow with the day without end. Endurance riding fills
      // the rest of it, or the day would get an easier kind of ride instead. Tempo is also a part
      // of long rides.
      if (base.longest && limit > base.longest) return category === "tempo" || (HARD.includes(category) && limit > maxMinutes[category]) ? [fillUp(base, limit)] : [];
      const built = fitWorkout(base, limit);
      if (built.durationMin !== limit && base.durationMin < limit) return [];
      if (!PROGRESS[category] || base.durationMin >= limit) return [built];
      const fixed = fitWorkout(base, limit, true);
      return fixed === built ? [built] : [built, fixed];
    })
    .map((w) => {
      if (!workoutMatchesCategory(w, category) || w.durationMin > limit) return null;
      if (!PROGRESS[category]) return category === "recovery" || easyEnough(w) ? { w } : null;
      if (!withinLoad(w.intervals, category)) return null;
      const effort = intervalEffort(w, category);
      return {
        w,
        effort,
        level: effort.work && (w.structure ? w.level : difficulty(effort, category)),
        core: minutesFrom(w, PROGRESS[category].core) / effort.work,
        tooMuch: Object.fromEntries(
          Object.entries(MOST_WORK).map(([experience, most]) => [
            experience,
            overBudget(w, category, most),
          ]),
        ),
        logWork: Math.log(effort.work),
        logMinutes: Math.log(effort.minutes),
      };
    })
    .filter((entry) => entry && (!entry.effort || entry.effort.work)));
}

/** `library` has the workouts, `fits` says which are allowed, `cut` how the intervals of this
 * category should be (CUTS), and
 * `last` has the effort of the latest ride in each category. The intensity of the
 * whole ride stays `below` the given one, if it has intervals. `levels` are the rider's: no
 * ride is too much for them (tooMuchFor). `only` looks for nothing but this category. */
export function pickWorkout({ library, fits, category, limit, aim, recent, last, experience, levels = {}, below = 9, only = false, rider = {}, cut = null }) {
  const fallbacks = {
    sprint: ["sprint", "anaerobic", "vo2"],
    anaerobic: ["anaerobic", "vo2", "threshold"],
    vo2: ["vo2", "anaerobic", "threshold"],
    threshold: ["threshold", "sweet", "tempo"],
    sweet: ["sweet", "tempo", "threshold"],
    tempo: ["tempo", "sweet", "endurance"],
    endurance: ["endurance", "recovery"],
    recovery: ["recovery", "endurance"],
  }[category] || [category, "endurance"];

  for (const cat of only ? [category] : new Set([...fallbacks, "endurance", "recovery"])) {
    const goal = aim(cat);
    const goalWork = Math.log(goal.work);
    const goalMinutes = Math.log(goal.minutes);
    const before = last[cat];
    const levelBefore = before && difficulty(before, cat);
    // Only the levels compare with intervals that were cut in another way.
    const likeBefore = (before?.cut ?? null) === (cat === category ? cut : null);
    const end = tooMuchFor(experience, levels[cat]);
    // Some workouts of a category are of another kind.
    const beyond = (w, level) =>
      Math.round(level * 10) / 10 >= end || (PROGRESS[kindOf(w)] && w.level >= tooMuchFor(experience, levels[kindOf(w)]));
    const goalLevel = goal.minutes ? difficulty(goal, cat) : 0;
    // A long plan can stay at a level for a week.
    const more = before ? Math.min(0.1, goalLevel - levelBefore) : 0;
    const full =
      before && likeBefore &&
      (levelBefore >= end - 0.4 ||
        (Math.min(goal.work, before.work) >= goal.most * 0.88 && goal.power <= before.power + PROGRESS[cat].step / 2));
    let best = null;
    let least = Infinity;
    for (const { w, effort, level, core, tooMuch, logWork, logMinutes } of workoutsIn(library, cat, limit)) {
      // Rather an easier kind of ride than too much for this rider.
      if (!fits(w) || (goal.minutes && (tooMuch[experience] || beyond(w, level)))) continue;
      // Fixed files can be shorter. Only compare prescriptions that have actually been built.
      let off = (3 * (limit - w.durationMin)) / limit;
      if (/~f1@/.test(w.id)) off += .35;
      // Style affinity can reduce the score, so defer pruning personalized candidates.
      if (!rider.variety && off >= least) continue;
      if (goal.minutes) {
        if (cut && cat === category) off += notCut(w, effort, cut);
        off +=
          4 * Math.abs(logWork - goalWork) +
          1.5 * Math.abs(logMinutes - goalMinutes) +
          (0.8 * Math.abs(effort.power - goal.power)) / PROGRESS[cat].step;
        if (effort.minutes > PROGRESS[cat].minutes[1] * 1.1) off += 3;
        off += 4 * Math.max(0, 0.7 - core);
        // What is far above the goal leaves nothing for the weeks after it.
        off += 5 * Math.max(0, level - goalLevel - 0.4);
        // A plan that adapts asks for a level (adapt.mjs).
        if (goal.level) off += 6 * Math.max(0, Math.abs(w.level - goal.level) - 0.2);
        // Not easier than the last one, and no big jump.
        if (before) {
          const step = level - levelBefore;
          if (full) {
            // No room for more: another workout that is about as hard.
            off += 6 * Math.max(0, step - 0.4, -step - 0.1);
          } else if (!likeBefore) {
            off += 6 * Math.max(0, step - 0.7, -0.1 - step);
          } else {
            if (effort.work < before.work * 0.95) off += 2;
            // 3x15 may follow 2x20: a little shorter, but more in all.
            const longer = effort.work >= before.work * 1.08;
            if (effort.minutes < before.minutes * (longer ? 0.7 : 0.95)) off += 2;
            if (effort.power < before.power - PROGRESS[cat].step / 4) off += 2;
            off += 6 * Math.max(0, step - 0.7, -0.1 - step) + (step < more ? 2 : 0);
          }
        }
      } else {
        off += Math.abs(w.ifVal - goal.intensity) * 40;
      }
      // The same workout may come back, but not three times in a row.
      if(rider.variety){
        off+=fitEvidence(w,rider)-preference(w,rider.variety)*.45;
        const prev=findWorkout(library,recent[cat]?.[0]);
        if (prev && w.structure && signature(prev) === signature(w)) off += 2;
        if(prev&&styleOf(prev)===styleOf(w)&&rider.variety.mode!=="Familiar")off+=rider.variety.mode==="Adventurous"?.8:.25;
      }
      for (const id of recent[cat] || []) if (id === w.id) off += 3;
      if (recent[cat]?.[0] === w.id) off += recent[cat][1] === w.id ? 20 : 1;
      if (off >= least) continue;
      if (goal.minutes) {
        const { ifVal } = w;
        if (ifVal > below || reserve(w.intervals, rider) < RESERVE_FLOOR) continue;
        off += .1 * (1 - responseScore(w.intervals, cat, effort.work * 60, rider));
        // The whole ride should feel like the last one too, not only its intervals.
        if (before?.limit === limit) off += 40 * Math.max(0, Math.abs(ifVal - before.ifVal) - 0.04);
        if (off >= least) continue;
      }
      [least, best] = [off, w];
    }
    if (best) return [best, cat];
  }
  return [];
}

/** The seven days to choose from for a ride: from today on, or the week of a planned ride
 * that moves (`from`). */
export function daysToPick(today, from) {
  const later = from && daysBetween(today, from) >= 7;
  const first = later ? addDaysStr(from, -((new Date(from + "T12:00:00").getDay() + 6) % 7)) : today;
  return Array.from({ length: 7 }, (_, i) => addDaysStr(first, i));
}
/** The first of them without a ride, or else tomorrow. A ride that moves goes to the
 * nearest one, rather later than earlier. Without one, it stays until the rider chooses. */
export function freeDay(plans, today, from) {
  const days = daysToPick(today, from);
  const free = days.filter((day) => !plans[day]);
  if (!from) return free[0] ?? days[1];
  const away = (day) => Math.abs(daysBetween(from, day));
  return free.sort((a, b) => away(a) - away(b) || (a < b ? 1 : -1))[0] ?? from;
}

export const daysBetween = (from, to) =>
  Math.round((new Date(to + "T12:00:00") - new Date(from + "T12:00:00")) / 86400e3);
const daysApart = (a, b) => Math.min((a - b + 7) % 7, (b - a + 7) % 7);

/** Days and limits for a plan from before riders chose them, and for a first plan. */
export function defaultDayMinutes({
  weeklyHours = 5,
  firstWorkoutDay = 2,
  longRideDays = [6, 0],
  restDays = [1],
} = {}) {
  const order = Array.from({ length: 7 }, (_, i) => (firstWorkoutDay + i) % 7);
  const open = order.filter((d) => !restDays.includes(d));
  const rides = weeklyHours <= 3.5 ? 3 : weeklyHours <= 6.5 ? 4 : weeklyHours <= 9.5 ? 5 : 6;
  const spaced = [2, 4, 3, 5, 1, 6].map((n) => (firstWorkoutDay + n) % 7);
  const long = order.filter((d) => longRideDays.includes(d));
  const days = [...new Set([open[0], ...long, ...spaced])]
    .filter((d) => open.includes(d))
    .slice(0, rides);
  const share = (d) => (long.includes(d) ? 1.5 : 1);
  const minutes = (weeklyHours * 60) / days.reduce((n, d) => n + share(d), 0);
  return Object.fromEntries(
    days.map((d) => [d, Math.max(30, Math.min(LONGEST, Math.floor((minutes * share(d)) / 15) * 15))]),
  );
}

/** Which day gets the long ride, and which get hard rides: apart from each other,
 * and away from the long ride where possible. */
function shapeWeek(rideDays, mostHard, long, spare = [], alsoCosts = () => 0) {
  const days = [6, 0, 5, 4, 3, 2, 1].filter((d) => rideDays.includes(d));
  let hard = [];
  let best = -1;
  for (let set = 0; set < 128; set++) {
    const some = days.filter((d) => (!long.includes(d) || spare.includes(d)) && (set >> d) & 1);
    if (some.length > mostHard || some.some((a) => some.some((b) => a !== b && daysApart(a, b) < 2)))
      continue;
    // A hard ride next to the long one is only for a week without better days.
    const near = some.filter((d) => long.some((l) => l !== d && daysApart(d, l) < 2)).length;
    if (near > 1) continue;
    const score = some.length * 10 - near * (some.length > 2 ? 11 : 5) - alsoCosts(some);
    if (score > best) [best, hard] = [score, some];
  }
  // Only long days: all but the first of them can have intervals.
  if (!hard.length && !spare.length && long.length > 1)
    return shapeWeek(rideDays, mostHard, long, long.slice(1), alsoCosts);
  const afterLong = (d) => (d - (long[0] ?? 0) + 7) % 7;
  return { days, long, hard: hard.sort((a, b) => afterLong(a) - afterLong(b)) };
}

const SHORTEST = 30;
const LONGEST = 240;
export const dayLimit = (m) => Math.max(SHORTEST, Math.min(LONGEST, Math.floor(m / 15) * 15));
/** Divides the minutes of a week between its days, in steps of 15 minutes. */
function shareTime(total, wanted) {
  const share = {};
  let open = Object.keys(wanted);
  let left = total;
  let fixed;
  do {
    const sum = open.reduce((n, d) => n + wanted[d], 0);
    for (const d of open) share[d] = (left * wanted[d]) / sum;
    const short = open.filter((d) => share[d] < SHORTEST);
    fixed = short.length ? short : open.filter((d) => share[d] > LONGEST);
    for (const d of fixed) left -= share[d] = short.length ? SHORTEST : LONGEST;
    open = open.filter((d) => !fixed.includes(d));
  } while (fixed.length && open.length);
  const minutes = Object.fromEntries(Object.keys(share).map((d) => [d, Math.floor(share[d] / 15) * 15]));
  const lost = (d) => share[d] - minutes[d];
  const next = Object.keys(share).sort((a, b) => lost(b) - lost(a));
  let over = Math.round((total - Object.values(minutes).reduce((n, m) => n + m, 0)) / 15);
  for (const d of next) if (over-- > 0) minutes[d] += 15;
  return minutes;
}

/** The easy weeks among `weeks` of training: about every `cycle` weeks. Before a taper,
 * which is easy too, there are at least two weeks of training. */
function easyWeeks(weeks, cycle, taper) {
  if (!taper) return Array.from({ length: Math.floor(weeks / cycle) }, (_, i) => (i + 1) * cycle);
  let easy = Math.max(0, Math.round((weeks + 1) / cycle) - 1);
  const shortest = Math.floor((weeks - easy) / (easy + 1));
  if (easy && shortest < 2 && Math.ceil((weeks - easy + 1) / easy) <= cycle) easy--;
  // The first blocks are the longer ones, because they are the lightest.
  const training = weeks - easy;
  let week = 0;
  return Array.from({ length: easy }, (_, i) => {
    week += Math.floor(training / (easy + 1)) + (i < training % (easy + 1) ? 1 : 0) + 1;
    return week;
  });
}

const allOf = ({ run, swim, ride }) => Math.round(run + swim + ride);
const pickRunDays = ({ long, hard, second }) => ({ longRun: long, hardRuns: hard, secondRun: second });

/** A running plan can also be made anew `from` a day on: its weeks stay what they are, and
 * its hard rides go on from the rider's levels. `hardBefore`: the day before was hard. `now`
 * is what an athlete with runs or swims does a week (sportWeeks in volume.mjs). */
export function generateTrainingPlan(config, library, progressionLevels = null, { from: first = "", hardBefore = false, rider = config, now = {} } = {}) {
  const {
    startDate = dayKey(),
    // Either the length of the ride on each day, 0=Sun..6=Sat, or the time of a week
    // for `rideDays`, with the longest rides on `longRideDays`.
    dayMinutes: available = defaultDayMinutes(config),
    rideDays = null,
    weeklyHours: hours = 5,
    longRideDays = [],
    longFrom = 0, // The longest ride that the rider is used to (longestRide in outside.mjs)
    totalWeeks: rawWeeks = 12,
    eventDate = "",
    disciplineId = "general_fitness",
    baseStyle = "general",
    experience: chosen = "intermediate",
    mastersMode = false,
    includeRampTest: firstTest = false,
    retest: testAgain = false, // A ramp test in easy weeks
    ftp = 200,
    weightKg = 75,
    runDays = [], // The runs and swims are in sports.mjs.
    swimDays = [],
    longRunDay = null, // For a runner who has one
  } = config;

  const experience = MOST_WORK[chosen] ? chosen : "intermediate";
  let totalWeeks = Math.max(4, Math.min(28, Math.round(Number(rawWeeks) || 12)));
  let lastDays = 0; // Days before the event in the last week
  if (eventDate && eventDate > startDate) {
    const diffDays = Math.round(
      (new Date(eventDate + "T12:00:00") - new Date(startDate + "T12:00:00")) / 86400e3,
    );
    totalWeeks = Math.max(4, Math.min(28, Math.ceil(diffDays / 7)));
    lastDays = diffDays > totalWeeks * 7 ? 0 : diffDays % 7 || 7;
  }

  const from = first > startDate ? first : startDate;
  const current = Math.floor(daysBetween(startDate, from) / 7);
  const discipline = DISCIPLINES.find((d) => d.id === disciplineId) || DISCIPLINES[0];
  const levels = progressionLevels || defaultProgressionLevels(ftp, weightKg, experience);
  const isMastersOrBeginner = mastersMode || experience === "beginner";
  // A plan for a run goes by the running. An edited one keeps the level that it began with.
  const runner = isRunning(discipline.id) ? (config.runLevel ?? runLevel(now.run, discipline.id)) : null;
  const [includeRampTest, retest] = [firstTest, testAgain].map((test) => test && runner === null);
  const cycleLen = mastersMode || (runner === null ? isMastersOrBeginner : runner < 2) ? 3 : 4; // 2:1 vs 3:1
  const phases = allocatePhases(totalWeeks, discipline.id, lastDays, cycleLen);
  const given = Object.fromEntries(Object.entries(available).map(([d, t]) => [d, t > 0 ? Math.min(runner === null ? Infinity : CROSS.most, dayLimit(t)) : 0]));
  const chosenDays = rideDays
    ? [0, 1, 2, 3, 4, 5, 6].filter((d) => rideDays.includes(d))
    : Object.keys(given).map(Number).filter((d) => given[d] > 0);
  let long = [];
  if (chosenDays.length > 1 && runner === null) {
    // The longest day. The weekend goes first when two are equal.
    const longest = [6, 0, 5, 4, 3, 2, 1].reduce((best, d) => (given[d] > (given[best] || 0) ? d : best));
    long = rideDays ? [6, 0, 5, 4, 3, 2, 1].filter((d) => chosenDays.includes(d) && longRideDays.includes(d)) : [longest];
  }
  // With runs or swims, all sports share the days, the time and the hard workouts of a week.
  const sports =
    runDays.length || swimDays.length
      ? sportDays({ rideDays: chosenDays, long, runDays, swimDays, disciplineId: discipline.id, experience, mastersMode, now, level: runner ?? undefined, longOn: longRunDay, runHours: config.runHours })
      : null;
  const days = sports?.ride ?? chosenDays;
  const weekMinutes = rideDays
    ? Math.max(SHORTEST * days.length, Math.min(LONGEST * days.length, Math.floor(hours * 4) * 15))
    : days.reduce((n, d) => n + given[d], 0);
  const weeklyHours = weekMinutes / 60;
  const isPolarized = baseStyle === "polarized";

  const maxKeySessions = Math.min(sports?.hardRides ?? 3, isMastersOrBeginner || days.length <= 4 || weeklyHours <= 4 ? 2 : 3);
  // The hard rides leave good days for the runs. One of them is worth less than a hard run.
  const runsWith = (hard) => runDaysFor(sports.run, { hard, long, wantHard: sports.wantHard, level: sports.level, longOn: longRunDay, pair: sports.pair });
  const costOfRuns = (rides) => {
    const { cost, hard } = runsWith(rides);
    return cost + 6 * (sports.wantHard - hard.length);
  };
  const shape = shapeWeek(days, maxKeySessions, long, [], sports?.run.length ? costOfRuns : undefined);
  // A week by time starts from these lengths. Some goals need more of it for the long ride,
  // when the other rides aren't short already.
  const spare = Math.max(0, Math.min(1, (weekMinutes / days.length - 45) / 30));
  const longShare = LONG_GOALS[discipline.id] ? 1.55 + 0.9 * spare : 1.55;
  const dayMinutes = rideDays
    ? shareTime(
        weekMinutes,
        Object.fromEntries(days.map((d) => [d, long.includes(d) ? longShare : shape.hard.includes(d) ? 1 : 0.9])),
      )
    : Object.fromEntries(Object.entries(given).map(([d, minutes]) => [d, days.includes(+d) ? minutes : 0]));

  const weeks = [];
  const planMap = {};
  const dayMeta = {};
  const recent = {}; // The latest workouts of each category
  const rampWorkout = createRampTestWorkout(ftp);
  let prevDayWasKey = false;

  const easy = easyWeeks(totalWeeks - phases.taper, cycleLen, phases.taper);
  const outline = Array.from({ length: totalWeeks }, (_, wk) => {
    let phase = "Taper";
    if (wk < phases.base) phase = "Base";
    else if (wk < phases.base + phases.build) phase = "Build";
    else if (wk < phases.base + phases.build + phases.specialty) phase = "Specialty";
    const weekRole = phase === "Taper" ? "Taper" : easy.includes(wk + 1) ? "Deload" : "Build";

    return { phase, weekRole };
  });
  // The hard rides of each week. Those that take turns count back from the end of their phase.
  const inPhase = {};
  for (let wk = totalWeeks - 1; wk >= 0; wk--) {
    const { phase, weekRole } = outline[wk];
    const turn = (inPhase[phase] = (inPhase[phase] ?? -1) + (weekRole === "Build"));
    const base = baseStyle === "traditional" ? ["tempo", "endurance", "sweet"] : ["sweet", "threshold", "sweet"];
    const kinds =
      phase === "Base" && !isPolarized ? base.map((kind) => [kind])
      : isPolarized && phase !== "Specialty" ? [["vo2"], ["threshold"], ["endurance"]]
      : phase === "Specialty" ? discipline.specialty : phase === "Taper" ? [] : discipline.build;
    const keys = kinds.map((list) => list[Math.max(0, turn) % list.length]);
    outline[wk].cuts = keys.map((key) => CUTS[key] ?? null);
    outline[wk].keyFocus = keys.map((key) => key.split(":")[0]);
    // Every second long ride near the event has some tempo, also the last one.
    outline[wk].longTempo = LONG_TEMPO.includes(discipline.id) && !isPolarized && ["Build", "Specialty"].includes(phase) && weekRole === "Build";
  }
  outline.filter((week) => week.longTempo).reverse().forEach((week, i) => (week.longTempo = i % 2 === 0));
  // Hard rides keep their length, so they get harder through their intervals. Each kind of
  // ride starts at the rider's level: longer in each week of a block, then more power.
  const progressOf = (cat, wk) => {
    const weeks = [];
    let block = 0;
    outline.forEach(({ weekRole, keyFocus }, i) => {
      if (weekRole === "Deload") block++;
      const has = !PROGRESS[cat] || keyFocus.slice(0, shape.hard.length).includes(cat);
      if (weekRole === "Build" && has && i >= current) weeks.push({ wk: i, block });
    });
    // Two or more weeks at one power before the next step.
    const steps = weeks.map((w, i) => i > 0 && w.block !== weeks[i - 1].block);
    const done = weeks.filter((w) => w.wk <= wk).length;
    const harder = steps.slice(0, done).filter(Boolean).length;
    const allHarder = steps.filter(Boolean).length;
    return {
      start: Math.max(1, Math.min(8, levels[cat] ?? levels.endurance ?? 3)),
      longer: Math.max(0, done - 1 - harder),
      longerInAll: Math.max(0, weeks.length - 1 - allHarder),
      harder,
      harderInAll: allHarder,
      end: tooMuchFor(experience, levels[cat]),
      easy: Math.max(0.56, Math.min(0.64, 0.58 + 0.02 * ((levels.endurance ?? 3) - 3))),
      part: weeks.length > 1 ? Math.max(0, done - 1) / (weeks.length - 1) : 0,
    };
  };
  /** The ride lengths of a week with full time. By time, a hard ride gets what its intervals
   * need, and the other rides get the rest. */
  const wholeWeek = ({ weekRole, keyFocus, cuts }, wk) => {
    if (!rideDays || !days.length) return dayMinutes;
    const needed = {};
    shape.hard.forEach((d, i) => {
      const cat = keyFocus[i];
      if (!PROGRESS[cat] || long.includes(d)) return;
      const most = dayMinutes[d] * 1.1;
      const { work, minutes } = aimFor(cat, most, progressOf(cat, wk), weekRole, experience, cuts[i]);
      const need = 25 + work + (Math.max(1, Math.round(work / minutes)) - 1) * PROGRESS[cat].rest;
      // Give surplus weekly time to aerobic days before sacrificing the intended focus.
      needed[d] = Math.min(maxMinutes[cat], Math.max(dayMinutes[d] * 0.85, Math.min(most, need)));
    });
    const sum = (list, minutes) => list.reduce((n, d) => n + minutes[d], 0);
    const others = days.filter((d) => !needed[d]);
    const more = (weekMinutes - sum(days.filter((d) => needed[d]), needed)) / sum(others, dayMinutes);
    return shareTime(weekMinutes, Object.fromEntries(days.map((d) => [d, needed[d] || dayMinutes[d] * more])));
  };
  /** The lengths of each week. Long, easy rides build up to theirs, and an easy week is like
   * the week before. */
  const lengths = [];
  const training = outline.flatMap(({ weekRole }, wk) => (weekRole === "Build" ? [wk] : []));
  const calm = days.filter((d) => !shape.hard.includes(d));
  outline.forEach((week, wk) => {
    if (wk && week.weekRole !== "Build") return lengths.push(lengths[wk - 1]);
    const minutes = { ...wholeWeek(week, wk) };
    const from = Math.max(longFrom, ...shape.hard.map((d) => minutes[d]));
    for (const d of calm) minutes[d] = longTime(minutes[d], { week: training.indexOf(wk), weeks: training.length, from });
    lengths.push(minutes);
  });
  // Runs and swims take their time from the rides.
  const shared =
    sports &&
    sportWeeks({
      days: sports,
      weeks: outline,
      rides: lengths.map((minutes) => days.reduce((n, d) => n + minutes[d], 0)),
      current: Math.min(current, totalWeeks - 1),
      now,
      config: { ...config, disciplineId: discipline.id, experience },
    });
  shared?.forEach(({ ride }, wk) => {
    lengths[wk] =
      outline[wk].weekRole === "Taper" && wk ? lengths[wk - 1] : runner === null ? fitRides(lengths[wk], ride, long) : longerRides(lengths[wk], ride, sports.run);
  });
  const [firstWeek, fullWeek] = [lengths[Math.min(current, totalWeeks - 1)], lengths.at(-1)];
  const most = (minutes, some = days) => Math.max(0, ...some.map((d) => minutes[d]));
  // On the first day with time for it. Rides before the test are easy.
  const testFits = Object.values(lengths[0]).some((m) => m >= rampWorkout.durationMin);
  let rampDue = false;

  /** The days of later ramp tests: in easy weeks with training after them, four to six weeks
   * apart. On the shortest day with time for it, at least four days after a hard ride, and
   * not on the day before one. */
  const tests = new Set();
  let tested = includeRampTest ? current + 1 : 0;
  const firstDay = new Date(startDate + "T12:00:00").getDay();
  const inWeek = (d) => (d - firstDay + 7) % 7;
  const lastHard = Math.max(...shape.hard.map(inWeek));
  for (const week of retest ? easy.filter((w) => w > current) : []) {
    const more = outline.slice(week).filter((w) => w.weekRole === "Build").length;
    if (week - tested < (tested > 1 ? 4 : 3) || more < 2) continue;
    const minutes = lengths[week - 1];
    const [day] = days
      .filter((d) => minutes[d] >= rampWorkout.durationMin)
      .filter((d) => inWeek(d) + 7 - lastHard >= 4 && !(inWeek(d) === 6 && shape.hard.includes(firstDay)))
      .sort((a, b) => minutes[a] - minutes[b] || inWeek(b) - inWeek(a));
    if (day === undefined) continue;
    tests.add(addDaysStr(startDate, (week - 1) * 7 + inWeek(day)));
    tested = week;
  }

  const opener = eventDate ? findWorkout(library, openerFor(discipline)) : null;
  const openerDay = [1, 2].map((left) => addDaysStr(eventDate || startDate, -left)).find((day) => days.includes(new Date(day + "T12:00:00").getDay()));
  let last = {};
  let aerobic = levels.endurance ?? 3; // The endurance level after the rides so far (levelAfter)
  const usual = {}; // The latest training ride on each day of the week

  for (let wk = 0; wk < totalWeeks; wk++) {
    if (wk === current) last = {}; // From here on they climb.
    const { phase, weekRole, keyFocus, cuts, longTempo } = outline[wk];
    let hardDays = 0;
    const weekDays = [];
    for (let offset = 0; offset < 7; offset++) {
      const dk = addDaysStr(startDate, wk * 7 + offset);
      const dow = new Date(dk + "T12:00:00").getDay();
      const left = eventDate ? daysBetween(dk, eventDate) : (totalWeeks - wk) * 7 - offset;
      // The taper keeps the hard rides, but not in the last three days.
      const sharp = weekRole === "Taper" && left > 3 && shape.hard.includes(dow) && PROGRESS[usual[dow]?.cat] ? usual[dow].cat : "";
      const whole = lengths[wk][dow];
      const limit = weekRole === "Taper" && whole > 0 ? taperTime(whole, { hard: !!sharp, left, event: !!eventDate }) : whole;
      if (dk === from) {
        rampDue = includeRampTest && testFits;
        prevDayWasKey ||= hardBefore;
      }
      if (!(limit > 0) || (eventDate && dk >= eventDate)) {
        prevDayWasKey = false;
        weekDays.push({ date: dk, dow, dayName: DAY_NAMES[dow], workout: null, slot: "Rest" });
        continue;
      }

      const role =
        long.includes(dow) && !shape.hard.includes(dow)
          ? "LONG"
          : shape.hard.includes(dow)
            ? `KEY_${shape.hard.indexOf(dow) + 1}`
            : "ENDURANCE";
      // Rides before `from` are only there for the ones after them.
      const plan = (workout, slot, meta) => {
        const open = dk >= from;
        if (open) {
          planMap[dk] = workout.id;
          dayMeta[dk] = { id: workout.id, phase, week: wk + 1, weekRole, slot, ...meta };
        }
        weekDays.push({ date: dk, dow, dayName: DAY_NAMES[dow], workout: open ? workout : null, slot: open ? slot : "Rest" });
      };
      const planTest = () => {
        rampDue = false;
        hardDays++;
        prevDayWasKey = true;
        // Easy riding after the ramp fills the day.
        plan(fitWorkout(rampWorkout, Math.max(limit, rampWorkout.durationMin)), "Ramp Test", { weekRole: "Assessment", isRampTest: true });
      };
      if (opener && dk === openerDay) {
        plan(opener, "Opener");
        continue;
      }
      const retestDay = !prevDayWasKey && tests.has(dk);
      if (!retestDay && !prevDayWasKey && rampDue && rampWorkout.durationMin <= whole) {
        planTest();
        continue;
      }

      // Easy weeks have full rides, all of them endurance.
      let cat = "endurance";
      let cut = null;
      if (weekRole === "Build") {
        if (role.startsWith("KEY_")) [cat, cut] = [keyFocus[role.at(-1) - 1], cuts[role.at(-1) - 1]];
        else if (longTempo && dow === long[0]) cat = "tempo";
      } else if (weekRole === "Taper") [cat, cut] = [sharp || "recovery", sharp ? usual[dow].cut : null];

      // Hard cross-day spacing guardrail: never place two key-stress rides back to back
      const wantsKey = HARD.includes(cat);
      if ((rampDue || prevDayWasKey || hardDays >= maxKeySessions) && wantsKey) {
        cat = "endurance";
      }

      // Enforce limits on actual workouts, including all category fallbacks.
      const hardAllowed = !rampDue && !prevDayWasKey && hardDays < maxKeySessions && weekRole !== "Deload";
      const hardest = weekRole === "Deload" ? (usual[dow]?.ifVal ?? 9) : 9;
      const fits = (w) => shortest(w) <= limit && (hardAllowed || !w.isKeyStress) && w.ifVal <= hardest;
      const [picked, foundIn] = pickWorkout({
        rider: { ...rider, ftp },
        library,
        fits,
        category: cat,
        limit,
        aim: (c) => (weekRole === "Deload" ? aimEasy(limit, aerobic, usual[dow]?.ifVal) : aimFor(c, limit, progressOf(c, wk), weekRole, experience, c === cat ? cut : null)),
        cut,
        recent,
        experience,
        levels,
        last: weekRole === "Build" ? last : {},
        // A shorter ride has less easy riding around its intervals.
        below: weekRole === "Taper" ? (usual[dow]?.ifVal ?? 9) + 0.03 : 9,
      });
      if (retestDay) {
        // The other rides are the same as without the test.
        if (picked) recent[foundIn] = [picked.id, ...(recent[foundIn] || [])].slice(0, 4);
        planTest();
      } else if (picked) {
        if (weekRole === "Build") {
          usual[dow] = { cat: foundIn, cut: foundIn === cat ? cut : null, ifVal: picked.ifVal };
          if (PROGRESS[foundIn])
            last[foundIn] = { ...intervalEffort(picked, foundIn), limit, ifVal: picked.ifVal, cut: foundIn === cat ? cut : null };
        }
        if (dk >= from && kindOf(picked) === "endurance") aerobic = Math.max(aerobic, Math.min(aerobic + 1, picked.level));
        if (picked.isKeyStress) hardDays++;
        // The label is for the workout found, which may be of another category.
        cat = picked.zone > 2 ? foundIn : picked.zone === 1 ? "recovery" : "endurance";
        recent[foundIn] = [picked.id, ...(recent[foundIn] || [])].slice(0, 4);
        prevDayWasKey = Boolean(picked.isKeyStress);
        const slotLabel =
          role === "LONG"
            ? "Long Ride"
            : role.startsWith("KEY_") && cat !== "endurance" && cat !== "recovery"
              ? `Key ${cat.toUpperCase()}`
              : cat === "recovery"
                ? "Recovery"
                : "Endurance";
        plan(picked, slotLabel);
      } else {
        prevDayWasKey = false;
        weekDays.push({ date: dk, dow, dayName: DAY_NAMES[dow], workout: null, slot: "Rest" });
      }
    }

    if (wk < current) continue;
    const weekTss = weekDays.reduce((s, d) => s + (d.workout?.tss || 0), 0);
    const weekMin = weekDays.reduce((s, d) => s + (d.workout?.durationMin || 0), 0);
    weeks.push({
      week: wk + 1,
      phase,
      weekRole,
      totalMin: weekMin,
      totalTss: weekTss,
      days: weekDays,
    });
  }

  return {
    config: {
      ...config,
      startDate,
      ...(runner !== null && { runLevel: runner }),
      ...(rideDays ? { rideDays: chosenDays, weeklyHours, longRideDays: long } : { dayMinutes: given }),
      totalWeeks,
      disciplineName: discipline.name,
    },
    from,
    phases,
    /** How a normal week looks, for the rider. */
    shape: { ...shape, maxHard: maxKeySessions, easyWeeks: easy, weeklyHours, byWeek: !!rideDays, testFits, tests: [...tests].filter((day) => day >= from) },
    /** How it grows, in minutes: the first week, the long ride from then to the end, and the
     * longest ride of all. */
    growth: {
      minutes: shared ? allOf(shared[Math.min(current, totalWeeks - 1)]) : days.reduce((n, d) => n + firstWeek[d], 0),
      long: [firstWeek, fullWeek].map((minutes) => most(minutes, long)),
      longest: most(fullWeek),
    },
    /** The days and the time of each sport, and the days of the long and the hard run. */
    sports: shared && { ...sports, ...pickRunDays(runsWith(shape.hard)), weeks: shared.slice(current), most: Math.max(...shared.slice(current).map(allOf)) },
    weeks,
    planMap,
    dayMeta,
    levels, // What the plan counts on (adapt.mjs)
    createdAt: Date.now(),
  };
}

// ============================================================================
// 6. ADAPTIVE-LITE POST-RIDE PROGRESSION (ftp.mjs looks after the FTP)
// ============================================================================
const EXPERIENCE = ["beginner", "intermediate", "experienced"];
/** The levels that a rider has now. Levels belong to an FTP: at a higher one every
 * workout has more watts, so the levels go down, about 1 for 5% more FTP. And they
 * follow a new choice of experience. `lost` is from levelsLost(): what a break cost. A
 * lower FTP, for example from a ramp test after it, already has a part of that. */
export function riderLevels(profile, { ftp: chosen, weightKg = profile.weightKg, experience = profile.experience, lost = 0 } = {}) {
  const ftp = Number(chosen) || profile.ftp || 200; // The field may be empty for a moment
  const standard = defaultProgressionLevels(ftp, weightKg, experience);
  if (!profile.progressionLevels) return standard;
  const by = 20 * (ftp / (profile.levelsFtp || ftp) - 1);
  const less = Math.max(0, by);
  const gone = Math.max(0, lost + Math.min(0, by));
  const change = EXPERIENCE.indexOf(experience || "intermediate") - EXPERIENCE.indexOf(profile.experience || "intermediate");
  return Object.fromEntries(
    Object.entries({ ...standard, ...profile.progressionLevels }).map(([kind, level]) => {
      const usual = standard[kind] ?? level;
      let now = Math.max(Math.min(level, usual), level - less);
      if (change < 0) now = Math.min(now, usual);
      if (change > 0) now = Math.max(now, usual);
      return [kind, +Math.max(Math.min(1, now), now - gone).toFixed(1)];
    }),
  );
}

export const KINDS = {
  endurance: "Endurance",
  tempo: "Tempo",
  sweet: "Sweet spot",
  threshold: "Threshold",
  vo2: "VO₂ max",
  anaerobic: "Anaerobic",
  sprint: "Sprint",
};

/** `samples` are the seconds of the ride. Without them, its summary has to do. `lost` is
 * what the rider had lost before it, and `did` the level of the ride, if it is known. */
export function evaluatePostRideAdaptation(log, workout, profile, samples, lost = 0, did = undefined) {
  const levels = riderLevels(profile, { lost });
  const kind = kindOf(workout);
  const before = levels[kind];
  // Riding easier on a tired day is the right choice, and says nothing about FTP.
  const after = levelAfter(before, log, workout, { samples, did, tired: isTired(log.feeling) });
  const { level, tooHard } = after;
  let note = "Ride saved";
  if (before != null) {
    levels[kind] = level;
    note = KINDS[kind] + (level === before ? ` level stays ${level}` : ` level ${before} → ${level}`);
  }

  return {
    zoneKey: kind,
    levelDelta: before == null ? 0 : +(level - before).toFixed(1),
    updatedLevels: levels,
    uncorroboratedHard: tooHard,
    ridden: after.did ?? null,
    summary: note,
  };
}

/** Which rules the saved levels follow. Levels from before have to be counted again. */
export const LEVEL_RULES = 2;
/** The levels from all rides, oldest first, as { log, workout, samples }, or with `did`
 * instead of samples. `each` gets the levels after every ride that counts. */
export function recountLevels(profile, rides, each) {
  let now = { ...profile, progressionLevels: undefined, levelsFtp: undefined };
  let lost = 0; // Since the last ride that counted
  let before;
  let counted;
  for (const { log, workout, samples, did } of rides) {
    if (before && log.dateLabel) lost += lostIn(daysBetween(before, log.dateLabel));
    before = log.dateLabel ?? before;
    // A recording from another device can hold anything.
    if (!workout?.intervals?.length || workout.isTrainerTest || workout.isRampTest || log.avgWatts == null) continue;
    if (log.outside && log.level == null) continue; // It counts for the plan only
    now.ftp = log.ftp || profile.ftp;
    const { updatedLevels, zoneKey } = evaluatePostRideAdaptation(log, workout, now, samples, lost, did);
    if (!Object.values(updatedLevels).every(Number.isFinite)) continue;
    lost = 0;
    counted = log.dateLabel;
    now = { ...now, progressionLevels: updatedLevels, levelsFtp: now.ftp };
    each?.(log, zoneKey, updatedLevels);
  }
  return {
    progressionLevels: riderLevels({ ...now, ftp: profile.ftp }),
    levelsFtp: profile.ftp,
    levelRules: LEVEL_RULES,
    ...(counted && { levelsDay: counted }),
  };
}

/** The week of the plan that a day is in. 0 before the plan starts. */
export const weekAt = ({ startDate }, day) => {
  const passed = Math.round((Date.parse(day) - Date.parse(startDate)) / 86400e3);
  return passed < 0 ? 0 : Math.floor(passed / 7) + 1;
};

/** Whether a plan has ended: its weeks are over, or its event. */
export const planOver = (config, day) =>
  weekAt(config, day) > config.totalWeeks || (!!config.eventDate && day > config.eventDate);

/** The weeks of the plan on the calendar, with what the rider changed. */
export function planWeeks({ config, dayMeta }, plans, library) {
  const weeks = Array.from({ length: config.totalWeeks }, (_, i) => ({
    week: i + 1,
    phase: "No rides", // Until there is one
    weekRole: "",
    totalMin: 0,
    totalTss: 0,
    days: [],
  }));
  for (const [date, meta] of Object.entries(dayMeta).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const week = weeks[meta.week - 1];
    if (date < config.startDate || !week) continue;
    week.phase = meta.phase;
    // The week of a ramp test is a normal week.
    if (meta.weekRole !== "Assessment") week.weekRole = meta.weekRole;
    const workout = findWorkout(library, plans[date]);
    week.days.push({ date, workout });
    week.totalMin += workout?.durationMin || 0;
    week.totalTss += workout?.tss || 0;
  }
  return weeks;
}

/** Puts a new plan on the calendar in place of `old`, the meta of the plan before.
 * What the rider planned stays, unless `replace` is set. `kept` counts those days. */
export function mergeSchedule(plans, preview, replace = false, old = null) {
  const next = { ...plans };
  const dayMeta = {};
  for (const [date, meta] of Object.entries(old?.dayMeta || {})) {
    // A plan from an earlier version has no ids.
    const untouched = next[date] && (!meta.id || meta.id === next[date]);
    const passed = daysBetween(preview.config.startDate, date);
    if (date < preview.from) dayMeta[date] = passed < 0 ? meta : { ...meta, week: Math.floor(passed / 7) + 1 };
    else if (untouched) delete next[date];
  }
  let added = 0;
  let kept = 0;
  for (const [date, id] of Object.entries(preview.planMap)) {
    if (next[date]) kept++;
    if (next[date] && !replace) continue;
    next[date] = id;
    dayMeta[date] = preview.dayMeta[date];
    added++;
  }
  return { next, dayMeta, added, kept };
}

/** Moves a planned ride. It stays a ride of the plan, in the week of its new day. */
export function movePlanned(plans, planMeta, from, to, id) {
  const next = { ...plans, [from]: null, [to]: id };
  const planned = planMeta?.dayMeta?.[from];
  // What the rider chose instead of the plan's ride stays the rider's own.
  const meta = !planned?.id || planned.id === plans[from] ? planned : null;
  if (!meta || from === to) return { plans: from === to ? { ...plans, [to]: id } : next, planMeta };
  const { [from]: _, ...dayMeta } = planMeta.dayMeta;
  const { startDate, totalWeeks } = planMeta.config || {};
  const week = startDate
    ? Math.floor((Date.parse(to) - Date.parse(startDate)) / 604800000) + 1
    : meta.week;
  // Before or after the plan, it is the rider's own.
  if (week < 1 || week > totalWeeks) return { plans: next, planMeta: { ...planMeta, dayMeta } };
  // Without the time off, it is as many days from its old one (timeoff.mjs).
  const by = meta.was && { by: (meta.by ?? 0) + daysBetween(from, to) };
  // The kind of week comes from the other rides in it.
  const { phase, weekRole } =
    Object.values(dayMeta).find((m) => m.week === week && m.weekRole !== "Assessment") || meta;
  return { plans: next, planMeta: { ...planMeta, dayMeta: { ...dayMeta, [to]: { ...meta, ...by, id, week, phase, weekRole } } } };
}
