// The apps' own code against this server: the settings, the account and the services of
// a phone and a computer, each in a process of its own (tests/account-device.mjs).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Aero, PASSWORD, plan, start } from "./aero.ts";

const PYTHON = process.env.PYTHON ?? "python3";
const script = fileURLToPath(new URL("../../tests/account-device.mjs", import.meta.url));
let aero: Aero;
const folders: string[] = [];
const running: { stop: () => Promise<unknown> }[] = [];

// One server for each test: it counts how often a device signs in.
beforeEach(async () => {
  aero = await start({ now: Date.now });
});
afterEach(async () => {
  for (const { stop } of running.splice(0)) await stop();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
  await aero.stop();
});

function device(kind: "phone" | "computer", folder = mkdtempSync(join(tmpdir(), "aero-"))) {
  if (!folders.includes(folder)) folders.push(folder);
  const process_ = spawn(process.execPath, [script, kind, aero.base, folder, PYTHON], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const answers = createInterface({ input: process_.stdout })[Symbol.asyncIterator]();
  const self = {
    folder,
    async run(op: string, body: object = {}): Promise<any> {
      process_.stdin.write(JSON.stringify({ op, ...body }) + "\n");
      const { value, error } = JSON.parse((await answers.next()).value!);
      if (error) throw Error(error);
      return value;
    },
    /** Without a problem. */
    async sync() {
      await self.run("sync");
      const { problem, on } = await self.run("info");
      assert.deepEqual({ problem, on }, { problem: "", on: true });
    },
    stop: () =>
      new Promise((resolve) => {
        if (process_.exitCode !== null) return resolve(0);
        process_.on("exit", resolve);
        process_.stdin.end();
      }),
  };
  running.push(self);
  return self;
}
const signIn = (email: string) => ({ email, password: PASSWORD });
/** The code in the last email. */
const mailed = (to: string) => {
  assert.equal(aero.sent.at(-1)!.to, to);
  return /^\d{4} \d{4}$/m.exec(aero.sent.at(-1)!.text)![0];
};
async function create(one: { run: (op: string, body?: object) => Promise<any> }, email: string) {
  await one.run("sendCode", { way: "new", email });
  await one.run("signIn", { ...signIn(email), way: "new", code: mailed(email), agreed: true });
  const { rows } = await aero.db.query("SELECT agreed_at FROM accounts WHERE email = lower($1)", [email]);
  assert.ok(rows[0].agreed_at, "The app passes on that the rider agreed");
}
test("both apps report an error, also without an account", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const fault = { version: "0.5.8", app: "phone", system: "Linux", kind: "Error", text: "", place: [`${kind} a.js:1:2`] };
    await device(kind).run("report", { fault });
    const { rows } = await aero.db.query("SELECT times FROM faults WHERE place = $1", [fault.place]);
    assert.equal(rows[0].times, 1);
    await assert.rejects(device(kind).run("report", { fault: { ...fault, kind: "a b" } }), /Unreadable request$/);
  }
});

const START = 1782000000000;
const ride = (id: string, seconds = 600) => ({
  samples: Array.from({ length: seconds }, (_, s) => [START + s * 1000, 200, 140, 90, 30.5, null, null]),
  workout: { id: "w-ss-60", name: "Söt Spot 🚴" },
  log: { id, name: "Söt Spot 🚴", dateLabel: "2026-06-21", start: START, seconds, tss: 55.5, rpe: 6 },
});
const course = (watts: number) => ({
  name: `Steady ${watts}.erg`,
  text: `[COURSE HEADER]\nMINUTES WATTS\n[END COURSE HEADER]\n[COURSE DATA]\n0 ${watts}\n30 ${watts}\n[END COURSE DATA]\n`,
});

