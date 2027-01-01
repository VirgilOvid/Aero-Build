import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { forgetCodes } from "../accounts.ts";
import { migrate } from "../database.ts";
import { chooseSend, createSend, mails } from "../mail.ts";
import { pack, PASSWORD, start, TIME, type Aero } from "./aero.ts";

let aero: Aero;
before(async () => void (aero = await start()));
after(() => aero.stop());

const device = { name: "Pixel", platform: "android" };

test("a rider creates an account and signs in on another device", async () => {
  const phone = await aero.signUp("Rider@Example.com ");
  const computer = await aero.signIn(" RIDER@example.com");
  const { email, devices, used } = await aero.good("GET", "/v1/account", undefined, computer);
  assert.equal(email, "rider@example.com");
  assert.deepEqual(devices.map((d: any) => [d.platform, d.here]), [["desktop", true], ["android", false]]);
  assert.equal(used, 0);
  assert.notEqual(phone.key, computer);
});

test("the account knows when the rider agreed to the terms", async () => {
  const agreed = async (email: string, said: unknown) => {
    await ask(email, "account", "10.9.3.1");
    const body = { email, password: PASSWORD, device, code: mailed(email), agreed: said };
    await aero.good("POST", "/v1/accounts", body, undefined, "10.9.3.1");
    return (await aero.db.query("SELECT agreed_at FROM accounts WHERE email = $1", [email])).rows[0].agreed_at;
  };
  assert.equal(+(await agreed("agreed@example.com", true)), TIME.now);
  // An app from before the terms doesn't say.
  assert.equal(await agreed("older@example.com", undefined), null);
});

test("the address of someone who never used a code goes away", async () => {
  await ask("first@example.com", "account", "10.9.3.2");
  const waiting = async () =>
    (await aero.db.query("SELECT FROM codes WHERE email = 'first@example.com'")).rowCount;
  await forgetCodes(aero.db, TIME.now + 14 * 60_000);
  assert.equal(await waiting(), 1);
  await forgetCodes(aero.db, TIME.now + 16 * 60_000);
  assert.equal(await waiting(), 0);
});

const ask = (email: string, why: string, ip: string, server = aero) =>
  server.call("POST", "/v1/codes", { email, for: why }, undefined, ip);
/** The code in the last email, as the rider types it. */
const mailed = (to: string) => {
  const mail = aero.sent.at(-1)!;
  assert.equal(mail.to, to);
  const code = /^\d{4} \d{4}$/m.exec(mail.text)?.[0];
  assert.ok(code && mail.subject.endsWith(code), mail.text);
  return code;
};
const accounts = async (email: string) =>
  (await aero.db.query("SELECT FROM accounts WHERE email = $1", [email])).rowCount;

test("an account needs the code from the email and a good password", async () => {
  const email = "new@example.com";
  const post = async (change: object) =>
    (await aero.call("POST", "/v1/accounts", { email, password: PASSWORD, device, ...change }, undefined, "10.9.0.1")).status;
  assert.equal(await post({ code: "00000000" }), 403);
  assert.deepEqual(await ask(" New@Example.com", "account", "10.9.0.1"), { status: 200, data: {} });
  const code = mailed(email);
  assert.equal(await post({}), 403);
  assert.equal(await post({ code: "wrong" }), 403);
  assert.equal(await post({ code, email: "other@example.com" }), 403);
  assert.equal(await post({ code, password: "short" }), 400);
  assert.equal(await post({ code, device: { platform: "toaster" } }), 400);
  assert.equal(await accounts(email), 0);
  // The space is only there to read it.
  assert.equal(await post({ code: code.replace(" ", "") + " " }), 200);
  assert.equal(await accounts(email), 1);
  // It worked once.
  assert.equal(await post({ code }), 403);
});

test("a code can't be guessed and doesn't last", async () => {
  const email = "guess@example.com";
  const post = async (code: string) =>
    (await aero.call("POST", "/v1/accounts", { email, password: PASSWORD, device, code }, undefined, "10.9.1.1")).status;
  await ask(email, "account", "10.9.1.1");
  const first = mailed(email);
  const wrong = first === "0000 0000" ? "1" : "0000 0000";
  for (let i = 0; i < 5; i++) assert.equal(await post(wrong), 403);
  assert.equal(await post(first), 403, "after five wrong ones");
  await ask(email, "account", "10.9.1.1");
  const second = mailed(email);
  assert.equal(await post(first), 403, "only the newest counts");
  TIME.now += 16 * 60_000;
  assert.equal(await post(second), 403, "after 15 minutes");
  await ask(email, "account", "10.9.1.1");
  assert.equal(await post(mailed(email)), 200);
});

