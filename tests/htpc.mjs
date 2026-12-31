// Optional Linux hardware-independent smoke test against the actual, unlinked
// HTPC client. Keep its sign-in code and log contents out of test output.
import { _electron as electron } from "playwright-core";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { skipSetup } from "./first-start.mjs";
const dir = mkdtempSync(join(tmpdir(), "aero-tv-"));
const htpc =
  process.env.AERO_HTPC_TEST_PATH ||
  join(homedir(), ".local/share/aero-desktop/plex-htpc/bin/Plex");
if (!existsSync(htpc))
  throw Error("Install Plex HTPC or set AERO_HTPC_TEST_PATH first.");
const log = join(dir, "htpc/data/Logs/Plex HTPC.log");
const exe = process.env.AERO_EXECUTABLE;
const app = await electron.launch({
  executablePath:
    exe || join(process.cwd(), "node_modules/electron/dist/electron"),
  args: [
    ...(exe ? [] : ["."]),
    "--ozone-platform=" + (process.env.AERO_PLATFORM || "x11"),
    "--disable-gpu",
  ],
  env: { ...process.env, AERO_TEST: dir, AERO_HTPC_TEST_PATH: htpc },
  chromiumSandbox: true,
  timeout: 25000,
});
function layout() {
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) {
    const clients = JSON.parse(execFileSync("hyprctl", ["-j", "clients"]));
    const row = (name) => clients.find((c) => c.title === name);
    return ["Aero Trainer", "Plex HTPC"].map((name) => [
      row(name)?.monitor,
      !!row(name)?.fullscreen,
    ]);
  }
  if (!process.env.SWAYSOCK) return null;
  const tree = JSON.parse(execFileSync("swaymsg", ["-t", "get_tree", "-r"]));
  const found = {};
  function walk(n, d) {
    if (n.type === "output") d = n.name;
    if (n.name === "Aero Trainer" || n.name === "Plex HTPC")
      found[n.name] = [d, !!n.fullscreen_mode];
    for (const child of [...n.nodes, ...n.floating_nodes]) walk(child, d);
  }
  walk(tree);
  return [found["Aero Trainer"], found["Plex HTPC"]];
}
try {
  const w = await app.firstWindow();
  await w.waitForLoadState("domcontentloaded");
  await skipSetup(w);
  const state = () => w.evaluate(() => window.aero.displays());
  const key = async (keyCode, modifiers = []) => {
    await app.evaluate(
      ({ BrowserWindow }, args) => {
        const win = BrowserWindow.getAllWindows().find(
          (x) => x.getTitle() === "Aero Trainer",
        );
        for (const type of ["keyDown", "keyUp"])
          win.webContents.sendInputEvent({ type, ...args });
      },
      { keyCode, modifiers },
    );
    await w.waitForTimeout(230);
  };
  const logContains = (text) =>
    existsSync(log) && readFileSync(log, "utf8").includes(text);
  await w.waitForTimeout(1100);
  assert.equal((await state()).htpcAvailable, true);
  await w.evaluate(() => window.aero.open());
  for (
    let i = 0;
    i < 130 && (await state()).mediaStatus !== "Plex HTPC open";
    i++
  )
    await w.waitForTimeout(200);
  assert.equal((await state()).mediaStatus, "Plex HTPC open");
  for (let i = 0; i < 60 && !logContains("LinkScreen"); i++)
    await w.waitForTimeout(250);
  await w.waitForTimeout(1200);
  assert.ok(
    logContains("LinkScreen"),
    "HTPC did not reach its TV linking screen",
  );
  const first = layout();
  console.log("Initial output and fullscreen", first);
  const verify = (rows) => {
    if (rows) {
      assert.notEqual(rows[0]?.[0], rows[1]?.[0]);
      assert.ok(rows.every((x) => x?.[1]));
    }
  };
  verify(first);
  assert.equal((await state()).mediaFocus, true);
  await key("Down");
  await key("Escape");
  await key("Space");
  await w.evaluate(() => window.aero.media("pauseMedia"));
  await w.waitForTimeout(200);
  for (const action of ['["down"]', '["space","play_pause"]', '["pause"]'])
    assert.ok(
      logContains("Emit input action: " + action),
      "Missing TV action " + action,
    );
  await w.evaluate(() => window.aero.ride(true, false));
  assert.equal((await state()).mediaFocus, false);
  await key("Up");
  assert.ok(!logContains('Emit input action: ["up"]'));
  await key("Tab", ["shift"]);
  assert.equal((await state()).mediaFocus, true);
  await key("Up");
  assert.ok(logContains('Emit input action: ["up"]'));
  await w.evaluate(() => window.aero.ride(false, false));
  if ((await state()).displays.length === 2) {
    const outputs = await app.evaluate(({ screen }) =>
      screen.getAllDisplays().map((d) => ({
        id: String(d.id),
        label: d.label,
        ...d.bounds,
      })),
    );
    console.log("Electron displays", outputs);
    const screens = process.env.HYPRLAND_INSTANCE_SIGNATURE
      ? JSON.parse(execFileSync("hyprctl", ["-j", "monitors"])).map((m) => ({
          ...m,
          output: m.id,
        }))
      : process.env.SWAYSOCK
        ? JSON.parse(execFileSync("swaymsg", ["-t", "get_outputs", "-r"]))
            .filter((m) => m.active)
            .map((m) => ({ ...m.rect, name: m.name, output: m.name }))
        : [];
    function idFor(row) {
      const m = screens.find((m) => m.output === row[0]);
      assert.ok(m, "Compositor output missing");
      const output =
        outputs.find((d) => d.label === m.name) ??
        outputs.find((d) => d.x === m.x && d.y === m.y);
      assert.ok(output, "No matching Electron display");
      return output.id;
    }
    const ids = first
      ? first.map(idFor)
      : await app.evaluate(({ screen, BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows().find(
            (x) => x.getTitle() === "Aero Trainer",
          );
          const id = screen.getDisplayMatching(win.getBounds()).id;
          return [
            String(id),
            String(screen.getAllDisplays().find((d) => d.id !== id).id),
          ];
        });
    assert.notEqual(ids[0], ids[1]);
    await w.evaluate(async ([media, workout]) => {
      const d = await window.aero.displays();
      await window.aero.configure({
        ...d.config,
        workout,
        media,
      });
    }, ids);
    await w.waitForTimeout(2000);
    const second = layout();
    console.log("Swapped output and fullscreen", second);
    verify(second);
    if (first) assert.deepEqual(second, first.slice().reverse());
    // Only the compositor created by tests/with-displays.sh may be reconfigured.
    const testPid = process.env.AERO_TEST_COMPOSITOR;
    if (testPid && process.env.SWAYSOCK?.endsWith(`.${testPid}.sock`)) {
      const tv = second[1][0];
      assert.match(tv, /^HEADLESS-\d+$/);
      const output = (cmd) =>
        execFileSync("swaymsg", ["-r", "output", tv, cmd]);
      await w.evaluate(() => window.aero.toggle());
      assert.equal((await state()).mediaFocus, true);
      try {
        output("disable");
        await w.waitForTimeout(3700);
        const single = await state();
        console.log("Unplugged", single.displays, layout());
        assert.equal(single.displays.length, 1);
        assert.equal(single.mediaFocus, false);
        assert.equal(single.open, true);
        assert.deepEqual(layout(), [
          [second[0][0], false],
          [second[0][0], false],
        ]);
      } finally {
        output("enable");
      }
      await w.waitForTimeout(4200);
      const reconnected = await state();
      console.log("Reconnected", reconnected.displays, layout());
      assert.equal(reconnected.displays.length, 2);
      for (const role of ["workout", "media"]) {
        assert.equal(reconnected.assignment[role], reconnected.config[role]);
        assert.ok(
          reconnected.displays.some((d) => d.key === reconnected.config[role]),
        );
      }
      assert.deepEqual(layout(), second);
    }
  }
  await w.evaluate(() => window.aero.closeMedia());
  for (let i = 0; i < 55 && (await state()).open; i++)
    await w.waitForTimeout(200);
  assert.equal((await state()).open, false);
  assert.equal((await state()).mediaStatus, "Closed");
  console.log(
    "Plex HTPC link screen, window placement, navigation, play, pause, focus isolation and close passed",
  );
} finally {
  await app.close();
}
