// Which run or swim from Intervals.icu is which one of the plan. A ride is compared second by
// second (outside.mjs). Here the day, the sport and the length decide, because a watch does
// the rest. The rules are in docs/multisport.md.
import { addDaysStr, daysBetween } from "./planner.mjs";
import { AFTERWARDS, byDay, partsOf, SPORTS, sportOf, sportWorkout } from "./sports.mjs";
import { kindOf } from "./totals.mjs";

/** The part of the plan that has to be there for a run on its own day. */
const HALF = 0.5;
/** Less than this is a short one. */
export const ENOUGH = 0.8;
/** On another day it has to be about as long as planned. */
const ALIKE = [0.75, 1.34];
const AWAY = 2;

/** How many days from its own a recording can be, for the athlete to choose it */
const NEAR = 7;

/** Two recordings of the same run, from two devices or two apps, are one. The longer one
 * stays, or the one in `first`. */
function once(list, first = []) {
  const kept = [];
  const rank = (a) => first.includes(String(a.id));
  for (const a of [...list].sort((x, y) => rank(y) - rank(x) || (y.seconds || 0) - (x.seconds || 0))) {
    const [from, time] = [Date.parse(a.start), (a.seconds || 0) * 1000];
    const twice = kept.some((b) => {
      const other = Date.parse(b.start);
      return Math.min(from + time, other + b.seconds * 1000) - Math.max(from, other) > time / 2;
    });
    if (!twice) kept.push(a);
  }
  return kept.sort((a, b) => (a.start < b.start ? -1 : 1));
}

const total = (list, field) => list.reduce((n, a) => n + (a[field] || 0), 0);

/** The part of a planned workout that was done, by time. For a swim, the distance counts if
 * it's the better one, because a watch leaves out the rests. */
function shareOf(list, workout, imperial) {
  const time = total(list, "seconds") / 60 / workout.durationMin;
  return workout.sport === "swim" ? Math.max(time, total(list, "meters") / (workout.far * (imperial ? 0.9144 : 1))) : time;
}

/** The sessions with what was done, or the same object if nothing changed. `from` is the
 * first day that `activities` has all of. What is older stays as it is.
 *
 * What the athlete chose (`pick`) goes first, and nothing else counts for that session. Then:
 * 1. A run on the day of a planned run is that run, if it has at least half of it. All runs
 *    of a day count together.
 * 2. A planned run that is still open takes one from up to two days before or after, in the
 *    same week, if that one is about as long and isn't taken. The nearest goes first.
 * 3. What is left on the planned day is a short one.
 *
 * `by` has the ids of what was found, `part` the % of the plan, and `not` the ids that the
 * athlete said it isn't. */
