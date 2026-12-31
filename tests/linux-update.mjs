// Run on a private virtual desktop with AERO_PACKAGE pointing at an unpacked
// Linux build. The only network traffic is the real GitHub release lookup/download.
import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { skipSetup } from "./first-start.mjs";
const expected = process.env.AERO_EXPECT_UPDATE;
assert.ok(
  process.env.AERO_TEST_COMPOSITOR && expected && process.env.AERO_PACKAGE,
);
const profile = fs.mkdtempSync(join(tmpdir(), "aero-upgrade-"));
const dest = join(profile, "aero-desktop");
const old = join(dest, "version-fixture");
const current = join(dest, "current");
fs.mkdirSync(dest);
fs.cpSync(resolve(process.env.AERO_PACKAGE), old, { recursive: true });
fs.symlinkSync(old, current);
const manifest = join(old, "resources/app/package.json");
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
// Only the disposable copy advertises an older version for update discovery.
fs.writeFileSync(
  manifest,
  JSON.stringify({ ...read(manifest), version: "0.0.1" }),
);
const app = await electron.launch({
  executablePath: join(current, "Aero"),
  args: ["--ozone-platform=x11", "--disable-gpu", "--mute-audio"],
  chromiumSandbox: true,
  env: { ...process.env, AERO_TEST: profile, AERO_MEDIA_FIXTURE: "1" },
});
console.log(profile);
try {
  const w = await app.firstWindow();
  await skipSetup(w);
  const click = (name) =>
    w.getByRole("button", { name, exact: true }).first().click();
  await w.locator('[data-pad-page="settings"]').click();
  await click("About");
  await click("Check for updates");
  await w
    .getByText("New version: " + expected, { exact: true })
    .waitFor();
  await w.evaluate(async () => {
    const saved = await window.aero.readProfile();
    await window.aero.savePreference("profile", { ...saved.profile, ftp: 222 });
    await window.aero.ride(true, false);
  });
  await click("Download update");
  await w.getByText("Finish the ride before updating.").waitFor();
  await w.evaluate(() => window.aero.ride(false, false));
  await click("Download update");
  await w
    .getByText(/Ready: |Nothing changed/)
    .waitFor({ timeout: 90000 });
  assert.ok(
    await w
      .getByText("Ready: " + expected, { exact: true })
      .isVisible(),
  );
  assert.equal(fs.readlinkSync(current), old);
  console.log(
    "Ride guard and GitHub download verified. Current is still unchanged.",
  );
  await w.evaluate(() => window.aero.ride(true, false));
  await click("Restart to update");
  await w.getByText("Finish the ride before updating.").waitFor();
  assert.equal(fs.readlinkSync(current), old);
  await w.evaluate(() => window.aero.ride(false, false));
  // Omit the Playwright debug args when relaunching outside the harness.
  await app.evaluate(
    () =>
      process.argv.splice(
        1,
        process.argv.length,
        "--ozone-platform=x11",
        "--disable-gpu",
        "--mute-audio",
      ).length,
  );
  await Promise.all([
    app.waitForEvent("close", { timeout: 20000 }),
    click("Restart to update"),
  ]);
  assert.equal(
    fs.readFileSync(join(current, ".release-tag"), "utf8"),
    expected,
  );
  assert.ok(fs.existsSync(join(old, "Aero")));
  const events = () =>
    fs
      .readFileSync(join(profile, "diagnostics.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x).event);
  for (
    let i = 0;
    i < 120 &&
    (events().lastIndexOf("placement") < events().lastIndexOf("quit") ||
      events().filter((x) => x === "startup").length < 2);
    i++
  )
    await delay(150);
  assert.ok(
    events().filter((x) => x === "startup").length >= 2,
    events().join(","),
  );
  assert.ok(
    events().lastIndexOf("placement") > events().lastIndexOf("startup"),
    events().join(","),
  );
  assert.equal(read(join(profile, "rider-v1.json")).profile.ftp, 222);
  console.log(
    "Restarted into",
    expected,
    "with the previous profile and installation retained",
  );
  execFileSync("swaymsg", ['[title="^Aero Trainer$"]', "kill"]);
  for (
    let i = 0;
    i < 50 && events().lastIndexOf("quit") < events().lastIndexOf("startup");
    i++
  )
    await delay(100);
  if (
    events().includes("quit") &&
    events().lastIndexOf("quit") > events().lastIndexOf("startup")
  )
    fs.rmSync(profile, { recursive: true, force: true });
} finally {
  await app.close().catch(() => {});
}
