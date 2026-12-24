// Devices that do anything in any order. SEEDS=200 tries more of them.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { devices, plan, start, synced, type Aero } from "./aero.ts";

let aero: Aero;
before(async () => void (aero = await start()));
after(async () => {
  assert.deepEqual(aero.errors, []);
  await aero.stop();
});
const SEEDS = Number(process.env.SEEDS ?? 15);

/** The same numbers for the same seed, so that a failure can be repeated. */
function random(seed: number) {
  return (n: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
}
test("whatever happens in whichever order, the devices agree and the last change stays", async () => {
  // The rules in a few lines: each item has the value of the last change. A device that
  // changes an item it had seen beats what it had seen, and that is the same here.
  for (let seed = 1; seed <= SEEDS; seed++) {
    const roll = random(seed * 7919);
    const count = 2 + roll(3);
    const { list, wait } = await devices(aero, count, Array.from({ length: count }, () => (roll(9) - 4) * 3.6e6));
    for (const d of list) await d.sync();
    const last: Record<string, unknown> = {};
    const rides = new Set<string>();
    for (let step = 0; step < 60; step++) {
      wait(60_000 + roll(1e6));
      const d = list[roll(count)]!;
      if (roll(4) === 0) {
        await d.sync();
        continue;
      }
      const id = "f" + roll(5);
      const date = "2027-01-0" + (1 + roll(6));
      if (roll(5) === 0) {
        const ride = `ride-${seed}-${step}`;
        d.ride(ride);
        rides.add(ride);
        continue;
      }
      const mine = Object.keys(d.local.rides);
      if (mine.length && roll(5) === 0) {
        const ride = mine[roll(mine.length)]!;
        d.edit((l) => void delete l.rides[ride]);
        rides.delete(ride);
        continue;
      }
      d.edit((l) => {
        if (roll(3) === 0) last.weight = l.profile.weightKg = 60 + step / 10;
        else if (roll(2)) {
          const value = roll(4) ? "w" + step : null;
          if ((l.plans[date] ?? null) !== value) last[date] = value;
          l.plans[date] = value;
        } else {
          const on = l.favorites.includes(id);
          l.favorites = on ? l.favorites.filter((f) => f !== id) : [...l.favorites, id];
          last[id] = !on;
        }
      });
    }
    for (const d of [...list, ...list]) await d.sync();
    for (const d of list) {
      assert.deepEqual(synced(d), synced(list[0]!), "seed " + seed);
      assert.deepEqual(d.state.edited, {});
    }
    assert.deepEqual(Object.keys(list[0]!.local.rides).sort(), [...rides].sort(), "rides, seed " + seed);
    const { profile, plans, favorites } = list[0]!.local;
    for (const [key, value] of Object.entries(last)) {
      const now = key === "weight" ? profile.weightKg
        : key.startsWith("f") ? favorites.includes(key) : (plans[key] ?? null);
      assert.equal(now, value, `${key}, seed ${seed}`);
    }
  }
});

test("plans that are made and changed offline never mix", async () => {
  const day = (n: number) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
  for (let seed = 1; seed <= SEEDS; seed++) {
    const roll = random(seed * 104729);
    const count = 2 + roll(3);
    const { list, wait } = await devices(aero, count);
    let made = 0;
    let newest = 0;
    const mine = new Set<string>();
    for (let step = 0; step < 40; step++) {
      wait(60_000 + roll(1e6));
      const d = list[roll(count)]!;
      const what = roll(8);
      if (what < 4) await d.sync();
      else if (what < 6)
        d.edit((l) => {
          newest = ++made;
          const own = Object.entries(l.plans).filter(([, id]) => id?.startsWith("mine"));
          const days = Array.from({ length: 6 }, () => [day(roll(14)), `plan-${made}`]);
          const next = plan(made, day(0), Object.fromEntries(days));
          Object.assign(l, { ...next, plans: { ...next.plans, ...Object.fromEntries(own) } });
        });
      else
        d.edit((l) => {
          const id = roll(3) ? "mine-" + step : null;
          if (id) mine.add(id);
          l.plans[day(roll(14))] = id;
        });
    }
    for (const d of [...list, ...list, ...list]) await d.sync();
    for (const d of list) {
      assert.deepEqual(synced(d), synced(list[0]!), "seed " + seed);
      assert.deepEqual(d.state.edited, {});
      assert.equal(d.local.planMeta?.createdAt ?? 0, newest);
      for (const id of Object.values(d.local.plans))
        assert.ok(id === "plan-" + newest || mine.has(id!), `${id} in plan ${newest}, seed ${seed}`);
    }
  }
});
