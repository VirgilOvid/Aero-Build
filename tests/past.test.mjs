// The history from Intervals.icu: past.mjs, and how pastStore.mjs loads and keeps it.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

const kept = new Map();
globalThis.window = {};
globalThis.localStorage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => void kept.set(key, value),
};
const { changedMonths, FIRST, fromRow, notIn, stravaDays, toRow, withMonths, years } = await import("../past.mjs");
const { createPast } = await import("../pastStore.mjs");
const { createAccount } = await import("../account.mjs");
const { put, reload, setting } = await import("../saved.mjs");
const { readItem } = await import("../shared/checks.ts");
const { sameRide } = await import("../outside.mjs");

const run = (day, more) => ({
  id: "i" + day.replaceAll("-", ""), day, start: day + "T07:10:00Z", name: "Morning Run", type: "Run", source: "GARMIN_CONNECT",
  seconds: 3000, meters: 9000, tss: 50, rpe: null, intensity: 71, kcal: 600, trainer: false, map: true, ...more,
});
const strava = (day) => ({ ...run(day), source: "STRAVA", name: null, type: null, seconds: null, meters: null, tss: null });

test("the two heart rates that everybody once had aren't the rider's", () => {
  const old = { name: "Ada", ftp: 210, maxHr: 184, restingHr: 47 };
  localStorage.setItem("aero:profile", JSON.stringify(old));
  reload();
  assert.deepEqual(setting("profile"), { name: "Ada", ftp: 210 });
  // Also when they come from the account of an older Aero. Any others stay.
  put({ profile: { ...old, ftp: 220 } });
  assert.deepEqual(setting("profile"), { name: "Ada", ftp: 220 });
  put({ profile: { ...old, restingHr: 52 } });
  assert.deepEqual(setting("profile"), { ...old, restingHr: 52 });
  kept.delete("aero:profile");
  reload();
});

describe("Rows by month", () => {
  test("an activity is the same after it was a row", () => {
    const activity = run("2019-07-01", { meters: 9000.46, rpe: 6 });
    assert.deepEqual(fromRow(toRow(activity)), { ...activity, meters: 9000.5, kept: true });
  });
  test("only the months that are different", () => {
    const months = changedMonths({}, [run("2019-07-01"), run("2019-06-30")], FIRST, "2019-12-31");
    assert.deepEqual(Object.keys(months).sort(), ["2019-06", "2019-07"]);
    assert.deepEqual(changedMonths(months, [run("2019-06-30"), run("2019-07-01")], FIRST, "2019-12-31"), {});
    // A new name, and one that was deleted.
    const changed = changedMonths(months, [run("2019-07-01", { name: "Race" })], FIRST, "2019-12-31");
    assert.equal(changed["2019-06"], null);
    assert.equal(fromRow(changed["2019-07"][0]).name, "Race");
    assert.deepEqual(Object.keys(withMonths(months, changed)), ["2019-07"]);
  });
  test("the days outside the range stay", () => {
    const months = changedMonths({}, [run("2026-10-01"), run("2026-10-20")], FIRST, "2026-12-31");
    const changed = changedMonths(months, [run("2026-10-21")], "2026-10-03", "2026-12-31");
    assert.deepEqual(changed["2026-10"].map(([, day]) => day), ["2026-10-01", "2026-10-21"]);
  });
  test("a day that nobody asked for isn't there twice", () => {
    const list = [run("2019-07-01"), strava("2019-07-02")];
    const months = changedMonths({}, list, "2019-01-01", "2019-12-31");
    assert.deepEqual(changedMonths(months, list, "2018-01-01", "2018-12-31"), {});
    assert.equal(stravaDays([], list, "2018-01-01", "2018-12-31").length, 0);
  });
  test("what comes from Strava is never in a month", () => {
    const list = [run("2026-10-20"), strava("2026-10-21")];
    assert.deepEqual(changedMonths({}, list, FIRST, "2026-12-31")["2026-10"].map(([, day]) => day), ["2026-10-20"]);
    assert.deepEqual(stravaDays([{ id: "a", day: "2026-09-01" }, { id: "b", day: "2026-10-01" }], list, "2026-10-01", "2026-12-31").map(({ day }) => day), ["2026-09-01", "2026-10-21"]);
  });
  test("the account takes the rows, and nothing else", () => {
    const rows = [toRow(run("2019-07-01"))];
    assert.deepEqual(readItem("past/2019-07", { rows }), { rows });
    assert.deepEqual(readItem("past/2019-07", { rows: [...rows, "x", [1, 2, 3], ["a", "x", "y"], [...rows[0].slice(0, 5), { a: 1 }]] }), { rows });
    assert.equal(readItem("past/2019-07", { rows: [] }), undefined);
    assert.equal(readItem("past/x", { rows }), undefined);
    // A newer Aero can have more columns.
    assert.equal(readItem("past/2019-07", { rows: [[...rows[0], "new"]] }).rows[0].at(-1), "new");
  });
});

