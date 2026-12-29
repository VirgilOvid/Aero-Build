// The outposts that work: what powers them, what they make, and what two devices do to them.
import assert from "node:assert/strict";
import test from "node:test";
import { CREW } from "../space/crew.mjs";
import { price, settle, settleIn, shipState, STOPS } from "../space/rules.mjs";
import { readItem } from "../shared/checks.ts";
import { DOUBLE, HELP, help, helps, makes, most, POWER, priceOf, send, short, STAR, STORE, upgrade, works, WORKS } from "../space/works.mjs";

const HOUR = 3600000;
const DAY = 24 * HOUR;
const START = new Date("2027-01-04T18:00:00").getTime();
const ride = (day, crystal, more = {}) => ({ [`ride-${day}`]: { at: START + day * DAY, week: "2027-01-04", fuel: 60, alloy: 0, crystal, ...more } });
const moon = { "stop-moon": { at: START } };
const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
/** Machines that were given, not bought. */
const given = (place, machine, levels, at = START) =>
  Object.fromEntries(Array.from({ length: levels }, (_, i) => [`work-${WORKS[place].id}-${machine}-${i + 1}`, { at, paid: { cargo: 0 } }]));
const everywhere = Object.fromEntries(STOPS.map(({ id }) => ["stop-" + id, { at: START }]));

test("There's an outpost at every stop of the first trip, in its order", () => {
  assert.deepEqual(WORKS.map(({ id }) => id), STOPS.map(({ id }) => id).filter((id) => id !== "centauri" && id !== "earth"));
  for (const { machines, home } of WORKS) {
    assert.equal(new Set(machines).size, 3);
    assert.equal(new Set(home).size, 2);
    for (const who of home) assert.ok(CREW[who]);
  }
  // Everybody likes it somewhere, so nobody of the crew is worth less.
  for (const who of CREW.keys()) assert.ok(WORKS.filter(({ home }) => home.includes(who)).length >= 3);
});

test("The outposts start at the Moon, and the first drill is free", () => {
  const rode = ride(0, 70);
  assert.equal(works(rode, START + DAY), null);
  let book = { ...rode, ...moon };
  assert.equal(works(book, START + DAY).cargo, 0);
  assert.deepEqual(upgrade(book, 1, 0, START + DAY), {}, "Mars isn't reached yet");
  assert.deepEqual(upgrade(book, 0, 1, START + DAY), {}, "There's no cargo for a smelter");
  book = { ...book, ...upgrade(book, 0, 0, START + DAY) };
  close(works(book, START + 2 * DAY).cargo, 24 * makes(0, 0, 1));
  assert.equal(works(book, START + DAY - 1).rate, 0);
});

test("Every hour on the bike is power, easy or hard, planned or not", () => {
  const until = (book) => works({ ...moon, ...book }, START + 6 * DAY).until;
  const hour = (day, more) => ride(day, 15, { sec: 3600, of: 171, ...more });
  assert.equal(until(hour(0)), START + POWER * DAY);
  assert.equal(until(hour(0, { fuel: 900, alloy: 500, done: true })), until(hour(0)));
  assert.equal(until({ ...hour(0), ...hour(1) }), START + 2 * POWER * DAY);
  assert.equal(until(hour(0, { sec: 7200 })), START + 2 * POWER * DAY);
  // Three hours are enough for a week.
  assert.ok(3 * POWER > 7);
});

test("A ride from before is power as it was then", () => {
  const until = (book) => works({ ...moon, ...book }, START + 6 * DAY).until;
  assert.equal(until({ ...ride(0, 24), ...ride(2, 23), ...ride(4, 23) }), START + 9 * DAY);
  assert.equal(until({ ...ride(0, 70), ...ride(5, 0, { fuel: 900, alloy: 500 }) }), START + 9 * DAY);
});

test("Two weeks can be kept, and what is more than that is made at once", () => {
  const base = { ...moon, ...given(0, 0, 3) };
  const ridden = (hours) => ({ ...base, ...ride(1, 15, { sec: 3600 * hours, of: 171 }) });
  const [some, full, more] = [4, STORE / POWER, 10].map((hours) => works(ridden(hours), START + DAY));
  assert.equal(some.until, START + DAY + 4 * POWER * DAY);
  assert.equal(full.until, START + DAY + STORE * DAY);
  assert.deepEqual([more.until, full.cargo], [full.until, 0]);
  close(more.cargo, (10 * POWER - STORE) * 24 * makes(0, 0, 3));
  // So an hour more is always worth the same, sooner or later.
  const end = START + 90 * DAY;
  const all = [2, 4, 8, 16].map((hours) => works(ridden(hours), end).cargo / hours);
  for (const one of all) close(one, POWER * 24 * makes(0, 0, 3));
  close(works(ridden(10), START + DAY, START).places[0].made, more.cargo);
  close(works({ ...ridden(4), ...everywhere, ...given(5, HELP, 2) }, START + 2 * DAY).until, START + DAY + 4 * POWER * 1.16 * DAY);
});

