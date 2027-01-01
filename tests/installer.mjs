// Installs the Setup, .deb or .dmg in release/, updates it from inside Aero, and removes it.
// Only for a disposable computer. The "new release" comes from this test's own server.
import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";
import { skipSetup } from "./first-start.mjs";
import { explain } from "./stuck.mjs";

assert.ok(process.env.CI || process.env.AERO_DISPOSABLE, "This installs and removes Aero");
const windows = process.platform === "win32";
const mac = process.platform === "darwin";
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const file = (name) => fs.realpathSync(join("release", "v" + version, name));
// What the rider downloads, and what Aero downloads to update itself.
const installer = file(windows ? "Aero-Setup-x64.exe" : mac ? `Aero-Mac-${process.arch}.dmg` : "Aero-Linux-x64.deb");
const update = mac ? file(`Aero-Mac-${process.arch}.zip`) : installer;
const name = basename(update);
const dir = windows
  ? join(process.env.LOCALAPPDATA, "Programs", "aero-trainer")
  : mac
    ? "/Applications/Aero.app"
    : "/opt/Aero Trainer";
const exe = join(dir, windows ? "Aero.exe" : mac ? "Contents/MacOS/Aero" : "Aero");
const resources = join(dir, mac ? "Contents/Resources/app" : "resources/app");
const shortcut = windows
  ? join(process.env.APPDATA, "Microsoft/Windows/Start Menu/Programs/Aero Trainer.lnk")
  : mac
    ? exe
    : "/usr/share/applications/Aero.desktop";
const run = (file, ...args) => execFileSync(file, args, { stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });
const root = (...args) => (process.getuid() ? run("sudo", ...args) : run(...args));
const until = async (what, check, seconds = 90) => {
  for (let i = 0; i < seconds * 4; i++) {
    if (await check()) return;
    await delay(250);
  }
  assert.fail("Waited for: " + what);
};
const running = () =>
  windows
    ? run("tasklist", "/FI", "IMAGENAME eq Aero.exe", "/FO", "CSV", "/NH").includes("Aero.exe")
    : mac
      ? run("ps", "-axo", "comm=").split("\n").includes(exe)
      : fs.readdirSync("/proc").some((id) => {
        try {
          return /^\d+$/.test(id) && fs.readlinkSync(`/proc/${id}/exe`).startsWith(exe);
        } catch {
          return false;
        }
      });
const stop = () => {
  try {
    if (windows) run("taskkill", "/F", "/T", "/IM", "Aero.exe");
    else run("pkill", "-f", exe);
  } catch {}
};

