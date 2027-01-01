// Temporary: what keeps Aero busy on GitHub's Intel Macs while its setup stands still.
import { execFileSync } from "node:child_process";
import { loadavg } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const soon = (answer, ms = 4000) =>
  Promise.race([answer, delay(ms, "no answer in " + ms + " ms", { ref: false })]).catch((e) => String(e).split("\n")[0]);
const sh = (file, ...args) => {
  try {
    return execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30000 });
  } catch (e) {
    return "failed: " + String(e.message).slice(0, 100);
  }
};
const busiest = () =>
  sh("ps", "-axo", "pcpu,time,comm").split("\n").slice(1).sort((a, b) => parseFloat(b) - parseFloat(a)).slice(0, 9)
    .map((x) => x.trim().replace(/^(\S+\s+\S+\s+).*\/([^/]+)$/, "$1$2")).join(" | ");

export async function probe(app, w, label) {
  const start = Date.now();
  const at = () => ((Date.now() - start) / 1000).toFixed(1) + " s";
  const say = (...x) => console.log(`[${label} ${at()}]`, ...x);
  say("load", loadavg().map((x) => x.toFixed(1)).join(" "));
  const button = w.getByRole("dialog", { name: "Set up Aero" }).getByRole("button").first();
  let found = false;
  const wait = button.waitFor({ timeout: 45000 }).then(() => ((found = true), say("FOUND the setup")), (e) => say("NOT FOUND", String(e).split("\n")[0]));
  for (let i = 0; i < 12 && !found; i++) {
    const t = Date.now();
    const seen = await soon(w.evaluate(() => document.readyState + " " + !!document.querySelector('[role=dialog],dialog') + " " + location.href.slice(0, 30)));
    say("page:", seen, "in", Date.now() - t, "ms");
    await delay(1000);
  }
  if (!found) {
    say("busiest", busiest());
    const pid = app.process().pid;
    const sampled = sh("sample", String(pid), "3");
    const from = sampled.indexOf("Sort by top of stack");
    say("main process\n" + sampled.slice(from, from + 1500));
    const graph = sampled.slice(sampled.indexOf("Call graph"), sampled.indexOf("Call graph") + 4000);
    say("its stack\n" + graph);
    await soon(profile(w, say), 15000);
  }
  await wait;
  say("busiest", busiest());
}

async function profile(w, say) {
  const cdp = await w.context().newCDPSession(w);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.start");
  await delay(5000);
  const { profile: p } = await cdp.send("Profiler.stop");
  const self = new Map();
  const nodes = new Map(p.nodes.map((n) => [n.id, n]));
  p.samples.forEach((id, i) => {
    const { functionName, url, lineNumber, columnNumber } = nodes.get(id).callFrame;
    const key = `${functionName || "(anonymous)"} ${url.split("/").pop()}:${lineNumber}:${columnNumber}`;
    self.set(key, (self.get(key) ?? 0) + p.timeDeltas[i]);
  });
  say("page, 5 s\n" + [...self].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => "  " + (v / 1000).toFixed(0) + " ms " + k).join("\n"));
}
