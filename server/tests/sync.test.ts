import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { devices, FRESH, pack, plan, start, synced, TIME, workout, type Aero, type TestDevice } from "./aero.ts";

let aero: Aero;
before(async () => void (aero = await start()));
after(async () => {
  assert.deepEqual(aero.errors, []);
  await aero.stop();
});

test("a new device gets everything that syncs, and nothing else", async () => {
  const { list: [phone, computer] } = await devices(aero, 2);
  phone!.edit((l) => {
    l.profile = { ...l.profile, name: "Sam", ftp: 250, saved: true, smoothing: 3, useAi: false };
    l.profile.progressionLevels = { threshold: 4.2, vo2: 3 };
    l.profile.levelsFtp = 250;
    l.favorites = ["w-vo2-apex", "Domestique:abc"];
    Object.assign(l, plan(5, "2026-12-20", { "2026-12-21": "a", "2026-12-23": "b" }));
    l.plans["2026-12-25"] = "c";
    l.workouts[workout(1).id] = workout(1);
  });
  phone!.ride("ride-1", { tss: 55.5, rpe: 6, fitFile: "/home/sam/ride.fit" });
  computer!.put((l) => void (l.profile = { ...l.profile, smoothing: 10 }));
  await phone!.sync();
  await computer!.sync();
  const { profile, ...rest } = computer!.local;
  assert.deepEqual(profile, {
    ...FRESH, name: "Sam", ftp: 250, saved: true, smoothing: 10,
    progressionLevels: { threshold: 4.2, vo2: 3 }, levelsFtp: 250,
  });
  const { profile: _, ...expected } = structuredClone(phone!.local);
  delete expected.rides["ride-1"]!.fitFile;
  assert.deepEqual(rest, expected);
  assert.deepEqual([...computer!.recordings], [...phone!.recordings]);
  assert.equal(phone!.local.rides["ride-1"]!.fitFile, "/home/sam/ride.fit");
});

test("a sync without news sends and changes nothing", async () => {
  const { list: [phone, computer], key } = await devices(aero, 2);
  phone!.edit((l) => void (l.workouts[workout(1).id] = workout(1)));
  await phone!.sync();
  await computer!.sync();
  await phone!.sync();
  const states = [phone!.state, computer!.state];
  for (const d of [phone!, computer!]) d.hooks.post = (sent) => assert.deepEqual(sent, []);
  const { version } = states[0]!;
  for (const d of [phone!, computer!, phone!]) await d.sync();
  assert.deepEqual([phone!.state, computer!.state], states);
  assert.deepEqual(phone!.state.edited, {});
  const reply = await aero.good("POST", "/v1/sync", { since: version, changes: [] }, key);
  assert.deepEqual(reply, { version, changes: [], more: false, refused: [] });
});

test("different changes on two devices are both kept", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  await phone!.sync();
  await computer!.sync();
  phone!.edit((l) => {
    l.profile.weightKg = 70;
    l.favorites.push("a");
    l.plans["2026-12-24"] = "x";
  });
  wait(1000);
  computer!.edit((l) => {
    Object.assign(l.profile, { ftp: 280, saved: true });
    l.favorites.push("b");
    l.plans["2026-12-25"] = "y";
  });
  for (const d of [computer!, phone!, computer!]) await d.sync();
  assert.deepEqual(synced(phone!), synced(computer!));
  assert.equal(phone!.local.profile.weightKg, 70);
  assert.equal(phone!.local.profile.ftp, 280);
  assert.deepEqual([...phone!.local.favorites].sort(), ["a", "b"]);
  assert.deepEqual(phone!.local.plans, { "2026-12-24": "x", "2026-12-25": "y" });
});

for (const [first, second] of [[0, 1], [1, 0]] as const)
  test(`the later change stays, also when device ${first} syncs first and a clock is wrong`, async () => {
    // The first device's clock is a day ahead, so its time looks like the later one.
    const { list, wait } = await devices(aero, 2, [86_400_000, -3_600_000]);
    for (const d of list) await d.sync();
    list[0]!.edit((l) => void (l.profile.weightKg = 70));
    wait(60_000);
    list[1]!.edit((l) => void (l.profile.weightKg = 71));
    wait(60_000);
    for (const i of [first, second, first, second]) await list[i]!.sync();
    assert.deepEqual(list.map((d) => d.local.profile.weightKg), [71, 71]);
  });

