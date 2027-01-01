import { contextBridge, ipcRenderer } from "electron";
const call = (name: string, ...args: unknown[]) =>
  ipcRenderer.invoke("aero:" + name, ...args);
contextBridge.exposeInMainWorld("aero", {
  diagnostics: (action: string) => call("diagnostics", action),
  uiError: (line: number, column: number) => call("ui-error", line, column),
  faults: () => call("faults"),
  displays: () => call("displays"),
  close: () => call("close"),
  minimize: () => call("minimize"),
  resize: () => call("resize"),
  configure: (value: unknown) => call("configure", value),
  open: () => call("open"),
  closeMedia: () => call("closeMedia"),
  recordShortcut: (active: boolean) => call("recordShortcut", active),
  toggle: () => call("switch"),
  media: (action: string) => call("media", action),
  ride: (active: boolean, settings: boolean) => call("ride", active, settings),
  screen: (role: string) => call("screen", role),
  identify: () => call("identify"),
  riders: () => call("riders"),
  rideAs: (id: string) => call("rideAs", id),
  addRider: () => call("addRider"),
  switchRider: () => call("switchRider"),
  removeRider: () => call("removeRider"),
  readProfile: () => call("readProfile"),
  savePreference: (key:string, value:unknown) => call("savePreference",key,value),
  updates: () => call("updates"),
  checkUpdates: () => call("checkUpdates"),
  downloadUpdate: () => call("downloadUpdate"),
  installUpdate: () => call("installUpdate"),
  openReleases: () => call("openReleases"),
  openKeyPage: (name: string) => call("openKeyPage", name),
  openIcuLogin: (url: string) => call("openIcuLogin", url),
  icuApp: process.env.AERO_ICU_APP,
  secrets: () => call("secrets"),
  save: (data: unknown) => call("save", data),
  openRidesFolder: () => call("openRidesFolder"),
  savePicture: (name: string, png: Uint8Array) => call("savePicture", name, png),
  copyPicture: (png: Uint8Array) => call("copyPicture", png),
  listen: (fn: (msg: unknown) => void) => {
    const listener = (_: unknown, msg: unknown) => fn(msg);
    ipcRenderer.on("aero:event", listener);
    return () => ipcRenderer.removeListener("aero:event", listener);
  },
});

// Leave shortcuts to the form while the rider is typing or choosing an option.
window.addEventListener("focusin", (e) => {
  const el = e.target;
  void call(
    "editing",
    el instanceof HTMLElement &&
      (el.matches("input,textarea,select") || el.isContentEditable),
  );
});
window.addEventListener("focusout", () => {
  void call("editing", false);
});
