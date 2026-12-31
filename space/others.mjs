// What counts in the game besides the rides in Aero: what other apps recorded, and the runs
// and swims of the plan. An hour of any of them pays like an hour on the bike.
import { kindOf } from "../levels.mjs";
import { BIKES, outsideId } from "../outside.mjs";
import { isChecked } from "../sessions.mjs";
import { place } from "./crew.mjs";
import { weekGoal, weekStart } from "./rules.mjs";

/** An entry has the place in this list as `sport`, so a new one goes at the end. Walks,
 * strength and stretching aren't here: they'd pay for hours that train little. */
const SPORTS = [
  BIKES,
  /Run$/,
  /Swim$/,
  /^(Hike|Snowshoe|NordicSki|BackcountrySki|RollerSki|Rowing|VirtualRow|Kayaking|Canoeing|Elliptical|StairStepper|InlineSkate|IceSkate)$/,
];
/** Without a plan for it, this many minutes are a workout. */
const LEAST = 20;

/** A file from Intervals.icu is the same activity as there. */
const idOf = ({ id, externalId, source }) =>
  outsideId({ id: String(id).startsWith("import-") && externalId && source === "Intervals.icu" ? externalId : id });

/** The kind of a workout without a plan, from its load for each hour. It only decides who of
 * the crew learns from it. What it pays depends on its time. */
export function kindBy({ tss, seconds }) {
  if (!(tss > 0)) return "endurance";
  const effort = Math.sqrt(tss / (seconds / 36));
  return effort < 0.55 ? "recovery" : effort < 0.76 ? "endurance" : effort < 0.9 ? "sweet" : "threshold";
}

/** The plan with its runs and swims, as the rules want it: the minutes of each one by day, and
 * the days in an easy week. `days` are the sessions from calendarOf(). */
export function withRuns(planMeta, days) {
  const all = Object.entries(days);
  if (!planMeta || !all.length) return planMeta;
  return {
    ...planMeta,
    sports: Object.fromEntries(all.map(([day, list]) => [day, list.map((s) => s.workout.durationMin)])),
    easyDays: all.filter(([, list]) => list.some((s) => s.weekRole === "Deload")).map(([day]) => day),
  };
}

/** All of it as rides for settle(). `activities` are those that aren't a ride in Aero, `days`
 * the sessions of the plan, and `waits` tells which rides are still compared with the plan. */
export function otherRides({ activities, days, book, plans, planMeta, waits = () => false, now = Date.now() }) {
  const crew = (kind, day) => place(kind === "endurance" && weekGoal(weekStart(day), plans, planMeta).easy ? "recovery" : kind);
  const planned = Object.values(days).flat();
  const session = new Map(planned.flatMap((s) => (s.by ? s.by.split(" ").map((id, i) => [id, { s, first: !i }]) : [])));
  const list = [];
  for (const a of activities) {
    const sport = SPORTS.findIndex((types) => types.test(a.type ?? ""));
    const start = Date.parse(a.start);
    if (sport < 0 || !(a.seconds > 0) || !Number.isFinite(start) || waits(a)) continue;
    const { s, first } = session.get(String(a.id)) ?? {};
    // It counted when the rider checked it off, before the watch had sent it.
    if (s && book["ride-hand-" + s.id]) continue;
    // Two runs can be one of the plan together. That's one finished workout.
    const minutes = !s ? LEAST : first && isChecked(s) ? 0 : Infinity;
    list.push({ id: idOf(a), name: a.name, day: a.day, start, seconds: a.seconds, time: a.seconds, minutes, sport, crew: crew(s ? kindOf(s.workout) : kindBy(a), a.day) });
  }
  for (const [day, all] of Object.entries(days))
    for (const s of all) {
      if (!s.done || s.by) continue;
      const seconds = s.workout.durationMin * 60;
      // Nobody said when it was.
      const start = Math.min(new Date(day + "T12:00:00").getTime(), now - seconds * 1000);
      list.push({ id: "hand-" + s.id, name: s.workout.name, day, start, seconds, time: seconds, minutes: 0, sport: s.sport === "run" ? 1 : 2, crew: crew(kindOf(s.workout), day) });
    }
  return list;
}
