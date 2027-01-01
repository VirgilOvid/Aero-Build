// Temporary: opens Aero from source a few times.
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { probe } from "./probe.mjs";
const dir = resolve(process.argv[2]);
const { _electron: electron } = createRequire(join(dir, "package.json"))("playwright-core");
const more = process.platform === "linux" ? ["--ozone-platform=x11", "--disable-gpu", "--no-sandbox"] : [];
const app = await electron.launch({
  cwd: dir, args: [dir, "--mute-audio", ...more], timeout: 60000,
  env: { ...process.env, AERO_TEST: mkdtempSync(join(tmpdir(), "aero-trial-")), AERO_MEDIA_FIXTURE: "1" },
});
const w = await app.firstWindow();
await probe(app, w, process.argv[3]);
app.process().kill("SIGKILL");
process.exit(0);
