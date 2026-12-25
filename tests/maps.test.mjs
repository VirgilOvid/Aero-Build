import assert from "node:assert/strict";
import { test } from "node:test";
import { mapOf, tileUrl } from "../maps.mjs";

/** A round ride of about `km` kilometers from one side to the other */
const loop = (lat, lng, km, count = 600) =>
  Array.from({ length: count }, (_, i) => {
    const angle = (i / (count - 1)) * 2 * Math.PI;
    const r = km / 222;
    return [lat + r * Math.sin(angle), lng + (r * Math.cos(angle)) / Math.cos((lat * Math.PI) / 180)];
  });

test("a place lands on the picture that OpenStreetMap has of it", () => {
  // From the Slippy map tilenames page of the OpenStreetMap wiki: this place is on 18/232798/103246.
  const { zoom, tiles, size } = mapOf(loop(35.6590699, 139.7006793, 0.2), 320, 200);
  const middle = tiles.find((t) => t.left <= size[0] / 2 && t.left + 256 > size[0] / 2 && t.top <= size[1] / 2 && t.top + 256 > size[1] / 2);
  assert.equal(zoom, 16);
  assert.deepEqual([middle.x, middle.y], [232798 >> 2, 103246 >> 2]);
  assert.equal(tileUrl(zoom, middle), "https://tile.openstreetmap.org/16/58199/25811.png");
});

test("the whole route is in the map, and fills it", () => {
  for (const [lat, lng, km] of [[47, 8, 3], [47, 8, 40], [-33.9, 151.2, 12], [64.1, -21.9, 150], [0.01, 0.01, 8], [40, -100, 900]]) {
    const { size, line, tiles, zoom } = mapOf(loop(lat, lng, km), 320, 200);
    const heights = line.map(([, y]) => y);
    for (const [x, y] of line) assert.ok(x > 0 && x < size[0] && y > 0 && y < size[1], `${lat} ${lng} ${km}`);
    const part = (Math.max(...heights) - Math.min(...heights)) / size[1];
    assert.ok(part > 0.75 && part < 0.85, `${km} km fill ${part}`);
    // The pictures cover the map, and there are only as many as it needs.
    assert.ok(Math.min(...tiles.map((t) => t.left)) <= 0 && Math.max(...tiles.map((t) => t.left)) + 256 >= size[0]);
    assert.ok(Math.min(...tiles.map((t) => t.top)) <= 0 && Math.max(...tiles.map((t) => t.top)) + 256 >= size[1]);
    assert.ok(tiles.length <= 12, `${tiles.length} pictures at zoom ${zoom}`);
  }
});

test("a long ride isn't drawn in every second", () => {
  const { line } = mapOf(loop(47, 8, 40, 14400), 320, 200);
  assert.ok(line.length < 600, line.length + " points");
  assert.deepEqual(line.at(-1).map(Math.round), line[0].map(Math.round), "it ends where it began");
});

test("a small lap isn't shown closer than the map is good for", () => {
  const { zoom, line, size } = mapOf(loop(47, 8, 0.12), 320, 200);
  assert.equal(zoom, 16);
  assert.ok(line.every(([x, y]) => x > 0 && x < size[0] && y > 0 && y < size[1]));
});

test("no map without a route", () => {
  assert.equal(mapOf([], 320, 200), null);
  assert.equal(mapOf([[47, 8]], 320, 200), null);
  assert.equal(mapOf([[47, 8], [47, 8]], 320, 200), null, "standing still");
  assert.equal(mapOf([[0, 0], [0, 0], [47, 8]], 320, 200), null);
  // The first seconds without a signal don't pull the map to Africa.
  assert.ok(mapOf([[0, 0], ...loop(47, 8, 5)], 320, 200).zoom > 10);
});

test("the edges of the world", () => {
  const { tiles } = mapOf(loop(-16.8, 179.99, 30), 320, 200);
  assert.ok(tiles.every(({ x, y }) => x >= 0 && y >= 0));
  const line = mapOf([[47, 8], [47, 8.2]], 320, 200);
  assert.ok(line.size.every(Number.isFinite) && line.tiles.length);
});
