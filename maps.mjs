// The route of an activity as a small map: which pictures of OpenStreetMap it needs, and
// where the line goes. The screens are in RouteMap.jsx.

/** One picture of the map, in its pixels. */
const TILE = 256;
/** A closer look shows no more of a road. */
const CLOSEST = 16;
/** Room between the route and the edge, as a part of the shorter side. */
const EDGE = 0.1;

/** Where a place is on the whole world, from 0 to 1. */
function world([lat, lng]) {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

/** { size, zoom, tiles, line } for a picture of this shape, or null without a route.
 * `size`, `tiles` and `line` share one scale, that of the map's pictures. */
export function mapOf(points, width, height) {
  // Some devices write 0, 0 until they know where they are.
  const places = points.filter(([lat, lng]) => (lat || lng) && Math.abs(lat) < 85 && Math.abs(lng) <= 180).map(world);
  if (places.length < 2) return null;
  let [left, top, right, bottom] = [1, 1, 0, 0];
  for (const [x, y] of places) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (left === right && top === bottom) return null;
  const edge = 2 * EDGE * Math.min(width, height);
  const fit = Math.log2(Math.min((width - edge) / (right - left), (height - edge) / (bottom - top)) / TILE);
  const zoom = Math.max(1, Math.min(CLOSEST, Math.round(fit)));
  const stretch = 2 ** Math.min(0.5, fit - zoom);
  const size = [width / stretch, height / stretch];
  const count = 2 ** zoom;
  const all = count * TILE;
  const from = [((left + right) / 2) * all - size[0] / 2, ((top + bottom) / 2) * all - size[1] / 2];

  const tiles = [];
  for (let y = Math.max(0, Math.floor(from[1] / TILE)); y < count && y * TILE < from[1] + size[1]; y++)
    for (let x = Math.floor(from[0] / TILE); x * TILE < from[0] + size[0]; x++)
      tiles.push({ x: ((x % count) + count) % count, y, left: x * TILE - from[0], top: y * TILE - from[1] });

  const line = [];
  places.forEach(([x, y], i) => {
    const at = [x * all - from[0], y * all - from[1]];
    const last = line.at(-1);
    if (!last || i === places.length - 1 || Math.hypot(at[0] - last[0], at[1] - last[1]) >= 1.5) line.push(at);
  });
  return { size, zoom, tiles, line };
}

export const tileUrl = (zoom, { x, y }) => `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
