// The connection to COROS: coros.mjs, corosData.mjs and corosStore.mjs, and what the phone does for
// it (mobile/coros.ts).
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { BACK, createCorosLink } from "../mobile/coros.ts";
import { backPage } from "../server/pages.ts";
import { isCoros, isCorosLogin } from "../shared/coros.ts";
import { fit, server, US } from "./fake-coros.mjs";

globalThis.window = {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { answerOf, createCoros } = await import("../coros.mjs");
const { filesOf, loadOf, recordsOf, withoutTwins, workoutsOf } = await import("../corosData.mjs");
const { createCorosStore, DAYS, FILES } = await import("../corosStore.mjs");
const { changedMonths, fromRow, FIRST, onlyCoros, patchedMonths, toRow } = await import("../past.mjs");
const { createPast } = await import("../pastStore.mjs");
const { asPlanned, outsideId, sameRide, sourceOf } = await import("../outside.mjs");
const { readItem } = await import("../shared/checks.ts");

const DAY = 86_400_000;
const base64 = (bytes) => Buffer.from(bytes).toString("base64");
const memory = () => {
  const kept = new Map();
  return { kept, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) };
};

/** Aero on a phone, which Android can close: start() is Aero after a new start. */
function phone(coros, { storage = memory() } = {}) {
  const d = { storage, saved: null, opened: [], launched: undefined };
  d.start = () => {
    const http = async ({ url, method, headers, data, disableRedirects }) => {
      assert.equal(disableRedirects, true);
      const { status, type, location, session, text } = coros.http({ url, method, headers, body: typeof data === "object" ? JSON.stringify(data) : data });
      const isJson = /json/.test(type);
      return { status, data: isJson && text ? JSON.parse(text) : text, headers: { "Content-Type": type, Location: location, "MCP-Session-Id": session } };
    };
    d.link = createCorosLink({ http, launched: async () => d.launched });
    d.coros = createCoros({
      service: (body) => d.link.call(JSON.parse(JSON.stringify(body))),
      open: async (url) => void d.opened.push(url),
      keep: async (login) => void (d.saved = login && structuredClone(login)),
      storage, now: () => coros.now,
    });
    d.coros.use(structuredClone(d.saved));
    return d.coros;
  };
  /** The page of the server opens the app. */
  d.back = (url) => {
    const { pathname, search } = new URL(url);
    const [, to] = /href="([^"]+)"/.exec(backPage(pathname, search.slice(1)));
    return to.replaceAll("&amp;", "&");
  };
  d.signIn = async () => {
    const done = d.coros.signIn();
    while (!d.opened.length) await new Promise(setImmediate);
    d.link.opened(d.back(coros.allow(d.opened.shift())));
    return done;
  };
  d.start();
  return d;
}

