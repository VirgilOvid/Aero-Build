// The outposts that work: what powers them, what they make, and what two devices do to them.
import assert from "node:assert/strict";
import test from "node:test";
import { CREW } from "../space/crew.mjs";
import { PLACES, SIZES, sizeOf, sizePay } from "../space/outposts.mjs";
import { price, settle, settleIn, shipState, STOPS } from "../space/rules.mjs";
import { decide, EVERY, GIVES, SALVAGE, salvage } from "../space/salvage.mjs";
import { readItem } from "../shared/checks.ts";
import { choose, DOUBLE, gives, groundOf, growthOf, HELP, help, helps, makes, most, PATHS, POWER, priceOf, send, short, STAR, STORE, supplies, tallest, upgrade, works, WORKS } from "../space/works.mjs";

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
  assert.deepEqual(upgrade(book, "mars", 0, false, START + DAY), {}, "Mars isn't reached yet");
  assert.deepEqual(upgrade(book, "moon", 1, false, START + DAY), {}, "There's no cargo for a smelter");
  book = { ...book, ...upgrade(book, "moon", 0, false, START + DAY) };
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
  book = { ...book, ...upgrade(book, "moon", 1, false, now) };
  const after = works(book, now);
  close(before.cargo - after.cargo, before.places[0].machines[1].cost);
  assert.deepEqual(after.places[0].levels, [10, 1, 0]);
  assert.equal(works({ ...book, ...given(0, 0, most(0)) }, now).places[0].machines[0].cost, null);
  assert.deepEqual(upgrade({ ...book, ...given(0, HELP, 5) }, "moon", HELP, false, now), {});
});

