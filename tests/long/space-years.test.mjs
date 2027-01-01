import test from "node:test";
import assert from "node:assert/strict";
import { playing, RIDERS, waits } from "../space-riders.mjs";

// The goal: never more than 4 weeks without something new, for 3 years (156 weeks), also for
// riders who miss some of their rides. space-five-years.test.mjs has the ones who miss none.
const YEARS = 156;
const WAIT = 4;
const played = Object.keys(RIDERS).flatMap((name) => [0.8, 0.5].map((share) => [name, share, playing(name, share, YEARS)]));

for (const [name, share, playing] of played)
  test(`The game gives a rider with ${name} a week something new for 3 years, with ${share * 100}% of the rides`, async () => {
    const { longest, last } = waits(await playing);
    assert.ok(longest <= WAIT, `${longest} weeks without anything new`);
    assert.ok(last > YEARS - WAIT, `the last new thing comes in week ${last}`);
  });
