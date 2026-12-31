import { BrowserWindow, screen } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const tick = (n: number) => new Promise<void>((r) => setTimeout(r, n));
const hypr = !!process.env.HYPRLAND_INSTANCE_SIGNATURE;
const sway = !hypr && !!process.env.SWAYSOCK;
/** Elsewhere fullscreen is a moment's work. A Mac slides into it, and ignores a move meanwhile. */
const settled = (win: BrowserWindow, event: "enter-full-screen" | "leave-full-screen", ms: number) =>
  process.platform === "darwin"
    ? Promise.race([new Promise<void>((r) => void win.once(event as "enter-full-screen", () => r())), tick(3000)])
    : tick(ms);
const pending = new WeakMap<BrowserWindow, number>();
const edge = (a: number, b: number) => Math.abs(a - b) <= 2;
const match = (m: any, d: Electron.Display) => {
  if (m.name && d.label && (m.name === d.label || d.label.includes(m.name)))
    return true;
  const sf = d.scaleFactor || 1;
  const ms = m.scale || 1;
  return (
    (edge(m.x, d.bounds.x) && edge(m.y, d.bounds.y)) ||
    (edge(m.x, Math.round(d.bounds.x * sf)) &&
      edge(m.y, Math.round(d.bounds.y * sf))) ||
    (edge(Math.round(m.x / ms), d.bounds.x) &&
      edge(Math.round(m.y / ms), d.bounds.y))
  );
};

async function hyprMove(address: string, workspaceId: number) {
  const lua =
    'hl.dsp.window.move({ workspace = "' +
    workspaceId +
    '", follow = false, window = "address:' +
    address +
    '" })';
  try {
    await run("hyprctl", ["dispatch", lua]);
  } catch {
    // Fallback for Hyprland <0.55 classic dispatchers
    await run("hyprctl", [
      "dispatch",
      "movetoworkspacesilent",
      `${workspaceId},address:${address}`,
    ]);
  }
}

async function hyprFullscreen(address: string, enabled: boolean, currentMode: number) {
  const lua =
    'hl.dsp.window.fullscreen({ mode = "fullscreen", action = "' +
    (enabled ? "set" : "unset") +
    '", window = "address:' +
    address +
    '" })';
  try {
    await run("hyprctl", ["dispatch", lua]);
  } catch {
    // Fallback for Hyprland <0.55: focus address briefly or toggle if state differs
    const isFull = (currentMode & 2) !== 0;
    if (isFull !== enabled) {
      await run("hyprctl", ["dispatch", "focuswindow", `address:${address}`]);
      await run("hyprctl", ["dispatch", "fullscreen", "0"]);
    }
  }
}
async function swayOutput(dest: Electron.Display) {
  const outputs = JSON.parse(
    (await run("swaymsg", ["-t", "get_outputs", "-r"])).stdout,
  ).filter((m: any) => m.active);
  const output =
    outputs.find((m: any) => m.name === dest.label) ??
    outputs.find((m: any) => match(m.rect, dest)) ??
    (outputs.length === 1 ? outputs[0] : undefined);
  if (output && /^[-_.a-zA-Z0-9]+$/.test(output.name))
    return output.name as string;
}

// swaymsg can report success while XWayland is still moving a fullscreen
// window. Inspect the mapped client after each transition before declaring it done.
async function swayWindow(pid: number, name?: string) {
  const tree = JSON.parse(
    (await run("swaymsg", ["-t", "get_tree", "-r"])).stdout,
  );
  function find(
    n: any,
    output?: string,
  ): { id: number; output?: string; fullscreen: boolean } | undefined {
    if (n.type === "output") output = n.name;
    if (
      n.pid === pid &&
      Number.isSafeInteger(n.id) &&
      (name
        ? n.name === name
        : n.window && n.window_properties?.window_role !== "pop-up")
    )
      return { id: n.id, output, fullscreen: !!n.fullscreen_mode };
    for (const child of [...n.nodes, ...n.floating_nodes]) {
      const client = find(child, output);
      if (client) return client;
    }
  }
  return find(tree);
}

