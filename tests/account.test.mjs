// The apps' side of the account, without a server. server/tests has the sync itself,
// and both apps against the real server.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, describe, test } from "node:test";
import { gzipSync } from "node:zlib";
import { createAccountService, phoneName } from "../mobile/account.ts";
import { restoreBackup, checkBackup, createBackup } from "../mobile/backup.ts";
import { noteItems, readAccount, saveSettings } from "../shared/account.ts";
import { readItem } from "../shared/checks.ts";
import { keyPages } from "../shared/keys.ts";
import { generateTrainingPlan, mergeSchedule } from "../planner.mjs";
import { BUILTIN } from "../builtin.mjs";
import { planSports } from "../sports.mjs";
import { workout as buildWorkout } from "../training.mjs";
import { memoryStore } from "./memory-store.mjs";

const kept = new Map();
globalThis.window = {};
globalThis.localStorage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => void kept.set(key, value),
};
const { createAccount } = await import("../account.mjs");
const { noteWorkouts, onEdit, put, reload, save, setting } = await import("../saved.mjs");
const on = { email: "rider@example.com", id: "A", on: true, edited: {}, last: null };
const edited = () => Object.keys(readAccount(localStorage).edited).sort();
const ID = "Local:" + "a".repeat(32);
const row = { id: ID, source: "Local", name: "Own", description: "", blocks: [["Steady", 600, 80, null]] };
const START = 1782000000000;
const log = { id: "r1", name: "Ride", dateLabel: "2026-06-21", start: START, seconds: 2 };
const samples = [[START, 200, 140, 90], [START + 1000, 201, 141, 90]];

beforeEach(() => {
  kept.clear();
  reload();
});

describe("Notes for the account", () => {
  test("a setting and its note are saved together", () => {
    kept.set("aero:profile", JSON.stringify(setting("profile"))); // As useSaved() does.
    put({ account: on });
    let calls = 0;
    const stop = onEdit(() => calls++);
    save({ profile: { ...setting("profile"), ftp: 240, saved: true } });
    assert.deepEqual(edited(), ["profile/ftp"]);
    save({ profile: { ...setting("profile"), smoothing: 5 } }); // Stays on the device.
    assert.deepEqual(edited(), ["profile/ftp"]);
    assert.equal(calls, 1);
    assert.equal(JSON.parse(kept.get("aero:profile")).smoothing, 5);
    save({ favorites: ["a"] });
    save({ favorites: [] });
    assert.deepEqual(edited(), ["favorite/a", "profile/ftp"]);
    stop();
  });
  test("what comes from the account isn't noted, and nothing is without one", () => {
    save({ favorites: ["a"] });
    assert.equal(readAccount(localStorage), null);
    put({ account: { ...on, on: false } });
    save({ favorites: ["b"] });
    assert.deepEqual(edited(), []);
    put({ account: on });
    put({ favorites: ["c"] });
    assert.deepEqual(setting("favorites"), ["c"]);
    assert.deepEqual(edited(), []);
  });
  test("values stay the same objects unless they change", () => {
    put({ plans: { "2026-06-21": "a" } });
    const before = setting("plans");
    put({ plans: { "2026-06-21": "a" } });
    assert.equal(setting("plans"), before);
  });
  test("workouts that come and go are noted, however they do", () => {
    put({ account: on });
    noteWorkouts([row], [{ ...row, id: "Local:b" }]);
    assert.deepEqual(edited(), ["workout/" + ID, "workout/Local:b"]);
  });
  test("a note keeps the time of the last change", () => {
    kept.set("aero:account", JSON.stringify(on));
    saveSettings(localStorage, { favorites: ["a"] }, 5);
    saveSettings(localStorage, { favorites: [] }, 9);
    noteItems(localStorage, ["ride/x"], 11);
    assert.deepEqual(readAccount(localStorage).edited, { "favorite/a": 9, "ride/x": 11 });
  });
  test("a restored backup counts as the rider's change", async () => {
    const [from, to] = [memoryStore(), memoryStore()];
    await from.write([{ table: "library", key: "Local", value: { [ID]: row } }]);
    kept.set("aero:profile", JSON.stringify({ name: "Ada", ftp: 230, saved: true }));
    const chunks = [];
    for await (const chunk of createBackup(from, localStorage)) chunks.push(chunk);
    const file = new Blob(chunks);
    kept.set("aero:profile", JSON.stringify({ name: "Ada", ftp: 250, saved: true }));
    kept.set("aero:account", JSON.stringify(on));
    const found = await checkBackup(to, file);
    await restoreBackup(to, localStorage, file, found, { settings: true });
    assert.deepEqual(edited(), ["profile/ftp", "workout/" + ID]);
  });
});

