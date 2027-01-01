// The Android app's Intervals.icu client and key storage. Requests match
// tests/test_aero.py. Nothing here touches the network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { installBridge } from "../mobile/bridge.ts";
import { athleteProfile, createIntervals } from "../mobile/intervals.ts";
import { createService } from "../mobile/service.ts";

const ICU = "https://intervals.icu/api/v1/athlete/0";

function client(answer) {
  const sent = [];
  const call = createIntervals(async (request) => {
    sent.push(request);
    if (answer instanceof Error) throw answer;
    return typeof answer === "number" ? { status: answer, data: "" } : { status: 200, data: answer };
  });
  return { sent, call };
}

test("athlete profiles match the Python service", () => {
  const { athletes } = JSON.parse(
    readFileSync(new URL("./vectors/intervals.json", import.meta.url)),
  );
  for (const [data, expected] of athletes)
    assert.deepEqual(athleteProfile(data), expected, JSON.stringify(data));
  assert.throws(() => athleteProfile([]), /Invalid athlete profile/);
});

test("requests carry the key as basic auth and never follow redirects", async () => {
  const { call, sent } = client({ name: "Rider", email: "private" });
  assert.deepEqual(await call("athlete", { key: " sample " }), { name: "Rider" });
  assert.equal(sent[0].url, ICU);
  assert.equal(sent[0].method, "GET");
  assert.equal(sent[0].disableRedirects, true);
  assert.equal(
    sent[0].headers.Authorization,
    "Basic " + Buffer.from("API_KEY:sample").toString("base64"),
  );
  await assert.rejects(call("athlete", { key: "  " }), /Enter the Intervals\.icu API key/);
  assert.equal(sent.length, 1);
});

test("wellness", async () => {
  const { call, sent } = client({ ctl: 45, hrv: 60, restingHR: 52, sleepSecs: 26000, comments: "private" });
  assert.deepEqual(await call("wellness", { key: "k", day: "2026-12-15" }), {
    ctl: 45, atl: null, restingHR: 52, weight: null, hrv: 60, sleepSecs: 26000, rampRate: null,
  });
  assert.equal(sent[0].url, ICU + "/wellness/2026-12-15");
  await assert.rejects(call("wellness", { key: "k", day: "../x" }), /Invalid date/);
  await assert.rejects(client(null).call("wellness", { key: "k", day: "2026-12-15" }), /No wellness/);
});

test("wellness of the days before, for what is normal", async () => {
  const sent = [];
  const answers = [
    { status: 200, data: { hrv: 60 } },
    { status: 200, data: [{ id: "2026-12-13", hrv: 64, restingHR: 50, sleepSecs: 27000, ctl: 51.5, atl: 60, ctlLoad: 80, comments: "private" }, { id: "2026-12-14" }, { id: "2026-12-15", hrv: 60 }] },
    { status: 200, data: { hrv: 60 } },
    { status: 500, data: "" },
    { status: 200, data: { hrv: 60 } },
  ];
  const call = createIntervals(async (options) => (sent.push(options.url), answers[sent.length - 1]));
  const body = { key: "k", from: "2026-10-16", day: "2026-12-15" };
  const { past, hrv } = await call("wellness", body);
  assert.equal(hrv, 60);
  assert.deepEqual(past, [
    { day: "2026-12-13", hrv: 64, restingHR: 50, sleepSecs: 27000, ctl: 51.5, atl: 60, load: 80 },
    { day: "2026-12-14", hrv: null, restingHR: null, sleepSecs: null, ctl: null, atl: null, load: null },
  ]);
  assert.equal(sent[1], ICU + "/wellness?oldest=2026-10-16&newest=2026-12-15");
  assert.deepEqual((await call("wellness", body)).past, [], "today counts without it");
  await assert.rejects(call("wellness", { ...body, from: "../x" }), /Invalid date/);
});