export function matchSessions(sessions, activities, { from, today, profile = {} }) {
  const next = { ...sessions };
  let changed = false;
  for (const sport of Object.keys(SPORTS)) {
    const days = {};
    for (const a of activities)
      if (kindOf(a) === sport && a.day >= from && a.day <= today && a.seconds > 0) (days[a.day] ??= []).push(a);
    const picks = Object.values(sessions).flatMap((s) => (s.pick ? [s.pick] : []));
    for (const day of Object.keys(days)) days[day] = once(days[day], picks);
    const open = Object.entries(sessions)
      .filter(([, s]) => sportOf(s) === sport && !s.paused && !s.gone && partsOf(s.workout) && s.day >= from && s.day <= today)
      .map(([id, s]) => ({ id, s, workout: sportWorkout(s.workout, profile), not: (s.not ?? "").split(" ") }))
      .sort((a, b) => (a.s.day < b.s.day ? -1 : 1));
    const taken = new Set();
    const found = new Map();
    const on = (one, day) => (taken.has(day) ? [] : (days[day] ?? []).filter((a) => !one.not.includes(String(a.id))));
    const take = (one, day, share) => {
      found.set(one.id, { day, list: on(one, day), share });
      taken.add(day);
    };

    for (const one of open.filter((one) => one.s.pick)) {
      const { pick, by, on: when, day: own } = one.s;
      const chosen = Object.values(days).flat().find((a) => String(a.id) === pick);
      if (chosen) {
        days[chosen.day] = days[chosen.day].filter((a) => a !== chosen);
        found.set(one.id, { day: chosen.day, list: [chosen], share: shareOf([chosen], one.workout, profile.imperial) });
      } else if (by === pick && (when ?? own) < from) found.set(one.id, null);
    }
    for (const one of open) {
      if (found.has(one.id)) continue;
      const share = shareOf(on(one, one.s.day), one.workout, profile.imperial);
      if (share >= HALF) take(one, one.s.day, share);
    }
    const pairs = open
      .filter((one) => !found.has(one.id) && one.s.day < today)
      .flatMap((one) =>
        Object.keys(days)
          .filter((day) => day !== one.s.day && Math.abs(daysBetween(one.s.day, day)) <= AWAY && monday(day) === monday(one.s.day))
          .map((day) => ({ one, day, share: shareOf(on(one, day), one.workout, profile.imperial) })),
      )
      .filter(({ share }) => share >= ALIKE[0] && share <= ALIKE[1])
      .sort((a, b) => Math.abs(daysBetween(a.one.s.day, a.day)) - Math.abs(daysBetween(b.one.s.day, b.day)) || Math.abs(a.share - 1) - Math.abs(b.share - 1));
    for (const { one, day, share } of pairs) if (!found.has(one.id) && !taken.has(day)) take(one, day, share);
    for (const one of open) {
      const share = found.has(one.id) ? 0 : shareOf(on(one, one.s.day), one.workout, profile.imperial);
      if (share > 0) take(one, one.s.day, share);
    }

    for (const { id, s } of open) {
      const { by, on: day, part, seconds, meters, tss, ...plain } = s;
      const match = found.get(id);
      if (match === null) continue; // Its recording is older than these.
      const now = match
        ? {
            ...plain,
            by: match.list.map((a) => a.id).join(" "),
            part: Math.round(match.share * 100),
            seconds: total(match.list, "seconds"),
            ...(total(match.list, "meters") > 0 && { meters: Math.round(total(match.list, "meters")) }),
            ...(match.list.some((a) => a.tss != null) && { tss: total(match.list, "tss") }),
            ...(match.day !== s.day && { on: match.day }),
          }
        : plain;
      const fields = ["by", "on", "part", "seconds", "meters", "tss"];
      if (fields.every((f) => now[f] === s[f])) continue;
      next[id] = now;
      changed = true;
    }
  }
  return changed ? next : sessions;
}
const monday = (day) => addDaysStr(day, -((new Date(day + "T12:00:00").getDay() + 6) % 7));

/** The recordings that the athlete can choose for a session of calendarOf(), the nearest day
 * first. The one that it has already isn't there. */
export function recordingsFor(s, activities, today) {
  const away = (a) => Math.abs(daysBetween(s.day, a.day));
  const own = s.by?.split(" ") ?? [];
  const near = activities.filter((a) => kindOf(a) === s.sport && a.seconds > 0 && a.day <= today && away(a) <= NEAR);
  return once(near, own)
    .filter((a) => !own.includes(String(a.id)))
    .sort((a, b) => away(a) - away(b) || (a.start < b.start ? 1 : -1));
}

/** What was done of one that the athlete checked off: as planned, or the `took` seconds and the
 * `went` meters that they entered. */
function handOf({ took, went }, { sport, durationMin, far, tss }, imperial) {
  const part = took ? took / (durationMin * 60) : 1;
  const meters = went ?? (far ? far * part * (sport === "swim" && imperial ? 0.9144 : 1) : 0);
  return { seconds: took ?? durationMin * 60, ...(meters > 0 && { meters: Math.round(meters) }), tss: Math.round(tss * part), part: Math.round(part * 100) };
}

