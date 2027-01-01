import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { describe, describePython } from "../../shared/faults.ts";
import { keepFault, ownFault, tellFaults } from "../faults.ts";
import type { Mail } from "../mail.ts";
import { start, TIME, type Aero } from "./aero.ts";

let aero: Aero;
before(async () => void (aero = await start()));
after(() => aero.stop());
beforeEach(() => aero.db.query("DELETE FROM faults"));

const fault = {
  version: "0.5.8",
  app: "phone",
  system: "Android 16",
  kind: "TypeError",
  text: "x is not a function",
  place: ["save App-CMnmC3LH.js:12:345"],
};
const kept = async () => (await aero.db.query("SELECT * FROM faults ORDER BY first_at, kind")).rows;
let phones = 0;
const post = async (body: unknown, ip = "10.20.0." + ++phones) =>
  (await aero.call("POST", "/v1/faults", body, undefined, ip)).status;

test("an app reports an error without an account, and the same error is kept once", async () => {
  assert.equal(await post(fault), 200);
  assert.equal(await post({ ...fault, system: "Android 15" }), 200);
  assert.equal(await post({ ...fault, version: "0.5.9" }), 200);
  const rows = await kept();
  assert.deepEqual(rows.map((row) => [row.version, row.system, row.times]).sort(), [["0.5.8", "Android 15", 2], ["0.5.9", "Android 16", 1]]);
  // Nothing says who sent it.
  assert.deepEqual(Object.keys(rows[0]).sort(), ["app", "first_at", "id", "kind", "last_at", "place", "system", "text", "times", "told", "version"]);
});

test("the server takes everything that the apps describe", async () => {
  const errors = [
    Object.assign(new TypeError("Cannot read properties of undefined (reading '$x')")),
    Object.assign(new Error("Anna’s ride"), { stack: "Error: Anna’s ride\n    at Object.a$b (http://127.0.0.1/assets/a_b-1.js:1:2)\n    at http://127.0.0.1/index.js:3:4" }),
    new ReferenceError("Cannot access 'a.b' before initialization"),
    "text",
  ];
  const found = [...errors.map((error) => describe(error)), describePython('Traceback (most recent call last)\n  File "/a/b_c.py", line 3, in <module>\nKeyError: 1')!];
  for (const one of found) assert.equal(await post({ ...fault, ...one }), 200, JSON.stringify(one));
  for (const system of ["Windows", "Mac", "Linux", "iOS 19"]) assert.equal(await post({ ...fault, system }), 200);
});

test("nothing else gets into a report", async () => {
  for (const change of [
    { version: "x" }, { app: "web" }, { system: "Anna’s phone" }, { kind: "Anna Berg" }, { text: "anna@example.com" }, { text: 5 },
    { text: "a".repeat(161) }, { place: "x" }, { place: ["Anna Berg"] }, { place: ["/home/anna/a.js:1:2"] }, { place: Array(13).fill("a.js:1:2") }, { place: null },
  ])
    assert.equal(await post({ ...fault, ...change }), 400, JSON.stringify(change));
  assert.equal(await post(null), 400);
  // What isn't asked for is left out.
  assert.equal(await post({ ...fault, email: "anna@example.com" }), 200);
  assert.doesNotMatch(JSON.stringify(await kept()), /anna/i);
});

test("nobody can flood the reports", async () => {
  let status = 0;
  for (let n = 0; n < 21; n++) status = await post({ ...fault, place: [`a.js:${n}:1`] }, "10.20.9.9");
  assert.equal(status, 429);
  assert.equal((await kept()).length, 20);
});

test("one email has all new errors, and old ones go away", async () => {
  const sent: Mail[] = [];
  const tell = (now: number) => tellFaults(aero.db, async (mail) => void sent.push(mail), "owner@example.com", now);
  await tell(TIME.now);
  assert.equal(sent.length, 0);
  await keepFault(aero.db, fault, TIME.now);
  await keepFault(aero.db, fault, TIME.now);
  await keepFault(aero.db, { ...fault, app: "desktop", system: "Mac", text: "", place: [] }, TIME.now);
  // An email that doesn't go out comes again.
  await assert.rejects(tellFaults(aero.db, async () => Promise.reject(Error("no")), "owner@example.com", TIME.now));
  await tell(TIME.now);
  await tell(TIME.now);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.subject, "Aero: 2 new errors");
  assert.equal(sent[0]!.text, "TypeError: x is not a function\n  save App-CMnmC3LH.js:12:345\n2× in 0.5.8, phone, Android 16\n\nTypeError\n1× in 0.5.8, desktop, Mac");
  const day = 24 * 3600_000;
  await keepFault(aero.db, { ...fault, place: [] }, TIME.now + 80 * day);
  await tell(TIME.now + 91 * day);
  assert.equal((await kept()).length, 1);
  assert.equal(sent[1]!.subject, "Aero: a new error");
});

test("an error of the server has its place, and no value from the database", async () => {
  const error = await aero.db.query("INSERT INTO accounts (email, password) VALUES ('Anna@example.com', 'x')").catch((e) => e);
  const own = ownFault(error, "abc1234");
  assert.equal(own.text, "23514");
  assert.ok(own.place.length);
  assert.doesNotMatch(JSON.stringify(own), /anna|example|\//i);
  await keepFault(aero.db, own, TIME.now);
  assert.equal((await kept())[0].app, "server");
});