// When Qt claims fullscreen on startup or reconnect, Electron on XWayland
// can still report fullscreen even when Sway has removed it.
export async function restoreFullscreen(
  win: BrowserWindow,
  dest: Electron.Display,
  current: () => boolean,
) {
  if (!sway || !current()) return;
  const name = win.getTitle();
  for (const delay of [100, 500]) {
    await tick(delay);
    if (!current()) return;
    const output = await swayOutput(dest);
    const client = await swayWindow(process.pid, name);
    if (current() && output && client?.output === output && !client.fullscreen)
      await run("swaymsg", ["-r", `[con_id=${client.id}] fullscreen enable`]);
  }
}
async function assign(win: BrowserWindow, dest: Electron.Display) {
  if (hypr) {
    const outputs = JSON.parse(
      (await run("hyprctl", ["-j", "monitors"])).stdout,
    );
    const output =
      outputs.find((m: any) => m.name === dest.label) ??
      outputs.find((m: any) => match(m, dest));
    if (!output || !Number.isInteger(output.activeWorkspace.id)) return false;
    const clients = JSON.parse(
      (await run("hyprctl", ["-j", "clients"])).stdout,
    );
    if (win.isDestroyed()) return false;
    const client = clients.find(
      (c: any) => c.pid === process.pid && c.title === win.getTitle(),
    );
    if (!client || !/^0x[0-9a-f]+$/.test(client.address)) return false;
    if (client.monitor !== output.id) {
      await hyprMove(client.address, output.activeWorkspace.id);
      return false;
    }
    return true;
  }
  if (sway) {
    const output = await swayOutput(dest);
    if (!output || win.isDestroyed()) return false;
    const name = win.getTitle();
    if (!/^Aero (Media|Trainer|Display [0-9]+)$/.test(name)) return false;
    const command =
      "[pid=" +
      process.pid +
      ' title="^' +
      name +
      '$"] move container to output ' +
      output;
    return JSON.parse((await run("swaymsg", ["-r", command])).stdout)[0]
      .success;
  }
  return true;
}
export async function position(
  win: BrowserWindow,
  dest: Electron.Display,
  bounds: Electron.Rectangle,
  fullscreen: boolean,
  report: (result: string) => void,
) {
  const token = (pending.get(win) ?? 0) + 1;
  pending.set(win, token);
  const stale = () => win.isDestroyed() || token !== pending.get(win);
  if (stale()) return;
  if (win.isFullScreen()) {
    const left = settled(win, "leave-full-screen", 120);
    win.setFullScreen(false);
    await left;
  }
  if (stale()) return;
  win.setBounds(bounds);
  if (!win.isVisible()) win.showInactive();
  if (screen.getAllDisplays().length < 2) return;
  // Tiling compositors choose the focused monitor on initial map. Move the mapped
  // native window first, then request fullscreen on its actual destination.
  await tick(160);
  if (stale()) return;
  win.setBounds(bounds);
  let ok = false;
  for (let attempt = 0; attempt < 4 && !stale(); attempt++) {
    try {
      if (await assign(win, dest)) {
        ok = true;
        break;
      }
    } catch {}
    await tick(160);
  }
  if (stale()) return;
  if (fullscreen) {
    const entered = settled(win, "enter-full-screen", 300);
    win.setFullScreen(true);
    await entered;
  } else await tick(300);
  if (stale()) return;
  if (!hypr && !sway)
    ok = screen.getDisplayMatching(win.getBounds()).id === dest.id;
  report(ok ? "placed" : "unconfirmed");
}

// Plex HTPC owns its own Qt window. Locate only the PID spawned for this
// session and use the compositor's output names on mixed-scale desktops.
export async function placeExternal(
  pid: number,
  dest: Electron.Display,
  fullscreen: boolean,
  stale: () => boolean,
) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  for (let i = 0; i < 10 && !stale(); i++) {
    if (hypr) {
      const outputs = JSON.parse(
        (await run("hyprctl", ["-j", "monitors"])).stdout,
      );
      const output =
        outputs.find((m: any) => m.name === dest.label) ??
        outputs.find((m: any) => match(m, dest));
      if (!output || !Number.isInteger(output.activeWorkspace.id)) return false;
      const rows = JSON.parse((await run("hyprctl", ["-j", "clients"])).stdout);
      const client = rows.find((c: any) => c.pid === pid && c.mapped);
      if (stale()) return false;
      if (client && /^0x[0-9a-f]+$/.test(client.address)) {
        const isFull = (Number(client.fullscreen) & 2) !== 0;
        if (client.monitor !== output.id) {
          if (isFull || client.fullscreen)
            await hyprFullscreen(client.address, false, Number(client.fullscreen) || 0);
          if (stale()) return false;
          await hyprMove(client.address, output.activeWorkspace.id);
        } else if (isFull === fullscreen) {
          return true;
        } else {
          await hyprFullscreen(client.address, fullscreen, Number(client.fullscreen) || 0);
        }
      }
    }
    if (sway) {
      const output = await swayOutput(dest);
      const client = await swayWindow(pid);
      if (stale()) return false;
      if (output && client) {
        if (client.output === output && client.fullscreen === fullscreen)
          return true;
        const move =
          client.output !== output
            ? ", move container to output " + output
            : "";
        const cmd =
          "[con_id=" +
          client.id +
          "] fullscreen disable" +
          move +
          (fullscreen ? ", fullscreen enable" : "");
        await run("swaymsg", ["-r", cmd]);
      }
    }
    await tick(150);
  }
  return false;
}