test("the same change on two devices has the time of the later one", async () => {
  for (const add of [true, false]) {
    const { list, wait } = await devices(aero, 3);
    if (!add) list[0]!.edit((l) => void (l.favorites = ["a"]));
    for (const d of list) await d.sync();
    const set = (on: boolean) => (l: { favorites: string[] }) => void (l.favorites = on ? ["a"] : []);
    list[0]!.edit(set(add));
    wait(1000);
    list[1]!.edit(set(add));
    list[1]!.edit(set(!add));
    wait(1000);
    list[2]!.edit(set(add));
    for (const i of [0, 2, 1, 0, 1, 2]) await list[i]!.sync();
    for (const d of list) assert.deepEqual(d.local.favorites, add ? ["a"] : []);
  }
});

test("changing something and changing it back is a change too", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  phone!.edit((l) => void (l.favorites = ["a"]));
  for (const d of [phone!, computer!]) await d.sync();
  phone!.edit((l) => void (l.favorites = []));
  wait(1000);
  computer!.edit((l) => void (l.favorites = []));
  computer!.edit((l) => void (l.favorites = ["a"]));
  for (const d of [computer!, phone!, computer!]) await d.sync();
  assert.deepEqual([phone!.local.favorites, computer!.local.favorites], [["a"], ["a"]]);
});

test("a change to what the device had just loaded wins, whatever the clock says", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2, [0, -86_400_000]);
  phone!.edit((l) => void (l.profile.weightKg = 70));
  await phone!.sync();
  await computer!.sync();
  wait(5);
  computer!.edit((l) => void (l.profile.weightKg = 71));
  await computer!.sync();
  await phone!.sync();
  assert.equal(phone!.local.profile.weightKg, 71);
});

test("the first device sets the profile; a second one adds its rides and workouts", async () => {
  const { list: [phone, computer] } = await devices(aero, 2);
  // Both were in use before the rider had an account.
  phone!.put((l) => {
    Object.assign(l.profile, { name: "Sam", weightKg: 70 });
    l.favorites = ["a"];
    l.workouts[workout(1).id] = workout(1);
  });
  computer!.put((l) => {
    Object.assign(l.profile, { name: "Samuel", ftp: 260, saved: true });
    l.favorites = ["b"];
    l.workouts[workout(2).id] = workout(2);
    l.rides.old = { id: "old", name: "Old ride" };
  });
  computer!.recordings.set("old", { samples: [] });
  for (const d of [phone!, computer!, phone!]) await d.sync();
  assert.deepEqual(synced(phone!), synced(computer!));
  const { profile, favorites, workouts, rides } = phone!.local;
  // The account had no FTP yet: the phone had only the one that Aero starts with.
  assert.deepEqual([profile.name, profile.weightKg, profile.ftp, profile.saved], ["Sam", 70, 260, true]);
  assert.deepEqual([...favorites].sort(), ["a", "b"]);
  assert.equal(Object.keys(workouts).length, 2);
  assert.deepEqual(Object.keys(rides), ["old"]);
});