describe("Items from the account", () => {
  test("a training plan passes the checks unchanged", async () => {
    const { toItems } = await import("../shared/account.ts");
    const preview = generateTrainingPlan(
      { startDate: "2026-06-22", rideDays: [2, 4, 6], weeklyHours: 6, longRideDays: [6], totalWeeks: 12,
        eventDate: "2026-09-12", disciplineId: "gran_fondo", includeRampTest: true, ftp: 250, weightKg: 70.5,
        runDays: [2, 0], runHours: 2, swimDays: [5], swimHours: 1 },
      BUILTIN.map(buildWorkout),
    );
    const sessions = planSports(preview, { history: {} });
    assert.ok(Object.keys(sessions).length > 30);
    const { next, dayMeta } = mergeSchedule({}, preview, true, null);
    const { config, phases, createdAt } = preview;
    const local = {
      profile: { name: "Ada", ftp: 250, saved: true, weightKg: 70.5, progressionLevels: { threshold: 4.5 }, levelsFtp: 250, levelRules: 2, notPlanned: "icu-i77 icu-i78", imperial: false, experience: "beginner", fullCatalog: true, runPace: 285.43, runRace: "half", swimPace: 105, sport: "run", sendPlan: true },
      sessions,
      favorites: ["w-ss-60"], plans: next, planMeta: { config, phases, dayMeta, createdAt }, workouts: { [ID]: row }, rides: { r1: log },
    };
    const items = Object.entries(toItems(JSON.parse(JSON.stringify(local))));
    assert.ok(items.length > 20);
    for (const [key, value] of items) assert.deepEqual(readItem(key, value), value, key);
    // One for a run, without any ride
    const race = generateTrainingPlan(
      { startDate: "2026-06-22", dayMinutes: {}, totalWeeks: 10, disciplineId: "run_10k", runDays: [2, 4, 6, 0], longRunDay: 0 },
      BUILTIN.map(buildWorkout),
    );
    const plan = JSON.parse(JSON.stringify({ config: race.config, phases: race.phases }));
    assert.equal(plan.config.runLevel, 0);
    assert.deepEqual(readItem("plan/current", plan), plan);
  });
  test("a race that this version doesn't know leaves the pace", () => {
    assert.deepEqual(readItem("profile/runPace", { runPace: 285, runRace: "mile" }), { runPace: 285 });
  });
  test("what a screen can't show is left out", () => {
    for (const [key, value] of [
      ["profile/ftp", { ftp: "high" }],
      ["profile/ftp", null],
      ["favorite/a", "yes"],
      ["plan/current", { config: 5 }],
      ["plan/current", 5],
      ["day/2026-06-21", { workout: 5 }],
      ["day/tomorrow", { workout: "a" }],
      ["day/2026-06-21", { workout: "a", meta: { id: {} }, plan: 1 }],
      ["workout/" + ID, { ...row, blocks: [["Steady", 600, 9000, null]] }],
      ["workout/Local:other", row],
      ["ride/r1", { ...log, start: "yesterday" }],
      ["ride/other", log],
      ["ride/pending", { ...log, id: "pending" }],
      ["ride/custom", { ...log, id: "custom" }],
      ["session/a.run.b", { day: "2026-06-21", workout: "run.easy.30" }],
      ["session/a.run.b", { day: "someday", workout: "run.easy.30", plan: START }],
      ["session/a.run.b", { day: "2026-06-21", workout: "bike.easy.30", plan: START }],
      ["session/a.run.b", { day: "2026-06-21", workout: "run.easy.30", plan: START, by: ["i1"] }],
      ["session/a.run.b", { day: "2026-06-21", workout: "run.easy.30", plan: START, part: "all" }],
      ["session/a b", { day: "2026-06-21", workout: "run.easy.30", plan: START }],
      ["shoes/1", { size: 44 }],
    ])
      assert.equal(readItem(key, value), value === null ? null : undefined, key);
  });
});

