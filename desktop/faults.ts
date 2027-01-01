// Errors of the desktop's own part, for the window to report after the next start (faults.mjs).
// It may have crashed, so they wait in a file.
import fs from "node:fs";
import path from "node:path";
import type { Fault } from "../shared/faults";

type Found = Pick<Fault, "kind" | "text" | "place"> & { version?: string };
const MOST = 5;

export class Faults {
  private file: string;
  private version: string;
  constructor(dir: string, version: string) {
    this.version = version;
    this.file = path.join(dir, "faults.json");
  }
  private read(): Found[] {
    try {
      const list = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  keep(fault: Found | null) {
    if (!fault) return;
    const text = JSON.stringify([...this.read(), { version: this.version, ...fault }].slice(-MOST));
    try {
      fs.writeFileSync(this.file, text, { mode: 0o600 });
    } catch {} // Never in the way of what is going on.
  }
  /** And forgets them. */
  take() {
    const list = this.read();
    fs.rmSync(this.file, { force: true });
    return list;
  }
}
