// The sign-in to Intervals.icu in the phone's browser (mobile/icuLogin.ts).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { BACK, createIcuLogin } from "../mobile/icuLogin.ts";
import { createIntervals } from "../mobile/intervals.ts";
import { backPage } from "../server/pages.ts";

/** A phone, and what `answer` says for Intervals.icu. */
function phone({ answer = () => ({ status: 200, data: { access_token: "t0ken", athlete: { id: "1" } } }), launched } = {}) {
  const d = { kept: new Map(), sent: [], now: 1_000_000, launched };
  const storage = { getItem: (k) => d.kept.get(k) ?? null, setItem: (k, v) => d.kept.set(k, v), removeItem: (k) => d.kept.delete(k) };
  const http = async (request) => (d.sent.push(request), answer(request));
  /** Aero, as after a new start. */
  d.start = () => createIcuLogin({ http, storage, launched: async () => d.launched, now: () => d.now });
  return d;
}
const ask = async (login) => new URL((await login.call({ action: "start", app: "77" })).url).searchParams;

test("a sign-in goes to the browser and comes back with a login", async () => {
  const d = phone();
  const login = d.start();
  const asked = await ask(login);
  assert.deepEqual(
    { ...Object.fromEntries(asked), state: 0, code_challenge: 0 },
    { response_type: "code", client_id: "77", redirect_uri: "https://accounts-production-4ac6ff4e.up.railway.app/intervals", scope: "ACTIVITY:WRITE,WELLNESS:READ,CALENDAR:WRITE,SETTINGS:READ", state: 0, code_challenge: 0, code_challenge_method: "S256" },
  );
  const waiting = login.call({ action: "wait" });
  await new Promise(setImmediate);
  // The page of the server makes the address that opens the app.
  const [, url] = /href="([^"]+)"/.exec(backPage("/intervals", `code=a.b-1&state=${asked.get("state")}&other=x`));
  login.opened(url.replaceAll("&amp;", "&"));
  assert.deepEqual(await waiting, { key: "oauth:t0ken" });
  const [{ url: to, method, data, disableRedirects }] = d.sent;
  const form = Object.fromEntries(new URLSearchParams(data));
  assert.deepEqual([to, method, disableRedirects], ["https://intervals.icu/api/oauth/token", "POST", true]);
  assert.deepEqual({ ...form, code_verifier: 0 }, { grant_type: "authorization_code", client_id: "77", code: "a.b-1", code_verifier: 0, redirect_uri: asked.get("redirect_uri") });
  assert.equal(createHash("sha256").update(form.code_verifier).digest("base64url"), asked.get("code_challenge"));
  // Only once.
  assert.equal(d.kept.size, 0);
  login.opened(`${BACK}?code=a&state=${asked.get("state")}`);
  assert.deepEqual(await login.call({ action: "wait" }), {});
  assert.equal(d.sent.length, 1);
});

test("Android can close Aero during the sign-in", async () => {
  const d = phone();
  const state = (await ask(d.start())).get("state");
  d.launched = `${BACK}?code=a&state=${state}`;
  const again = d.start();
  assert.deepEqual(await again.call({ action: "wait" }), { key: "oauth:t0ken" });
  again.opened(d.launched);
  assert.equal(d.sent.length, 1);
  // Opened by hand, and the browser comes back later.
  const other = (await ask(d.start())).get("state");
  const third = d.start();
  const waiting = third.call({ action: "wait" });
  await new Promise(setImmediate);
  third.opened(`${BACK}?code=b&state=${other}`);
  assert.deepEqual(await waiting, { key: "oauth:t0ken" });
});

test("an address that doesn't belong to the sign-in does nothing", async () => {
  const d = phone();
  const login = d.start();
  login.opened(`${BACK}?code=a&state=x`);
  const state = (await ask(login)).get("state");
  let done = false;
  const waiting = login.call({ action: "wait" }).then((value) => ((done = true), value));
  for (const url of [`${BACK}?code=a&state=x`, `${BACK}?code=a`, `${BACK}?state=x&error=access_denied`, `https://example.com/?code=a&state=${state}`, `${BACK}.example.com?code=a&state=${state}`, "junk"])
    login.opened(url);
  await new Promise(setImmediate);
  assert.deepEqual([done, d.sent.length], [false, 0]);
  await login.call({ action: "cancel" });
  assert.deepEqual(await waiting, {});
  // Too late
  const late = (await ask(login)).get("state");
  d.now += 16 * 60_000;
  login.opened(`${BACK}?code=a&state=${late}`);
  assert.deepEqual(await login.call({ action: "wait" }), {});
  assert.equal(d.sent.length, 0);
});

test("a no, a refusal and no connection", async () => {
  const d = phone();
  const login = d.start();
  for (const state of [true, false]) {
    const asked = await ask(login);
    login.opened(`${BACK}?error=access_denied${state ? "&state=" + asked.get("state") : ""}`);
    assert.deepEqual(await login.call({ action: "wait" }), {});
  }
  for (const [answer, problem] of [
    [() => ({ status: 400, data: "secret" }), /^Intervals\.icu didn’t accept the sign-in \(HTTP 400\)\. Try again\.$/],
    [() => ({ status: 200, data: {} }), /didn’t accept/],
    [() => Promise.reject(Error("secret")), /^Could not reach Intervals\.icu/],
  ]) {
    const one = phone({ answer }).start();
    const asked = await ask(one);
    one.opened(`${BACK}?code=a&state=${asked.get("state")}`);
    await assert.rejects(one.call({ action: "wait" }), (e) => problem.test(e.message));
  }
});

test("requests carry the login, and disconnecting ends it there", async () => {
  const sent = [];
  const call = createIntervals(async (request) => (sent.push(request), { status: 200, data: {} }));
  await call("athlete", { key: "oauth:t0ken" });
  assert.equal(sent[0].headers.Authorization, "Bearer t0ken");
  const gone = createIntervals(async () => ({ status: 401, data: "" }));
  await assert.rejects(gone("athlete", { key: "oauth:t0ken" }), /^Refusal: Intervals\.icu ended the connection \(HTTP 401\)\. Connect it again\.$/);
  const d = phone({ answer: () => Promise.reject(Error("no connection")) });
  await d.start().call({ action: "disconnect", key: "a key" });
  assert.equal(d.sent.length, 0);
  await d.start().call({ action: "disconnect", key: "oauth:t0ken" });
  assert.deepEqual([d.sent[0].method, d.sent[0].url, d.sent[0].headers.Authorization], ["DELETE", "https://intervals.icu/api/v1/disconnect-app", "Bearer t0ken"]);
});

test("Aero keeps the pause that Intervals.icu asks for", async () => {
  let now = 0;
  const sent = [];
  let headers = { "retry-after": "90" };
  const call = createIntervals(async (request) => (sent.push(request), { status: sent.length === 1 || headers === undefined ? 429 : 200, data: {}, headers }), () => now);
  await assert.rejects(call("athlete", { key: "a" }), /asks for a pause\. Again in 2 min\./);
  now += 89_000;
  await assert.rejects(call("athlete", { key: "a" }), /Again in 1 min/);
  await assert.rejects(call("upload", { key: "a", tcx: "", name: "", rpe: 5 }), /asks for a pause/);
  assert.equal(sent.length, 1);
  await call("athlete", { key: "b" }); // Another rider
  now += 1000;
  await call("athlete", { key: "a" });
  // Without a time, it's a quarter of an hour.
  headers = undefined;
  await assert.rejects(call("athlete", { key: "a" }), /Again in 15 min/);
});