test("the space game goes along, with its log book", async () => {
  const entry = (paid: number) => ({ at: 1.8e12, week: "2026-12-14", place: null, paid: { cargo: paid } });
  const game = (d: TestDevice) => [d.local.profile.useSpace, Object.keys(d.local.space ?? {}).sort()];
  const { list: [phone, computer, fresh] } = await devices(aero, 3);
  for (const d of [phone!, computer!, fresh!]) d.put((l) => void (l.space = {}));
  // Each device had its own switch. The one where it's off is the first in the account.
  phone!.put((l) => void (l.profile.useSpace = false));
  computer!.put((l) => {
    l.profile.useSpace = true;
    l.space = { "start-2026-12-14": entry(0), "ride-1": entry(5) };
  });
  for (const d of [phone!, computer!, phone!, fresh!]) await d.sync();
  for (const d of [phone!, computer!, fresh!]) assert.deepEqual(game(d), [true, ["ride-1", "start-2026-12-14"]]);
  // Both add to it without a connection.
  phone!.edit((l) => void (l.space!["ride-2"] = entry(3)));
  fresh!.edit((l) => void (l.space!["part-plane-tanks"] = entry(0)));
  for (const d of [phone!, fresh!, phone!, computer!]) await d.sync();
  for (const d of [phone!, computer!, fresh!]) assert.equal(game(d)[1].length, 4);
  // Off is off everywhere, and nothing gets lost.
  TIME.now += 1000;
  computer!.edit((l) => void (l.profile.useSpace = false));
  for (const d of [computer!, phone!, fresh!]) await d.sync();
  for (const d of [phone!, computer!, fresh!]) assert.deepEqual([game(d)[0], game(d)[1].length], [false, 4]);
});

test("removing something removes it everywhere, and it can come back", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  phone!.edit((l) => {
    l.favorites = ["a", "b"];
    l.plans["2026-12-24"] = "x";
    l.workouts[workout(1).id] = workout(1);
  });
  await phone!.sync();
  await computer!.sync();
  wait(1000);
  computer!.edit((l) => {
    l.favorites = ["b"];
    l.plans["2026-12-24"] = null;
    l.workouts = {};
  });
  await computer!.sync();
  await phone!.sync();
  const { favorites, plans, workouts } = phone!.local;
  assert.deepEqual({ favorites, plans, workouts }, { favorites: ["b"], plans: {}, workouts: {} });
  wait(1000);
  phone!.edit((l) => void l.favorites.push("a"));
  await phone!.sync();
  await computer!.sync();
  assert.deepEqual(computer!.local.favorites, ["b", "a"]);
});

test("a device that lost its data gets it back, and doesn't delete it from the account", async () => {
  const { list: [phone, computer] } = await devices(aero, 2);
  phone!.edit((l) => {
    Object.assign(l.profile, { ftp: 250, saved: true });
    l.favorites = ["a"];
    l.workouts[workout(1).id] = workout(1);
  });
  phone!.ride("r1");
  await phone!.sync();
  await computer!.sync();
  const all = synced(phone!);
  phone!.put((l) => {
    Object.assign(l, { profile: { ...FRESH }, favorites: [], workouts: {}, rides: {} });
  });
  phone!.recordings.clear();
  await phone!.sync();
  await computer!.sync();
  assert.deepEqual(synced(phone!), all);
  assert.deepEqual(synced(computer!), all);
  assert.equal(phone!.recordings.size, 1);
  // Or it has an old copy again, for example from a backup of the phone.
  phone!.put((l) => void Object.assign(l.profile, { ftp: 230 }));
  await phone!.sync();
  assert.equal(phone!.local.profile.ftp, 250);
});

test("a new plan replaces the old one on every device", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  phone!.edit((l) => {
    Object.assign(l, plan(1, "2026-12-01", { "2026-12-02": "a", "2026-12-28": "a", "2026-12-30": "a" }));
  });
  await phone!.sync();
  await computer!.sync();
  wait(1000);
  // Offline, the phone moves one day, and the computer makes another plan.
  phone!.edit((l) => void (l.plans["2026-12-30"] = "mine"));
  wait(1000);
  computer!.edit((l) => {
    const next = plan(2, "2026-12-22", { "2026-12-29": "b", "2026-12-31": "b" });
    next.plans["2026-12-02"] = "a";
    next.planMeta.dayMeta["2026-12-02"] = l.planMeta!.dayMeta["2026-12-02"];
    Object.assign(l, next);
  });
  for (const d of [phone!, computer!, phone!, computer!]) await d.sync();
  assert.deepEqual(synced(phone!), synced(computer!));
  assert.equal(phone!.local.planMeta!.createdAt, 2);
  assert.deepEqual(phone!.local.plans, { "2026-12-02": "a", "2026-12-29": "b", "2026-12-31": "b" });
});

