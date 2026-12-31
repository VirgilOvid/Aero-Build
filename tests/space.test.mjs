import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fromItems, toItems } from "../shared/account.ts";
import { readItem, readSettings } from "../shared/checks.ts";
import { BUILDINGS, cost, PLACES } from "../space/outposts.mjs";
import { EXPEDITIONS } from "../space/expeditions.mjs";
import { patches } from "../space/patches.mjs";
import {
  affordable, blocked, build, BURN, distance, expedition, expeditions, GUIDE, HOUR, LEVELS, outposts, PARTS, perk, price, rideTime, settle, settleIn, SHIPS,
  shipState, STOPS, weekGoal, weekStart, weekState,
} from "../space/rules.mjs";
import { finished, share } from "../space/rides.mjs";
import { dayKey } from "../training.mjs";

const DAY = 86400000;
const at = (day, hour = 18) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();
const rows = (...parts) => parts.flatMap(([minutes, power, cadence = power && 90, speed = null]) => Array.from({ length: minutes * 60 }, (_, i) => [i, power, 140, cadence, speed]));
/** A ride with this time on the bike. */
const hours = (n) => ({ time: n * 3600 });
const ride = (day, extra = {}) => ({ id: "r" + day, day, start: at(day), seconds: 3600, minutes: 60, time: 3600, ...extra });
/** A plan with these days, as planner.mjs makes it. */
const plan = (days, weekRole = "Build") => ({
  plans: Object.fromEntries(days.map((day) => [day, "w"])),
  planMeta: { dayMeta: Object.fromEntries(days.map((day) => [day, { phase: "Base", weekRole }])) },
});
const play = (book, rides, options = {}) => ({ ...book, ...settle(book, { rides, plans: {}, planMeta: null, ...options }) });
const start = { "start-2026-11-01": { at: at("2026-11-01") } };
const WEEK = ["2026-11-02", "2026-11-04", "2026-11-06", "2026-11-07"];
const after = { now: at("2026-11-08"), today: "2026-11-08" };
const parts = (...ids) => Object.fromEntries(ids.map((id) => ["part-plane-" + id, { at: at("2026-11-01"), paid: { fuel: 0, alloy: 0, crystal: 0 } }]));

describe("What riding pays", () => {
  const paid = (extra, options = after, book = start) => {
    const { fuel, alloy, crystal } = play(book, [ride(WEEK[0], extra)], options)["ride-r" + WEEK[0]];
    return { fuel, alloy, crystal };
  };

  test("only the time counts, not the watts", () => {
    for (const power of [30, 120, 200, 400, null]) assert.equal(rideTime(rows([60, power])), 3600, `${power} W`);
    assert.equal(rideTime(rows([10, 100], [20, 260], [10, 100])), 2400);
    assert.deepEqual(paid(hours(1)), HOUR);
  });

  test("an hour more always pays the same amount more", () => {
    for (const n of [0.5, 2, 5])
      for (const [name, amount] of Object.entries(paid(hours(n)))) assert.ok(Math.abs(amount - n * HOUR[name]) <= 0.5, `${n} hours: ${amount} ${name}`);
  });

  test("rides beyond the plan pay as much as planned ones", () => {
    const days = [...WEEK, "2026-11-03", "2026-11-05"];
    const book = play(start, days.map((day) => ride(day)), { ...plan(WEEK), ...after });
    for (const day of days) {
      const { fuel, alloy, crystal } = book["ride-r" + day];
      assert.deepEqual({ fuel, alloy, crystal }, HOUR, day);
    }
  });

  test("a ride that was cut short pays its time, but isn't finished", () => {
    const short = play(start, [ride(WEEK[0], { seconds: 1800, ...hours(0.5) })], { ...plan(WEEK), ...after })["ride-r" + WEEK[0]];
    assert.deepEqual([short.fuel, short.done], [45, undefined]);
  });

  test("coasting counts, and a bike that stands still doesn't", () => {
    assert.equal(rideTime(rows([10, 0])), 60);
    assert.equal(rideTime(rows([1, 0], [1, 100], [1, 0], [1, 100])), 240);
    assert.equal(rideTime(rows([10, 0, 0, 38])), 600, "downhill");
    assert.equal(rideTime(rows([10, 0, 70])), 600, "a meter without power");
  });

  test("a ride from before keeps what it paid", () => {
    const old = { "ride-r2026-11-02": { at: at("2026-11-02", 19), week: "2026-11-02", fuel: 60, alloy: 90, crystal: 0, far: 60 } };
    assert.deepEqual(settle({ ...start, ...old }, { rides: [ride("2026-11-02")], plans: {}, planMeta: null, ...after }), {});
  });
});

