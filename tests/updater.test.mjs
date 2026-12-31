import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as soon } from "node:timers/promises";

// This test's own server stands in for GitHub.
let served = "the new Aero";
const digest = "sha256:" + createHash("sha256").update(served).digest("hex");
const asked = [];
const server = createServer((req, res) => {
  asked.push(req.url.split("/").at(-1));
  const assets = [{ name: "Aero-Setup-x64.exe", state: "uploaded", size: served.length, digest }];
  res.end(req.url.startsWith("/repos/") ? JSON.stringify({ tag_name: "v1.0.1", assets }) : served);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
process.env.AERO_TEST = "1";
process.env.AERO_RELEASES = "http://127.0.0.1:" + server.address().port;
const { Updater } = await import("../shell/desktop/updater.js");
const { stageRelease } = await import("../shell/desktop/updates.js");
after(() => server.close());

/** An updater with a release to find. `finish` ends the download that runs. */
function setup(parts = {}) {
  const did = [];
  const downloads = [];
  const u = new Updater({
    canInstall: true,
    installsOnQuit: true,
    auto: () => true,
    find: async () => (did.push("find"), { latest: "v1.0.1" }),
    stage: (tag, signal, percent) => {
      did.push("download " + tag);
      return new Promise((done, failed) => {
        downloads.push({ done, failed, percent });
        signal.addEventListener("abort", () => failed(signal.reason));
      });
    },
    install: async (folder, reopen) => void did.push(`install ${folder}${reopen ? " and open" : ""}`),
    tell: () => {},
    ...parts,
  });
  const finish = async (how = "done", value = "folder") => {
    downloads.at(-1)[how](value);
    await soon();
  };
  return { u, did, downloads, finish };
}

test("a new version downloads by itself and goes in when Aero closes", async () => {
  const { u, did, downloads, finish } = setup();
  await u.check(true);
  downloads[0].percent(40);
  assert.equal(u.state.percent, 40);
  await finish();
  assert.equal(u.state.ready, true);
  // Another look doesn't start over.
  await u.check(true);
  await u.quit();
  await u.quit();
  assert.deepEqual(did, ["find", "download v1.0.1", "install folder"]);
});
test("with the switch off, it waits for the button", async () => {
  const { u, did, finish } = setup({ auto: () => false });
  await u.check(true);
  assert.equal(u.state.latest, "v1.0.1");
  assert.deepEqual(did, ["find"]);
  void u.fetch(true);
  await finish();
  assert.equal(await u.install(), true);
  await u.quit();
  assert.deepEqual(did, ["find", "download v1.0.1", "install folder and open"]);
});
test("a ride stops the download, which starts again after it", async () => {
  const { u, did, finish } = setup();
  await u.check(true);
  u.ride(true);
  await soon();
  assert.equal(u.state.percent, undefined);
  assert.equal(u.state.error, "");
  await u.check(true);
  assert.deepEqual(did, ["find", "download v1.0.1"]);
  u.ride(false);
  await finish();
  assert.equal(u.state.ready, true);
  assert.equal(did.length, 3);
});
test("nothing starts during a ride", async () => {
  let found;
  const { u, did } = setup({ find: () => new Promise((done) => (found = done)) });
  // The ride starts while GitHub answers.
  const look = u.check(true);
  u.ride(true);
  found({ latest: "v1.0.1" });
  await look;
  assert.deepEqual([did, u.state.error], [[], ""]);
  await u.fetch(true);
  assert.match(u.state.error, /Finish the ride/);
  u.ride(false);
  assert.deepEqual(did, ["download v1.0.1"]);

  const idle = setup();
  idle.u.ride(true);
  await idle.u.check(true);
  assert.deepEqual(idle.did, []);
  idle.u.ride(false);
  assert.deepEqual(idle.did, ["find"]);
});
test("nothing goes in during a ride", async () => {
  const { u, did, finish } = setup();
  await u.check(true);
  await finish();
  u.ride(true);
  assert.equal(await u.install(), false);
  assert.match(u.state.error, /Finish the ride/);
  await u.quit();
  assert.equal(did.length, 2);
});
test("a failure says so and leaves the button", async () => {
  const { u, did, finish } = setup();
  await u.check(true);
  await finish("failed", Error("Digest mismatch"));
  assert.match(u.state.error, /damaged.*Nothing changed/);
  assert.equal(u.state.ready, false);
  // Not again after each ride, but at the next look.
  u.ride(true);
  u.ride(false);
  assert.equal(did.length, 2);
  await u.check(true);
  assert.equal(did.length, 4);
  await finish();
  u.parts.install = async () => {
    throw Error("Could not install it.");
  };
  assert.equal(await u.install(), false);
  assert.deepEqual([u.state.error, u.state.restarting, u.state.ready], ["Could not install it.", false, true]);
});
test("Aero's own look fails without a message", async () => {
  const { u } = setup({ find: async () => ({ error: "Offline" }) });
  await u.check(true);
  assert.equal(u.state.error, "");
  await u.check();
  assert.equal(u.state.error, "Offline");
  const other = setup({ canInstall: false });
  await other.u.check(true);
  assert.deepEqual(other.did, []);
});
test("an update that is here stays out once automatic updates are off", async () => {
  let auto = true;
  const { u, did, finish } = setup({ auto: () => auto });
  await u.check(true);
  await finish();
  auto = false;
  await u.quit();
  assert.deepEqual(did, ["find", "download v1.0.1"]);
  // One that the rider asked for goes in.
  const asked = setup({ auto: () => false });
  await asked.u.check();
  asked.u.fetch(true);
  await asked.finish();
  await asked.u.quit();
  assert.match(asked.did.at(-1), /^install /);
});
test("a .deb or a portable copy waits for the button", async () => {
  const { u, did, finish } = setup({ installsOnQuit: false });
  await u.check(true);
  await finish();
  await u.quit();
  assert.equal(did.length, 2);
});
test("a finished download is used again, and a damaged one isn't", async (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), "aero-test-stage-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { signal } = new AbortController();
  const percents = [];
  const stage = () => stageRelease("windows", dir, "v1.0.1", signal, (n) => percents.push(n));
  const file = join(await stage(), "Aero-Setup-x64.exe");
  assert.equal(fs.readFileSync(file, "utf8"), served);
  assert.deepEqual(percents, [99]);
  await stage();
  assert.deepEqual(asked, ["v1.0.1", "Aero-Setup-x64.exe", "v1.0.1"]);
  fs.writeFileSync(file, "the bad Aero");
  await stage();
  assert.equal(fs.readFileSync(file, "utf8"), served);
  assert.equal(asked.length, 5);
  fs.writeFileSync(file, "half");
  served = "the bad Aero";
  await assert.rejects(stage(), /Digest mismatch/);
  assert.deepEqual(fs.readdirSync(dir), []);
});