test("activities", async () => {
  const { call, sent } = client([
    { id: 7, start_date_local: "2026-12-14T18:00:00", start_date: "2026-12-14T23:00:00Z", type: "VirtualRide", trainer: true, icu_training_load: 61, moving_time: 3600, icu_rpe: 6, icu_intensity: 74.2, notes: "private", distance: 30000.5, icu_distance: 29000, calories: 610, stream_types: ["time", "watts"] },
    { id: "i8", start_date_local: "2026-12-15T07:00:00", name: "Commute", icu_distance: 5000 },
    { id: 9 },
  ]);
  assert.deepEqual(await call("activities", { key: "k", from: "2026-09-23", day: "2026-12-21" }), [
    { id: "7", day: "2026-12-14", start: "2026-12-14T23:00:00Z", name: "VirtualRide", tss: 61, seconds: 3600, rpe: 6, intensity: 74.2, type: "VirtualRide", trainer: true, source: null, meters: 30000.5, kcal: 610, map: false },
    { id: "i8", day: "2026-12-15", start: "2026-12-15T07:00:00", name: "Commute", tss: null, seconds: null, rpe: null, intensity: null, type: null, trainer: false, source: null, meters: 5000, kcal: null, map: true },
  ]);
  assert.equal(sent[0].url, ICU + "/activities?oldest=2026-09-23&newest=2026-12-21");
});

test("years of activities come with fewer fields", async () => {
  const row = { id: 7, start_date_local: "2016-12-14T18:00:00", type: "Run", moving_time: 3600 };
  const body = { key: "k", from: "2016-01-01", day: "2016-12-31", brief: true };
  const short = client([row]);
  assert.equal((await short.call("activities", body))[0].seconds, 3600);
  assert.equal(short.sent.length, 1);
  const url = new URL(short.sent[0].url);
  assert.equal(url.searchParams.get("oldest"), "2016-01-01");
  assert.ok(url.searchParams.get("fields").split(",").includes("stream_types"));
  // Should Intervals.icu leave out the days, the whole rows are next.
  const sent = [];
  const call = createIntervals(async ({ url }) => (sent.push(url), { status: 200, data: url.includes("fields") ? [{ id: 7 }] : [row] }));
  assert.equal((await call("activities", body)).length, 1);
  assert.equal(sent[1], ICU + "/activities?oldest=2016-01-01&newest=2016-12-31");
});

test("the seconds of a ride", async () => {
  const { call, sent } = client([
    { type: "time", data: [0, 1, 2], valueType: "x" },
    { type: "watts", data: [100, null, 210] },
    { type: "latlng", data: [57.01, 57.02, 57.03], data2: [9.97, 9.98, 9.99] },
    { type: "cadence", data: null },
  ]);
  assert.deepEqual(await call("streams", { key: "k", id: "i123" }), { time: [0, 1, 2], watts: [100, null, 210] });
  assert.equal(sent[0].url, "https://intervals.icu/api/v1/activity/i123/streams.json?types=time,watts,heartrate,cadence,velocity_smooth");
  await assert.rejects(call("streams", { key: "k", id: "../athlete" }), /Unknown ride/);
  assert.deepEqual(await client(null).call("streams", { key: "k", id: "7" }), {});
});

test("the places of an activity", async () => {
  const { call, sent } = client({ bounds: [[57, 9], [58, 10]], latlngs: [[57.01, 9.97], null, [57.02, null], [57.03, 9.99]], weather: {} });
  assert.deepEqual(await call("track", { key: "k", id: "i123" }), [[57.01, 9.97], [57.03, 9.99]]);
  assert.equal(sent[0].url, "https://intervals.icu/api/v1/activity/i123/map");
  await assert.rejects(call("track", { key: "k", id: "../athlete" }), /Unknown ride/);
  for (const none of [null, {}, { latlngs: null }]) assert.deepEqual(await client(none).call("track", { key: "k", id: "7" }), []);
});

