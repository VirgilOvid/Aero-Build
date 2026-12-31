// The runs and swims of the plan (sports.mjs), and what the rider changes about them. New
// activities from Intervals.icu are put to them here (sessions.mjs).
import { useEffect, useMemo } from "react";
import { useSaved } from "./saved.mjs";
import { calendarOf, matchSessions } from "./sessions.mjs";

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
    check: (id, done) => change(id, { done: done || undefined }),
    move: (id, day) => change(id, { day }),
    remove: (id, gone = true) => change(id, { gone: gone || undefined }),
    /** These activities aren't the planned one. */
    notThis: ({ id, by, not }) => change(id, { by: undefined, not: [not, by].filter(Boolean).join(" ").slice(-900), done: undefined }),
  };
}
