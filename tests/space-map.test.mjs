import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { clearest, STAR_PLACES, STOP_PLACES } from "../space/galaxy.mjs";
import { depart, SHIPS, STOPS, voyages } from "../space/rules.mjs";
import { STARS } from "../space/stars.mjs";

const art = new URL("../space/art/", import.meta.url);
const far = (place) => Math.hypot(...place);

test("Every stop, star and ship is on the map and has a small picture", () => {
  assert.deepEqual([...Object.keys(STOP_PLACES), "centauri"], STOPS.map(({ id }) => id));
  assert.deepEqual(Object.keys(STAR_PLACES).sort(), ["centauri", ...STARS.map(({ id }) => id)].sort());
  const drawn = JSON.parse(readFileSync(new URL("map.json", art)));
  for (const { id } of [...STOPS, ...STARS, ...SHIPS]) assert.equal(drawn[id]?.length, 4, id);
  assert.ok(existsSync(new URL("map.png", art)));
});

test("The stars are where they really are", () => {
  const D = 180 / Math.PI;
  // Seen from here: the angle along the galaxy, from its middle, and the angle above it
  for (const [id, along, up] of [["sirius", 227.2, -8.9], ["vega", 67.4, 19.2], ["fomalhaut", 20.5, -64.9], ["centauri", 315.7, -0.7]]) {
    const [x, y, z] = STAR_PLACES[id];
    assert.ok(Math.abs(((Math.atan2(z, x) * D + 360) % 360) - along) < 1, id);
    assert.ok(Math.abs(Math.asin(y / far([x, y, z])) * D - up) < 1, id);
  }
  // A star that is farther away is farther away on the map too.
  const byMap = [...STARS].sort((a, b) => far(STAR_PLACES[a.id]) - far(STAR_PLACES[b.id]) || a.lightYears - b.lightYears);
  byMap.slice(1).forEach((star, i) => assert.ok(star.lightYears >= byMap[i].lightYears, star.id));
  assert.ok(far(STAR_PLACES.centauri) < far(STAR_PLACES[byMap[0].id]));
});

test("The stops of the first trip don't cover each other", () => {
  const places = Object.values(STOP_PLACES);
  places.forEach((a, i) => places.slice(i + 1).forEach((b) => assert.ok(far(a.map((n, k) => n - b[k])) > 1.8)));
});

test("The stars to choose from are apart on the screen", () => {
  const flat = ([x, y, z], yaw, pitch) => [x * Math.sin(yaw) - z * Math.cos(yaw), y * Math.cos(pitch) - (x * Math.cos(yaw) + z * Math.sin(yaw)) * Math.sin(pitch)];
  let book = { "stop-centauri": { at: 1 } };
  let from = "centauri";
  // All voyages, always to another length than before
  for (let n = 0; n < STARS.length; n++) {
    const { choice } = voyages(book, 10 + n);
    const ids = [from, ...choice.map(({ id }) => id)];
    for (const pitch of [0.62, 0.95]) {
      const seen = ids.map((id) => flat(STAR_PLACES[id], clearest(ids, pitch), pitch));
      seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => assert.ok(far([a[0] - b[0], a[1] - b[1]]) > 2.5, ids.join())));
    }
    from = choice[n % choice.length].id;
    book = { ...book, ...depart(book, from, 10 + n), ["stop-" + from]: { at: 10 + n } };
  }
  assert.equal(voyages(book).choice.length, 0);
});
