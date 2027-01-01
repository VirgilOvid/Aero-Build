// The runs and swims of the plan (sports.mjs), and what the rider changes about them. New
// activities from Intervals.icu are put to them here (sessions.mjs).
import { useEffect, useMemo } from "react";
import { useSaved } from "./saved.mjs";
import { addOwn } from "./offers.mjs";
import { calendarOf, matchSessions, recordingsFor } from "./sessions.mjs";

/** `since` is the first day that `activities` has all of, or empty. */
export function useSessions({ activities, since, today, profile }) {
  const [sessions, setSessions] = useSaved("sessions");
  useEffect(() => {
    if (!since) return;
    const next = matchSessions(sessions, activities, { from: since, today, profile });
    if (next !== sessions) setSessions(next);
  }, [sessions, activities, since, today, profile.runPace, profile.swimPace, profile.imperial]);
  const days = useMemo(() => calendarOf(sessions, profile, today), [sessions, today, profile.runPace, profile.swimPace, profile.imperial]);
  /** The session that each activity is, by its id. */
  const byActivity = useMemo(
    () => new Map(Object.values(days).flat().flatMap((s) => (s.by ? s.by.split(" ").map((id) => [id, s]) : []))),
    [days],
  );
  const change = (id, news) =>
    setSessions((old) => {
      const { [id]: one, ...rest } = old;
      if (!one) return old;
      const next = Object.fromEntries(Object.entries({ ...one, ...news }).filter(([, value]) => value !== undefined));
      return { ...rest, [id]: next };
    });
  return {
    all: sessions,
    days,
    byActivity,
    save: setSessions,
    /** Puts a workout on a day. Returns what undoes it. */
    add(day, workout, done) {
      const before = sessions;
      const next = addOwn(before, day, workout);
      setSessions(done ? { ...next.sessions, [next.id]: { ...next.sessions[next.id], done } } : next.sessions);
      return () => setSessions((old) => {
        const { [next.id]: _, ...rest } = old;
        return { ...Object.fromEntries(Object.entries(before).filter(([id]) => !(id in next.sessions))), ...rest };
      });
    },
    /** Another workout in the place of this one. Returns what undoes it. */
    swap(id, workout) {
      const { workout: was, wasId, mediumLong } = sessions[id];
      change(id, { workout, wasId: undefined, mediumLong: undefined });
      return () => change(id, { workout: was, wasId, mediumLong });
    },
    check: (id, done) => change(id, done ? { done } : { done: undefined, took: undefined, went: undefined }),
    /** How long it `took` in seconds, or how far it `went` in meters */
    enter: (id, did) => change(id, did),
    move: (id, day) => change(id, { day }),
    remove: (id, gone = true) => change(id, { gone: gone || undefined }),
    /** These activities aren't the planned one. */
    notThis: ({ id, by, not }) => change(id, { by: undefined, pick: undefined, not: [not, by].filter(Boolean).join(" ").slice(-900), done: undefined }),
    /** What the athlete can choose instead. Nothing is matched before the activities are there. */
    recordings: (s) => (since && s.day >= since && s.day <= today ? recordingsFor(s, activities.filter((a) => a.day >= since), today) : []),
    /** This activity is the planned one, whatever its day and length. It counts only once. */
    choose: (id, activity) =>
      setSessions((old) =>
        old[id]
          ? Object.fromEntries(
              Object.entries(old).map(([key, s]) => {
                const { pick, not, ...rest } = s;
                if (key !== id) return [key, pick === activity ? { ...rest, ...(not && { not }) } : s];
                const others = (not ?? "").split(" ").filter((one) => one && one !== activity).join(" ");
                return [key, { ...rest, pick: activity, ...(others && { not: others }) }];
              }),
            )
          : old,
      ),
  };
}
