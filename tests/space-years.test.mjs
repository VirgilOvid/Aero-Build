import test from "node:test";
import assert from "node:assert/strict";
import { play, RIDERS, waits } from "./space-riders.mjs";

// The goal: never more than 4 weeks without something new, for 3 years (156 weeks). The
// atlas alone does that, so a change to it has to keep this true.
const YEARS = 156;
const WAIT = 4;

for (const [name, rides] of Object.entries(RIDERS))
  for (const share of [1, 0.8, 0.5])
    test(`The game gives a rider with ${name} a week something new for 3 years, with ${share * 100}% of the rides`, () => {
      const news = play(rides, share, YEARS);
      const { longest, last } = waits(news);
      assert.ok(longest <= WAIT, `${longest} weeks without anything new`);
      assert.ok(last > YEARS - WAIT, `the last new thing comes in week ${last}`);
    });
