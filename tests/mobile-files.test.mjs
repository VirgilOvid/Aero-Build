// FIT export, files that leave the app, and backups on Android. The FIT vectors
// come from the desktop code (tests/test_vectors.py).
import assert from "node:assert/strict";
import { controlDefaults } from "../shared/controls.ts";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { gzipSync, gunzipSync } from "node:zlib";
import { checkBackup, createBackup, restoreBackup, settleRestore } from "../mobile/backup.ts";
import { fitBytes, fitFilename } from "../mobile/fit.ts";
import { toBase64, writeFile } from "../mobile/files.ts";
import { createRecords } from "../mobile/records.ts";
import { createService } from "../mobile/service.ts";
import { defaultProgressionLevels, generateTrainingPlan } from "../planner.mjs";
import { BUILTIN } from "../builtin.mjs";
import { workout as buildWorkout } from "../training.mjs";
import { memoryStore } from "./memory-store.mjs";

const vectors = JSON.parse(readFileSync(new URL("vectors/fit.json", import.meta.url), "utf8"));

/** localStorage */
const memoryStorage = (values = {}) => {
  const map = new Map(Object.entries(values).map(([k, v]) => ["aero:" + k, JSON.stringify(v)]));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    values: () => Object.fromEntries([...map].map(([k, v]) => [k.slice(5), JSON.parse(v)])),
  };
};
const collect = async (stream) => new Blob(await Array.fromAsync(stream));
const START = Date.parse("2026-12-01T18:00:00Z");
const ride = (id, day = 0, seconds = 60) => ({
  samples: Array.from({ length: seconds }, (_, t) => [
    START + day * 86400e3 + t * 1000,
    200 + (t % 7),
    t % 10 ? 140 : null,
    88,
    31.4,
    200,
    100,
    { mode: "erg", trainer: 201, meters: {} },
  ]),
  workout: { id: "w", name: "Sweet spot", intervals: [] },
  log: {
    id,
    workoutId: "w",
    name: "Sweet spot",
    dateLabel: "2026-12-01",
    start: START + day * 86400e3,
    seconds,
    tss: 1,
    avgWatts: 203,
    ifVal: null,
    rpe: 6,
    failureCauseCode: null,
  },
});
const workout = (n, name = "Mine") => ({
  id: "Local:" + String(n).repeat(32),
  source: "Local",
  name,
  description: "",
  blocks: [["Steady", 600, 88.5, null], ["Ramp", 60, 95, "90"]],
});
const settings = {
  profile: { name: "Ada", ftp: 250, weightKg: 61.5, maxHr: 188, restingHr: 48, saved: true, useSpace: true, fullCatalog: true },
  favorites: ["w"],
  plans: { "2026-12-24": "w", "2026-12-25": null },
  planMeta: {
    config: { disciplineId: "gran_fondo", totalWeeks: 12, longRideDays: [6, 0], restDays: [1] },
    phases: { base: 6, build: 4 },
    dayMeta: { "2026-12-24": { phase: "Base", week: 1, slot: "Key" } },
    createdAt: START,
  },
  sessions: {
    "2026-12-24.run.mbxyz": { day: "2026-12-24", workout: "run.threshold.40.4x5", plan: START, phase: "Base", week: 1, weekRole: "Build", by: "i77 i78", part: 97, seconds: 2330, meters: 7400, tss: 51.5, on: "2026-12-25" },
    "2026-12-25.swim.mbxyz": { day: "2026-12-26", workout: "swim.endurance.30.4x200", plan: START, phase: "Base", week: 1, weekRole: "Build", was: "2026-12-25", done: true },
  },
  route: { mode: "erg", watts: "power", wheel: 2105, level: 0 },
  controls: { workoutMap: { ...controlDefaults.workoutMap, a: "right" } },
  space: {
    "start-2026-12-01": { at: START },
    "ride-a": { at: START, week: "2026-11-30", fuel: 88, alloy: 48, crystal: 18, far: 88 },
    "part-plane-comms": { at: START, paid: { fuel: 0, alloy: 70, crystal: 70 } },
  },
};