test("two plans made offline don't mix, and the rider's own days stay", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  await phone!.sync();
  await computer!.sync();
  phone!.edit((l) => {
    Object.assign(l, plan(1, "2026-12-22", { "2026-12-28": "a", "2026-12-30": "a" }));
    l.plans["2027-01-01"] = "mine";
  });
  wait(1000);
  computer!.edit((l) =>
    void Object.assign(l, plan(2, "2026-12-22", { "2026-12-28": "b", "2026-12-29": "b" })));
  // The later plan arrives first.
  for (const d of [computer!, phone!, computer!, phone!]) await d.sync();
  const { plans, planMeta } = phone!.local;
  assert.deepEqual(plans, { "2026-12-28": "b", "2026-12-29": "b", "2027-01-01": "mine" });
  assert.deepEqual(Object.keys(planMeta!.dayMeta).sort(), ["2026-12-28", "2026-12-29"]);
  assert.deepEqual(synced(phone!), synced(computer!));
  // The other plan's days are gone from the account too.
  const { rows } = await aero.db.query("SELECT id FROM items WHERE id = '2026-12-30' AND value IS NOT NULL");
  assert.equal(rows.length, 0);
});

test("runs and swims go along with their plan", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  const run = (day: string, createdAt: number) => ({ day, workout: "run.easy.30", plan: createdAt, phase: "Base", week: 1 });
  phone!.edit((l) => {
    Object.assign(l, plan(1, "2026-12-01", { "2026-12-02": "a", "2026-12-30": "a" }));
    l.sessions = { "2026-12-03.run.1": run("2026-12-03", 1), "2026-12-05.run.1": run("2026-12-05", 1), "2026-12-29.run.1": run("2026-12-29", 1) };
  });
  await phone!.sync();
  await computer!.sync();
  assert.equal(Object.keys(computer!.local.sessions!).length, 3);
  // One is matched on the phone, another one is moved on the computer.
  wait(1000);
  phone!.edit((l) => void (l.sessions!["2026-12-03.run.1"] = { ...run("2026-12-03", 1), by: "i77", part: 98 }));
  computer!.edit((l) => void (l.sessions!["2026-12-05.run.1"] = { ...run("2026-12-06", 1), was: "2026-12-05" }));
  for (const d of [phone!, computer!, phone!]) await d.sync();
  assert.deepEqual(synced(phone!), synced(computer!));
  assert.equal(computer!.local.sessions!["2026-12-03.run.1"]!.by, "i77");
  assert.equal(phone!.local.sessions!["2026-12-05.run.1"]!.day, "2026-12-06");
  // Another plan on the computer: what is done stays, and what is left of the old one goes.
  wait(1000);
  computer!.edit((l) => {
    Object.assign(l, plan(2, "2026-12-22", { "2026-12-31": "b" }));
    const { "2026-12-03.run.1": done } = l.sessions!;
    l.sessions = { "2026-12-03.run.1": done!, "2026-12-30.run.2": run("2026-12-30", 2) };
  });
  for (const d of [computer!, phone!, computer!, phone!]) await d.sync();
  assert.deepEqual(synced(phone!), synced(computer!));
  assert.deepEqual(Object.keys(phone!.local.sessions!).sort(), ["2026-12-03.run.1", "2026-12-30.run.2"]);
});

