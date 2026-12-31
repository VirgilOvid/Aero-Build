// The atlas: every ride scans a part of the sky, and a full scan finds something real
// (finds.mjs). A full week is one scan, so all finds take three years, and riding more
// finds them sooner. Nothing of this is in the log book: it follows from the rides that
// are, so rides from before the atlas count too, and two devices always agree.
import { SETS } from "./finds.mjs";
import { plus, share } from "./rides.mjs";

/** All finds in the order in which they come. A set starts about every 12 finds and takes
 * about 36, so three are open at a time, and one is complete every three months. */
export const FINDS = SETS.flatMap((set, s) =>
  set.finds.map(([id, name, fact], i) => ({ id, name, fact, set: set.id, turn: s * 12 + i * 3 })),
).sort((a, b) => a.turn - b.turn);

/** What the rider has found, each with its time, and how far the next scan is. */
export function atlas(book) {
  const rides = Object.entries(book)
    .filter(([id]) => id.startsWith("ride-"))
    .map(([, ride]) => ride)
    .sort((a, b) => a.at - b.at);
  const found = [];
  let scanned = 0;
  for (const ride of rides) {
    scanned += share(ride) * plus(ride, "scan");
    // A tiny bit less is enough, because a third three times isn't quite one.
    while (found.length < FINDS.length && scanned > found.length + 1 - 1e-6) found.push({ ...FINDS[found.length], at: ride.at });
  }
  const all = found.length === FINDS.length;
  return { found, all, part: all ? 1 : Math.max(0, scanned - found.length) };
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