async function phone(rides, workouts = [], values = settings) {
  const store = memoryStore();
  const record = createRecords(store, () => START);
  for (const [i, id] of rides.entries())
    await record({ action: "finish", id, data: ride(id, i) });
  if (workouts.length)
    await store.write([
      { table: "library", key: "Local", value: Object.fromEntries(workouts.map((w) => [w.id, w])) },
      { table: "library", key: "Domestique", value: { rows: [{ id: "Domestique:1" }] } },
    ]);
  return { store, record, storage: memoryStorage(values) };
}
const everything = async ({ store }) => {
  const tables = {};
  for (const table of ["rides", "logs", "library"])
    for (const key of await store.keys(table))
      tables[table + "/" + key] = await store.get(table, key);
  return tables;
};
/** A backup file with these lines after a valid header. */
const file = (lines, header = { aero: "backup", version: 1, created: "2026-12-21" }) =>
  new Blob([gzipSync([header, ...lines].map((l) => JSON.stringify(l) + "\n").join(""))]);
const restore = async (to, backup, options = { settings: true }) =>
  restoreBackup(to.store, to.storage, backup, await checkBackup(to.store, backup), options);

test("an older backup takes nothing out of the space game", async () => {
  const account = { email: "a@b.c", id: "A", on: true, edited: {}, last: 1 };
  const next = await phone(["a"], [], { ...settings, account });
  const backup = new Blob(await Array.fromAsync(createBackup(next.store, next.storage)));
  const since = { "part-plane-tanks": { at: START + 1, paid: { fuel: 0, alloy: 70, crystal: 70 } }, "stop-moon": { at: START + 2, alloy: 40 } };
  next.storage.setItem("aero:space", JSON.stringify({ ...settings.space, ...since }));
  await restore(next, backup);
  assert.deepEqual(JSON.parse(next.storage.getItem("aero:space")), { ...settings.space, ...since });
  // The account would take them from the rider's other devices, too.
  const { edited } = JSON.parse(next.storage.getItem("aero:account"));
  assert.deepEqual(Object.keys(edited).filter((key) => key.startsWith("space/")), []);
  // On a phone without the game, the backup brings it back.
  const { space, ...others } = settings;
  const fresh = await phone([], [], others);
  await restore(fresh, backup);
  assert.deepEqual(JSON.parse(fresh.storage.getItem("aero:space")), space);
});

describe("FIT", () => {
  test("has the desktop's bytes", () => {
    for (const [samples, expected] of vectors.rides)
      if (expected === null) assert.throws(() => fitBytes(samples), { name: "Refusal" });
      else assert.equal(toBase64(fitBytes(samples)), expected);
  });

  test("has the desktop's file names", () => {
    for (const [day, name, expected] of vectors.names) assert.equal(fitFilename(day, name), expected);
    assert.equal(fitFilename("", "Ride", "2026-01-02"), "2026-01-02_Ride.fit");
  });

  test("comes from the saved ride", async () => {
    const { record } = await phone(["a"]);
    const service = createService({}, { record });
    const data = await service.call("fit", { id: "a" });
    assert.equal(data.filename, "2026-12-01_Sweet_spot.fit");
    assert.equal(data.fit, toBase64(fitBytes(ride("a").samples)));
    await assert.rejects(service.call("fit", { id: "b" }), /Fit • Recording not found/);
  });
});

describe("handing a file to Android", () => {
  const native = () => {
    const calls = [];
    return { calls, write: async (o) => void calls.push(o) };
  };

  test("in pieces, in order", async () => {
    const data = new Uint8Array(1_500_000).map((_, i) => (i * 31) % 251);
    const files = native();
    await writeFile(files, "ride.fit", data);
    assert.ok(files.calls.length > 2);
    assert.deepEqual(files.calls.map((c) => c.first), files.calls.map((_, i) => i === 0));
    assert.ok(files.calls.every((c) => c.name === "ride.fit" && c.data.length < 1_000_000));
    assert.deepEqual(
      new Uint8Array(Buffer.concat(files.calls.map((c) => Buffer.from(c.data, "base64")))),
      data,
    );
  });

  test("as text, or empty", async () => {
    const files = native();
    await writeFile(files, "é.csv", "Größe,1\r\n");
    await writeFile(files, "empty.csv", "");
    assert.deepEqual(files.calls, [
      { name: "é.csv", data: Buffer.from("Größe,1\r\n").toString("base64"), first: true },
      { name: "empty.csv", data: "", first: true },
    ]);
  });

  test("stops when Android can't write", async () => {
    let cancelled = false;
    const endless = new ReadableStream({
      pull: (c) => c.enqueue(new Uint8Array(200_000)),
      cancel: () => void (cancelled = true),
    });
    const full = { write: () => Promise.reject(Error("full")) };
    await assert.rejects(writeFile(full, "a", endless), /full/);
    assert.ok(cancelled);
  });
});

