// The Bluetooth plugin and the steps before a first scan, with fakes.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { CapacitorRadio } from "../mobile/capacitor-radio.ts";
import { PhoneBusy } from "../mobile/errors.ts";
import { createIphonePairing, createPairing } from "../mobile/pairing.ts";
import { settle } from "./fake-phone.mjs";

/** The parts of BleClient that Aero uses. Each connect takes the next answer. */
class Plugin {
  answers = [];
  log = [];
  enabled = true;
  disableQueue() {}
  async initialize() {
    this.log.push("initialize");
    if (this.refuse) throw Error("Permission denied.");
  }
  async startEnabledNotifications(changed) {
    this.changed = changed;
  }
  async isEnabled() {
    return this.enabled;
  }
  async requestLEScan({ scanMode, allowDuplicates }, found) {
    assert.equal(allowDuplicates, true, "to notice a sensor that leaves or returns");
    this.log.push("scan " + scanMode);
    this.found = found;
  }
  async getConnectedDevices(services) {
    // As on an iPhone, which finds only devices with one of these services.
    return services.includes("00001826-0000-1000-8000-00805f9b34fb") ? [{ deviceId: "a" }] : [];
  }
  async stopLEScan() {
    this.log.push("stop");
  }
  async connect() {
    this.log.push("connect");
    await this.answers.shift()?.();
  }
  async disconnect() {
    this.log.push("disconnect");
  }
  async getServices() {
    return [{ uuid: "S", characteristics: [{ uuid: "C", properties: { write: true } }] }];
  }
}

describe("connecting", () => {
  const status = (code) => () =>
    Promise.reject(Error(`Connection failed with status ${code} (GATT_ERROR).`));
  let ble, radio, stop;
  const tries = () => ble.log.filter((l) => l === "connect").length;
  const connect = () => radio.connect("a", () => {}, stop.signal);
  /** Runs the pauses between attempts. */
  async function hurry(work) {
    let done = false;
    work.catch(() => {}).then(() => (done = true));
    for (let i = 0; !done && i < 200; i++) {
      await settle();
      mock.timers.tick(100);
    }
    return work;
  }
  beforeEach(() => {
    ble = new Plugin();
    radio = new CapacitorRadio(ble);
    stop = new AbortController();
    mock.timers.enable({ apis: ["setTimeout"] });
  });
  afterEach(() => mock.timers.reset());

  test("status 133 is tried again, twice", async () => {
    ble.answers = [status(133), status(133)];
    const link = await hurry(connect());
    assert.deepEqual([link.isConnected, link.has("c"), tries()], [true, true, 3]);
    assert.deepEqual(ble.log, [
      ...["initialize", "connect", "disconnect", "connect", "disconnect", "connect"],
    ]);
    ble.log = [];
    ble.answers = [status(133), status(62), status(133), status(133)];
    await assert.rejects(hurry(connect()), PhoneBusy);
    assert.equal(tries(), 3);
  });

  test("other failures, and a slow 133, are not", async () => {
    ble.answers = [status(8)];
    await assert.rejects(hurry(connect()), /status 8/);
    assert.equal(tries(), 1);
    const clock = mock.method(performance, "now", () => 0);
    try {
      ble.answers = [
        () => {
          clock.mock.mockImplementation(() => 30_000);
          return status(133)();
        },
      ];
      await assert.rejects(hurry(connect()), (e) => !(e instanceof PhoneBusy));
      assert.equal(tries(), 2);
    } finally {
      clock.mock.restore();
    }
  });

  test("an abort ends an attempt and its retries", async () => {
    ble.answers = [() => new Promise(() => {})];
    const pending = connect();
    await settle(3);
    stop.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.deepEqual([tries(), ble.log.at(-1)], [1, "disconnect"]);
    stop = new AbortController();
    ble.answers = [status(133)];
    const waiting = connect();
    await settle(3);
    stop.abort();
    await assert.rejects(hurry(waiting), { name: "AbortError" });
    assert.equal(tries(), 2);
  });

  test("a refused permission is asked for again", async () => {
    ble.refuse = true;
    await assert.rejects(connect(), /Permission denied/);
    ble.refuse = false;
    await connect();
    assert.equal(ble.log.filter((l) => l === "initialize").length, 2);
  });

  test("nothing connects while Bluetooth is off", async () => {
    ble.enabled = false;
    await assert.rejects(connect(), /Bluetooth is off/);
    assert.equal(tries(), 0);
  });

  test("a sleeping sensor doesn't hold up commands to the trainer", async () => {
    const trainer = await connect();
    ble.answers = [() => new Promise(() => {})];
    void connect().catch(() => {});
    await settle();
    ble.write = async (...args) => ble.log.push("write " + args[2]);
    await trainer.write("c", Uint8Array.of(8, 1));
    assert.equal(ble.log.at(-1), "write c");
    stop.abort();
  });
});

