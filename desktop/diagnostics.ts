import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export function diagnosticsFilename(now = new Date()) {
  const two = (value: number) => String(value).padStart(2, "0");
  const day = [
    now.getFullYear(),
    two(now.getMonth() + 1),
    two(now.getDate()),
  ].join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(two)
    .join("-");
  return `Aero-diagnostics-${day}_${time}.json`;
}

// Events use a restricted vocabulary. No free-form messages, URLs, addresses, device names,
// user input, samples or raw crash dumps are passed to the file writer.
const events = new Set([
  "startup",
  "quit",
  "service-exit",
  "service-ready",
  "window",
  "renderer-exit",
  "unresponsive",
  "display-change",
  "placement",
  "media-window",
  "control-focus",
  "controller",
  "control-action",
  "control-error",
  "sensor-health",
  "sensor-attach",
  "sensor-scan",
  "route",
  "command",
  "watchdog",
  "request",
  "ui-error",
  "save",
  "resume",
  "suspend",
  "ble-response",
  "ant-response",
  "calibration",
  "provider",
  "readiness",
]);
const keys = new Set([
  "code",
  "action",
  "role",
  "mode",
  "transport",
  "count",
  "display",
  "screens",
  "width",
  "height",
  "x",
  "y",
  "scale",
  "reason",
  "platform",
  "kind",
  "status",
  "elapsedMs",
  "op",
  "mask",
  "connected",
  "power",
  "cadence",
  "heart",
  "speed",
  "active",
  "watchdog",
  "provider",
  "line",
  "column",
  "result",
  "signal",
  "ant",
  "fault",
  "opcode",
  "changed",
  "enabled",
  "quick",
  "support",
  "severity",
  "cpu",
  "hr",
  "rpm",
  "kph",
  "watts",
  "dropped",
  "category",
]);
const measures = new Set([
  "hr",
  "rpm",
  "kph",
  "watts",
  "power",
  "speed",
  "heart",
  "cadence",
]);
const sources = new Set([
  "auto",
  "trainer",
  "power",
  "powerB",
  "powerC",
  "speed",
  "cadence",
  "combined",
  "belt",
  "none",
]);
function sanitize(
  time: string,
  event: string,
  fields: Record<string, unknown>,
) {
  if (
    !events.has(event) ||
    typeof time !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(time)
  )
    return;
  const record: Record<string, unknown> = { time, event };
  for (const [key, val] of Object.entries(fields)) {
    if (!keys.has(key)) continue;
    if (measures.has(key)) {
      if (typeof val === "string" && sources.has(val)) record[key] = val;
      continue;
    }
    if (
      typeof val === "boolean" ||
      (typeof val === "number" && Number.isSafeInteger(val)) ||
      (typeof val === "string" && /^[a-zA-Z][a-zA-Z_-]{0,35}$/.test(val))
    )
      record[key] = val;
  }
  return record;
}
export class Diagnostics {
  private file: string;
  private size = 0;
  constructor(
    dir: string,
    private enabled: () => boolean,
  ) {
    this.file = path.join(dir, "diagnostics.jsonl");
    try {
      this.size = fs.statSync(this.file).size;
    } catch {}
  }
  log(event: string, fields: Record<string, unknown> = {}) {
    if (!this.enabled()) return;
    const record = sanitize(new Date().toISOString(), event, fields);
    if (!record) return;
    try {
      if (this.size >= 1024 * 1024) {
        for (let i = 1; i >= 0; i--) {
          const source = this.file + (i ? ".1" : "");
          if (fs.existsSync(source))
            fs.renameSync(source, this.file + "." + (i + 1));
        }
        this.size = 0;
      }
      const text = JSON.stringify(record) + "\n";
      fs.appendFileSync(this.file, text, { mode: 0o600 });
      this.size += Buffer.byteLength(text);
    } catch {} // Diagnostic I/O must never stop a workout.
  }
  clear() {
    for (const s of ["", ".1", ".2"]) fs.rmSync(this.file + s, { force: true });
    this.size = 0;
  }
  bundle(version: string) {
    const records = [];
    for (const suffix of [".2", ".1", ""]) {
      try {
        for (const line of fs
          .readFileSync(this.file + suffix, "utf8")
          .split("\n")) {
          if (!line) continue;
          try {
            const row = JSON.parse(line);
            const record = sanitize(row.time, row.event, row);
            if (record) records.push(record);
          } catch {}
        }
      } catch {}
    }
    return JSON.stringify(
      {
        version,
        system: process.platform,
        arch: process.arch,
        release: os.release(),
        electron: process.versions.electron,
        records,
      },
      null,
      2,
    );
  }
}