describe("backup", () => {
  test("moves everything to a new phone", async () => {
    const old = await phone(["a", "b", "c"], [workout(1), workout(2, "Zwölf")]);
    await old.store.write([{ table: "rides", key: "pending", value: ride("x") }]);
    const progress = [];
    const backup = await collect(
      createBackup(old.store, old.storage, { onRide: (...n) => progress.push(n) }),
    );
    assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]]);

    const next = await phone([], [], { profile: { name: "Rider", ftp: 200, cueVolume: 30 } });
    const found = await checkBackup(next.store, backup);
    assert.deepEqual(
      { ...found, created: null },
      { created: null, rides: 3, newRides: ["a", "b", "c"], workouts: 2, newWorkouts: 2,
        settings: true, unreadable: 0 },
    );
    assert.deepEqual(await everything(next), {}, "checking changes nothing");
    await restoreBackup(next.store, next.storage, backup, found, { settings: true });

    const before = await everything(old);
    delete before["rides/pending"];
    delete before["library/Domestique"];
    assert.deepEqual(await everything(next), before);
    assert.deepEqual(await next.record({ action: "logs" }), await old.record({ action: "logs" }));
    assert.deepEqual(next.storage.values(), {
      ...settings,
      profile: { ...settings.profile, cueVolume: 30 },
    });
  });

  for (const [name, time] of [
    ["exact days", { dayMinutes: { 0: 180, 2: 60, 4: 60, 5: 45, 6: 240 } }],
    ["a weekly time", { rideDays: [0, 2, 4, 5, 6], weeklyHours: 9.5, longRideDays: [6, 0] }],
  ]) test("keeps a real training plan whole, with " + name, async () => {
    const levels = defaultProgressionLevels(250, 61.5, "experienced");
    const plan = generateTrainingPlan(
      { startDate: "2026-12-21", ...time, totalWeeks: 28,
        eventDate: "2027-06-01", disciplineId: "gran_fondo", includeRampTest: true, ftp: 250, weightKg: 61.5 },
      BUILTIN.map(buildWorkout),
      levels,
    );
    const { config, phases, dayMeta } = plan;
    assert.ok(Object.keys(dayMeta).length > 60);
    const values = JSON.parse(JSON.stringify({
      ...settings,
      plans: Object.fromEntries(Object.keys(dayMeta).map((day) => [day, "x"])),
      planMeta: { config, phases, dayMeta, createdAt: START },
      profile: { ...settings.profile, progressionLevels: levels, experience: "experienced", lthr: 169 },
    }));
    const old = await phone([], [], values);
    const next = await phone([], [], {});
    await restore(next, await collect(createBackup(old.store, old.storage)));
    assert.deepEqual(next.storage.values(), values);
  });

  test("leaves out API keys", async () => {
    const old = await phone(["a"]);
    for (const key of ["credentials", "providers", "intervals"])
      old.storage.setItem("aero:" + key, JSON.stringify("sample-key"));
    const backup = await collect(createBackup(old.store, old.storage));
    const text = gunzipSync(await backup.bytes()).toString();
    assert.match(text, /"Ada"/);
    assert.doesNotMatch(text, /sample-key/);
  });

  test("adds to a phone in use, and keeps what is there", async () => {
    const old = await phone(["a", "b"], [workout(1, "Old name"), workout(2)]);
    const backup = await collect(createBackup(old.store, old.storage));
    const now = await phone(["b", "c"], [workout(1, "New name"), workout(3)], {
      profile: { name: "Ada", ftp: 280 },
      plans: { "2027-01-01": "x" },
    });
    const uploaded = ride("b");
    uploaded.log.uploaded = true;
    await now.record({ action: "put", id: "b", data: uploaded });
    await now.store.write([{ table: "rides", key: "pending", value: ride("x") }]);
    const before = await everything(now);

    await restore(now, backup, { settings: false });
    const after = await everything(now);
    for (const key of Object.keys(before))
      if (key !== "library/Local") assert.deepEqual(after[key], before[key], key);
    assert.deepEqual(after["rides/a"], ride("a"));
    assert.deepEqual(
      Object.values(after["library/Local"]).map((w) => w.name).sort(),
      ["Mine", "Mine", "New name"],
    );
    assert.equal(now.storage.values().profile.ftp, 280);
    assert.deepEqual(now.storage.values().plans, { "2027-01-01": "x" });

    // The same backup again: nothing left to add.
    const found = await checkBackup(now.store, backup);
    assert.deepEqual([found.rides, found.newRides, found.newWorkouts], [2, [], 0]);
    await restore(now, backup, { settings: true });
    assert.deepEqual(await everything(now), after);
    assert.deepEqual(now.storage.values().plans, settings.plans);
  });

  test("brings back a deleted ride, and tells the account", async () => {
    const old = await phone(["a", "b"]);
    const backup = await collect(createBackup(old.store, old.storage));
    const account = { email: "a@example.com", id: "A", on: true, edited: {}, last: null };
    const now = await phone(["a", "b"], [], { account });
    await now.record({ action: "delete", id: "a" });
    assert.deepEqual(await now.store.get("library", "deletedRides"), ["a"]);
    await restore(now, backup, { settings: false });
    assert.deepEqual((await now.record({ action: "logs" })).map((log) => log.id), ["b", "a"]);
    assert.deepEqual(await now.store.get("library", "deletedRides"), []);
    // Only that one. A ride that the phone never had is new to the account anyway.
    assert.deepEqual(Object.keys(now.storage.values().account.edited), ["ride/a"]);
  });

  test("a deleted ride that is saved again isn't deleted anymore", async () => {
    const now = await phone(["a", "b"]);
    const ride = await now.record({ action: "get", id: "a" });
    for (const id of ["a", "b"]) await now.record({ action: "delete", id });
    await now.record({ action: "put", id: "a", data: ride });
    assert.deepEqual(await now.store.get("library", "deletedRides"), ["b"]);
    assert.deepEqual((await now.record({ action: "logs" })).map((log) => log.id), ["a"]);
  });

  test("a restore that fails changes nothing", async () => {
    const backup = await collect(
      createBackup((await phone(["a", "b", "c"], [workout(1)])).store, memoryStorage(settings)),
    );
    for (const failing of [1, 2, 3, 4]) {
      const next = await phone(["z"], [], {});
      const before = await everything(next);
      let writes = 0;
      const { write } = next.store;
      next.store.write = async (changes) => {
        if (writes++ === failing) throw Error("no space");
        return write(changes);
      };
      await assert.rejects(restore(next, backup), /no space/);
      assert.deepEqual(await everything(next), before, "write " + failing);
      assert.deepEqual(next.storage.values(), {});
    }
  });

  test("works after one that could not be undone", async () => {
    const old = await phone(["a", "b", "c"]);
    const backup = await collect(createBackup(old.store, old.storage));
    const next = await phone([], [], {});
    const { write } = next.store;
    let writes = 0;
    next.store.write = async (changes) => {
      if (writes++ > 1) throw Error("no space");
      return write(changes);
    };
    await assert.rejects(restore(next, backup), /no space/);
    assert.deepEqual(await next.store.keys("rides"), ["a"]);
    next.store.write = write;
    assert.equal((await checkBackup(next.store, backup)).newRides.length, 3);
    await restore(next, backup);
    assert.equal((await next.record({ action: "logs" })).length, 3);
    assert.deepEqual(await next.store.keys("rides"), ["a", "b", "c"]);
  });

  test("cancelling changes nothing", async () => {
    const old = await phone(["a", "b", "c"]);
    const backup = await collect(createBackup(old.store, old.storage));
    const next = await phone([], [], {});
    const cancel = new AbortController();
    const onRide = (done) => done === 2 && cancel.abort();
    await assert.rejects(
      restore(next, backup, { settings: true, signal: cancel.signal, onRide }),
      { name: "AbortError" },
    );
    assert.deepEqual(await everything(next), {});
    await assert.rejects(
      collect(createBackup(old.store, old.storage, { signal: AbortSignal.abort() })),
      { name: "AbortError" },
    );
  });

  test("the next start settles a restore that Android ended", async () => {
    // Ended after two rides: they go.
    const cut = await phone(["z"], [], {});
    const before = await everything(cut);
    await cut.store.write([
      { table: "library", key: "restore", value: { rides: ["a", "b", "c"] } },
      { table: "rides", key: "a", value: ride("a") },
      { table: "rides", key: "b", value: ride("b") },
    ]);
    await settleRestore(cut.store, cut.storage);
    assert.deepEqual(await everything(cut), before);
    // Ended after the last write: the settings follow.
    const done = await phone(["a"], [], {});
    await done.store.write([
      { table: "library", key: "restore", value: { settings: { favorites: ["w"] } } },
    ]);
    await settleRestore(done.store, done.storage);
    assert.deepEqual(done.storage.values(), { favorites: ["w"] });
    assert.deepEqual(Object.keys(await everything(done)), ["rides/a", "logs/a"]);
  });
});

