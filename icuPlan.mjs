// The plan for the calendar of Intervals.icu, which hands it on to a watch or a bike computer.
// A workout there is text, one step a line: https://forum.intervals.icu/t/123701
import { stepsOf } from "./custom.mjs";
import { addDaysStr } from "./planner.mjs";
import { paceOf, paceText, shownPace, sportWorkout } from "./sports.mjs";

/** Goes up when the texts change, so that they are sent again. */
const FORMAT = 1;
const SPORT = { run: "Run", swim: "Swim" };

/** A short code for what a workout is made of (FNV-1a). */
export function codeOf(parts) {
  let code = 0x811c9dc5;
  for (const char of JSON.stringify(parts)) code = Math.imul(code ^ char.codePointAt(0), 0x01000193) >>> 0;
  return code.toString(36);
}

/** "1h5m", "1m30s". An m is a minute, never a meter. */
export function timeText(seconds) {
  const s = Math.round(seconds);
  const parts = [[Math.floor(s / 3600), "h"], [Math.floor((s % 3600) / 60), "m"], [s % 60, "s"]];
  return parts.filter(([n]) => n).map(([n, unit]) => n + unit).join("") || "0s";
}

/** Blocks of lines: { head, times, lines }. Steps without repeats that follow each other are
 * one block. An empty line ends it. */
function textOf(blocks) {
  const joined = [];
  for (const { head, times = 1, lines } of blocks) {
    const last = joined.at(-1);
    if (times === 1 && last?.times === 1 && last.head === head) last.lines.push(...lines);
    else joined.push({ head, times, lines: [...lines] });
  }
  // One step needs no heading.
  const only = joined.length === 1 && joined[0].times === 1;
  return joined
    .map(({ head, times, lines }) => [...(only ? [] : [times > 1 ? `${head} ${times}x` : head]), ...lines.map((line) => "- " + line)].join("\n"))
    .join("\n\n");
}
const headOf = (name) => (/warm/i.test(name) ? "Warmup" : /cool/i.test(name) ? "Cooldown" : "Main");

/** A ride in watts, because the FTP there can be another one. */
export function rideText(workout, ftp) {
  // Its steps end when the rider can't go on, which no watch knows.
  if (workout.isRampTest || workout.isTrainerTest) return "";
  const watts = (pct) => Math.round((pct * ftp) / 100) + "w";
  const line = (s) =>
    [
      timeText(s.sec),
      s.free ? "free" : s.from === s.to ? watts(s.from) : `ramp ${watts(s.from)}-${watts(s.to)}`,
      s.cadence && !s.free && s.cadence + "rpm",
    ].filter(Boolean).join(" ");
  const free = workout.intervals.some((b) => b.free);
  const steps = free
    ? workout.intervals.map((b) => ({ name: b.name, sec: b.durationSec, from: b.pctFtp, to: b.pctFtp, cadence: b.cadenceTarget, free: b.free }))
    : stepsOf(workout);
  // Only at the ends, as in "Warmup, Main, Cooldown".
  const last = steps.length - 1;
  return textOf(
    steps.map((s, i) => {
      const head = s.steps ? "Main" : headOf(s.name ?? "");
      const fits = head === "Warmup" ? i < last : head === "Cooldown" ? i === last : false;
      return { head: fits ? head : "Main", times: s.times ?? 1, lines: (s.steps ?? [s]).map(line) };
    }),
  );
}

/** What a run or swim aims for. An easy pace is a range, which the text can only say as percent
 * of the threshold pace that Intervals.icu has (`theirs`). Without a pace it's how it feels. */
function aim(sport, step, own, theirs, imperial) {
  const pace = paceOf(step, own);
  if (!pace) return null;
  if (pace.wide && theirs) {
    const [low, high] = [-1, 1].map((way) => Math.round(((step.pace + way * pace.room) * theirs * 100) / own));
    return `${low}-${high}% pace`;
  }
  const [seconds, unit] = shownPace(sport, own, imperial);
  // "/100 m" and "/100 yd" are "/100m" and "/100y" there.
  return `${paceText(seconds, step.pace)}${unit.replace(/ (m|y)d?$/, "$1")} pace`;
}