describe("The rider's own week", () => {
  const week = (days, options, minutesOf) => {
    const book = play(start, days.map((day) => ride(day)), { ...options, minutesOf, ...after });
    return days.reduce((sum, day) => sum + share(book["ride-r" + day]), 0);
  };

  test("is what the plan has, and more rides are more than a week", () => {
    assert.ok(week(WEEK, plan(WEEK)) >= 1 && week(WEEK, plan(WEEK)) < 1.06);
    assert.ok(week([...WEEK, "2026-11-03", "2026-11-05"], plan(WEEK)) > 1.5);
    assert.ok(Math.abs(week(WEEK, plan(WEEK), () => 120) - 0.5) < 0.03);
  });

  test("has at least three hours, unless the plan is shorter", () => {
    const { plans, planMeta } = plan(WEEK.slice(0, 1));
    const with_ = (config) => week(WEEK.slice(0, 1), { plans, planMeta: { ...planMeta, config } });
    assert.ok(with_({ dayMinutes: { 1: 60 } }) >= 1);
    assert.ok(with_({ weeklyHours: 1 }) >= 1);
    // A longer plan that lost its other rides doesn't make this one more.
    assert.ok(with_({ dayMinutes: { 1: 60, 3: 60, 5: 60, 6: 60 } }) < 0.36);
    assert.ok(with_(undefined) < 0.36);
  });

  test("is the average of the last four without a plan", () => {
    const days = Array.from({ length: 5 }, (_, w) => [0, 1, 2, 3, 4].map((d) => dayKey(w * 7 + d, at("2026-11-02")))).flat();
    const book = play(start, days.map((day) => ride(day, hours(2))), { now: at("2026-12-20"), today: "2026-12-20" });
    const of = (w) => days.slice(5 * w, 5 * w + 5).reduce((sum, day) => sum + share(book["ride-r" + day]), 0);
    assert.ok(of(0) > 3, "the first one");
    for (const w of [1, 2, 3, 4]) assert.ok(Math.abs(of(w) - 1) < 0.06, `week ${w + 1}: ${of(w)}`);
  });

  test("of a ride from before follows from its crystal", () => {
    assert.deepEqual([14, 23, 70, 0].map((crystal) => share({ fuel: 60, alloy: 0, crystal })), [1 / 5, 1 / 3, 1, 0]);
    assert.deepEqual([14, 0].map((crystal) => finished({ crystal })), [true, false]);
  });
});

describe("A full week", () => {
  test("an easy week pays the whole bonus", () => {
    const week = (role) => play(start, WEEK.map((day) => ride(day)), { ...plan(WEEK, role), ...after })["week-2026-11-02"];
    const { easy, ...bonus } = week("Deload");
    assert.equal(easy, true);
    assert.deepEqual(bonus, week("Build"));
    assert.equal(bonus.full, true);
  });

  test("without a plan, three workouts are a week", () => {
    assert.deepEqual(weekGoal("2026-11-02", {}, null), { goal: 3, byPlan: false, easy: false });
    const state = (n) => weekState(play(start, WEEK.slice(0, n).map((day) => ride(day)), after), {}, null, "2026-11-08");
    assert.deepEqual([state(2).done, state(2).full], [2, false]);
    assert.deepEqual([state(3).done, state(3).full], [3, true]);
  });
});

describe("Rest", () => {
  test("costs nothing, however long", () => {
    const book = play(start, WEEK.map((day) => ride(day)), after);
    let before = shipState(book, after.now);
    for (let day = 1; day < 60; day++) {
      const now = after.now + day * DAY;
      const added = settle(book, { rides: [], plans: {}, planMeta: null, now, today: new Date(now).toISOString().slice(0, 10) });
      const state = shipState({ ...book, ...added }, now);
      assert.ok(state.has.alloy >= before.has.alloy && state.has.crystal >= before.has.crystal && state.far >= before.far);
      before = state;
    }
    assert.equal(before.has.fuel, 0);
    assert.equal(before.flying, false);
    assert.equal(before.days, null);
  });

  test("the days to the next stop are about right from the first ride on", () => {
    const days = Array.from({ length: 4 }, (_, week) => [0, 2, 5].map((d) => dayKey(week * 7 + d, at("2026-11-02")))).flat();
    const rides = days.map((day) => ride(day));
    const all = play(start, rides, { now: at("2026-12-20"), today: "2026-12-20" });
    const moon = all["stop-moon"].at;
    let checked = 0;
    for (const day of days) {
      const now = at(day, 21);
      if (now > moon) break;
      const book = play(start, rides.filter((r) => r.start < now), { now, today: day });
      const real = (moon - now) / DAY;
      const { days: told } = shipState(book, now);
      assert.ok(told >= real * 0.5 - 1 && told <= real * 2 + 1, `${day}: ${told} days, and it took ${real.toFixed(1)}`);
      checked++;
    }
    assert.ok(checked >= 3);
  });

  test("a ride's fuel burns evenly for a week", () => {
    const book = { "ride-a": { at: 0, week: "x", fuel: 140, alloy: 0, crystal: 0, far: 140 } };
    for (const day of [0, 1, 3.5, 7, 20]) {
      assert.ok(Math.abs(distance(book, day * DAY) - Math.min(7, day) * 20) < 1e-6);
      assert.equal(shipState(book, day * DAY).has.fuel, Math.round(140 - Math.min(7, day) * 20));
    }
  });
});

