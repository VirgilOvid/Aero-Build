import { app, screen } from "electron";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { placeExternal } from "./display";

export function playerPath(testing: boolean) {
  if (testing) return process.env.AERO_HTPC_TEST_PATH || "";
  if (process.platform === "win32") {
    for (const base of [
      process.env.ProgramFiles,
      process.env["ProgramFiles(x86)"],
      process.env.LOCALAPPDATA &&
        path.join(process.env.LOCALAPPDATA, "Programs"),
    ]) {
      if (!base) continue;
      const candidate = path.join(base, "Plex", "Plex HTPC", "Plex HTPC.exe");
      if (existsSync(candidate)) return candidate;
    }
    return "";
  }
  if (process.platform !== "linux" || !process.env.DISPLAY) return "";
  const candidate = path.join(
    process.env.XDG_DATA_HOME || path.join(app.getPath("home"), ".local/share"),
    "aero-desktop/plex-htpc/bin/Plex",
  );
  return existsSync(candidate) ? candidate : "";
}

export function serviceCommand(root: string) {
  const windows = process.platform === "win32";
  const binary = path.join(
    root,
    "service",
    windows ? "AeroService.exe" : "AeroService",
  );
  const embed = path.join(root, "service", "python.exe");
  const python = path.join(
    root,
    ".venv",
    windows ? "Scripts/python.exe" : "bin/python",
  );
  if (existsSync(binary)) return { binary, args: [] as string[] };
  const embedded = existsSync(embed);
  return {
    binary: embedded ? embed : python,
    args: [
      "-B",
      "-u",
      path.join(root, embedded ? "service/aero.py" : "aero.py"),
    ],
  };
}

export class HTPC {
  private helper;
  private pid = 0;
  private token = 0;
  private closing = false;
  public fullscreen = false;
  constructor(
    root: string,
    exe: string,
    store: string,
    ready: () => void,
    ended: (failed: boolean) => void,
    targetSize?: string,
  ) {
    const cmd = serviceCommand(root);
    const args = [...cmd.args, "--plex-window", exe, path.join(store, "htpc")];
    if (targetSize) args.push(targetSize);
    this.helper = spawn(
      cmd.binary,
      args,
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    );
    this.helper.stdin.on("error", () => {});
    this.helper.on("error", () => {});
    createInterface({ input: this.helper.stdout }).on("line", (line) => {
      try {
        const m = JSON.parse(line);
        if (
          m.ready &&
          Number.isSafeInteger(m.pid) &&
          m.pid > 0 &&
          !this.closing
        ) {
          this.pid = m.pid;
          ready();
        }
      } catch {}
    });
    this.helper.once("close", (code) => {
      this.token++;
      const failed = !this.closing && (!this.pid || code !== 0);
      this.closing = true;
      this.pid = 0;
      ended(failed);
    });
  }
  private write(data: object) {
    if (!this.pid || this.closing || !this.helper.stdin.writable) return false;
    this.helper.stdin.write(JSON.stringify(data) + "\n");
    return true;
  }
  action(action: string) {
    // Window placement and lifecycle commands never come from the renderer.
    if (
      ![
        "select",
        "up",
        "down",
        "left",
        "right",
        "previous",
        "next",
        "home",
        "back",
        "menuMedia",
        "volumeUp",
        "volumeDown",
        "playPause",
        "pauseMedia",
        "stopMedia",
        "subs",
        "audio",
        "info",
      ].includes(action)
    )
      return false;
    return this.write({ action });
  }
  /** On `dest`, or in `area`, a part of it. */
  async place(dest: Electron.Display, fullscreen: boolean, area?: Electron.Rectangle) {
    if (!this.pid || this.closing) return false;
    const id = ++this.token;
    const stale = () => id !== this.token || this.closing;
    this.fullscreen = fullscreen;
    const rect = fullscreen ? dest.bounds : dest.workArea;
    const scale = screen.getAllDisplays().length === 1 ? 0.7 : 1;
    const width = Math.round(rect.width * scale),
      height = Math.round(rect.height * scale);
    let bounds = area ?? {
      x: Math.round(rect.x + (rect.width - width) / 2),
      y: Math.round(rect.y + (rect.height - height) / 2),
      width,
      height,
    };
    if (process.env.HYPRLAND_INSTANCE_SIGNATURE || process.env.SWAYSOCK) {
      return placeExternal(this.pid, dest, fullscreen, stale);
    }
    if (process.platform === "win32") {
      bounds = screen.dipToScreenRect(null, bounds);
    } else if (dest.scaleFactor && dest.scaleFactor !== 1) {
      // On scaled Linux X11 desktops (e.g. 4K TV at 150%/200%), Xlib configure()
      // expects physical pixels rather than Electron DIPs.
      const sf = dest.scaleFactor;
      bounds = {
        x: Math.round(bounds.x * sf),
        y: Math.round(bounds.y * sf),
        width: Math.round(bounds.width * sf),
        height: Math.round(bounds.height * sf),
      };
    }
    return this.write({
      action: "place",
      fullscreen,
      bounds: [bounds.x, bounds.y, bounds.width, bounds.height],
    });
  }
  close() {
    if (this.closing) return;
    this.closing = true;
    this.token++;
    this.helper.stdin.end('{"action":"close"}\n');
  }
}