// The installed files, before and after.
if (windows) run(installer, "/S");
else if (mac) {
  const disk = fs.mkdtempSync(join(tmpdir(), "aero-disk-"));
  run("hdiutil", "attach", "-quiet", "-nobrowse", "-readonly", "-mountpoint", disk, installer);
  assert.equal(fs.readlinkSync(join(disk, "Applications")), "/Applications");
  run("ditto", join(disk, basename(dir)), dir);
  run("hdiutil", "detach", "-quiet", disk);
  run("codesign", "--verify", "--deep", "--strict", dir);
  const info = JSON.parse(run("plutil", "-convert", "json", "-o", "-", join(dir, "Contents/Info.plist")));
  // Without this text macOS closes Aero when it looks for sensors.
  assert.match(info.NSBluetoothAlwaysUsageDescription, /trainer/);
  assert.equal(info.CFBundleShortVersionString, version);
  // Every program and library inside runs on the oldest macOS that the app asks for.
  const needs = run(
    "sh",
    "-c",
    `find "$1" -type f \\( -name '*.dylib' -o -name '*.so' -o -perm +111 \\) -exec otool -l {} + 2>/dev/null | awk '$1 == "minos" { print $2 }' | sort -u`,
    "sh",
    dir,
  ).split("\n").filter(Boolean);
  assert.ok(needs.length);
  for (const v of needs) assert.ok(parseFloat(v) <= parseFloat(info.LSMinimumSystemVersion), "macOS " + v);
} else root("apt-get", "install", "--yes", installer);
await until("the installed app", () => fs.existsSync(exe) && fs.existsSync(shortcut));
await delay(windows ? 3000 : 0);
if (!windows && !mac) assert.ok(fs.existsSync("/usr/lib/udev/rules.d/70-aero-ant.rules"));
// desktop/updates.ts knows an installed copy by this file.
if (windows) {
  assert.deepEqual(fs.readdirSync(dir).filter((x) => /uninstall/i.test(x)), ["Uninstall Aero.exe"]);
  // The taskbar and the shortcuts take Aero's icon and name from inside the program.
  const { entries } = NtExecutableResource.from(NtExecutable.from(fs.readFileSync(exe)));
  const [icon] = Resource.IconGroupEntry.fromEntries(entries);
  const sums = (images) =>
    images.map((x) => createHash("sha256").update(Buffer.from(x.isIcon() ? x.generate() : x.bin)).digest("hex"));
  assert.deepEqual(
    sums(icon.getIconItemsFromEntries(entries)),
    sums(Data.IconFile.from(fs.readFileSync("packaging/icon.ico")).icons.map((x) => x.data)),
  );
  const shown = run("powershell", "-NoProfile", "-Command", `(Get-Item '${exe}').VersionInfo | ForEach-Object { $_.FileDescription; $_.ProductVersion }`);
  assert.deepEqual(shown.trim().split(/\r?\n/), ["Aero Trainer", version]);
}
stop();
console.log("Installed", exe);

// A newer release, which is the same file. If CI built it for a release, it goes by that name.
let tag = `v${version}-build.99`;
const repo = JSON.parse(fs.readFileSync(join(resources, "package.json"), "utf8")).releases || "VirgilOvid/Aero-Build";
const bytes = fs.readFileSync(update);
const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
const damaged = Buffer.from(bytes);
damaged[damaged.length >> 1] ^= 1;
let served = damaged;
const row = () => ({ tag_name: tag, assets: [{ name, state: "uploaded", size: bytes.length, digest }] });
const asked = [];
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  asked.push(pathname);
  if (pathname === `/repos/${repo}/releases`) return res.end(JSON.stringify([row()]));
  if (pathname === `/repos/${repo}/releases/tags/${tag}`) return res.end(JSON.stringify(row()));
  if (pathname === `/${repo}/releases/download/${tag}/${name}`) return res.end(served);
  res.writeHead(404).end();
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));

