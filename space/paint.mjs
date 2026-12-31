// The paint shop: colors, patterns and flames for the ship. Some are for sale, and the
// best ones come from training. Paint changes nothing but the look.
import { finished, withOthers } from "./rides.mjs";
import { entries, RESOURCES, shipState } from "./rules.mjs";

/** What the best paints ask for. None of it is about riding harder. `so` is how far the
 * rider is. */
const GOALS = {
  hours: { how: (n) => `${n.toLocaleString("en-US")} hours of training`, so: (facts) => facts.hours },
  rides: { how: (n) => `${n} finished workouts`, so: (facts) => facts.rides },
  weeks: { how: (n) => `${n} full weeks`, so: (facts) => facts.weeks },
  easy: { how: (n) => `${n} easy weeks as planned`, so: (facts) => facts.easy },
  plans: { how: () => "One finished plan", so: (facts) => facts.plans },
  tests: { how: () => "A better ramp test", so: (facts) => facts.tests },
};

export const KINDS = [
  { id: "color", name: "Color", one: "color" },
  { id: "pattern", name: "Pattern", one: "pattern" },
  { id: "flame", name: "Flames", one: "flames" },
];
/** Of each kind in the order in which they are shown. The first one is what a ship comes
 * with. `price` is in alloy and crystal, and `goal` one of GOALS. `hull` can fade from
 * one color to the next, from the front to the back. */
export const PAINTS = [
  { id: "white", kind: "color", name: "White", hull: ["#ffffff"], trim: "#ff5c52" },
  { id: "cherry", kind: "color", name: "Cherry", hull: ["#ff4b40"], trim: "#ffffff", price: [150, 20] },
  { id: "midnight", kind: "color", name: "Midnight", hull: ["#3f66d8"], trim: "#8fd0ff", price: [200, 30] },
  { id: "sky", kind: "color", name: "Sky", hull: ["#8fd0ff"], trim: "#1f4fc4", price: [250, 40] },
  { id: "slate", kind: "color", name: "Slate", hull: ["#6d7484"], trim: "#ff5c52", price: [300, 45] },
  { id: "sand", kind: "color", name: "Sand", hull: ["#e8c48c"], trim: "#b4552a", price: [350, 50] },
  { id: "mint", kind: "color", name: "Mint", hull: ["#9ff0cc"], trim: "#12806a", price: [400, 60] },
  { id: "rose", kind: "color", name: "Rose", hull: ["#ff9cc4"], trim: "#ffffff", goal: ["easy", 3] },
  { id: "yellow", kind: "color", name: "Yellow", hull: ["#ffd52e"], trim: "#2c2c34", goal: ["weeks", 12] },
  { id: "violet", kind: "color", name: "Violet", hull: ["#9a66ff"], trim: "#ffd86b", goal: ["hours", 100] },
  { id: "green", kind: "color", name: "Green", hull: ["#3fc065"], trim: "#ffffff", goal: ["rides", 100] },
  { id: "copper", kind: "color", name: "Copper", hull: ["#f0986a"], trim: "#3c8f86", goal: ["hours", 250] },
  { id: "sunset", kind: "color", name: "Sunset", hull: ["#ffd75c", "#ff7a4a", "#d43a7c", "#6a3ac0"], trim: "#ffffff", goal: ["weeks", 52] },
  { id: "aurora", kind: "color", name: "Aurora", hull: ["#7dffb0", "#38d6d0", "#3f8cff", "#a05cff"], trim: "#ffffff", goal: ["hours", 500] },
  { id: "nebula", kind: "color", name: "Nebula", hull: ["#ffb3e6", "#c25cff", "#5a49e8", "#2b2f86"], trim: "#ffe08a", goal: ["hours", 1000] },

  { id: "plain", kind: "pattern", name: "Plain" },
  { id: "stripe", kind: "pattern", name: "Racing stripes", price: [200, 30] },
  { id: "bands", kind: "pattern", name: "Bands", price: [300, 45] },
  { id: "checks", kind: "pattern", name: "Checks", price: [400, 60] },
  { id: "dots", kind: "pattern", name: "Dots", goal: ["rides", 50] },
  { id: "rainbow", kind: "pattern", name: "Rainbow", goal: ["plans", 1] },
  { id: "zigzag", kind: "pattern", name: "Zigzag", goal: ["easy", 8] },
  { id: "stars", kind: "pattern", name: "Stars", goal: ["weeks", 26] },
  { id: "scales", kind: "pattern", name: "Scales", goal: ["rides", 300] },

  { id: "flame", kind: "flame", name: "Standard" },
  { id: "flame-red", kind: "flame", name: "Red", flame: ["#ffffff", "#ff8c85", "#f64137", "#8a0a02"], price: [100, 15] },
  { id: "flame-blue", kind: "flame", name: "Blue", flame: ["#ffffff", "#7fb4ff", "#288bff", "#0b3d91"], price: [100, 15] },
  { id: "flame-white", kind: "flame", name: "White", flame: ["#ffffff", "#e4ecff", "#a8b4d0", "#4c566e"], price: [200, 30] },
  { id: "flame-green", kind: "flame", name: "Green", flame: ["#ffffff", "#a6ffb0", "#35d865", "#0b6b3a"], goal: ["weeks", 4] },
  { id: "flame-violet", kind: "flame", name: "Violet", flame: ["#ffffff", "#e0b0ff", "#a855ff", "#4a1390"], goal: ["tests", 1] },
  { id: "flame-gold", kind: "flame", name: "Gold", flame: ["#ffffff", "#ffe9a0", "#ffbf33", "#a55a00"], goal: ["rides", 200] },
  { id: "flame-rainbow", kind: "flame", name: "Rainbow", goal: ["weeks", 104] },
];