test("Without power the outposts wait, and nothing is lost", () => {
  const book = { ...moon, ...ride(0, 70), ...given(0, 0, 3) };
  const there = works(book, START + 9 * DAY).cargo;
  const later = works(book, START + 60 * DAY);
  close(later.cargo, there);
  assert.equal(later.on, false);
  assert.ok(works({ ...book, ...ride(60, 14) }, START + 61 * DAY).cargo > there);
});

test("Every fifth level doubles a machine, and each level costs more", () => {
  for (const machine of [0, 1]) {
    for (let level = 2; level <= most(machine); level++) {
      assert.ok(priceOf(0, machine, level) > priceOf(0, machine, level - 1));
      const more = makes(0, machine, level) / makes(0, machine, level - 1);
      if (level % DOUBLE) assert.ok(more <= 2);
      else close(more, (2 * level) / (level - 1));
    }
  }
  // A place further away makes more, and takes longer to pay for itself.
  for (let place = 1; place < WORKS.length; place++) {
    assert.ok(makes(place, 0, 1) > makes(place - 1, 0, 1));
    if (place > 1) assert.ok(priceOf(place, 0, 1) / makes(place, 0, 1) > priceOf(place - 1, 0, 1) / makes(place - 1, 0, 1));
  }
});

test("A machine is paid once, and never beyond its best level", () => {
  let book = { ...moon, ...ride(0, 70), ...given(0, 0, 10) };
  const now = START + 5 * DAY;
  const before = works(book, now);
  book = { ...book, ...upgrade(book, 0, 1, now) };
  const after = works(book, now);
  close(before.cargo - after.cargo, before.places[0].machines[1].cost);
  assert.deepEqual(after.places[0].levels, [10, 1, 0]);
  assert.equal(works({ ...book, ...given(0, 0, 50) }, now).places[0].machines[0].cost, null);
  assert.deepEqual(upgrade({ ...book, ...given(0, HELP, 5) }, 0, HELP, now), {});
});

test("Two devices that both build pay for both, and cargo never goes below zero", () => {
  const book = { ...moon, ...ride(0, 70), ...given(0, 0, 8) };
  const now = START + 2 * DAY;
  const phone = upgrade(book, 0, 0, now);
  const desktop = upgrade(book, 0, 1, now + 1000);
  const both = { ...book, ...desktop, ...phone };
  const one = works({ ...book, ...phone }, now + 2000);
  const two = works(both, now + 2000);
  assert.ok(two.cargo < one.cargo);
  assert.deepEqual(two.places[0].levels, [9, 1, 0]);
  assert.equal(works({ ...book, "work-moon-1-1": { at: now, paid: { cargo: 1e9 } } }, now).cargo, 0);
  // The order in which entries arrive doesn't matter.
  assert.equal(works(Object.fromEntries(Object.entries(both).reverse()), now + DAY).cargo, works(both, now + DAY).cargo);
});

test("The crew works at one place each, and changes places", () => {
  let book = { ...moon, "stop-mars": { at: START }, ...ride(0, 70), ...given(0, 0, 1), ...given(1, 0, 1) };
  const at = (n) => START + n * HOUR;
  const who = (when) => works(book, when).places.slice(0, 2).map((spot) => spot.who);
  book = { ...book, ...send(book, 2, 0, at(1)) };
  assert.deepEqual(who(at(2)), [2, null]);
  close(works(book, at(2)).places[0].rate, 3 * makes(0, 0, 1)); // Otto feels at home there.
  book = { ...book, ...send(book, 0, 1, at(3)) };
  close(works(book, at(4)).places[1].rate, 2 * makes(1, 0, 1));
  book = { ...book, ...send(book, 0, 0, at(5)) };
  assert.deepEqual(who(at(6)), [0, 2]);
  // Somebody without a job takes over, and then the other one is free.
  book = { ...book, ...send(book, 5, 0, at(7)) };
  assert.deepEqual(who(at(8)), [5, 2]);
  assert.deepEqual(send(book, 5, 0, at(9)), {});
  assert.deepEqual(send(book, 5, 2, at(9)), {}, "The belt isn't reached yet");
  // What was made before stays.
  assert.deepEqual(who(at(4)), [2, 0]);
});

