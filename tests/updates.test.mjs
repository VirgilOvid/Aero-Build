import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  activateRelease,
  assetNames,
  managedInstall,
  installedRelease,
  installKind,
  newerBuild,
  noteInstall,
  releaseAsset,
  replaceApp,
  tidy,
  verify,
  verifyAndExtract,
} from "../shell/desktop/updates.js";

const name = assetNames.folder;
const tag = "v0.4.5-build.2";
const asset = {
  name,
  state: "uploaded",
  digest: "sha256:" + "1".repeat(64),
  size: 4,
};
const release = { tag_name: tag, assets: [asset] };
function temporary(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), "aero-test-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("Only the offered release with an uploaded, verifiable asset is accepted", () => {
  assert.equal(releaseAsset(release, tag, name).size, 4);
  // Each kind of installation gets its own file.
  assert.throws(() => releaseAsset(release, tag, assetNames.windows));
  for (const row of [
    { ...release, draft: true },
    { ...release, tag_name: "v0.4.5-build.3" },
    ...[
      { name: "Aero-source.zip" },
      { digest: "" },
      { state: "new" },
      { size: 0 },
    ].map((x) => ({ ...release, assets: [{ ...asset, ...x }] })),
  ])
    assert.throws(() => releaseAsset(row, tag, name));
});
test("Truncated and corrupt downloads stop before extraction", async (t) => {
  const dir = temporary(t);
  fs.writeFileSync(join(dir, name), "bad");
  await assert.rejects(verifyAndExtract(dir, tag, asset), /Incomplete/);
  fs.writeFileSync(join(dir, name), "bad!");
  await assert.rejects(verifyAndExtract(dir, tag, asset), /Digest mismatch/);
  await assert.rejects(verify(join(dir, name), asset), /Digest mismatch/);
  assert.deepEqual(fs.readdirSync(dir), [name]);
});
test("A same-version rebuild is remembered and not offered again", (t) => {
  const dir = temporary(t);
  fs.writeFileSync(join(dir, ".release-tag"), tag);
  assert.equal(installedRelease(dir, "0.4.4"), "0.4.4");
  assert.equal(newerBuild([release], installedRelease(dir, "0.4.5"), name), "");
});
test("A test build gets the release of its version", () => {
  const rows = [{ ...release, tag_name: "v0.4.5" }];
  assert.equal(newerBuild(rows, "0.4.5", name), "v0.4.5");
  assert.equal(newerBuild(rows, "v0.4.5", name), "");
  assert.equal(newerBuild(rows, "0.4.6", name), "");
});
test("A release without its tag inside is installed only once", (t) => {
  const dir = temporary(t);
  const rows = [{ ...release, tag_name: "v0.4.5" }];
  const resources = join(dir, "resources/app");
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(join(resources, "package.json"), JSON.stringify({ version: "0.4.5" }));
  const downloads = join(dir, "updates");
  const installed = (version) => installedRelease(dir, version, resources, downloads);
  assert.equal(newerBuild(rows, installed("0.4.5"), name), "v0.4.5");
  noteInstall(downloads, join(downloads, ".download-v0.4.5")); // No folder, so no note, and no error
  assert.equal(installed("0.4.5"), "0.4.5");
  fs.mkdirSync(downloads);
  noteInstall(downloads, join(downloads, ".download-v0.4.5"));
  assert.equal(installed("0.4.5"), "v0.4.5");
  assert.equal(newerBuild(rows, installed("0.4.5"), name), "");
  assert.equal(newerBuild([{ ...release, tag_name: "v0.4.6" }, ...rows], installed("0.4.5"), name), "v0.4.6");
  // Setup didn't get to it, so this is still the old version.
  assert.equal(newerBuild(rows, installed("0.4.4"), name), "v0.4.5");
  // What the package says counts first.
  fs.writeFileSync(join(resources, "package.json"), JSON.stringify({ release: "v0.4.5-build.7" }));
  assert.equal(installed("0.4.5"), "v0.4.5-build.7");
});
test("Only a computer with a test build gets test builds", () => {
  const row = (tag_name, prerelease) => ({ ...release, tag_name, prerelease });
  const rows = [row("v0.5.2-build.2", true), row("v0.5.2-build.1", true), row("v0.4.17", false), row("v0.4.16", false)];
  assert.equal(newerBuild(rows, "v0.4.16", name), "v0.4.17");
  assert.equal(newerBuild(rows, "v0.4.17", name), "");
  assert.equal(newerBuild(rows, "0.4.17", name), "v0.4.17");
  assert.equal(newerBuild(rows, "v0.5.2-build.1", name), "v0.5.2-build.2");
  assert.equal(newerBuild(rows, "v0.5.2-build.2", name), "");
  // Then the release itself, and no test build that was taken back.
  assert.equal(newerBuild([row("v0.5.3", false), ...rows], "v0.5.2-build.2", name), "v0.5.3");
  assert.equal(newerBuild(rows.slice(1), "v0.5.1-build.1", name), "");
});
test("Only the downloads and versions that are still of use stay", async (t) => {
  const dir = temporary(t);
  const exe = "Aero";
  for (const [i, x] of [".download-v0.4.5", ".download-v0.4.6", ".download-old", "version-a", "version-b", "version-c", "mine"].entries()) {
    fs.mkdirSync(join(dir, x));
    fs.writeFileSync(join(dir, x, exe), "");
    fs.utimesSync(join(dir, x), i, i);
  }
  const left = async (names) => {
    for (let i = 0; i < 100 && fs.readdirSync(dir).length > names.length; i++) await delay(20);
    assert.deepEqual(fs.readdirSync(dir).sort(), names.sort());
  };
  tidy(join(dir, "none"), "0.4.5");
  tidy(dir, "v0.4.5", join(dir, "mine", exe));
  await left([".download-v0.4.6", "version-a", "version-b", "version-c", "mine"]);
  if (process.platform === "win32") return;
  fs.symlinkSync(join(dir, "version-a"), join(dir, "current"));
  tidy(dir, "v0.4.5", join(dir, "version-a", exe));
  await left([".download-v0.4.6", "version-a", "version-c", "mine", "current"]);
});
test("Setup and the .deb know their release from the package", (t) => {
  const dir = temporary(t);
  assert.equal(installedRelease(dir, "0.4.5"), "0.4.5");
  fs.mkdirSync(join(dir, "resources/app"), { recursive: true });
  fs.writeFileSync(join(dir, "resources/app/package.json"), JSON.stringify({ release: tag }));
  assert.equal(installedRelease(dir, "0.4.5"), tag);
  assert.equal(installedRelease(dir, "0.4.6"), "0.4.6");
  // The updater of a folder writes its own note, which counts first.
  fs.writeFileSync(join(dir, ".release-tag"), "v0.4.5-build.3");
  assert.equal(installedRelease(dir, "0.4.5"), "v0.4.5-build.3");
  // On a Mac the package isn't next to the executable.
  const mac = join(dir, "Contents/Resources/app");
  fs.mkdirSync(mac, { recursive: true });
  fs.writeFileSync(join(mac, "package.json"), JSON.stringify({ release: tag }));
  assert.equal(installedRelease(join(dir, "Contents/MacOS"), "0.4.5", mac), tag);
});
test("Only installed copies update themselves", (t) => {
  const dir = temporary(t);
  const list = join(dir, "aero-trainer.list");
  const exe = join(fs.realpathSync(dir), "Aero");
  fs.writeFileSync(exe, "");
  const kind = (platform) => installKind(join(dir, "none"), exe, platform, list);
  assert.deepEqual(["win32", "linux", "darwin"].map(kind), ["", "", ""]);
  fs.writeFileSync(join(dir, "Uninstall Aero.exe"), "");
  assert.equal(kind("win32"), "windows");
  // A portable copy next to an installed .deb
  fs.writeFileSync(list, "/opt/Aero Trainer/Aero\n");
  assert.equal(kind("linux"), "");
  fs.writeFileSync(list, "/.\n" + exe + "\n");
  assert.equal(kind("linux"), "deb");
});
/** An app for a Mac, with one file that says which. */
function macApp(at, text) {
  const exe = join(at, "Contents/MacOS/Aero Trainer");
  fs.mkdirSync(join(exe, ".."), { recursive: true });
  fs.writeFileSync(exe, text);
  return exe;
}
test("A Mac app updates itself in a folder where it may be replaced", (t) => {
  const dir = temporary(t);
  const exe = macApp(join(dir, "Aero Trainer.app"), "old");
  assert.equal(installKind("", exe, "darwin"), "mac");
  assert.equal(installKind("", macApp(join(dir, "loose"), "old"), "darwin"), "");
  assert.equal(installKind("", join(dir, "gone/Aero.app/Contents/MacOS/Aero"), "darwin"), "");
});
test("A Mac update replaces the whole app, or leaves the old one", (t) => {
  const dir = temporary(t);
  // The rider renamed it.
  const app = join(dir, "My Aero.app");
  const exe = macApp(app, "old");
  const folder = join(dir, "download");
  fs.mkdirSync(folder);
  assert.throws(() => replaceApp(exe, folder, () => assert.fail()), /ENOENT/);
  assert.equal(fs.readFileSync(exe, "utf8"), "old");
  macApp(join(folder, "new/My Aero.app"), "new");
  assert.throws(
    () =>
      replaceApp(exe, folder, () => {
        throw Error("restart failed");
      }),
    /restart failed/,
  );
  assert.equal(fs.readFileSync(exe, "utf8"), "old");
  const opened = [];
  replaceApp(exe, folder, (x) => opened.push(x));
  assert.deepEqual(opened, [app]);
  assert.equal(fs.readFileSync(exe, "utf8"), "new");
  // The same download again, with the app from last time still in its folder
  macApp(join(folder, "new/My Aero.app"), "again");
  replaceApp(exe, folder, (x) => opened.push(x));
  assert.equal(fs.readFileSync(exe, "utf8"), "again");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["My Aero.app", "download"]);
});
test("An unmanaged copy cannot activate a staged release", (t) => {
  const dir = temporary(t);
  const exe = join(dir, process.platform === "win32" ? "Aero.exe" : "Aero");
  fs.writeFileSync(exe, "portable");
  assert.equal(managedInstall(dir, exe), false);
  assert.throws(
    () => activateRelease(dir, exe, join(dir, "staging"), () => assert.fail()),
    /Installation changed/,
  );
  assert.equal(fs.readFileSync(exe, "utf8"), "portable");
});