test("finds a trainer that the phone already holds", async () => {
  assert.deepEqual(await new CapacitorRadio(new Plugin()).connected(), ["a"]);
});

describe("listening", () => {
  let ble, radio, now;
  /** Lets time pass, a second at a time, as the finder does. */
  async function pass(seconds, pace) {
    for (let i = 0; i < seconds; i++) {
      radio.listen(pace);
      await settle(4);
      now += 1000;
      mock.timers.tick(1000);
      await settle(4);
    }
  }
  const starts = () => ble.log.filter((l) => l.startsWith("scan")).length;
  beforeEach(() => {
    now = 1000;
    ble = new Plugin();
    radio = new CapacitorRadio(ble);
    radio.ready = Promise.resolve();
    mock.timers.enable({ apis: ["setTimeout"] });
    mock.method(performance, "now", () => now);
  });
  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
  });

  test("one scan goes on until it's told otherwise", async () => {
    const heard = [];
    radio.heard = (advert) => heard.push(advert);
    await pass(60, "fast");
    assert.deepEqual([ble.log, radio.listening], [["scan 2"], true]);
    ble.found({
      device: { deviceId: "a", name: "Old" },
      localName: "HRM",
      rssi: -60,
      manufacturerData: { 2378: new DataView(Uint8Array.of(8).buffer) },
    });
    assert.deepEqual(heard, [
      { address: "a", name: "HRM", uuids: [], rssi: -60, manufacturer: { 2378: Uint8Array.of(8) } },
    ]);
    await pass(1, "slow");
    await pass(1, null);
    assert.deepEqual([ble.log, radio.listening], [["scan 2", "stop", "scan 0", "stop"], false]);
  });

  test("never more than five starts in 30 seconds", async () => {
    const at = [];
    const { requestLEScan } = ble;
    ble.requestLEScan = function (...args) {
      at.push(now);
      return requestLEScan.apply(this, args);
    };
    for (let i = 0; i < 80; i++) await pass(1, i % 2 ? "fast" : null);
    assert.ok(at.length > 10);
    for (let i = 5; i < at.length; i++) assert.ok(at[i] - at[i - 5] > 30_000, String(at));
    // A change that has to wait leaves the scan that runs alone.
    await pass(40, "fast");
    for (let i = 0; i < 20; i++) {
      await pass(1, i % 2 ? "fast" : "slow");
      assert.equal(radio.listening, true);
    }
  });

  test("it pauses for a connection and goes on by itself", async () => {
    await pass(1, "fast");
    let release;
    ble.answers = [() => new Promise((resolve) => (release = resolve))];
    const setup = radio.connect("a", () => {}, new AbortController().signal);
    await pass(5, "fast");
    assert.deepEqual([ble.log, radio.listening], [["scan 2", "stop", "connect"], false]);
    release();
    await setup;
    // The next sensor connects before the scan starts again.
    await radio.connect("b", () => {}, new AbortController().signal);
    assert.equal(starts(), 1);
    await pass(3, "fast");
    assert.deepEqual([starts(), radio.listening], [2, true]);
  });

  test("it returns with Bluetooth", async () => {
    radio.ready = null;
    await radio.init();
    await pass(1, "fast");
    ble.enabled = false;
    ble.changed(false);
    await pass(3, "fast");
    assert.deepEqual([starts(), radio.listening], [1, false]);
    ble.enabled = true;
    await pass(1, "fast");
    assert.deepEqual([starts(), radio.listening], [2, true]);
  });

  test("a long scan is renewed before Android ends it", async () => {
    await pass(3600, "slow");
    assert.ok(starts() >= 7 && starts() <= 8, String(starts()));
  });
});