describe("a file from outside", () => {
  const refused = async (blob, message = /isn't an Aero backup/) => {
    const { store } = await phone([]);
    await assert.rejects(checkBackup(store, blob), { name: "Refusal", message });
    assert.deepEqual(await everything({ store }), {});
  };

  test("must be a complete Aero backup", async () => {
    const { store, storage } = await phone(["a"]);
    const good = await (await collect(createBackup(store, storage))).bytes();
    await refused(new Blob([]));
    await refused(new Blob(["a photo"]));
    await refused(new Blob([gzipSync("not JSON\n")]));
    await refused(new Blob([gzipSync("")]));
    await refused(new Blob([good.subarray(0, good.length - 20)]));
    await refused(new Blob([good, "more"]));
    const flipped = good.slice();
    flipped[good.length >> 1] ^= 0x10;
    await refused(new Blob([flipped]));
    await refused(file([], { hello: 1 }));
    await refused(file([], null));
    await refused(file([], { aero: "backup", version: 2 }), /newer version of Aero/);
  });

  test("damaged rides and workouts are left out", async () => {
    const change = (edit) => {
      const entry = { id: "a", updated: 1, data: ride("a") };
      edit(entry, entry.data);
      return { ride: entry };
    };
    const bad = [
      change((r) => (r.id = "pending")),
      change((r) => (r.id = "../a")),
      change((r) => (r.id = "b")),
      change((r) => (r.updated = "now")),
      change((r) => (r.data = null)),
      change((_, d) => (d.samples = [])),
      change((_, d) => (d.samples = { length: 1 })),
      change((_, d) => (d.samples[3] = [1, 2])),
      change((_, d) => (d.samples[3][1] = "200")),
      change((_, d) => (d.samples[3][0] = 9e15)),
      change((_, d) => (d.samples[3][7] = "x")),
      change((_, d) => delete d.log),
      change((_, d) => (d.log.start = null)),
      change((_, d) => (d.log.dateLabel = "<b>")),
      change((_, d) => (d.log.name = { a: 1 })),
      change((_, d) => (d.log.seconds = "60")),
      { workout: { ...workout(1), id: "Domestique:1" } },
      { workout: { ...workout(1), blocks: [] } },
      { workout: { ...workout(1), blocks: [["a", 60, 5000, null]] } },
      { workout: { ...workout(1), blocks: [["a", 60, -5, null]] } },
      { workout: { ...workout(1), blocks: Array(100).fill(["a", 43200, 50, null]) } },
      { workout: { ...workout(1), name: null } },
    ];
    const next = await phone([], [], {});
    const good = change((r, d) => {
      r.id = d.log.id = "good";
      d.log.tss = "9";
      d.log.extra = { nested: true };
      d.log.note = "kept";
      d.secret = "x";
    });
    const backup = file([...bad, good, good, { later: "a new kind of line" }]);
    const found = await checkBackup(next.store, backup);
    assert.deepEqual([found.unreadable, found.rides, found.newRides], [bad.length, 1, ["good"]]);
    await restore(next, backup);
    const tables = await everything(next);
    assert.deepEqual(Object.keys(tables), ["rides/good", "logs/good", "library/Local"]);
    const { log, ...rest } = tables["rides/good"];
    assert.deepEqual(Object.keys(rest), ["samples", "workout"]);
    assert.deepEqual([log.tss, log.extra, log.note], [undefined, undefined, "kept"]);
  });

  test("settings that a screen can't show are left out", async () => {
    const next = await phone([], [], { profile: { name: "Ada", ftp: 250 } });
    const hostile = JSON.parse(`{
      "profile": { "__proto__": { "ftp": 1 }, "name": 5, "ftp": 1e999, "weightKg": null,
        "maxHr": 190, "progressionLevels": { "1": "high" }, "extra": [1], "later": 7 },
      "favorites": "all", "plans": { "someday": "w" },
      "planMeta": { "config": { "restDays": "x", "totalWeeks": 1e9, "weeklyHours": 6 },
        "phases": { "base": 3 }, "dayMeta": {} },
      "ftpRescueBanner": { "summary": {} }, "route": [1], "credentials": "x",
      "controls": { "workoutMap": { "a": "constructor", "b": "right", "zz": "left" }, "combo": "F1" }
    }`);
    await restore(next, file([{ settings: hostile }]));
    assert.deepEqual(next.storage.values(), {
      profile: { name: "Ada", ftp: 250, maxHr: 190, later: 7 },
      planMeta: { phases: { base: 3 }, dayMeta: {}, config: { weeklyHours: 6 } },
      controls: { workoutMap: { ...controlDefaults.workoutMap, b: "right" } },
    });
  });
});
