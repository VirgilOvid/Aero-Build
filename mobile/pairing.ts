// What stops this phone from scanning, and the one step that fixes it.
import type { BleClient } from "@capacitor-community/bluetooth-le";

type Phone = Pick<
  typeof BleClient,
  "isEnabled" | "requestEnable" | "isLocationEnabled" | "openLocationSettings" | "openAppSettings"
> & {
  /** Capacitor's state of each permission of the Bluetooth plugin. */
  permissions(): Promise<Record<string, string>>;
  /** Shows Android's permission prompt if it can. Rejects without permission. */
  init(): Promise<void>;
};

export type Blocker =
  | "" // ready to scan
  | "ask" // permission not asked for yet
  | "refused" // refused once, Android will ask again
  | "blocked" // refused for good, only the app's settings can change it
  | "unsupported"
  | "off"
  | "location";

const PERMISSION: Blocker[] = ["ask", "refused", "blocked"];

/** An iPhone asks once, has no step for the location, and only its rider can turn Bluetooth on. */
export function createIphonePairing(
  phone: Pick<Phone, "isEnabled" | "openAppSettings" | "init"> & {
    /** "prompt", "granted" or "denied" (DevicePlugin.swift). */
    permission(): Promise<string>;
  },
) {
  async function check(): Promise<{ blocker: Blocker; legacy: boolean }> {
    const state = await phone.permission();
    let blocker: Blocker = state === "prompt" ? "ask" : state === "denied" ? "blocked" : "";
    if (!blocker)
      blocker = await phone.init().then(
        async () => ((await phone.isEnabled()) ? "" : "off"),
        () => "unsupported",
      );
    return { blocker, legacy: false };
  }

  return async (blocker: Blocker = "") => {
    if (blocker === "ask") await phone.init().catch(() => {});
    if (blocker === "blocked") await phone.openAppSettings();
    return check();
  };
}

export function createPairing(phone: Phone) {
  /** `legacy` is Android 11 and older, where a scan needs location access. */
  async function check(): Promise<{ blocker: Blocker; legacy: boolean }> {
    const states = await phone.permissions();
    // Only these versions still have the old BLUETOOTH permission, granted at install.
    const legacy = states.BLUETOOTH === "granted";
    const needed = legacy
      ? ["ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION"]
      : ["BLUETOOTH_SCAN", "BLUETOOTH_CONNECT"];
    const found = (...of: string[]) => needed.some((p) => of.includes(states[p]));
    const blocker = found("denied")
      ? "blocked"
      : found("prompt-with-rationale")
        ? "refused"
        : found("prompt")
          ? "ask"
          : await adapter(legacy);
    return { blocker, legacy };
  }

  async function adapter(legacy: boolean): Promise<Blocker> {
    try {
      await phone.init();
    } catch {
      return "unsupported";
    }
    if (!(await phone.isEnabled())) return "off";
    // The scan finds nothing and reports no error.
    return legacy && !(await phone.isLocationEnabled()) ? "location" : "";
  }

  /** The state of the phone, after the step for `blocker` if one is given. */
  return async (blocker: Blocker = "") => {
    if (PERMISSION.includes(blocker)) {
      await phone.init().catch(() => {});
      // Android doesn't ask any more, so the rider has to change the setting.
      if (blocker === "blocked" && (await check()).blocker === "blocked")
        await phone.openAppSettings();
    }
    if (blocker === "off") await phone.requestEnable().catch(() => {});
    if (blocker === "location") await phone.openLocationSettings();
    return check();
  };
}
