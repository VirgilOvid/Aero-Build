import test from "node:test";
import assert from "node:assert/strict";
import { chooseUpdate } from "../androidUpdates.mjs";
const current = { version: "0.5.2", build: "1" };
const apk = { name: "Aero-Android.apk", digest: "sha256:" + "a".repeat(64), size: 7200000, state: "uploaded" };
const release = (tag_name, prerelease = false) => ({ tag_name, prerelease, assets: [apk], body: "Example notes" });
test("Stable ignores drafts, betas and missing or unverifiable APKs", () => {
  const stable = release("v0.5.3-build.2");
  const versions = [{ ...release("v0.6.0"), draft: true }, release("v0.5.4-build.1", true), stable, release("v0.5.1")];
  assert.equal(chooseUpdate(versions, current, false).tag, stable.tag_name);
  assert.equal(chooseUpdate(versions, current, true).tag, "v0.5.4-build.1");
  for (const bad of [{ digest: "" }, { name: "Aero-Setup.exe" }, { size: 0 }, { size: 999999999 }, { state: "new" }])
    assert.equal(chooseUpdate([{ ...stable, assets: [{ ...apk, ...bad }] }], current, false), null);
  assert.equal(chooseUpdate([{ ...stable, assets: [] }], current, true), null);
});
test("Updates compare numeric release and build versions, even out of order", () => {
  assert.equal(
    chooseUpdate(
      [release("v0.5.2-build.1"), release("v0.5.2"), release("v0.5.1-build.99"), release("v0.5.2-test")],
      current,
      true,
    ),
    null,
  );
  const chosen = chooseUpdate(
    ["v0.5.2-build.2", "v0.5.2-build.10", "v0.5.2-build.9"].map((t) => release(t)),
    current,
    false,
  );
  assert.equal(chosen.tag, "v0.5.2-build.10");
  assert.equal(chosen.hash, "a".repeat(64));
  assert.equal(chosen.notes, "Example notes");
  assert.equal(chooseUpdate([release("v0.10.0"), release("v0.9.9")], current, false).tag, "v0.10.0");
  assert.throws(() => chooseUpdate({}, current, false));
});
