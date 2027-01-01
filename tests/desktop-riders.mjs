// Several riders on one computer, in the desktop app itself.
import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { skipSetup } from "./first-start.mjs";

const dir = mkdtempSync(join(tmpdir(), "aero-riders-"));
const exe = process.env.AERO_EXECUTABLE;
const errors = [];
let app, w;
async function start() {
  app = await electron.launch({
    executablePath:
      exe ||
      join(
        process.cwd(),
        "node_modules/electron/dist",
        { win32: "electron.exe", darwin: "Electron.app/Contents/MacOS/Electron" }[process.platform] ?? "electron",
      ),
    args: [
      ...(exe ? [] : ["."]),
      ...(process.platform === "linux" ? ["--ozone-platform=x11", "--disable-gpu", "--force-device-scale-factor=1"] : []),
    ],
    env: { ...process.env, AERO_TEST: dir },
    chromiumSandbox: true,
    timeout: 20000,
  });
  w = await app.firstWindow({ timeout: 15000 });
  w.on("pageerror", (error) => errors.push(error.message));
  w.on("dialog", (alert) => {
    errors.push("Alert: " + alert.message());
    void alert.accept().catch(() => {});
  });
  w.setDefaultTimeout(process.env.CI ? 20000 : 6000);
}
const button = (name, exact = true) => w.getByRole("button", { name, exact }).first();
const click = (name, exact) => button(name, exact).click();
const press = (key) =>
  app
    .evaluate(({ BrowserWindow }, key) => {
      BrowserWindow.getAllWindows()[0].webContents.send("aero:event", { type: "navigate", key, quick: false });
    }, key)
    .then(() => w.waitForTimeout(120));
const shot = (name) => process.env.AERO_SHOTS && w.screenshot({ path: join(process.env.AERO_SHOTS, name + ".png") });
const focused = () => w.evaluate(() => document.activeElement.innerText.split("\n").at(-1));
const asks = () => w.getByRole("heading", { name: "Who’s riding?" }).waitFor();
const call = (op, body) =>
  w.evaluate(
    async ([op, body]) =>
      (
        await fetch("/api/" + op, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Aero": "1" },
          body: JSON.stringify(body ?? {}),
        })
      ).json(),
    [op, body],
  );
const settings = async (group) => {
  await w.locator('[data-pad-page="settings"]').click();
  await click(group);
};
const rename = async (name) => {
  await settings("Profile");
  await w.getByLabel("Name", { exact: true }).fill(name);
  await w.keyboard.press("Tab");
  await w.locator(".side .rider", { hasText: name }).waitFor();
};
const rideOf = (id) =>
  call("record", { action: "finish", id, data: { log: { id, start: 1710000000000, workoutName: id }, samples: [] } });
const rides = async () => (await call("record", { action: "logs" })).map((log) => log.id);
const names = async () => (await w.evaluate(() => window.aero.riders())).list.map((one) => one.name);
const others = () => (existsSync(join(dir, "riders")) ? readdirSync(join(dir, "riders")) : []);