/** `theirs` are the threshold paces on Intervals.icu: { runPace, swimPace } */
export function sportText({ sport, steps }, { runPace, swimPace, imperial }, theirs = {}) {
  const field = sport === "run" ? "runPace" : "swimPace";
  const own = sport === "run" ? runPace : swimPace;
  const line = (s) => {
    // The way out and home are what is left of the time, to the second.
    const size = s.meters ? s.meters + (imperial ? "yrd" : "mtr") : timeText(!s.set && s.sec >= 300 ? Math.round(s.sec / 60) * 60 : s.sec);
    if (!s.pace) return size + " intensity=rest";
    const pace = aim(sport, s, own, theirs[field], imperial);
    return pace ? `${size} ${pace}` : `${s.feel ?? feelOf(s)} ${size}`;
  };
  const blocks = [];
  const sets = steps.filter((s) => s.set);
  const first = steps.findIndex((s) => s.set);
  // The pieces of a ladder are all different.
  const alike = sets.every((s) => s.sec === sets[0].sec && s.meters === sets[0].meters);
  for (let i = 0; i < steps.length; i++) {
    if (i !== first || !alike) {
      blocks.push({ head: headOf(steps[i].name), lines: [line(steps[i])] });
      continue;
    }
    const pause = sets.length > 1 && steps[i + 1];
    blocks.push({ head: "Main", times: sets.length, lines: [line(steps[i]), ...(pause ? [line(pause)] : [])] });
    i = steps.lastIndexOf(sets.at(-1));
    // The pause after the last one is the start of the way home.
    const after = steps[i + 1];
    if (pause?.pace && after && !after.meters && after.sec >= pause.sec + 60) {
      blocks.push({ head: headOf(after.name), lines: [line({ ...after, sec: after.sec - pause.sec })] });
      i++;
    }
  }
  return textOf(blocks);
}
const feelOf = ({ pace }) => (pace > 1.1 ? "Quick and relaxed" : pace >= 0.97 ? "Hard" : pace >= 0.87 ? "Steady" : "Easy");

/** What is planned from today on: [{ day, sport, name, sec, parts, text(theirs) }]. `keep` are
 * the days and sports that stay as they are there: what is done, and what only a newer Aero
 * knows. `rode` says whether today's ride is done. */
export function planned({ today, plans, days, sessions, find, nameOf, rode, profile }) {
  const { ftp, runPace, swimPace } = profile;
  const list = [];
  const keep = new Set();
  for (const day of Object.keys(plans).sort()) {
    if (day < today || !plans[day]) continue;
    const workout = find(plans[day]);
    if (!workout || (rode && day === today)) keep.add(day + ".ride");
    else
      list.push({
        day,
        sport: "ride",
        name: nameOf(workout),
        sec: workout.intervals.reduce((n, b) => n + b.durationSec, 0),
        parts: [workout.id, ftp],
        text: () => rideText(workout, ftp),
      });
  }
  for (const [id, { day, workout, gone, done, by }] of Object.entries(sessions)) {
    if (day < today || gone) continue;
    const s = days[day]?.find((one) => one.id === id);
    const sport = workout.slice(0, workout.indexOf("."));
    if (!s || done || by) {
      keep.add(`${day}.${sport}`);
      continue;
    }
    const own = (sport === "run" ? runPace : swimPace) ?? 0;
    list.push({
      day,
      sport,
      name: s.workout.name,
      sec: s.workout.steps.reduce((n, step) => n + step.sec, 0),
      parts: [workout, own],
      paced: !!own && s.workout.steps.some((step) => paceOf(step, own)),
      text: (theirs) => sportText(sportWorkout(workout, profile), profile, theirs),
    });
  }
  return { list, keep: [...keep].sort() };
}

/** Changes with everything that is sent, and every day. */
export const stateOfPlan = ({ list, keep }, today) =>
  codeOf([FORMAT, today, keep, list.map(({ day, sport, name, parts }) => [day, sport, name, parts])]);

/** What the service sends. The id says what is in the workout, so one that is there already
 * needs nothing, and another one takes the place of the old one. */
export function eventsOf({ list, keep }, theirs) {
  const seen = new Map();
  const events = list.map(({ day, sport, name, sec, parts, paced, text }) => {
    const code = codeOf([FORMAT, name, parts, sport === "ride" ? 0 : theirs[sport + "Pace"] ?? 0]);
    const id = `aero-${day}.${sport}-${code}`;
    const twice = seen.get(id) ?? 0;
    seen.set(id, twice + 1);
    return {
      id: twice ? `${id}-${twice + 1}` : id,
      day,
      type: SPORT[sport] ?? "Ride",
      name,
      sec: Math.round(sec),
      text: text(theirs),
      target: sport === "ride" ? "POWER" : paced ? "PACE" : "AUTO",
    };
  });
  return { events, keep: keep.map((one) => `aero-${one}-`) };
}

/** The sports whose pace a watch can't show: without a threshold pace, Intervals.icu leaves it
 * out. https://forum.intervals.icu/t/130706 */
export const withoutPace = ({ list }, theirs) => [...new Set(list.filter((w) => w.paced && !theirs[w.sport + "Pace"]).map((w) => w.sport))];

/** How far ahead a workout of Aero can be there */
export const lastDay = (today) => addDaysStr(today, 500);
