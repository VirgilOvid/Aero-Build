// The phone's Bluetooth through @capacitor-community/bluetooth-le.
import { BleClient, ScanMode, type ScanResult } from "@capacitor-community/bluetooth-le";
import { Mutex, unless } from "./async.ts";
import { PhoneBusy } from "./errors.ts";
import { ROLES } from "./protocol.ts";
import type { Advert, Link, Pace, Radio, Service } from "./trainer.ts";

type Ble = typeof BleClient;

const bytes = (v: DataView) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

const advert = (r: ScanResult): Advert => ({
  address: r.device.deviceId,
  name: r.localName || r.device.name,
  uuids: r.uuids ?? [],
  rssi: r.rssi,
  manufacturer: Object.fromEntries(
    Object.entries(r.manufacturerData ?? {}).map(([company, data]) => [company, bytes(data)]),
  ),
});

class CapacitorLink implements Link {
  ble: Ble;
  address: string;
  isConnected = true;
  services: Service[] = [];
  /** Android runs one operation at a time per connection, so each has a queue. */
  queue = new Mutex();

  constructor(ble: Ble, address: string) {
    this.ble = ble;
    this.address = address;
  }

  async discover() {
    this.services = (await this.ble.getServices(this.address)).map((s) => ({
      uuid: s.uuid.toLowerCase(),
      characteristics: s.characteristics.map(({ uuid, properties }) => ({
        uuid: uuid.toLowerCase(),
        properties,
      })),
    }));
  }

  find(characteristic: string) {
    return this.services.find((s) => s.characteristics.some((c) => c.uuid === characteristic));
  }

  has(characteristic: string) {
    return Boolean(this.find(characteristic));
  }

  service(characteristic: string) {
    const service = this.find(characteristic);
    if (!service) throw Error(`Missing characteristic ${characteristic}`);
    return service.uuid;
  }

  read(characteristic: string) {
    return this.queue.run(async () =>
      bytes(
        await this.ble.read(this.address, this.service(characteristic), characteristic, {
          timeout: 5000,
        }),
      ),
    );
  }

  write(characteristic: string, data: Uint8Array, response = true) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return this.queue.run(() =>
      this.ble[response ? "write" : "writeWithoutResponse"](
        this.address,
        this.service(characteristic),
        characteristic,
        view,
        { timeout: 3000 },
      ),
    );
  }

  notify(characteristic: string, listener: (data: Uint8Array) => void) {
    return this.queue.run(() =>
      this.ble.startNotifications(
        this.address,
        this.service(characteristic),
        characteristic,
        (value) => listener(bytes(value)),
      ),
    );
  }

  async disconnect() {
    this.isConnected = false;
    await this.ble.disconnect(this.address);
  }
}

/** Android's own failures: a general error (133), no link (62) and no free
 * client (257). They often pass within a second. A sensor that is asleep or out
 * of range fails with 133 too, but only after half a minute. */
const HICCUP = /\b(133|62|257)\b/;
const QUICK = 10_000;
const PAUSES = [500, 1000];

const MODES: Record<Pace, ScanMode> = {
  fast: ScanMode.SCAN_MODE_LOW_LATENCY,
  medium: ScanMode.SCAN_MODE_BALANCED,
  slow: ScanMode.SCAN_MODE_LOW_POWER,
};
/** A sixth scan within 30 seconds finds nothing, without an error. */
const STARTS = 5;
const STARTS_MS = 30_500;
/** Android silently ends a scan that has run for ten minutes or more. */
const RENEW_MS = 8 * 60_000;
/** Time to subscribe, and to connect the next sensor, before scanning again. */
const RESUME_MS = 1500;

export class CapacitorRadio implements Radio {
  ble: Ble;
  ready: Promise<void> | null = null;
  heard: (advert: Advert) => void = () => {};
  pace: Pace | null = null;
  running: Pace | null = null;
  starts: number[] = [];
  setups = 0;
  scanner = new Mutex();

  constructor(ble: Ble = BleClient) {
    this.ble = ble;
    // The plugin's single queue would hold every command to the trainer until a
    // sleeping sensor gives up. Each link has its own queue instead.
    ble.disableQueue();
  }

  /** Asks for the Bluetooth permission if Android hasn't given it yet. */
  init() {
    // Android 12+: scan without location permission (see AndroidManifest.xml).
    return (this.ready ??= this.ble
      .initialize({ androidNeverForLocation: true })
      // Android ends the scan with Bluetooth, and doesn't tell the plugin.
      .then(() => this.ble.startEnabledNotifications((on) => on || (this.running = null)))
      .catch((e) => {
        this.ready = null;
        throw e;
      }));
  }

  get listening() {
    return this.running !== null;
  }

  listen(pace: Pace | null) {
    this.pace = pace;
    this.adjust().catch(() => {});
  }

  /** Starts, changes, pauses or ends the scan to match what the app wants. */
  private adjust() {
    return this.scanner.run(async () => {
      // Android connects less reliably during a scan.
      const pace = this.setups ? null : this.pace;
      const now = performance.now();
      const old = now - (this.starts.at(-1) ?? now) > RENEW_MS;
      if (pace === this.running && !(pace && old)) return;
      this.starts = this.starts.filter((at) => now - at < STARTS_MS);
      if (pace && this.starts.length >= STARTS) return;
      if (this.running) await this.ble.stopLEScan();
      this.running = null;
      if (!pace || !(await this.ble.isEnabled())) return;
      await this.ble.requestLEScan(
        { scanMode: MODES[pace], allowDuplicates: true },
        (result) => this.heard(advert(result)),
      );
      this.starts.push(now);
      this.running = pace;
    });
  }

  async connected() {
    // An iPhone wants to know which services to look for. Android gives all.
    return (await this.ble.getConnectedDevices(Object.keys(ROLES))).map((d) => d.deviceId);
  }

  async connect(address: string, lost: () => void, signal: AbortSignal) {
    await this.init();
    // Without this, Android lets the attempt run into its timeout.
    if (!(await this.ble.isEnabled())) throw Error("Bluetooth is off");
    this.setups++;
    try {
      await this.adjust().catch(() => {});
      return await this.persist(address, lost, signal);
    } finally {
      setTimeout(() => {
        this.setups--;
        this.adjust().catch(() => {});
      }, RESUME_MS);
    }
  }

  private async persist(address: string, lost: () => void, signal: AbortSignal) {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      const began = performance.now();
      try {
        return await this.attempt(address, lost, signal);
      } catch (e) {
        const { message } = e as Error;
        if (signal.aborted || !HICCUP.test(message) || performance.now() - began > QUICK) throw e;
        if (attempt === PAUSES.length) throw new PhoneBusy(message);
        await new Promise((resolve) => setTimeout(resolve, PAUSES[attempt]));
      }
    }
  }

  private async attempt(address: string, lost: () => void, signal: AbortSignal) {
    const link = new CapacitorLink(this.ble, address);
    const onLost = () => {
      link.isConnected = false;
      lost();
    };
    let connected = false;
    try {
      await unless(signal, this.ble.connect(address, onLost, { timeout: 30000 }));
      connected = true;
      await unless(signal, link.discover());
      return link;
    } catch (e) {
      const closed = link.disconnect().catch(() => {});
      // Android doesn't confirm the end of a connection that never came up.
      if (connected) await closed;
      throw e;
    }
  }
}