test("a run that the athlete chose needs no plan, and another plan leaves it", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  const own = { day: "2026-12-30", workout: "run.threshold.45.3x5", plan: 7, week: 0, own: true };
  phone!.edit((l) => void (l.sessions = { "own.a": own }));
  await phone!.sync();
  await computer!.sync();
  assert.deepEqual(computer!.local.sessions, { "own.a": own });
  // An Aero that doesn't know this kind mustn't take it for a part of an old plan.
  const { rows } = await aero.db.query("SELECT kind FROM items WHERE id = 'own.a'");
  assert.deepEqual(rows, [{ kind: "own" }]);
  wait(1000);
  computer!.edit((l) => void Object.assign(l, plan(2, "2026-12-22", { "2026-12-31": "b" })));
  for (const d of [computer!, phone!]) await d.sync();
  assert.deepEqual(phone!.local.sessions, { "own.a": own });
  // It's done on the phone, and then taken away on the computer.
  wait(1000);
  phone!.edit((l) => void (l.sessions!["own.a"] = { ...own, done: true }));
  for (const d of [phone!, computer!]) await d.sync();
  assert.deepEqual(computer!.local.sessions, { "own.a": { ...own, done: true } });
  wait(1000);
  computer!.edit((l) => void (l.sessions = {}));
  for (const d of [computer!, phone!]) await d.sync();
  assert.deepEqual(phone!.local.sessions, {});
});

test("a ride shows up only together with its recording", async () => {
  const { list: [phone], key } = await devices(aero, 1);
  const change = { kind: "ride", id: "r1", value: { id: "r1" }, base: 0, age: 0 };
  const reply = await aero.good("POST", "/v1/sync", { since: 0, changes: [change] }, key);
  assert.deepEqual(reply.refused, [{ kind: "ride", id: "r1", reason: "recording" }]);
  assert.deepEqual(reply.changes, []);
  phone!.ride("r2");
  await phone!.sync();
  assert.deepEqual(Object.keys(phone!.state.known), ["ride/r2"]);
});

test("a deleted ride goes from every device", async () => {
  const { list, wait } = await devices(aero, 2);
  const [phone, computer] = list;
  phone!.ride("r1");
  phone!.ride("r2");
  await phone!.sync();
  await computer!.sync();
  wait(1000);
  computer!.edit((l) => void delete l.rides.r1);
  await computer!.sync();
  await phone!.sync();
  for (const d of [phone!, computer!]) {
    assert.deepEqual(Object.keys(d.local.rides), ["r2"]);
    assert.deepEqual(d.state.edited, {});
  }
  // A backup brings it back. The next sync leaves it, although the account deleted it.
  phone!.put((l) => void (l.rides.r1 = { id: "r1", name: "Ride" }));
  await phone!.sync();
  assert.deepEqual(Object.keys(phone!.local.rides).sort(), ["r1", "r2"]);
  // With the note that restore makes, the other device gets it again.
  wait(1000);
  phone!.ride("r1", { restored: true });
  await phone!.sync();
  await computer!.sync();
  assert.deepEqual(Object.keys(computer!.local.rides).sort(), ["r1", "r2"]);
});

test("a ride that changes after it was deleted elsewhere comes back", async () => {
  const { list, wait } = await devices(aero, 2);
  const [phone, computer] = list;
  phone!.ride("r1");
  await phone!.sync();
  await computer!.sync();
  wait(1000);
  computer!.edit((l) => void delete l.rides.r1);
  wait(1000);
  phone!.edit((l) => void (l.rides.r1 = { ...l.rides.r1!, uploaded: true }));
  await computer!.sync();
  await phone!.sync();
  await computer!.sync();
  for (const d of list) assert.equal(d.local.rides.r1?.uploaded, true);
});

test("a ride's recording can't be replaced, and goes when the ride does", async () => {
  const { key } = await devices(aero, 1);
  const change = { kind: "ride", id: "r1", value: { id: "r1" }, base: 0, age: 0 };
  const recording = (...args: [string, unknown?]) =>
    aero.call(args[0], "/v1/recordings/r1", args[1], key);
  await recording("PUT", pack("first"));
  await recording("PUT", pack("second"));
  assert.deepEqual((await recording("GET")).data, Buffer.from(pack("first")));
  const { version } = await aero.good("POST", "/v1/sync", { since: 0, changes: [change] }, key);
  await aero.good(
    "POST", "/v1/sync", { since: version, changes: [{ ...change, value: null, base: version }] }, key);
  assert.equal((await recording("GET")).status, 404);
});

