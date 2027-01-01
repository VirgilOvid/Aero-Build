// Five years of the game, for riders who do all of their rides. space-years.test.mjs has the
// others. Each rider has a thread, or this would take minutes.
import test from "node:test";
import assert from "node:assert/strict";
import { playing, RIDERS, waits } from "../space-riders.mjs";
import { HELP, works } from "../../space/works.mjs";

const YEAR = 365 * 86400000;
const WEEKS = [156, 260];
const played = Object.fromEntries(Object.keys(RIDERS).map((name) => [name, playing(name, 1, WEEKS[1])]));
const until = (news, weeks) => waits(new Map([...news].filter(([week]) => week <= weeks)));

for (const name of Object.keys(RIDERS))
  test(`The game gives a rider with ${name} a week something new for 5 years`, async () => {
    const news = await played[name];
    for (const weeks of WEEKS) {
      const { longest, last } = until(news, weeks);
      assert.ok(longest <= 4 && last > weeks - 4, `${longest} weeks without anything new, and the last one in week ${last} of ${weeks}`);
    }
  });

/** Without what comes by itself: the finds of the atlas and of the crew, and machines that
 * double. Whatever comes next has to make these numbers better, never worse: the longest wait
 * in the first 3 years, and in all 5. */
const NOW = { "3 hours": [3, 3], "5 hours": [2, 3], "8 hours": [3, 3], "12 hours": [3, 3] };

for (const [name, most] of Object.entries(NOW))
  test(`The big things keep coming for 5 years with ${name} a week: ships, parts, upgrades, stars, colonies, expeditions and the crew`, async () => {
    const news = [...(await played[name])].filter(([, names]) => names.some((n) => !/^(find|double|salvage)-/.test(n)));
    for (const [i, weeks] of WEEKS.entries()) {
      const { longest, last } = until(news, weeks);
      assert.ok(longest <= most[i] && last >= weeks - most[i], `${longest} weeks at most, and the last one in week ${last} of ${weeks}`);
    }
  });

test("There is something to build for 5 years, and the riders end up close to each other", async () => {
  const all = {};
  for (const [name, news] of Object.entries(played)) {
    const { book } = await news;
    /** The levels at home and at the stars, so many years after the Moon. */
    const levels = (n) => {
      const { places, colonies } = works(book, book["stop-moon"].at + n * YEAR);
      return [places.reduce((sum, spot) => sum + spot.levels[0] + spot.levels[1], 0), colonies.reduce((sum, { total }) => sum + total, 0)];
    };
    const years = [0, 1, 2, 3, 4, 5].map(levels);
    const [home, stars] = [0, 1].map((i) => years.slice(1).map((sum, n) => sum[i] - years[n][i]));
    const said = `${name}: ${home} levels a year at home, and ${stars} at the stars`;
    assert.ok(home[0] >= 300 && home[4] >= 15 && stars.slice(1).every((n) => n >= 500), said);
    // The best level of what makes cargo is still ahead, so nobody is done.
    const { places } = works(book, book["stop-moon"].at + 5 * YEAR);
    assert.ok(places.some((spot) => spot.machines.some((one, machine) => machine !== HELP && one.cost !== null)));
    // Every entry is saved, and sent to the account. That has room for 100,000 of them.
    assert.ok(Object.keys(book).length < 10000, `${Object.keys(book).length} entries`);
    all[name] = years[5][0];
  }
  // More hours always get further, and a rider with few of them isn't left behind.
  const order = Object.values(all);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), JSON.stringify(all));
  assert.ok(all["3 hours"] > 0.8 * all["12 hours"], JSON.stringify(all));
});

test("Each colony grows faster than the one before, and none is done before the next star", async () => {
  for (const [name, news] of Object.entries(played)) {
    const { book } = await news;
    const { colonies } = works(book, book["stop-moon"].at + 5 * YEAR);
    // From the arrival until it's a city.
    const weeks = colonies.map(({ at, sizes }) => (sizes[3] - at) / (7 * 86400000)).filter((n) => n >= 0);
    assert.ok(weeks.length >= 15 && weeks[0] >= 2 && weeks[0] <= 12, `${name}: ${weeks}`);
    // The crew learns from all of them. Single ones differ, by their ground and by the week.
    const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;
    assert.ok(mean(weeks.slice(-5)) <= mean(weeks.slice(0, 5)), `${name}: ${weeks.map((n) => n.toFixed(1))}`);
  }
});