test("an address with an account can't have another one", async () => {
  const { email } = await aero.signUp();
  const mails = aero.sent.length;
  // More often than emails go out to one address.
  for (let i = 0; i < 5; i++) {
    const { status, data } = await ask(" " + email.toUpperCase(), "account", "10.9.4.1");
    assert.deepEqual([status, data], [409, { error: "This email has an account. Sign in instead." }]);
  }
  assert.equal(aero.sent.length, mails);
  // Also when the account came after the code.
  await ask("later@example.com", "account", "10.9.4.1");
  const code = mailed("later@example.com");
  await aero.db.query("INSERT INTO accounts (email, password) VALUES ('later@example.com', 'x')");
  const late = await aero.call("POST", "/v1/accounts", { email: "later@example.com", password: PASSWORD, device, code });
  assert.equal(late.status, 409);
  assert.equal(await accounts("later@example.com"), 1);
  // Its password can still be replaced.
  assert.equal((await ask(email, "password", "10.9.4.1")).status, 200);
});

test("only the owner of an address hears that it has no account", async () => {
  const { email } = await aero.signUp();
  const codes = async () => (await aero.db.query("SELECT FROM codes")).rowCount;
  const before = await codes();
  const unknown = await ask("nobody@example.com", "password", "10.9.2.1");
  assert.match(aero.sent.at(-1)!.subject, /No Aero account/);
  assert.equal(await codes(), before);
  assert.deepEqual(unknown, await ask(email, "password", "10.9.2.1"));
});

test("emails go to one real address, and not too many", async () => {
  const count = aero.sent.length;
  for (const wrong of ["new", "a b@example.com", "Name <a@example.com>", "x<a@example.com", "a,b@example.com", "a@b@example.com", "a@example", 5, null])
    assert.equal((await ask(wrong as string, "account", "10.9.3.1")).status, 400, String(wrong));
  assert.equal(aero.sent.length, count);
  const flood = async (email: string, ip: string) => (await ask(email, "account", ip)).status;
  for (let i = 0; i < 3; i++) assert.equal(await flood("flood@example.com", "10.9.3." + (2 + i)), 200);
  assert.equal(await flood(" Flood@example.com", "10.9.3.9"), 429);
  for (let i = 0; i < 10; i++) assert.equal(await flood(`flood${i}@example.com`, "10.9.3.10"), 200);
  assert.equal(await flood("flood10@example.com", "10.9.3.10"), 429);
});

test("all emails together have a limit too", async () => {
  const busy = await start();
  const statuses = [];
  for (let i = 0; i < 61; i++) statuses.push((await ask(`r${i}@example.com`, "account", "10.8.0." + i, busy)).status);
  await busy.stop();
  assert.deepEqual([statuses.indexOf(429), busy.sent.length], [60, 60]);
});

test("a server without an email service says so", async () => {
  const silent = await start({ send: undefined });
  const { status, data } = await ask("new@example.com", "account", "10.9.4.1", silent);
  await silent.stop();
  assert.deepEqual([status, data.error], [503, "Aero can’t send email yet. Try again later."]);
  const broken = await start({ send: () => Promise.reject(Error("500")) });
  const failed = await ask("new@example.com", "account", "10.9.4.1", broken);
  await broken.stop();
  assert.match(failed.data.error, /couldn’t be sent/);
  assert.equal(broken.errors.length, 1);
});

test("a rider who forgot the password gets back in, and nobody else", async () => {
  const { email, key } = await aero.signUp();
  await aero.good("POST", "/v1/sync", { since: 0, changes: [{ kind: "favorite", id: "a", value: true, base: 0, age: 0 }] }, key);
  await ask(email, "password", "10.9.5.1");
  const code = mailed(email);
  const recover = (change: object) =>
    aero.call("POST", "/v1/password", { email, password: "another good one", code, device, ...change }, undefined, "10.9.5.1");
  assert.equal((await recover({ code: "1" })).status, 403);
  assert.equal((await recover({ password: "short" })).status, 400);
  assert.equal((await aero.call("GET", "/v1/account", undefined, key)).status, 200);
  const { status, data } = await recover({});
  assert.equal(status, 200);
  assert.equal(aero.sent.at(-1)!.subject, "Your Aero password was changed");
  assert.equal((await aero.call("GET", "/v1/account", undefined, key)).status, 401, "the other devices are out");
  assert.equal((await aero.good("POST", "/v1/sync", { since: 0, changes: [] }, data.key)).changes.length, 1);
  assert.equal((await recover({})).status, 403);
  const signIn = async (password: string) =>
    (await aero.call("POST", "/v1/devices", { email, password, device }, undefined, "10.9.5.2")).status;
  assert.deepEqual([await signIn(PASSWORD), await signIn("another good one")], [401, 200]);
});

