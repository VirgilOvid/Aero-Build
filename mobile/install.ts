// Entry for the Android build (vite --mode mobile). Replaces the desktop's local
// HTTP service with the in-app service before the UI starts.
import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { createAccountService, phoneName } from "./account.ts";
import { UsbAntRadio } from "./ant.ts";
import { usbPort, type AntUsb } from "./ant-usb.ts";
import { BleClient, BluetoothLe } from "@capacitor-community/bluetooth-le";
import { settleRestore } from "./backup.ts";
import { installBridge, type Device, type KeyVault } from "./bridge.ts";
import { CapacitorRadio } from "./capacitor-radio.ts";
import { createCatalog } from "./catalog.ts";
import { createCoach, type LocalNetwork } from "./coach.ts";
import { fileBridge, type Files } from "./files.ts";
import { Finder } from "./finder.ts";
import { watchGamepads } from "./gamepads.ts";
import { createCorosLink } from "./coros.ts";
import { createIcuLogin } from "./icuLogin.ts";
import { createIntervals } from "./intervals.ts";
import { createPads } from "./pads.ts";
import { createPairing } from "./pairing.ts";
import { createRecords, migrateRecords } from "./records.ts";
import { createService } from "./service.ts";
import { openStore } from "./store.ts";
import { createSync, type Lan, type Vault } from "./sync.ts";
import { Trainer } from "./trainer.ts";

const android = Capacitor.getPlatform() === "android";
const device = android ? registerPlugin<Device>("AeroDevice") : null;
const radio = new CapacitorRadio();
const trainer = new Trainer(radio);
if (device)
  trainer.guard = {
    hold: (address, message) =>
      void device.hold({
        address,
        message: message && btoa(String.fromCharCode(...message)),
      }),
    letGo: () => void device.letGo(),
  };
const visible = () => !document.hidden;
const pads = createPads(localStorage, visible);
trainer.pads.report = pads.update;
watchGamepads(trainer.pads, visible);
const pairing = createPairing({
  isEnabled: () => BleClient.isEnabled(),
  requestEnable: () => BleClient.requestEnable(),
  isLocationEnabled: () => BleClient.isLocationEnabled(),
  openLocationSettings: () => BleClient.openLocationSettings(),
  openAppSettings: () => BleClient.openAppSettings(),
  // Every Capacitor plugin has this method. This one leaves it out of its types.
  permissions: () => (BluetoothLe as any).checkPermissions(),
  init: () => radio.init(),
});
const finder = new Finder(trainer, {
  storage: localStorage,
  ready: async () => (await pairing()).blocker === "",
  screen: visible,
  ride: pads.riding,
});
const store = openStore();
// Ask Android not to clear the rides when the phone runs low on space.
void navigator.storage?.persist?.();
await migrateRecords(store, localStorage).catch((e) =>
  console.error("Could not move saved rides", e),
);
// The workouts come with the app now. Older versions kept a download here.
void store.write([{ table: "library", key: "Domestique" }]).catch(() => {});
const network = registerPlugin<LocalNetwork>("LocalNetwork", {
  web: { allow: async () => ({ granted: true }) },
});
await settleRestore(store, localStorage).catch((e) =>
  console.error("Could not finish a restore", e),
);
const vault = registerPlugin<Vault>("KeyVault");
const launched = async () => (await App.getLaunchUrl())?.url;
const coros = createCorosLink({ http: (request) => CapacitorHttp.request(request), launched });
const icuLogin = createIcuLogin({
  http: (request) => CapacitorHttp.request(request),
  storage: localStorage,
  launched,
});
void App.addListener("appUrlOpen", ({ url }) => {
  icuLogin.opened(url);
  coros.opened(url);
});
const service = createService(trainer, {
  icuLogin: (body) => icuLogin.call(body),
  coros: (body) => coros.call(body),
  record: createRecords(store),
  intervals: createIntervals((request) => CapacitorHttp.request(request)),
  catalog: createCatalog(store),
  coach: createCoach((request) => CapacitorHttp.request(request), network),
  account: createAccountService({
    http: (request) => CapacitorHttp.request(request),
    vault,
    store,
    name: phoneName(navigator.userAgent),
  }),
  pairing,
  finder,
});

// In the background the timers may stall. The native ticks go on (clock.mjs).
function every(ms: number, work: () => void) {
  let last = 0;
  const run = () => {
    if (performance.now() - last < ms * 0.9) return;
    last = performance.now();
    work();
  };
  setInterval(run, ms);
  window.addEventListener("aero:tick", run);
}
every(500, () => void trainer.watchdog());
const listen = () => void finder.tick().catch(() => {});
listen();
every(1000, listen);
// ANT+ sensors don't need the scan.
every(5000, () => void trainer.maintain());

const scope = globalThis as unknown as Record<string, unknown>;
scope.__aeroService = service;
if (android) trainer.ant = new UsbAntRadio(usbPort(registerPlugin<AntUsb>("AntUsb")));
window.addEventListener("aero:mini", (event) =>
  document.documentElement.toggleAttribute("data-mini", (event as Event & { on: boolean }).on),
);
installBridge(scope, android ? registerPlugin<KeyVault>("KeyVault") : null, device, pads);
Object.assign(
  scope.aero as object,
  fileBridge(android ? registerPlugin<Files>("AeroFiles") : null, store),
  {
    sync: createSync({
      lan: registerPlugin<Lan>("Lan"),
      network,
      vault,
      store,
      storage: localStorage,
      riding: () => trainer.owner !== null,
    }),
  },
);
// back.mjs takes the press while a ride, a sheet or an inner screen is open.
void App.addListener("backButton", () => {
  if (window.dispatchEvent(new Event("aero:back", { cancelable: true })))
    void App.minimizeApp();
});
document.documentElement.dataset.android = "";