function phone(answer) {
  const store = memoryStore();
  const keys = new Map();
  const sent = [];
  const call = createAccountService({
    store,
    name: "Pixel 9",
    now: () => START,
    http: async (request) => {
      sent.push(request);
      return answer(request);
    },
    vault: {
      get: async ({ name }) => ({ value: keys.get(name) ?? null }),
      set: async ({ name, value }) => void keys.set(name, value),
      clear: async ({ name }) => void keys.delete(name),
    },
  });
  const signIn = (keep = null) =>
    call({ action: "sign-in", keep, server: "https://aero.example", email: "rider@example.com", password: "correct horse" });
  return { store, keys, sent, call, signIn };
}
const ok = (data = {}) => ({ status: 200, data });

describe("The phone's service", () => {
  test("the key goes to the vault and to that server only", async () => {
    const { call, keys, sent, signIn } = phone(() => ok({ key: "KEY", device: "1", account: "A" }));
    assert.deepEqual(await call({ action: "status" }), { email: null, account: null });
    assert.deepEqual(await signIn(), { email: "rider@example.com", account: "A" });
    assert.deepEqual([...keys.keys()], ["account"]);
    assert.ok(!keys.get("account").includes("horse"));
    assert.deepEqual(await call({ action: "status" }), { email: "rider@example.com", account: "A" });
    await call({ action: "overview" });
    assert.equal(sent[0].headers.Authorization, undefined);
    assert.deepEqual(sent[0].data.device, { name: "Pixel 9", platform: "android" });
    assert.equal(sent[1].url, "https://aero.example/v1/account");
    assert.equal(sent[1].headers.Authorization, "Bearer KEY");
    assert.ok(sent.every((request) => request.disableRedirects));
  });
  test("a server without encryption is refused", async () => {
    const { call, sent } = phone(() => ok());
    for (const server of ["http://aero.example", "https://a@b.example", "https://aero.example/x?", "aero"])
      for (const action of ["sign-in", "create", "recover", "code"])
        await assert.rejects(call({ action, server, email: "a", password: "b" }), /Unknown server/);
    assert.equal(sent.length, 0);
  });
  test("a ride deleted on another device goes, and can come back", async () => {
    const recording = gzipSync(JSON.stringify({ samples, workout: null }));
    const { call, store, signIn } = phone((request) =>
      request.url.endsWith("/v1/recordings/r1")
        ? ok(recording.toString("base64"))
        : ok({ key: "KEY", account: "A" }),
    );
    await signIn();
    await store.write([
      { table: "rides", key: "r1", value: { samples, workout: null, log } },
      { table: "logs", key: "r1", value: { updated: 7, log } },
    ]);
    await call({ action: "apply", rides: { r1: null } });
    assert.deepEqual((await call({ action: "local" })).rides, {});
    assert.equal(await store.get("rides", "r1"), undefined);
    // A sync with the computer must not copy it back.
    assert.deepEqual(await store.get("library", "deletedRides"), ["r1"]);
    assert.deepEqual(await call({ action: "add", id: "r1", log }), { added: true });
    assert.deepEqual(await store.get("library", "deletedRides"), []);
  });
  test("what is known stays only for the same account", async () => {
    let account = "A";
    const { call, signIn } = phone(() => ok({ key: "KEY", account }));
    const known = async () => (await call({ action: "local" })).state?.version;
    await signIn();
    await call({ action: "apply", state: { version: 3, known: {} } });
    await signIn("A");
    assert.equal(await known(), 3);
    // The old account was deleted, and this one has the same address.
    account = "B";
    await signIn("A");
    assert.equal(await known(), undefined);
  });
  test("errors have no secrets, and only a refused key is forgotten", async () => {
    let reply = () => ok({ key: "KEY" });
    const { call, keys, signIn } = phone((request) => reply(request));
    await signIn();
    reply = () => Promise.reject(Error("GET https://aero.example Bearer KEY"));
    await assert.rejects(call({ action: "overview" }), { message: "Can’t reach the account. Check the internet connection." });
    reply = () => ({ status: 502, data: "<html>Bad gateway" });
    await assert.rejects(call({ action: "overview" }), { message: "The account isn’t available. Try again later." });
    assert.equal(keys.size, 1);
    reply = () => ({ status: 401, data: { error: "Sign in again" } });
    await assert.rejects(call({ action: "sync", since: 0, changes: [] }), { message: "Sign in again" });
    assert.equal(keys.size, 0);
  });
  test("signing out works without a connection and forgets what is known", async () => {
    let reply = () => ok({ key: "KEY" });
    const { call, keys, store, signIn } = phone(() => reply());
    await signIn();
    await call({ action: "apply", state: { version: 3, known: {} } });
    reply = () => Promise.reject(Error("offline"));
    await call({ action: "sign-out" });
    assert.equal(keys.size, 0);
    assert.equal((await call({ action: "local" })).state, null);
    assert.equal(await store.get("library", "account"), undefined);
  });
  test("only what changed is written", async () => {
    const { call, store } = phone(() => ok());
    const other = { ...row, id: "Local:" + "b".repeat(32) };
    await store.write([
      { table: "library", key: "Local", value: { [ID]: row } },
      { table: "rides", key: "r1", value: { samples, workout: null, log } },
      { table: "logs", key: "r1", value: { updated: 7, log } },
    ]);
    await call({
      action: "apply",
      workouts: { [ID]: null, [other.id]: other },
      rides: { r1: { ...log, uploaded: true }, gone: { ...log, id: "gone" } },
      state: { version: 1, known: {} },
    });
    const { workouts, rides, state } = await call({ action: "local" });
    assert.deepEqual(Object.keys(workouts), [other.id]);
    assert.deepEqual(rides, { r1: { ...log, uploaded: true } });
    assert.equal(state.version, 1);
    assert.deepEqual(await store.get("rides", "r1"), { samples, workout: null, log: { ...log, uploaded: true } });
  });
  test("a recording is a file, and one that can't be read is left out", async () => {
    const zip = (value) => ok(gzipSync(JSON.stringify(value)).toString("base64").replace(/.{76}/g, "$&\n"));
    let reply = () => ok({ key: "KEY" });
    const { call, sent, store, signIn } = phone(() => reply());
    await signIn();
    reply = () => zip({ samples, workout: null });
    assert.deepEqual(await call({ action: "add", id: "r1", log }), { added: true });
    assert.deepEqual((await store.get("rides", "r1")).samples, samples);
    for (const bad of [zip({ samples: [] }), zip(5), ok("not gzip"), ok(""), { status: 404, data: { error: "x" } }]) {
      reply = () => bad;
      assert.deepEqual(await call({ action: "add", id: "r2", log: { ...log, id: "r2" } }), { added: false });
    }
    assert.deepEqual(await store.keys("logs"), ["r1"]);
    reply = () => ({ status: 500, data: { error: "Something went wrong" } });
    await assert.rejects(call({ action: "add", id: "r2", log }), /Something went wrong/);
    reply = () => ok();
    await call({ action: "send", id: "r1" });
    const { method, dataType, headers, url } = sent.at(-1);
    assert.deepEqual([method, dataType, headers["Content-Type"]], ["PUT", "file", "application/gzip"]);
    assert.equal(url, "https://aero.example/v1/recordings/r1");
  });
  test("the phone's name is its model", () => {
    const agent = (system) => `Mozilla/5.0 (Linux; ${system}) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36`;
    assert.equal(phoneName(agent("Android 16; Pixel 9 Pro Build/BP2A.250605; wv")), "Pixel 9 Pro");
    assert.equal(phoneName(agent("Android 14; SM-S911B; wv")), "SM-S911B");
    assert.equal(phoneName(agent("Android 10; K")), "Phone");
    assert.equal(phoneName("Mozilla/5.0 (X11; Linux x86_64)"), "Phone");
  });
});

