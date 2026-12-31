import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { addRider, removeRider, riderDir, riders } from "../shell/desktop/riders.js";
import { forget, own, ownBy } from "../own.mjs";

const folder = () => mkdtempSync(join(tmpdir(), "aero-riders-"));
const keep = (store, id, profile) => {
  mkdirSync(riderDir(store, id), { recursive: true });
  writeFileSync(join(riderDir(store, id), "rider-v1.json"), JSON.stringify({ profile }));
};

test("the first rider keeps their files, and a new one counts after the first start", () => {
  const store = folder();
  assert.deepEqual(riders(store), [{ id: "", name: "Rider" }]);
  keep(store, "", { name: "Ann", welcomed: true });
  const id = addRider(store);
  assert.match(id, /^[0-9a-f]{12}$/);
  assert.deepEqual(riders(store), [{ id: "", name: "Ann" }]);
  keep(store, id, { name: "Be" });
  assert.equal(addRider(store), id, "nobody finished this one");
  keep(store, id, { name: "Ben", welcomed: true });
  assert.deepEqual(riders(store), [{ id: "", name: "Ann" }, { id, name: "Ben" }]);
  assert.notEqual(addRider(store), id);
  // What else is there is left alone.
  mkdirSync(join(store, "riders", "backup"));
  assert.equal(riders(store).length, 2);
});

test("nobody gets what another rider left", () => {
  const rider = (write) => {
    const store = folder();
    keep(store, "", { name: "Ann", welcomed: true });
    const id = addRider(store);
    write(riderDir(store, id));
    return { store, id };
  };
  const left = {
    "signed in, then closed Aero": (dir) =>
      writeFileSync(join(dir, "rider-v1.json"), JSON.stringify({ profile: { name: "Ben" }, account: { email: "ben@example.com" } })),
    "saved a key, then closed Aero": (dir) => writeFileSync(join(dir, "credentials.bin"), "secret"),
    "has a damaged file": (dir) => writeFileSync(join(dir, "rider-v1.json"), ""),
  };
  for (const [what, write] of Object.entries(left)) {
    const { store, id } = rider(write);
    assert.deepEqual(riders(store).map((one) => one.id), ["", id], what);
    assert.notEqual(addRider(store), id, what);
    assert.equal(riders(store).length, 2, what);
  }
});

test("removing a rider touches nobody else", () => {
  const [store, rides] = [folder(), folder()];
  keep(store, "", { name: "Ann", welcomed: true });
  const [ben, cem] = ["aaaaaaaaaaaa", "bbbbbbbbbbbb"];
  for (const id of [ben, cem]) {
    keep(store, id, { name: id, welcomed: true });
    keep(rides, id, {});
  }
  removeRider([store, rides], ben);
  assert.deepEqual([readdirSync(join(store, "riders")), readdirSync(join(rides, "riders"))], [[cem], [cem]]);
  for (const wrong of ["", "..", "../riders", "AAAAAAAAAAAA", "aaaaaaaaaaaa/..", "aaaaaaaaaaaa\n"])
    assert.throws(() => removeRider([store, rides], wrong), /Unknown rider/, JSON.stringify(wrong));
  assert.ok(existsSync(join(store, "rider-v1.json")));
});

test("each rider has their own part of the page's storage", () => {
  globalThis.localStorage = new (class {
    getItem(key) {
      return Object.hasOwn(this, key) ? this[key] : null;
    }
    setItem(key, value) {
      this[key] = String(value);
    }
    removeItem(key) {
      delete this[key];
    }
  })();
  own.setItem("aero:profile", "Ann");
  ownBy("aaaaaaaaaaaa");
  assert.equal(own.getItem("aero:profile"), null);
  own.setItem("aero:profile", "Ben");
  own.setItem("aero:plans", "{}");
  own.removeItem("aero:plans");
  ownBy("");
  assert.equal(own.getItem("aero:profile"), "Ann");
  forget("");
  forget(undefined);
  assert.equal(Object.keys(localStorage).length, 2);
  forget("aaaaaaaaaaaa");
  assert.deepEqual(Object.keys(localStorage), ["aero:profile"]);
  delete globalThis.localStorage;
});
