// Colors the pictures of the refitted ships (art/forms.py). Upgraded parts look like those of
// the first ships (art/levels.py): level 2 has a light edge, 3 is carbon, 4 is gold, and 5
// black and gold with a glow. Here the app does that itself, because the picture comes with
// a second one that says which part each pixel belongs to.
import { isFlame } from "./paint.mjs";

const EDGE = [120, 220, 255];
const GLOW = [255, 214, 110];
const CARBON = [[8, 8, 12], [18, 18, 24], [30, 30, 38], [44, 44, 54], [62, 62, 76], [88, 90, 108], [138, 144, 168]];
const GOLD = [[58, 30, 4], [110, 62, 10], [168, 104, 20], [214, 148, 36], [245, 190, 66], [255, 224, 128], [255, 246, 205]];
/** The steps between the parts on the second picture. */
const STEP = 30;
/** Of these six the hull and what only this shape has aren't parts that go up. */
const PARTS = 6;

const tone = (ramp, light) => ramp[Math.min(ramp.length - 1, Math.floor(light * ramp.length))];
const isGray = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) < 60;
const lightOf = (r, g, b) => (0.3 * r + 0.59 * g + 0.11 * b) / 255;

/** Changes the picture `data` (rows of RGBA) to a ship with parts of these `levels`. `parts` is
 * the second picture, and `paint` and `trim` are the painters for hull and upgraded parts
 * (paint.mjs), or null. With `only`, just that part stays. */
export function finish(data, parts, width, { levels, paint, trim, only = null }) {
  const high = data.length / 4 / width;
  const partOf = (at) => (parts[at * 4 + 3] ? parts[at * 4] / STEP : -1);
  const old = data.slice();
  const mine = Array.from({ length: PARTS }, () => []);
  for (let at = 0; at < data.length / 4; at++) {
    const part = partOf(at);
    if (part >= 0 && part < PARTS && !isFlame(...old.subarray(at * 4, at * 4 + 3))) mine[part].push(at);
  }
  if (only !== null) data.fill(0);
  else if (paint) recolor(data, width, paint);
  const set = (at, color, alpha = 255) => {
    data.set(color, at * 4);
    data[at * 4 + 3] = alpha;
  };
  mine.forEach((places, part) => {
    const level = levels[part];
    if (only !== null && only !== part) return;
    if (level < 2) {
      if (only !== null) for (const at of places) set(at, old.subarray(at * 4, at * 4 + 3));
      return;
    }
    const color = (at) => [old[at * 4], old[at * 4 + 1], old[at * 4 + 2]];
    // Blue and red are dark, so their own range of light becomes the whole ramp.
    const bright = places.filter((at) => !isGray(...color(at)));
    const colorful = bright.length > places.length / 2;
    const lights = bright.map((at) => color(at).reduce((a, b) => a + b)).sort((a, b) => a - b);
    const [low, top] = [lights[Math.floor(lights.length / 20)] ?? 0, lights.at(-1 - Math.floor(lights.length / 20)) ?? 1];
    const glow = new Map();
    for (const at of places) {
      const [x, y] = [at % width, Math.floor(at / width)];
      const [r, g, b] = color(at);
      const gray = isGray(r, g, b);
      const light = gray ? lightOf(r, g, b) : 0.2 + 0.62 * Math.min(1, Math.max(0, (r + g + b - low) / Math.max(1, top - low)));
      const outside = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => x + i >= 0 && x + i < width && y + j >= 0 && y + j < high && !old[(at + i + j * width) * 4 + 3]);
      let now = [r, g, b];
      if (outside && level < 4) now = EDGE;
      else if (level === 3 && (gray || colorful)) now = tone(CARBON, light);
      else if (level === 4 && (gray || colorful)) now = tone(GOLD, light * (gray ? 1 : 1.1));
      else if (level === 5) now = gray ? tone(GOLD, light * 1.1) : tone(CARBON, light);
      set(at, (level > 2 ? trim : paint)?.(...now, x, y) ?? now);
      if (level < 5) continue;
      for (let i = -3; i <= 3; i++)
        for (let j = -3; j <= 3; j++) {
          const [far, a, b] = [i * i + j * j, x + i, y + j];
          if (far > 10 || a < 0 || a >= width || b < 0 || b >= high) continue;
          const to = b * width + a;
          if (!old[to * 4 + 3]) glow.set(to, Math.min(glow.get(to) ?? 99, far));
        }
    }
    for (const [at, far] of glow) set(at, GLOW, 200 - 16 * far);
  });
}

/** Paints every pixel of a picture. */
export function recolor(data, width, paint) {
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const at = i / 4;
    const color = paint(data[i], data[i + 1], data[i + 2], at % width, Math.floor(at / width));
    if (color) data.set(color, i);
  }
}
