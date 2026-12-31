// What the crew brings back: once the rider has reached the Moon, every few hours on the
// bike somebody finds a thing, and the rider decides what becomes of it. One way helps now
// and the other one later, or in another place. Nothing runs out: a find waits until the
// rider has chosen. The choice is the entry `salvage-<number>-<way>` in the log book.
import { gain } from "./projects.mjs";
import { hoursOf, plus } from "./rides.mjs";

/** So many hours on the bike bring one. The drone hangar makes them fewer. */
export const EVERY = 4;
/** What a way gives. Alloy and crystal are half an hour's worth of riding. */
export const GIVES = {
  alloy: (pays) => ({ alloy: Math.round(pays.alloy / 2) }),
  crystal: (pays) => ({ crystal: Math.round(pays.crystal / 2) }),
  /** This many hours of what all outposts make, at once. */
  hours: () => ({ hours: 12 }),
  /** Days of power. */
  days: () => ({ days: 2 }),
  /** Percent more from all outposts, for good. */
  boost: () => ({ boost: 2 }),
};

/** In the order in which they come, and then again from the start. A new one goes at the
 * end, and so does its drawing (art/salvage.py). */
export const SALVAGE = [
  { id: "satellite", name: "Old satellite", ways: [["Scrap it", "alloy"], ["Repair it", "boost"]] },
  { id: "crate", name: "Locked crate", ways: [["Open it", "hours"], ["Trade it", "crystal"]] },
  { id: "ice", name: "Ice core", ways: [["Melt it", "days"], ["Study it", "crystal"]] },
  { id: "rover", name: "Lost rover", ways: [["Take it apart", "alloy"], ["Put it to work", "boost"]] },
  { id: "seeds", name: "Strange seeds", ways: [["Trade them", "hours"], ["Plant them", "boost"]] },
  { id: "sail", name: "Solar sail", ways: [["Unfold it", "days"], ["Cut it up", "alloy"]] },
  { id: "meteorite", name: "Meteorite", ways: [["Crush it", "hours"], ["Polish it", "crystal"]] },
  { id: "beacon", name: "Radio beacon", ways: [["Follow it", "crystal"], ["Switch it on", "boost"]] },
  { id: "battery", name: "Giant battery", ways: [["Plug it in", "days"], ["Sell it", "crystal"]] },
  { id: "toolbox", name: "Lost toolbox", ways: [["Melt it down", "alloy"], ["Use it", "boost"]] },
  { id: "comet", name: "Comet dust", ways: [["Burn it", "days"], ["Sift it", "hours"]] },
  { id: "robot", name: "Sleeping robot", ways: [["Trade it", "hours"], ["Wake it up", "boost"]] },
  { id: "map", name: "Star map", ways: [["Follow it", "hours"], ["Frame it", "crystal"]] },
  { id: "record", name: "Golden record", ways: [["Sell it", "crystal"], ["Play it", "boost"]] },
  { id: "engine", name: "Spare engine", ways: [["Fire it up", "days"], ["Take it apart", "alloy"]] },
];

const entryId = (number, way) => `salvage-${number}-${way}`;

/** What waits for the rider: the oldest one, and how many there are. `after` are the hours
 * until the next one. */
export function salvage(book) {
  const from = book["stop-moon"]?.at ?? Infinity;
  let hours = 0;
  for (const id in book) if (id.startsWith("ride-") && book[id].sec && book[id].at > from) hours += hoursOf(book[id]) * (plus(book[id], "finds") + gain(book, "hangar", book[id].at) / 100);
  const all = Math.floor(hours / EVERY + 1e-9);
  const open = [];
  for (let n = 0; n < all; n++) if (!book[entryId(n, 0)] && !book[entryId(n, 1)]) open.push(n);
  return { number: open[0] ?? null, find: open.length ? SALVAGE[open[0] % SALVAGE.length] : null, waiting: open.length, all, after: EVERY - (hours - all * EVERY) };
}

/** The entry for what the rider chose. */
export function decide(book, way, pays, now = Date.now()) {
  const { number, find } = salvage(book);
  return find?.ways[way] ? { [entryId(number, way)]: { at: now, ...GIVES[find.ways[way][1]](pays) } } : {};
}