test("Two devices that both build pay for both, and cargo never goes below zero", () => {
  const book = { ...moon, ...ride(0, 70), ...given(0, 0, 8) };
  const now = START + 2 * DAY;
  const phone = upgrade(book, "moon", 0, false, now);
  const desktop = upgrade(book, "moon", 1, false, now + 1000);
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
  book = { ...book, ...send(book, 2, "moon", at(1)) };
  assert.deepEqual(who(at(2)), [2, null]);
  close(works(book, at(2)).places[0].rate, 3 * makes(0, 0, 1)); // Otto feels at home there.
  book = { ...book, ...send(book, 0, "mars", at(3)) };
  close(works(book, at(4)).places[1].rate, 2 * makes(1, 0, 1));
  book = { ...book, ...send(book, 0, "moon", at(5)) };
  assert.deepEqual(who(at(6)), [0, 2]);
  // Somebody without a job takes over, and then the other one is free.
  book = { ...book, ...send(book, 5, "moon", at(7)) };
  assert.deepEqual(who(at(8)), [5, 2]);
  assert.deepEqual(send(book, 5, "moon", at(9)), {});
  assert.deepEqual(send(book, 5, "belt", at(9)), {}, "The belt isn't reached yet");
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
  assert.equal(helps(3, 1, 2), "Training flies 3 → 6% further");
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

/** Levels of a building of a colony, its first one included. */
const grown = (star, building, levels, at = START) => ({
  ["base-" + star + "-" + ["pad", "homes", "garden", "power", "dish"][building]]: { at, paid: {} },
  ...Object.fromEntries(Array.from({ length: levels - 1 }, (_, i) => [`grow-${star}-${building}-${i + 2}`, { at, paid: { cargo: 0 } }])),
});

test("Several levels can be bought at once, up to the one that doubles, for the same price", () => {
  const now = START + 9 * DAY;
  const book = { ...moon, ...ride(0, 70), ...given(0, 0, 6) };
  const [drill] = works(book, now).places[0].machines;
  assert.ok(drill.many > 1 && drill.level + drill.many <= 10);
  const [[id, entry]] = Object.entries(upgrade(book, "moon", 0, true, now));
  assert.equal(id, "work-moon-0-" + (6 + drill.many));
  close(entry.paid.cargo, drill.sum);
  let one = book;
  for (let n = 0; n < drill.many; n++) one = { ...one, ...upgrade(one, "moon", 0, false, now) };
  const all = { ...book, [id]: entry };
  close(works(all, now).cargo, works(one, now).cargo);
  assert.deepEqual(works(all, now).places[0].levels, works(one, now).places[0].levels);
  // What helps gets one level at a time, because help() counts them.
  assert.ok(works({ ...book, ...given(0, HELP, 1) }, now).places.every(({ machines }) => machines[HELP].many <= 1));
});

test("A place chooses one of two ways, once, and the way does what it says", () => {
  const now = START + 2 * DAY;
  const book = { ...moon, "stop-mars": { at: START }, ...ride(0, 70), ...given(1, 0, 1) };
  assert.deepEqual(choose({ ...book, ...given(0, 0, 9) }, "moon", 0, now), {});
  const grown = { ...book, ...given(0, 0, 40) };
  const moonAt = (more, when = now) => works({ ...grown, ...more }, when).places[0];
  assert.equal(moonAt({}).asks, 0);
  const night = choose(grown, "moon", 0, START + DAY);
  assert.deepEqual(Object.keys(night), ["path-moon-0-0"]);
  close(moonAt(night).rate, moonAt({}).rate * 1.5);
  assert.equal(moonAt(night).asks, 1);
  assert.deepEqual(choose(grown, "moon", 2, now), {}, "There are only two");
  // The race crew makes more only on the day after a ride.
  const race = { "path-moon-0-1": { at: START } };
  close(moonAt(race, START + DAY - 1).rate, moonAt({}).rate * 2);
  close(moonAt(race, START + DAY + 1).rate, moonAt({}).rate);
  const made = (more) => works({ ...grown, ...more }, START + 3 * DAY).all;
  close(made(race) - made({}), 24 * moonAt({}).rate);
  // If two devices choose differently, the earlier one counts on both.
  const both = { ...race, "path-moon-0-0": { at: START + HOUR } };
  assert.deepEqual(moonAt(both).ways, [1, null, null]);
  // A convoy helps the neighbors, and a tool shop makes levels cheaper.
  const convoy = { ...night, "path-moon-1-1": { at: START + DAY } };
  const mars = (more) => works({ ...grown, ...more }, now).places[1].rate;
  close(mars(convoy), mars({}) * 1.3);
  const cabins = { ...night, "path-moon-1-0": { at: START + DAY }, "job-2-1": { at: START, who: 2, place: "moon" } };
  close(moonAt(cabins).rate, moonAt(night).rate * 5);
  const tools = { ...convoy, "path-moon-2-0": { at: START + DAY } };
  assert.equal(moonAt(tools).machines[1].cost, priceOf(0, 1, 1, 0.3));
  assert.equal(moonAt(tools).asks, null);
  // Overtime
  const long = { ...ride(2, 15, { sec: 36000, of: 171 }) };
  const over = (more) => works({ ...grown, ...more, ...long }, now).all - works({ ...grown, ...more }, now).all;
  const [plain, better] = [over(convoy), over({ ...convoy, "path-moon-2-1": { at: START + DAY } })];
  assert.ok(better > 1.9 * plain && better < 2 * plain, `${better / plain} times as much`);
  assert.equal(PATHS.length, 3);
});

test("A colony starts from nothing, with cargo of its own", () => {
  const now = START + 5 * DAY;
  const book = { ...everywhere, ...ride(0, 70), ...given(0, 0, 10) };
  const colony = (book, when = now, n = 0) => works(book, when).colonies[n];
  assert.deepEqual([colony(book).name, colony(book).cargo, colony(book).rate, colony(book).size], ["Alpha Centauri", 0, 0, 0]);
  // The pad is free, so it can always start.
  const pad = settleIn(book, "centauri", 0, START);
  assert.deepEqual(pad["base-centauri-pad"].paid, { fuel: 0, alloy: 0, crystal: 0 });
  const begun = { ...book, ...pad };
  close(colony(begun).cargo, 5 * 24 * 16 * colony(begun).known);
  assert.ok(colony(begun).known > 1);
  assert.deepEqual(upgrade(book, "centauri", 0, false, now), {}, "First it has to be built");
  // Its cargo buys only its own levels, and the other way around.
  const bought = upgrade(begun, "centauri", 0, false, now);
  assert.deepEqual(Object.keys(bought), ["grow-centauri-0-2"]);
  close(colony({ ...begun, ...bought }).cargo, colony(begun).cargo - growthOf(0, 2));
  close(works({ ...begun, ...bought }, now).cargo, works(begun, now).cargo);
});

test("Every colony grows faster than the one before", () => {
  const now = START + 5 * DAY;
  const book = { ...everywhere, ...ride(0, 70), "stop-barnard": { at: START + 1 }, "stop-vega": { at: START + 2 }, ...grown("barnard", 0, 1), ...grown("vega", 0, 1) };
  const [first, second, third] = works(book, now).colonies;
  assert.deepEqual([first.id, second.id, third.id], ["centauri", "barnard", "vega"]);
  close(second.rate, 16 * second.known);
  const learned = works({ ...book, ...grown("centauri", 1, 40), ...given(0, 0, 50) }, now).colonies;
  assert.ok(learned[1].known > second.known && learned[2].known > second.known);
  // Far stars have better ground.
  close(third.rate, 16 * 1.5 * third.known);
  assert.deepEqual([undefined, 8, 12, 16].map(groundOf), [1, 1, 1.25, 1.5]);
  // Levels cost more there, but never as much more as the crew has learned from a full colony.
  for (let n = 1; n < PLACES.length; n++) assert.ok(growthOf(0, 9, n) > growthOf(0, 9, n - 1));
});

test("A colony grows from a camp to a wonder, and each size pays once", () => {
  assert.deepEqual([0, 9, 10, 30, 60, 85, 110, 135, 160, 190, 310].map(sizeOf), [0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8]);
  const now = START + 5 * DAY;
  const pays = (book) => Object.entries(settle(book, { rides: [], plans: {}, planMeta: null, now, today: "2027-01-09" })).filter(([id]) => id.startsWith("size-"));
  const small = { ...everywhere, ...ride(0, 70), ...grown("centauri", 0, 9) };
  assert.deepEqual(pays(small), []);
  const town = { ...small, ...grown("centauri", 1, 25, START + DAY) };
  const { alloy, crystal } = SIZES[1];
  assert.deepEqual(pays(town)[0], ["size-centauri-1", { at: START + DAY, alloy, crystal }]);
  assert.deepEqual(pays(town).map(([id]) => id), ["size-centauri-1", "size-centauri-2"]);
  assert.deepEqual(pays({ ...town, ...Object.fromEntries(pays(town)) }), []);
  // Many short trips pay no better than a few long ones.
  for (let size = 1; size < SIZES.length; size++) assert.ok(Math.abs(2 * sizePay(size, 8).crystal - sizePay(size, 16).crystal) <= 1);
  // Each of the first three sizes asks for a way, and a camp for none.
  assert.equal(works(small, now).colonies[0].asks, null);
  assert.equal(works(town, now).colonies[0].asks, 0);
  assert.ok(settle(town, { rides: [], plans: {}, planMeta: null, now, today: "2027-01-09" }));
});

test("The power plant and the observatory of a colony do what they say", () => {
  const now = START + 5 * DAY;
  const book = { ...everywhere, ...ride(0, 70), ...grown("centauri", 0, 3) };
  const rate = (more) => works({ ...book, ...more }, now).colonies[0].rate;
  close(rate(grown("centauri", 3, 4)), rate({}) * 1.8);
  assert.deepEqual([gives(3, 1), gives(3, 4, 5), gives(4, 1), gives(4, 4, 5)], ["Colony +20%", "Colony +80 → 100%", "5 crystal a week", "11 → 13 crystal a week"]);
  assert.equal(supplies({ ...book, ...grown("centauri", 4, 5) }, now), 13);
  assert.equal(supplies(book, now), 0);
  assert.equal(works({ ...book, ...grown("centauri", 4, tallest(4)) }, now).colonies[0].machines[4].cost, null);
});

test("The crew works at one place or colony at a time", () => {
  const now = START + 2 * DAY;
  let book = { ...everywhere, ...ride(0, 70), ...given(0, 0, 1), ...grown("centauri", 0, 1) };
  book = { ...book, ...send(book, 2, "moon", START + HOUR) };
  book = { ...book, ...send(book, 2, "centauri", START + 2 * HOUR) };
  const { places, colonies } = works(book, now);
  assert.deepEqual([places[0].who, colonies[0].who], [null, 2]);
});

test("Every few hours on the bike the crew brings something, and the rider decides", () => {
  const pays = { alloy: 45, crystal: 15 };
  const rode = (hours) => ({ ...everywhere, ...given(0, 0, 5), ...ride(1, 15, { sec: 3600 * hours, of: 171 }) });
  assert.equal(salvage(rode(EVERY - 1)).find, null);
  assert.equal(salvage(rode(EVERY - 1)).after, 1);
  assert.equal(salvage(rode(EVERY)).find.id, "satellite");
  // Easy or hard, planned or not, before the Moon or after: only hours since the Moon count.
  assert.equal(salvage({ ...rode(EVERY), "stop-moon": { at: START + 2 * DAY } }).find, null);
  // They wait, in their order.
  let book = rode(3 * EVERY);
  const now = START + 2 * DAY;
  assert.deepEqual([salvage(book).waiting, salvage(book).number], [3, 0]);
  const scrap = decide(book, 0, pays, now);
  assert.deepEqual(scrap, { "salvage-0-0": { at: now, alloy: 23 } });
  close(shipState({ ...book, ...scrap }, now).has.alloy, shipState(book, now).has.alloy + 23);
  assert.deepEqual(decide(book, 2, pays, now), {});
  const repair = decide(book, 1, pays, now);
  const rate = (more, when = now) => works({ ...book, ...more }, when).rate;
  close(rate(repair), rate({}) * 1.02);
  book = { ...book, ...scrap };
  assert.equal(salvage(book).find.id, "crate");
  close(works({ ...book, ...decide(book, 0, pays, now) }, now).cargo, works(book, now).cargo + 12 * rate({}));
  book = { ...book, ...decide(book, 1, pays, now) };
  assert.equal(salvage(book).find.id, "ice");
  const until = (book) => works(book, now).until;
  assert.ok(until({ ...rode(1), ...{ "salvage-2-0": { at: now, days: 2 } } }) - until(rode(1)) === 2 * DAY);
  book = { ...book, ...decide(book, 0, pays, now) };
  assert.deepEqual([salvage(book).find, salvage(book).waiting, salvage(book).number], [null, 0, null]);
  for (const [id, entry] of Object.entries(book)) assert.deepEqual(readItem("space/" + id, JSON.parse(JSON.stringify(entry))), entry, id);
  // Each one has two ways that give different things.
  assert.equal(new Set(SALVAGE.map(({ id }) => id)).size, SALVAGE.length);
  for (const { ways } of SALVAGE) assert.ok(ways.length === 2 && ways[0][1] !== ways[1][1] && ways.every(([name, gives]) => name && GIVES[gives]));
});

test("The account and a backup keep who works where, and machines for trillions", () => {
  let book = { ...everywhere, ...ride(0, 70), ...given(0, 0, 1), "work-oort-1-40": { at: START, paid: { cargo: 5e13 } } };
  book = { ...book, ...send(book, 2, "moon", START + DAY) };
  book = { ...book, ...send(book, 1, "moon", START + 2 * DAY) };
  assert.equal(Object.keys(book).filter((id) => id.startsWith("job-")).length, 3);
  for (const [id, entry] of Object.entries(book)) assert.deepEqual(readItem("space/" + id, JSON.parse(JSON.stringify(entry))), entry, id);
  assert.equal(readItem("space/job-1-1", { at: START, who: 1, place: { x: 1 } }), undefined);
});

test("Large numbers are short, and never more than there is", () => {
  assert.deepEqual([0, 950.9, 1000, 1290, 34000, 99999, 123456, 5.6e6, 1.2e13].map((n) => short(n)), ["0", "950", "1k", "1.2k", "34k", "99.9k", "123k", "5.6M", "12T"]);
  for (let n = 10; n < 100; n++) assert.equal(short(n * 100), n / 10 + "k");
  assert.equal(short(5612345, 3), "5.612M");
  assert.deepEqual([4e15, 5e18, 6e21, 7e24, 8e27, 9e31].map((n) => short(n)), ["4Q", "5Qi", "6Sx", "7Sp", "8Oc", "90000Oc"]);
});