describe("The log book", () => {
  const rides = ["2026-11-02", "2026-11-04", "2026-11-06", "2026-11-09", "2026-11-11", "2026-11-13"].map((day) => ride(day));
  const end = { now: at("2026-11-30"), today: "2026-11-30" };

  test("pays nothing twice", () => {
    const book = play(start, rides, end);
    assert.deepEqual(settle(book, { rides, plans: {}, planMeta: null, ...end }), {});
  });

  test("is the same after one look as after many", () => {
    let daily = start;
    for (let now = at("2026-11-02", 23); now <= end.now; now += DAY)
      daily = play(daily, rides.filter((r) => r.start < now), { now, today: new Date(now).toISOString().slice(0, 10) });
    assert.deepEqual({ ...daily }, { ...play(start, rides, end) });
  });

  test("of two devices without a connection fits together", () => {
    const phone = play(start, rides.slice(0, 3), end);
    const tablet = play(start, rides.slice(3), end);
    const both = play({ ...phone, ...tablet }, rides, end);
    const one = play(start, rides, end);
    assert.deepEqual(Object.keys(both).sort(), Object.keys(one).sort());
    assert.deepEqual(shipState(both, end.now).has, shipState(one, end.now).has);
  });

  test("keeps what was paid when the plan or the ship changes", () => {
    const book = play(start, rides, end);
    const added = settle({ ...book, ...parts(...PARTS.map((p) => p.id)) }, { rides, ...plan(WEEK), ...end });
    assert.deepEqual(Object.keys(added).filter((id) => !id.startsWith("crate-")), []);
  });

  test("starts with the rides of the last two weeks", () => {
    const old = ride("2026-10-01");
    const book = play({}, [old, ride("2026-11-02")], after);
    assert.deepEqual(Object.keys(book).filter((id) => id.startsWith("start") || id.startsWith("ride")), ["start-2026-10-26", "ride-r2026-11-02"]);
  });

  test("goes through the account and a backup unchanged", () => {
    let book = play({ ...start, ...parts("comms") }, rides, { ...plan(WEEK, "Deload"), ...end });
    book = { ...book, "part-plane-tanks": { at: at("2026-11-20"), paid: price(0, 1) } };
    const local = { profile: {}, favorites: [], plans: {}, planMeta: null, workouts: {}, rides: {}, space: book };
    const items = Object.entries(toItems(local)).filter(([id]) => id.startsWith("space/"));
    assert.equal(items.length, Object.keys(book).length);
    for (const [id, value] of items) assert.deepEqual(readItem(id, JSON.parse(JSON.stringify(value))), value, id);
    assert.deepEqual(fromItems(Object.fromEntries(items), { ...local, space: {} }).space, book);
    assert.deepEqual(readSettings({ space: book }).space, book);
    assert.equal(readItem("space/ride-x", { at: "<b>", fuel: 1 }), undefined);
    assert.equal(readSettings({ space: [1] }).space, undefined);
  });
});

