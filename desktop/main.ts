import { atomicWrite, riderStore } from "./profile";
import {
  activateRelease,
  assetNames,
  checkUpdate,
  installDeb,
  installedRelease,
  installKind,
  releasesUrl,
  reopenApp,
  replaceApp,
  runSetup,
  stageRelease,
  updateFailure,
} from "./updates";
import { position, restoreFullscreen } from "./display";
import { Diagnostics, diagnosticsFilename } from "./diagnostics";
import { checkPicture } from "./picture";
import {
  app,
  powerMonitor,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  safeStorage,
  screen,
  session,
  shell,
} from "electron";
import { spawn, ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import fs from "node:fs";
import path from "node:path";
import {
  Pads,
  loadControls,
  accelerator,
  controlLabel,
  padEvent,
  Layout,
} from "../shared/controls";
import { resolveDisplays, uniqueSize } from "../shared/displays";
import { keyPages } from "../shared/keys";
import { HTPC, playerPath, serviceCommand } from "./htpc";
import { serviceTrustStore } from "./certificates";
import { createPlayer, badge, control } from "./plex";

const testing = !!process.env.AERO_TEST;
const mac = process.platform === "darwin";
app.setName("Aero Trainer");
// As in packaging/installer.mjs, so that the taskbar knows the installed shortcut.
if (process.platform === "win32") app.setAppUserModelId("app.aero.trainer");
// Keep the existing per-user directory across build names and installation paths.
app.setPath("userData", process.env.AERO_TEST || path.join(app.getPath("appData"), "Aero Trainer"));
if (process.platform === "linux" && !app.commandLine.hasSwitch("password-store") &&
    /hyprland|sway/i.test(process.env.XDG_CURRENT_DESKTOP || ""))
  app.commandLine.appendSwitch("password-store", "gnome-libsecret");
if (!app.requestSingleInstanceLock()) app.exit(0);
const store = app.getPath("userData");
const port = testing ? 18742 : 18732;
const base = "http://127.0.0.1:" + port;
const secret = randomBytes(32).toString("hex");
const file = path.join(store, "desktop.json");
const vault = path.join(store, "credentials.bin");
const root = path.join(__dirname, "../..");
let config = {
  workout: "",
  media: "",
  workoutLabel: "",
  mediaLabel: "",
  workoutSize: "",
  mediaSize: "",
  player: "auto",
  ...loadControls(),
  syncPause: false,
  plexEnabled: true,
  fullscreen: true,
  autoOpen: false,
  diagnostics: true,
};
try {
  Object.assign(config, JSON.parse(fs.readFileSync(file, "utf8")));
} catch {}
Object.assign(config, loadControls(config));
const diagnostic = new Diagnostics(store, () => config.diagnostics !== false);
let main: BrowserWindow;
let player: BrowserWindow | null = null;
let native: HTPC | null = null;
const hasPlayer = () => !!(player || native);
const layout = (): Layout =>
  mediaFocus ? (native ? "htpc" : "media") : "workout";
let recording = false,
  editing = false;
let child: ChildProcess | undefined;
let riding = false,
  settings = false,
  mediaFocus = false,
  quitting = false;
let mediaStatus = "Closed";
const send = (data: object) => {
  if (main && !main.isDestroyed()) main.webContents.send("aero:event", data);
};
const pads = new Pads((key) => {
  diagnostic.log("controller", { action: key });
  send({ type: "button", key });
  const event = padEvent(key, config, layout(), riding, settings);
  if (event.type === "action") route(event.action);
  else if (settings || main?.isFocused() || player?.isFocused()) send(event);
}, config.padCombo.split("+"));
function toggle() {
  if (settings) return;
  if (!hasPlayer()) {
    send({ type: "notice", text: "Open Plex before switching controls" });
    return;
  }
  setFocus(!mediaFocus);
}
function setFocus(next: boolean) {
  mediaFocus = next;
  diagnostic.log("control-focus", { role: next ? "media" : "workout" });
  const text = controlLabel(mediaFocus);
  if (player) badge(player, text);
  if ((riding || native) && !quitting && main && !main.isDestroyed())
    main.focus();
  send({ type: "focus", mediaFocus, text });
}
async function media(action: string) {
  if (native) {
    if (!native.action(action))
      send({ type: "notice", text: "Plex HTPC is starting" });
    return;
  }
  if (!player) return send({ type: "notice", text: "Plex is closed" });
  try {
    const result = await control(player, action);
    send({ type: "transport", ...result, action });
  } catch {
    send({ type: "notice", text: "Plex player is not ready" });
  }
}
function route(action: string) {
  if (!action) return;
  diagnostic.log("control-action", {
    action,
    quick: settings,
    role: mediaFocus ? "media" : "workout",
  });
  if (action === "switch") {
    toggle();
    return;
  }
  if (action === "pause" || action === "settings")
    send({ type: "ride", action });
  else if (mediaFocus) void media(action);
  else if (riding) send({ type: "ride", action });
}
function keyboard(win: BrowserWindow) {
  win.webContents.on("before-input-event", (e, i) => {
    if (
      i.type !== "keyDown" ||
      i.meta ||
      recording ||
      (editing && win === main)
    )
      return;
    const key = accelerator(i.code, i.control, i.alt, i.shift);
    if (key === config.combo && (riding || hasPlayer()) && !settings) {
      e.preventDefault();
      if (!i.isAutoRepeat) toggle();
      return;
    }
    if (!riding && !(mediaFocus && native)) return;
    if (settings) {
      if (key === config.workoutKeys.settings && !i.isAutoRepeat) {
        e.preventDefault();
        route("settings");
      }
      return;
    }
    const keys = config[`${layout()}Keys`];
    const action = Object.keys(keys).find((a) => keys[a] === key);
    if (
      !action ||
      (win === player &&
        !mediaFocus &&
        action !== "settings" &&
        action !== "pause")
    )
      return;
    e.preventDefault();
    if (!i.isAutoRepeat) route(action);
  });
}

function displays() {
  return screen.getAllDisplays().map((d, i) => ({
    key: String(d.id),
    label: d.label || "Display " + (i + 1),
    width: d.size.width,
    height: d.size.height,
    scale: d.scaleFactor,
  }));
}
function assigned() {
  return resolveDisplays(
    screen.getAllDisplays(),
    screen.getPrimaryDisplay(),
    config,
  );
}
function target(media: boolean) {
  return assigned()[media ? "media" : "workout"];
}
function place(win: BrowserWindow, media: boolean) {
  if (win.isDestroyed()) return;
  const dest = target(media);
  const { x, y, width, height } = dest.workArea;
  const single = screen.getAllDisplays().length === 1;
  diagnostic.log("placement", {
    role: media ? "media" : "workout",
    x,
    y,
    width,
    height,
    screens: screen.getAllDisplays().length,
  });
  const widthFit = media && single ? Math.floor(width * 0.7) : width;
  const heightFit = media && single ? Math.floor(height * 0.7) : height;
  const bounds = {
    x: x + Math.floor((width - widthFit) / 2),
    y: y + Math.floor((height - heightFit) / 2),
    width: widthFit,
    height: heightFit,
  };
  return position(win, dest, bounds, !single && config.fullscreen, (result) => {
    diagnostic.log("placement", { role: media ? "media" : "workout", result });
    if (
      media &&
      result === "placed" &&
      config.fullscreen &&
      player === win &&
      screen.getAllDisplays().length > 1 &&
      !main.isDestroyed() &&
      !main.isFullScreen()
    ) {
      main.setFullScreen(true);
      diagnostic.log("placement", { role: "workout", action: "restore" });
    }
    if (result === "unconfirmed")
      send({
        type: "notice",
        text: "Display placement unconfirmed. Check Devices & Plex.",
      });
  }).catch(() => diagnostic.log("placement", { status: "failed" }));
}
function snapshot() {
  const { workout, media, chosen, video } = assigned();
  return {
    displays: displays(),
    assignment: { workout: String(workout.id), media: String(media.id) },
    config: {
      ...config,
      workout: chosen ? String(chosen.id) : config.workout,
      media: video ? String(video.id) : config.media,
    },
    mediaFocus,
    mediaStatus,
    // Full screen has no window buttons, so Aero shows its own.
    full: main.isFullScreen(),
    vault: canSave(),
    open: hasPlayer(),
    playerKind: native ? "htpc" : player ? "web" : "",
    // Aero can't steer Plex HTPC on a Mac.
    htpcSupported: !mac,
    htpcAvailable: !!playerPath(testing),
  };
}
function changed() {
  send({ type: "desktop", ...snapshot() });
}
let moveId = 0;
function rearrange(topologyChange = false) {
  const id = ++moveId;
  const instance = native;
  const current = () =>
    id === moveId && !quitting && !main.isDestroyed() && native === instance;
  // Stage the moves so the TV does not displace the newly fullscreen workout.
  const moving = place(main, false);
  if (player) place(player, true);
  if (instance) {
    void moving?.then(async () => {
      if (!current()) return;
      await placeNative();
      if (!current() || !topologyChange) return;
      // Plex HTPC can restore its previous fullscreen state more than a second
      // after a resolution change. Check again once that transition settles.
      setTimeout(async () => {
        if (!current()) return;
        await placeNative(instance.fullscreen);
        if (current() && !mediaFocus) main.focus();
      }, 2100).unref();
    });
  }
}
let placementId = 0;
async function placeNative(
  fullscreen = config.fullscreen && screen.getAllDisplays().length > 1,
) {
  const instance = native;
  if (!instance) return;
  const id = ++placementId;
  const move = moveId;
  const current = () =>
    placementId === id &&
    moveId === move &&
    native === instance &&
    !quitting &&
    !main.isDestroyed();
  const ok = await instance.place(target(true), fullscreen).catch(() => false);
  if (!current()) return;
  diagnostic.log("placement", {
    role: "htpc",
    result: ok ? "placed" : "unconfirmed",
  });
  if (!ok)
    send({ type: "notice", text: "Check the Plex display in Devices & Plex." });
  if (screen.getAllDisplays().length < 2) return;
  main.focus();
  if (!config.fullscreen) return;
  if (!main.isFullScreen()) main.setFullScreen(true);
  // Plex may take the workout's fullscreen slot while its window is first
  // mapped or moved. Verify after it reaches the TV, even on initial launch.
  if (ok)
    void restoreFullscreen(main, target(false), current).catch(() =>
      diagnostic.log("placement", { role: "workout", result: "unconfirmed" }),
    );
}
function closeMedia() {
  player?.destroy();
  if (native) {
    mediaStatus = "Closing Plex HTPC";
    native.close();
    changed();
  }
}
function openPlayer() {
  if (config.plexEnabled === false) {
    mediaStatus = "Secondary Plex screen disabled";
    send({
      type: "notice",
      text: "Secondary Plex screen is off. Re-enable it in Settings or Quick settings.",
    });
    changed();
    return;
  }
  if (native) {
    void placeNative();
    return;
  }
  const exe = playerPath(testing);
  if (player || config.player === "web" || (!exe && config.player === "auto"))
    return openWeb();
  if (!exe) {
    mediaStatus = "Plex HTPC was not found. Choose Plex Web or install HTPC.";
    send({ type: "notice", text: mediaStatus });
    changed();
    return;
  }
  mediaStatus = "Starting Plex HTPC";
  diagnostic.log("media-window", { status: "loading", kind: "htpc" });
  const tv = target(true);
  const tvScale = tv.scaleFactor || 1;
  const tvPhys = `${Math.round(tv.size.width * tvScale)}x${Math.round(tv.size.height * tvScale)}`;
  const instance = new HTPC(
    root,
    exe,
    store,
    () => {
      if (instance !== native || quitting) return;
      mediaStatus = "Plex HTPC open";
      diagnostic.log("media-window", { status: "open", kind: "htpc" });
      if (!riding) setFocus(true);
      void placeNative();
      changed();
    },
    (failed) => {
      if (instance !== native) return;
      native = null;
      if (quitting) return;
      diagnostic.log("media-window", {
        status: failed ? "failed" : "closed",
        kind: "htpc",
      });
      setFocus(false);
      mediaStatus = failed
        ? "HTPC couldn’t start. Close other Plex windows or select Plex Web."
        : "Closed";
      if (failed) send({ type: "notice", text: mediaStatus });
      changed();
      if (failed && config.player === "auto") openWeb();
    },
    tvPhys,
  );
  native = instance;
  changed();
}
function openWeb() {
  if (player) {
    player.show();
    return;
  }
  const win = (player = createPlayer());
  mediaStatus = "Loading Plex";
  diagnostic.log("media-window", { status: "loading" });
  win.on("page-title-updated", (e) => e.preventDefault());
  keyboard(win);
  win.on("closed", () => {
    player = null;
    mediaStatus = "Closed";
    setFocus(false);
    changed();
  });
  win.webContents.on("did-finish-load", () => {
    diagnostic.log("media-window", { status: "open" });
    mediaStatus = "Plex open";
    changed();
  });
  win.webContents.on("did-fail-load", (_e, n, msg, _url, top) => {
    if (top && n !== -3) {
      diagnostic.log("media-window", { status: "failed", code: n });
      mediaStatus = "Plex unavailable • " + msg;
      changed();
    }
  });
  win.webContents.on("render-process-gone", () => win.destroy());
  place(win, true);
  changed();
  void win
    .loadURL(
      testing && process.env.AERO_MEDIA_FIXTURE
        ? "data:text/html,<video></video>"
        : "https://app.plex.tv/desktop/",
    )
    .catch(() => {});
}
function canSave() {
  return (
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== "linux" ||
      !["basic_text", "unknown"].includes(
        safeStorage.getSelectedStorageBackend(),
      ))
  );
}
function handlers() {
  function ipc(key: string, handle: (...args: any[]) => unknown) {
    ipcMain.handle("aero:" + key, (event, ...args) => {
      if (
        event.sender !== main.webContents ||
        event.senderFrame !== main.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== base
      )
        throw Error("Invalid sender");
      return handle(...args);
    });
  }
  const rider = riderStore(store);
  ipc("readProfile", rider.read);
  ipc("savePreference", rider.save);
  const dataHome =
    process.env.XDG_DATA_HOME || path.join(app.getPath("home"), ".local/share");
  const installDir = path.join(testing ? store : dataHome, "aero-desktop");
  const installed = installedRelease(
    path.dirname(process.execPath),
    app.getVersion(),
    root,
  );
  const updates = path.join(store, "updates");
  // An update that ran left its Setup or .deb here.
  fs.rm(updates, { recursive: true, force: true }, () => {});
  const kind = () =>
    (mac || process.arch === "x64") && app.isPackaged ? installKind(installDir, process.execPath) : "";
  let offered = "",
    staged = "",
    installedDeb = false;
  let download: AbortController | undefined;
  const drop = () => {
    download?.abort();
    if (staged) {
      try {
        fs.rmSync(staged, { recursive: true, force: true });
      } catch {}
    }
  };
  app.once("before-quit", drop);
  /** `quietly` is the check at the start, only for copies that can update themselves. */
  ipc("checkUpdates", async (quietly) => {
    const how = kind();
    if (quietly && !how) return {};
    if (staged || download)
      return { latest: offered, ready: !!staged, canInstall: true };
    const name = assetNames[how || (mac ? "mac" : process.platform === "win32" ? "windows" : "folder")];
    const result = await checkUpdate(installed, name);
    if (!download && !staged) offered = result.latest || "";
    return { ...result, canInstall: !!how };
  });
  ipc("downloadUpdate", async (tag) => {
    const how = kind();
    if (!offered || offered !== tag || !how || quitting || download || staged)
      return { error: "Check for updates again before downloading." };
    if (riding) return { error: "Finish the ride before updating." };
    download = new AbortController();
    try {
      staged = await stageRelease(how, how === "folder" ? installDir : updates, offered, download.signal);
      return { ready: true };
    } catch (err) {
      return { error: updateFailure(err) + " Nothing changed." };
    } finally {
      download = undefined;
    }
  });
  ipc("installUpdate", async (tag) => {
    if (riding || quitting)
      return { error: "Finish the ride before updating." };
    const how = kind();
    if (!staged || tag !== offered || !how)
      return { error: "Installation changed. Restart Aero and check again." };
    const relaunch = (execPath: string) =>
      app.relaunch({ execPath, args: process.argv.slice(1) });
    try {
      if (how === "folder") activateRelease(installDir, process.execPath, staged, relaunch);
      else if (how === "deb") {
        if (!installedDeb) await installDeb(staged);
        installedDeb = true;
        // A ride can start while Linux waits for the password.
        if (riding) return { error: "Aero is updated. Restart it after the ride." };
        relaunch(process.execPath);
      } else if (how === "mac") {
        replaceApp(process.execPath, staged, reopenApp);
        staged = "";
      } else {
        await runSetup(staged);
        // Setup still runs from there. The next start removes it.
        staged = "";
      }
    } catch (err) {
      return {
        error:
          how === "deb"
            ? (err as Error).message
            : how === "mac"
              ? "macOS blocked the update. Install the new version from Releases."
              : "Could not switch versions. Restart Aero and try again.",
      };
    }
    app.quit();
    return { restarting: true };
  });
  ipc("openReleases", () => shell.openExternal(releasesUrl));
  ipc("openKeyPage", async (name) => {
    if (Object.hasOwn(keyPages, name)) await shell.openExternal(keyPages[name]);
  });
  ipc("diagnostics", async (action) => {
    if (action === "clear") {
      diagnostic.clear();
      return true;
    }
    if (action !== "export") return false;
    const decision = await dialog.showSaveDialog(main, {
      title: "Save Aero diagnostics",
      defaultPath: diagnosticsFilename(),
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (decision.canceled || !decision.filePath) return false;
    await fs.promises.writeFile(
      decision.filePath,
      diagnostic.bundle(app.getVersion()),
      { mode: 0o600 },
    );
    return true;
  });
  // The space game's flight report (space/Report.jsx).
  ipc("savePicture", async (name, png) => {
    const picture = checkPicture(png);
    const decision = await dialog.showSaveDialog(main, {
      title: "Save picture",
      defaultPath: path.join(app.getPath("pictures"), path.basename(String(name))),
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    if (decision.canceled || !decision.filePath) return false;
    await fs.promises.writeFile(decision.filePath, picture);
    return true;
  });
  ipc("copyPicture", (png) => {
    const picture = nativeImage.createFromBuffer(checkPicture(png));
    if (picture.isEmpty()) throw Error("Not a picture");
    clipboard.writeImage(picture);
  });
  ipc("openRidesFolder", async () => {
    const home = app.getPath("home");
    const docs = path.join(home, "Documents");
    const targetDir = process.env.AERO_FIT_DIR
      ? process.env.AERO_FIT_DIR
      : testing
        ? path.join(store, "rides")
        : fs.existsSync(docs) && !mac // See fit_dir() in storage.py
          ? path.join(docs, "Aero Rides")
          : path.join(home, "Aero Rides");
    fs.mkdirSync(targetDir, { recursive: true });
    const err = await shell.openPath(targetDir);
    if (err) throw Error(err);
    return targetDir;
  });
  ipc("ui-error", (line, column) =>
    diagnostic.log("ui-error", { line: Number(line), column: Number(column) }),
  );
  ipc("open", openPlayer);
  ipc("closeMedia", closeMedia);
  ipc("editing", (active) => {
    editing = active === true;
  });
  ipc("recordShortcut", (active) => {
    recording = active === true;
  });
  ipc("switch", toggle);
  ipc("media", media);
  ipc("ride", (active, quick) => {
    const starting = active && !riding;
    riding = active;
    settings = quick;
    diagnostic.log("window", { active, quick });
    if ((!active || quick || starting) && mediaFocus) setFocus(false);
    if (starting && config.plexEnabled !== false && config.autoOpen && !hasPlayer()) openPlayer();
  });
  ipc("displays", snapshot);
  // Not at once: the answer to the page comes first.
  ipc("close", () => void setTimeout(() => main.close()));
  ipc("configure", (next) => {
    if (!["auto", "web", "htpc"].includes(next.player))
      throw Error("Unknown player");
    if (hasPlayer() && config.player !== next.player)
      throw Error("Close Plex to change players");
    const saved = snapshot().config;
    const move =
      saved.workout !== next.workout ||
      saved.media !== next.media ||
      config.fullscreen !== next.fullscreen;
    const outputs = screen.getAllDisplays();
    for (const role of ["workout", "media"] as const) {
      const label = `${role}Label` as const;
      const size = `${role}Size` as const;
      if (saved[role] === next[role] && (saved[label] || saved[size])) {
        next[label] = saved[label];
        next[size] = saved[size];
      } else {
        const output = outputs.find((d) => String(d.id) === next[role]);
        next[label] = output?.label || "";
        next[size] = uniqueSize(outputs, output);
      }
    }
    const turnedOffPlex = config.plexEnabled !== false && next.plexEnabled === false;
    config = { ...next, ...loadControls(next) };
    if (config.padCombo !== pads.combo.join("+")) pads.clear();
    pads.combo = config.padCombo.split("+");
    fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
    if (turnedOffPlex) {
      closeMedia();
      if (mediaFocus) setFocus(false);
      mediaStatus = "Disabled";
      if (!main.isDestroyed() && main.isFullScreen()) main.setFullScreen(false);
    } else if (move) {
      rearrange();
    }
    changed();
  });
  ipc("identify", () => {
    for (const [i, d] of screen.getAllDisplays().entries()) {
      const win = new BrowserWindow({
        title: "Aero Display " + (i + 1),
        show: false,
        width: 330,
        height: 170,
        frame: false,
        focusable: false,
        alwaysOnTop: true,
        x: d.bounds.x + 60,
        y: d.bounds.y + 60,
        webPreferences: { sandbox: true },
      });
      win.on("page-title-updated", (e) => e.preventDefault());
      void position(
        win,
        d,
        { x: d.bounds.x + 60, y: d.bounds.y + 60, width: 330, height: 170 },
        false,
        () => {},
      );
      win.loadURL(
        "data:text/html," +
          encodeURIComponent(
            '<body style="background:#111827;color:#34d399;font:700 54px system-ui;text-align:center">Display ' +
              (i + 1) +
              "</body>",
          ),
      );
      setTimeout(() => {
        if (!win.isDestroyed()) win.destroy();
      }, 2400);
    }
  });
  ipc("screen", (role) => {
    if (role === "media" && native) return placeNative(!native.fullscreen);
    const w = role === "media" ? player : main;
    if (w === main) placementId++;
    if (w) w.setFullScreen(!w.isFullScreen());
  });
  ipc("secrets", () => {
    if (!fs.existsSync(vault)) return {};
    if (!canSave()) throw Error("Unlock the OS keyring to load credentials");
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(vault)));
  });
  ipc("save", (data) => {
    if (data === null) {
      fs.rmSync(vault, { force: true });
      return true;
    }
    if (!canSave()) return false;
    atomicWrite(vault, safeStorage.encryptString(JSON.stringify(data)));
    return true;
  });
}
async function backend() {
  const command = serviceCommand(root);
  const proc = (child = spawn(command.binary, command.args, {
    windowsHide: true,
    env: {
      ...process.env,
      ...(app.isPackaged ? serviceTrustStore() : {}),
      ...(testing ? { AERO_DATA: store } : {}),
      AERO_PORT: String(port),
      AERO_SECRET: secret,
    },
  }));
  return new Promise<void>((resolve, reject) => {
    let ready = false,
      errors = "";
    const timer = setTimeout(
      () => reject(Error("Local service did not start")),
      30000,
    );
    proc.stderr!.on("data", (b) => {
      errors = (errors + b).slice(-1300);
    });
    proc.on("error", reject);
    proc.on("exit", (code, signal) => {
      diagnostic.log("service-exit", { code, signal });
      clearTimeout(timer);
      if (!ready) reject(Error(errors || "Local service stopped"));
      else if (!quitting) {
        dialog.showErrorBox(
          "Aero",
          "Hardware service stopped. Check trainer resistance. Restart Aero to reconnect.",
        );
        riding = false;
        app.quit();
      }
    });
    createInterface({ input: proc.stdout! }).on("line", (line) => {
      if (line.startsWith("AERO_DIAG ")) {
        try {
          const d = JSON.parse(line.slice(10));
          diagnostic.log(d.event, d.fields);
        } catch {}
      }
      if (line === "AERO_READY") {
        diagnostic.log("service-ready");
        clearTimeout(timer);
        ready = true;
        resolve();
      }
      if (line.startsWith("AERO_EVENT ")) {
        try {
          const packet = JSON.parse(line.slice(11));
          if (packet.type === "pad") pads.update(packet);
        } catch {}
      }
    });
  });
}
app.on("second-instance", () => {
  if (main && !main.isDestroyed()) {
    main.show();
    main.focus();
  }
});
app
  .whenReady()
  .then(async () => {
    diagnostic.log("startup", { screens: screen.getAllDisplays().length });
    powerMonitor.on("resume", () => diagnostic.log("resume"));
    powerMonitor.on("suspend", () => {
      diagnostic.log("suspend");
      if (riding) route("pause");
    });
    // Without one, Mac apps get no copy and paste.
    if (mac)
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]),
      );
    await backend();
    const local = session.defaultSession;
    local.webRequest.onBeforeSendHeaders(
      { urls: [base + "/*"] },
      (details, cb) => {
        details.requestHeaders["X-Aero-Session"] = secret;
        cb({ requestHeaders: details.requestHeaders });
      },
    );
    handlers();
    main = new BrowserWindow({
      width: 1320,
      height: 820,
      minWidth: 850,
      minHeight: 540,
      show: false,
      autoHideMenuBar: true,
      title: "Aero Trainer",
      backgroundColor: "#090b10",
      icon: path.join(root, "icon.png"),
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        preload: path.join(__dirname, "preload.cjs"),
      },
    });
    main.webContents.on("render-process-gone", (_, details) => {
      diagnostic.log("renderer-exit", {
        reason: details.reason,
        code: details.exitCode,
      });
      riding = false;
      app.quit();
    });
    main.on("unresponsive", () => diagnostic.log("unresponsive"));
    main.on("page-title-updated", (e) => e.preventDefault());
    main.webContents.on("will-navigate", (e, u) => {
      if (new URL(u).origin !== base) e.preventDefault();
    });
    main.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    keyboard(main);
    await main.loadURL(base + "/");
    place(main, false);
    main.focus();
    main.on("close", (event) => {
      if (riding && !quitting) {
        event.preventDefault();
        route("settings");
        send({
          type: "notice",
          text: "Finish the ride or exit from Quick settings first.",
        });
      }
    });
    main.on("enter-full-screen", changed);
    main.on("leave-full-screen", changed);
    main.on("closed", () => {
      if (!quitting) app.quit();
    });
    screen.on("display-added", () => {
      diagnostic.log("display-change", { action: "added" });
      rearrange(true);
      changed();
    });
    screen.on("display-removed", () => {
      diagnostic.log("display-change", { action: "removed" });
      if (hasPlayer()) setFocus(false);
      rearrange(true);
      changed();
    });
  })
  .catch((err) => {
    console.error(err);
    if (!testing) dialog.showErrorBox("Aero startup", String(err));
    app.quit();
  });
app.on("before-quit", (e) => {
  if (quitting) return;
  // ⌘Q and the Dock quit without closing the window, which asks to finish the ride first.
  if (mac && riding) {
    e.preventDefault();
    main.close();
    return;
  }
  quitting = true;
  diagnostic.log("quit");
  closeMedia();
  // macOS won't close a window that is still sliding into or out of full screen.
  const end = () => {
    if (mac) setTimeout(() => app.exit(), 2000);
  };
  if (child && child.exitCode === null && child.pid) {
    e.preventDefault();
    const quit = () => {
      end();
      app.quit();
    };
    child.once("exit", quit);
    child.stdin?.end("\n");
    setTimeout(() => {
      child?.kill();
      quit();
    }, 7500).unref();
  } else end();
});