describe("The sign-in", () => {
  test("goes to the browser and comes back with a login", async () => {
    const coros = server();
    const d = phone(coros);
    assert.equal(d.coros.signed(), false);
    assert.equal(await d.signIn(), true);
    assert.deepEqual(d.saved, { base: US, client: "client https://accounts-production-4ac6ff4e.up.railway.app/coros", token: "access-1", refresh: "refresh-1", until: coros.now + 30 * DAY });
    assert.equal(d.coros.signed(), true);
    // Nothing of it stays, and a code only works once.
    assert.equal(d.storage.kept.size, 0);
    assert.equal(await d.coros.finish(), false);
  });
  test("goes on after Android closed Aero", async () => {
    const coros = server();
    const d = phone(coros);
    void d.coros.signIn();
    while (!d.opened.length) await new Promise(setImmediate);
    d.launched = d.back(coros.allow(d.opened.shift()));
    assert.equal(await d.start().finish(), true);
    assert.equal(d.saved.token, "access-1");
    // The same address can be there at the next start too.
    assert.equal(await d.start().finish(), false);
  });
  test("other addresses, a no, a cancel and a late answer", async () => {
    const coros = server();
    const d = phone(coros);
    const begin = async () => {
      const done = d.coros.signIn();
      while (!d.opened.length) await new Promise(setImmediate);
      return [done, new URL(d.opened.shift()).searchParams.get("state")];
    };
    let [done, state] = await begin();
    for (const url of [`${BACK}?code=x&state=other`, `${BACK}?code=x`, `app.aero.trainer://intervals?code=x&state=${state}`, "junk"]) d.link.opened(url);
    d.link.opened(`${BACK}?error=access_denied&state=${state}`);
    assert.equal(await done, false);
    [done] = await begin();
    await new Promise(setImmediate);
    await d.coros.cancel();
    assert.equal(await done, false);
    [done, state] = await begin();
    void done;
    coros.now += 16 * 60_000;
    d.launched = `${BACK}?code=x&state=${state}`;
    assert.equal(await d.start().finish(), false);
    assert.equal(coros.tokens, 0);
    // A code that isn't right
    [done, state] = await begin();
    d.link.opened(`${BACK}?code=wrong&state=${state}`);
    await assert.rejects(done, /^Error: COROS didn’t accept the sign-in \(HTTP 400\)\. Try again\.$/);
    assert.equal(d.saved, null);
  });
  test("only COROS gets its login, and only its page opens", async () => {
    for (const url of ["https://mcp.coros.com/mcp", US + "/oauth2/token"]) assert.equal(isCoros(url), true);
    for (const url of ["https://mcp.coros.com.example.com/mcp", "https://mcp.coros.com@example.com/", "http://mcp.coros.com/mcp", "https://example.com/https://mcp.coros.com/", ""]) assert.equal(isCoros(url), false);
    assert.equal(isCorosLogin(US + "/oauth2/authorize?a=b"), true);
    assert.equal(isCorosLogin(US + "/other?a=b"), false);
    const link = createCorosLink({ http: () => assert.fail("sent"), launched: async () => undefined });
    await assert.rejects(link.call({ action: "send", url: "https://example.com/", method: "GET" }), /Unknown address/);
    assert.equal(backPage("/other", "code=a"), undefined);
    assert.equal(backPage("/constructor", "code=a"), undefined);
  });
});