test("the plan goes to the calendar, and nothing else there changes", async () => {
  const { there, body, created, removed } = JSON.parse(readFileSync(new URL("./vectors/calendar.json", import.meta.url)));
  const sent = [];
  const call = createIntervals(async (request) => (sent.push(request), { status: 200, data: request.method === "GET" ? there : [] }));
  assert.deepEqual(await call("calendar", { key: "k", ...body }), { added: 2, removed: 3 });
  assert.deepEqual(sent.map(({ method, url, data }) => [method, url.replace(ICU, ""), data]), [
    ["GET", "/events?oldest=2027-01-04&newest=2028-05-18&category=WORKOUT", undefined],
    ["POST", "/events/bulk?upsert=true&upsertOnUid=false&updatePlanApplied=false", created],
    ["PUT", "/events/bulk-delete", removed],
  ]);
  assert.ok(sent.every((r) => r.disableRedirects && r.headers.Authorization));
  assert.equal(sent[1].headers["Content-Type"], "application/json");
  // Nothing to do, nothing to send.
  const same = client([{ id: 1, external_id: body.events[0].id }]);
  assert.deepEqual(await same.call("calendar", { key: "k", ...body, events: [body.events[0]] }), { added: 0, removed: 0 });
  assert.equal(same.sent.length, 1);
  // Many of them go in parts.
  const many = Array.from({ length: 120 }, (_, i) => ({ ...body.events[0], id: `aero-2027-02-01.run-${i}` }));
  const big = client([]);
  assert.equal((await big.call("calendar", { key: "k", ...body, events: many })).added, 120);
  assert.deepEqual(big.sent.slice(1).map((r) => r.data.length), [50, 50, 20]);
  for (const wrong of [{ id: "mine" }, { day: "../x" }, { type: "Note" }]) {
    const none = client([]);
    await assert.rejects(none.call("calendar", { key: "k", ...body, events: [{ ...body.events[0], ...wrong }] }), /Unknown workout|Invalid date/);
    assert.equal(none.sent.length, 0);
  }
  await assert.rejects(client({ error: "x" }).call("calendar", { key: "k", ...body }), /Unexpected answer/);
  await assert.rejects(client(403).call("calendar", { key: "k", ...body }), /refused the API key/);
});

test("upload sends the ride as a TCX file", async () => {
  const ride = { key: "k", name: "Zone 2 & más", rpe: 6, tcx: "<tcx>é</tcx>".repeat(3000) };
  const { call, sent } = client(201);
  assert.deepEqual(await call("upload", ride), { duplicate: false });
  const { url, method, headers, dataType, data } = sent[0];
  assert.equal(method, "POST");
  assert.equal(headers["Content-Type"], "multipart/form-data");
  assert.equal(dataType, "formData");
  const params = new URL(url).searchParams;
  assert.deepEqual([...params], [
    ["name", "Zone 2 & más"], ["device_name", "Aero"], ["description", "Indoor ride • RPE 6/10"],
  ]);
  assert.equal(data.length, 1);
  const { value, ...file } = data[0];
  assert.deepEqual(file, { type: "base64File", key: "file", fileName: "aero.tcx", contentType: "application/xml" });
  assert.equal(Buffer.from(value, "base64").toString(), ride.tcx);
  assert.deepEqual(await client(200).call("upload", ride), { duplicate: true });
  await assert.rejects(client(500).call("upload", ride), /HTTP 500.*stays on this device/);
});

test("failures explain themselves and never repeat the key", async () => {
  const say = async (answer) => {
    const service = createService({}, { intervals: client(answer).call });
    return service.call("athlete", { key: "sample" }).catch((e) => e.message);
  };
  const native = (code) => Object.assign(new Error("failed for key sample"), { code });
  assert.match(await say(403), /^Athlete • Intervals\.icu refused the API key \(HTTP 403\)/);
  assert.match(await say(302), /^Athlete • Provider returned HTTP 302/);
  assert.match(await say("<html>"), /^Athlete • Unexpected answer/);
  assert.match(await say(native("UnknownHostException")), /^Athlete • Could not reach Intervals\.icu/);
  assert.match(await say(native("SocketTimeoutException")), /^Timed out/);
  assert.doesNotMatch(await say(native("SSLException")), /sample/);
});

test("saved keys go through the vault", async () => {
  let value = null;
  const page = {};
  installBridge(page, {
    get: async () => ({ value }),
    set: async (o) => void (value = o.value),
    clear: async () => void (value = null),
  });
  assert.equal((await page.aero.displays()).vault, true);
  assert.deepEqual(await page.aero.secrets(), {});
  const data = { provider: "Local", providers: {}, intervals: "sample" };
  assert.equal(await page.aero.save(data), true);
  assert.deepEqual(await page.aero.secrets(), data);
  assert.equal(await page.aero.save(null), true);
  assert.equal(value, null);
  installBridge(page);
  assert.equal((await page.aero.displays()).vault, false);
  assert.equal(await page.aero.save(data), false);
});
