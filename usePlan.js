import {useData} from "./riderStore.mjs";
import { useMemo, useState } from "react";
import {
  addDaysStr,
  defaultDayMinutes,
  dayLimit,
  generateTrainingPlan,
  goodLong,
  longWarning,
  planWeeks,
  riderLevels,
  startWarning,
  weekAt,
} from "./planner.mjs";
import { calendarOf, withSports } from "./sessions.mjs";
import { easyAfter, planSports, replaceSessions } from "./sports.mjs";
import { replacePlan, spanOf } from "./timeoff.mjs";
import { dayKey, findWorkout } from "./training.mjs";
import { ASKED, levelFor, mostFor, runLevel as levelNow, runWarning, sportOfGoal, usualRuns, usualWeeks } from "./volume.mjs";

/** The fewest days to run in a plan for a race */
const FEWEST_RUNS = 3;
/** Its days until the runner chooses. The first runs of a beginner have a free day between. */
const RUN_DAYS = [2, 4, 6, 0];
const FIRST_RUN_DAYS = [2, 4, 0];

/** What the rider chose for a plan, and the plan it makes. */
export function usePlan({
  profile, historyAbility,
  setProfile,
  library,
  calendar, // The library with the tests
  onApplyPlan,
  activePlanMeta,
  plans,
  today,
  rode, // Something today, so a plan starts tomorrow
  recent = null, // Minutes a week that the rider rode lately (recentMinutes)
  longest = 0, // Minutes of the longest of these rides (longestRide)
  sports = {}, // Runs and swims of the last weeks (recentSport), as far as they are known
  sessions = {}, // The planned ones
  lost = 0, // Levels that a break has cost (levelsLost)
  fresh, // Starts without the choices of the plan before.
}) {
  const {prefs}=useData();
  const [saved] = useState(fresh ? undefined : activePlanMeta?.config);
  const [soon] = useState(() => dayKey(rode ? 1 : 0));
  // A plan that isn't over goes on: its weeks stay what they are.
  const [began] = useState(() => (fresh ? null : spanOf(activePlanMeta, soon)));
  const pause = activePlanMeta?.timeOff;
  const [paused] = useState(!!pause && !pause.kept && pause.from <= soon && pause.to >= soon);
  // The next plan for a race begins after the easy weeks of the last one, or goes on with them.
  // Until the last four weeks are without them, they don't make the runner a beginner.
  const last = activePlanMeta?.config;
  const [rested] = useState(() => (last?.eventDate < soon ? easyAfter(last) : ""));
  // During a pause, the rides since its first day still wait for its end (replacePlan).
  const [from] = useState(paused && began ? pause.from : soon);
  const [powerSource, setPowerSource] = useState(profile.saved ? "manual" : "ramp");
  const [retest, setRetest] = useState(saved?.retest ?? true); // A ramp test in easy weeks
  const [ftp, setFtp] = useState(profile.ftp || 200);
  const weightKg = profile.weightKg || 75;
  const [experience, setExperience] = useState(
    profile.experience || "intermediate",
  );
  const [mastersMode, setMastersMode] = useState(Boolean(profile.mastersMode));

  // Each sport has a goal and days of its own, so that a look at another one loses nothing.
  const [sport, setSport] = useState(saved ? sportOfGoal(saved.disciplineId) : (profile.sport ?? "ride"));
  const [first] = useState(() => saved?.dayMinutes || defaultDayMinutes(saved));
  const [bySport, setBySport] = useState(() => {
    const days = saved?.rideDays || Object.keys(first).map(Number);
    const own = saved && { disciplineId: saved.disciplineId, days, runDays: saved.runDays ?? [], swimDays: saved.swimDays ?? [] };
    const runs = saved && sport === "run";
    const usual = runs ? Object.keys(defaultDayMinutes()).map(Number) : days;
    return {
      ride: { disciplineId: "general_fitness", days: usual, runDays: [], swimDays: [] },
      run: { disciplineId: "run_10k", days: [], swimDays: [] },
      tri: { disciplineId: "tri_olympic", days: saved ? usual : [2, 4, 6], runDays: [3, 0], swimDays: [2, 5] },
      ...(own && { [sport]: own }),
    };
  });
  const { disciplineId, days, runDays: chosenRuns, swimDays } = bySport[sport];
  // What the athlete does now. Without Intervals.icu only they know. A plan for a race starts
  // from it, so a new one has to ask: null.
  const [runNow, setRunNow] = useState(saved?.runNow ?? (saved && sport === "run" ? 0 : null));
  const [swimNow, setSwimNow] = useState(saved?.swimNow ?? 0);
  const held = sportOfGoal(disciplineId) === "run" && rested && soon <= addDaysStr(rested, 28) ? levelFor(last.runLevel, last.disciplineId, disciplineId) : 0;
  const runs = Math.max(held, levelNow(sports.run ?? { minutes: runNow * 60 }, disciplineId));
  const runDays = chosenRuns ?? (usualRuns(disciplineId, runs) < RUN_DAYS.length ? FIRST_RUN_DAYS : RUN_DAYS);
  const change = (key, next) => setBySport((old) => ({ ...old, [sport]: { ...old[sport], [key]: next(old[sport][key] ?? runDays) } }));
  const toggle = (key) => (day) => change(key, (old) => (old.includes(day) ? old.filter((d) => d !== day) : [...old, day]));
  const [baseStyle, setBaseStyle] = useState(
    saved?.baseStyle || "general",
  );
  const [coming] = useState(saved?.eventDate > soon ? saved.eventDate : ""); // Not one that is over
  const [lengthMode, setLengthMode] = useState(coming ? "event" : "weeks");
  const [chosenWeeks, setTotalWeeks] = useState(null);
  const totalWeeks =
    chosenWeeks ??
    ((saved?.disciplineId !== disciplineId && usualWeeks(disciplineId)) ||
      (began?.totalWeeks ?? Math.min(28, saved?.totalWeeks || 12))); // Time off can have made it longer.
  const [eventDate, setEventDate] = useState(coming);

  const [chosenStart, setStartDate] = useState(null);
  const startDate = chosenStart ?? began?.startDate ?? (paused ? addDaysStr(pause.to, 1) : sport === "run" && rested >= soon ? addDaysStr(rested, 1) : soon);
  // A day that is off keeps its limit for when it is on again.
  const [own, setLimits] = useState({});
  const limits = useMemo(() => {
    const before = { 0: 90, 1: 60, 2: 60, 3: 60, 4: 60, 5: 60, 6: 90, ...Object.fromEntries(Object.entries(first).map(([d, t]) => [d, dayLimit(t)])) };
    // A new goal has a good length for the longest day, until the rider sets another one.
    const longDay = [6, 0, 5, 4, 3, 2, 1].filter((d) => days.includes(d)).reduce((best, d) => (before[d] > (before[best] ?? 0) ? d : best), null);
    if (longDay !== null && saved?.disciplineId !== disciplineId && sport !== "run") before[longDay] = Math.max(before[longDay], goodLong(disciplineId));
    return { ...before, ...own };
  }, [first, days, own, disciplineId, sport]);
  const dayMinutes = useMemo(
    () => Object.fromEntries(days.map((day) => [day, limits[day]])),
    [days, limits],
  );
  const setLimit = (day, minutes) => setLimits((old) => ({ ...old, [day]: minutes }));
  // Or the time of a week, and the planner divides it. Plans from before had only that.
  const [timeBy, setTimeMode] = useState(saved && !saved.dayMinutes ? "week" : "days");
  const timeMode = sport === "run" ? "days" : timeBy;
  const [hours, setWeeklyHours] = useState(saved?.weeklyHours);
  const [longDays, setLongDays] = useState(saved?.longRideDays || [6, 0]);
  const toggleLong = (day) =>
    setLongDays((old) => (old.includes(day) ? old.filter((d) => d !== day) : [...old, day]));
  // Of a plan that runs, the long rides keep their start.
  const [longFrom] = useState((began && saved?.longFrom) ?? longest);
  const minHours = Math.max(1, days.length / 2);
  const maxHours = Math.min(25, Math.max(1, days.length * 4));
  // The time of the chosen days, until the rider sets another one.
  const wanted = hours ?? Math.round(days.reduce((n, day) => n + limits[day], 0) / 30) / 2;
  const weeklyHours = Math.max(minHours, Math.min(maxHours, wanted));
  const [replaceFuture, setReplaceFuture] = useState(false);

  // Runs and swims around the rides (sports.mjs). A triathlon asks for them.
  const [longRunDay, setLongRunDay] = useState(saved?.longRunDay ?? null);
  const [runTime, setRunHours] = useState(saved?.runHours);
  const [swimTime, setSwimHours] = useState(saved?.swimHours);
  const [asked, askSports] = useState(false);
  const now = useMemo(() => {
    const told = (hours, most = 60) => ({ minutes: hours * 60, longest: Math.min(most, hours * 24) });
    return { ride: recent, run: sports.run ?? told(runNow, sport === "run" ? 90 : 60), swim: sports.swim ?? told(swimNow) };
  }, [recent, sports.run, sports.swim, runNow, swimNow, sport]);
  // An edited plan for a race goes on as it began, unless the runner says otherwise.
  const runLevel = began && saved.disciplineId === disciplineId && runNow === (saved.runNow ?? 0) ? saved.runLevel : held ? runs : undefined;
  const mostHours = (sport) => mostFor(sport, { disciplineId, experience, runLevel }, now[sport]) / 60;
  const between = (hours, days, most) => Math.max(0.5, days.length / 3, Math.min(most, hours));
  const [usualRun, mostSwim] = [mostHours("run"), mostHours("swim")];
  // A runner can have more than is usual.
  const mostRun = sport === "run" ? Math.max(ASKED.most / 60, usualRun) : usualRun;
  const runHours = between(runTime ?? usualRun, runDays, mostRun);
  const swimHours = between(swimTime ?? mostSwim, swimDays, mostSwim);
  // The ones from Intervals.icu can come while this is open.
  const [typedRun, setRun] = useState(null); // { runPace, runRace }
  const [typedSwim, setSwimPace] = useState(null);
  const { runPace = null, runRace } = typedRun ?? profile;
  const swimPace = typedSwim ?? profile.swimPace ?? null;

  // Of a plan that runs, there has to be something left to ride.
  const minWeeks = Math.max(4, startDate ? weekAt({ startDate }, from) : 0);
  const minEvent = startDate && [addDaysStr(startDate, 28), addDaysStr(soon, 1)].sort()[1];
  const maxEvent = startDate && addDaysStr(startDate, 196);
  const byEvent = lengthMode === "event";
  const dateError = !startDate
    ? "Choose a start date."
    : minWeeks > 28
      ? "Choose a later start date."
      : byEvent && !(eventDate >= minEvent && eventDate <= maxEvent)
        ? "Choose an event 4 to 28 weeks after the start."
        : "";
  // While a date is wrong, the plan is shown without it.
  const start = startDate && minWeeks <= 28 ? startDate : soon;
  const weeks = Math.max(totalWeeks, minWeeks > 28 ? 4 : minWeeks);
  const event = byEvent && !dateError ? eventDate : "";
  const easyUntil = rested >= start ? rested : began ? saved.easyUntil : "";

  const before = addDaysStr(from, -1);
  const hardBefore = !!(activePlanMeta?.dayMeta?.[before]?.isRampTest || findWorkout(library, plans[before] ?? "")?.isKeyStress);
  const preview = useMemo(() => {
    const levels = riderLevels(profile, { ftp, weightKg, experience, lost });
    return generateTrainingPlan(
      {
        startDate: start,
        ...(timeMode === "week"
          ? { rideDays: days, weeklyHours, longRideDays: longDays }
          : { dayMinutes }),
        longFrom,
        totalWeeks: weeks,
        eventDate: event,
        disciplineId,
        baseStyle,
        experience,
        mastersMode,
        includeRampTest: powerSource === "ramp",
        retest,
        ftp,
        weightKg,
        ...(sport === "run" && { runLevel, ...(easyUntil && { easyUntil }), ...(runDays.includes(longRunDay) && { longRunDay }) }),
        ...(runDays.length > 0 && { runDays, ...(runTime && { runHours }), ...(!sports.run && { runNow: runNow ?? 0 }) }),
        ...(swimDays.length > 0 && { swimDays, ...(swimTime && { swimHours }), ...(!sports.swim && { swimNow }) }),
      },
      library,
      levels,
      { from, hardBefore, rider: {...profile,variety:prefs,historyAbility}, now },
    );
  }, [
    from,
    hardBefore,
    start,
    timeMode,
    dayMinutes,
    days,
    weeklyHours,
    longDays,
    longFrom,
    weeks,
    event,
    disciplineId,
    baseStyle,
    experience,
    mastersMode,
    powerSource,
    retest,
    ftp,
    weightKg,
    runDays,
    runHours,
    runLevel,
    easyUntil,
    longRunDay,
    swimDays,
    swimHours,
    now,
    library,
    profile,prefs,historyAbility,
    lost,
  ]);

  const paces = { runPace, swimPace, imperial: profile.imperial };
  const planned = useMemo(() => planSports(preview, { longest: now.run.longest, paces }), [preview, now, runPace, swimPace]);

  const validFtp = Number.isInteger(ftp) && ftp >= 50 && ftp <= 600;
  const daysError =
    sport === "run"
      ? !sports.run && runNow == null
        ? "Choose how much the runs are now."
        : runDays.length < FEWEST_RUNS ? `Choose at least ${FEWEST_RUNS} days to run.` : ""
      : days.length ? "" : "Choose at least one day.";
  const error = dateError || daysError;
  // The plan for a race starts with the running of the last weeks.
  const warning = daysError
    ? ""
    : (sport !== "run" && startWarning({
        minutes: preview.growth.minutes,
        days: preview.sports ? 0 : days.length,
        experience,
        recent,
        others: ["run", "swim"].reduce((sum, key) => sum + ((preview.sports ? now : sports)[key]?.minutes ?? 0), 0),
      })) ||
      runWarning({ disciplineId, sports: preview.sports }) ||
      longWarning({ disciplineId, longest: preview.growth.longest });
  const choices = JSON.stringify([
    ftp, powerSource, retest, experience, mastersMode, disciplineId, baseStyle, lengthMode, totalWeeks,
    eventDate, startDate, days, limits, timeMode, hours, longDays, runDays, runTime, runNow, longRunDay, swimDays, swimTime, swimNow, typedRun, typedSwim,
  ]);
  const [unchanged] = useState(choices);
  const changed = choices !== unchanged;
  /** What the calendar will have, and on how many days the rider has planned something else. */
  const { weeks: shown, kept: conflicts } = useMemo(() => {
    const parts = { plans, planMeta: activePlanMeta, library: calendar, experience, soon };
    const { kept } = replacePlan(parts, preview, false);
    const after = replacePlan(parts, preview, replaceFuture);
    const days = calendarOf(replaceSessions(sessions, planned, preview.from, preview.config.startDate), paces, today);
    return { kept, weeks: withSports(planWeeks(after.planMeta, after.plans, calendar), preview.config.startDate, days) };
  }, [plans, preview, planned, activePlanMeta, calendar, experience, replaceFuture]);
  function handleApply() {
    if (!validFtp || error || !onApplyPlan(preview, replaceFuture, soon, planned)) return;
    setProfile({
      ...profile,
      sport,
      ftp: Math.max(50, Math.min(600, Number(ftp) || profile.ftp)),
      ...(sport !== "run" && { experience }), // A plan for a race doesn't ask for it.
      mastersMode,
      progressionLevels: riderLevels(profile, { ftp, weightKg, experience, lost }),
      levelsFtp: ftp,
      ...typedRun,
      ...(swimPace && { swimPace }),
      ...(lost > 0 && { levelsDay: today }),
      // With a ramp test, an estimated FTP stays an estimate until then.
      saved: profile.saved || powerSource !== "ramp" || ftp !== profile.ftp,
    });
  }

  return {
    powerSource,
    ftp,
    experience,
    mastersMode,
    sport,
    setSport,
    disciplineId,
    baseStyle,
    lengthMode,
    totalWeeks: weeks,
    minWeeks: Math.min(28, minWeeks),
    eventDate,
    startDate,
    days,
    limits,
    timeMode,
    weeklyHours,
    minHours,
    maxHours,
    longDays: longDays.filter((day) => days.includes(day)),
    sports: sport === "tri" || runDays.length > 0 || swimDays.length > 0 || asked,
    askSports: () => askSports(true),
    runDays,
    setLongRunDay,
    runHours,
    mostRun,
    runNow: sports.run ? null : runNow ?? (sport === "run" ? "" : 0), // "" until the runner says it
    swimDays,
    swimHours,
    mostSwim,
    swimNow: sports.swim ? null : swimNow,
    runPace,
    runRace,
    swimPace,
    paces,
    toggleRun: toggle("runDays"),
    toggleSwim: toggle("swimDays"),
    setRunHours,
    setRunNow,
    setSwimHours,
    setSwimNow,
    setRun,
    setSwimPace,
    replaceFuture,
    changed,
    setPowerSource,
    retest,
    setRetest,
    setFtp,
    setExperience,
    setMastersMode,
    setDisciplineId: (id) => change("disciplineId", () => id),
    setBaseStyle,
    setLengthMode,
    setTotalWeeks,
    setEventDate,
    setStartDate,
    setReplaceFuture,
    toggleDay: toggle("days"),
    setLimit,
    setTimeMode,
    setWeeklyHours,
    toggleLong,
    hasPlan: !!activePlanMeta,
    rampFits: preview.shape.testFits,
    conflicts,
    dateError,
    daysError,
    preview,
    weeks: shown,
    validFtp,
    minEvent,
    maxEvent,
    error,
    warning,
    handleApply,
  };
}