describe("The login", () => {
  test("says hello once and calls a tool, in both kinds of answers", async () => {
    for (const stream of [true, false]) {
      const coros = server({ stream });
      const d = phone(coros);
      await d.signIn();
      const ask = { startDate: "20261201", endDate: "20261220" };
      assert.match((await d.coros.tool("querySportRecords", ask)).content[0].text, /\(0 records\)/);
      await d.coros.tool("querySportRecords", ask);
      assert.deepEqual(coros.calls.map(([what]) => what), ["initialize", "notifications/initialized", "tools/call", "tools/call"]);
      await assert.rejects(d.coros.tool("downloadActivityFitFiles", { labelId: "9", sportType: 1 }), (e) => e.refused && e.message === "COROS: No such activity");
    }
  });
  test("renews itself before it ends, once for all calls", async () => {
    const coros = server();
    const d = phone(coros);
    await d.signIn();
    const call = () => d.coros.tool("querySportRecords", { startDate: "20261201", endDate: "20261220" });
    await call();
    coros.now += 29.5 * DAY;
    await Promise.all([call(), call(), call()]);
    assert.equal(coros.tokens, 2);
    assert.deepEqual([d.saved.token, d.saved.refresh, d.saved.until], ["access-2", "refresh-2", coros.now + 30 * DAY]);
    // COROS ended only the token.
    coros.token = "other";
    await call();
    assert.equal(d.saved.token, "access-3");
  });
  test("ends when COROS ended it, and stays without a connection", async () => {
    const coros = server();
    const d = phone(coros);
    await d.signIn();
    const call = () => d.coros.tool("querySportRecords", { startDate: "20261201", endDate: "20261220" });
    const { http } = coros;
    coros.http = () => {
      throw Error("offline");
    };
    await assert.rejects(call(), /^Refusal: Could not reach COROS/);
    assert.equal(d.saved.token, "access-1");
    coros.http = (request) => (/token$/.test(request.url) ? { status: 503, text: "" } : http(request));
    coros.token = "";
    await assert.rejects(call(), /didn’t answer \(HTTP 503\)/);
    assert.equal(d.saved.token, "access-1");
    coros.http = http;
    coros.refresh = "";
    await assert.rejects(call(), /COROS ended the connection\. Connect it again\./);
    assert.deepEqual([d.saved, d.coros.signed()], [null, false]);
  });
  test("goes to another part of the world, but only at COROS", async () => {
    const coros = server();
    const d = phone(coros);
    await d.signIn();
    const call = () => d.coros.tool("querySportRecords", { startDate: "20261201", endDate: "20261220" });
    const { http } = coros;
    coros.http = (request) => (request.url === US + "/mcp" ? { status: 307, location: "https://mcpeu.coros.com/mcp", text: "" } : http({ ...request, url: request.url.replace("mcpeu", "mcpus") }));
    await call();
    assert.equal(d.saved.mcp, "https://mcpeu.coros.com/mcp");
    d.saved.mcp = undefined;
    d.start();
    const asked = [];
    coros.http = ({ url }) => (asked.push(url), { status: 307, location: "https://example.com/mcp", text: "" });
    await assert.rejects(call(), /HTTP 307/);
    assert.deepEqual(asked, [US + "/mcp"]);
  });
  test("disconnecting ends it there too", async () => {
    const coros = server();
    const d = phone(coros);
    await d.signIn();
    await d.coros.disconnect();
    assert.deepEqual([d.saved, coros.revoked.token, coros.revoked.token_type_hint], [null, "refresh-1", "refresh_token"]);
    // Without a connection, it's only gone here.
    await d.signIn();
    coros.http = () => {
      throw Error("offline");
    };
    await d.coros.disconnect();
    assert.equal(d.saved, null);
  });
  test("an answer in several events", () => {
    const text = 'event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\ndata: {"jsonrpc":"2.0",\r\ndata: "id":3,"result":{}}\r\n\r\n';
    assert.deepEqual(answerOf({ type: "text/event-stream", text }, 3), { jsonrpc: "2.0", id: 3, result: {} });
    assert.equal(answerOf({ type: "text/event-stream", text }, 4), null);
    assert.equal(answerOf({ type: "text/html", text: "<html>" }, 1), null);
  });
});

describe("The list", () => {
  const start = Date.parse("2026-12-18T06:30:00Z");
  const one = { label: "478123456789012345", sport: 100, start, end: start + 3000_000 };
  const say = (text) => ({ content: [{ type: "text", text }] });
  const head = "Sport Records — 2026-12-01 to 2026-12-20 (1 records)\n\n1. Sport(100) — 2026-12-18\n   Duration: 0:50:00 | Distance: 9.00 km\n";
  test("is read however the values are written", () => {
    const [from, to] = [start / 1000, start / 1000 + 3000];
    for (const text of [
      `${head}   labelId: ${one.label} | sportType: 100\n   startTimestamp: ${from} | endTimestamp: ${to}`,
      `${head}   labelId=${one.label}, sportType=100, startTimestamp=${from}, endTimestamp=${to}`,
      `${head}   - **labelId**: \`${one.label}\`\n   - **sportType**: \`100\`\n   - **startTimestamp**: \`${start}\`\n   - **endTimestamp**: \`${start + 3000_000}\``,
      `${head}   {"labelId":"${one.label}","sportType":100,"startTimestamp":${from},"endTimestamp":${to}}`,
      `{"records":[{"labelId":${one.label},"sportType":100,"startTimestamp":${from},"endTimestamp":${to}}]}`,
    ])
      assert.deepEqual(recordsOf(say(text)), { list: [one], more: false }, text);
    assert.deepEqual(recordsOf({ content: [], structuredContent: { records: [{ labelId: one.label, sportType: 100, startTimestamp: from, endTimestamp: to }] } }).list, [one]);
  });
  test("is empty, or can't be read", () => {
    assert.deepEqual(recordsOf(say("Sport Records — 2026-12-01 to 2026-12-20 (0 records)")).list, []);
    assert.deepEqual(recordsOf(say("No sport records found.")).list, []);
    // With the number of all of them, and only the first ones
    assert.equal(recordsOf(say(head.replace("(1 records)", "(45 records)") + `   labelId: ${one.label}`)).more, true);
    assert.throws(() => recordsOf(say(head)), /can’t read the list of COROS/);
  });
});

