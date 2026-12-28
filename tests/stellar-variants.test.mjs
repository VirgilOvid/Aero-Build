import test from "node:test";
import assert from "node:assert/strict";
import { workout, findWorkout } from "../training.mjs";
import { selections, generate } from "../compose.mjs";
import { variants } from "../variety.mjs";
import { STELLAR } from "../stellar.mjs";
// "Sustained" is what a workout is without a style.
const shows = (w) => w.styleName === "Sustained" || w.brief.includes(", " + w.styleName.toLowerCase());
test("stellar names survive replay and preserve searchable effort styles", () => {
  const legacy = variants(workout);
  const original = new Set(Object.values(STELLAR));
  assert.equal(new Set(legacy.map((w) => w.name)).size, 12);
  for (const w of legacy) {
    assert.ok(w.name && !original.has(w.name));
    assert.ok(shows(w), w.brief);
    assert.ok(w.id.startsWith("aero-v1-"));
  }
  for (const w of selections(workout, {})) {
    assert.match(w.name, /^[^·]+ \d{4}$/);
    assert.ok(shows(w), w.brief);
    assert.doesNotMatch(w.brief, /\bmin\b/); // The screens show the length next to it
    assert.equal(findWorkout([], w.id).name, w.name);
  }
  const batch = generate(workout, { kind: "sweet", min: 60 });
  assert.equal(new Set(batch.map((w) => w.name)).size, batch.length);
});
