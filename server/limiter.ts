import { Refused } from "./refused.ts";

const WINDOW = 15 * 60_000;

/** Slows down whoever guesses passwords or codes. In memory: one server is enough. */
export function createLimiter(now: () => number = Date.now) {
  const tries = new Map<string, { count: number; until: number }>();
  return function count(name: string, most: number) {
    if (tries.size > 10_000)
      for (const [key, { until }] of tries) if (until <= now()) tries.delete(key);
    let entry = tries.get(name);
    if (!entry || entry.until <= now()) tries.set(name, (entry = { count: 0, until: now() + WINDOW }));
    if (++entry.count > most) throw new Refused(429, "Too many tries. Wait 15 minutes.");
  };
}
