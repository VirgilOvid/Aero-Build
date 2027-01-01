import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createSeal } from "../logins.ts";
import { type Aero, devices, SECRET, start, TIME } from "./aero.ts";

let aero: Aero;
before(async () => (aero = await start()));
after(() => aero.stop());

const share = (key: string, body: object, service = "intervals") => aero.good("POST", "/v1/logins/" + service, body, key);
const MINUTE = 60_000;

test("a login is the same on every device, until the rider changes it on one", async () => {
  const { key } = await devices(aero, 1);
  assert.deepEqual(await share(key, { since: 0 }), { version: 0 });
  assert.deepEqual(await share(key, { since: 0, login: "first" }), { version: 1, login: "first" });
  assert.deepEqual(await share(key, { since: 1 }), { version: 1 }, "only when it's news");
  // What was on a second device before it signed in doesn't replace it.
  assert.deepEqual(await share(key, { since: 0, login: "older" }), { version: 1, login: "first" });
  assert.deepEqual(await share(key, { since: 1, login: "second", age: 0 }), { version: 2, login: "second" });
  assert.deepEqual(await share(key, { since: 1 }), { version: 2, login: "second" });
  // Disconnected, and it stays that way.
  assert.deepEqual(await share(key, { since: 2, login: null, age: 0 }), { version: 3, login: null });
  assert.deepEqual(await share(key, { since: 0, login: "older" }), { version: 3, login: null });
  assert.deepEqual(await share(key, { since: 3, login: "third", age: 0 }), { version: 4, login: "third" });
  assert.deepEqual(aero.errors, []);
});

test("the later change stays, whichever device is first", async () => {
  const { key } = await devices(aero, 1);
  await share(key, { since: 0, login: "start", age: 60 * MINUTE });
  assert.equal((await share(key, { since: 1, login: "later", age: MINUTE })).login, "later");
  assert.equal((await share(key, { since: 1, login: "earlier", age: 5 * MINUTE })).login, "later");
  TIME.now += 10 * MINUTE;
  assert.equal((await share(key, { since: 1, login: "latest", age: 0 })).login, "latest");
});

test("two devices at the same moment get one login", async () => {
  const { key } = await devices(aero, 1);
  const names = Array.from({ length: 8 }, (_, n) => "login" + n);
  const answers = await Promise.all(names.map((login) => share(key, { since: 0, login })));
  assert.equal(new Set(answers.map((a) => a.login)).size, 1);
  assert.ok(answers.every((a) => a.version === 1));
});

test("the database has it only encrypted, and in its own row", async () => {
  const [one, two] = [await devices(aero, 1), await devices(aero, 1)];
  await share(one.key, { since: 0, login: "very-secret-login" });
  await share(two.key, { since: 0, login: "very-secret-login" });
  const { rows } = await aero.db.query("SELECT sealed FROM logins WHERE account_id = ANY($1)", [
    [one.account, two.account],
  ]);
  assert.equal(rows.length, 2);
  for (const { sealed } of rows) assert.ok(!sealed.includes("very-secret-login"));
  assert.notDeepEqual(rows[0].sealed, rows[1].sealed);
  // Nobody can read a login by moving it to an account of their own.
  await aero.db.query(
    "UPDATE logins SET sealed = (SELECT sealed FROM logins WHERE account_id = $1) WHERE account_id = $2",
    [one.account, two.account],
  );
  assert.deepEqual(await share(two.key, { since: 0 }), { version: 0 });
  assert.equal((await share(one.key, { since: 0 })).login, "very-secret-login");
});

test("with another secret, a device that has the login fills it in again", async () => {
  const { key, account } = await devices(aero, 1);
  await share(key, { since: 0, login: "mine" });
  const other = createSeal("another secret, also with 32 or more");
  await aero.db.query("UPDATE logins SET sealed = $2 WHERE account_id = $1", [
    account,
    other.close("mine", account + "/intervals"),
  ]);
  assert.deepEqual(await share(key, { since: 1 }), { version: 0 });
  assert.deepEqual(await share(key, { since: 0, login: "mine" }), { version: 2, login: "mine" });
});

test("a seal opens only with its secret, at its place and undamaged", () => {
  const seal = createSeal(SECRET);
  const closed = seal.close("login", "a/intervals");
  assert.equal(seal.open(closed, "a/intervals"), "login");
  assert.equal(seal.open(closed, "b/intervals"), undefined);
  assert.equal(createSeal(SECRET + "!").open(closed, "a/intervals"), undefined);
  for (let at = 0; at < closed.length; at++) {
    const damaged = Buffer.from(closed);
    damaged[at]! ^= 1;
    assert.equal(seal.open(damaged, "a/intervals"), undefined);
  }
  for (const short of [0, 5, 12, 27, 28]) assert.equal(seal.open(closed.subarray(0, short), "a/intervals"), undefined);
  assert.throws(() => createSeal("too short"), /32 characters/);
});

test("anything else is refused, and other riders have no access", async () => {
  const [one, two] = [await devices(aero, 1), await devices(aero, 1)];
  await share(one.key, { since: 0, login: "mine" });
  assert.deepEqual(await share(two.key, { since: 0 }), { version: 0 });
  for (const body of [{}, null, { since: -1 }, { since: 0, login: "" }, { since: 0, login: "a b" }, { since: 0, login: 5 },
    { since: 0, login: "x".repeat(2001) }, { since: 0, login: "x", age: "1" }, { since: 0, login: "x", age: 1e300 }])
    assert.equal((await aero.call("POST", "/v1/logins/intervals", body, one.key)).status, 400, JSON.stringify(body));
  assert.equal((await aero.call("POST", "/v1/logins/intervals", { since: 0 })).status, 401);
  assert.equal((await aero.call("POST", "/v1/logins/Not-One", { since: 0 }, one.key)).status, 404);
  assert.equal((await aero.call("GET", "/v1/logins/intervals", undefined, one.key)).status, 404);
  await aero.db.query("DELETE FROM accounts WHERE id = $1", [one.account]);
  assert.equal((await aero.db.query("SELECT FROM logins WHERE account_id = $1", [one.account])).rowCount, 0);
});

test("without a secret the server keeps none", async () => {
  const plain = await start({ seal: undefined });
  try {
    const { key } = await devices(plain, 1);
    assert.equal((await plain.call("POST", "/v1/logins/intervals", { since: 0, login: "x" }, key)).status, 404);
    assert.equal((await plain.db.query("SELECT FROM logins")).rowCount, 0);
  } finally {
    await plain.stop();
  }
});
