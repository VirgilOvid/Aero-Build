// Linux desktop, disposable profile and synthetic sources. No live trainer or API key.
import { _electron as electron } from "playwright-core";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { skipSetup } from "./first-start.mjs";

const dir = mkdtempSync(join(tmpdir(), "aero-linux-"));
const launch = async (exe) =>
  electron.launch({
    executablePath:
      exe || join(process.cwd(), "node_modules/electron/dist/electron"),
    args: [
      ...(exe ? [] : ["."]),
      "--ozone-platform=x11",
      "--disable-gpu",
      "--mute-audio",
    ],
    chromiumSandbox: true,
    env: { ...process.env, AERO_TEST: dir, AERO_MEDIA_FIXTURE: "1" },
  });
let app;
try {
  if (process.env.AERO_PREVIOUS) {
    app = await launch(process.env.AERO_PREVIOUS);
    const prev = await app.firstWindow();
    await prev.getByText("Today's Smart Coach", { exact: true }).waitFor();
    if (process.env.AERO_EXPECT_UPDATE) {
      await prev.getByRole("button", { name: "Settings", exact: true }).click();
      await prev.getByRole("button", { name: "Check for updates" }).click();
      const message = "New version: " + process.env.AERO_EXPECT_UPDATE;
      await prev
        .getByText(message, { exact: true })
        .waitFor({ timeout: 20000 });
      console.log("Previous build detected", process.env.AERO_EXPECT_UPDATE);
    }
    await prev.evaluate(async () => {
      const profile = JSON.parse(localStorage.getItem("aero:profile"));
      // 0.4.3+ restores the rider file before reading browser preferences.
      // Seed the same store that the previous version actually uses.
      if (window.aero?.savePreference) {
        await window.aero.savePreference("profile", { ...profile, ftp: 219 });
        await window.aero.savePreference("plans", { "2027-02-03": "custom" });
        return;
      }
      localStorage.setItem(
        "aero:profile",
        JSON.stringify({ ...profile, ftp: 219 }),
      );
      localStorage.setItem(
        "aero:plans",
        JSON.stringify({ "2027-02-03": "custom" }),
      );
    });
    await app.close();
  }
  app = await launch(process.env.AERO_EXECUTABLE);
  const w = await app.firstWindow();
  w.setDefaultTimeout(16000);
  await skipSetup(w);
  const click = (name) =>
    w.getByRole("button", { name, exact: true }).first().click();
  const visible = (t) => w.getByText(t, { exact: false }).first().waitFor();
  const settings = async (group) => {
    await w.locator('[data-pad-page="settings"]').click();
    await w
      .getByRole("group", { name: "Settings", exact: true })
      .getByRole("button", { name: group, exact: true })
      .click();
  };
  const icu = w.locator(".menu", { has: w.getByRole("heading", { name: "Intervals.icu" }) });
  await w.getByRole("button", { name: "Start ride", exact: true }).waitFor();
  if (process.env.AERO_PREVIOUS) {
    await settings("Profile");
    const ftp = w.locator(".menu-row", { has: w.getByText("FTP", { exact: true }) }).locator("input");
    assert.equal(await ftp.inputValue(), "219");
    assert.equal(
      (await w.evaluate(() => window.aero.readProfile())).plans["2027-02-03"],
      "custom",
    );
    console.log("Previous Linux build migrated profile and plan");
  }
  if (process.env.AERO_CHECK_UPDATES) {
    await settings("About");
    await click("Check for updates");
    await visible("Up to date");
    console.log("Private GitHub release check passed");
  }
  assert.ok(
    (await w.evaluate(() => window.aero.displays())).vault,
    "Unlock the Linux keyring",
  );
  await w.route("**/api/wellness", (r) =>
    r.fulfill({
      json: { ctl: 31, atl: 29, hrv: 71, sleepSecs: 25200, restingHR: 50 },
    }),
  );
  await w.route("**/api/activities", (r) => r.fulfill({ json: [] }));
  let profiles = 0;
  await w.route("**/api/athlete", (r) => {
    profiles++;
    return r.fulfill({ json: { ftp: 310 } });
  });
  await w.route("**/api/upload", (r) => r.abort());
  await settings("Connections");
  await w.getByLabel("Use Intervals.icu").check();
  await icu.getByLabel("API key").fill("test-icu-linux");
  await icu.getByRole("button", { name: /^Connect/ }).click();
  await visible("Fitness 31 · Fatigue 29");
  const vault = join(dir, "credentials.bin");
  for (let n = 0; n < 40 && !existsSync(vault); n++) await w.waitForTimeout(100);
  assert.ok(!readFileSync(vault).includes("test-icu-linux"));
  profiles = 0; // Connect reads the profile, the start of Aero doesn't.
  await w.reload();
  await settings("Connections");
  await visible("HRV 71 ms · Resting HR 50");
  assert.equal(profiles, 0);
  assert.ok(
    !readFileSync(join(dir, "rider-v1.json")).includes("test-icu-linux"),
  );
  await click("Disconnect");
  await w.getByText("HRV 71 ms").waitFor({ state: "detached" });
  const keys = () => w.evaluate(async () => JSON.stringify(await window.aero.secrets()));
  for (let n = 0; n < 40 && (await keys()).includes("test-icu-linux"); n++) await w.waitForTimeout(100);
  assert.ok(!(await keys()).includes("test-icu-linux"));
  console.log(
    "Encrypted persistence, startup refresh without profile writes and Disconnect passed",
  );
  // The model that Connect finds is saved with the key.
  await w.route("**/api/coach", (r) =>
    r.fulfill({
      json: r.request().postDataJSON().list
        ? { models: ["large-model", "mini-model"] }
        : { model: "mini-model", minutes: 45 },
    }),
  );
  const coach = w.locator(".menu", { has: w.getByRole("heading", { name: "AI coach" }) });
  await w.getByLabel("Use an AI coach").check();
  await w.getByLabel("Service").selectOption("OpenAI");
  await coach.getByLabel("API key").fill("test-coach-linux");
  await coach.getByRole("button", { name: "Connect", exact: true }).click();
  await visible("Connected • mini-model");
  for (let n = 0; n < 40 && !(await keys()).includes("mini-model"); n++) await w.waitForTimeout(100);
  const stored = JSON.parse(await keys());
  assert.equal(stored.provider, "OpenAI");
  assert.equal(stored.providers.OpenAI.key, "test-coach-linux");
  assert.equal(stored.providers.OpenAI.model, "mini-model");
  await coach.getByRole("button", { name: "Remove key" }).click();
  for (let n = 0; n < 40 && (await keys()).includes("test-coach-linux"); n++) await w.waitForTimeout(100);
  assert.ok(!(await keys()).includes("test-coach-linux"));
  await w.getByLabel("Use an AI coach").uncheck();
  console.log("The coach's key and model are saved and removed");
  await settings("Ride");
  await w.getByLabel("Start by pedaling").check();
  await w.getByLabel("Resume by pedaling").check();
  await w.getByLabel("Detect riding by").selectOption("rpm");
  const trackAudio = () =>
    w.evaluate(() => {
      window.tones = [];
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...args) {
        window.tones.push([this.frequency.value, this.context.state]);
        return start.call(this, ...args);
      };
    });
  await trackAudio();
  await click("Test");
  await w.waitForTimeout(2350);
  const tones = await w.evaluate(() => window.tones);
  assert.deepEqual(
    tones.map((t) => t[0]),
    [820, 820, 1100],
  );
  assert.ok(tones.every((t) => t[1] === "running"));
  console.log("Audio preview emitted 3 tones in a running audio context");
  await w.locator('[data-pad-page="today"]').click();
  const initial = await w.evaluate(
    async () =>
      await (
        await fetch("/api/status", {
          method: "POST",
          headers: { "X-Aero": "1", "Content-Type": "application/json" },
          body: "{}",
        })
      ).json(),
  );
  const state = {
    ...initial,
    devices: { power: "Pedals", cadence: "Crank" },
    route: { ...initial.route, mode: "free", watts: "power" },
    sources: { rpm: "cadence", watts: "power" },
    watts: 190,
    rpm: 80,
    ageMs: { rpm: 10, watts: 20 },
  };
  let first = 0,
    paused = 0;
  const starts = [];
  await w.route("**/api/status", (r) => {
    if (!first) first = Date.now();
    return r.fulfill({ json: state });
  });
  let lost = false;
  await w.route("**/api/control", (r) => {
    const data = r.request().postDataJSON();
    if (data.start) starts.push({ at: Date.now(), motion: data.motion });
    state.owner = data.watts !== null;
    if (lost && state.owner)
      return r.fulfill({ status: 400, json: { error: "Power signal lost" } });
    return r.fulfill({ json: state });
  });
  await click("Start ride");
  await click("Skip");
  await visible("Not started");
  await visible(/^Starts in \d+ s$/);
  await w.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await w.waitForTimeout(1350);
  assert.ok(starts[0].at - first >= 9900);
  await click("Pause");
  // The rider asked for it. It takes a stop before pedaling resumes the ride.
  await visible("Stop, then pedal to resume");
  await w.waitForTimeout(5500);
  assert.equal(starts.length, 1);
  Object.assign(state, { watts: 0, rpm: 0 });
  await visible(/^Pedal to resume$/);
  Object.assign(state, { watts: 190, rpm: 80 });
  paused = Date.now();
  await visible(/^Resumes in \d s$/);
  await w.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await w.waitForTimeout(1100);
  assert.ok(starts[1].at - paused >= 4900);
  assert.deepEqual(
    starts.map((x) => x.motion),
    ["rpm", "rpm"],
  );
  console.log(
    "Start and resume elapsed ms",
    starts[0].at - first,
    starts[1].at - paused,
  );
  lost = true;
  await visible("Power signal lost");
  lost = false;
  await w.waitForTimeout(6200);
  assert.equal(starts.length, 2);
  console.log("Power loss remained paused after recovery");
  // Shorten the first remaining interval in the isolated checkpoint.
  await w.evaluate(async () => {
    async function record(action, data) {
      const r = await fetch("/api/record", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Aero": "1" },
        body: JSON.stringify({ action, id: "pending", data }),
      });
      if (!r.ok) throw Error("Checkpoint request failed");
      return r.json();
    }
    const saved = await record("get");
    if (!saved.samples.every((row) => row[1] === 190))
      throw Error("Meter power not preserved");
    saved.intervals[0].durationSec = saved.elapsedSec + 5;
    await record("put", saved);
  });
  await w.reload();
  await visible("Unfinished ride");
  await trackAudio();
  await click("Resume paused");
  await w
    .getByText(/^190\s*W$/)
    .first()
    .waitFor();
  await click("Resume");
  await w.waitForTimeout(5500);
  assert.deepEqual(
    await w.evaluate(() => window.tones.map((row) => row[0])),
    [820, 820, 1100],
  );
  console.log(
    "Recorded independent power and verified three scheduled interval tones in Web Audio",
  );
  // The buttons rest while riding, until the mouse moves.
  await w.mouse.move(400, 300);
  await w.mouse.move(430, 300);
  await click("Pause");
} finally {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
}
