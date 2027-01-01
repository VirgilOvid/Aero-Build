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
  const say = (...x) => console.log(`[${label} ${((Date.now() - start) / 1000).toFixed(1)} s]`, ...x);
  const cdp = await w.context().newCDPSession(w);
  const stacks = [];
  cdp.on("Debugger.paused", ({ callFrames }) => {
    stacks.push(callFrames.slice(0, 14).map((f) => `  ${f.functionName || "(anonymous)"} ${f.url.split("/").pop()}:${f.location.lineNumber + 1}:${f.location.columnNumber}`).join("\n"));
    cdp.send("Debugger.resume").catch(() => {});
  });
  say("debugger", JSON.stringify(await soon(cdp.send("Debugger.enable"))).slice(0, 60));
  const pid = await soon(app.evaluate(({ webContents }) => webContents.getAllWebContents()[0].getOSProcessId()));
  let found = false;
  const wait = w.getByRole("dialog", { name: "Set up Aero" }).getByRole("button").first().waitFor({ timeout: 100000 })
    .then(() => ((found = true), say("FOUND the setup")), (e) => say("NOT FOUND", String(e).split("\n")[0]));
  await delay(8000);
  if (!found) {
    for (let i = 0; i < 5; i++) {
      const had = stacks.length;
      cdp.send("Debugger.pause").catch(() => {});
      await delay(2000);
      say("stack", i, stacks.length > had ? "\n" + stacks.at(-1) : "none: not in the page's own code");
    }
    const text = sh("sample", String(pid), "2");
    const graph = text.indexOf("Call graph");
    say("window process", pid, text.length, "\n" + text.slice(graph, graph + 9000).split("\n").map((l) => l.slice(0, 190)).join("\n"));
  }
  await wait;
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