/** What the rider has done so far. `logs` are all rides, also those from before the game.
 * What other apps recorded is in the book. */
function factsOf(book, logs) {
  const weeks = entries(book, "week");
  let lowest = Infinity;
  let tests = 0;
  for (const log of [...logs].sort((a, b) => a.start - b.start))
    if (log.rampCalculatedFtp > 0) {
      if (log.rampCalculatedFtp > lowest) tests++;
      lowest = Math.min(lowest, log.rampCalculatedFtp);
    }
  return {
    hours: Math.floor(withOthers(book, logs).reduce((sum, log) => sum + log.seconds, 0) / 3600),
    rides: entries(book, "ride").filter(finished).length,
    weeks: weeks.filter((week) => week.full).length,
    easy: weeks.filter((week) => week.easy).length,
    plans: entries(book, "plan").length,
    tests,
  };
}

/** All paints, with whether the rider has them, what they cost or ask for, and how far
 * the rider is. */
export function paints(book, logs) {
  const facts = factsOf(book, logs);
  return PAINTS.map(({ price, goal, ...paint }) => {
    if (price) return { ...paint, has: !!book["paint-" + paint.id], price: { fuel: 0, alloy: price[0], crystal: price[1] } };
    if (!goal) return { ...paint, has: true };
    const [name, of] = goal;
    const so = Math.min(of, GOALS[name].so(facts));
    return { ...paint, has: so >= of, goal: { how: GOALS[name].how(of), so, of } };
  });
}

/** The paints that the rider earned with this ride. `added` is what it put in the book. */
export function newPaints(book, added, logs, log) {
  const before = paints(
    Object.fromEntries(Object.entries(book).filter(([id]) => !added[id])),
    logs.filter(({ id }) => id !== log.id),
  );
  const after = paints({ ...book, ...added }, [...logs.filter(({ id }) => id !== log.id), log]);
  return after.filter((paint, i) => paint.has && !before[i].has);
}

/** The entry for a paint that is for sale. */
export function buyPaint(book, id, now = Date.now()) {
  const wanted = paints(book, []).find((paint) => paint.id === id);
  if (!wanted?.price || wanted.has) return {};
  const { has } = shipState(book, now);
  return RESOURCES.some((name) => wanted.price[name] > has[name]) ? {} : { ["paint-" + id]: { at: now, paid: wanted.price } };
}

/** The look in the profile is one text with a paint of each kind, like "cherry dots flame". */
export function readLook(text) {
  const ids = String(text ?? "").split(" ");
  const all = (kind) => PAINTS.filter((paint) => paint.kind === kind);
  return Object.fromEntries(KINDS.map(({ id }) => [id, all(id).find((paint) => ids.includes(paint.id)) ?? all(id)[0]]));
}
export const writeLook = (look) => KINDS.map(({ id }) => look[id].id).join(" ");

// ------------------------------------------------------------------ Painting --

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, part) => a.map((n, i) => n + (b[i] - n) * part);
const shade = (color, light) => color.map((n) => Math.round(n * light));

/** Where the middle of each ship is on its picture, and how far it's turned. Patterns
 * follow the ship. */
