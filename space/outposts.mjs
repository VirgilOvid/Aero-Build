// The outposts: a base at Alpha Centauri and at every star after it, with five buildings
// each. They use what a rider has too much of after the first trip, above all fuel, which
// no longer moves the ship. rules.mjs keeps the log book.
import { STARS } from "./stars.mjs";

/** From left to right, as in the drawing (art/outposts.py), with what each one costs at
 * the first outpost: [fuel, alloy, crystal]. */
export const BUILDINGS = [
  { id: "pad", name: "Landing pad", short: "Pad", note: "Lights on, so the ship finds its way down.", price: [500, 100, 120] },
  { id: "homes", name: "Homes", short: "Homes", note: "Warm, dry, and with a view of the star.", price: [700, 140, 160] },
  { id: "garden", name: "Garden", short: "Garden", note: "The only green thing for light-years.", price: [800, 160, 200] },
  { id: "power", name: "Power plant", short: "Power", note: "Keeps the lights on, day and night.", price: [900, 240, 250] },
  { id: "dish", name: "Observatory", short: "Dish", note: "Looks for the next place to go.", price: [1000, 200, 300] },
];
/** Each outpost costs this much more than the first one for every one before it. */
const FARTHER = 0.05;
/** The crystal that a finished outpost sends in every week with a ride. */
export const SUPPLY = 5;

/** Where there can be an outpost, by the id of its stop. */
export const PLACES = [
  { id: "centauri", name: "Alpha Centauri", lightYears: 4, fact: "Three stars, and the closest ones to the Sun." },
  ...STARS,
];

const round = (n) => Math.round(n / 10) * 10;
/** What a building costs at the outpost with this number. The first one is 0. */
export const cost = (building, number) => {
  const [fuel, alloy, crystal] = BUILDINGS[building].price.map((n) => round(n * (1 + FARTHER * number)));
  return { fuel, alloy, crystal };
};
