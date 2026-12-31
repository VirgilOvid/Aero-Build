import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Diagnostics,
  diagnosticsFilename,
} from "../shell/desktop/diagnostics.js";

test("Diagnostics retain sources and error types, excluding raw readings and personal data", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "aero-log-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "diagnostics.jsonl");
  let enabled = true;
  const log = new Diagnostics(dir, () => enabled);
  log.log("sensor-health", {
    hr: 133,
    watts: 132,
    rpm: "power",
    kph: "trainer",
    name: "PrivateRider",
    note: "PrivateNote",
    address: "FF:00:11:22:33:44",
    connected: 3,
  });
  log.log("request", {
    key: "PrivateKey",
    status: "failed",
    reason: "TimeoutError",
    url: "https://example.invalid/private",
  });
  log.log("private-event", { status: "bad" });
  enabled = false;
  log.log("quit");
  const contents = readFileSync(file, "utf8");
  assert.doesNotMatch(
    contents,
    /Private|"hr"|"watts"|FF:00|example|quit|private-event/,
  );
  // Older app versions or interrupted writes can leave untrusted lines behind.
  appendFileSync(
    file,
    "bad line\n" +
      JSON.stringify({
        time: new Date().toISOString(),
        event: "provider",
        key: "PrivateKey",
        status: "failed",
        hr: 137,
      }) +
      "\n",
  );
  const bundle = log.bundle("test");
  assert.doesNotMatch(
    bundle,
    /Private|"hr"|"watts"|FF:00|example|private-event/,
  );
  const rows = JSON.parse(bundle).records;
  assert.equal(rows.length, 3);
  assert.equal(rows[0].rpm, "power");
  assert.equal(rows[0].kph, "trainer");
  assert.equal(rows[1].reason, "TimeoutError");
  assert.equal(rows[2].status, "failed");
  log.clear();
  assert.deepEqual(JSON.parse(log.bundle("test")).records, []);
});

test("diagnostic exports use the local calendar day and wall clock to the second", () => {
  assert.equal(
    diagnosticsFilename(new Date(2026, 0, 2, 23, 4, 5)),
    "Aero-diagnostics-2026-01-02_23-04-05.json",
  );
  assert.equal(
    diagnosticsFilename(new Date(2026, 0, 2, 23, 4, 6)),
    "Aero-diagnostics-2026-01-02_23-04-06.json",
  );
});
