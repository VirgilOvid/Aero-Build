// The atlas: every planned ride scans a part of the sky, and a full scan finds something
// real (finds.mjs). A full week is one scan, so all finds take three years. Nothing of
// this is in the log book: it follows from the rides that are, so rides from before the
// atlas count too, and two devices always agree.
import { SETS } from "./finds.mjs";

/** All finds in the order in which they come. A set starts about every 12 finds and takes
 * about 36, so three are open at a time, and one is complete every three months. */
export const FINDS = SETS.flatMap((set, s) =>
  set.finds.map(([id, name, fact], i) => ({ id, name, fact, set: set.id, turn: s * 12 + i * 3 })),
).sort((a, b) => a.turn - b.turn);

/** A scan has so many parts, because a week with 3 to 7 rides divides it evenly. */
export const WHOLE = 420;
/** The rides of a full week earn this crystal together (rules.mjs). A ride has saved its
 * own, so its share of a week follows from it. Rides beyond the plan earn none. */
const WEEK = 70;
/** The share of a full week that a ride is, of WHOLE. */
export const share = (ride) => (ride.crystal ? WHOLE / Math.round(WEEK / ride.crystal) : 0);

/** What the rider has found, each with its time, and how far the next scan is. */
export function atlas(book) {
  const rides = Object.entries(book)
    .filter(([id, ride]) => id.startsWith("ride-") && ride.crystal)
    .map(([, ride]) => ride)
    .sort((a, b) => a.at - b.at);
  const found = [];
  let scanned = 0;
  for (const ride of rides) {
    scanned += share(ride);
    // A little less is enough, because 8 or 9 rides a week don't divide evenly.
    while (found.length < FINDS.length && scanned > WHOLE * (found.length + 1) - 0.01) found.push({ ...FINDS[found.length], at: ride.at });
  }
  const all = found.length === FINDS.length;
  return { found, all, part: all ? 1 : Math.max(0, scanned / WHOLE - found.length) };
}

/** What a ride changed: its part of a scan, and what it found. `added` is from settle(). */
export function scanned(book, added) {
  const before = Object.fromEntries(Object.entries(book).filter(([id]) => !added[id]));
  const { found, part, all } = atlas({ ...book, ...added });
  const news = found.slice(atlas(before).found.length);
  const full = SETS.filter(
    (set) => news.some((find) => find.set === set.id) && found.filter((find) => find.set === set.id).length === set.finds.length,
  );
  return { news, full, part, all };
}
