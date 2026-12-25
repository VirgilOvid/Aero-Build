import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, statSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newerBuild } from "../shell/desktop/updates.js";
import { riderStore } from "../shell/desktop/profile.js";
import { motionSignal, observeMotion, requiredMetric } from "../motion.mjs";
import { rideSummary, tcx } from "../training.mjs";

test("Beta releases compare versions numerically and need a complete file for this system", () => {
  const name = "Aero-Linux-x64.tar.gz";
  const release = (tag_name) => ({
    tag_name,
    prerelease: true,
    assets: [{ name, state: "uploaded" }],
  });
  const rows = [
    release("v0.4.3-build.2"),
    release("v0.4.10-build.1"),
    { ...release("v1.0.0"), draft: true },
    { ...release("v2.0.0"), assets: [] },
    { ...release("v3.0.0"), assets: [{ name, state: "starter" }] },
  ];
  assert.equal(newerBuild(rows, "0.4.3", name), "v0.4.10-build.1");
  assert.equal(newerBuild(rows, "v0.4.10-build.1", name), "");
  assert.equal(newerBuild(rows, "v0.4.10", name), "");
  // A build without a tag is from before the release.
  assert.equal(newerBuild(rows, "0.4.10", name), "v0.4.10-build.1");
  assert.equal(newerBuild(rows, "0.4.11", name), "");
  assert.equal(newerBuild(rows.slice(0, 1), "0.4.3", name), "v0.4.3-build.2");
  // Before the first release there is nothing new.
  assert.equal(newerBuild([], "0.4.3", name), "");
});
test("A replacement build loads the same preferences without storing provider secrets", () => {
  const root = mkdtempSync(join(tmpdir(), "aero-rider-"));
  try {
    const previous = riderStore(root);
    previous.save("profile", { ftp: 231 });
    previous.save("plans", { "2027-01-22": "long" });
    assert.throws(() => previous.save("credentials", "secret"));
    const next = riderStore(root);
    assert.deepEqual(next.read(), {
      profile: { ftp: 231 },
      plans: { "2027-01-22": "long" },
    });
    const file = join(root, "rider-v1.json");
    assert.ok(!readFileSync(file, "utf8").includes("secret"));
    if (process.platform === "linux")
      assert.equal(statSync(file).mode & 0o777, 0o600);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
const state = {
  route: { mode: "free", watts: "power" },
  sources: { watts: "power", rpm: "cadence", kph: "speed" },
  ageMs: { watts: 100, rpm: 200, kph: 30 },
  watts: 201,
  rpm: 82,
  kph: 26,
};
test("10 second start and 5 second resume work with a separate power meter across all triggers", () => {
  for (const signal of ["rpm", "watts", "both", "kph"])
    for (const duration of [5, 10]) {
      let last = null;
      for (let ms = 0; ms <= duration * 1000; ms += 500) {
        last = observeMotion(last, state, signal, duration, ms);
        assert.equal(last.remaining, Math.ceil(duration - ms / 1000));
      }
      assert.equal(
        observeMotion(last, state, signal, duration, 15000).remaining,
        duration,
      );
    }
});
test("A changed route, stale readings, coasting, a fault or a lost power meter interrupt arming", () => {
  let last = observeMotion(null, state, "rpm", 5, 0);
  last = observeMotion(last, state, "rpm", 5, 1500);
  for (const patch of [
    { rpm: 0 },
    { ageMs: { rpm: 0, watts: 2400 } },
    { releaseUnconfirmed: true },
    { owner: true },
    { connecting: ["trainer"] },
    { sources: { rpm: "cadence" } },
  ])
    assert.equal(
      observeMotion(last, { ...state, ...patch }, "rpm", 5, 2000),
      null,
    );
  assert.equal(
    observeMotion(
      last,
      { ...state, route: { ...state.route, mode: "erg" } },
      "rpm",
      5,
      2000,
    ).remaining,
    5,
  );
});
test("Classic trainers without a meter record cadence or speed without inventing watts or TSS", () => {
  for (const watts of ["rpm", "kph"]) {
    const route = { mode: "free", watts };
    assert.equal(requiredMetric(route), watts);
    assert.equal(motionSignal(route, "watts"), watts);
    assert.ok(
      observeMotion(null, { ...state, route, watts: null }, watts, 10, 0),
    );
    assert.equal(requiredMetric({ ...route, mode: "erg" }), "watts");
  }
  const ride = rideSummary({
    workout: { intervals: [] },
    ftp: 210,
    samples: [[1710000000000, null, 124, 89, 18]],
  });
  assert.equal(ride.tss, null);
  const xml = tcx({ ...ride, rpe: 4 });
  assert.doesNotMatch(xml, /Watts/);
  assert.match(xml, /<Cadence>89<\/Cadence>/);
  assert.match(xml, /<Speed>5<\/Speed>/);
});

test("A damaged rider file is set aside, and the app starts", () => {
  for (const broken of ["", '{"profile":{"ftp":2', "[]", "null"]) {
    const root = mkdtempSync(join(tmpdir(), "aero-rider-"));
    try {
      writeFileSync(join(root, "rider-v1.json"), broken);
      const store = riderStore(root);
      assert.deepEqual(store.read(), {});
      assert.equal(readFileSync(join(root, "rider-v1.damaged.json"), "utf8"), broken);
      store.save("profile", { ftp: 240 });
      assert.deepEqual(riderStore(root).read(), { profile: { ftp: 240 } });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