const profile = fs.mkdtempSync(join(tmpdir(), "aero-installed-"));
const env = {
  ...process.env,
  AERO_TEST: profile,
  AERO_MEDIA_FIXTURE: "1",
  AERO_RELEASES: "http://127.0.0.1:" + server.address().port,
};
if (!windows && !mac) {
  // Nobody can type a password here.
  const bin = join(profile, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(join(bin, "pkexec"), '#!/bin/sh\n[ "$(id -u)" = 0 ] && exec "$@"\nexec sudo "$@"\n', { mode: 0o755 });
  env.PATH = bin + delimiter + env.PATH;
}
const args = windows || mac ? ["--mute-audio"] : ["--ozone-platform=x11", "--disable-gpu", "--mute-audio"];
// Only for root in a container
if (process.env.AERO_NO_SANDBOX) args.push("--no-sandbox");
const launch = () =>
  electron.launch({ executablePath: exe, args, env, chromiumSandbox: !process.env.AERO_NO_SANDBOX, timeout: 60000 });
let app = await launch();
const pause = 60000;
const offer = "Update to " + tag.slice(1);
try {
  let w = await app.firstWindow();
  w.setDefaultTimeout(pause);
  await skipSetup(w);
  const button = (label) => w.getByRole("button", { name: label, exact: true }).first();
  // It downloads by itself, but the file is damaged. Aero refuses it and stays as it is.
  await button(offer).waitFor();
  assert.ok(asked.includes(`/repos/${repo}/releases`), asked.join(" "));
  assert.match((await w.evaluate(() => window.aero.updates())).error, /damaged.*Nothing changed/);
  served = bytes;

  // Full screen has a way out inside Aero.
  if (!mac) {
    await w.evaluate(() => window.aero.screen("workout"));
    await button("Minimize").waitFor({ state: "detached" });
    await button("Leave full screen").click();
    await button("Minimize").waitFor();
    // To a window that looks like one, and not as large as the screen.
    const share = () => w.evaluate(() => Math.min(outerWidth / screen.availWidth, outerHeight / screen.availHeight));
    await until("a smaller window", async () => (await share()) < 0.95, 5);
  }

  // Not during a ride.
  await w.evaluate(() => window.aero.ride(true, false));
  await button(offer).click();
  await w.getByText("Finish the ride before updating.").first().waitFor();
  await w.evaluate(() => window.aero.ride(false, false));

  await button(offer).click();
  await button("Restart to update").waitFor();
  const before = fs.statSync(exe).ctimeMs;
  // GitHub's Macs can stay on their way into full screen, where macOS closes no window.
  if (mac) await w.evaluate(() => window.aero.screen("workout"));
  // Without the arguments of this test, as Aero starts again by itself.
  await app.evaluate((_, args) => void process.argv.splice(1, process.argv.length, ...args), args);
  await Promise.all([
    app.waitForEvent("close", { timeout: 120000 }),
    button("Restart to update").click(),
  ]);
  await until("the new files", () => fs.existsSync(exe) && fs.statSync(exe).ctimeMs > before, 120);
  await until("Aero to open again", running, 60);
  console.log("Updated from inside Aero, and it opened again");
  await delay(4000);
  assert.ok(running(), "Aero is still open");
  stop();
  await until("Aero to close", () => !running());

  // It is not offered again.
  tag = JSON.parse(fs.readFileSync(join(resources, "package.json"), "utf8")).release || tag;
  app = await launch();
  w = await app.firstWindow();
  w.setDefaultTimeout(pause);
  const { latest, looked } = await w.evaluate(() => window.aero.checkUpdates());
  assert.deepEqual({ latest, looked }, { latest: "", looked: true });
  await delay(4000); // Aero's own look
  assert.equal(await button("Restart to update").count(), 0);
  // The next one, without a click, goes in when Aero closes, which doesn't open again. Linux
  // would ask for a password.
  tag = `v${version}-build.100`;
  await w.evaluate(() => window.aero.checkUpdates());
  await button("Restart to update").waitFor();
  const old = fs.statSync(exe).ctimeMs;
  await w.evaluate(() => window.aero.screen("workout"));
  if (mac) await app.close();
  else await Promise.all([app.waitForEvent("close"), button("Close Aero").click()]);
  if (windows || mac) await until("the update", () => fs.existsSync(exe) && fs.statSync(exe).ctimeMs > old, 120);
  await delay(8000);
  assert.equal(fs.statSync(exe).ctimeMs > old, windows || mac);
  assert.ok(!running(), "Aero stays closed");
  console.log(windows || mac ? "Updated while it closed" : "Waits for the button");
} catch (error) {
  console.error(error);
  await explain(app, profile).catch(console.error);
  throw error;
} finally {
  await app.close().catch(() => {});
  stop();
  server.close();
}

if (windows) run(join(dir, "Uninstall Aero.exe"), "/S");
else if (mac) fs.rmSync(dir, { recursive: true });
else root("apt-get", "remove", "--yes", "aero-trainer");
await until("the removal", () => !fs.existsSync(exe) && !fs.existsSync(shortcut));
assert.ok(fs.existsSync(join(profile, "rider-v1.json")), "The profile stays");
console.log("Removed");