describe("Parts", () => {
  test("shield, comms and habitat do what they say", () => {
    const three = WEEK.slice(0, 3).map((day) => ride(day));
    const monday = { now: at("2026-11-09"), today: "2026-11-09" };
    const bonus = (ids, rides, options) => play({ ...start, ...parts(...ids) }, rides, { ...plan(WEEK), ...options });
    assert.equal(bonus([], three, monday)["week-2026-11-02"], undefined);
    assert.equal(bonus(["shield"], three, after)["week-2026-11-02"], undefined, "the week isn't over");
    assert.deepEqual([bonus(["shield"], three, monday)["week-2026-11-02"].alloy, bonus(["shield"], three, monday)["week-2026-11-02"].full], [10, undefined]);
    assert.equal(bonus(["shield"], three.slice(1), monday)["week-2026-11-02"], undefined, "two missed");
    const full = WEEK.map((day) => ride(day));
    assert.equal(bonus(["habitat"], full, after)["week-2026-11-02"].alloy, 46);
    assert.equal(bonus(["comms"], three.slice(2), after)["crate-2026-11-02"].alloy, 15);
    assert.equal(bonus(["comms"], [], monday)["crate-2026-11-02"], undefined);
  });

  test("engine, tanks and power raise what rides pay", () => {
    const pay = (...ids) => {
      const book = play({ ...start, ...parts(...ids) }, [ride(WEEK[0], hours(2))], after);
      const { fuel, alloy, far } = book["ride-r2026-11-02"];
      const { pays } = shipState(book, after.now);
      assert.deepEqual([2 * pays.fuel, 2 * pays.crystal], [fuel, 2 * HOUR.crystal], "what the screen says");
      return [fuel, alloy, far];
    };
    assert.deepEqual(pay(), [180, 90, 180]);
    assert.deepEqual(pay("engine"), [180, 90, 198]);
    assert.deepEqual(pay("tanks"), [198, 90, 198]);
    assert.deepEqual(pay("power"), [180, 99, 180]);
  });

  test("cost what the screen says, once, and open the next ship", () => {
    let book = { "week-x": { at: 0, alloy: 5000, crystal: 5000 } };
    assert.equal(blocked(shipState(book, 1), 1, 0), "locked");
    for (const part of PARTS.keys()) {
      const before = shipState(book, 1).has;
      book = { ...book, ...build(book, 0, part, 1) };
      assert.equal(before.alloy - shipState(book, 1).has.alloy, price(0, part).alloy);
      if (part < PARTS.length - 1) assert.deepEqual(build(book, 0, part, 1), {}, "built already");
    }
    const state = shipState(book, 1);
    assert.deepEqual([state.level, state.ships[0].built, state.ships[1].open, state.ships[2].open], [7, 63, true, false]);
    assert.equal(blocked(shipState({ "week-x": { at: 0, alloy: 99, crystal: 900 } }, 1), 0, 0), "short");
    for (const ship of SHIPS.keys()) if (ship) assert.ok(price(ship, 0).alloy > price(ship - 1, 0).alloy);
  });
});

