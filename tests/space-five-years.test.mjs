// Five years of the game. This takes the simulation the longest, so it's beside
// space-years.test.mjs and not in it.
import test from "node:test";
import assert from "node:assert/strict";
import { play, RIDERS, waits } from "./space-riders.mjs";
import { HELP, works } from "../space/works.mjs";

const YEARS = [156, 260];
/** Without what comes by itself: the finds of the atlas and of the crew, and machines that double. Whatever comes next has to make these numbers
 * better, never worse: the longest wait in the first 3 years, and in all 5. */
const NOW = { "3 hours": [2, 3], "5 hours": [3, 4], "8 hours": [3, 4], "12 hours": [4, 5] };

for (const [name, most] of Object.entries(NOW))
  test(`The big things keep coming for 5 years with ${name} a week: ships, parts, upgrades, stars, outposts, expeditions and the crew`, () => {
    const news = [...play(RIDERS[name], 1, 260)].filter(([, names]) => names.some((n) => !/^(find|double|salvage)-/.test(n)));
    for (const [i, weeks] of YEARS.entries()) {
      const { longest, last } = waits(new Map(news.filter(([week]) => week <= weeks)));
      assert.ok(longest <= most[i] && last >= weeks - most[i], `${longest} weeks at most, and the last one in week ${last} of ${weeks}`);
    }
  });

test("The outposts have something to build for 5 years, and the riders end up close to each other", () => {
  const all = {};
  for (const [name, rides] of Object.entries(RIDERS)) {
    const { book } = play(rides, 1, 260);
    const bought = Object.entries(book).filter(([id]) => id.startsWith("work-"));
    const first = book["stop-moon"].at;
    const year = (n) => bought.filter(([, { at }]) => at - first >= (n - 1) * 365 * 86400000 && at - first < n * 365 * 86400000).length;
    assert.ok(year(1) >= 300 && year(5) >= 20, `${name}: ${[1, 2, 3, 4, 5].map(year)} levels a year`);
    // The best level of what makes cargo is still ahead, so nobody is done.
    const { places } = works(book, first + 5 * 365 * 86400000);
    assert.ok(places.some((spot) => spot.machines.some((one, machine) => machine !== HELP && one.cost !== null)));
    // Every entry is saved and sent to the account.
    assert.ok(Object.keys(book).length < 5000, `${Object.keys(book).length} entries`);
    all[name] = places.reduce((sum, spot) => sum + spot.levels[0] + spot.levels[1], 0);
  }
  // More hours always get further, and a rider with few of them isn't left behind.
  const order = Object.values(all);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), JSON.stringify(all));
  assert.ok(all["3 hours"] > 0.8 * all["12 hours"], JSON.stringify(all));
});
