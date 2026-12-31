// The Android workout library and ride storage. Vectors come from the desktop
// code (tests/test_vectors.py).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { DOMParser } from "@xmldom/xmldom";
import { createCatalog, parseCourse, parseZwo } from "../mobile/catalog.ts";
import { createRecords, migrateRecords } from "../mobile/records.ts";
import { createService } from "../mobile/service.ts";
import { memoryStore } from "./memory-store.mjs";

const vectors = JSON.parse(
  readFileSync(new URL("vectors/catalog.json", import.meta.url), "utf8"),
);
const parse = (text) =>
  new DOMParser({
    onError(level, message) {
      if (level !== "warning") throw Error(message);
    },
  }).parseFromString(text, "application/xml");
const attempt = (run) => {
  try {
    return run();
  } catch {
    return null;
  }
};

const ZWO = `<workout_file><name>Easy</name><workout>
  <SteadyState Duration="60" Power="0.5"/></workout></workout_file>`;

describe("workout files read like catalog.py", () => {
  test("ZWO", () => {
    vectors.zwo.forEach(([text, expected], i) => {
      const row = attempt(() => parseZwo(text, `Folder/${i}.zwo`, "Domestique", parse));
      assert.deepEqual(row, expected, text.slice(0, 400));
    });
  });

  test("ERG and MRC", () => {
    for (const [text, name, ftp, expected] of vectors.courses)
      assert.deepEqual(attempt(() => parseCourse(text, name, ftp)), expected, name);
  });

  test("files chosen on the phone", async () => {
    const call = createCatalog(memoryStore(), { parse });
    for (const [body, expected] of vectors.imports)
      assert.deepEqual(await call(body), expected);
    const big = { name: "Big.zwo", text: ZWO + " ".repeat(500000) };
    assert.deepEqual((await call({ files: [big] })).skipped, ["Big.zwo"]);
    const files = Array(51).fill({ name: "a.zwo", text: ZWO });
    await assert.rejects(call({ files }), /50 files at most/);
  });

  test("a workout from the editor", async () => {
    const call = createCatalog(memoryStore(), { parse });
    const row = { id: "Local:" + "a".repeat(32), source: "Local", name: "Mine", description: "", blocks: [["Work", 600, 90, null]] };
    assert.deepEqual((await call({ save: { ...row, extra: 1 } })).rows, [row]);
    assert.deepEqual((await call({})).rows, [row]);
    for (const wrong of [{ id: "Aero:1" }, { blocks: [] }, { blocks: [["Work", 600, 0, null]] }, { blocks: Array(2).fill(["Work", 43200, 50, null]) }])
      await assert.rejects(call({ save: { ...row, ...wrong } }), /can’t be saved/);
    assert.deepEqual((await call({ remove: [row.id, "Local:gone"] })).rows, []);
  });
});

test("rides move out of localStorage once, and none is lost", async () => {
  const ride = (start) => ({ samples: [start], log: { start } });
  const old = {
    "aero:record:a": JSON.stringify({ updated: 1, data: ride(1) }),
    "aero:record:bad": "{",
    "aero:record:pending": JSON.stringify({ updated: 3, data: ride(3) }),
    "aero:record:z": JSON.stringify({ updated: 2, data: ride(2) }),
    "aero:profile": "{}",
  };
  const area = Object.defineProperties(old, {
    getItem: { value: (k) => old[k] ?? null },
    removeItem: { value: (k) => delete old[k] },
  });
  const full = { ...memoryStore(), write: () => Promise.reject(Error("full")) };
  await assert.rejects(migrateRecords(full, area));
  assert.equal(Object.keys(old).length, 5);

  const store = memoryStore();
  await migrateRecords(store, area);
  assert.deepEqual(Object.keys(old), ["aero:record:bad", "aero:profile"]);
  const record = createRecords(store);
  assert.deepEqual(await record({ action: "logs" }), [{ start: 2 }, { start: 1 }]);
  assert.deepEqual(await record({ action: "get", id: "pending" }), ride(3));
  assert.deepEqual(await record({ action: "get", id: "a" }), ride(1));
});
