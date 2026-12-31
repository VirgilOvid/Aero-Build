// The flight during a ride: every half hour the ship passes a planet or a star. It's only
// for looking at. It pays nothing, and it changes nothing about the trip.
import { STOPS } from "./rules.mjs";
import { STARS } from "./stars.mjs";

/** Seconds from one place to the next. */
export const EVERY = 1800;
/** A place is large while the ship is this many seconds away from it. */
export const NEAR = 90;

/** The places of a ride this long, each with its second. The solar system is open from the
 * start, and stars once the ship has been there. The next ride goes on after the places
 * that an hour passes, so they aren't the same ones every day. */
export function flight(book, seconds) {
  const stars = [STOPS.at(-1), ...STARS].filter(({ id }) => book["stop-" + id]);
  const there = [...STOPS.slice(1, -1), ...stars];
  const ridden = Object.keys(book).filter((id) => id.startsWith("ride-")).length;
  return Array.from({ length: Math.floor(seconds / EVERY) }, (_, i) => ({ ...there[(2 * ridden + i) % there.length], at: (i + 1) * EVERY }));
}