const SHAPES = {
  plane: { x: 104, y: 128, turn: 25, long: 200 },
  rocket: { x: 114, y: 118, turn: 15, long: 220 },
  hauler: { x: 124, y: 118, turn: 14, long: 210 },
  ring: { x: 104, y: 118, turn: 16, long: 200 },
  swatch: { x: 11, y: 11, turn: 0, long: 22 },
};
const RAINBOW = ["#ff4b40", "#ff9a3d", "#ffd52e", "#3fc065", "#3f8cff", "#9a66ff"].map(rgb);
const mod = (n, by) => ((n % by) + by) % by;

/** Whether a pattern is on this place: `u` goes across the ship and `v` along it. A color
 * instead of true is the pattern's own. */
const PATTERNS = {
  stripe: (u) => Math.abs(Math.abs(u) - 5) < 2.5,
  bands: (_, v) => mod(v, 22) < 8,
  checks: (u, v) => mod(Math.floor(u / 7) + Math.floor(v / 7), 2) < 1,
  dots(u, v) {
    const row = Math.floor(v / 11);
    return Math.hypot(mod(u + (row % 2 ? 6 : 0), 12) - 6, mod(v, 11) - 5.5) < 3.2;
  },
  zigzag: (u, v) => mod(v + Math.abs(mod(u, 16) - 8), 16) < 6,
  rainbow(_, v) {
    const place = mod(v, 44);
    return place < 30 && RAINBOW[Math.floor(place / 5)];
  },
  stars(u, v) {
    const row = Math.floor(v / 15);
    const [x, y] = [Math.abs(mod(u + (row % 2 ? 8 : 0), 16) - 8), Math.abs(mod(v, 15) - 7.5)];
    return x + y < 2.6 || (x < 1 && y < 5) || (y < 1 && x < 5);
  },
  scales(u, v) {
    const row = Math.floor(v / 8);
    const far = Math.hypot(mod(u + (row % 2 ? 6 : 0), 12) - 6, mod(v, 8));
    return far > 5 && far < 7.4;
  },
};

/** art/flames.py gave the flames in the pictures colors that are one step off, so that
 * they can be told from the hull. This is how far from the middle of the flame each is. */
const FLAME = new Map(
  [
    [[255, 255, 254], 0],
    [[250, 140, 134], 1],
    [[96, 154, 247], 1],
    [[246, 65, 54], 2],
    [[40, 139, 254], 2],
    [[28, 103, 226], 2],
    [[196, 29, 21], 3],
    [[135, 7, 1], 3],
    [[21, 82, 185], 3],
    [[11, 61, 144], 3],
    [[10, 42, 103], 3],
  ].map(([[r, g, b], step]) => [(r << 16) | (g << 8) | b, step]),
);

export const isFlame = (r, g, b) => FLAME.has((r << 16) | (g << 8) | b);

/** A function that gives the new color of a pixel, or null if it stays. A picture of an
 * upgraded part has its own carbon and gold, so only its trim is painted: `trimOnly`. */
export function painter(look, ship, trimOnly = false) {
  const { color, pattern, flame } = look;
  const { x: midX, y: midY, turn, long } = SHAPES[ship];
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const hull = color.hull.map(rgb);
  const trim = rgb(color.trim);
  const flames = flame.flame?.map(rgb);
  const drawn = PATTERNS[pattern.id];
  const same = color === PAINTS[0];
  if (same && !drawn && flame.id === "flame") return null;

  return (r, g, b, x, y) => {
    const place = () => [(x - midX) * cos + (y - midY) * sin, (y - midY) * cos - (x - midX) * sin];
    const step = FLAME.get((r << 16) | (g << 8) | b);
    if (step != null) {
      if (flames) return flames[step];
      if (flame.id !== "flame-rainbow") return null;
      if (!step) return [255, 255, 255];
      return shade(RAINBOW[Math.floor(mod(place()[1], 36) / 6)], step === 3 ? 0.6 : 1);
    }
    const light = Math.max(r, g, b);
    if (light - Math.min(r, g, b) < 34) {
      // Gray is the hull, and what is nearly black holds it together.
      if (trimOnly || light < 60 || (same && !drawn)) return null;
      const [u, v] = place();
      const on = drawn?.(u, v);
      if (!on && same) return null;
      const part = Math.min(0.999, Math.max(0, v / long + 0.5)) * (hull.length - 1);
      const base = on === true ? trim : on || mix(hull[Math.floor(part)], hull[Math.ceil(part)], part % 1);
      return shade(base, light / 255);
    }
    // Red is the trim, and gold isn't. Windows, tanks and solar panels stay blue.
    if (same || r < g + 40 || g - b > 15 || b > g + 15) return null;
    return shade(trim, Math.min(1, light / 250));
  };
}