test("The machines that help do what they say", () => {
  const now = START + 5 * DAY;
  const base = { ...everywhere, ...ride(0, 70), ...given(0, 0, 1), ...given(2, 0, 1) };
  const rates = (more) => works({ ...base, ...more }, now).places.map((spot) => spot.rate);
  const [moonRate, , belt] = rates({});
  close(rates(given(2, HELP, 1))[0], moonRate * 1.4);
  close(rates(given(4, HELP, 2))[2], belt * 1.8);
  close(rates(given(6, HELP, 1))[2], belt * 1.15);
  const job = { "job-2-1": { at: START, who: 2, place: "moon" } };
  close(rates({ ...job, ...given(1, HELP, 5) })[0], moonRate * (1 + 2 * 1.5));
  assert.equal(works({ ...base, ...given(7, HELP, 5) }, now).places[0].machines[1].cost, priceOf(0, 1, 1, 0.15));
  assert.equal(price(0, 0, 1, 0.1).alloy, Math.round(price(0, 0).alloy * 0.9));
  assert.equal(price(0, 0, 1, 0.1).crystal, price(0, 0).crystal);
  assert.equal(shipState({ ...base, ...given(0, HELP, 5) }, now).off, 0.1);
  assert.equal(help(given(9, HELP, 3), "oort", START), 24);
  assert.equal(help(given(9, HELP, 3), "oort", START - 1), 0);
  assert.equal(helps(3, 1, 2), "Rides fly 3 → 6% further");
  assert.equal(helps(3, 5, null, {}), "Voyages 5% faster");
});

test("The relay and the lighthouse send something with every week that had a ride", () => {
  const plans = {};
  const rides = [{ id: "a", day: "2027-01-05", start: START, seconds: 3600, minutes: 60, time: 3600 }];
  const week = (book) => Object.entries(settle(book, { rides, plans, planMeta: null }, START + 21 * DAY)).filter(([id]) => id.startsWith("crate-"));
  assert.deepEqual(week(everywhere), []);
  const [[, crate], ...rest] = week({ ...everywhere, ...given(8, HELP, 2), ...given(9, HELP, 1) });
  assert.deepEqual([crate.alloy, crate.crystal, rest.length], [8, 2, 0]);
});

test("Buildings at the stars make all outposts better", () => {
  const now = START + 5 * DAY;
  let book = { ...everywhere, ...ride(0, 70), ...given(0, 0, 1), "week-gift": { at: START, fuel: 9000, far: 9000, alloy: 9000, crystal: 9000 } };
  const before = works(book, now).rate;
  const built = settleIn(book, "centauri", 0, now);
  assert.equal(Object.keys(built).length, 1);
  close(works({ ...book, ...built }, now).rate, before * (1 + STAR / 100));
});

test("What was made since the last visit adds up", () => {
  const book = { ...moon, "stop-mars": { at: START }, ...ride(0, 70), ...given(0, 0, 4), ...given(1, 1, 2) };
  const [then, now] = [START + 2 * DAY, START + 4 * DAY];
  const made = works(book, now, then).places.reduce((sum, spot) => sum + spot.made, 0);
  close(made, works(book, now).cargo - works(book, then).cargo);
  // After the power ran out nothing more is made.
  close(works(book, START + 90 * DAY, START + 30 * DAY).places[0].made, 0);
});

test("The account and a backup keep who works where, and machines for trillions", () => {
  let book = { ...everywhere, ...ride(0, 70), ...given(0, 0, 1), "work-oort-1-40": { at: START, paid: { cargo: 5e13 } } };
  book = { ...book, ...send(book, 2, 0, START + DAY) };
  book = { ...book, ...send(book, 1, 0, START + 2 * DAY) };
  assert.equal(Object.keys(book).filter((id) => id.startsWith("job-")).length, 3);
  for (const [id, entry] of Object.entries(book)) assert.deepEqual(readItem("space/" + id, JSON.parse(JSON.stringify(entry))), entry, id);
  assert.equal(readItem("space/job-1-1", { at: START, who: 1, place: { x: 1 } }), undefined);
});

test("Large numbers are short, and never more than there is", () => {
  assert.deepEqual([0, 950.9, 1000, 1290, 34000, 99999, 123456, 5.6e6, 1.2e13].map((n) => short(n)), ["0", "950", "1k", "1.2k", "34k", "99.9k", "123k", "5.6M", "12T"]);
  for (let n = 10; n < 100; n++) assert.equal(short(n * 100), n / 10 + "k");
  assert.equal(short(5612345, 3), "5.612M");
});