test("a ride in Aero isn't there twice, also around midnight", () => {
  const logs = [{ id: "r", dateLabel: "2026-10-20", start: Date.parse("2026-10-20T23:58:00Z"), seconds: 3000 }];
  const list = [run("2026-10-21", { start: "2026-10-20T23:59:00Z" }), run("2026-10-22")];
  assert.deepEqual(notIn(logs, list, sameRide).map(({ day }) => day), ["2026-10-22"]);
  assert.equal(notIn([], list, sameRide).length, 2);
});

test("years have twelve months, and a year off is one of them", () => {
  const rows = years([run("2024-02-01"), run("2026-07-03"), run("2026-07-04"), run("2027-01-01")], "2026-12-31");
  assert.deepEqual(rows.map(({ year, count }) => [year, count]), [[2026, 2], [2025, 0], [2024, 1]]);
  assert.equal(rows[0].months.length, 12);
  assert.deepEqual(rows[0].months[6], { month: "2026-07", seconds: 6000, count: 2 });
  assert.deepEqual(years([], "2026-12-31"), []);
});

/** The store with an Intervals.icu that has `all`. */
function store(all, more = {}) {
  const disk = { value: null };
  const [asked, noted] = [[], []];
  const past = createPast({
    read: async () => structuredClone(disk.value),
    write: async (state) => void (disk.value = structuredClone(state)),
    note: (months) => noted.push(...months),
    load: async ({ from, day }) => (asked.push(from.slice(0, 4)), all.filter((a) => a.day >= from && a.day <= day)),
    now: () => 1e12,
    today: () => "2026-12-31",
    ...more,
  });
  return { past, disk, asked, noted };
}
const days = (past) => past.view().list.map(({ day }) => day).sort();

describe("Loading the history", () => {
  const all = [run("2016-05-01"), run("2019-07-01"), strava("2020-02-02"), run("2026-12-30")];
  test("everything once, the newest year first", async () => {
    const { past, disk, asked, noted } = store(all);
    await past.fill("k");
    assert.deepEqual(days(past), ["2016-05-01", "2019-07-01", "2020-02-02", "2026-12-30"]);
    assert.equal(asked[0], "2026");
    assert.equal(asked.at(-1), "2000");
    assert.deepEqual(noted, ["2026-12", "2019-07", "2016-05"], "not the day from Strava");
    assert.equal(past.view().loading, null);
    await past.fill("k");
    assert.equal(asked.length, 27, "not again");
    assert.equal(disk.value.at, 1e12);
  });
  test("goes on after an error, also after a restart", async () => {
    let broken = true;
    const first = store(all, {
      load: async ({ from, day }) => {
        if (broken && from < "2019") throw Error("HTTP 429");
        return all.filter((a) => a.day >= from && a.day <= day);
      },
    });
    await first.past.fill("k");
    assert.deepEqual(days(first.past), ["2019-07-01", "2020-02-02", "2026-12-30"]);
    assert.equal(first.past.view().loading, null);
    const second = store(all, { read: async () => structuredClone(first.disk.value) });
    await second.past.fill("k");
    assert.equal(second.asked[0], "2018");
    assert.equal(days(second.past).length, 4);
  });
  test("stops when a ride starts", async () => {
    const { past, asked } = store(all);
    await past.fill("k", () => asked.length > 2);
    assert.equal(asked.length, 3);
    assert.equal(past.view().loading, null);
    await past.fill("k");
    assert.equal(days(past).length, 4);
  });
  test("a month from before the newest days is right", async () => {
    const { past, noted } = store(all);
    await past.recent([run("2026-10-20")], "2026-10-03", "2026-12-31");
    assert.deepEqual(days(past), [], "October isn't complete yet");
    await past.fill("k");
    noted.length = 0;
    await past.recent([run("2026-12-30"), run("2026-12-31")], "2026-10-03", "2026-12-31");
    assert.deepEqual(noted, ["2026-12"]);
    await past.recent([run("2026-12-30"), run("2026-12-31")], "2026-10-03", "2026-12-31");
    assert.deepEqual(noted, ["2026-12"], "nothing new");
  });
  test("disconnecting takes it away, and stops what is loading", async () => {
    const { past, disk, noted } = store(all);
    await past.fill("k");
    noted.length = 0;
    await past.again();
    const loading = past.fill("k");
    await past.clear();
    await loading;
    assert.deepEqual(noted.sort(), ["2016-05", "2019-07", "2026-12"]);
    assert.deepEqual(days(past), []);
    assert.deepEqual(disk.value.months, {});
  });
  test("nothing with a login of somebody else", async () => {
    const { past, asked } = store(all, { mine: () => false });
    await past.fill("k");
    assert.deepEqual([asked, days(past)], [[], []]);
  });
});