describe("A file", () => {
  const start = Date.parse("2026-12-18T06:30:00Z");
  test("is found wherever it is in the answer", () => {
    const file = fit({ start, seconds: 20, meters: 60 });
    const data = base64(file);
    for (const part of [{ type: "resource", resource: { uri: "a", blob: data } }, { type: "text", text: data }, { type: "text", text: JSON.stringify({ files: [{ name: "a.fit", base64: data }] }) }])
      assert.deepEqual(filesOf({ content: [{ type: "text", text: "1 file" }, part] }), [file]);
    assert.deepEqual(filesOf({ content: [{ type: "text", text: "https://example.com/a.fit" }, { type: "resource", resource: { blob: base64(new Uint8Array(40)) } }] }), []);
    assert.deepEqual(filesOf(undefined), []);
  });
  test("becomes an activity, without places", async () => {
    const [{ activity, samples }, ...others] = await workoutsOf(fit({ start, seconds: 3000, meters: 9000 }), "77", { runPace: 300 });
    assert.equal(others.length, 0);
    const { day, ...rest } = activity;
    assert.match(day, /^2026-12-1[78]$/);
    // 5:33 a km, with 5:00 as the threshold: 0.9 of the speed, and 50 minutes of it.
    assert.deepEqual(rest, { id: "coros-77", start: "2026-12-18T06:30:00.000Z", name: "Run", type: "Run", source: "COROS", seconds: 3000, meters: 9000, tss: 68, intensity: 90, rpe: null, kcal: 400, trainer: false, map: false });
    assert.deepEqual([samples.length, samples[0], samples.at(-1)], [3000, [0, null, 150, 85], [2999, null, 150, 85]]);
    // As a row it can go to the account and come back.
    assert.ok(readItem("past/2026-12", { rows: [toRow(activity)] }));
    assert.deepEqual(fromRow(toRow(activity)), { ...activity, kept: true });
  });
  test("has the sport of the watch", async () => {
    const typeOf = async (sport, subSport) => {
      const [{ activity }] = await workoutsOf(fit({ sport, subSport, start, seconds: 60, meters: 0 }), "1", {});
      return [activity.type, activity.trainer];
    };
    assert.deepEqual(await typeOf("running", "trail"), ["TrailRun", false]);
    assert.deepEqual(await typeOf("running", "treadmill"), ["VirtualRun", true]);
    assert.deepEqual(await typeOf("cycling", "indoorCycling"), ["Ride", true]);
    assert.deepEqual(await typeOf("cycling", "road"), ["Ride", false]);
    assert.deepEqual(await typeOf("swimming", "lapSwimming"), ["Swim", false]);
    assert.deepEqual(await typeOf("training", "strengthTraining"), ["WeightTraining", false]);
    assert.deepEqual(await typeOf("tennis"), ["Workout", false]);
  });
  test("with a whole triathlon is three activities", async () => {
    const half = start + 600_000;
    const file = fit({ sport: "swimming", subSport: "openWater", start, seconds: 600, meters: 500, rows: Array.from({ length: 1800 }, (_, i) => [i >= 600 && i < 1200 ? 200 : null, 140, 80]), more: [{ sport: "cycling", start: half, seconds: 600, meters: 5000 }, { sport: "running", start: half + 600_000, seconds: 600, meters: 2000 }] });
    const list = await workoutsOf(file, "5", { ftp: 200 });
    assert.deepEqual(list.map(({ activity: a }) => [a.id, a.type]), [["coros-5", "OpenWaterSwim"], ["coros-5-2", "Ride"], ["coros-5-3", "Run"]]);
    assert.equal(list[2].samples.length, 600);
    assert.equal(list[1].activity.tss, 17);
  });
  test("that is damaged says so", async () => {
    const file = fit({ start, seconds: 20, meters: 60 });
    file[40] ^= 255;
    await assert.rejects(workoutsOf(file, "1", {}));
  });
});

