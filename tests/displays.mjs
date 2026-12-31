import { _electron as electron } from "playwright-core";
import { mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "aero-display-"));
const exe = process.env.AERO_EXECUTABLE;
const args = exe ? [] : ["."];
if (process.platform === "linux") args.push("--ozone-platform=wayland");
const app = await electron.launch({
  executablePath:
    exe ||
    join(
      process.cwd(),
      "node_modules/electron/dist",
      process.platform === "win32" ? "electron.exe" : "electron",
    ),
  args,
  env: { ...process.env, AERO_TEST: dir },
  chromiumSandbox: true,
  timeout: 20000,
});
try {
  const w = await app.firstWindow({ timeout: 20000 });
  await w.waitForLoadState("domcontentloaded");
  await w.waitForTimeout(1250);
  const pid = app.process().pid;
  const inspect = async () => {
    console.log(
      "layout",
      await app.evaluate(({ screen, BrowserWindow }) => ({
        displays: screen
          .getAllDisplays()
          .map((d) => [d.id, d.label, d.internal, d.bounds, d.scaleFactor]),
        windows: BrowserWindow.getAllWindows().map((x) => [
          x.getTitle(),
          x.getBounds(),
          x.isFullScreen(),
        ]),
      })),
    );
    if (process.env.HYPRLAND_INSTANCE_SIGNATURE) {
      const rows = JSON.parse(
        execFileSync("hyprctl", ["-j", "clients"]),
      ).filter((c) => c.pid === pid);
      console.table(
        rows.map((c) => ({
          monitor: c.monitor,
          title: c.title,
          size: c.size.join("x"),
          fullscreen: c.fullscreen,
          xwayland: c.xwayland,
        })),
      );
    }
  };
  console.log("profile", dir);
  await w.evaluate(() => window.aero.open());
  await w.waitForTimeout(2800);
  await inspect();
  console.log(
    "media",
    await w.evaluate(async () => (await window.aero.displays()).mediaStatus),
  );
  const media = app.windows().find((x) => x !== w);
  if (media)
    console.log(
      "Plex web",
      await media.evaluate(() => ({
        host: location.host,
        title: document.title,
        login: /Sign in/i.test(document.body.innerText),
        bridge: !!window.aero,
        requires: !!window.require,
      })),
    );
  if (process.env.AERO_SHOTS)
    await w.screenshot({ path: join(process.env.AERO_SHOTS, "real.png") });
  await w.evaluate(() => window.aero.closeMedia());
} finally {
  await app.close();
}