test("one rider can't see or change another one's data", async () => {
  const [a, b] = [await devices(aero, 1), await devices(aero, 1)];
  a.list[0]!.ride("shared-id");
  await a.list[0]!.sync();
  const items = await aero.good("POST", "/v1/sync", { since: 0, changes: [] }, b.key);
  assert.deepEqual(items.changes, []);
  assert.equal((await aero.call("GET", "/v1/recordings/shared-id", undefined, b.key)).status, 404);
  b.list[0]!.ride("shared-id", { name: "Other" });
  await b.list[0]!.sync();
  await a.list[0]!.sync();
  assert.equal(a.list[0]!.local.rides["shared-id"]!.name, "Ride");
});

test("what the rider changes during a sync isn't lost", async () => {
  const { list: [phone, computer], wait } = await devices(aero, 2);
  phone!.edit((l) => void (l.profile.weightKg = 70));
  await phone!.sync();
  await computer!.sync();
  computer!.edit((l) => void (l.profile.weightKg = 71));
  await computer!.sync();
  wait(1000);
  phone!.edit((l) => void (l.profile.maxHr = 190));
  phone!.hooks.save = () => {
    phone!.hooks.save = undefined;
    phone!.edit((l) => {
      l.profile.weightKg = 72;
      l.profile.maxHr = 191;
      l.favorites = ["during"];
    });
  };
  await phone!.sync();
  const now = () => [phone!.local.profile.weightKg, phone!.local.profile.maxHr, phone!.local.favorites];
  assert.deepEqual(now(), [72, 191, ["during"]]);
  await phone!.sync();
  await computer!.sync();
  assert.deepEqual(now(), [72, 191, ["during"]]);
  assert.deepEqual(synced(phone!), synced(computer!));
});

test("a sync that is cut off can start again, without copies", async () => {
  const { list: [phone, computer], key } = await devices(aero, 2);
  phone!.ride("r1");
  phone!.edit((l) => void (l.favorites = ["a"]));
  // The account has it, but the phone never hears that.
  phone!.hooks.post = () => {
    phone!.hooks.post = undefined;
    throw Error("Connection lost");
  };
  await assert.rejects(phone!.sync(), /Connection lost/);
  assert.equal(phone!.state.version, 0);
  await phone!.sync();
  await computer!.sync();
  assert.deepEqual(synced(phone!), synced(computer!));
  const { version } = await aero.good("POST", "/v1/sync", { since: 0, changes: [] }, key);
  assert.equal(version, 2);
});

test("after a backup of the database is restored, the devices fill it up again", async () => {
  const { list: [phone, computer], key, account } = await devices(aero, 2);
  phone!.edit((l) => void (l.favorites = ["a", "b"]));
  phone!.ride("r1");
  await phone!.sync();
  await computer!.sync();
  const all = synced(phone!);
  await aero.db.query("DELETE FROM items WHERE account_id = $1", [account]);
  await aero.db.query("DELETE FROM recordings WHERE account_id = $1", [account]);
  await aero.db.query("UPDATE accounts SET version = 0 WHERE id = $1", [account]);
  for (const d of [computer!, phone!]) await d.sync();
  assert.deepEqual(synced(phone!), all);
  assert.deepEqual(synced(computer!), all);
  const reply = await aero.good("POST", "/v1/sync", { since: 0, changes: [] }, key);
  assert.deepEqual(reply.changes.map((c: any) => c.id).sort(), ["a", "b", "r1"]);
});

test("one item that can't be stored doesn't stop the others", async () => {
  const { key } = await devices(aero, 1);
  const item = (id: string, value: unknown) => ({ kind: "workout", id, value, base: 0, age: 0 });
  const changes = [
    item("nul", { name: "a\0b" }), item("half", { name: "\ud83d" }), item("key", { "a\0": 1 }),
    item("large", { name: "x".repeat(300_000) }), item("good", { name: "\\u0000 is only text" }),
  ];
  const reply = await aero.good("POST", "/v1/sync", { since: 0, changes }, key);
  assert.deepEqual(reply.refused.map((r: any) => r.id), ["nul", "half", "key", "large"]);
  assert.deepEqual(reply.changes.map((c: any) => [c.id, c.value.name]), [["good", "\\u0000 is only text"]]);
});