test("a phone and a computer have the same rides, plan, workouts and profile", async () => {
  const phone = device("phone");
  await phone.run("profile", { changes: { name: "Ada", ftp: 251, saved: true, audioCues: false } });
  await phone.run("ride", { ride: ride("on-the-phone") });
  await phone.run("ride", { ride: ride("a-second-on-the-phone", 1) });
  const [workout] = await phone.run("import", { files: [course(150)] });
  await phone.run("save", { changes: { favorites: ["w-ss-60"], ...plan(5, "2026-06-01", { "2026-06-22": "w-ss-60" }) } });
  await create(phone, "both@example.com");
  assert.equal((await phone.run("info")).problem, "");

  const computer = device("computer");
  await computer.run("ride", { ride: ride("on-the-computer") });
  await computer.run("ride", { ride: ride("a-second-on-the-computer", 1) });
  await computer.run("signIn", signIn(" Both@Example.com "));
  const info = await computer.run("info");
  assert.deepEqual([info.on, info.email, info.loaded, info.problem], [true, "both@example.com", true, ""]);
  const there = await computer.run("settings");
  assert.equal(there.profile.name, "Ada");
  assert.equal(there.profile.ftp, 251);
  assert.equal(there.profile.audioCues, true, "sounds stay on the device");
  assert.deepEqual(there.favorites, ["w-ss-60"]);
  assert.deepEqual(there.plans, { "2026-06-22": "w-ss-60" });
  assert.equal(there.planMeta.dayMeta["2026-06-22"].phase, "Base");
  assert.deepEqual((await computer.run("workouts")).map((row: any) => row.id), [workout]);
  assert.deepEqual(await computer.run("recording", { id: "on-the-phone" }), ride("on-the-phone"));
  assert.deepEqual(await computer.run("recording", { id: "a-second-on-the-phone" }), ride("a-second-on-the-phone", 1));

  await phone.sync();
  const { log, samples } = await phone.run("recording", { id: "on-the-computer" });
  assert.equal(samples.length, 600);
  assert.equal(log.name, "Söt Spot 🚴");
  const all = await phone.run("logs");
  assert.equal(all.length, 4);
  assert.equal(all.find((l: any) => l.id === "a-second-on-the-computer").seconds, 1);

  // Where the FIT file is stays on the computer.
  assert.ok(!("fitFile" in log));

  // Changes go both ways.
  await computer.run("profile", { changes: { weightKg: 70.2 } });
  await phone.run("profile", { changes: { ftp: 260 } });
  await computer.run("import", { remove: workout });
  await computer.sync();
  await phone.sync();
  await computer.sync();
  for (const one of [phone, computer]) {
    const { profile, account } = await one.run("settings");
    assert.deepEqual([profile.ftp, profile.weightKg], [260, 70.2]);
    assert.deepEqual(account.edited, {});
    assert.deepEqual(await one.run("workouts"), []);
  }
  // And back again: the account knows it as removed.
  await phone.run("import", { files: [course(150)] });
  await phone.sync();
  await computer.sync();
  assert.deepEqual((await computer.run("workouts")).map((row: any) => row.id), [workout]);

  const { devices } = await phone.run("overview");
  assert.deepEqual(devices.map((d: any) => [d.platform, d.here]).sort(), [["android", true], ["desktop", false]]);
  assert.ok(devices.some((d: any) => d.name === "Pixel"));
  assert.deepEqual(aero.errors, []);
});

test("a workout that a rider made is on every device, and so is each change", async () => {
  // As custom.mjs saves them: the same workout, and the time of its version.
  const version = (n: number, name: string) => ({
    id: "Local:ae00" + "4d".repeat(10) + "6b0a000" + n,
    source: "Local",
    name,
    description: "",
    blocks: [["Warm-up", 150, 46.25, null], ["VO₂ max 1", 180, 115, "95-100"], ["Recovery", 180, 50, null]],
  });
  const [first, second, third] = ["Bridge repeats", "Bridge repeats, longer", "Höhenmeter 🚴"].map((name, i) => version(i, name));
  const phone = device("phone");
  await create(phone, "maker@example.com");
  await phone.run("import", { save: first });
  await phone.run("save", { changes: { plans: { "2026-06-22": first!.id }, favorites: [first!.id] } });
  await phone.sync();

  const computer = device("computer");
  await computer.run("signIn", signIn("maker@example.com"));
  assert.deepEqual(await computer.run("workouts"), [first]);

  // Changed on the computer, with the day that it's planned for.
  await computer.run("import", { save: second, remove: [first!.id] });
  await computer.run("save", { changes: { plans: { "2026-06-22": second!.id }, favorites: [second!.id] } });
  await computer.sync();
  await phone.sync();
  assert.deepEqual(await phone.run("workouts"), [second]);
  const { plans, favorites } = await phone.run("settings");
  assert.deepEqual([plans, favorites], [{ "2026-06-22": second!.id }, [second!.id]]);

  // And on the phone. A new device has the last version only.
  await phone.run("import", { save: third, remove: [second!.id] });
  await phone.sync();
  const tablet = device("phone");
  await tablet.run("signIn", signIn("maker@example.com"));
  await computer.sync();
  for (const one of [phone, computer, tablet]) assert.deepEqual(await one.run("workouts"), [third]);
  assert.deepEqual(aero.errors, []);
});