describe("The history in the account", () => {
  beforeEach(() => {
    kept.clear();
    reload();
  });
  /** An account on a server that keeps items as they are. */
  function server() {
    const items = new Map();
    let version = 0;
    return {
      items,
      sync({ since, changes }) {
        for (const { kind, id, value } of changes) items.set(kind + "/" + id, { kind, id, value, version: ++version });
        return { version, changes: [...items.values()].filter((item) => item.version > since), more: false, refused: [] };
      },
    };
  }
  function device(cloud, past) {
    const state = { known: null, email: "" };
    const order = [];
    const account = createAccount({
      now: () => 1000,
      past,
      call: async ({ action, ...body }) => {
        if (action === "sign-in") return { email: (state.email = body.email), account: body.email };
        if (action === "local") return { rides: {}, workouts: {}, state: state.known };
        if (action === "apply") (order.push("apply"), (state.known = body.state ?? state.known));
        if (action === "sync") return cloud.sync(body);
        return {};
      },
    });
    return { account, order };
  }
  const form = { way: "in", email: "rider@example.com", password: "correct horse" };
  const months = (cloud) => [...cloud.items.values()].filter(({ kind, value }) => kind === "past" && value).map(({ id }) => id).sort();

  test("goes to another device, where the disk has it before the sync counts", async () => {
    const cloud = server();
    const one = store([run("2016-05-01"), strava("2017-01-01"), run("2026-12-30")]);
    await one.past.fill("k");
    const a = device(cloud, one.past);
    await a.account.signIn(form);
    await a.account.sync();
    assert.deepEqual(months(cloud), ["2016-05", "2026-12"]);
    assert.ok(!JSON.stringify([...cloud.items.values()]).includes("2017-01-01"), "nothing from Strava");

    kept.clear();
    reload();
    const order = [];
    const two = store([], { write: async () => (await new Promise((ok) => setTimeout(ok, 5)), void order.push("disk")) });
    const b = device(cloud, two.past);
    b.order.push = (what) => order.push(what);
    await b.account.signIn(form);
    await b.account.sync();
    assert.deepEqual(days(two.past), ["2016-05-01", "2026-12-30"]);
    assert.deepEqual(order.slice(0, 2), ["disk", "apply"]);
  });
  test("goes from every device when the rider disconnects", async () => {
    const cloud = server();
    const { past } = store([run("2016-05-01")], { note: (await import("../saved.mjs")).notePast });
    const { account } = device(cloud, past);
    await account.signIn(form);
    await past.fill("k");
    await account.sync();
    assert.deepEqual(months(cloud), ["2016-05"]);
    await past.clear();
    await account.sync();
    assert.deepEqual(months(cloud), []);
  });
  test("doesn't go to somebody else's account", async () => {
    const one = store([run("2016-05-01")]);
    await one.past.fill("k");
    put({ account: { email: "first@example.com", id: "x", on: false, edited: {}, last: null } });
    const cloud = server();
    const { account } = device(cloud, one.past);
    await account.signIn(form);
    await account.sync();
    assert.equal(setting("account").login.other, true);
    assert.deepEqual(months(cloud), []);
    assert.deepEqual(days(one.past), []);
  });
});