test("the email service gets the key and the address, and its errors stay short", async () => {
  const got: any[] = [];
  const service = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    got.push([req.method, req.headers.authorization, JSON.parse(body)]);
    const bad = got.length > 1;
    res.writeHead(bad ? 422 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(bad ? { name: "validation_error", message: "rider@example.com is bad" } : { id: "1" }));
  });
  await new Promise<void>((done) => service.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(service.address() as AddressInfo).port}/emails`;
  const send = createSend("re_KEY", "Aero <aero@example.com>", url);
  const mail = { to: "rider@example.com", subject: "Hi", text: "1234" };
  await send(mail);
  assert.deepEqual(got[0], ["POST", "Bearer re_KEY", { ...mail, to: [mail.to], from: "Aero <aero@example.com>" }]);
  await assert.rejects(send(mail), { message: "The email service answered 422 validation_error" });
  service.close();
});

test("only a test copy writes its emails to the log", async () => {
  const lines: string[] = [];
  const env = { MAIL_TO_LOG: "1", RAILWAY_ENVIRONMENT_NAME: "test", RESEND_API_KEY: "re_KEY", MAIL_FROM: "Aero <aero@example.com>" };
  await chooseSend(env, (line) => lines.push(line))!({ to: "rider@example.com", ...mails.account("12345678") });
  assert.deepEqual(lines, ["Email to rider@example.com: Your Aero code: 12345678"]);
  assert.throws(() => chooseSend({ ...env, RAILWAY_ENVIRONMENT_NAME: "production" }), { message: "MAIL_TO_LOG is only for a test copy" });
  assert.equal(chooseSend({ RAILWAY_ENVIRONMENT_NAME: "test" }), undefined);
});

test("wrong passwords are refused, and soon not even checked", async () => {
  const { email } = await aero.signUp();
  const tries = (ip: string, password: string) =>
    aero.call("POST", "/v1/devices", { email, password, device }, undefined, ip);
  const wrong = await tries("10.9.0.2", "wrong password");
  const nobody = await aero.call(
    "POST", "/v1/devices", { email: "nobody@example.com", password: PASSWORD, device }, undefined, "10.9.0.2");
  assert.deepEqual([wrong.status, wrong.data], [401, { error: "Wrong email or password" }]);
  assert.deepEqual(nobody, wrong);
  const statuses = await Promise.all(Array.from({ length: 30 }, () => tries("10.9.0.2", "wrong password")));
  assert.equal(statuses.filter((r) => r.status === 429).length, 2);
  // Someone else at another address isn't affected.
  assert.equal((await tries("10.9.0.3", PASSWORD)).status, 200);
});

test("the database has no password and no key", async () => {
  const { key } = await aero.signUp();
  const { rows } = await aero.db.query(
    "SELECT string_agg(a::text, '') || (SELECT string_agg(d::text, '') FROM devices d) AS all FROM accounts a");
  assert.ok(rows[0].all.includes("rider"));
  assert.ok(!rows[0].all.includes(PASSWORD));
  assert.ok(!rows[0].all.includes(key));
  assert.ok(!rows[0].all.includes(Buffer.from(key).toString("hex")));
});

test("nothing works without a key, or with one that was signed out", async () => {
  const { email, key } = await aero.signUp();
  const other = await aero.signIn(email);
  const sync = (k?: string) => aero.call("POST", "/v1/sync", { since: 0, changes: [] }, k);
  assert.equal((await sync()).status, 401);
  assert.equal((await sync("x".repeat(43))).status, 401);
  assert.equal((await sync(other)).status, 200);
  await aero.good("DELETE", "/v1/devices/this", undefined, other);
  assert.equal((await sync(other)).status, 401);
  assert.equal((await sync(key)).status, 200);
});

test("a rider can sign out a lost device, but not somebody else's", async () => {
  const [me, stranger] = [await aero.signUp(), await aero.signUp()];
  const lost = await aero.signIn(me.email);
  const { devices } = await aero.good("GET", "/v1/account", undefined, me.key);
  const id = devices.find((d: any) => !d.here).id;
  await aero.good("DELETE", "/v1/devices/" + id, undefined, stranger.key);
  assert.equal((await aero.call("GET", "/v1/account", undefined, lost)).status, 200);
  await aero.good("DELETE", "/v1/devices/" + id, undefined, me.key);
  assert.equal((await aero.call("GET", "/v1/account", undefined, lost)).status, 401);
});

test("a new password signs out the other devices", async () => {
  const { email, key } = await aero.signUp();
  const other = await aero.signIn(email);
  const change = (current: string, password: string) =>
    aero.call("PUT", "/v1/account/password", { current, password }, key);
  assert.equal((await change(PASSWORD, "short")).status, 400);
  assert.deepEqual(await change("wrong", "another good one"), { status: 403, data: { error: "Wrong password" } });
  assert.equal((await aero.call("GET", "/v1/account", undefined, other)).status, 200);
  assert.equal((await change(PASSWORD, "another good one")).status, 200);
  assert.deepEqual([aero.sent.at(-1)!.to, aero.sent.at(-1)!.subject], [email, "Your Aero password was changed"]);
  assert.equal((await aero.call("GET", "/v1/account", undefined, other)).status, 401);
  assert.equal((await aero.call("GET", "/v1/account", undefined, key)).status, 200);
  const signIn = async (password: string) =>
    (await aero.call("POST", "/v1/devices", { email, password, device }, undefined, "10.9.0.4")).status;
  assert.equal(await signIn(PASSWORD), 401);
  assert.equal(await signIn("another good one"), 200);
});

test("a lost device can't try out passwords", async () => {
  const { key } = await aero.signUp();
  const change = async (current: string) =>
    (await aero.call("PUT", "/v1/account/password", { current, password: "another good one" }, key)).status;
  for (let i = 0; i < 10; i++) assert.equal(await change("wrong " + i), 403);
  assert.equal(await change(PASSWORD), 429);
  assert.equal((await aero.call("POST", "/v1/account/delete", { password: PASSWORD }, key)).status, 429);
});

test("closing an account deletes everything in it, and only that", async () => {
  const [me, other] = [await aero.signUp(), await aero.signUp()];
  for (const { key } of [me, other]) {
    await aero.good("PUT", "/v1/recordings/r1", pack({ samples: [] }), key);
    const changes = [{ kind: "ride", id: "r1", value: { id: "r1" }, base: 0, age: 0 }];
    await aero.good("POST", "/v1/sync", { since: 0, changes }, key);
  }
  const count = async () => {
    const tables = ["accounts", "devices", "items", "recordings"];
    const rows = tables.map((t) => aero.db.query(`SELECT count(*) AS n FROM ${t}`));
    return (await Promise.all(rows)).map((r) => r.rows[0].n);
  };
  const before = await count();
  assert.equal((await aero.call("POST", "/v1/account/delete", { password: "wrong" }, me.key)).status, 403);
  assert.deepEqual(await count(), before);
  await aero.good("POST", "/v1/account/delete", { password: PASSWORD }, me.key);
  assert.deepEqual(await count(), before.map((n) => n - 1));
  assert.equal((await aero.call("GET", "/v1/account", undefined, me.key)).status, 401);
  assert.equal((await aero.good("GET", "/v1/account", undefined, other.key)).email, other.email);
});

test("unreadable requests get a short answer and don't reach the log", async () => {
  const { key } = await aero.signUp();
  const status = async (...args: Parameters<Aero["call"]>) => (await aero.call(...args)).status;
  const change = { kind: "day", id: "2026-12-24", value: 1, base: 0, age: 0 };
  const sync = (body: unknown) => status("POST", "/v1/sync", body, key);
  for (const wrong of [
    null, [], {}, { since: -1, changes: [] }, { since: 0 }, { since: 0, changes: {} },
    { since: 0, changes: [null] }, { since: 0, changes: [{ ...change, kind: "Day" }] },
    { since: 0, changes: [{ ...change, id: "" }] }, { since: 0, changes: [{ ...change, id: "a b" }] },
    { since: 0, changes: [{ ...change, base: 1.5 }] }, { since: 0, changes: [{ ...change, age: "1" }] },
    { since: 0, changes: [{ ...change, value: undefined }] }, { since: 0, changes: [change, change] },
    { since: 0, changes: Array.from({ length: 1001 }, (_, i) => ({ ...change, id: "d" + i })) },
  ])
    assert.equal(await sync(wrong), 400, JSON.stringify(wrong)?.slice(0, 80));
  assert.equal(await status("POST", "/v1/sync", new TextEncoder().encode("{"), key), 400);
  assert.equal(await status("PUT", "/v1/recordings/r1", new TextEncoder().encode("text"), key), 400);
  assert.equal(await status("GET", "/v1/recordings/none", undefined, key), 404);
  assert.equal(await status("GET", "/v1/recordings/..%2f", undefined, key), 404);
  assert.equal(await status("GET", "/v1/other", undefined, key), 404);
  assert.equal(await status("GET", "/health"), 200);
  assert.equal(await status("POST", "/v1/devices", { email: "a".repeat(5000) }), 413);
  assert.deepEqual(aero.errors, []);
});

test("the database is set up only once", async () => {
  assert.deepEqual(await migrate(aero.db), []);
  assert.deepEqual(await Promise.all([migrate(aero.db), migrate(aero.db)]), [[], []]);
});