test("a ride that is uploaded later is marked on every device", async () => {
  const phone = device("phone");
  await phone.run("ride", { ride: ride("later") });
  await create(phone, "later@example.com");
  const computer = device("computer");
  await computer.run("signIn", signIn("later@example.com"));
  const data = await computer.run("recording", { id: "later" });
  await computer.run("ride", { ride: { ...data, log: { ...data.log, uploaded: true } } });
  await computer.sync();
  await phone.sync();
  assert.equal((await phone.run("recording", { id: "later" })).log.uploaded, true);
  assert.equal((await phone.run("logs"))[0].uploaded, true);
  assert.equal((await phone.run("recording", { id: "later" })).samples.length, 600);
});

test("a ride that a device lost comes back, and one that the rider deleted doesn't", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const one = device(kind);
    for (const id of ["lost", "deleted"]) await one.run("ride", { ride: ride(id) });
    await create(one, `lost-${kind}@example.com`);
    await one.run("lose", { id: "lost" });
    await one.run("delete", { id: "deleted" });
    await one.sync();
    assert.deepEqual((await one.run("logs")).map((log: any) => log.id), ["lost"]);
    assert.deepEqual(await one.run("recording", { id: "lost" }), ride("lost"));
    const other = device(kind === "phone" ? "computer" : "phone");
    await other.run("signIn", signIn(`lost-${kind}@example.com`));
    assert.deepEqual((await other.run("logs")).map((log: any) => log.id), ["lost"]);
  }
});

test("a ride that is deleted on one device goes from the other", async () => {
  for (const [kind, second] of [["phone", "computer"], ["computer", "phone"]] as const) {
    const email = `gone-${kind}@example.com`;
    const one = device(kind);
    for (const id of ["stays", "goes"]) await one.run("ride", { ride: ride(id) });
    await create(one, email);
    const other = device(second);
    await other.run("signIn", signIn(email));
    assert.equal((await other.run("logs")).length, 2);
    await one.run("delete", { id: "goes" });
    await one.sync();
    await other.sync();
    for (const each of [one, other]) {
      assert.deepEqual((await each.run("logs")).map((log: any) => log.id), ["stays"]);
      assert.equal(await each.run("recording", { id: "goes" }), null);
      assert.equal((await each.run("info")).problem, "");
    }
  }
});

test("the computer is still signed in after a restart, and keeps the key to itself", async () => {
  const first = device("computer");
  await create(first, "restart@example.com");
  await first.stop();
  const file = join(first.folder, "account.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const { key } = JSON.parse(readFileSync(file, "utf8"));
  const again = device("computer", first.folder);
  await again.run("start");
  const info = await again.run("info");
  assert.deepEqual([info.on, info.email, info.problem], [true, "restart@example.com", ""]);
  assert.ok(!JSON.stringify([info, await again.run("settings")]).includes(key));
});

test("a device that was signed out goes on where it stopped", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const email = `out-${kind}@example.com`;
    const lost = device(kind);
    await create(lost, email);
    const other = device("phone");
    await other.run("signIn", signIn(email));
    const { devices } = await other.run("overview");
    await other.run("remove", { id: devices.find((d: any) => !d.here).id });
    await lost.run("profile", { changes: { lthr: 171 } });
    await lost.run("sync");
    const info = await lost.run("info");
    assert.deepEqual([info.on, info.again, info.problem], [false, true, "Sign in again"]);
    // Meanwhile changes are still noted, and the account can't put an old value back.
    await lost.run("profile", { changes: { maxHr: 191 } });
    await lost.run("signIn", signIn(email));
    await other.sync();
    const { profile } = await other.run("settings");
    assert.deepEqual([profile.lthr, profile.maxHr], [171, 191]);
  }
});

