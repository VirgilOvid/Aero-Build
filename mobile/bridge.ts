// Stand-in for window.aero on phones (desktop/preload.cts). Plex, displays,
// and updates are desktop features: the config below turns the Plex controls
// off, and actions a rider can trigger say they are missing.
import { keyPages } from "../shared/keys.ts";
import type { PadRouter } from "./pads.ts";

const missing = (what: string) => () =>
  Promise.reject(new Error(`${what} is not available on phones yet`));
const done = () => Promise.resolve();

/** KeyVaultPlugin.java and .swift: one encrypted text, kept by the Android Keystore or the Keychain. */
export interface KeyVault {
  get(): Promise<{ value: string | null }>;
  set(options: { value: string }): Promise<void>;
  clear(): Promise<void>;
}

/** DevicePlugin.java and DevicePlugin.swift. The small window is on Android only. */
export interface Device {
  ready(): Promise<void>;
  ride(options: { active: boolean }): Promise<void>;
  haptic(options: { kind: "tap" | "confirm" }): Promise<void>;
  mini(): Promise<void>;
  status(options: RideStatus): Promise<void>;
  /** An ANT+ trainer comes with the message that releases it, in Base64. */
  hold(options: { address: string; message?: string }): Promise<void>;
  letGo(): Promise<void>;
  /** iPhone only: whether Aero may use Bluetooth. Looking never shows a prompt. */
  bluetooth(): Promise<{ state: "prompt" | "granted" | "denied" }>;
}

/** The ride notification. */
export interface RideStatus {
  running: boolean;
  title: string;
  text: string;
}

export function installBridge(
  target: Record<string, unknown>,
  vault: KeyVault | null = null,
  device: Device | null = null,
  pads: PadRouter | null = null,
) {
  const desktop = () => ({
    displays: [],
    config: { plexEnabled: false, diagnostics: false, ...pads?.controls() },
    vault: vault !== null,
    open: false,
  });
  target.aero = {
    platform: "android",
    displays: async () => desktop(),
    listen: pads?.listen ?? (() => () => {}),
    // The WebView keeps localStorage, so the profile is already there.
    readProfile: () => Promise.resolve({}),
    savePreference: () => Promise.resolve(true),
    secrets: async () => {
      const saved = await vault?.get();
      return saved?.value ? JSON.parse(saved.value) : {};
    },
    // As in desktop/main.ts: null forgets the keys, false means no vault.
    save: async (data: unknown) => {
      if (data === null) await vault?.clear();
      else if (!vault) return false;
      else await vault.set({ value: JSON.stringify(data) });
      return true;
    },
    ride: (active: boolean, settings: boolean) => {
      pads?.ride(active, settings);
      return device?.ride({ active }) ?? done();
    },
    ready: () => device?.ready() ?? done(),
    haptic: (kind: "tap" | "confirm") => device?.haptic({ kind }) ?? done(),
    mini: () => device?.mini() ?? done(),
    rideStatus: (status: RideStatus) => device?.status(status) ?? done(),
    uiError: done,
    recordShortcut: done,
    media: done,
    // Only the controller layout can change here.
    configure: async (config: object) => {
      pads?.configure(config);
      pads?.send({ type: "desktop", ...desktop() });
    },
    open: missing("Plex"),
    closeMedia: done,
    toggle: missing("Plex"),
    screen: missing("Display placement"),
    identify: missing("Display identification"),
    diagnostics: missing("Diagnostics export"),
    updates: missing("In-app updates"),
    checkUpdates: missing("In-app updates"),
    downloadUpdate: missing("In-app updates"),
    installUpdate: missing("In-app updates"),
    openReleases: missing("GitHub Releases"),
    // Capacitor opens every other site in the browser.
    openKeyPage: async (name: string) => {
      if (Object.hasOwn(keyPages, name)) location.href = keyPages[name]!;
    },
    openRidesFolder: missing("The rides folder"),
  };
}