// Only the Linux installer uses an atomic directory symlink swap.
test(
  "Linux activation rejects unrelated copies and rolls back failed relaunches",
  {
    skip: process.platform !== "linux" && "Linux managed installs only",
  },
  (t) => {
    const dir = temporary(t),
      old = join(dir, "version-old"),
      stage = join(dir, "staging"),
      next = join(stage, "Aero"),
      exe = join(old, "Aero");
    fs.mkdirSync(old);
    fs.mkdirSync(next, { recursive: true });
    fs.writeFileSync(exe, "old");
    fs.writeFileSync(join(next, "Aero"), "new");
    fs.symlinkSync(old, join(dir, "current"));
    assert.equal(managedInstall(dir, exe), true);
    assert.throws(
      () =>
        activateRelease(dir, join(next, "Aero"), stage, () => assert.fail()),
      /Installation changed/,
    );
    assert.throws(
      () =>
        activateRelease(dir, exe, stage, () => {
          throw Error("restart failed");
        }),
      /restart failed/,
    );
    assert.equal(managedInstall(dir, exe), true);
    activateRelease(dir, exe, stage, (path) => {
      assert.equal(managedInstall(dir, path), true);
      assert.equal(fs.readFileSync(path, "utf8"), "new");
    });
    assert.equal(fs.readFileSync(exe, "utf8"), "old");
    assert.equal(managedInstall(dir, exe), false);
  },
);