test("signing out leaves the data here, and somebody else's account is asked about", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const one = device(kind);
    await one.run("ride", { ride: ride("mine") });
    assert.equal(await one.run("other", { email: "first@example.com" }), "");
    await create(one, `first-${kind}@example.com`);
    await one.run("signOut");
    const info = await one.run("info");
    assert.deepEqual([info.on, info.again], [false, false]);
    assert.equal((await one.run("logs")).length, 1);
    assert.equal(await one.run("other", { email: `First-${kind}@example.com ` }), "");
    assert.equal(await one.run("other", { email: "second@example.com" }), `first-${kind}@example.com`);
    await assert.rejects(one.run("overview"), /Sign in first/);
    // Nothing that is known of the first account gets into the second.
    await create(one, `second-${kind}@example.com`);
    const { rows } = await aero.db.query(
      "SELECT kind FROM items JOIN accounts a ON a.id = account_id WHERE email = $1 AND kind = 'ride'",
      [`second-${kind}@example.com`],
    );
    assert.equal(rows.length, 1);
  }
});

test("a new account with the same address gets everything, whatever a device remembers", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const email = `again-${kind}@example.com`;
    const old = device(kind);
    await old.run("ride", { ride: ride("old") });
    await old.run("profile", { changes: { name: "Ada", ftp: 251, saved: true } });
    await create(old, email);
    const other = device("phone");
    await other.run("ride", { ride: ride("other") });
    await other.run("signIn", signIn(email));
    await other.run("close", { password: PASSWORD });
    await old.run("sync");
    assert.equal((await old.run("info")).again, true);
    await other.run("ride", { ride: ride("new") });
    await create(other, email);
    await old.run("signIn", signIn(email));
    await other.sync();
    for (const one of [old, other])
      assert.deepEqual((await one.run("logs")).map((log: any) => log.id).sort(), ["new", "old", "other"], kind);
  }
});

test("what goes wrong is said in words, and nothing is lost", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const one = device(kind);
    const email = `wrong-${kind}@example.com`;
    await one.run("sendCode", { way: "new", email });
    const form = { ...signIn(email), way: "new", code: mailed(email) };
    await assert.rejects(one.run("signIn", { ...form, code: "nope" }), /^Error: That code isn’t right/);
    await assert.rejects(one.run("signIn", { ...form, password: "short" }), /at least 10/);
    await assert.rejects(one.run("sendCode", { way: "new", email: "nobody" }), /^Error: Check your email address$/);
    await one.run("signIn", form);
    await assert.rejects(one.run("close", { password: "not this one" }), /^Error: Wrong password$/);
    // A wrong password doesn't sign the device out.
    await one.sync();
    await assert.rejects(one.run("password", { current: "not this one", password: "another good one" }), /Wrong password/);
    await one.run("password", { current: PASSWORD, password: "another good one" });
    await assert.rejects(device("phone").run("signIn", signIn(email)), /Wrong email or password/);
    await one.run("close", { password: "another good one" });
    assert.equal((await one.run("info")).on, false);
    assert.equal((await aero.db.query("SELECT FROM accounts WHERE email = $1", [email])).rowCount, 0);
  }
});

test("a phone and a computer hear that an address has an account", async () => {
  const { email } = await aero.signUp();
  for (const kind of ["phone", "computer"] as const)
    await assert.rejects(
      device(kind).run("sendCode", { way: "new", email }),
      /^Error: This email has an account\. Sign in instead\.$/, // Account.jsx looks for it
    );
});