describe("Upgrades", () => {
  const built = at("2026-11-01");
  const rich = { "week-x": { at: built, alloy: 99999, crystal: 99999 } };
  const buy = (book, ship, part) => ({ ...book, ...build(book, ship, part, built) });
  const whole = PARTS.reduce((book, _, part) => buy(book, 0, part), rich);

  test("wait for the whole ship, cost more each time, and end at the best level", () => {
    const five = PARTS.slice(1).reduce((book, _, part) => buy(book, 0, part), rich);
    assert.equal(blocked(shipState(five, built), 0, 0), "built");
    let book = whole;
    for (let level = 2; level <= LEVELS.length; level++) {
      const before = shipState(book, built);
      assert.equal(blocked(before, 0, 2), "");
      book = buy(book, 0, 2);
      const after = shipState(book, built);
      const cost = price(0, 2, level);
      assert.deepEqual([after.ships[0].levels[2], after.level], [level, before.level + 1]);
      assert.deepEqual([before.has.alloy - after.has.alloy, before.has.crystal - after.has.crystal], [cost.alloy, cost.crystal]);
      assert.ok(cost.crystal > 0 && cost.crystal < cost.alloy / 5, "mostly alloy");
      if (level > 2) assert.ok(cost.alloy > price(0, 2, level - 1).alloy);
    }
    assert.equal(blocked(shipState(book, built), 0, 2), "best");
    assert.deepEqual(build(book, 0, 2, built), {});
    const poor = { ...whole, "week-y": { at: built, paid: { alloy: shipState(whole, built).has.alloy } } };
    assert.equal(blocked(shipState(poor, built), 0, 2), "short");
  });

  test("each make a part a fifth better", () => {
    const pay = (book) => settle({ ...start, ...book }, { rides: [ride(WEEK[0], hours(100))], plans: {}, planMeta: null, ...after })["ride-r2026-11-02"];
    assert.deepEqual([pay(whole).fuel, pay(buy(whole, 0, 1)).fuel, pay(buy(buy(whole, 0, 1), 0, 1)).fuel], [9900, 10080, 10260]);
    assert.equal(pay(buy(whole, 0, 2)).alloy, 5040);
    assert.equal(perk(0, 1), "Fly 10% further per workout");
    assert.equal(perk(0, 1, 2), "Fly 10 → 12% further per workout");
    assert.equal(perk(5, 5), "27 alloy and 9 crystal every week with a workout");
  });

  test("strong shields also help with a second missed ride, but a missed ride is no full week", () => {
    const shields = (ups) =>
      Object.fromEntries(
        SHIPS.flatMap((ship) => ["part", ...["up2", "up3", "up4", "up5"].slice(0, ups)].map((id) => [`${id}-${ship.id}-shield`, { at: 0 }])),
      );
    const later = { now: at("2026-11-10"), today: "2026-11-10" };
    const week = (book, done) =>
      settle({ ...start, ...book }, { rides: WEEK.slice(0, done).map((day) => ride(day)), ...plan(WEEK), ...later })["week-2026-11-02"];
    assert.deepEqual([week(shields(0), 3).fuel, week(shields(0), 3).full, week(shields(0), 2)], [150, undefined, undefined]);
    assert.deepEqual([week(shields(4), 3).fuel, week(shields(4), 2).fuel, week(shields(4), 1)], [150, 120, undefined]);
    assert.deepEqual([week({}, 4).full, week({}, 3)], [true, undefined]);
  });

  test("change nothing about the weeks before", () => {
    const rides = WEEK.slice(0, 3).map((day) => ride(day));
    const now = { now: at("2026-11-20"), today: "2026-11-20" };
    const book = play(start, rides, { ...plan(WEEK), ...now });
    const late = Object.fromEntries(SHIPS.flatMap(({ id }) => ["shield", "comms"].map((part) => [`part-${id}-${part}`, { at: at("2026-11-19") }])));
    assert.equal(book["week-2026-11-02"], undefined);
    assert.deepEqual(settle({ ...book, ...late }, { rides, ...plan(WEEK), ...now }), {});
    // A ride that comes from another device later is paid as on its day.
    const tanks = { "part-plane-tanks": { at: at("2026-11-19") } };
    assert.equal(play({ ...start, ...tanks }, rides, { ...plan(WEEK), ...now })["ride-r2026-11-02"].fuel, HOUR.fuel);
  });

  test("two devices can upgrade the same part, and an entry can be late", () => {
    const phone = buy(whole, 0, 0);
    const desk = buy(buy(whole, 0, 0), 0, 0);
    assert.equal(shipState({ ...phone, ...desk }, built).ships[0].levels[0], 3);
    const { "up2-plane-engine": late, ...without } = desk;
    assert.ok(late);
    assert.equal(shipState(without, built).ships[0].levels[0], 2);
    for (const [id, entry] of Object.entries(desk)) assert.deepEqual(readItem("space/" + id, entry), entry);
    assert.deepEqual(readSettings({ space: desk }).space, desk);
  });

  test("have a drawing for each part and level", () => {
    for (const { id } of SHIPS) {
      const png = readFileSync(new URL(`../space/art/levels-${id}.png`, import.meta.url));
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [6 * 206, 4 * 252]);
    }
  });
});

describe("The trip", () => {
  test("a stop pays once, at the moment of the arrival", () => {
    const book = play(start, [ride("2026-11-02", hours(600 / HOUR.fuel))], { now: at("2026-11-30"), today: "2026-11-30" });
    const arrived = book["stop-moon"].at;
    assert.ok(Math.abs(arrived - (at("2026-11-02", 19) + BURN / 2)) < 1000);
    assert.equal(shipState(book, at("2026-11-30")).next.id, "mars");
    assert.equal(shipState(book, at("2026-11-30")).has.alloy, STOPS[1].alloy + (600 / HOUR.fuel) * HOUR.alloy);
  });

  test("a stop that is new on the way pays a rider who is already past it", () => {
    const before = play(start, [ride("2026-11-02", hours(32000 / HOUR.fuel))], { now: at("2026-12-01"), today: "2026-12-01" });
    const { "stop-uranus": uranus, ...book } = before;
    assert.equal(shipState(book, at("2026-12-01")).next.id, "pluto");
    const added = settle(book, { rides: [], plans: {}, planMeta: null, now: at("2026-12-02"), today: "2026-12-02" });
    assert.deepEqual(added, { "stop-uranus": uranus });
    assert.ok(uranus.at < book["stop-neptune"].at);
  });

  test("ends at Alpha Centauri", () => {
    const book = play(start, [ride("2026-11-02", hours(50000 / HOUR.fuel))], { now: at("2026-12-01"), today: "2026-12-01" });
    const state = shipState(book, at("2026-12-01"));
    assert.deepEqual([state.next, state.last.id, state.progress, state.days], [null, "centauri", 1, 0]);
    assert.equal(patches(book, []).find((p) => p.id === "centauri").at > 0, true);
  });
});