/** The account with a service that answers from memory. */
function device(handlers = {}) {
  const calls = [];
  const state = { signedIn: "", rides: {}, workouts: {}, known: null };
  const account = createAccount({
    now: () => 1000,
    call: async ({ action, ...body }) => {
      calls.push(action);
      if (handlers[action]) return handlers[action](body, state);
      if (action === "status") return { email: state.signedIn || null, account: state.signedIn ? "A" : null };
      if (action === "create" || action === "sign-in") {
        state.signedIn = body.email;
        return { email: body.email, account: "A" };
      }
      if (action === "sign-out") state.signedIn = "";
      if (action === "local") return { rides: state.rides, workouts: state.workouts, state: state.known };
      if (action === "apply") state.known = body.state ?? state.known;
      if (action === "sync")
        return { version: 0, changes: [], more: false, refused: [] };
      return {};
    },
  });
  return { account, calls, state };
}
const form = { way: "in", email: "Rider@Example.com ", password: "correct horse" };

test("only a new account hears that the rider agreed to the terms", async () => {
  const sent = [];
  const { account } = device({
    create: (body) => (sent.push(body), { account: "A" }),
    "sign-in": (body) => (sent.push(body), { account: "A" }),
  });
  await account.signIn({ ...form, way: "new", code: "1234 5678", agreed: true });
  await account.signIn({ ...form, agreed: false });
  assert.deepEqual(sent.map((body) => body.agreed), [true, undefined]);
});
test("the page for Health Connect leads to the same privacy policy as the app", async () => {
  const text = await readFile(new URL("../public/privacypolicy.html", import.meta.url), "utf8");
  assert.equal(/href="([^"]+)"/.exec(text)?.[1], keyPages.Privacy);
});