test("a forgotten password is replaced with a code, and the device goes on where it stopped", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const email = `forgot-${kind}@example.com`;
    const one = device(kind);
    await one.run("ride", { ride: ride("mine") });
    await create(one, email);
    const other = device("phone");
    await other.run("signIn", signIn(email));
    await other.run("sendCode", { way: "forgot", email });
    await other.run("signIn", { way: "forgot", email, password: "another good one", code: mailed(email) });
    assert.equal((await other.run("logs")).length, 1);
    await one.run("sync");
    assert.equal((await one.run("info")).again, true);
    await one.run("profile", { changes: { lthr: 171 } });
    await one.run("signIn", { email, password: "another good one" });
    await other.sync();
    assert.equal((await other.run("settings")).profile.lthr, 171);
  }
});

test("Intervals.icu is connected once for all devices", async () => {
  for (const [kind, second] of [["phone", "computer"], ["computer", "phone"]] as const) {
    const email = `icu-${kind}@example.com`;
    const one = device(kind);
    // From before this version of Aero, or before there was an account.
    await one.run("vault", { login: "key-1" });
    await create(one, email);
    const other = device(second);
    await other.run("signIn", signIn(email));
    assert.equal(await other.run("login"), "key-1");
    // A new key, and one that doesn't work.
    await other.run("connect", { login: "key-2" });
    await other.sync();
    await one.sync();
    assert.equal(await one.run("login"), "key-2");
    await one.run("connect", { login: "wrong", works: false });
    await one.sync();
    await other.sync();
    assert.equal(await other.run("login"), "key-2");
    assert.equal(await one.run("login"), "wrong", "the rider sees what is wrong there");
    await one.run("connect", { login: "key-3" });
    await one.sync();
    await other.sync();
    assert.equal(await other.run("login"), "key-3");
    // Lost isn't disconnected.
    await other.run("vault", { login: "" });
    await other.sync();
    await one.sync();
    for (const each of [one, other]) assert.equal(await each.run("login"), "key-3");
    await other.run("connect", { login: "" });
    await other.sync();
    await one.sync();
    assert.equal(await one.run("login"), "");
    // The settings say when, never what.
    for (const each of [one, other]) assert.doesNotMatch(JSON.stringify(await each.run("settings")), /key-\d/);
    const { rows } = await aero.db.query("SELECT row_to_json(i)::text AS row FROM items i");
    assert.doesNotMatch(JSON.stringify(rows), /key-\d/);
  }
  assert.deepEqual(aero.errors, []);
});

test("a server that can't keep logins is no problem", async () => {
  await aero.stop();
  aero = await start({ now: Date.now, seal: undefined });
  for (const kind of ["phone", "computer"] as const) {
    const one = device(kind);
    await one.run("vault", { login: "stays" });
    await create(one, `plain-${kind}@example.com`);
    await one.sync();
    assert.equal(await one.run("login"), "stays");
  }
  const { rows } = await aero.db.query("SELECT row_to_json(i)::text AS row FROM items i");
  assert.doesNotMatch(JSON.stringify(rows), /stays/);
});

test("somebody else's login doesn't get into an account", async () => {
  for (const kind of ["phone", "computer"] as const) {
    const one = device(kind);
    await one.run("vault", { login: "theirs" });
    await create(one, `icu-first-${kind}@example.com`);
    await one.run("signOut");
    const email = `icu-second-${kind}@example.com`;
    await create(one, email);
    await one.sync();
    await one.sync();
    const other = device("phone");
    await other.run("signIn", signIn(email));
    assert.equal(await other.run("login"), "");
    // Until the rider connects one here.
    await one.run("connect", { login: "mine" });
    await one.sync();
    await other.sync();
    assert.equal(await other.run("login"), "mine");
  }
});

test("nothing syncs during a ride", async () => {
  const phone = device("phone");
  await create(phone, "riding@example.com");
  await phone.run("pause", { on: true });
  await phone.run("profile", { changes: { ftp: 222 } });
  await phone.run("sync");
  const ftp = async () =>
    (await aero.db.query(
      "SELECT value->'ftp' AS ftp FROM items JOIN accounts a ON a.id = account_id WHERE email = 'riding@example.com' AND kind = 'profile' AND items.id = 'ftp'",
    )).rows[0]?.ftp;
  assert.equal(await ftp(), undefined);
  await phone.run("pause", { on: false });
  await phone.sync();
  assert.equal(await ftp(), 222);
});
