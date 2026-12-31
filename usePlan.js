import {useData} from "./riderStore.mjs";
import { useMemo, useState } from "react";
import {
  addDaysStr,
  defaultDayMinutes,
  dayLimit,
  generateTrainingPlan,
  longWarning,
  planWeeks,
  riderLevels,
  startWarning,
  weekAt,
} from "./planner.mjs";
import { calendarOf, withSports } from "./sessions.mjs";
import { planSports, replaceSessions } from "./sports.mjs";
import { replacePlan, spanOf } from "./timeoff.mjs";
import { dayKey, findWorkout } from "./training.mjs";
import { isTriathlon, mostFor, runWarning } from "./volume.mjs";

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

  const [disciplineId, setDisciplineId] = useState(
    saved?.disciplineId || "gran_fondo",
  );
  const [baseStyle, setBaseStyle] = useState(
    saved?.baseStyle || "general",
  );
  const [coming] = useState(saved?.eventDate > soon ? saved.eventDate : ""); // Not one that is over
  const [lengthMode, setLengthMode] = useState(coming ? "event" : "weeks");
  const [totalWeeks, setTotalWeeks] = useState(
    began?.totalWeeks ?? Math.min(28, saved?.totalWeeks || 12), // Time off can have made it longer.
  );
  const [eventDate, setEventDate] = useState(coming);

  const [startDate, setStartDate] = useState(began?.startDate ?? (paused ? addDaysStr(pause.to, 1) : soon));
  // A day that is off keeps its limit for when it is on again.
  const [first] = useState(() => saved?.dayMinutes || defaultDayMinutes(saved));
  const [days, setDays] = useState(() => saved?.rideDays || Object.keys(first).map(Number));
  const [limits, setLimits] = useState({ 0: 90, 1: 60, 2: 60, 3: 60, 4: 60, 5: 60, 6: 90, ...Object.fromEntries(Object.entries(first).map(([d, t]) => [d, dayLimit(t)])) });
  const dayMinutes = useMemo(
    () => Object.fromEntries(days.map((day) => [day, limits[day]])),
    [days, limits],
  );
  const toggleDay = (day) =>
    setDays((old) => (old.includes(day) ? old.filter((d) => d !== day) : [...old, day]));
  const setLimit = (day, minutes) => setLimits((old) => ({ ...old, [day]: minutes }));
  // Or the time of a week, and the planner divides it. Plans from before had only that.
  const [timeMode, setTimeMode] = useState(saved && !saved.dayMinutes ? "week" : "days");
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
  const [runDays, setRunDays] = useState(saved?.runDays ?? []);
  const [swimDays, setSwimDays] = useState(saved?.swimDays ?? []);
  const [runTime, setRunHours] = useState(saved?.runHours);
  const [swimTime, setSwimHours] = useState(saved?.swimHours);
  const [asked, askSports] = useState(false);
  const toggle = (set) => (day) => set((old) => (old.includes(day) ? old.filter((d) => d !== day) : [...old, day]));
  // What the athlete does now. Without Intervals.icu only they know.
  const [runNow, setRunNow] = useState(saved?.runNow ?? 0);
  const [swimNow, setSwimNow] = useState(saved?.swimNow ?? 0);
  const now = useMemo(() => {
    const told = (hours) => ({ minutes: hours * 60, longest: Math.min(60, hours * 24) });
    return { ride: recent, run: sports.run ?? told(runNow), swim: sports.swim ?? told(swimNow) };
  }, [recent, sports.run, sports.swim, runNow, swimNow]);
  const mostHours = (sport) => mostFor(sport, { disciplineId, experience }, now[sport]) / 60;
  const between = (hours, days, most) => Math.max(0.5, days.length / 3, Math.min(most, hours ?? most));
  const [mostRun, mostSwim] = [mostHours("run"), mostHours("swim")];
  const runHours = between(runTime, runDays, mostRun);
  const swimHours = between(swimTime, swimDays, mostSwim);
  // The ones from Intervals.icu can come while this is open.
  const [typedRun, setRunPace] = useState(null);
  const [typedSwim, setSwimPace] = useState(null);
  const runPace = typedRun ?? profile.runPace ?? null;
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
        ...(runDays.length > 0 && { runDays, ...(runTime && { runHours }), ...(!sports.run && { runNow }) }),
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
  const error = dateError || (days.length ? "" : "Choose at least one day.");
  const warning = days.length
    ? startWarning({
        minutes: preview.growth.minutes,
        days: preview.sports ? 0 : days.length,
        experience,
        recent,
        others: ["run", "swim"].reduce((sum, sport) => sum + ((preview.sports ? now : sports)[sport]?.minutes ?? 0), 0),
      }) ||
      runWarning({ disciplineId, sports: preview.sports }) ||
      longWarning({ disciplineId, longest: preview.growth.longest })
    : "";
  const choices = JSON.stringify([
    ftp, powerSource, retest, experience, mastersMode, disciplineId, baseStyle, lengthMode, totalWeeks,
    eventDate, startDate, days, limits, timeMode, hours, longDays, runDays, runTime, runNow, swimDays, swimTime, swimNow, typedRun, typedSwim,
  ]);
  const [unchanged] = useState(choices);
  const changed = choices !== unchanged;
  /** What the calendar will have, and on how many days the rider has planned something else. */
  const { weeks: shown, kept: conflicts } = useMemo(() => {
    const parts = { plans, planMeta: activePlanMeta, library: calendar, experience, soon };
    const { kept } = replacePlan(parts, preview, false);
    const after = replacePlan(parts, preview, replaceFuture);
    const days = calendarOf(replaceSessions(sessions, planned, preview.from), paces, today);
    return { kept, weeks: withSports(planWeeks(after.planMeta, after.plans, calendar), preview.config.startDate, days) };
  }, [plans, preview, planned, activePlanMeta, calendar, experience, replaceFuture]);
  function handleApply() {
    if (!validFtp || error || !onApplyPlan(preview, replaceFuture, soon, planned)) return;
    setProfile({
      ...profile,
      ftp: Math.max(50, Math.min(600, Number(ftp) || profile.ftp)),
      experience,
      mastersMode,
      progressionLevels: riderLevels(profile, { ftp, weightKg, experience, lost }),
      levelsFtp: ftp,
      ...(runPace && { runPace }),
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
    sports: isTriathlon(disciplineId) || runDays.length > 0 || swimDays.length > 0 || asked,
    askSports: () => askSports(true),
    runDays,
    runHours,
    mostRun,
    runNow: sports.run ? null : runNow,
    swimDays,
    swimHours,
    mostSwim,
    swimNow: sports.swim ? null : swimNow,
    runPace,
    swimPace,
    paces,
    toggleRun: toggle(setRunDays),
    toggleSwim: toggle(setSwimDays),
    setRunHours,
    setRunNow,
    setSwimHours,
    setSwimNow,
    setRunPace,
    setSwimPace,
    replaceFuture,
    changed,
    setPowerSource,
    retest,
    setRetest,
    setFtp,
    setExperience,
    setMastersMode,
    setDisciplineId,
    setBaseStyle,
    setLengthMode,
    setTotalWeeks,
    setEventDate,
    setStartDate,
    setReplaceFuture,
    toggleDay,
    setLimit,
    setTimeMode,
    setWeeklyHours,
    toggleLong,
    hasPlan: !!activePlanMeta,
    rampFits: preview.shape.testFits,
    conflicts,
    dateError,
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
