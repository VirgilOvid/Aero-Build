// What a failed test of the desktop app can still find out. The machines of GitHub are gone
// afterwards, and only the log stays.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { cpus, loadavg } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const soon = (answer) =>
  Promise.race([answer, delay(5000, "no answer in 5 s", { ref: false })]).catch((error) => String(error).split("\n")[0]);

/** Whether the app answers, what its window shows, its events, and what keeps the machine busy. */
export async function explain(app, profile) {
  const [answers, shown] = await Promise.all([
    soon(app.evaluate(({ app }) => "up for " + Math.round(process.uptime()) + " s, version " + app.getVersion())),
    soon(Promise.resolve(app.windows()[0]?.evaluate(() => document.readyState + "\n" + document.body.innerText))),
  ]);
  console.log("Main process:", answers);
  console.log("Window:", String(shown).slice(-1500));
  try {
    console.log("Events:", fs.readFileSync(join(profile, "diagnostics.jsonl"), "utf8").slice(-3000));
  } catch {
    console.log("No events");
  }
  console.log("Load:", loadavg().map((x) => x.toFixed(1)).join(" "), "on", cpus().length, "cores");
  if (process.platform !== "win32")
    console.log(
      execFileSync("ps", ["-axo", "pcpu,etime,comm"], { encoding: "utf8" })
        .split("\n")
        .slice(1)
        .sort((a, b) => parseFloat(b) - parseFloat(a))
        .slice(0, 12)
        .join("\n"),
    );
}