test("the load comes from the power, the pace or the pulse", () => {
  const hour = (w, beat) => Array.from({ length: 3600 }, (_, i) => [i, w, beat, 80]);
  const load = (activity, profile) => Object.values(loadOf({ seconds: 3600, meters: 0, samples: hour(null, 160), ...activity }, profile));
  const rider = { ftp: 200, runPace: 300, swimPace: 100, lthr: 160, maxHr: 185, restingHr: 50 };
  assert.deepEqual(load({ type: "Ride", samples: hour(200, 140) }, rider), [100, 100]);
  assert.deepEqual(load({ type: "Ride" }, rider), [100, 100]); // An hour at the threshold pulse
  assert.deepEqual(load({ type: "Run", meters: 12000 }, rider), [100, 100]);
  assert.deepEqual(load({ type: "Swim", meters: 3600 }, rider), [100, 100]);
  const [hills] = load({ type: "TrailRun", meters: 6000, samples: hour(null, 140) }, rider);
  assert.ok(hills > 50 && hills < 75, hills);
  assert.deepEqual(load({ type: "Run", meters: 12000, samples: hour(null, null) }, {}), [null, null]);
  // Too fast for anyone: the pulse counts.
  assert.deepEqual(load({ type: "Run", meters: 30000 }, rider), [100, 100]);
});

describe("The same workout twice", () => {
  const coros = { id: "coros-1", day: "2026-12-18", start: "2026-12-18T06:30:00.000Z", seconds: 3000, type: "Run", source: "COROS" };
  test("the one from Intervals.icu stays", () => {
    const icu = { ...coros, id: "i9", start: "2026-12-18T06:30:02Z", source: "COROS", seconds: 2950 };
    assert.deepEqual(withoutTwins([coros, icu]), [icu]);
    const later = { ...icu, start: "2026-12-18T17:30:00Z" };
    assert.deepEqual(withoutTwins([coros, later]), [coros, later]);
  });
  test("a day that Strava keeps to itself goes", () => {
    const secret = { id: "i9", day: "2026-12-18", start: "2026-12-18T06:30:00Z", source: "STRAVA", seconds: null, type: null };
    assert.deepEqual(withoutTwins([secret, coros]), [coros]);
  });
  test("a ride in Aero that the watch recorded too", () => {
    const log = { id: "a", start: Date.parse(coros.start) + 20_000, seconds: 2900 };
    assert.equal(sameRide(log, { ...coros, type: "Ride" }), true);
  });
});

describe("The history", () => {
  const coros = { id: "coros-1", day: "2026-12-18", start: "2026-12-18T06:30:00.000Z", seconds: 3000, type: "Run", source: "COROS", name: "Run" };
  const icu = { ...coros, id: "i2", day: "2026-12-10", start: "2026-12-10T06:30:00Z", source: "GARMIN_CONNECT" };
  test("Intervals.icu and COROS don't delete each other's", () => {
    let months = changedMonths({}, [icu], FIRST, "2026-12-31");
    months = patchedMonths(months, [coros]);
    assert.deepEqual(months["2026-12"].map(([id]) => id), ["i2", "coros-1"]);
    // Everything that Intervals.icu has now
    assert.deepEqual(changedMonths(months, [icu], FIRST, "2026-12-31"), {});
    assert.deepEqual(changedMonths(months, [], FIRST, "2026-12-31")["2026-12"].map(([id]) => id), ["coros-1"]);
    assert.deepEqual(Object.values(onlyCoros(months)).flat().map(([id]) => id), ["coros-1"]);
    // The same again changes nothing, and a new month has its own.
    assert.deepEqual(patchedMonths(months, [coros]), {});
    assert.deepEqual(Object.keys(patchedMonths(months, [{ ...coros, id: "coros-3", day: "2027-01-01" }])), ["2027-01"]);
    assert.equal(patchedMonths({ "2026-12": [toRow(coros)] }, [], ["coros-1"])["2026-12"], null);
  });
  test("disconnecting Intervals.icu leaves the ones from COROS", async () => {
    let saved = null;
    const noted = [];
    const past = createPast({ read: () => saved, write: (state) => void (saved = structuredClone(state)), note: (months) => noted.push(...months), load: async () => [icu], today: () => "2026-12-20" });
    await past.patch([coros]);
    assert.equal(past.view().since, "");
    await past.fill("key");
    assert.deepEqual(past.view().list.map(({ id }) => id), ["i2", "coros-1"]);
    noted.length = 0;
    await past.clear();
    assert.deepEqual([past.view().list.map(({ id }) => id), noted], [["coros-1"], ["2026-12"]]);
  });
});

