import { _electron as electron } from "playwright-core";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "aero-test-"));
const env = { ...process.env, AERO_TEST: dir, AERO_MEDIA_FIXTURE: "1", AERO_ICU_APP: "" };
const exe = process.env.AERO_EXECUTABLE;
const args = [
  ...(exe ? [] : ["."]),
  ...(process.platform === "linux"
    ? ["--ozone-platform=x11", "--disable-gpu", "--force-device-scale-factor=1"]
    : []),
];
const app = await electron.launch({
  executablePath:
    exe ||
    join(
      process.cwd(),
      "node_modules/electron/dist",
      { win32: "electron.exe", darwin: "Electron.app/Contents/MacOS/Electron" }[process.platform] ?? "electron",
    ),
  args,
  env,
  chromiumSandbox: true,
  timeout: 20000,
});
/** Stands in for the account server, behind account.py. */
const account = { email: null, asked: [] };
await app.context().route("**/api/account", (route) => {
  const { action, email, server, ...sent } = route.request().postDataJSON();
  account.asked.push(action);
  account.sent = sent;
  if (action === "login") account.logins?.push({ action, ...sent });
  if (action === "report") account.report = sent.fault;
  if (action === "sign-in" || action === "recover") Object.assign(account, { email, server });
  if (action === "sign-out") account.email = null;
  const answers = {
    status: { email: account.email, account: account.email && "A" },
    "sign-in": { email, account: "A" },
    recover: { email, account: "A" },
    local: { rides: {}, workouts: {}, state: null },
    sync: { version: 0, changes: [], more: false, refused: [] },
    login: account.login,
    overview: {
      devices: [
        { id: "1", name: "Desk", platform: "desktop", seen: Date.now(), here: true },
        { id: "2", name: "Pixel", platform: "android", seen: Date.now(), here: false },
      ],
    },
  };
  return route.fulfill({ json: answers[action] ?? {} });
});
const errors = [];
const httpFailures = [];
try {
  const w = await app.firstWindow({ timeout: 15000 });
  w.on("pageerror", (err) => {
    console.error(err);
    errors.push(err.message);
  });
  // Without this, Playwright closes them, and nobody hears of them.
  w.on("dialog", (alert) => {
    errors.push("Alert: " + alert.message());
    void alert.accept().catch(() => {});
  });
  w.on("console", (msg) => {
    if (
      msg.type() !== "error" ||
      msg.text().startsWith("Failed to load resource:")
    )
      return;
    errors.push(msg.text().slice(0, 300));
  });
  w.on("response", (res) => {
    if (res.status() >= 400)
      httpFailures.push([new URL(res.url()).pathname, res.status()]);
  });
  await w.waitForLoadState("domcontentloaded");
  // The Macs on GitHub can take several times as long as a computer at home.
  w.setDefaultTimeout(process.env.CI ? 20000 : 5500);
  const shot = async (name) => {
    if (process.env.AERO_SHOTS)
      await w.screenshot({ path: join(process.env.AERO_SHOTS, name + ".png") });
  };
  await w.waitForTimeout(1300);
  console.log("profile", dir);
  const clickWait = (w, label) =>
    w.getByRole("button", { name: label, exact: true }).first().waitFor();
  const click = async (label) =>
    w.getByRole("button", { name: label, exact: true }).first().click();
  const desk = await w.evaluate(() => window.aero.displays());
  const b = (name) => w.getByRole("button", { name }).first();
  const waitText = (t) => w.getByText(t, { exact: false }).first().waitFor();
  const open = (page) => w.locator(`[data-pad-page="${page}"]`).first().click();
  /** One group of the settings. */
  const settings = async (group) => {
    await open("settings");
    await w
      .getByRole("group", { name: "Settings", exact: true })
      .getByRole("button", { name: group, exact: true })
      .click();
  };
  const part = (title) => w.locator(".menu", { has: w.getByRole("heading", { name: title }) });
  const savedRider = () => w.evaluate(() => JSON.parse(localStorage.getItem("aero:profile")));
  const key = async (name, modifiers = []) => {
    await app.evaluate(
      ({ BrowserWindow }, args) => {
        const main = BrowserWindow.getAllWindows().find(
          (m) => m.getTitle() === "Aero Trainer",
        );
        main.focus();
        for (const type of ["keyDown", "keyUp"])
          main.webContents.sendInputEvent({
            type,
            keyCode: args[0],
            modifiers: args[1],
          });
      },
      [name, modifiers],
    );
    await w.waitForTimeout(180);
  };
  const body = () => w.evaluate(() => document.body.innerText);
  // Exercise the renderer side of the controller bridge without real hardware.
  const navigate = async (key, quick = false) => {
    await app.evaluate(
      ({ BrowserWindow }, event) => {
        const main = BrowserWindow.getAllWindows().find(
          (m) => m.getTitle() === "Aero Trainer",
        );
        main.webContents.send("aero:event", event);
      },
      { type: "navigate", key, quick },
    );
    await w.waitForTimeout(100);
  };
  const windows = () =>
    app.evaluate(({ BrowserWindow, screen }) =>
      Object.fromEntries(
        BrowserWindow.getAllWindows().map((x) => [
          x.getTitle(),
          String(screen.getDisplayMatching(x.getBounds()).id),
        ]),
      ),
    );
  // The first start asks for the sport, and goes on to a plan.
  const setup = w.getByRole("dialog", { name: "Set up Aero" });
  const next = (name) => setup.getByRole("button", { name, exact: true }).click();
  await setup.waitFor();
  await shot("setup");
  await next("I have an account");
  assert.ok(await setup.getByRole("button", { name: "Sign in", exact: true }).isDisabled());
  await shot("setup-account");
  await next("Later");
  // A runner has no FTP and no weight to fill in.
  await next("Running");
  await next("Continue");
  await setup.getByRole("heading", { name: "Runner" }).waitFor();
  assert.equal(await setup.getByLabel("Weight").count() + await setup.getByLabel("FTP").count(), 0);
  // One race gives the paces. Its time can be typed in short.
  await next("Half");
  await setup.getByLabel("Race time").fill("145");
  await setup.getByLabel("Race time").press("Enter");
  await setup.getByText("Threshold", { exact: true }).waitFor();
  assert.equal(await setup.getByLabel("Race time").inputValue(), "1:45:00");
  assert.match(await setup.innerText(), /Step 2 of 4/);
  await shot("setup-runner");
  await next("Back");
  await next("Cycling");
  await next("Continue");
  // Intervals.icu is one of the rows.
  await setup.getByRole("button", { name: /^Connect Intervals.icu/ }).click();
  assert.ok(await setup.getByRole("button", { name: "Connect", exact: true }).isDisabled());
  await next("Back");
  // The rider's numbers. Nothing looks filled in before the rider did it.
  const go = setup.getByRole("button", { name: "Continue", exact: true });
  const weight = setup.getByLabel("Weight");
  assert.equal(await weight.inputValue(), "");
  assert.ok(await go.isDisabled());
  await next("Metric");
  await weight.fill("68,5");
  assert.ok(await go.isDisabled());
  // Without an FTP, the experience gives an estimate.
  await setup.getByLabel("Experience").selectOption("beginner");
  await setup.getByText("FTP until a ramp test: 125 W").waitFor();
  assert.ok(await go.isEnabled());
  await shot("setup-rider");
  await setup.getByLabel("FTP").fill("245");
  await next("Continue");
  const rider = await savedRider();
  assert.deepEqual(
    [rider.sport, rider.weightKg, rider.ftp, rider.saved, rider.imperial, rider.experience],
    ["ride", 68.5, 245, true, false, "beginner"],
  );
  await next("Back");
  assert.equal(await setup.getByLabel("FTP").inputValue(), "245");
  await setup.getByLabel("FTP").fill("200");
  await next("Continue");
  await next("No thanks"); // The account
  await setup.getByRole("heading", { name: "Make a plan?" }).waitFor();
  await shot("setup-plan");
  await next("Make a plan");
  await setup.waitFor({ state: "detached" });
  // A plan for a race starts from the running now, so it asks. A ride is only there if wanted.
  const firstPlan = w.getByRole("region", { name: "Make a plan" });
  const onward = firstPlan.getByRole("button", { name: "Continue" });
  const chosen = (days) => firstPlan.getByRole("group", { name: days }).locator("[aria-pressed=true]").allInnerTexts();
  await firstPlan.getByRole("button", { name: "Running", exact: true }).click();
  await onward.click();
  await firstPlan.getByText("Choose how much the runs are now.").waitFor();
  assert.ok(await onward.isDisabled());
  await firstPlan.getByLabel("Runs now").selectOption("0");
  await firstPlan.getByText(/Long run Sun/).waitFor();
  assert.ok(await onward.isEnabled());
  assert.deepEqual([await chosen("Run on"), await chosen("Ride on")], [["T", "T", "S"], []]);
  await firstPlan.getByLabel("Runs now").selectOption("3");
  assert.equal((await chosen("Run on")).length, 4);
  await shot("plan-run-days");
  await open("today");
  await w.getByRole("dialog", { name: "Discard changes?" }).getByRole("button", { name: "Discard" }).click();
  await firstPlan.waitFor({ state: "detached" });
  const shipPage = w.locator('[data-pad-page="ship"]');
  await settings("Connections");
  await w.getByLabel("Use Intervals.icu").uncheck();
  await w.getByLabel("Service").selectOption("Anthropic");
  await w.getByLabel("API key").fill("fixture-key");
  await shot("settings-coach");
  // The browser opens the provider's own page, and no other address.
  await app.evaluate(({ shell }) => {
    globalThis.pages = [];
    shell.openExternal = async (url) => void globalThis.pages.push(url);
  });
  await w.getByRole("button", { name: /^Get a key/ }).click();
  await w.evaluate(() => window.aero.openKeyPage("https://example.com"));
  await settings("About");
  await shot("settings-about");
  await w.getByRole("button", { name: "Privacy policy" }).click();
  assert.deepEqual(await app.evaluate(() => globalThis.pages), [
    "https://platform.claude.com/settings/keys",
    "https://accounts-production-4ac6ff4e.up.railway.app/privacy",
  ]);
  // An error asks once whether to send reports. One of the desktop's own part comes along.
  {
    const theirs = w.waitForEvent("pageerror");
    await app.evaluate(({ dialog }) => {
      globalThis.shown = [];
      dialog.showErrorBox = (title, text) => void globalThis.shown.push(text);
      setTimeout(() => { throw new RangeError("Anna’s ride"); });
    });
    await w.evaluate("void setTimeout(() => { null.steps; })\n//# sourceURL=trial.js");
    assert.match((await theirs).message, /reading 'steps'/);
    errors.pop();
    const question = w.getByRole("dialog", { name: "Send error reports?" });
    await question.waitFor();
    await shot("error-report");
    await question.getByRole("button", { name: "Send", exact: true }).click();
    await question.waitFor({ state: "detached" });
    while (!account.asked.includes("report")) await w.waitForTimeout(50);
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
    const { place, ...fault } = account.report;
    const system = { win32: "Windows", darwin: "Mac" }[process.platform] ?? "Linux";
    assert.deepEqual(fault, { version, app: "desktop", system, kind: "TypeError", text: "Cannot read properties of null (reading 'steps')" });
    assert.match(place[0], /^(eval )?trial\.js:1:\d+$/);
    assert.ok(await w.getByRole("switch", { name: /^Send error reports/ }).isChecked());
    const inMain = await w.evaluate(() => window.aero.faults());
    assert.deepEqual([inMain.length, inMain[0].kind, inMain[0].text, inMain[0].version], [1, "RangeError", "", version]);
    assert.match((await app.evaluate(() => globalThis.shown)).join(), /RangeError/);
  }
  await settings("Connections");
  // OpenStreetMap gets the name of the app, and nothing that is only for Aero's service.
  // The request stops here.
  const mapRequest = await app.evaluate(async ({ BrowserWindow, session }) => {
    const { webRequest } = session.defaultSession;
    const about = { urls: ["https://tile.openstreetmap.org/*"] };
    const headers = new Promise((done) => webRequest.onSendHeaders(about, (details) => done(details.requestHeaders)));
    await session.defaultSession.setProxy({ proxyRules: "127.0.0.1:9" });
    const page = BrowserWindow.getAllWindows()[0].webContents;
    await page.executeJavaScript(`new Promise((done) => {
      const picture = new Image();
      picture.onload = picture.onerror = () => done();
      picture.src = "https://tile.openstreetmap.org/0/0/0.png";
    })`);
    const sent = await Promise.race([headers, new Promise((done) => setTimeout(done, 1000, {}))]);
    await session.defaultSession.setProxy({ mode: "system" });
    return sent;
  });
  assert.match(mapRequest["User-Agent"] ?? "", /^AeroIndoor\/\d+\.\d+\.\d+$/);
  assert.ok(!Object.keys(mapRequest).some((name) => /referer|x-aero/i.test(name)), Object.keys(mapRequest).join());
  await click("Remove key");
  await b("Remove key").waitFor({ state: "detached" });
  await open("today");
  const seen = async () => await w.locator("main").innerText();
  assert.doesNotMatch(await seen(), /HRV|Sleep/);
  // The space game waits for its switch.
  assert.equal(await shipPage.count(), 0);
  const colors = () =>
    w.evaluate(() => ["body", ".desk.app", ".nav-item[aria-current]"].map((s) => getComputedStyle(document.querySelector(s))).map((s) => [s.backgroundColor, s.color, s.fontFamily]));
  const look = await colors();
  assert.equal(look[1][0], "rgb(0, 0, 0)");
  await settings("Account and sync");
  const own = w.getByRole("region", { name: "Aero account" });
  await own.getByLabel("Email").fill(" Ada@Example.com ");
  await own.getByLabel("Password").fill("correct horse battery");
  await shot("account-sign-in");
  await own.getByRole("button", { name: "Sign in", exact: true }).click();
  await own.getByText("Synced just now").waitFor();
  await own.getByText("Pixel").waitFor();
  await shot("account");
  assert.equal(account.email, "ada@example.com");
  assert.match(account.server, /^https:/);
  assert.ok(account.asked.includes("sync"));
  await own.getByRole("button", { name: /^Change password/ }).click();
  await own.getByRole("button", { name: "Back", exact: true }).click();
  await own.getByRole("button", { name: /^Sign out Rides/ }).click();
  await own.getByText("I have one").waitFor();
  await settings("Connections");
  assert.equal(await w.getByLabel("Upload rides").count(), 0);
  await w.getByLabel("Use an AI coach").uncheck();
  assert.equal(await w.getByLabel("Service").count(), 0);
  // With both off, neither fitness numbers nor a coach. The plan stays.
  const page = async () => await w.locator("body").innerText();
  const FITNESS = /CTL|ATL|TSB|HRV|Sleep|Readiness|Fitness \d|Fatigue|Form [+\d-]/i;
  await open("today");
  assert.doesNotMatch(await page(), FITNESS);
  assert.doesNotMatch(await page(), /coach|API Keys/i);
  assert.match(await seen(), /This week\s+Make a plan/);
  assert.match(await seen(), /\d+ kcal/);
  await shot("today-both-off");
  await open("calendar");
  await click("Rides");
  await waitText("No rides yet");
  assert.doesNotMatch(await page(), FITNESS);
  assert.doesNotMatch(await page(), /Intervals\.icu/);
  await click("Month");
  await settings("Connections");
  await w.getByLabel("Use an AI coach").check();
  await w.getByLabel("Service").waitFor();
  assert.doesNotMatch(await page(), FITNESS);
  assert.equal(await w.getByLabel("API key").count(), 0);
  await w.getByLabel("Use Intervals.icu").check();
  await w.getByLabel("Use an AI coach").uncheck();
  await w.getByLabel("Upload rides").waitFor();
  assert.equal(await w.getByLabel("API key").count(), 1);
  assert.equal(await w.getByLabel("Service").count(), 0);
  await shot("connections-only-intervals");
  await open("today");
  assert.doesNotMatch(await page(), /coach/i);
  await settings("Connections");
  await w.getByLabel("Use an AI coach").check();
  await open("today");
  await shot("today");
  // Without a plan, there's a ride of each kind. A click makes it the ride of today.
  const others = w.locator(".others button");
  assert.deepEqual(await others.locator("small").allInnerTexts(), ["Endurance · 1 h", "Steady · 1 h", "Punchy · 1 h"]);
  const [suggestion, , punchy] = await others.locator("b").allInnerTexts();
  await others.nth(2).click();
  await w.locator(".hero-name", { hasText: punchy }).waitFor();
  assert.equal(await others.nth(2).getAttribute("aria-pressed"), "true");
  await others.first().click();
  await w.locator(".hero-name", { hasText: suggestion }).waitFor();
  // The chart takes what the rest of the page leaves, also after the window got smaller.
  const resize = (size) =>
    app.evaluate(({ BrowserWindow }, size) => {
      const main = BrowserWindow.getAllWindows().find((m) => m.getTitle() === "Aero Trainer");
      const before = main.getContentSize();
      main.setContentSize(...size);
      return before;
    }, size);
  const [across, high] = await resize([1280, 1000]);
  await w.waitForFunction(() => innerHeight === 1000 && document.querySelector("main").offsetHeight === 1000);
  const [, tall] = await resize([1280, 660]);
  assert.ok(tall > 660, "The window was " + tall);
  await w.waitForFunction(() => innerHeight === 660 && document.querySelector("main").offsetHeight === 660);
  await shot("today-smaller");
  // On a small screen the window starts too narrow for the three rides in a row below.
  await resize([Math.max(across, 1320), Math.max(high, 820)]);
  const plex = w.getByLabel("Open Plex", { exact: true });
  await plex.waitFor();
  await navigate("back");
  const focused = () => w.locator(":focus").innerText();
  assert.equal(await focused(), "Profile");
  const down = async (label, most) => {
    for (let n = 0; n < most && (await focused()) !== label; n++) await navigate("down");
    assert.equal(await focused(), label);
  };
  await down("Screens and Plex", 4);
  await navigate("a");
  // A goes on with the settings of the group, and B comes back to it.
  const enablePlex = w.getByLabel("Use a second screen for Plex");
  assert.equal(
    await enablePlex.evaluate((el) => document.activeElement === el),
    true,
  );
  await navigate("a");
  await w.getByLabel("Plex screen").waitFor({ state: "detached" });
  assert.equal(await w.getByRole("button", { name: "Open Plex" }).count(), 0);
  await navigate("a");
  await w.getByLabel("Plex screen").waitFor();
  await navigate("down");
  assert.equal(await focused(), "Open Plex");
  await navigate("b");
  assert.equal(await focused(), "Screens and Plex");
  await navigate("b");
  assert.equal(
    await w.locator(":focus").getAttribute("data-pad-page"),
    "settings",
  );
  await navigate("a");
  await down("Controls", 4);
  await navigate("a");
  await down("Controller", 12);
  await navigate("a");
  for (
    let n = 0;
    n < 25 &&
    (await w.locator(":focus").getAttribute("aria-label")) !== "First button";
    n++
  )
    await navigate("down");
  assert.equal(
    await w.locator(":focus").getAttribute("aria-label"),
    "First button",
  );
  await shot("pad-focus");
  await navigate("b");
  await navigate("lb");
  await clickWait(w, "Add a sensor");
  assert.equal(await focused(), "Add a sensor");
  // B closes a small menu, and leaves the page alone.
  await navigate("lb");
  await click("More");
  await navigate("down");
  assert.equal(await focused(), "Suggested today");
  await navigate("b");
  await w.getByText("Suggested today").waitFor({ state: "detached" });
  assert.equal(await focused(), "More");
  await open("library");
  const menu = (name) => w.getByRole("button", { name }).first();
  const shut = () => w.keyboard.press("Escape");
  // From the lowest level to the highest. Only a search has its best matches first.
  const cardLevels = async () => [...(await body()).matchAll(/Level ([\d.]+)/g)].map(([, level]) => +level);
  const climbs = (levels) => levels.every((level, i) => !i || level >= levels[i - 1]);
  assert.equal((await cardLevels()).length, 24);
  assert.ok(climbs(await cardLevels()));
  const sort = async () => {
    await click("More");
    const by = await w.getByLabel("Sort by").inputValue();
    await shut();
    return by;
  };
  assert.equal(await sort(), "level");
  await click("More");
  // Escape closes the open list of a menu, and leaves the panel around it open.
  await w.getByLabel("Source").click();
  await w.getByRole("option", { name: "Trainer tests" }).waitFor();
  await shut();
  await w.getByRole("option", { name: "Trainer tests" }).waitFor({ state: "hidden" });
  await w.getByLabel("Source").click();
  await w.getByRole("option", { name: "Trainer tests" }).click();
  for (const minutes of [15, 30, 45])
    await waitText("Trainer Check " + minutes);
  await shot("library-more");
  await shut();
  await click("Clear filters");
  const slider = (name) => w.getByRole("slider", { name, exact: true });
  const duration = slider("Length"),
    stress = slider("Training load (TSS)"),
    level = slider("Level");
  const changeRange = async (el, n) =>
    el.evaluate((control, v) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(control, String(v));
      control.dispatchEvent(new Event("input", { bubbles: true }));
    }, n);
  await click("Level");
  assert.equal(await level.getAttribute("aria-valuetext"), "Any");
  await changeRange(level, 4);
  assert.equal(await level.getAttribute("aria-valuetext"), "4 ± 1");
  await shut();
  await click("Length");
  assert.equal(await duration.getAttribute("aria-valuetext"), "Any");
  await changeRange(duration, 15);
  assert.equal(await duration.getAttribute("aria-valuetext"), "≤ 15 min");
  await changeRange(duration, 60);
  assert.equal(await duration.getAttribute("aria-valuetext"), "60 ± 15 min");
  await changeRange(duration, 240);
  assert.equal(await duration.getAttribute("aria-valuetext"), "≥ 4 h");
  await shut();
  await click("More");
  assert.equal(await stress.getAttribute("aria-valuetext"), "Any");
  await changeRange(stress, 60);
  await w.getByText("Exact range").click();
  const minimum = w.getByLabel("Minimum training load");
  await minimum.fill("41");
  await changeRange(stress, 15);
  assert.equal(await minimum.inputValue(), "");
  await shut();
  // The buttons say what is set.
  assert.equal(await menu(/^Level/).innerText(), "Level 4 ± 1");
  assert.equal(await menu(/^Length/).innerText(), "≥ 4 h");
  await click("Clear filters");
  assert.equal(await menu(/^Length/).innerText(), "Length");
  await w
    .getByLabel("Search workouts")
    .fill("45 min threshold or longer Sweet Spot");
  await waitText("Longer first");
  await shot("library");
  assert.equal(await sort(), "recommended");
  await click("More");
  await w.getByLabel("Sort by").selectOption("level");
  await shut();
  assert.ok(climbs(await cardLevels()));
  await click("Clear filters");
  await click("Length");
  await changeRange(duration, 105);
  await shut();
  const rideCards = w.locator("[data-workout-seconds]");
  await rideCards.first().waitFor();
  for (const card of await rideCards.all())
    assert.equal(await card.getAttribute("data-workout-seconds"), "6300");
  await click("Clear filters");
  await w
    .getByLabel("Search workouts")
    .fill("an hour thirty threshold effort");
  await waitText("Target 90 min · Threshold");
  await w.getByLabel("Search workouts").fill("Sagitta 90 min");
  await waitText("Sagitta");
  await rideCards.first().click();
  // The picture and the numbers, without a description.
  const ride = w.locator(".dialog");
  await ride.locator(".power-chart").waitFor();
  assert.match(await ride.locator(".facts").first().innerText(), /^(Threshold|Over-unders) .*\d+ kcal\s+Level \d/s);
  // The label follows the new intervals and comes back on returning to this length.
  const length = ride.getByRole("group", { name: "Length" });
  assert.equal(await length.innerText(), "1 h 30");
  const goal = await ride.locator(".facts b").first().innerText();
  await length.getByRole("button", { name: "Longer" }).click();
  assert.equal(await length.innerText(), "1 h 45");
  assert.match(await ride.locator(".facts b").first().innerText(), /^(Threshold|Over-unders)/);
  await length.getByRole("button", { name: "Shorter" }).click();
  assert.equal(await length.innerText(), "1 h 30");
  assert.equal(await ride.locator(".facts b").first().innerText(), goal);
  await ride.getByText("Workout structure and estimates").click();
  await ride.getByText("Estimated peak VO₂", { exact: false }).waitFor();
  await shot("prescription");
  await click("Close");
  // Runs and swims are there too. They need no plan, and get a day like a ride.
  const shelf = w.getByRole("group", { name: "Sport" });
  await shelf.getByRole("button", { name: "Swim" }).click();
  await w.locator(".card", { hasText: "Easy swim" }).waitFor();
  await shelf.getByRole("button", { name: "Run" }).click();
  assert.equal(await w.locator(".card").count(), 15);
  await shot("library-run");
  await w.locator(".card", { hasText: "Threshold" }).click();
  await length.getByRole("button", { name: "Longer" }).click();
  assert.equal(await length.innerText(), "50 min");
  await ride.getByText("Warm-up").waitFor();
  await shot("library-run-open");
  await click("Schedule");
  await w.locator(".week-picks button").nth(3).click();
  await w.getByRole("dialog").getByRole("button", { name: "Schedule", exact: true }).click();
  const chosenRuns = () =>
    w.evaluate(() => Object.values(JSON.parse(localStorage.getItem("aero:sessions")) ?? {}).filter((s) => s.own && !s.gone).map((s) => s.workout.replace(/\.\dx\d+$/, "") + (s.done ? " done" : "")));
  assert.deepEqual(await chosenRuns(), ["run.threshold.50"]);
  await click("Undo");
  assert.deepEqual(await chosenRuns(), []);
  // A runner has one on Today, and some to pick from.
  const sportIs = async (sport) => {
    await w.evaluate(async (sport) => {
      const { profile } = await window.aero.readProfile();
      await window.aero.savePreference("profile", { ...profile, sport });
    }, sport);
    await w.reload();
    await open("today");
  };
  await sportIs("run");
  await w.getByRole("heading", { name: "Easy run" }).waitFor();
  await w.locator(".others button", { hasText: "Fast" }).click();
  await w.getByRole("heading", { name: /^Fast/ }).waitFor();
  await shot("today-run");
  await click("Mark as done");
  await w.locator(".session-did").waitFor();
  assert.deepEqual(await chosenRuns(), ["run.fast.45 done"]);
  // It was longer than planned, and Progress has it.
  await w.getByLabel("Distance").fill("9.5");
  await w.getByLabel("Time").fill("52");
  await w.getByLabel("Time").blur();
  await waitText("52 of 45 min");
  await shot("today-run-done");
  await open("progress");
  await w.getByRole("heading", { name: "Running" }).waitFor();
  await waitText("9.5 km");
  await shot("progress-run");
  await open("today");
  await click("Undo");
  assert.equal(await w.locator(".session-did").count(), 0);
  await click("Change workout");
  await click("Choose from Library");
  await w.locator(".card", { hasText: "Short hills" }).click();
  await w.getByRole("dialog").getByRole("button", { name: /^Add to/ }).click();
  await w.getByRole("heading", { name: /^Short hills/ }).waitFor();
  assert.deepEqual(await chosenRuns(), ["run.hills.45.6"]);
  await click("Change workout");
  await click("Skip today");
  assert.deepEqual(await chosenRuns(), []);
  await sportIs("ride");
  await open("library");
  await w.getByLabel("Search workouts").fill("Sagitta");
  await rideCards.first().click();
  await click("Rename");
  await ride.getByLabel("Display name for all lengths").fill("Zenith");
  await click("Save name");
  await w.getByLabel("Search workouts").fill("Zenith");
  await rideCards.filter({ hasText: "Zenith" }).first().click();
  await length.getByRole("button", { name: "Longer" }).click();
  await ride.getByText("Zenith", { exact: true }).waitFor();
  await click("Rename");
  await click("Use default");
  await w.getByLabel("Search workouts").fill("an hour thirty threshold effort");
  await rideCards.nth(4).waitFor();
  // The same with the controller: down goes to the card below, and A opens the ride with
  // its main button ready.
  const card = (n) => rideCards.nth(n).evaluate((el) => document.activeElement === el);
  await rideCards.nth(1).focus();
  await navigate("down");
  assert.ok(await card(4));
  await navigate("up");
  assert.ok(await card(1));
  await navigate("right");
  assert.ok(await card(2));
  await navigate("a");
  assert.equal(await focused(), "Ride");
  await navigate("right");
  assert.equal(await focused(), "Schedule");
  await navigate("b");
  await ride.waitFor({ state: "detached" });
  assert.ok(await card(2));
  await navigate("a");
  await click("Similar");
  for (const kind of ["Easier", "Harder", "Shorter", "Longer", "Similar"]) {
    await click(kind);
    assert.equal(
      await w
        .getByRole("button", { name: kind, exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
  }
  await click("Back to results");
  await waitText("Target 90 min · Threshold");
  await click("Clear filters");
  await open("today");
  // The question before a ride. An easier ride is one tap away.
  const survey = w.getByRole("dialog", { name: "Feeling today?" });
  await click("Start ride");
  await survey.waitFor();
  assert.equal(await survey.getByLabel("Note to the coach").count(), 0);
  await w.keyboard.press("Escape");
  await survey.waitFor({ state: "detached" });
  await click("Start ride");
  await survey.getByRole("button", { name: "Tired" }).click();
  await shot("tired");
  await survey.getByRole("button", { name: /^Ride at 90%/ }).click();
  await waitText("No power yet");
  await waitText("90%");
  await key("Q");
  await click("Exit workout");
  await click("Confirm end");
  await settings("Account and sync");
  const panel = w.getByRole("region", { name: "Aero account" });
  await panel.getByLabel("Email").fill(" Ada@Example.com ");
  await panel.getByLabel("Password").fill("correct horse battery");
  await shot("account-sign-in");
  await panel.getByRole("button", { name: "Sign in", exact: true }).click();
  await panel.getByText("Synced just now").waitFor();
  await panel.getByText("Pixel").waitFor();
  await shot("account");
  assert.equal(account.email, "ada@example.com");
  assert.match(account.server, /^https:/);
  assert.ok(account.asked.includes("sync"));
  await panel.getByRole("button", { name: /^Change password/ }).click();
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await panel.getByRole("button", { name: /^Sign out Rides/ }).click();
  await panel.getByText("I have one").waitFor();
  await panel.getByRole("button", { name: "Forgot password?" }).click();
  await panel.getByRole("button", { name: "Send code" }).click();
  await panel.getByText("Emailed to ada@example.com").waitFor();
  assert.equal(account.sent.for, "password");
  await panel.getByLabel(/^Code/).fill("1234 5678");
  await panel.getByLabel(/^New password/).fill("another good one");
  await shot("account-code");
  await panel.getByRole("button", { name: "Save and sign in" }).click();
  await panel.getByText("Synced just now").waitFor();
  assert.ok(account.asked.includes("recover"));
  await panel.getByRole("button", { name: /^Sign out Rides/ }).click();
  await panel.getByRole("button", { name: "New", exact: true }).click();
  // No account without the terms.
  await panel.getByLabel("Email").fill("rider@example.com");
  await panel.getByLabel(/^Password/).fill("correct horse battery");
  const create = panel.getByRole("button", { name: "Continue", exact: true });
  assert.ok(await create.isDisabled());
  await panel.getByRole("switch", { name: /^Agree/ }).click();
  assert.ok(await create.isEnabled());
  await shot("account-new");
  await panel.getByRole("button", { name: "I have one" }).click();
  await shot("settings");
  await settings("Controls");
  await click("Workout Play / pause shortcut");
  await w.keyboard.press("Control+KeyJ");
  await w.waitForTimeout(200);
  const config = async () =>
    w.evaluate(async () => (await window.aero.displays()).config);
  assert.equal((await config()).workoutKeys.playPause, "Ctrl+KeyJ");
  await click("Plex HTPC");
  await click("Controller");
  await w
    .getByLabel("Plex HTPC A action", { exact: true })
    .selectOption("home");
  await w.waitForTimeout(150);
  assert.equal((await config()).htpcMap.a, "home");
  assert.equal((await config()).mediaMap.a, "playPause");
  await shot("pad");
  await click("Reset all controls");
  await w.waitForTimeout(150);
  assert.equal((await config()).workoutKeys.playPause, "Space");
  assert.equal((await config()).htpcMap.a, "select");
  await open("today");
  await click("Connect devices");
  await waitText("Trainer not connected");
  await shot("devices");
  await click("Choose sources");
  assert.equal(
    await w.getByLabel("Power source", { exact: true }).inputValue(),
    "trainer",
  );
  await settings("Screens and Plex");
  await click("Open Plex");
  await w.waitForTimeout(1550);
  const initial = await windows();
  console.log("placement", initial);
  if (desk.displays.length === 2) {
    assert.notEqual(initial["Aero Trainer"], initial["Aero Media"]);
    // With Workout set to Auto, explicitly selecting the primary output for
    // media must move the workout out of the way.
    await w
      .getByLabel("Plex screen", { exact: true })
      .selectOption(initial["Aero Trainer"]);
    await w.waitForTimeout(1750);
    const swapped = await windows();
    assert.equal(swapped["Aero Trainer"], initial["Aero Media"]);
    assert.equal(swapped["Aero Media"], initial["Aero Trainer"]);
    await click("Swap screens");
    await w.waitForTimeout(1500);
    assert.deepEqual(await windows(), initial);
  }
  const media = app.windows().find((x) => x !== w);
  assert.equal(
    await media.evaluate(() => !!window.aero || !!window.require),
    false,
  );
  await media.evaluate(async () => {
    const v = document.querySelector("video"),
      c = document.createElement("canvas");
    c.width = 120;
    c.height = 90;
    v.srcObject = c.captureStream(5);
    v.muted = true;
    v.volume = 0.5;
    setInterval(() => {
      const ctx = c.getContext("2d");
      ctx.fillRect(0, 0, 120, 90);
    }, 100);
    await v.play();
  });
  await settings("Profile");
  await click("Imperial");
  // The unit is part of the label.
  const field = (label) =>
    w.locator(".menu-row", { has: w.getByText(label, { exact: true }) }).locator("input");
  const holds = async (label, value) => {
    for (let n = 0; n < 40 && (await field(label).inputValue()) !== value; n++) await w.waitForTimeout(50);
    assert.equal(await field(label).inputValue(), value);
  };
  await holds("Weight", "151");
  await field("Weight").fill("175");
  await field("Weight").press("Enter");
  await click("Metric");
  await holds("Weight", "79.4");
  await click("Imperial");
  await shot("profile");
  await settings("Connections");
  const coach = part("AI coach"),
    icu = part("Intervals.icu");
  await w.getByLabel("Service").selectOption("Gemini");
  const test = () => coach.getByRole("button", { name: /^(Connect|Test the connection)$/ }).click();
  await test();
  await waitText("Enter the Gemini API key");
  // Exercise delayed, successful and failed provider results entirely locally.
  let releaseResponse;
  const held = new Promise((resolve) => {
    releaseResponse = resolve;
  });
  const oldProbe = Promise.withResolvers();
  await w.route("**/api/coach", async (r) => {
    const req = r.request().postDataJSON();
    assert.equal(req.provider, "Gemini");
    if (req.model === "old-model") {
      await oldProbe.promise;
      return r.fulfill({ json: { model: "old-model", minutes: 90 } });
    }
    if (req.note === "45 minutes sweet spot") await held;
    if (req.note === "Mir ist schwindlig")
      return r.fulfill({ json: { model: "test-model", health: "doctor", minutes: 45, focus: "threshold" } });
    if (req.note === "30 minutes recovery")
      return r.fulfill({
        status: 400,
        json: { error: "Usage limit reached (HTTP 429)" },
      });
    await r.fulfill({
      json: { model: "test-model", focus: "sweet", minutes: 45 },
    });
  });
  await coach.getByLabel("API key").fill("fixture-key");
  await coach.getByLabel("Model").fill("old-model");
  const probeStarted = w.waitForRequest("**/api/coach");
  await test();
  await probeStarted;
  await coach.getByLabel("Model").fill("test-model");
  await test();
  await waitText(/Connected • test-model • 45 min • \d+ ms/);
  oldProbe.resolve();
  await w.waitForTimeout(150);
  assert.doesNotMatch(await body(), /Connected • old-model/);
  await waitText("Connected • test-model");
  // The rider can also tell the coach. A failure still finds a workout.
  await open("today");
  await click("Start ride");
  const tell = async (note) => {
    await survey.getByLabel("Note to the coach").fill(note);
    await survey.getByRole("button", { name: "Ask", exact: true }).click();
  };
  await tell("45 minutes sweet spot");
  await waitText("Asking Google Gemini…");
  releaseResponse();
  await survey.getByRole("button", { name: /Suggested/ }).waitFor();
  await shot("coach");
  await tell("30 minutes recovery");
  await waitText("Usage limit reached (HTTP 429)");
  await survey.getByRole("button", { name: /Suggested/ }).waitFor();
  // A health warning comes before the AI and every ride. The note itself never leaves Aero.
  const rides = survey.getByRole("button", { name: /Suggested|Great|Okay|Skip/ });
  const notes = [];
  w.on("request", (r) => r.url().endsWith("/api/coach") && notes.push(r.postDataJSON().note));
  await tell("Chest pain last night, 45 min threshold");
  await survey.getByRole("alert").getByText(/see a doctor first/).waitFor();
  assert.equal(await rides.count(), 0);
  assert.deepEqual(notes, []);
  await shot("coach-health");
  // Another note brings the rides back. One that wasn't sent counts as well.
  await survey.getByLabel("Note to the coach").fill("I have a fever");
  assert.equal(await survey.getByRole("alert").count(), 0);
  await survey.getByRole("button", { name: "Great" }).click();
  await survey.getByRole("alert").getByText(/Better rest today/).waitFor();
  // The AI knows words that Aero doesn't.
  await tell("Mir ist schwindlig");
  await survey.getByRole("alert").getByText(/see a doctor first/).waitFor();
  assert.deepEqual(notes, ["Mir ist schwindlig"]);
  await survey.getByRole("button", { name: "Not today" }).click();
  await survey.waitFor({ state: "detached" });
  await w.unroute("**/api/coach");
  await w.route("**/api/wellness", (r) =>
    r.fulfill({
      json: { ctl: 40, atl: 61, hrv: 60, restingHR: 52, sleepSecs: 25200 },
    }),
  );
  // Years ago, so that only the whole history has them.
  const longAgo = [["i1", "2019-07-01"], ["i2", "2024-03-03"]].map(([id, day]) => ({ id, day, start: day + "T08:00:00Z", name: "Before Aero", type: "Run", source: "GARMIN_CONNECT", seconds: 3000, tss: 40 }));
  await w.route("**/api/activities", (r) => {
    const { from, day } = r.request().postDataJSON();
    return r.fulfill({ json: longAgo.filter((a) => a.day >= from && a.day <= day) });
  });
  let athleteCalls = 0;
  await w.route("**/api/athlete", (r) => {
    athleteCalls++;
    return r.fulfill({
      json: { name: "Fixture Rider", ftp: 235, weightKg: 80, maxHr: 190 },
    });
  });
  await settings("Connections");
  await icu.getByLabel("API key").fill("fixture-icu");
  const updateProfile = w.getByLabel("Update profile");
  await updateProfile.uncheck();
  const refresh = () => icu.getByRole("button", { name: /^(Connect|Import now)/ }).click();
  await refresh();
  await waitText("Fitness and sleep updated");
  await waitText("Fitness 40 · Fatigue 61");
  await waitText("HRV 60 ms · Resting HR 52");
  await waitText("Sleep 7 h");
  await shot("connections");
  assert.equal(athleteCalls, 0);
  await updateProfile.check();
  await refresh();
  await waitText("FTP on Intervals.icu: 235 W");
  // The login goes to the rider's account, and comes from there when another device changed it.
  await settings("Account and sync");
  await panel.getByLabel("Email").fill("ada@example.com");
  await panel.getByLabel("Password").fill("correct horse battery");
  account.logins = [];
  account.login = { version: 1 };
  await panel.getByRole("button", { name: "Sign in", exact: true }).click();
  await panel.getByText("Synced just now").waitFor();
  assert.deepEqual(account.logins.at(-1), { action: "login", service: "intervals", since: 0, login: "fixture-icu" });
  for (const [version, login] of [[2, "from-the-phone"], [3, null], [4, "fixture-icu"]]) {
    account.login = { version, login };
    const loaded = login && w.waitForRequest((r) => r.url().endsWith("/api/wellness") && r.postDataJSON().key === login);
    await panel.getByRole("button", { name: "Sync now" }).click();
    await loaded;
    await settings("Connections");
    await w.waitForFunction((key) => document.querySelector('.stack input[type="password"]').value === key, login ?? "");
    assert.equal(await icu.getByRole("button", { name: /^Disconnect Also removes its activities, on every device$/ }).count(), login ? 1 : 0);
    if (login) await waitText("Fitness 40 · Fatigue 61");
    // The history comes and goes with the login.
    if (login) await waitText("2 since 2019");
    else await icu.getByText("Activities", { exact: true }).waitFor({ state: "hidden" });
    if (version === 2) await shot("connections-shared");
    await settings("Account and sync");
    await panel.getByText("Synced just now").waitFor();
  }
  // Disconnected here: the account hears it, and the other devices too.
  await settings("Connections");
  await icu.getByRole("button", { name: /^Disconnect/ }).click();
  await settings("Account and sync");
  account.login = { version: 5, login: null };
  await panel.getByRole("button", { name: "Sync now" }).click();
  await panel.getByText("Synced just now").waitFor();
  const { age, ...told } = account.logins.at(-1);
  assert.deepEqual(told, { action: "login", service: "intervals", since: 4, login: null });
  assert.ok(age >= 0 && age < 60000);
  // The same login once more. From here on it's a rider without a history.
  longAgo.length = 0;
  account.login = { version: 6, login: "fixture-icu" };
  const reloaded = w.waitForRequest((r) => r.url().endsWith("/api/wellness"));
  await panel.getByRole("button", { name: "Sync now" }).click();
  assert.equal((await reloaded).postDataJSON().key, "fixture-icu");
  await panel.getByText("Synced just now").waitFor();
  await panel.getByRole("button", { name: /^Sign out Rides/ }).click();
  await panel.getByText("I have one").waitFor();
  delete account.login;
  await settings("Connections");
  await refresh();
  await waitText("FTP on Intervals.icu: 235 W");
  await open("calendar");
  await click("Rides");
  await waitText("Fitness 40 · Fatigue 61");
  await click("Month");
  await open("today");
  await waitText("Training has been hard lately");
  await settings("Profile");
  await holds("Name", "Fixture Rider");
  await holds("FTP", "200");
  await open("planner");
  // Without a plan, the Plan page asks step by step. The menu stays, so there's a way out.
  const planSetup = w.getByRole("region", { name: "Make a plan" });
  await planSetup.waitFor();
  await open("library");
  assert.equal(await planSetup.count(), 0);
  await open("planner");
  const nextStep = () => planSetup.getByRole("button", { name: "Continue" }).click();
  await planSetup.getByLabel("Start", { exact: true }).fill("");
  assert.ok(await planSetup.getByRole("button", { name: "Continue" }).isDisabled());
  await planSetup.getByLabel("Start", { exact: true }).fill("2027-01-04");
  await shot("plan-goal");
  // A triathlon has all three sports, also for whoever only goes on.
  const planSport = (name) => planSetup.getByRole("button", { name, exact: true }).click();
  await planSport("Triathlon");
  await nextStep();
  await planSetup.getByText(/Long ride Sat .* Long run Sun/).waitFor();
  await shot("plan-tri-days");
  await planSetup.getByRole("button", { name: "Back" }).click();
  // Intervals.icu has the runs, so a plan for a race doesn't ask for them.
  await planSport("Running");
  await nextStep();
  await planSetup.getByText(/Long run S/).waitFor();
  assert.equal(await planSetup.getByLabel("Runs now").count(), 0);
  await planSetup.getByRole("button", { name: "Back" }).click();
  await planSport("Cycling");
  await nextStep();
  const planDay = (name) => planSetup.getByRole("button", { name, exact: true }).click();
  await planDay("Sun");
  await planSetup.getByRole("slider", { name: "Tue" }).fill("45");
  await planSetup.getByText("3 h 15 a week • Long ride Sat • Harder rides Tue, Thu").waitFor();
  await shot("plan-days");
  // A plan that starts with too much says so, and nothing stops the rider.
  assert.equal(await planSetup.getByText(/That’s a /).count(), 0);
  for (const day of ["Tue", "Thu", "Sat"]) await planSetup.getByRole("slider", { name: day }).fill("240");
  await planSetup.getByText(/That’s a (lot to start with|big step)/).first().waitFor();
  assert.ok(await planSetup.getByRole("button", { name: "Continue" }).isEnabled());
  await shot("plan-days-too-much");
  for (const [day, minutes] of [["Tue", "45"], ["Thu", "60"], ["Sat", "90"]]) await planSetup.getByRole("slider", { name: day }).fill(minutes);
  await planSetup.getByText("3 h 15 a week").waitFor();
  await nextStep();
  await planSetup.getByRole("button", { name: /Use 235 W/ }).click();
  // The field shows the new value a frame later.
  await w.waitForFunction(() =>
    [...document.querySelectorAll(".welcome input")].some((e) => e.value === "235"),
  );
  await nextStep();
  await shot("plan-review");
  // The last step has every week.
  await planSetup.getByRole("button", { name: /^Week 2, / }).click();
  await planSetup.getByRole("heading", { name: /^Week 2/ }).waitFor();
  const back = () => planSetup.getByRole("button", { name: "Back" }).click();
  await back();
  const draft = planSetup.locator(".menu-row", { hasText: "FTP" }).locator("input.menu-input").first();
  await draft.fill("215");
  await draft.blur();
  await planSetup.getByRole("button", { name: /Use 235 W/ }).waitFor();
  assert.equal(await draft.inputValue(), "215");
  await draft.fill("200");
  await draft.blur();
  await nextStep();
  await planSetup.getByRole("button", { name: "Add to calendar" }).click();
  await waitText("workouts added");
  // With a plan: a pause, an edit, or another plan.
  await open("planner");
  await b("Pause plan").waitFor();
  await b("Replace plan").waitFor();
  await shot("plan");
  // The plan goes to the calendar of Intervals.icu, and leaves it again.
  const sent = [];
  await w.route("**/api/calendar", (r) => {
    sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { added: sent.at(-1).events.length, removed: 0 } });
  });
  const sendPlan = w.getByRole("switch", { name: /^Send to Intervals\.icu/ });
  for (const on of [true, false]) {
    const request = w.waitForRequest("**/api/calendar");
    await sendPlan.setChecked(on);
    await (await request).response();
  }
  assert.ok(sent[0].events.length > 5);
  for (const { id, day, type, name, text } of sent[0].events) {
    assert.match(id, /^aero-\d{4}-\d\d-\d\d\.ride-\w+$/);
    assert.ok(id.includes(day) && type === "Ride" && name);
    assert.match(text, name === "Aero Ramp Test" ? /^$/ : /^(?:Warmup|Main|- )[^]*- \S+ .*\d+w/);
  }
  assert.deepEqual([sent[1].key, sent[1].events, sent.length], [sent[0].key, [], 2]);
  await w.unroute("**/api/calendar");
  await click("Edit plan");
  assert.ok(await b("Save").isDisabled()); // Nothing changed yet
  await b(/^Days/).click();
  const editDays = w.getByRole("region", { name: "Edit plan" });
  await editDays.getByRole("slider", { name: "Tue" }).fill("60");
  await editDays.getByRole("button", { name: "Done" }).click();
  await shot("plan-edit");
  await click("Save");
  await waitText("Plan changed");
  await b("Replace plan").click();
  await waitText("Step 1 of 4");
  await click("Cancel");
  await b("Pause plan").click();
  const pause = w.getByRole("dialog", { name: "Pause plan" });
  await pause.getByRole("button", { name: "Illness or injury" }).click();
  await shot("plan-pause");
  await w.keyboard.press("Escape");
  const planned = await w.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("aero:plans"))));
  assert.deepEqual([...new Set(planned.map((d) => new Date(d + "T12:00").getDay()))].sort(), [2, 4, 6]);
  // A ride that was removed comes back with Undo.
  const plansNow = () => w.evaluate(() => JSON.parse(localStorage.getItem("aero:plans")));
  const before = await plansNow();
  const gone = planned.sort()[0];
  await open("calendar");
  await click("Month");
  while (!(await w.locator(`[data-day="${gone}"]`).count())) await click("Next month");
  await w.locator(`[data-day="${gone}"]`).click();
  await click("Remove");
  assert.ok(!(await plansNow())[gone]);
  await click("Undo");
  assert.deepEqual(await plansNow(), before);
  // A ride weeks from now moves within its own week.
  const later = Object.keys(before).sort()[6];
  while (!(await w.locator(`[data-day="${later}"]`).count())) await click("Next month");
  await w.locator(`[data-day="${later}"]`).click();
  await click("Move");
  const move = w.getByRole("dialog", { name: "Move ride" });
  await shot("move-ride");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await move.waitFor({ state: "detached" });
  const moved = Object.keys(await plansNow()).find((day) => !before[day]);
  assert.equal(Math.abs(new Date(moved) - new Date(later)), 86400000, `from ${later} to ${moved}`);
  await click("Undo");
  assert.deepEqual(await plansNow(), before);
  await settings("Profile");
  // Importing the profile doesn't change the FTP by itself.
  await b(/^Import from Intervals\.icu/).click();
  await w.waitForFunction(() => !document.body.innerText.includes("Importing…"));
  await waitText("FTP on Intervals.icu: 235 W");
  assert.equal(athleteCalls, 3);
  await holds("FTP", "200");
  await b(/^Use 235 W/).click();
  await holds("FTP", "235");
  await holds("Weight", "176.4");
  await holds("Max heart rate", "190");
  // Daily wellness fills the missing value. No screen asks for it, because nothing uses it yet.
  assert.equal(await w.evaluate(async () => (await window.aero.readProfile()).profile.restingHr), 52);
  await settings("Connections");
  await icu.getByRole("button", { name: "Disconnect" }).click();
  await w.getByText("Fitness and sleep updated").waitFor({ state: "hidden" });
  assert.equal(await icu.getByLabel("API key").inputValue(), "");
  assert.doesNotMatch(await page(), FITNESS);
  assert.doesNotMatch(
    await w.evaluate(() => JSON.stringify(localStorage)),
    /fixture-key|fixture-icu/,
  );
  await coach.getByRole("button", { name: "Remove key" }).click();
  assert.equal(await w.getByLabel("Service").inputValue(), "Local");
  await w.getByLabel("Service").selectOption("Gemini");
  assert.equal(await coach.getByLabel("API key").inputValue(), "");
  await w.getByLabel("Service").selectOption("Ollama");
  // Nothing of the keys is left on the computer.
  await w.waitForFunction(
    async () => !/fixture-key|fixture-icu/.test(JSON.stringify(await window.aero.secrets())),
  );
  // With Aero's own number at Intervals.icu, riders sign in there, and paste nothing.
  {
    const number = async (id) => {
      await app.evaluate((_, id) => void (process.env.AERO_ICU_APP = id), id);
      await w.reload();
      await settings("Connections");
    };
    await number("77");
    assert.equal(await icu.getByLabel("API key").count(), 0);
    const connect = icu.getByRole("button", { name: /^Connect Opens the browser/ });
    await connect.click();
    await icu.getByText("Waiting for the browser…").waitFor();
    const latest = () => app.evaluate(() => globalThis.pages.at(-1));
    while (!(await latest()).includes("intervals")) await w.waitForTimeout(50);
    const asked = new URL(await latest());
    assert.deepEqual([asked.origin + asked.pathname, asked.searchParams.get("client_id")], ["https://intervals.icu/oauth/authorize", "77"]);
    await w.evaluate(() => window.aero.openIcuLogin("https://intervals.icu.example.com/oauth/authorize?"));
    assert.equal(await latest(), asked.href);
    // The rider says no there.
    const said = await fetch(`${asked.searchParams.get("redirect_uri")}?error=access_denied&state=${asked.searchParams.get("state")}`);
    assert.match(await said.text(), /Back to Aero/);
    await connect.waitFor();
    // And then yes.
    const sent = [];
    await w.route("**/api/icu-login", (r) => {
      const body = r.request().postDataJSON();
      sent.push(body);
      return r.fulfill({ json: { start: { url: asked.href }, wait: { key: "oauth:fixture" } }[body.action] ?? {} });
    });
    const first = w.waitForRequest((r) => r.url().endsWith("/api/wellness") && r.postDataJSON().key === "oauth:fixture");
    await connect.click();
    await first;
    await waitText("Fitness and sleep updated");
    await icu.getByText("Connected", { exact: true }).waitFor();
    await icu.getByRole("button", { name: /^Import now/ }).waitFor();
    await shot("connections-signed");
    await icu.getByRole("button", { name: /^Disconnect/ }).click();
    await connect.waitFor();
    assert.deepEqual(sent.at(-1), { action: "disconnect", key: "oauth:fixture" });
    await w.unroute("**/api/icu-login");
    await number("");
  }
  // A slow refresh may still be pending when the rider launches a workout.
  const lateProfile = Promise.withResolvers();
  await w.route("**/api/athlete", async (r) => {
    await lateProfile.promise;
    return r.fulfill({ json: { ftp: 315 } });
  });
  await icu.getByLabel("API key").fill("fixture-icu");
  const started = w.waitForRequest("**/api/athlete");
  await refresh();
  await started;
  await open("today");
  await click("Start ride");
  await survey.getByRole("button", { name: "Great" }).click();
  await waitText("No power yet");
  await waitText("Connect a trainer, or a sensor for Free ride");
  lateProfile.resolve();
  await waitText("FTP 235W");
  assert.equal((await savedRider()).ftp, 235);
  await shot("no-signal");
  await click("Connect");
  await w.getByRole("dialog").waitFor();
  await w.keyboard.press("Escape");
  await w.getByRole("dialog").waitFor({ state: "detached" });
  await key("Q");
  await w.getByRole("dialog").waitFor();
  await shot("quick");
  await click("Exit workout");
  await click("Confirm end");
  await clickWait(w, "Start ride");
  await settings("Connections");
  await icu.getByRole("button", { name: "Disconnect" }).click();
  await open("today");
  console.log(
    "no sensor path, profiles, unconfigured Gemini, media platform isolation passed",
  );
  // Replace only the in-process renderer's transport. None of these requests can reach a trainer.
  const state = await w.evaluate(
    async () =>
      await (
        await fetch("/api/status", {
          method: "POST",
          headers: { "X-Aero": "1", "Content-Type": "application/json" },
          body: "{}",
        })
      ).json(),
  );
  Object.assign(state, {
    devices: { trainer: "Indoor Bike", power: "Meter", belt: "Belt" },
    wanted: { trainer: "t", power: "m", belt: "b" },
    raw: {
      trainer: { watts: 177, rpm: 75 },
      power: { watts: 183, rpm: 81 },
      belt: { hr: 129 },
    },
    watts: 177,
    rpm: 81,
    hr: 129,
    kph: 20,
    sources: { watts: "trainer", rpm: "power", hr: "belt", kph: "trainer" },
    ageMs: { watts: 100, rpm: 100, hr: 100, kph: 100 },
    features: { erg: true, resistance: true, grade: true },
    owner: false,
  });
  const calls = [];
  const starts = [];
  let connecting = false; // Then the service refuses a change once.
  // A ride looks for lost sensors as it opens. The real service would answer that there are none.
  for (const op of ["status", "seek", "route", "control"]) {
    await w.route("**/api/" + op, async (r) => {
      const params = r.request().postDataJSON();
      if (op === "route") {
        if (connecting) {
          connecting = false;
          return r.fulfill({ status: 400, json: { error: "Pause before changing sources" } });
        }
        Object.assign(state.route, params);
        if (state.route.mode === "match" && state.route.watts === "trainer") state.route.watts = "power";
        state.sources.watts = state.route.watts;
        state.watts = state.raw[state.route.watts].watts;
      }
      if (op === "control") {
        if (params.watts !== null) {
          assert.equal(
            params.start,
            !state.owner,
            "Only Play can begin or resume",
          );
          if (params.start) starts.push(params.owner);
        }
        calls.push(params.watts);
        state.owner = params.watts !== null;
        // No reading is a lost signal. 0 W is a rider who rests.
        if (state.watts == null && state.owner)
          return r.fulfill({
            status: 400,
            json: { error: "Power signal lost" },
          });
      }
      await r.fulfill({ json: state });
    });
  }
  // Free ride stays when a trainer is there, so Aero says that nothing controls it.
  await open("devices");
  await w.getByLabel("Mode").selectOption("free");
  await waitText("Free ride: the trainer isn’t controlled");
  // The next start brings the choice back, also when a sensor is still connecting.
  state.route.mode = "erg";
  connecting = true;
  await w.reload();
  await open("devices");
  await waitText("Free ride: the trainer isn’t controlled");
  assert.deepEqual([connecting, state.route.mode], [false, "free"]);
  await shot("devices-free");
  await click("Use ERG");
  await waitText("Ready to ride");
  assert.equal(state.route.mode, "erg");
  await open("today");
  await click("Start ride");
  await survey.getByRole("button", { name: "Skip" }).click();
  await waitText(/^Power/);
  await waitText(/^177\s*W$/);
  await click("Start");
  await clickWait(w, "Pause");
  await w.waitForTimeout(1200);
  await shot("ride");
  // Without input the bars go away, and the mouse brings them back. In full screen they have
  // the window's buttons.
  const exit = w.getByRole("button", { name: "Close Aero" });
  const fullScreen = () => w.evaluate(() => window.aero.screen("workout"));
  const exitIs = (opacity) =>
    w.waitForFunction((at) => getComputedStyle(document.querySelector(".window-buttons")).opacity === at, opacity);
  // GitHub's Macs can stay on their way into full screen, where macOS closes no window.
  const mac = process.platform === "darwin";
  assert.equal(await exit.count(), mac ? 0 : 1);
  const minimize = w.getByRole("button", { name: "Minimize" });
  if (!mac) {
    await minimize.waitFor();
    await fullScreen();
    await minimize.waitFor({ state: "detached" });
    await w.locator('.ride-frame[data-bars="rest"]').waitFor();
    await exitIs("0");
    await shot("ride-rest");
    await w.mouse.move(300, 300);
    await w.mouse.move(340, 300);
    await w.locator('.ride-frame[data-bars="over"]').waitFor();
    await exitIs("1");
    await shot("ride-full");
    await fullScreen();
    await minimize.waitFor();
    // Back to a window, which started as large as the screen.
    await w.waitForFunction(() => outerWidth < screen.availWidth * 0.95 && outerHeight < screen.availHeight * 0.95);
  }
  // The intensity goes up by 1%, with a way back.
  const tune = w.getByRole("group", { name: "Workout intensity" });
  await tune.getByRole("button", { name: "More intensity" }).click();
  await tune.getByText("101%").waitFor();
  await tune.getByRole("button", { name: "Reset" }).click();
  await tune.getByText("100%").waitFor();
  // A small window over all others, so that a film has the screen. The ride goes on behind it.
  {
    const shown = () =>
      app.evaluate(({ BrowserWindow, screen }) =>
        Object.fromEntries(
          BrowserWindow.getAllWindows().map((x) => {
            const { x: left, y: top, width, height } = x.getBounds();
            return [
              x.getTitle(),
              { seen: x.isVisible(), over: x.isAlwaysOnTop(), left, top, width, height, area: screen.getDisplayMatching(x.getBounds()).workArea },
            ];
          }),
        ),
      );
    const small = async (open) => {
      const opened = app.waitForEvent("window");
      await open();
      const page = await opened;
      await page.locator(".mini-bpm").waitFor();
      for (let tries = 0; (await shown())["Aero Trainer"].seen; tries++) {
        assert.ok(tries < 40, "Aero's own window is still there");
        await page.waitForTimeout(50);
      }
      return page;
    };
    const large = async () => {
      for (let tries = 0; ; tries++) {
        const now = await shown();
        if (!now.Aero && now["Aero Trainer"].seen) return;
        assert.ok(tries < 40, "Aero's own window is not back");
        await w.waitForTimeout(50);
      }
    };
    await w.mouse.move(300, 300);
    // A Mac's Dock grows a little once the small window is open, and takes that from the area.
    const beforeMini = await shown();
    const { area } = beforeMini["Aero Trainer"];
    let mini = await small(() => click("Mini"));
    const place = await shown();
    assert.ok(place.Aero.over);
    assert.ok(place.Aero.top + place.Aero.height <= area.y + area.height + 1);
    if (desk.displays.length === 1) {
      for (const field of ["left", "top", "width", "height"])
        assert.equal(place["Aero Media"][field], beforeMini["Aero Media"][field], "Mini moved the media window");
    }
    const left = () => mini.locator(".mini-total b").innerText();
    const before = await left();
    await mini.waitForFunction((was) => document.querySelector(".mini-total b").innerText !== was, before);
    // A blank page can't load the fonts itself.
    await mini.waitForFunction(() => ["Inter", "DM Mono", "Public Sans"].every((name) => [...document.fonts].some((font) => font.family.includes(name) && font.status === "loaded")));
    if (process.env.AERO_SHOTS) await mini.screenshot({ path: join(process.env.AERO_SHOTS, "mini.png") });
    const fits = await mini.evaluate(() =>
      [...document.querySelectorAll(".mini-card b, .mini-card small")].every((text) => {
        if (!text.offsetWidth) return true;
        const box = text.parentElement.getBoundingClientRect();
        const r = text.getBoundingClientRect();
        return r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.left >= box.left - 1 && r.right <= box.right + 1;
      }));
    assert.ok(fits, "mini player values should fit inside their tiles");
    const easy = calls.at(-1);
    await mini.getByRole("button", { name: "Adjust intensity" }).click();
    // Each click is 1%, and holding goes on until it's let go.
    const more = mini.getByRole("button", { name: "More intensity" });
    await more.click();
    await mini.getByRole("button", { name: "Intensity 101%, back to 100%" }).waitFor();
    await more.dispatchEvent("pointerdown", { button: 0 });
    await mini.waitForFunction(() => parseInt(document.querySelector(".mini-adjust button:nth-child(2)").textContent) > 104);
    await more.dispatchEvent("pointerup");
    const raised = mini.getByRole("button", { name: /^Intensity \d+%, back to 100%$/ });
    const held = await raised.innerText();
    await mini.waitForTimeout(400);
    assert.equal(await raised.innerText(), held);
    // The click closes its own window, sometimes before Playwright hears that it worked.
    const expand = async () => {
      await mini.getByRole("button", { name: "Expand" }).click().catch((e) => {
        if (!mini.isClosed()) throw e;
      });
      await large();
    };
    for (let tries = 0; calls.at(-1) <= easy; tries++) {
      assert.ok(tries < 60, `The trainer still gets ${calls.at(-1)} W`);
      await mini.waitForTimeout(50);
    }
    await raised.click();
    await mini.getByRole("button", { name: "Close intensity controls" }).click();
    await mini.getByRole("button", { name: "Pause" }).click();
    await mini.getByRole("button", { name: "Resume" }).waitFor();
    assert.equal(calls.at(-1), null);
    await mini.getByRole("button", { name: "Resume" }).click();
    await mini.getByRole("button", { name: "Pause" }).waitFor();
    // The controls and the workout now have separate space, including at rest.
    await mini.waitForTimeout(4100);
    await mini.getByRole("button", { name: "Add one minute" }).waitFor();
    assert.equal(await mini.locator(".mini-grip").evaluate((el) => getComputedStyle(el).webkitAppRegion), "drag");
    await expand();
    // It opens where it was left.
    mini = await small(() => key("M"));
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((x) => x.isAlwaysOnTop());
      const { x, y, width, height } = win.getBounds();
      win.setBounds({ x: x + 20, y: y - 90, width: width - 40, height });
    });
    await mini.waitForTimeout(300);
    const moved = (await shown()).Aero;
    await mini.close();
    await large();
    await clickWait(w, "Pause"); // The ride went on.
    mini = await small(() => key("M"));
    const { left: x, top: y, width: wide } = (await shown()).Aero;
    assert.deepEqual([x, y, wide], [moved.left, moved.top, moved.width]);
    await expand();
  }
  const onRide = await w.locator(".ride-frame").innerText();
  assert.match(onRide, /\d+ kcal/);
  assert.match(onRide, /Ends\s+\d+:\d\d/);
  assert.doesNotMatch(onRide, /km\/h|mph/);
  // Pointing at an interval shows its averages so far.
  // The buttons lie over the lower part of the chart.
  await w.locator(".ride-frame rect.cursor-crosshair").first().hover({ position: { x: 6, y: 6 } });
  assert.match(await w.locator(".ride-frame .ridden").innerText(), /^Ridden: \d+ W • 129 bpm • 81 rpm$/);
  await shot("ride-interval");
  await w.locator(".ride-frame .axis").last().hover({ position: { x: 6, y: 6 } });
  await w.locator(".ride-frame .ridden").waitFor({ state: "detached" });
  await key("Tab", ["shift"]);
  await clickWait(w, "Plex Control");
  assert.equal(
    (await w.evaluate(() => window.aero.displays())).mediaFocus,
    true,
  );
  await key("Up");
  assert.equal(
    await media.evaluate(() => document.querySelector("video").volume),
    0.55,
  );
  assert.ok((await body()).includes("100%"));
  await key("Space");
  assert.equal(
    await media.evaluate(() => document.querySelector("video").paused),
    true,
  );
  await key("Tab", ["shift"]);
  await clickWait(w, "Workout Control");
  await key("Up");
  assert.ok((await body()).includes("105%"));
  // Neither the settings nor an option in them pause the ride.
  const riding = calls.length;
  await key("Q");
  await w.getByRole("dialog").waitFor();
  await waitText("Workout running");
  await waitText("Pause to change sensors");
  await shot("quick-riding");
  await navigate("rb", true);
  const smoothing = w.getByLabel("Power shown");
  assert.ok(await smoothing.evaluate((el) => document.activeElement === el));
  await navigate("right", true);
  assert.equal(await smoothing.inputValue(), "3");
  await navigate("down", true);
  const sounds = w.getByLabel("Countdown sounds");
  assert.ok(await sounds.evaluate((el) => document.activeElement === el));
  await navigate("a", true);
  assert.equal(await sounds.isChecked(), false);
  await navigate("b", true);
  await clickWait(w, "Pause");
  for (let tries = 0; calls.length < riding + 2; tries++) {
    assert.ok(tries < 60, "The ride stands still");
    await w.waitForTimeout(50);
  }
  assert.ok(!calls.slice(riding).includes(null));
  // While the rider pedals, a key pauses with the second press.
  await key("Space");
  await waitText("Press again to pause");
  assert.ok(!calls.slice(riding).includes(null));
  await shot("ride-ask");
  await w.waitForTimeout(300);
  await key("Space");
  await clickWait(w, "Resume");
  await w.locator(".ride-main > .ride-paused").getByText("Paused").waitFor();
  assert.equal(calls.at(-1), null);
  await shot("ride-paused");
  // One press is enough when nobody pedals.
  await key("Space");
  await clickWait(w, "Pause");
  assert.equal(await w.locator(".ride-paused").count(), 0);
  const { watts, rpm } = state;
  Object.assign(state, { watts: 0, rpm: 0 });
  await w.locator(".ride-box", { hasText: "Cadence" }).getByText(/^0\s*rpm$/).waitFor();
  await key("P");
  await clickWait(w, "Resume");
  assert.equal(calls.at(-1), null);
  Object.assign(state, { watts, rpm });
  // It never closes Aero during a ride. Quick settings can end the ride, and stay open.
  const quick = w.getByRole("dialog");
  if (mac) await w.evaluate(() => window.aero.close());
  else {
    await fullScreen();
    await exit.click();
  }
  await quick.getByText("End the ride first").waitFor();
  await quick.getByText("Workout paused").waitFor();
  if (!mac) {
    await quick.getByRole("button", { name: "Close Aero" }).click();
    await quick.getByText("End the ride first").waitFor();
    await shot("quick-full");
    await quick.getByRole("button", { name: "Leave full screen" }).click();
    await minimize.first().waitFor();
  }
  await w.route("**/api/scan", (r) => {
    const { on } = r.request().postDataJSON();
    state.scanning = on;
    state.found = {
      spare: {
        name: "Spare strap",
        source: "Live",
        roles: ["belt"],
        rssi: -57,
      },
      nearby: { name: "Nearby TV", source: "Live", roles: [] },
    };
    return r.fulfill({ json: state });
  });
  await w.route("**/api/connect", (r) => {
    assert.equal(state.owner, false);
    if (r.request().postDataJSON().address === "pedals") {
      assert.equal(r.request().postDataJSON().kind, "powerB");
      state.wanted.powerB = "pedals";
      state.devices.powerB = "Pedals";
      state.raw.powerB = {watts:197, rpm:78};
      return r.fulfill({json:state});
    }
    assert.deepEqual(r.request().postDataJSON(), {
      kind: "belt",
      address: "spare",
    });
    state.wanted.belt = "spare";
    state.devices.belt = "Spare strap";
    return r.fulfill({ json: state });
  });
  await click("Add a sensor");
  await waitText("Spare strap");
  assert.ok(!(await body()).includes("Nearby TV"));
  await click("Replace Heart rate with Spare strap");
  await w.locator(".list li", { hasText: "Spare strap" }).getByText("Connected", { exact: true }).waitFor();
  assert.equal(calls.at(-1), null);
  // The scan went on, and hears a sensor that woke up late.
  await waitText("Looking for sensors…");
  state.found.pedals = {name:"Pedals",source:"Live",roles:["power"],rssi:-55};
  await click("Connect Pedals");
  await waitText("197 W");
  await click("Stop");
  await w.getByRole("button", { name: "Add a sensor" }).and(w.locator(":enabled")).waitFor();
  // B closes the small menu before Quick settings.
  await click("Options for Heart rate");
  await waitText("Removes it from Aero");
  await navigate("b", true);
  await w.getByText("Removes it from Aero").waitFor({ state: "detached" });
  await w.getByRole("dialog", { name: "Quick settings" }).waitFor();
  await click("Choose sources");
  await w.getByLabel("Power source", {exact:true}).selectOption("powerB");
  await click("Use PowerMatch");
  await w.getByLabel("PowerMatch response").waitFor();
  assert.equal(await w.getByLabel("Mode").inputValue(), "match");
  assert.equal(await w.getByLabel("Power source", {exact:true}).inputValue(), "powerB");
  await shot("comparison");
  const response = w.getByLabel("PowerMatch response");
  assert.equal(await response.inputValue(), "balanced");
  for (const mode of ["smooth", "responsive", "balanced"]) {
    await response.selectOption(mode);
    await w.waitForFunction(
      (m) => JSON.parse(localStorage.getItem("aero:route"))?.sensitivity === m,
      mode,
    );
    assert.equal(state.route.watts, "powerB");
  }
  await w.getByLabel("Power source", {exact:true}).selectOption("power");
  await w.waitForFunction(
    () =>
      document.querySelector('[aria-label="Power source"]').value === "power",
  );
  await w.getByLabel("Cadence source", { exact: true }).selectOption("power");
  await w.waitForTimeout(400);
  await click("Stay paused");
  await clickWait(w, "Resume");
  const n = calls.length;
  await w.waitForTimeout(1200);
  assert.equal(n, calls.length);
  await click("Resume");
  await w.waitForTimeout(1450);
  state.watts = null;
  await waitText("Power signal lost");
  await clickWait(w, "Resume");
  await waitText("No power yet");
  assert.equal(calls.at(-1), null);
  assert.equal(starts.length, 4);
  const paused = calls.length;
  state.watts = 183;
  await w.waitForTimeout(1800);
  assert.equal(
    calls.length,
    paused,
    "A returning meter must not resume a ride",
  );
  // Reload after a power stop to simulate a renderer restart. Changing the
  // athlete profile must leave the saved ride and its targets untouched.
  // The ship already has enough for a part.
  await w.evaluate(async () => {
    const space = { "week-gift": { at: Date.now(), alloy: 100, crystal: 200 } };
    localStorage.setItem("aero:space", JSON.stringify(space));
    await window.aero.savePreference("space", space);
  });
  await w.reload();
  await waitText("Unfinished ride");
  await settings("Ride");
  // The large catalog is still there, for whoever wants it back.
  const workouts = async () => parseInt((await w.getByText(/^[\d,]+ workouts$/).innerText()).replace(",", ""), 10);
  await w.getByLabel("Workout catalog").selectOption("full");
  await open("library");
  const fullCount = await workouts();
  await settings("Ride");
  await w.getByLabel("Workout catalog").selectOption("");
  await open("library");
  // The focused catalog now also includes the daily generated selection.
  const focusedCount = await workouts();
  assert.ok(focusedCount > 0 && focusedCount < fullCount);
  await click("New");
  await click("Generate workouts");
  await shot("generate");
  await w.locator(".dialog").getByLabel("Type").selectOption("endurance");
  await click("Generate");
  await waitText("Endurance, 60 min");
  await shot("generated");
  await w.locator(".card[data-workout-seconds]").first().click();
  await w.locator(".prescription").waitFor();
  await shut();
  await click("All workouts");
  // A workout of the rider's own: steps from the buttons, fields and marks in the chart.
  await click("New");
  await click("Build workout");
  await waitText("New workout");
  const steps = w.locator(".step-row");
  assert.equal(await steps.count(), 2);
  await w.locator(".step-adds").getByRole("button", { name: "Intervals" }).click();
  assert.equal(await steps.count(), 5);
  await steps.nth(2).click();
  await w.getByLabel("Length", { exact: true }).fill("2:30");
  await w.keyboard.press("Enter");
  await w.getByLabel("Power", { exact: true }).fill("112");
  await w.keyboard.press("Enter");
  assert.match(await steps.nth(2).innerText(), /VO₂ max\s+2:30\s+112%/);
  const markOf = w.locator('.step-mark[data-way="power"]');
  const markBox = await markOf.boundingBox();
  const markAt = [markBox.x + markBox.width / 2, markBox.y + markBox.height / 2];
  await w.mouse.move(...markAt);
  await w.mouse.down();
  await w.mouse.move(markAt[0], markAt[1] - 12, { steps: 3 });
  await w.mouse.up();
  assert.ok(parseInt(await w.getByLabel("Power", { exact: true }).inputValue()) > 112);
  await click("Undo");
  assert.equal(await w.getByLabel("Power", { exact: true }).inputValue(), "112");
  await shot("workout-editor");
  await w.getByLabel("Name", { exact: true }).fill("Desk repeats");
  await click("Save");
  const made = w.getByRole("dialog", { name: "Desk repeats" });
  await made.waitFor();
  await shut();
  // It's in the files, so it's there at the next start.
  await w.reload();
  await waitText("Unfinished ride");
  await open("library");
  await click("Custom");
  await w.locator(".card", { hasText: "Desk repeats" }).click();
  await made.getByRole("button", { name: "Edit", exact: true }).click();
  await w.getByRole("button", { name: /^4×/ }).waitFor();
  await steps.nth(1).click();
  await w.getByRole("button", { name: "More rounds" }).click();
  // Leaving asks first.
  await click("Cancel");
  await w.getByRole("dialog", { name: "Discard changes?" }).getByRole("button", { name: "Cancel" }).click();
  await click("Save");
  await made.waitFor();
  await shut();
  assert.equal(await w.locator(".card").count(), 1); // The old version is gone.
  await shot("library-custom");
  await click("All");
  // Rides from another app's file.
  await settings("Connections");
  await w.getByRole("button", { name: "Rider data" }).click();
  const riderData = w.getByRole("dialog", { name: "Rider data" });
  await riderData.getByLabel("Ride files").setInputFiles({
    name: "rides.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("start,seconds,name,avgWatts,tss\n" + new Date(Date.now() - 2 * 86400e3).toISOString() + ",3600,Hill loop,165,45\n"),
  });
  await waitText("1 ride imported");
  await shot("rider-data");
  await riderData.getByText("Hill loop").click();
  await riderData.getByLabel("Use this ride").click();
  await waitText("Left out");
  await shot("rider-data-ride");
  await shut();
  await settings("Ride");
  await w.getByLabel("Space game").check();
  await shipPage.waitFor();
  assert.deepEqual(await colors(), look);
  // The game explains itself, but the unfinished ride goes first.
  const guide = w.getByRole("dialog", { name: "Space game" });
  assert.equal(await guide.count(), 0);
  await shot("space-on");
  await settings("Profile");
  await field("FTP").fill("250");
  await field("FTP").press("Enter");
  assert.equal((await savedRider()).ftp, 250);
  await open("today");
  await click("Resume paused");
  await waitText("FTP 235W"); // Of the ride, not of the profile
  assert.ok((await body()).includes("105%"));
  assert.equal(calls.length, paused);
  await click("Quick settings");
  await click("End ride");
  await click("Confirm end");
  await shot("space-ride-complete");
  // Closed without an answer, the ride waits on Today.
  const answers = w.getByRole("group", { name: "Effort" }).getByRole("button");
  await answers.first().waitFor();
  assert.deepEqual(await answers.allInnerTexts(), ["Very easy", "Easy", "Moderate", "Hard", "Very hard", "All out"]);
  assert.equal(await answers.and(w.locator("[aria-pressed=true]")).innerText(), "Moderate");
  // An answer, Escape and the way back leave it open. Only its own buttons close it.
  await w.getByRole("group", { name: "Why cut short?" }).getByRole("button", { name: "I didn’t struggle" }).click();
  await w.keyboard.press("Escape");
  await navigate("back");
  assert.equal(await w.getByRole("dialog", { name: "Ride complete" }).getByRole("button", { name: "I didn’t struggle", pressed: true }).count(), 1);
  await w.getByRole("dialog", { name: "Ride complete" }).getByRole("button", { name: "Close" }).click();
  await waitText("Unfinished ride");
  await click("Save ride");
  await w.getByRole("dialog", { name: "Ride complete" }).getByRole("button", { name: "Save ride" }).click();
  await w.getByRole("dialog", { name: "Ride saved" }).waitFor();
  await shot("space-banked");
  await click("Go to ship");
  for (const title of ["The ship", "An hour of training", "Full weeks"]) {
    await guide.getByRole("heading", { name: title, exact: true }).waitFor();
    await shot("space-" + title.toLowerCase().replaceAll(" ", "-"));
    await guide.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await guide.getByRole("heading", { name: "On the way" }).waitFor();
  await shot("space-on-your-way");
  await guide.getByRole("button", { name: "Go to ship" }).click();
  // Once is enough, but it can be read again.
  await w.reload();
  await shipPage.click();
  await click("Stores");
  assert.equal(await guide.count(), 0);
  await click("How it works");
  await guide.getByRole("button", { name: "Skip" }).click();
  await guide.waitFor({ state: "detached" });
  await w.locator(".sp-tabs").getByRole("button", { name: "Ship", exact: true }).click();
  const stores = () => w.locator(".sp-has .sp-num").allInnerTexts();
  await w.locator(".sp-has .sp-num").first().waitFor();
  const [, alloy, crystal] = (await stores()).map(Number);
  assert.ok(alloy >= 100 && crystal >= 200);
  // The service only lets the page load files, so no picture may be in the styles.
  const sky = await w.evaluate(() => getComputedStyle(document.querySelector(".sp-stage")).backgroundImage);
  assert.match(sky, /^url\("http/);
  // In a low window, its stores are beside the window's buttons and not below them.
  const roomy = await resize([1320, 820]);
  await w.waitForFunction(() => innerHeight === 820);
  const overlap = await w.evaluate(() => {
    const buttons = document.querySelector(".window-buttons")?.getBoundingClientRect();
    return !!buttons && [...document.querySelectorAll(".sp-head *")].some((el) => {
      const box = el.getBoundingClientRect();
      return box.width && box.right > buttons.left && box.left < buttons.right && box.top < buttons.bottom && box.bottom > buttons.top;
    });
  });
  await shot("space-ship-low");
  assert.equal(overlap, false, "The stores are below the window's buttons");
  await resize(roomy);
  await shot("space-ship");
  await click("Build");
  await w.waitForFunction((n) => +document.querySelectorAll(".sp-has .sp-num")[1].textContent === n, alloy - 100);
  await waitText("Built");
  // From the Moon on there are outposts. Rides power them, and the crew works there. Pages
  // come with the first thing on them.
  const tabs = () => w.locator(".sp-tabs button").allInnerTexts();
  assert.deepEqual(await tabs(), ["Ship", "Trip", "Patches"]);
  await w.evaluate(async () => {
    const book = JSON.parse(localStorage.getItem("aero:space"));
    const gift = { at: Date.now() - 1000, fuel: 5000, far: 5000, alloy: 500, crystal: 500 };
    // Four hours between the Moon and Alpha Centauri. The crew finds something on them.
    const ride = { ...gift, at: Date.now() - 2000, week: "2026-01-05", sec: 14400, of: 240, done: true, fuel: 0, far: 0, alloy: 0, crystal: 0, crew: 2 };
    const space = { ...book, "week-more": gift, "ride-more": ride, "stop-moon": { at: Date.now() - 3000 }, "stop-centauri": { at: Date.now() - 1000 } };
    localStorage.setItem("aero:space", JSON.stringify(space));
    await window.aero.savePreference("space", space);
  });
  await w.reload();
  await shipPage.click();
  assert.deepEqual(await tabs(), ["Ship", "Trip", "Outposts", "Projects", "Colonies", "Atlas", "Crew", "Patches"]);
  // The first building of a colony is free, and the others cost what the ship has on board.
  await click("Colonies");
  const colony = w.getByRole("region", { name: "Colony at Alpha Centauri" });
  await colony.getByRole("button", { name: "Build Landing pad, free" }).click();
  await colony.getByRole("button", { name: "Build Homes" }).click();
  await colony.getByRole("button", { name: /^Upgrade Homes/ }).waitFor();
  await colony.getByText("Camp").waitFor();
  await shot("space-colony");
  // The crew brought something back, and the rider decides.
  await click("Outposts");
  await w.getByRole("region", { name: "Crew find" }).getByRole("button", { name: /^Repair it/ }).click();
  await w.getByRole("region", { name: "Crew find" }).waitFor({ state: "detached" });
  assert.equal(await w.evaluate(() => JSON.parse(localStorage.getItem("aero:space"))["salvage-0-1"].boost), 2);
  // On the Moon the first drill is free, and then it works.
  await click("Build Drill, free");
  await click("Choose");
  await shot("space-crew-job");
  await w.locator(".sp-hands button").first().click();
  await waitText("works here");
  const drill = () => w.evaluate(() => JSON.parse(localStorage.getItem("aero:space"))["work-moon-0-1"]);
  assert.deepEqual((await drill()).paid, { cargo: 0 });
  // Two days later there is cargo from the meantime.
  await w.evaluate(async () => {
    const DAYS = 2 * 86400000;
    const space = JSON.parse(localStorage.getItem("aero:space"));
    for (const id of Object.keys(space)) if (/^(work|job|stop|ride|base|salvage)-/.test(id)) space[id].at -= DAYS;
    localStorage.setItem("aero:space", JSON.stringify(space));
    localStorage.setItem("aero:space-seen", Date.now() - DAYS);
    await window.aero.savePreference("space", space);
  });
  await w.reload();
  await shipPage.click();
  await w.getByRole("heading", { name: "While away" }).waitFor();
  await shot("space-away");
  await click("Go to colonies");
  await colony.waitFor();
  await click("Outposts");
  await shot("space-moon");
  await click("Upgrade Drill, 230 cargo");
  await waitText("Level 2");
  // A machine at level 10 lets its place choose one of two ways.
  await w.evaluate(async () => {
    const space = JSON.parse(localStorage.getItem("aero:space"));
    space["work-moon-0-10"] = { at: Date.now() - 1000, paid: { cargo: 0 } };
    // The cargo of 100 hours pays for the telescope.
    space["salvage-99-0"] = { at: Date.now() - 500, hours: 100 };
    localStorage.setItem("aero:space", JSON.stringify(space));
    await window.aero.savePreference("space", space);
  });
  await w.reload();
  await shipPage.click();
  await click("Outposts");
  await shot("space-choice");
  await w.getByRole("region", { name: "Choose one" }).getByRole("button", { name: /^Night shift/ }).click();
  await w.getByRole("region", { name: "Choose one" }).waitFor({ state: "detached" });
  await waitText("Night shift");
  assert.ok(await w.evaluate(() => "path-moon-0-0" in JSON.parse(localStorage.getItem("aero:space"))));
  // One project at a time, and the next rides build it.
  await click("Projects");
  const project = w.getByRole("region", { name: "Telescope" });
  await project.getByRole("button", { name: "Build", exact: true }).click();
  await project.getByText("1 week of training left").waitFor();
  assert.deepEqual(await w.evaluate(() => JSON.parse(localStorage.getItem("aero:space"))["project-telescope-1"].paid), { cargo: 2000 });
  await shot("space-project");
  await w.getByRole("button", { name: /^Star gate/ }).click();
  await w.getByRole("region", { name: "Star gate" }).getByRole("button", { name: "After Telescope", disabled: true }).waitFor();
  await click("Trip");
  // The next star is chosen on the map.
  const map = w.locator(".sp-map"),
    zoom = w.getByRole("group", { name: "Zoom" });
  await w.getByRole("heading", { name: "Choose the next star" }).waitFor();
  await zoom.getByRole("button", { name: "Stars", pressed: true }).waitFor();
  await map.getByRole("button", { name: "Sirius" }).click();
  await w.getByRole("heading", { name: "Sirius" }).waitFor();
  await waitText("Crystal world");
  // A star that's not offered can be read about.
  // Another one can be in front of it, but the keyboard finds it.
  await map.getByRole("button", { name: "Vega" }).press("Enter");
  await w.getByRole("heading", { name: "Vega" }).waitFor();
  assert.equal(await w.getByRole("button", { name: /^Fly to/ }).count(), 0);
  await map.getByRole("button", { name: "Sirius" }).click();
  // This red is only in the small pictures, so they were loaded.
  await w.waitForFunction(() => {
    const canvas = document.querySelector(".sp-map canvas");
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 92 && data[i + 2] === 82) return true;
  });
  await shot("space-trip");
  await click("Fly to Sirius");
  await waitText("12 weeks left");
  assert.ok(await w.evaluate(() => JSON.parse(localStorage.getItem("aero:space"))["voyage-sirius"].at > 0));
  await zoom.getByRole("button", { name: "Galaxy" }).click();
  await map.getByRole("button", { name: "Home" }).click();
  await zoom.getByRole("button", { name: "Stars", pressed: true }).waitFor();
  assert.ok(await w.evaluate(() => JSON.parse(localStorage.getItem("aero:space"))["base-centauri-homes"].paid.fuel === 700));
  // The ship is drawn in the paint that was bought. The service must allow reading its picture.
  await w.locator(".sp-tabs").getByRole("button", { name: "Ship", exact: true }).click();
  await w.getByRole("button", { name: "Paint", exact: true }).click();
  assert.equal(await w.locator(".sp-ship canvas").count(), 0);
  await w.getByRole("button", { name: "Cherry, for sale" }).click();
  await click("Buy");
  await waitText("In use");
  await w.waitForFunction(() => {
    const canvas = document.querySelector(".sp-ship canvas");
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 75 && data[i + 2] === 64) return true;
  });
  await shot("space-paint");
  await click("Close the paint shop");
  assert.equal(await w.evaluate(() => JSON.parse(localStorage.getItem("aero:profile")).look), "cherry plain flame");
  // Two finished ships, and three weeks on the first one: it can be refitted, and fly again.
  await w.evaluate(async () => {
    const space = JSON.parse(localStorage.getItem("aero:space"));
    const at = Date.now() - 1000;
    for (const ship of ["plane", "rocket"])
      for (const part of ["engine", "tanks", "power", "habitat", "shield", "comms"]) space[`part-${ship}-${part}`] ??= { at, paid: {} };
    space["ride-flown"] = { at, week: "2026-01-05", sec: 3600, of: 20, fuel: 0, far: 0, alloy: 1000, crystal: 1000, ship: 0 };
    localStorage.setItem("aero:space", JSON.stringify(space));
    await window.aero.savePreference("space", space);
  });
  await w.reload();
  await shipPage.click();
  await click("Previous ship");
  await w.getByRole("button", { name: "Flying", exact: true, pressed: true }).waitFor();
  await click("Previous ship");
  await w.getByRole("button", { name: "Fly", exact: true }).click();
  await w.getByRole("button", { name: "Flying", exact: true, pressed: true }).waitFor();
  await w.getByRole("button", { name: "Paths", exact: true }).click();
  await w.getByRole("group", { name: "Explorer" }).getByRole("button", { name: "Explorer Mk III" }).click();
  await waitText("After Mk II");
  await w.getByRole("group", { name: "Racer" }).getByRole("button", { name: "Racer Mk II", exact: true }).click();
  await waitText("3 of 3 weeks flown");
  await shot("space-paths");
  await w.getByRole("button", { name: "Refit", exact: true }).click();
  await waitText("Level 1 of 10");
  await w.getByRole("heading", { name: "Racer Mk II" }).waitFor();
  await w.getByRole("button", { name: "Upgrade", exact: true }).click();
  await waitText("Level 2 of 10");
  // In the paint that was bought, too.
  await w.waitForFunction(() => {
    const canvas = document.querySelector(".sp-ship canvas");
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 75 && data[i + 2] === 64) return true;
  });
  await shot("space-refit");
  const refitted = await w.evaluate(() => Object.entries(JSON.parse(localStorage.getItem("aero:space"))).filter(([id]) => /^(fly|refit|gear)-/.test(id)));
  assert.deepEqual(refitted.map(([id]) => id.replace(/\d{9,}/, "")).sort(), ["fly-", "gear-afterburner-2", "refit-plane-racer-1"]);
  assert.equal(refitted.find(([id]) => id.startsWith("fly-"))[1].ship, 0);
  // The year on one picture. It must reach the clipboard and a file whole.
  await click("Patches");
  await w.getByRole("button", { name: /^Flight report/ }).click();
  await w.getByRole("img", { name: /^\d{4}: 1 workouts?, / }).waitFor();
  await click("Copy");
  await waitText("Copied");
  assert.deepEqual(await app.evaluate(({ clipboard }) => clipboard.readImage().getSize()), { width: 1080, height: 1350 });
  const pictureFile = join(dir, "report.png");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, pictureFile);
  await click("Save");
  await waitText("Saved");
  assert.equal(readFileSync(pictureFile).subarray(1, 4).toString(), "PNG");
  await assert.rejects(w.evaluate(() => window.aero.savePicture("x.png", new Uint8Array([1, 2, 3]))), /Not a picture/);
  await shot("space-report");
  await click("Close the flight report");
  // Off, Aero is as before. The ship keeps its part.
  await settings("Ride");
  await w.getByLabel("Space game").uncheck();
  await shipPage.waitFor({ state: "detached" });
  assert.ok(await w.evaluate(() => "part-plane-engine" in JSON.parse(localStorage.getItem("aero:space"))));
  // The ride is too short for a best power. Its seconds are read once.
  await open("progress");
  await w.getByRole("heading", { name: "Time in zone", exact: true }).waitFor();
  assert.deepEqual(await w.locator(".progress h2").allInnerTexts(), ["Intensity", "Power curve", "Time in zone", "Levels", "FTP"]);
  const ridden = await w.locator(".progress-part", { hasText: "Time in zone" }).innerText();
  assert.match(ridden, /Recovery\s+\d+%\s+0 min/);
  assert.match(await w.locator(".progress-part", { has: w.getByRole("heading", { name: "FTP" }) }).innerText(), /^FTP\s+\d+ W/);
  const digests = await w.evaluate(() => Object.values(JSON.parse(localStorage.getItem("aero:digests"))));
  assert.equal(digests.length, 1);
  await shot("progress");
  await open("calendar");
  await click("Rides");
  // The details of a ride compare it with its plan.
  await w.locator(".rides button.name").first().click();
  const details = w.locator(".dialog");
  await details.locator(".review polyline").waitFor({ state: "attached" }); // Only two seconds long
  assert.match(await details.locator(".review").innerText(), /Planned\s+Ridden/);
  await shot("ride-details");
  await w.keyboard.press("Escape");
  assert.equal(await details.count(), 0);
  await click(/^Export /);
  await clickWait(w, "Save FIT");
  const recordings = await w.evaluate(async () => {
    const api = async (action, id) =>
      await (
        await fetch("/api/record", {
          method: "POST",
          headers: { "X-Aero": "1", "Content-Type": "application/json" },
          body: JSON.stringify({ action, id }),
        })
      ).json();
    const records = await api("logs", "");
    return {
      ride: await api("get", records[0].id),
      pending: await api("get", "pending"),
      count: records.length,
    };
  });
  await clickWait(w, "Save sensors (CSV)");
  await shot("rides");
  assert.equal(recordings.count, 1);
  assert.ok(recordings.ride.samples.some(row => row[7].meters.powerB?.watts === 197 && row[7].meters.power.watts === 183));

  assert.equal(recordings.ride.log.ftp, 235);
  const fit = await w.evaluate(async (id) => {
    const res = await fetch("/api/fit", {
      method: "POST",
      headers: { "X-Aero": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    return atob((await res.json()).fit).slice(8, 12);
  }, recordings.ride.log.id);
  assert.equal(fit, ".FIT");
  const typeKey = async () => {
    await settings("Connections");
    await icu.getByLabel("API key").fill("fixture-icu");
  };
  await typeKey();
  await open("calendar");
  await click("Rides");
  let upload;
  await w.route("**/api/upload", (r) => {
    upload = r.request().postDataJSON();
    return r.fulfill({ json: { duplicate: false } });
  });
  await click(/^Export /);
  await click("Upload to Intervals.icu");
  await waitText("On Intervals.icu");
  assert.equal(upload.key, "fixture-icu");
  assert.match(upload.tcx, /<Watts>177<\/Watts>/);
  assert.match(upload.tcx, /<Watts>183<\/Watts>/);
  assert.doesNotMatch(upload.tcx, /<Watts>197<\/Watts>|Pedals/);
  assert.doesNotMatch(
    readFileSync(join(dir, "diagnostics.jsonl"), "utf8"),
    /fixture-key|fixture-icu|Only 45 minutes|Indoor Bike/,
  );
  assert.equal(recordings.pending, null);
  assert.ok(
    recordings.ride.samples.every(
      (row) =>
        row[7].meter === 183 &&
        row[7].trainer === 177 &&
        row[7].cadenceSource === "power",
    ),
  );
  // And maybe a second of the rest at 0 W.
  assert.deepEqual(
    [...new Set(recordings.ride.samples.map((x) => x[1]))].filter(Boolean),
    [177, 183],
  );
  console.log(
    "recorded",
    recordings.ride.samples.length,
    "active seconds. Quick settings, loss, power selection, Plex control and workout focus passed",
  );
  await w.evaluate(() => window.aero.closeMedia());
  await w.evaluate(async ({ workout, samples }) => {
    const r = await fetch("/api/record", {
      method: "POST",
      headers: { "X-Aero": "1", "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "put",
        id: "pending",
        data: {
          workout,
          samples,
          intervals: workout.intervals,
          elapsedSec: workout.durationSec,
          intensityPct: 100,
          ftp: 200,
        },
      }),
    });
    if (!r.ok) throw Error("Could not prepare recovery checkpoint");
  }, recordings.ride);
  // A workout that the plan stretched to 60 minutes isn't in the library by that id.
  const day = await w.evaluate(async () => {
    const day = new Date().toLocaleDateString("sv");
    const { plans } = await window.aero.readProfile();
    await window.aero.savePreference("plans", { ...plans, [day]: "w-z2-flush-45@60" });
    const { profile } = await window.aero.readProfile();
    await window.aero.savePreference("profile", { ...profile, levelsDay: "2026-01-01" });
    return day;
  });
  await w.reload();
  await waitText("Unsaved ride");
  assert.equal(await w.getByText("Resume paused").count(), 0);
  await typeKey();
  let attempts = 0;
  let answer;
  const answered = new Promise((done) => (answer = done));
  await w.route("**/api/upload", async (r) => {
    assert.equal(r.request().postDataJSON().key, "fixture-icu");
    attempts++;
    if (attempts > 1) return r.fulfill({ json: { duplicate: false } });
    await answered;
    return r.fulfill({ status: 400, json: { error: "Simulated outage" } });
  });
  await open("today");
  await click("Save ride");
  const levelsDay = () => w.evaluate(async () => (await window.aero.readProfile()).profile.levelsDay);
  assert.equal(await levelsDay(), "2026-01-01");
  await click("Save and upload");
  // What the ride changes doesn't wait for the upload.
  for (let i = 0; i < 50 && ((await levelsDay()) === "2026-01-01" || !attempts); i++) await w.waitForTimeout(100);
  assert.equal(attempts, 1);
  assert.notEqual(await levelsDay(), "2026-01-01");
  answer();
  await waitText("Not uploaded yet. Try again in Calendar.");
  await waitText("Upload failed");
  assert.equal(await w.locator(".rides > li").count(), 2);
  await click("Upload 1 ride");
  await w.getByText("Upload failed").waitFor({ state: "detached" });
  assert.equal(attempts, 2);
  assert.equal(await b(/^Upload \d/).count(), 0);
  // A rider who wasn't asked yet: Today offers the game once there is a ride.
  await w.evaluate(async () => {
    const { useSpace, ...rider } = (await window.aero.readProfile()).profile;
    await window.aero.savePreference("profile", rider);
  });
  await w.reload();
  await open("today");
  await waitText("Every workout builds and flies a ship");
  await shot("space-offer");
  await click("No thanks");
  await w.getByText("Every workout builds and flies a ship").waitFor({ state: "detached" });
  assert.equal((await savedRider()).useSpace, false);
  await open("calendar");
  await click("Rides");
  // A saved ride can be deleted, after a question.
  await click(/^Export or delete /);
  await shot("delete-ride");
  await click("Delete ride");
  // The question is in the page, and a controller answers it. B is no.
  const question = w.getByRole("dialog", { name: /^Delete “.+” from .+\?$/ });
  await question.waitFor();
  assert.match(await question.innerText(), /This can’t be undone\.[^]*It stays on Intervals\.icu/);
  await navigate("b");
  await question.waitFor({ state: "detached" });
  assert.match(await w.locator(":focus").getAttribute("aria-label"), /^Export or delete /);
  await navigate("a");
  await click("Delete ride");
  await question.waitFor();
  await navigate("down");
  assert.equal(await focused(), "Cancel");
  await navigate("down");
  assert.equal(await focused(), "Delete");
  await navigate("a");
  await w.waitForFunction(() => document.querySelectorAll(".rides > li").length === 1);
  await shot("delete-ride-done");
  await click("Month");
  assert.match(await w.locator(`[data-day="${day}"]`).innerText(), /Aerobic Flush/);
  // A ride outside is the planned one of its day, until the rider says that it isn't.
  const { yesterday, plan, ftp } = await w.evaluate(async (day) => {
    const at = new Date(day + "T12:00:00");
    at.setDate(at.getDate() - 1);
    const yesterday = at.toLocaleDateString("sv");
    const { plans, profile } = await window.aero.readProfile();
    const plan = { ...plans, [yesterday]: "w-z2-base-60" };
    await window.aero.savePreference("plans", plan);
    return { yesterday, plan, ftp: profile.ftp };
  }, day);
  assert.ok(plan[day]);
  const seconds = Array.from({ length: 3700 }, (_, i) => i);
  await w.route("**/api/activities", (r) =>
    r.fulfill({
      json: [{ id: "i9", day: yesterday, start: yesterday + "T08:00:00Z", name: "Along the river", type: "Ride", seconds: 3700, tss: 45 }],
    }),
  );
  const asked = [];
  // A slow answer: the list loads again meanwhile.
  await w.route("**/api/streams", async (r) => {
    asked.push(r.request().postDataJSON().id);
    await new Promise((done) => setTimeout(done, 3000));
    return r.fulfill({ json: { time: seconds, watts: seconds.map(() => Math.round(ftp * 0.66)), heartrate: seconds.map(() => 130) } });
  });
  await w.reload();
  await typeKey();
  await settings("Connections");
  await refresh();
  await waitText("Along the river counts as Zone 2 Aerobic Base");
  await open("calendar");
  await click("Rides");
  await waitText("Intervals.icu · Along the river");
  assert.equal(await w.locator(".rides > li").count(), 2);
  await w.locator(".rides").getByRole("button", { name: /^Zone 2 Aerobic Base/ }).click();
  await waitText("62 min ridden, 60 planned.");
  await w.keyboard.press("Escape");
  await w.getByRole("button", { name: /^More about Zone 2/ }).click();
  await click("Don’t count");
  await w.locator(".rides > li").nth(1).waitFor({ state: "detached" });
  assert.deepEqual(asked, ["i9"]);
  assert.equal(calls.length, paused);
  // In the game it counts all the same, and so does a run.
  await w.route("**/api/activities", (r) =>
    r.fulfill({
      json: [
        { id: "i9", day: yesterday, start: yesterday + "T08:00:00Z", name: "Along the river", type: "Ride", seconds: 3700, tss: 45 },
        { id: "i10", day: yesterday, start: yesterday + "T12:00:00Z", name: "Up the hill", type: "Run", seconds: 1800, tss: 40 },
      ],
    }),
  );
  await settings("Connections");
  await refresh();
  await settings("Ride");
  await w.getByLabel("Space game").check();
  await w.waitForFunction(() => JSON.parse(localStorage.getItem("aero:space"))["ride-icu-i10"]);
  const paid = await w.evaluate(() => JSON.parse(localStorage.getItem("aero:space")));
  assert.deepEqual(["ride-icu-i9", "ride-icu-i10"].map((id) => [paid[id].sport, paid[id].sec, paid[id].done]), [[0, 3700, true], [1, 1800, true]]);
  await shipPage.click();
  await click("Stores");
  await w.getByRole("heading", { name: "Last workout" }).waitFor();
  await shot("space-others");
  console.log(
    "Paused recovery, original FTP, completed checkpoint and save without control passed",
  );
  assert.deepEqual(
    httpFailures,
    [
      ["/api/coach", 400],
      ["/api/route", 400],
      ["/api/control", 400],
      ["/api/upload", 400],
    ],
    "Only the simulated quota, power loss and upload errors are expected",
  );
  assert.deepEqual(errors, []);
  // Closing Aero's window closes Plex too, and the app ends without an error.
  await w.evaluate(() => window.aero.open());
  for (let i = 0; i < 50 && (await w.evaluate(() => window.aero.displays())).mediaStatus !== "Plex open"; i++)
    await w.waitForTimeout(100);
  assert.equal((await w.evaluate(() => window.aero.displays())).mediaStatus, "Plex open");
  await app.evaluate(() => {
    // Otherwise Electron shows a dialog and waits.
    process.on("uncaughtException", (error) => {
      console.error(error);
      process.exit(9);
    });
  });
  const ended = new Promise((done) => app.process().once("exit", done));
  await w.evaluate(() => window.aero.close());
  assert.equal(await Promise.race([ended, new Promise((done) => setTimeout(done, 20000, "still open"))]), 0);
  console.log("Closing with Plex open passed");
} catch (error) {
  // First, as Aero doesn't close during a ride.
  console.error(error);
  // What was there, as nobody can look at GitHub's computers.
  const there = Promise.allSettled([
    app.evaluate(({ BrowserWindow, screen }) =>
      BrowserWindow.getAllWindows().map((x) => ({
        title: x.getTitle(),
        seen: x.isVisible(),
        full: x.isFullScreen(),
        ...x.getBounds(),
        area: screen.getDisplayMatching(x.getBounds()).workArea,
      })),
    ),
    ...app.windows().map((page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 1500))),
  ]);
  const late = new Promise((done) => setTimeout(done, 3000, { reason: "Aero doesn't answer" }));
  for (const { value, reason } of [await Promise.race([there, late])].flat()) console.error(JSON.stringify(value ?? String(reason)));
  app.process().kill("SIGKILL");
  process.exitCode = 1;
}
