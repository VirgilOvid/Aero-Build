import { atomicWrite, riderStore } from "./profile";
import { addRider, removeRider, riderDir, riders } from "./riders";
import {
  activateRelease,
  assetNames,
  checkUpdate,
  installDeb,
  installedRelease,
  installKind,
  noteInstall,
  releasesUrl,
  reopenApp,
  replaceApp,
  runSetup,
  stageRelease,
  tidy,
} from "./updates";
import { Updater } from "./updater";
import { position, restoreFullscreen } from "./display";
import { Faults } from "./faults";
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
import { setTimeout as delay } from "node:timers/promises";
import {
  Pads,
  loadControls,
  accelerator,
  controlLabel,
  padEvent,
  Layout,
} from "../shared/controls";
import { resolveDisplays, uniqueSize } from "../shared/displays";
import { describe, describePython } from "../shared/faults";
import { isCorosLogin } from "../shared/coros";
import { isIcuLogin } from "../shared/icu";
import { keyPages } from "../shared/keys";
import { HTPC, playerPath, serviceCommand } from "./htpc";
import { serviceTrustStore } from "./certificates";
import { LEAST, MINI, miniBounds, opacityPercent } from "./mini";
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
  autoUpdate: true,
  miniOpacity: 95,
  mini: undefined as Electron.Rectangle | undefined, // Where the small window was last
  version: "", // That ran last
  rider: "", // Who rode last, if there are several (riders.ts)
};
try {
  Object.assign(config, JSON.parse(fs.readFileSync(file, "utf8")));
} catch {}
Object.assign(config, loadControls(config));
config.miniOpacity = opacityPercent(config.miniOpacity);
const diagnostic = new Diagnostics(store, () => config.diagnostics !== false);
const faults = new Faults(store, app.getVersion());
// Only looks on. Electron still shows the error.
process.on("uncaughtExceptionMonitor", (error) => faults.keep(describe(error)));
let main: BrowserWindow;
let mini: BrowserWindow | null = null;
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
let updates: Updater | undefined;
const send = (data: object) => {
  if (main && !main.isDestroyed()) main.webContents.send("aero:event", data);
};
const inFront = () => (main && !main.isDestroyed() && main.isFocused()) || player?.isFocused();
const pads = new Pads((key) => {
  diagnostic.log("controller", { action: key });
  send({ type: "button", key });
  const event = padEvent(key, config, layout(), riding, settings);
  if (event.type === "action") route(event.action);
  else if (settings || inFront()) send(event);
}, config.padCombo.split("+"), (key, again) => {
  const event = padEvent(key, config, layout(), riding, settings);
  if (event.type === "navigate" && (settings || inFront())) send({ ...event, again });
});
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
    (mini ?? main).focus();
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
      !mini &&
      !main.isFullScreen()
    ) {
      main.setFullScreen(true);
      diagnostic.log("placement", { role: "workout", action: "restore" });
    }
    if (result === "unconfirmed")
      send({
        type: "notice",
        text: "Check that each window is on the right screen.",
      });
  }).catch(() => diagnostic.log("placement", { status: "failed" }));
}
/** Also when the window manager made it so, which Electron doesn't hear of on Linux. */
function isFull() {
  if (main.isFullScreen()) return true;
  if (mac || main.isMaximized()) return false;
  const inside = main.getContentBounds();
  const { bounds } = screen.getDisplayMatching(inside);
  return inside.width >= bounds.width && inside.height >= bounds.height;
}
function fullScreen() {
  placementId++;
  if (isFull()) return windowed();
  main.setFullScreen(true);
}
/** From full screen or a maximized window to one that is smaller than the screen. */
async function windowed() {
  placementId++;
  if (isFull()) {
    // Only what Electron knows of can end.
    if (!main.isFullScreen()) main.setFullScreen(true);
    main.setFullScreen(false);
    if (mac) return;
    // The old size comes back a moment later.
    for (let n = 0; n < 20 && !main.isDestroyed() && main.isFullScreen(); n++) await delay(50);
    await delay(120);
  }
  // It closed, or the rider changed their mind.
  if (main.isDestroyed() || main.isFullScreen()) return;
  if (main.isMaximized()) main.unmaximize();
  // The window starts as large as the screen, so there may be no smaller size to go back to.
  const { workArea } = screen.getDisplayMatching(main.getBounds());
  const { width, height } = main.getNormalBounds();
  if (width < workArea.width * 0.95 || height < workArea.height * 0.95) return;
  const size = { width: Math.round(workArea.width * 0.8), height: Math.round(workArea.height * 0.8) };
  main.setBounds({
    x: workArea.x + Math.round((workArea.width - size.width) / 2),
    y: workArea.y + Math.round((workArea.height - size.height) / 2),
    ...size,
  });
}
let full = false; // As the page knows it.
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
    // Without a title bar, Aero shows its own window buttons. A Mac needs them in full screen.
    full: (full = isFull()),
    large: full || main.isMaximized(),
    bare: full || !mac,
    vault: canSave(),
    open: hasPlayer(),
    playerKind: native ? "htpc" : player ? "web" : "",
    // Aero can't steer Plex HTPC on a Mac.
    htpcSupported: !mac,
    htpcAvailable: !!playerPath(testing),
  };
}
function changed() {
  // Plex closes after the main window, which then can't be asked anymore.
  if (main && !main.isDestroyed()) send({ type: "desktop", ...snapshot() });
}
let moveId = 0;
function rearrange(topologyChange = false) {
  mini?.close(); // Its screen may be gone.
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
    send({ type: "notice", text: "Check that Plex is on the right screen." });
  if (mini || screen.getAllDisplays().length < 2) return;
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
/** On the only screen, Plex would lie over the ride. */
function makeRoom() {
  if (riding && !mini && screen.getAllDisplays().length === 1) send({ type: "ride", action: "mini" });
}
/** The page has opened its small window. */
function showMini(win: BrowserWindow) {
  mini = win;
  // At fractional scaling Windows rounds the invisible frame several times
  // during creation. Apply the saved bounds once, before showing the popup.
  if (process.platform === "win32" && config.mini) win.setBounds(config.mini);
  win.setAlwaysOnTop(true, "screen-saver"); // Also over a film in full screen
  if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  keyboard(win);
  if (process.platform === "win32") win.show();
  diagnostic.log("window", { action: "mini" });
  // A Mac can't hide a window that has a screen of its own.
  const hide = () => {
    if (mini === win) main.hide();
  };
  if (mac && main.isFullScreen()) {
    main.once("leave-full-screen", hide);
    main.setFullScreen(false);
  } else hide();
  // A move can round the reported width or height by one logical pixel.
  // Only a real size change may replace the saved dimensions.
  const initial = win.getBounds();
  const requested = config.mini ?? initial;
  win.on("move", () => {
    const { x, y } = win.getBounds();
    config.mini = { ...(config.mini ?? requested), x, y };
  });
  win.on("resize", () => {
    const bounds = win.getBounds();
    if (process.platform === "win32") {
      if (Math.abs(bounds.width - initial.width) <= 1) bounds.width = requested.width;
      if (Math.abs(bounds.height - initial.height) <= 1) bounds.height = requested.height;
    }
    config.mini = bounds;
  });
  win.on("closed", () => {
    mini = null;
    fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
    if (quitting || main.isDestroyed()) return;
    main.show();
    main.focus();
  });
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
      text: "The Plex screen is off. Turn it on in Settings.",
    });
    changed();
    return;
  }
  if (native) {
    makeRoom();
    void placeNative();
    return;
  }
  const exe = playerPath(testing);
  if (player || config.player === "web" || (!exe && config.player === "auto"))
    return openWeb();
  if (!exe) {
    mediaStatus = "Plex HTPC isn’t installed. Install it or use Plex Web.";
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
      makeRoom();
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
        ? "Plex HTPC didn’t start. Close other Plex windows or use Plex Web."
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
  makeRoom();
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
  // Who rides, or null while the page asks. The page loads again before each change, so
  // that nothing of one rider is saved for the next.
  let now = riders(store).length > 1 ? null : "";
  let wanted: { add?: true; remove?: string } = {};
  let rider = riderStore(store);
  let vault = path.join(store, "credentials.bin");
  const nameOf = (one: typeof rider) => (one.read().profile as { name?: string } | undefined)?.name;
  async function rideAs(id: string) {
    if (now !== null) throw Error("Unknown rider");
    const folder = riderDir(store, id);
    const next = riderStore(folder);
    await service("rider", { id, name: nameOf(next) });
    rider = next;
    vault = path.join(folder, "credentials.bin");
    config.rider = id;
    atomicWrite(file, JSON.stringify(config));
    return (now = id);
  }
  function leave(next: typeof wanted = {}) {
    if (riding) throw Error("Finish the ride first");
    now = null;
    wanted = next;
    main.webContents.reload();
  }
  // The page asks this first, also after a reload, which closes a ride.
  ipc("riders", async () => {
    rideShown(false);
    const { add, remove } = wanted;
    let problem = "";
    wanted = {};
    try {
      if (remove) {
        await rideAs("");
        now = null;
        const rides = testing ? store : process.env.AERO_DATA || path.join(app.getPath("home"), ".aero");
        removeRider([store, rides], remove);
      }
      // Also out of a first start that isn't finished.
      if (now === null && !add && riders(store).length < 2) await rideAs("");
    } catch (error) {
      problem = (error as Error).message;
    }
    return { now, last: config.rider, list: riders(store), add, gone: remove, problem };
  });
  ipc("rideAs", (id) => {
    if (!riders(store).some((one) => one.id === id)) throw Error("Unknown rider");
    return rideAs(id);
  });
  ipc("addRider", () => (now === null ? rideAs(addRider(store)) : leave({ add: true })));
  ipc("switchRider", () => leave());
  ipc("removeRider", () => {
    if (!now) throw Error("Unknown rider");
    leave({ remove: now });
  });
  ipc("readProfile", () => rider.read());
  ipc("savePreference", (key, value) => {
    if (now === null) return;
    const before = nameOf(rider);
    rider.save(key, value);
    // The folder with the FIT files has the rider's name.
    if (now && nameOf(rider) !== before)
      void service("rider", { id: now, name: nameOf(rider) }).catch(() => {});
  });
  const dataHome =
    process.env.XDG_DATA_HOME || path.join(app.getPath("home"), ".local/share");
  const installDir = path.join(testing ? store : dataHome, "aero-desktop");
  const kind = (mac || process.arch === "x64") && app.isPackaged ? installKind(installDir, process.execPath) : "";
  // A copy without an installation on Windows can still install the new version.
  const loose = !kind && app.isPackaged && process.platform === "win32" && process.arch === "x64";
  const how = loose ? "windows" : kind;
  const downloads = how === "folder" ? installDir : path.join(store, "updates");
  const installed = installedRelease(path.dirname(process.execPath), app.getVersion(), root, downloads);
  tidy(downloads, installed, how === "folder" ? process.execPath : "");
  const relaunch = (execPath: string) => app.relaunch({ execPath, args: process.argv.slice(1) });
  let hasDeb = false;
  // Linux asks for a password, so a .deb waits for the button.
  const onQuit = !!kind && kind !== "deb";
  const about = { canInstall: !!how, automatic: !!kind, onQuit };
  updates = new Updater({
    canInstall: !!how,
    installsOnQuit: onQuit,
    auto: () => !!kind && config.autoUpdate !== false,
    find: () => checkUpdate(installed, assetNames[how || (mac ? "mac" : "folder")]),
    stage: (tag, signal, percent) => stageRelease(how || "folder", downloads, tag, signal, percent),
    install: async (folder, reopen) => {
      if (how === "deb") {
        if (!hasDeb) await installDeb(folder);
        hasDeb = true;
        noteInstall(downloads, folder);
        // A ride can start while Linux waits for the password.
        if (updates!.riding) throw Error("Aero is updated. Restart it after the ride.");
        return relaunch(process.execPath);
      }
      try {
        if (how === "folder") activateRelease(installDir, process.execPath, folder, reopen ? relaunch : () => {});
        else if (how === "mac") replaceApp(process.execPath, folder, reopen ? reopenApp : () => {});
        else await runSetup(folder, reopen, !loose);
        noteInstall(downloads, folder);
      } catch {
        throw Error(mac ? "macOS blocked it. Get the new version from GitHub." : "Could not install it. Restart Aero and try again.");
      }
    },
    tell: (state) => send({ type: "update", ...state, ...about }),
  });
  // Only once, after a new version came.
  let updated = config.version && config.version !== installed ? installed : "";
  if (config.version !== installed) {
    config.version = installed;
    atomicWrite(file, JSON.stringify(config));
  }
  ipc("updates", () => {
    const now = { ...updates!.state, ...about, updated };
    updated = "";
    return now;
  });
  ipc("checkUpdates", async () => ({ ...(await updates!.check()), ...about }));
  ipc("downloadUpdate", async () => ({ ...(await updates!.fetch(true)), ...about }));
  ipc("installUpdate", async () => {
    if (await updates!.install()) app.quit();
    return { ...updates!.state, ...about };
  });
  const look = () => {
    if (!quitting && (!testing || process.env.AERO_RELEASES)) void updates!.check(true);
  };
  setTimeout(look, 3000);
  setInterval(look, 6 * 3600e3);
  ipc("openReleases", () => shell.openExternal(releasesUrl));
  ipc("openKeyPage", async (name) => {
    if (Object.hasOwn(keyPages, name)) await shell.openExternal(keyPages[name]);
  });
  ipc("openLogin", async (url) => {
    if (isIcuLogin(url) || isCorosLogin(url)) await shell.openExternal(url);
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
    const { fitDir } = await service("status");
    fs.mkdirSync(fitDir, { recursive: true });
    const err = await shell.openPath(fitDir);
    if (err) throw Error(err);
    return fitDir;
  });
  ipc("ui-error", (line, column) =>
    diagnostic.log("ui-error", { line: Number(line), column: Number(column) }),
  );
  ipc("faults", () => faults.take());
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
  function rideShown(active: boolean, quick = false) {
    const starting = active && !riding;
    riding = active;
    updates?.ride(active);
    settings = quick;
    diagnostic.log("window", { active, quick });
    if ((!active || quick || starting) && mediaFocus) setFocus(false);
    if (starting && config.plexEnabled !== false && config.autoOpen && !hasPlayer()) openPlayer();
  }
  ipc("ride", rideShown);
  ipc("displays", snapshot);
  // Not at once: the answer to the page comes first.
  ipc("minimize", () => main.minimize());
  /** From full screen or a maximized window to a smaller one, and from there to full screen. */
  ipc("resize", () => (main.isMaximized() ? windowed() : fullScreen()));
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
    const turnedOnUpdates = config.autoUpdate === false && next.autoUpdate !== false;
    config = { ...next, ...loadControls(next), miniOpacity: opacityPercent(next.miniOpacity), version: config.version, rider: config.rider, mini: config.mini };
    if (config.miniOpacity !== saved.miniOpacity) mini?.setOpacity(config.miniOpacity / 100);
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
    if (turnedOnUpdates) void updates?.check(true);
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
            '<body style="background:#000;color:#fff;font:700 54px system-ui;text-align:center">Display ' +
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
    if (w !== main) return w?.setFullScreen(!w.isFullScreen());
    fullScreen();
  });
  ipc("secrets", () => {
    if (!fs.existsSync(vault)) return {};
    if (!canSave()) throw Error("Unlock the system keyring to load the keys");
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
/** A request to the service, as the page makes them. */
async function service(op: string, body: object = {}) {
  const response = await fetch(base + "/api/" + op, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Aero": "1", "X-Aero-Session": secret },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw Error(String(data.error).replace(/^.*? • /, ""));
  return data;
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
      () => reject(Error("Aero didn’t start completely. Restart it.")),
      30000,
    );
    proc.stderr!.on("data", (b) => {
      errors = (errors + b).slice(-6000);
    });
    proc.on("error", reject);
    proc.on("exit", (code, signal) => {
      diagnostic.log("service-exit", { code, signal });
      clearTimeout(timer);
      // Ending Aero stops it too.
      if (code && !quitting) faults.keep(describePython(errors) ?? { kind: "ServiceExit", text: String(code), place: [] });
      if (!ready) reject(Error(errors.slice(-1300) || "Local service stopped"));
      else if (!quitting) {
        dialog.showErrorBox(
          "Aero",
          "Lost the trainer and sensors. Check the resistance, then restart Aero.",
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
    if (mini) return mini.close();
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
      if (riding) send({ type: "ride", action: "pause", now: true });
    });
    // Electron's own has Reload, which would close a ride. Without any, Mac apps get no
    // copy and paste, and Windows no zoom.
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        ...(mac ? [{ role: "appMenu" } as const] : []),
        { role: "editMenu" },
        ...(mac
          ? []
          : [
              {
                label: "View",
                submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" }],
              } as Electron.MenuItemConstructorOptions,
            ]),
        { role: "windowMenu" },
      ]),
    );
    await backend();
    const local = session.defaultSession;
    local.webRequest.onBeforeSendHeaders(
      { urls: [base + "/*", "https://tile.openstreetmap.org/*"] },
      (details, cb) => {
        if (details.url.startsWith(base + "/")) details.requestHeaders["X-Aero-Session"] = secret;
        // OpenStreetMap wants to know which app asks for its maps.
        else details.requestHeaders["User-Agent"] = "AeroIndoor/" + app.getVersion();
        cb({ requestHeaders: details.requestHeaders });
      },
    );
    handlers();
    main = new BrowserWindow({
      width: 1320,
      height: 820,
      minWidth: 850,
      minHeight: 540,
      // A Mac keeps windows on its screen, and GitHub's is smaller than some in the tests.
      enableLargerThanScreen: testing,
      show: false,
      autoHideMenuBar: true,
      title: "Aero Trainer",
      // Aero has its own buttons for the window (Desk.jsx). A Mac keeps its own.
      ...(mac ? {} : { titleBarStyle: "hidden" as const }),
      backgroundColor: "#000",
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
      if (details.reason !== "clean-exit") faults.keep({ kind: "WindowGone", text: details.reason, place: [] });
      riding = false;
      app.quit();
    });
    main.on("unresponsive", () => diagnostic.log("unresponsive"));
    main.on("page-title-updated", (e) => e.preventDefault());
    main.webContents.on("will-navigate", (e, u) => {
      if (new URL(u).origin !== base) e.preventDefault();
    });
    main.webContents.setWindowOpenHandler(({ url, frameName }) => {
      if (frameName !== MINI || url !== "about:blank" || !riding || mini) return { action: "deny" };
      config.mini = miniBounds(
        config.mini,
        screen.getDisplayMatching(main.getBounds()).workArea,
        screen.getAllDisplays().map((d) => d.workArea),
      );
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          ...config.mini,
          show: process.platform !== "win32",
          opacity: config.miniOpacity / 100,
          movable: true,
          resizable: true,
          minWidth: LEAST.width,
          minHeight: LEAST.height,
          frame: false,
          alwaysOnTop: true,
          maximizable: false,
          fullscreenable: false,
          title: "Aero",
          backgroundColor: "#090b0e",
          icon: path.join(root, "icon.png"),
        },
      };
    });
    main.webContents.on("did-create-window", showMini);
    keyboard(main);
    await main.loadURL(base + "/");
    place(main, false);
    main.focus();
    main.on("close", (event) => {
      if (riding && !quitting) {
        event.preventDefault();
        if (!settings) route("settings"); // It would close them.
        send({
          type: "notice",
          text: "End the ride first",
        });
      }
    });
    main.on("enter-full-screen", changed);
    main.on("leave-full-screen", changed);
    main.on("maximize", changed);
    main.on("unmaximize", changed);
    let settling: NodeJS.Timeout;
    main.on("resize", () => {
      // The window hears of its new size before it has it.
      clearTimeout(settling);
      settling = setTimeout(() => {
        if (!main.isDestroyed() && isFull() !== full) changed();
      }, 150);
    });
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
  const service = child?.exitCode === null && child.pid ? child : undefined;
  e.preventDefault();
  const stopped = new Promise<void>((done) => {
    if (!service) return done();
    service.once("exit", () => done());
    service.stdin?.end("\n");
    setTimeout(() => {
      service.kill();
      done();
    }, 7500).unref();
  });
  // An update goes in once nothing uses the files.
  void stopped
    .then(() => updates?.quit())
    .catch(() => diagnostic.log("update-failed"))
    .finally(() => {
      end();
      app.quit();
    });
});
// Closing the main window quits (above). Otherwise Electron wouldn't wait for the service.
app.on("window-all-closed", () => {});