describe("the colonies", () => {
  const now = at("2026-12-01");
  const there = { ...start, "stop-centauri": { at: at("2026-11-01"), alloy: 0, crystal: 0 } };
  const gift = { "week-gift": { at: at("2026-11-01"), fuel: 20000, alloy: 5000, crystal: 5000, far: 20000 } };
  /** Everything at one star. */
  const all = (book, place) => BUILDINGS.reduce((book, _, i) => ({ ...book, ...settleIn(book, place, i, now) }), book);

  test("fuel moves the ship until Alpha Centauri, and is kept from then on", () => {
    const fire = (day) => ({ ["ride-" + day]: { at: at(day), week: "2026-11-02", fuel: 700, alloy: 0, crystal: 0, far: 700 } });
    const fuel = (book, day) => shipState(book, at(day)).has.fuel;
    assert.equal(fuel({ ...start, ...fire("2026-11-02") }, "2026-11-04"), 500);
    assert.equal(fuel({ ...start, ...fire("2026-11-02") }, "2026-11-20"), 0);
    // It arrives with 500 left, and then there's another ride.
    const book = { ...start, ...fire("2026-11-02"), "stop-centauri": { at: at("2026-11-04") }, ...fire("2026-11-05") };
    assert.equal(fuel(book, "2026-11-06"), 1200);
    assert.equal(fuel(book, "2027-11-06"), 1200);
  });

  test("open when the rider reaches a star, first at Alpha Centauri", () => {
    assert.deepEqual(outposts({ ...start, ...gift }), []);
    assert.deepEqual(settleIn({ ...start, ...gift }, "centauri", 0, now), {});
    const book = { ...there, ...gift, "stop-sirius": { at: at("2026-11-20") }, "stop-barnard": { at: at("2026-11-10") }, "stop-moon": { at: 1 } };
    assert.deepEqual(outposts(book).map((base) => [base.id, base.number, base.count]), [["centauri", 0, 0], ["barnard", 1, 0], ["sirius", 2, 0]]);
    assert.deepEqual(settleIn(book, "vega", 0, now), {});
  });

  test("cost fuel, alloy and crystal, once", () => {
    const book = { ...there, ...gift };
    const added = settleIn(book, "centauri", 2, now);
    assert.deepEqual(added, { "base-centauri-garden": { at: now, paid: cost(2, 0) } });
    const has = shipState({ ...book, ...added }, now).has;
    assert.deepEqual(has, { fuel: 20000 - 800, alloy: 5000 - 160, crystal: 5000 - 200 });
    assert.deepEqual(settleIn({ ...book, ...added }, "centauri", 2, now), {});
    // Nothing is sold to somebody who misses a little of one of them.
    for (const name of ["fuel", "alloy", "crystal"]) {
      const exact = { ...there, "week-gift": { ...gift["week-gift"], ...cost(2, 0) } };
      assert.equal(affordable(shipState(exact, now).has, 2, 0), true);
      exact["week-gift"] = { ...exact["week-gift"], [name]: cost(2, 0)[name] - 1 };
      assert.deepEqual(settleIn(exact, "centauri", 2, now), {}, name);
    }
    // Later ones cost more.
    for (let i = 0; i < BUILDINGS.length; i++)
      for (let n = 1; n < PLACES.length; n++)
        for (const name of ["fuel", "alloy", "crystal"]) assert.ok(cost(i, n)[name] >= cost(i, n - 1)[name]);
  });

  test("send crystal once they have an observatory, in a week with a ride", () => {
    const crate = (book) => settle(book, { rides: [ride("2026-12-01")], plans: {}, planMeta: null, now, today: "2026-12-01" })["crate-2026-11-30"];
    const book = all({ ...there, ...gift }, "centauri");
    assert.equal(outposts(book)[0].count, 5);
    assert.deepEqual(crate(book), { at: at("2026-12-01", 19), alloy: 0, crystal: 5 });
    assert.equal(crate({ ...book, "grow-centauri-4-2": { at: 1, paid: { cargo: 1 } } }).crystal, 7);
    const { "base-centauri-dish": _, ...four } = book;
    assert.equal(crate(four), undefined);
    // It comes in the crate of the radio.
    const radio = { "part-plane-comms": { at: 1, paid: {} } };
    assert.deepEqual(crate({ ...four, ...radio }), { at: at("2026-12-01", 19), alloy: 15, crystal: 5 });
    assert.deepEqual(crate({ ...book, ...radio }), { at: at("2026-12-01", 19), alloy: 15, crystal: 10 });
    // Without a ride nothing comes.
    const resting = settle(book, { rides: [], plans: {}, planMeta: null, now, today: "2026-12-01" });
    assert.deepEqual(Object.keys(resting).filter((id) => id.startsWith("crate-")), []);
  });

  test("go to every device, and each star has its own", () => {
    const book = all({ ...there, ...gift, "stop-sirius": { at: at("2026-11-20") } }, "sirius");
    assert.deepEqual(outposts(book).map((base) => base.count), [0, 5]);
    for (const [id, entry] of Object.entries(book)) assert.deepEqual(readItem("space/" + id, entry), entry);
    assert.equal(new Set(PLACES.map(({ id }) => id)).size, PLACES.length);
  });
});

