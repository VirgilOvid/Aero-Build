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

test("The big things keep coming for 5 years: ships, parts, upgrades, stars, outposts, expeditions and the crew", () => {
  // Without the finds, which end after 3 years. Whatever comes next has to make these
  // numbers better, never worse: the longest wait in the first 3 years, and in all 5.
  const NOW = { "3 hours": [3, 5], "5 hours": [3, 4], "8 hours": [2, 2], "12 hours": [2, 2] };
  for (const [name, most] of Object.entries(NOW))
    for (const [i, weeks] of [YEARS, 260].entries()) {
      const big = new Map([...play(RIDERS[name], 1, weeks)].filter(([, names]) => names.some((n) => !n.startsWith("find-"))));
      const { longest, last } = waits(big);
      assert.ok(longest <= most[i] && last >= weeks - most[i], `${name}: ${longest} weeks at most, and the last one in week ${last} of ${weeks}`);
    }
});