/** What to say about a session: "done", "short", "missed" or "". */
export const stateOf = ({ by, part, done, day }, today) =>
  by || done ? (part < ENOUGH * 100 ? "short" : "done") : day < today ? "missed" : "";

/** What the calendar shows of each day: the sessions with their workout and state. */
export function calendarOf(sessions, profile, today) {
  const days = {};
  for (const [day, list] of Object.entries(byDay(sessions))) {
    const rows = list.flatMap((s) => {
      const workout = sportWorkout(s.workout, profile);
      if (!workout) return [];
      // Not after an illness, when it's a short one, and strides have a name of their own.
      if (s.mediumLong && workout.kind === "easy" && !s.wasId) workout.name = "Medium-long run";
      const row = { ...s, ...(s.done && !s.by && handOf(s, workout, profile.imperial)), sport: workout.sport, workout };
      return [{ ...row, state: stateOf(row, today) }];
    });
    if (rows.length) days[day] = rows;
  }
  return days;
}

/** The sessions that the activities of their day (deeds) don't show already. */
export const notShown = (list, did) => list.filter((s) => !s.by || !did.some(({ activity }) => activity && s.by.split(" ").includes(String(activity.id))));
export const isChecked = (s) => (!!s.by || !!s.done) && s.state !== "short";

/** The weeks of a plan (planWeeks) with its runs and swims. They also know the phase of a week
 * without a ride. The last one has the runs `after` the race. */
export function withSports(weeks, startDate, days) {
  const next = weeks.map((w) => ({ ...w, days: w.days.map((d) => ({ ...d, sports: [] })), minutes: { ride: w.totalMin } }));
  for (const [date, all] of Object.entries(days)) {
    const after = all.filter((s) => s.phase === AFTERWARDS && date >= startDate);
    if (after.length && next.length) next.at(-1).after = [...(next.at(-1).after ?? []), ...after];
    const list = all.filter((s) => !after.includes(s));
    const week = list.length > 0 && date >= startDate && next.find((w) => w.week === Math.floor(daysBetween(startDate, date) / 7) + 1);
    if (!week) continue;
    let day = week.days.find((d) => d.date === date);
    if (!day) week.days.push((day = { date, workout: null }));
    day.sports = list;
    if (!week.weekRole) Object.assign(week, { phase: list[0].phase ?? week.phase, weekRole: list[0].weekRole ?? "" });
    for (const { sport, workout } of list) {
      week.minutes[sport] = (week.minutes[sport] ?? 0) + workout.durationMin;
      week.totalTss += workout.tss;
    }
  }
  for (const week of next) week.days.sort((a, b) => (a.date < b.date ? -1 : 1));
  return next;
}

/** The next one after today that is still to do, or undefined */
export const nextSession = (days, today) => {
  const key = Object.keys(days).filter((day) => day > today && days[day].some((s) => !s.by && !s.done)).sort()[0];
  return key && days[key].find((s) => !s.by && !s.done);
};

/** The runs and swims of the last weeks that no list of activities has: those checked off by
 * hand, and those that another device found. */
export function onlyHere(sessions, profile, activities) {
  const known = new Set(activities.map((a) => String(a.id)));
  const found = Object.values(sessions).filter((s) => s.by && s.seconds > 0 && !s.by.split(" ").some((id) => known.has(id)));
  return [...byHand(sessions, profile), ...found.map((s) => ({ day: s.on ?? s.day, type: SPORTS[sportOf(s)], seconds: s.seconds }))];
}

/** Sessions that the athlete checked off, and that no other app has. They count as they were
 * planned or entered, until the real one is there. */
export const byHand = (sessions, profile) =>
  Object.entries(sessions).flatMap(([id, s]) => {
    const workout = s.done && !s.by && sportWorkout(s.workout, profile);
    if (!workout) return [];
    const { part, ...did } = handOf(s, workout, profile.imperial);
    return [{ id, day: s.day, name: workout.name, type: SPORTS[workout.sport], ...did }];
  });