test("an account can't take up more than its share", async () => {
  const small = await start({ quota: 5000 });
  const { key } = await small.signUp();
  const noise = Array.from({ length: 2000 }, () => Math.random());
  const put = await small.call("PUT", "/v1/recordings/r1", pack(noise), key);
  assert.deepEqual([put.status, put.data.error], [413, "Your Aero account is full"]);
  const changes = [{ kind: "workout", id: "w", value: noise.slice(0, 500), base: 0, age: 0 }];
  assert.equal((await small.call("POST", "/v1/sync", { since: 0, changes }, key)).status, 413);
  await small.good("PUT", "/v1/recordings/r1", pack("small"), key);
  await small.stop();
});

test("twenty years of activities take a small part of an account", async () => {
  const { list: [phone, computer], key } = await devices(aero, 2);
  const past: Record<string, unknown[][]> = {};
  // Two a day, and no two are the same.
  for (let i = 0; i < 14_600; i++) {
    const start = new Date(Date.UTC(2006, 11, 31, 5) + i * 432e5 + ((i * 7919) % 3600) * 1000).toISOString();
    (past[start.slice(0, 7)] ??= []).push([
      "i" + (1e7 + ((i * 48271) % 9e7)), start.slice(0, 10), start, `Morning Run, ${i % 9} x ${i % 7} min @ threshold ${(i * 7919).toString(36)}`,
      "Run", "GARMIN_CONNECT", 900 + ((i * 131) % 9000), 2000 + ((i * 977) % 30000) + 0.4, 20 + (i % 180), i % 3 ? null : i % 10, 55.5 + (i % 40), 300 + (i % 900), null, 1,
    ]);
  }
  phone!.edit((l) => void (l.past = past));
  await phone!.sync();
  const { used, quota } = await aero.good("GET", "/v1/account", undefined, key);
  assert.ok(used < quota * 0.02, `${used} of ${quota} bytes`);
  await computer!.sync();
  assert.deepEqual(computer!.local.past, past);
});

test("a large account arrives in pages, deleted items included", async () => {
  const { list: [phone, computer], key } = await devices(aero, 2);
  phone!.edit((l) => {
    for (let i = 0; i < 1500; i++) {
      const row = workout(i);
      if (i % 25 === 0) row.description = "x".repeat(200_000); // Fills a page early.
      l.workouts[row.id] = row;
    }
  });
  await phone!.sync();
  phone!.edit((l) => {
    for (const id of Object.keys(l.workouts).slice(0, 700)) delete l.workouts[id];
  });
  await phone!.sync();
  let since = 0;
  let pages = 0;
  const seen = new Set<string>();
  for (let more = true; more; pages++) {
    const reply = await aero.good("POST", "/v1/sync", { since, changes: [] }, key);
    assert.ok(JSON.stringify(reply).length < 5_000_000);
    for (const { id, version } of reply.changes) {
      assert.ok(version > since);
      seen.add(id);
    }
    since = reply.version;
    more = reply.more;
  }
  assert.ok(pages > 3);
  assert.equal(seen.size, 1500);
  await computer!.sync();
  assert.equal(Object.keys(computer!.local.workouts).length, 800);
  assert.deepEqual(synced(phone!), synced(computer!));
});

test("devices that sync at the same moment miss nothing", async () => {
  const { list } = await devices(aero, 6);
  for (let round = 0; round < 8; round++) {
    list.forEach((d, i) => {
      d.edit((l) => void l.favorites.push(`f${round}-${i}`));
      if (round % 3 === 0) d.ride(`r${round}-${i}`);
    });
    await Promise.all(list.map((d) => d.sync()));
  }
  for (const d of list) await d.sync();
  for (const d of list) {
    assert.equal(d.local.favorites.length, 48);
    assert.equal(Object.keys(d.local.rides).length, 18);
    assert.deepEqual(synced(d), synced(list[0]!));
  }
});