describe("before a first scan", () => {
  const NEW = { BLUETOOTH_SCAN: "granted", BLUETOOTH_CONNECT: "granted", BLUETOOTH: "prompt" };
  const OLD = {
    BLUETOOTH: "granted",
    ACCESS_COARSE_LOCATION: "granted",
    ACCESS_FINE_LOCATION: "granted",
  };
  const all = (states, value) =>
    Object.fromEntries(Object.keys(states).map((k) => [k, k === "BLUETOOTH" ? states[k] : value]));

  /** `answer` is what the permissions become when Android has asked. */
  function phone(states, { answer = {}, enabled = true, location = true, ble = true } = {}) {
    const log = [];
    states = { ...states };
    const missing = () =>
      Object.entries(states).some(([k, v]) => k !== "BLUETOOTH" && v !== "granted");
    const pairing = createPairing({
      permissions: async () => states,
      async init() {
        if (missing()) {
          log.push("prompt");
          Object.assign(states, answer);
        }
        if (!ble || missing()) throw Error("no");
      },
      isEnabled: async () => enabled,
      requestEnable: async () => {
        log.push("enable");
        enabled = true;
      },
      isLocationEnabled: async () => location,
      openLocationSettings: async () => void log.push("location settings"),
      openAppSettings: async () => void log.push("app settings"),
    });
    return { log, pairing };
  }

  test("each state of the permission", async () => {
    for (const [base, legacy] of [[NEW, false], [OLD, true]])
      for (const [state, blocker] of [
        ["prompt", "ask"],
        ["prompt-with-rationale", "refused"],
        ["denied", "blocked"],
        ["granted", ""],
      ]) {
        const { log, pairing } = phone(all(base, state));
        assert.deepEqual(await pairing(), { blocker, legacy }, state);
        assert.deepEqual(log, [], "looking never shows a prompt");
      }
    const { pairing } = phone({ ...NEW, BLUETOOTH_CONNECT: "denied" });
    assert.equal((await pairing()).blocker, "blocked");
  });

  test("the button asks, and opens the settings only when asking is over", async () => {
    let { log, pairing } = phone(all(NEW, "prompt"), { answer: NEW });
    assert.equal((await pairing("ask")).blocker, "");
    ({ log, pairing } = phone(all(NEW, "prompt"), { answer: all(NEW, "prompt-with-rationale") }));
    assert.equal((await pairing("ask")).blocker, "refused");
    assert.deepEqual(log, ["prompt"]);
    ({ log, pairing } = phone(all(NEW, "prompt-with-rationale"), { answer: all(NEW, "denied") }));
    assert.equal((await pairing("refused")).blocker, "blocked");
    assert.deepEqual(log, ["prompt"], "no jump to the settings after an answer");
    assert.equal((await pairing("blocked")).blocker, "blocked");
    assert.deepEqual(log, ["prompt", "prompt", "app settings"]);
    // Android can report a dismissed prompt as refused for good.
    ({ log, pairing } = phone(all(NEW, "denied"), { answer: NEW }));
    assert.equal((await pairing("blocked")).blocker, "");
    assert.deepEqual(log, ["prompt"]);
  });

  test("Bluetooth off, location off, and no Bluetooth at all", async () => {
    const off = phone(NEW, { enabled: false });
    assert.equal((await off.pairing()).blocker, "off");
    assert.equal((await off.pairing("off")).blocker, "");
    assert.deepEqual(off.log, ["enable"]);
    const old = phone(OLD, { location: false });
    assert.equal((await old.pairing()).blocker, "location");
    await old.pairing("location");
    assert.deepEqual(old.log, ["location settings"]);
    assert.equal((await phone(NEW, { location: false }).pairing()).blocker, "", "Android 12+");
    assert.equal((await phone(NEW, { ble: false }).pairing()).blocker, "unsupported");
  });

  test("an iPhone asks once, and only its rider can turn Bluetooth on", async () => {
    /** `answer` is what the rider answers to the prompt. */
    function iphone(state, { answer = state, enabled = true, ble = true } = {}) {
      const log = [];
      const pairing = createIphonePairing({
        permission: async () => state,
        async init() {
          if (state === "prompt") log.push("prompt");
          if (state === "prompt") state = answer;
          if (!ble || state !== "granted") throw Error("no");
        },
        isEnabled: async () => enabled,
        openAppSettings: async () => void log.push("app settings"),
      });
      return { log, pairing };
    }
    const fresh = iphone("prompt", { answer: "granted" });
    assert.deepEqual(await fresh.pairing(), { blocker: "ask", legacy: false });
    assert.deepEqual(fresh.log, [], "looking never shows a prompt");
    assert.equal((await fresh.pairing("ask")).blocker, "");
    assert.deepEqual(fresh.log, ["prompt"]);
    const refused = iphone("prompt", { answer: "denied" });
    assert.equal((await refused.pairing("ask")).blocker, "blocked");
    assert.deepEqual(refused.log, ["prompt"], "no jump to the settings after an answer");
    assert.equal((await refused.pairing("blocked")).blocker, "blocked");
    assert.deepEqual(refused.log, ["prompt", "app settings"]);
    assert.equal((await iphone("granted", { enabled: false }).pairing()).blocker, "off");
    assert.equal((await iphone("granted", { ble: false }).pairing()).blocker, "unsupported");
  });
});