describe("When the account syncs", () => {
  test("not without an account, and one sync at a time", async () => {
    const { account, calls } = device();
    await account.sync();
    assert.deepEqual(calls, []);
    await account.signIn(form);
    assert.equal(account.sync(), account.sync());
    await account.sync();
    assert.equal(calls.filter((c) => c === "sync").length, 1);
    assert.deepEqual(setting("account"), { email: "rider@example.com", id: "A", on: true, edited: {}, last: 1000 });
    assert.equal(account.info().loaded, true);
  });
  test("a ride stops a sync before it changes anything", async () => {
    let started;
    const { account, calls } = device({
      sync: async () => {
        account.pause(true);
        started = true;
        return { version: 1, changes: [{ kind: "profile", id: "ftp", value: { ftp: 300 }, version: 1 }], more: false, refused: [] };
      },
    });
    await account.signIn(form);
    await account.sync();
    assert.ok(started);
    assert.equal(setting("profile").ftp, 200);
    assert.ok(!calls.includes("apply"));
    assert.equal(account.info().problem, "");
    const before = calls.length;
    await account.sync();
    assert.equal(calls.length, before);
  });
  test("signing out in the middle of a sync leaves nothing behind", async () => {
    let out;
    const { account, state } = device({
      sync: async () => {
        out ??= account.signOut();
        return { version: 1, changes: [{ kind: "profile", id: "ftp", value: { ftp: 300 }, version: 1 }], more: false, refused: [] };
      },
    });
    await account.signIn(form);
    await account.sync();
    await out;
    assert.equal(setting("profile").ftp, 200);
    assert.equal(state.known, null);
    assert.deepEqual(setting("account"), { email: "rider@example.com", id: "A", on: false, edited: {}, last: null });
  });
  test("a problem is shown until a sync works", async () => {
    let fail = true;
    const { account } = device({
      sync: async () => {
        if (fail) throw Error("Account • Can’t reach the account.");
        return { version: 0, changes: [], more: false, refused: [] };
      },
    });
    await account.signIn(form);
    await account.sync();
    assert.equal(account.info().problem, "Can’t reach the account.");
    assert.equal(account.info().loaded, false);
    fail = false;
    await account.sync();
    assert.equal(account.info().problem, "");
  });
  test("a ride that can't be read is asked for once", async () => {
    const { account, calls } = device({
      sync: async () => ({ version: 1, changes: [{ kind: "ride", id: "r1", value: log, version: 1 }], more: false, refused: [] }),
      add: async () => ({ added: false }),
    });
    await account.signIn(form);
    await account.sync();
    await account.sync();
    assert.equal(calls.filter((c) => c === "add").length, 1);
  });
  test("a change that the server refuses doesn't repeat the sync at once", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { account, calls } = device({
      sync: async ({ changes }) => ({
        version: 0, changes: [], more: false,
        refused: changes.map(({ kind, id }) => ({ kind, id, reason: "value" })),
      }),
    });
    await account.signIn(form);
    save({ favorites: ["x"] });
    await account.sync();
    await account.sync();
    const count = () => calls.filter((c) => c === "sync").length;
    const before = count();
    t.mock.timers.tick(60000);
    await account.info();
    assert.equal(count(), before);
    assert.deepEqual(edited(), ["favorite/x"]);
  });
  test("a restart finds the account, also when only its key is left", async () => {
    const { account, state } = device();
    state.signedIn = "rider@example.com";
    await account.start();
    assert.equal(account.info().on, true);
    assert.equal(setting("account").on, true);
    // The settings can be there without the key, after a move to a new phone.
    state.signedIn = "";
    await account.start();
    const { on, again, email } = account.info();
    assert.deepEqual([on, again, email], [false, true, "rider@example.com"]);
  });
});