try {
  // One rider isn't asked.
  await start();
  await skipSetup(w);
  await rename("Ann");
  await rideOf("ann-1");
  await settings("Riders");
  assert.equal(await button("Switch rider").count(), 0);
  await shot("riders-one");

  // Out of a first start that nobody finishes, and in again.
  await click("Add rider", false);
  const setup = w.getByRole("dialog", { name: "Set up Aero" });
  await setup.waitFor();
  await shot("riders-new");
  const [ben] = others();
  assert.match(ben, /^[0-9a-f]{12}$/);
  await setup.getByRole("button", { name: "Close" }).click();
  await w.locator(".side .rider", { hasText: "Ann" }).waitFor();
  assert.deepEqual([await names(), await rides()], [["Ann"], ["ann-1"]]);
  await settings("Riders");
  await click("Add rider", false);
  await skipSetup(w);
  assert.deepEqual(others(), [ben], "The unfinished rider is taken again");
  await rename("Ben");
  assert.deepEqual(await rides(), []);

  // One who left their account or a key in the first start stays in the list, so that
  // nobody else gets it.
  await settings("Riders");
  await click("Add rider", false);
  await setup.waitFor();
  const cem = others().find((id) => id !== ben);
  await w.evaluate(() => window.aero.savePreference("account", { email: "cem@example.com" }));
  await setup.getByRole("button", { name: "Close" }).click();
  await asks();
  assert.deepEqual(await names(), ["Ann", "Ben", "Rider"]);
  await click("Add rider", false);
  await setup.waitFor();
  assert.equal(others().length, 3);
  assert.equal((await w.evaluate(() => window.aero.readProfile())).account, undefined);
  await setup.getByRole("button", { name: "Close" }).click();
  await asks();
  await click("Rider", true);
  await setup.waitFor();
  // The account knows this rider, and that the space game is on. So setup asks for neither.
  const known = { name: { name: "Cem" }, ftp: { ftp: 230, saved: true }, useSpace: { useSpace: true } };
  const book = { "start-2026-12-21": { at: 1.79e12, week: "2026-12-21" }, "ride-cem": { at: 1.79e12, week: "2026-12-21", cargo: 5 }, "guide-seen": { at: 1.79e12, week: "2026-12-21" } };
  const items = [["profile", known], ["space", book]].flatMap(([kind, all]) => Object.entries(all).map(([id, value], i) => ({ kind, id, value, version: i + 1 })));
  const answers = {
    status: { email: null, account: null },
    "sign-in": { email: "cem@example.com", account: "C" },
    local: { rides: {}, workouts: {}, state: null },
    sync: { version: 9, changes: items, more: false, refused: [] },
    overview: { devices: [] },
  };
  const server = (route) => route.fulfill({ json: answers[route.request().postDataJSON().action] ?? {} });
  await app.context().route("**/api/account", server);
  const next = (name) => setup.getByRole("button", { name, exact: true }).click();
  await next("I have an account");
  await setup.getByLabel("Email").fill("cem@example.com");
  await setup.getByLabel("Password").fill("correct horse battery");
  await next("Sign in");
  await setup.getByRole("heading", { name: "Signed in" }).waitFor();
  await next("Continue");
  assert.match(await setup.innerText(), /Space game\s+On/);
  await shot("riders-known");
  await next("Let’s go");
  await setup.waitFor({ state: "detached" });
  await w.locator('[data-pad-page="ship"]').waitFor();
  assert.deepEqual(Object.keys((await w.evaluate(() => window.aero.readProfile())).space).sort(), Object.keys(book).sort());
  await app.context().unroute("**/api/account", server);
  await settings("Riders");
  await click(/^Remove /);
  await w.getByRole("button", { name: "Remove", exact: true }).click();
  await asks();
  assert.ok(!others().includes(cem));
  rmSync(join(dir, "riders", others().find((id) => id !== ben)), { recursive: true });
  await click("Ben");
  await w.locator(".side .rider", { hasText: "Ben" }).waitFor();
  await rideOf("ben-1");
  await w.evaluate(() => window.aero.savePreference("favorites", ["w-z2-base-60"]));
  assert.equal((await call("status")).fitDir, join(dir, "rides", "Ben"));
  await settings("Riders");
  await button("Switch rider").waitFor();
  await shot("riders-two");
  // A long name leaves the button in the menu.
  await rename("Maximiliane-Alexandra von Hohenstein");
  const [side, change] = await w.evaluate(() =>
    [".side", ".side .rider > :last-child"].map((s) => document.querySelector(s).getBoundingClientRect().right));
  await shot("riders-long-name");
  assert.ok(change <= side, `The button ends at ${change}, and the menu at ${side}`);
  await rename("Ben");
  await app.close();

  // The next start asks. The controller alone can answer.
  await start();
  await asks();
  assert.equal(await w.locator(".side").count(), 0);
  assert.equal(await focused(), "Ben", "who rode last");
  await shot("riders-who");
  await press("left");
  assert.equal(await focused(), "Ann");
  await press("a");
  await w.locator(".side .rider", { hasText: "Ann" }).waitFor();
  assert.deepEqual(await rides(), ["ann-1"]);
  assert.equal((await call("status")).fitDir, join(dir, "rides"));
  assert.deepEqual((await w.evaluate(() => window.aero.readProfile())).favorites ?? [], []);

  // And at any time after that, but not during a ride.
  await w.evaluate(() => window.aero.ride(true, false));
  for (const change of ["switchRider", "addRider"])
    await assert.rejects(w.evaluate((change) => window.aero[change](), change), /Finish the ride first/);
  // A page that loads again has no ride. Nothing does that by a key.
  const keys = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().items.flatMap(({ submenu }) => submenu.items.map(({ role }) => role)),
  );
  assert.ok(keys.includes("copy") && !keys.some((role) => /reload/i.test(role)), keys.join());
  await w.reload();
  await w.locator(".side .rider", { hasText: "Ann" }).waitFor();
  await shot("riders-menu");
  await click("Switch rider");
  await asks();
  // What comes too late from the page before is for nobody.
  await w.evaluate(() => window.aero.savePreference("favorites", ["late"]));
  assert.equal(await focused(), "Ann");
  await click("Ben");
  await w.locator(".side .rider", { hasText: "Ben" }).waitFor();
  assert.deepEqual(await rides(), ["ben-1"]);
  assert.deepEqual((await w.evaluate(() => window.aero.readProfile())).favorites, ["w-z2-base-60"]);
  assert.ok(!readFileSync(join(dir, "rider-v1.json"), "utf8").includes("late"));

  // Only the rider who leaves is gone.
  await settings("Riders");
  await click("Remove Ben");
  await shot("riders-remove");
  await click("Cancel");
  assert.deepEqual(others(), [ben]);
  await click("Remove Ben");
  await w.getByRole("button", { name: "Remove", exact: true }).click();
  await w.locator(".side .rider", { hasText: "Ann" }).waitFor();
  assert.deepEqual([others(), await names(), await rides()], [[], ["Ann"], ["ann-1"]]);
  assert.deepEqual(await w.evaluate((id) => Object.keys(localStorage).filter((key) => key.startsWith(id)), ben), []);
  assert.equal(JSON.parse(readFileSync(join(dir, "rider-v1.json"), "utf8")).profile.name, "Ann");
  await app.close();
  await start();
  await w.locator(".side .rider", { hasText: "Ann" }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Several riders passed");
  await app.close().catch(() => {});
} catch (error) {
  // First, as Aero doesn't close during a ride.
  console.error(error);
  app.process().kill("SIGKILL");
  process.exitCode = 1;
}