describe("The import", () => {
  const today = "2026-12-20";
  const at = (day, hour = 7) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();
  const before = (n) => new Date(Date.parse(today) - n * DAY).toISOString().slice(0, 10);
  let coros, d, past, saved, kept;
  const file = (start, more) => fit({ start, seconds: 1800, meters: 5000, rows: Array.from({ length: 5 }, () => [null, 140, 80]), ...more });
  const workout = (label, day, more) => ({ label, start: at(day), seconds: 1800, file: file(at(day), more) });
  const open = () =>
    createCorosStore({
      read: () => kept, write: (state) => void (kept = structuredClone(state)),
      history: { open: past.open, list: () => past.view().list, patch: past.patch },
      now: () => coros.now, today: () => today,
    });
  const load = (store, more) => store.load({ tool: d.coros.tool, known: () => [], profile: () => ({ runPace: 300 }), ...more });
  const ids = () => past.view().list.map(({ id }) => id).sort();
  const files = () => coros.calls.filter(([, name]) => name === "downloadActivityFitFiles").length;
  beforeEach(async () => {
    coros = server();
    d = phone(coros);
    await d.signIn();
    saved = kept = null;
    past = createPast({ read: () => saved, write: (state) => void (saved = structuredClone(state)), note() {}, load: async () => [], today: () => today });
  });

  test("brings 90 days once, and then only what is new", async () => {
    // So many that one answer leaves some out
    coros.workouts = Array.from({ length: 30 }, (_, i) => workout(String(1000 + i), before(3 * i)));
    coros.workouts.push(workout("1", before(DAYS + 5)));
    const store = open();
    assert.equal(store.due(), true);
    assert.equal(await load(store), 30);
    assert.deepEqual([ids().length, files(), store.view().since, store.view().progress, store.due()], [30, 30, before(DAYS - 1), null, false]);
    assert.equal(ids().includes("coros-1"), false);
    // Again after a new start, with one more
    const again = open();
    coros.workouts.push(workout("2000", today));
    const asked = coros.calls.length;
    coros.now += 61 * 60_000;
    await again.open();
    assert.equal(again.due(), true);
    assert.equal(await load(again), 1);
    assert.equal(coros.calls.length, asked + 2);
    assert.deepEqual(coros.calls.at(-2)[2], { startDate: before(14).replaceAll("-", ""), endDate: "20261220" });
    assert.equal(again.view().since, before(DAYS - 1));
  });
  test("keeps to the files that COROS gives in a day, the newest first", async () => {
    coros.workouts = Array.from({ length: FILES + 5 }, (_, i) => workout(String(1000 + i), before(i)));
    const store = open();
    await assert.rejects(load(store), /The rest comes tomorrow/);
    assert.deepEqual([files(), ids().length, store.view().since], [FILES, FILES, before(FILES - 1)]);
    await assert.rejects(load(store), /tomorrow/);
    assert.equal(files(), FILES);
    coros.now += DAY + 1;
    assert.equal(await load(store), 5);
    assert.equal(store.view().since, before(DAYS - 1));
  });
  test("leaves out what Aero or Intervals.icu has, and what has no file", async () => {
    coros.workouts = [workout("1", before(1)), workout("2", before(2)), { ...workout("3", before(3)), file: undefined }, { ...workout("4", before(4)), file: fit({ start: at(before(4)), seconds: 0, meters: 0, rows: [] }) }];
    const known = () => [{ start: new Date(at(before(1)) + 9000).toISOString(), seconds: 1700 }];
    const store = open();
    await assert.rejects(load(store, { known }), /No such activity/);
    assert.deepEqual([ids(), store.view().since, files()], [["coros-2"], before(2), 3]);
    for (let i = 0; i < 2; i++) await load(store, { known }).catch(() => {});
    assert.deepEqual([files(), store.view().since], [5, before(DAYS - 1)]);
    await load(store, { known });
    assert.equal(files(), 5);
    // Once Intervals.icu is disconnected, the first one comes too.
    await load(store);
    assert.deepEqual(ids(), ["coros-1", "coros-2"]);
  });
  test("a workout that was deleted there goes here too", async () => {
    coros.workouts = [workout("1", before(1)), workout("2", before(2)), workout("3", before(3), { sport: "swimming", more: [{ sport: "running", start: at(before(3)) + 1800_000, seconds: 600, meters: 2000 }] })];
    const store = open();
    await load(store);
    assert.deepEqual(ids(), ["coros-1", "coros-2", "coros-3", "coros-3-2"]);
    coros.workouts = coros.workouts.slice(0, 1);
    await load(store);
    assert.deepEqual(ids(), ["coros-1"]);
    // The newest day can have another date there.
    coros.workouts = [];
    await load(store, { all: true });
    assert.deepEqual(ids(), []);
  });
  test("a ride keeps its seconds for the plan, for four weeks", async () => {
    const rows = Array.from({ length: 1800 }, () => [200, 140, 90]);
    coros.workouts = [workout("1", before(1), { sport: "cycling", rows }), workout("2", before(40), { sport: "cycling", rows }), workout("3", before(2))];
    const store = open();
    await load(store, { profile: () => ({ ftp: 200 }) });
    const { rides } = store.view();
    assert.deepEqual(Object.keys(rides), ["coros-1"]);
    const activity = past.view().list.find(({ id }) => id === "coros-1");
    assert.deepEqual([activity.tss, activity.intensity], [50, 100]);
    const streams = Object.fromEntries(["time", "watts", "heartrate", "cadence"].map((name, i) => [name, rides["coros-1"].samples.map((s) => s[i])]));
    const { log } = asPlanned(activity, streams, { id: "w", name: "Steady", durationSec: 1800, durationMin: 30, tss: 50, intervals: [{ durationSec: 1800, pctFtp: 100, name: "Work" }] }, 200);
    assert.deepEqual([log.id, log.avgWatts, sourceOf(log), sourceOf({ id: outsideId({ id: "i5" }) })], ["icu-coros-1", 200, "COROS", "Intervals.icu"]);
  });
  test("stops for a ride, and without a connection it tries again", async () => {
    coros.workouts = Array.from({ length: 12 }, (_, i) => workout(String(1000 + i), before(i)));
    const store = open();
    let left = 9;
    await load(store, { stopped: () => left-- <= 0 });
    assert.ok(files() < 12 && ids().length === files(), `${files()} ${ids().length}`);
    assert.equal(store.view().since, before(files() - 1));
    const { http } = coros;
    coros.http = () => {
      throw Error("offline");
    };
    await assert.rejects(load(store), /Could not reach COROS/);
    assert.equal(store.due(), true);
    coros.http = http;
    await load(store);
    assert.equal(ids().length, 12);
  });
  test("disconnecting takes them away, and another login starts over", async () => {
    coros.workouts = [workout("1", before(1))];
    const store = open();
    await store.begin("account 1");
    await load(store);
    assert.equal(store.of(), "account 1");
    await store.clear();
    assert.deepEqual([ids(), store.view().since, kept.seen, kept.got.length], [[], "", {}, 1]);
    await load(store);
    assert.deepEqual(ids(), ["coros-1"]);
  });
});
