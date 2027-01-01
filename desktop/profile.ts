import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export function atomicWrite(file: string, data: Buffer | string) {
  const temp = file + "." + randomUUID();
  try {
    // On the disk before the name changes, or a power cut can leave an empty file.
    fs.writeFileSync(temp, data, { flag: "wx", mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

// Only non-secret renderer preferences belong here. Keep the vault independent.
const allowed = new Set([
  "profile",
  "favorites",
  "plans",
  "planMeta",
  "sessions",
  "route",
  "space",
  "last",
  "icuPlan",
  // Which account, and what it doesn't have yet. Its key is in account.py's own file.
  "account",
]);
export function riderStore(directory: string) {
  const file = path.join(directory, "rider-v1.json");
  let current: Record<string, unknown> | undefined;
  function read() {
    if (!current) {
      let data = {};
      if (fs.existsSync(file))
        try {
          data = JSON.parse(fs.readFileSync(file, "utf8"));
          if (!data || typeof data !== "object" || Array.isArray(data)) throw SyntaxError();
        } catch (e) {
          if (!(e instanceof SyntaxError)) throw e;
          // Damaged. The screens have a copy (saved.mjs) and write it again.
          fs.renameSync(file, path.join(directory, "rider-v1.damaged.json"));
          data = {};
        }
      current = Object.fromEntries(
        Object.entries(data).filter(([k]) => allowed.has(k)),
      );
    }
    return current;
  }
  function save(key: string, value: unknown) {
    if (!allowed.has(key)) throw Error("Invalid preference");
    const previous = read();
    if (JSON.stringify(previous[key]) === JSON.stringify(value)) return;
    const next = { ...previous, [key]: value };
    atomicWrite(file, JSON.stringify(next));
    current = next;
  }
  return { read, save };
}
