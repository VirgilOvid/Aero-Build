// The colonies: a new start at Alpha Centauri and at every star after it, with five
// buildings. Fuel, alloy and crystal build them, and then a colony grows by the cargo that
// it makes itself. Every one before it has taught the crew something, so the next one grows
// faster. works.mjs lets them work, and rules.mjs keeps the log book.
import { STARS } from "./stars.mjs";

/** From left to right, as in the drawing (art/outposts.py). `price` is what each one costs
 * at the first colony: [fuel, alloy, crystal]. The ship needs a pad to land, so that's
 * free. The first three make cargo, and the others help. */
export const BUILDINGS = [
  { id: "pad", name: "Landing pad", price: [0, 0, 0] },
  { id: "homes", name: "Homes", price: [700, 140, 160] },
  { id: "garden", name: "Garden", price: [800, 160, 200] },
  { id: "power", name: "Power plant", price: [900, 240, 250] },
  { id: "dish", name: "Observatory", price: [1000, 200, 300] },
];
/** Each colony costs this much more than the first one for every one before it. */
const FARTHER = 0.05;
/** The crystal that an observatory sends in every week with a ride. */
export const supply = (level) => (level ? 3 + 2 * level : 0);

/** How large a colony is, by all of its levels together. Each size but the first pays once,
 * and the ones up to City also ask for a choice (PATHS in works.mjs). */
export const SIZES = [
  { name: "Camp", from: 0 },
  { name: "Village", from: 10, alloy: 40, crystal: 20 },
  { name: "Town", from: 30, alloy: 80, crystal: 40 },
  { name: "City", from: 60, alloy: 120, crystal: 60 },
  { name: "Metropolis", from: 85, alloy: 160, crystal: 80 },
  { name: "Capital", from: 110, alloy: 200, crystal: 100 },
  { name: "Hub", from: 135, alloy: 240, crystal: 120 },
];
export const sizeOf = (levels) => SIZES.findLastIndex(({ from }) => levels >= from);
/** What a size pays at a star that is so many weeks away. That's by the week, as for the
 * star itself (stars.mjs), so many short trips pay no better than a few long ones. */
export const sizePay = (size, weeks = 12) => {
  const { alloy, crystal } = SIZES[size];
  return { alloy: Math.round((alloy * weeks) / 12), crystal: Math.round((crystal * weeks) / 12) };
};

/** Where there can be a colony, by the id of its stop. */
export const PLACES = [
  { id: "centauri", name: "Alpha Centauri", lightYears: 4, fact: "Three stars, and the closest ones to the Sun." },
  ...STARS,
];

const round = (n) => Math.round(n / 10) * 10;
/** What a building costs at the colony with this number. The first one is 0. */
export const cost = (building, number) => {
  const [fuel, alloy, crystal] = BUILDINGS[building].price.map((n) => round(n * (1 + FARTHER * number)));
  return { fuel, alloy, crystal };
};