test("having seen the guide goes to every device, and pays nothing", () => {
  const book = play(start, WEEK.slice(0, 2).map((day) => ride(day)), after);
  const seen = { ...book, [GUIDE]: { at: at("2026-11-03") } };
  assert.deepEqual(shipState(seen, after.now), shipState(book, after.now));
  assert.deepEqual(settle(seen, { rides: [], plans: {}, planMeta: null, ...after }), {});
  assert.deepEqual(readItem("space/" + GUIDE, seen[GUIDE]), seen[GUIDE]);
});

test("patches also count rides from before the game", () => {
  const logs = Array.from({ length: 60 }, (_, i) => ({ start: i * DAY, seconds: 6300, ...(i === 3 && { rampCalculatedFtp: 210 }) }));
  const has = Object.fromEntries(patches({}, logs.toReversed()).map((p) => [p.id, p.at]));
  assert.equal(has.launch, 6300000);
  assert.equal(has.ramp, 3 * DAY + 6300000);
  assert.equal(has.hours, 57 * DAY + 6300000);
  assert.equal(has.moon, null);
});

test("weeks start on Monday, also when the clock changes", () => {
  assert.equal(weekStart("2026-11-01"), "2026-10-26");
  assert.equal(weekStart("2026-03-29"), "2026-03-23");
  assert.equal(weekStart("2027-01-01"), "2026-12-28");
});

describe("Expeditions", () => {
  // January 2027 starts on a Friday, so its expedition is from the 4th to the 31st.
  const from2027 = { "start-2027-01-01": { at: at("2027-01-01") } };
  const days = (first, weeks, each) =>
    Array.from({ length: weeks }, (_, w) => each.map((d) => new Date(at(first, 12) + (7 * w + d) * DAY).toLocaleDateString("sv"))).flat();
  const four = (first = "2027-01-04") => days(first, 4, [1, 3, 5, 6]);
  /** Does these rides one after the other, each on its day. */
  const live = (book, done, planned, extra) =>
    done.reduce((all, day) => play(all, [ride(day, extra)], { ...planned, now: at(day, 20), today: day }), book);

  test("each month has one, for four weeks from its first Monday", () => {
    const on = (day) => expedition({}, {}, null, day);
    assert.deepEqual(["2027-01-03", "2027-01-04", "2027-01-10", "2027-02-01"].map((day) => [on(day).name, on(day).on]), [
      ["Huygens", false],
      ["Huygens", true],
      ["Huygens", true],
      ["Perseverance", true],
    ]);
    assert.deepEqual([on("2027-01-04").from, on("2027-01-04").to], ["2027-01-04", "2027-02-01"]);
    // March 2027 has five Mondays. In its last week, the next one waits.
    assert.deepEqual([on("2027-03-29").on, on("2027-03-29").name, on("2027-03-29").from], [false, "Vostok 1", "2027-04-05"]);
    assert.equal(on("2027-12-30").name, "Huygens");
    assert.equal(on("2027-12-30").from, "2028-01-03");
    assert.equal(EXPEDITIONS.length, 12);
  });

  test("three of every four planned rides earn the patch, on the ride that gets there", () => {
    const planned = plan(four());
    const twelve = live(from2027, four().slice(0, 12), planned);
    assert.equal(twelve["expedition-2027-01"].at, twelve["ride-r" + four()[11]].at);
    assert.equal(live(from2027, four().slice(0, 11), planned)["expedition-2027-01"], undefined);
    // It doesn't matter which rides, so there's no streak to break.
    const some = four().filter((_, i) => i % 4 !== 2);
    assert.ok(live(from2027, some, planned)["expedition-2027-01"]);
    assert.deepEqual(expeditions(twelve).map((one) => one.times.length), [1, ...Array(11).fill(0)]);
  });

  test("it pays nothing, and longer rides don't help", () => {
    const planned = plan(four());
    const done = four().slice(0, 12);
    const [short, long] = [1, 5].map((n) => live(from2027, done, planned, hours(n))["expedition-2027-01"]);
    assert.deepEqual(short, long);
    assert.deepEqual(Object.keys(short), ["at"]);
  });

  test("rides beyond the plan make up for missed ones, and unfinished ones don't count", () => {
    const planned = plan(days("2027-01-04", 4, [1, 3]));
    const more = live(from2027, days("2027-01-04", 1, [0, 1, 2, 3, 4, 5]), planned);
    assert.equal(expedition(more, planned.plans, planned.planMeta, "2027-01-10").goal, 6);
    assert.ok(more["expedition-2027-01"]);
    const short = live(from2027, four(), plan(four()), { seconds: 1800 });
    assert.equal(short["expedition-2027-01"], undefined);
  });

  test("without a plan it's nine finished workouts", () => {
    const book = live(from2027, days("2027-01-04", 3, [1, 3, 5]));
    assert.ok(book["expedition-2027-01"]);
    assert.equal(expedition({}, {}, null, "2027-01-04").goal, 9);
  });

  test("a week of holidays in the plan asks for nothing", () => {
    const rest = plan([...days("2026-12-28", 2, [1, 3, 5, 6]), ...days("2027-01-18", 4, [1, 3, 5, 6])]);
    const now = expedition({}, rest.plans, rest.planMeta, "2027-01-04");
    assert.deepEqual([now.goal, now.on, now.open], [9, true, true]);
    // The end of a plan isn't one.
    const over = plan(days("2026-12-28", 2, [1, 3, 5, 6]));
    assert.equal(expedition({}, over.plans, over.planMeta, "2027-01-04").goal, Math.ceil(0.75 * (4 + 3 + 3 + 3)));
    // Four weeks away don't earn a patch.
    const away = plan([...days("2026-12-28", 1, [1]), ...days("2027-02-01", 1, [1])]);
    assert.deepEqual(settle(from2027, { rides: [], ...away, now: at("2027-01-31"), today: "2027-01-31" }), {});
    assert.equal(expedition({}, away.plans, away.planMeta, "2027-01-04").name, "Perseverance");
  });

  test("one that is out of reach makes way for the next", () => {
    const planned = plan(four());
    const show = (today) => expedition(from2027, planned.plans, planned.planMeta, today);
    assert.deepEqual([show("2027-01-11").name, show("2027-01-11").open], ["Huygens", true]);
    // Two weeks are enough for twelve rides, and eleven days aren't.
    assert.deepEqual([show("2027-01-20").name, show("2027-01-20").on], ["Huygens", true]);
    assert.deepEqual([show("2027-01-21").name, show("2027-01-21").on], ["Perseverance", false]);
  });

  test("it comes back every year, and the patch keeps the years", () => {
    const again = four("2028-01-03");
    const one = live(from2027, four(), plan(four()));
    const both = live(one, again, plan(again));
    assert.deepEqual(expeditions(both)[0].times.map((time) => new Date(time).getFullYear()), [2027, 2028]);
    assert.equal(expedition(both, {}, null, "2028-01-30").earned, true);
  });

  test("a new plan doesn't earn the patches of old months", () => {
    const six = plan(days("2027-01-04", 4, [0, 1, 2, 3, 4, 5]));
    const done = days("2027-01-04", 4, [1, 3, 5]).slice(0, 10);
    const book = live(from2027, done, six);
    assert.equal(book["expedition-2027-01"], undefined);
    const march = plan(days("2027-03-01", 4, [1]));
    assert.deepEqual(Object.keys(settle(book, { rides: [], ...march, now: at("2027-03-01"), today: "2027-03-01" })).filter((id) => id.startsWith("exp")), []);
  });

  test("the account keeps them", () => {
    const book = live(from2027, four().slice(0, 12), plan(four()));
    const items = toItems({ profile: {}, favorites: [], plans: {}, planMeta: null, workouts: {}, rides: {}, space: book });
    const entry = items["space/expedition-2027-01"];
    assert.deepEqual(readItem("space/expedition-2027-01", entry), book["expedition-2027-01"]);
  });
});
