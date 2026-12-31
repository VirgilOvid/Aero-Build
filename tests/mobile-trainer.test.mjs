// The Android trainer service, with fake Bluetooth links. Cases mirror
// tests/test_integration.py so both services keep the same rules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import {
  BIKE,
  CONTROL,
  CSC,
  FEATURE,
  FTMS,
  HEART,
  HEART_RATE,
  CYCLING_POWER,
  POWER,
} from "../mobile/protocol.ts";
import { createRecords } from "../mobile/records.ts";
import { createService } from "../mobile/service.ts";
import { Trainer } from "../mobile/trainer.ts";
import { memoryStore } from "./memory-store.mjs";

class Fixture {
  constructor(address, t, chars = [BIKE, CONTROL, POWER, HEART, CSC]) {
    this.address = address;
    this.t = t;
    this.frames = [];
    this.isConnected = true;
    this.chars = new Set(chars);
    this.listeners = {};
  }
  has(c) {
    return this.chars.has(c);
  }
  async read() {
    return Uint8Array.of(0, 0, 0, 0, 8, 0, 0, 0);
  }
  async write(c, data) {
    assert.equal(c, CONTROL);
    this.frames.push([...data]);
    this.t.response(Uint8Array.of(128, data[0], 1));
  }
  async notify(c, fn) {
    this.listeners[c] = fn;
  }
  async disconnect() {
    this.isConnected = false;
  }
}

let now;
const clock = () => now;

function sources() {
  const t = new Trainer({}, clock);
  for (const kind of ["trainer", "power", "belt", "combined"])
    t.clients[kind] = new Fixture(kind, t);
  t.store("trainer", { watts: 188, rpm: 68, kph: 22.5, hr: 130 });
  t.store("power", { watts: 193, rpm: 81 });
  t.store("combined", { rpm: 77, kph: 30.2 });
  t.store("belt", { hr: 126 });
  return t;
}

const ergFrames = (link) => link.frames.filter((f) => f[0] === 5);

beforeEach(() => {
  now = 1000;
});

describe("sources and control (as test_integration.Sources)", () => {
  test("independent sources", () => {
    const t = sources();
    t.configure({ rpm: "power", kph: "trainer" });
    let s = t.status();
    assert.deepEqual([s.watts, s.rpm, s.hr, s.kph], [188, 81, 126, 22.5]);
    t.configure({ watts: "power", rpm: "trainer", hr: "trainer", kph: "combined" });
    s = t.status();
    assert.deepEqual([s.watts, s.rpm, s.hr, s.kph], [193, 68, 130, 30.2]);
    now += 4;
    assert.equal(t.status().watts, undefined);
  });

  test("the native guard holds only while the trainer is under control", async () => {
    const t = sources();
    const calls = [];
    t.guard = { hold: (address) => calls.push(address), letGo: () => calls.push(null) };
    await t.control("rider", 180, { start: true });
    now += 1;
    await t.control("rider", 180);
    await t.control("rider", null);
    assert.deepEqual(calls, ["trainer", "trainer", null]);
    // An unconfirmed stop leaves the guard to try again.
    await t.control("rider", 180, { start: true });
    t.clients.trainer.write = async () => {
      throw Error("Signal lost");
    };
    await assert.rejects(t.control("rider", null));
    assert.deepEqual(calls.slice(3), ["trainer"]);
    // Free ride sends no trainer commands, so there is nothing to release.
    const free = sources();
    free.guard = { hold: assert.fail, letGo: assert.fail };
    free.configure({ mode: "free" });
    await free.control("rider", 180, { start: true });
    await free.control("rider", null);
  });

  test("passive meter never controls the trainer", async () => {
    const t = sources();
    const trainer = t.clients.trainer;
    t.configure({ watts: "power", mode: "free" });
    delete t.clients.trainer;
    await t.control("rider", 180, { start: true });
    assert.equal(t.status().owner, true);
    assert.equal(t.target, null);
    await t.control("rider", null);
    assert.deepEqual(trainer.frames, []);
  });

  test("motion start rechecks the signal and an unconfirmed release", async () => {
    const t = sources();
    t.store("trainer", { watts: 0 });
    await assert.rejects(
      t.control("rider", 180, { start: true, motion: "watts" }),
      /Motion signal/,
    );
    t.releaseUnconfirmed = true;
    await assert.rejects(
      t.control("rider", 180, { start: true, motion: "rpm" }),
      /Motion signal/,
    );
  });

  test("a trainer that comes back is released again", async () => {
    const t = sources();
    t.wanted = { trainer: "trainer" };
    await t.control("ride", 300, { start: true });
    t.clients.trainer.write = async () => {
      throw Error("gone");
    };
    await assert.rejects(t.control("ride", null));
    assert.equal(t.releaseUnconfirmed, true);
    // It reconnected by itself, and may still hold 300 W.
    const back = (t.clients.trainer = new Fixture("trainer", t));
    await t.maintain();
    assert.deepEqual(back.frames, [[0], [8, 1]]);
    assert.equal(t.releaseUnconfirmed, false);
    await t.maintain();
    assert.equal(back.frames.length, 2);
    // A ride that has started again keeps its trainer.
    Object.assign(t, { releaseUnconfirmed: true, owner: "ride", nextRelease: 0 });
    await t.maintain();
    assert.equal(back.frames.length, 2);
  });
  test("PowerMatch requires both streams and releases on a lost meter", async () => {
    const t = sources();
    t.configure({ mode: "match" });
    assert.equal(t.route.watts, "power");
    await t.control("rider", 185, { start: true });
    assert.throws(() => t.configure({ mode: "free" }), /Pause/);
    t.clients.power.isConnected = false;
    assert.equal(t.status().watts, undefined);
    await assert.rejects(t.control("rider", 185));
    assert.equal(t.owner, null);
    assert.deepEqual(t.clients.trainer.frames.at(-1), [8, 1]);
    assert.deepEqual(t.clients.power.frames, []);
  });

  test("meter B drives PowerMatch", async () => {
    const t = sources();
    t.clients.powerB = new Fixture("pedals", t);
    t.store("powerB", { watts: 201, rpm: 90 });
    t.configure({ mode: "match", watts: "powerB", rpm: "power" });
    t.clearSamples("power");
    await t.control("ride", 200, { start: true });
    assert.equal(t.status().watts, 201);
    assert.equal(t.status().sources.watts, "powerB");
    assert.deepEqual(t.clients.trainer.frames.at(-1), [5, 200, 0]);
    assert.deepEqual(t.clients.trainer.frames.slice(0, 2), [[0], [7]]);
  });

  test("ERG does not chase meter watts", async () => {
    const t = sources();
    t.configure({ mode: "erg", watts: "power" });
    for (const [index, watts] of [142, 409, 238, 260].entries()) {
      t.store("power", { watts });
      await t.control("ride", 238, { start: index === 0 });
      assert.equal(t.status().watts, watts);
    }
    assert.deepEqual(ergFrames(t.clients.trainer), [[5, 238, 0]]);
    await t.control("ride", null);
  });

  test("unsupported capability sends nothing", async () => {
    const t = sources();
    t.features = { erg: false };
    await assert.rejects(t.control("ride", 230, { start: true }), /Unsupported trainer/);
    assert.deepEqual(t.clients.trainer.frames, []);
  });

  test("grade and resistance", async () => {
    const t = sources();
    t.configure({ mode: "grade", level: -1.5 });
    await t.control("ride", 200, { start: true });
    assert.deepEqual(t.clients.trainer.frames.at(-1), [17, 0, 0, 0x6a, 0xff, 40, 51]);
    await t.control("ride", null);
    t.configure({ mode: "resistance", level: 12.5 });
    await t.control("ride", 200, { start: true });
    assert.deepEqual(t.clients.trainer.frames.at(-1), [4, 125, 0]);
    await t.control("ride", null);
    assert.throws(() => t.configure({ mode: "grade", level: 18 }));
    assert.throws(() => t.configure({ mode: "resistance", level: 101 }));
  });

  test("heartbeat expiry and the watchdog release; late heartbeats never reapply", async () => {
    const t = sources();
    await t.control("ride", 200, { start: true });
    now += 4.5;
    await assert.rejects(t.control("ride", 200), /heartbeat expired/);
    assert.equal(t.owner, null);
    await assert.rejects(t.control("ride", 200), /Press Play/);
    t.store("trainer", { watts: 190 });
    await t.control("ride", 200, { start: true });
    now += 4.5;
    await t.watchdog();
    assert.equal(t.owner, null);
    assert.deepEqual(t.clients.trainer.frames.at(-1), [8, 1]);
    await assert.rejects(t.control("other", 200, { start: true }), /No signal/);
  });

  test("PowerMatch keeps the learned bias across a pause until devices change", async () => {
    const t = sources();
    t.configure({ mode: "match" });
    await t.control("ride", 200, { start: true });
    const learned = t.match;
    learned.ratio = 0.05;
    await t.control("ride", null);
    assert.equal(t.match, learned);
    assert.equal(t.status().matchPhase, "settling");
    await t.control("ride", 240, { start: true });
    assert.deepEqual(t.clients.trainer.frames.at(-1), [5, 252, 0]);
    await t.control("ride", null);
    t.clients.power = new Fixture("other meter", t);
    await t.control("ride", 240, { start: true });
    assert.notEqual(t.match, learned);
    assert.deepEqual(t.clients.trainer.frames.at(-1), [5, 240, 0]);
  });

  test("a learned bias belongs to one ride, device pair and profile", async () => {
    const swap = (role, address) => (t) => {
      t.clearSamples(role);
      t.clients[role] = new Fixture(address, t);
      t.store(role, { watts: 200 });
    };
    // As test_power_match.SimulatedRide: [change, expected target].
    const cases = {
      reconnect: [swap("power", "power"), 190],
      belt: [(t) => t.configure({ hr: "belt" }), 190],
      trainer: [swap("trainer", "other"), 200],
      meter: [swap("power", "other"), 200],
      slot: [(t) => t.configure({ watts: "powerB" }), 200],
      mode: [(t) => (t.configure({ mode: "erg" }), t.configure({ mode: "match" })), 200],
      profile: [(t) => t.configure({ sensitivity: "smooth" }), 200],
      owner: [() => {}, 200, "next ride"],
    };
    for (const [name, [change, expected, owner = "ride"]] of Object.entries(cases)) {
      const t = sources();
      t.clients.powerB = new Fixture("powerB", t);
      for (const role of ["trainer", "power", "powerB"]) t.store(role, { watts: 200 });
      t.configure({ mode: "match", watts: "power" });
      await t.control("ride", 200, { start: true });
      t.match.ratio = -0.05;
      await t.control("ride", null);
      change(t);
      await t.control(owner, 200, { start: true });
      assert.equal(t.target, expected, name);
      assert.equal(t.status().matchPair, null, name);
    }
  });

  test("a failed ride forgets the learned bias and cannot resume by itself", async () => {
    const failures = {
      signal: (t) => (t.clients.power.isConnected = false),
      release: (t) => (t.clients.trainer.write = async () => Promise.reject(Error("lost"))),
      watchdog: (t) => (t.last -= 5),
    };
    for (const [name, fail] of Object.entries(failures)) {
      const t = sources();
      t.configure({ mode: "match" });
      await t.control("ride", 200, { start: true });
      t.match.ratio = 0.05;
      const { write } = Fixture.prototype;
      fail(t);
      await assert.rejects(t.control("ride", name === "release" ? null : 200));
      assert.deepEqual([t.owner, t.matchContext, t.match.ratio], [null, null, 0], name);
      t.clients.power.isConnected = true;
      t.clients.trainer.write = write;
      await assert.rejects(t.control("ride", 200), /Press Play/);
      await t.control("ride", 200, { start: true });
      assert.equal(t.target, 200, name);
    }
  });

  test("whole PowerMatch rides replay the Python trainer", async () => {
    const { control } = JSON.parse(
      readFileSync(new URL("./vectors/powermatch.json", import.meta.url)),
    );
    for (const { profile, steps } of control) {
      const t = new Trainer({}, clock);
      for (const role of ["trainer", "power", "powerB"])
        t.clients[role] = new Fixture(role, t);
      t.configure({ mode: "match", watts: "powerB", sensitivity: profile });
      for (const [i, [kind, at, ...rest]] of steps.entries()) {
        now = at;
        if (kind === "store") {
          t.store(...rest);
          continue;
        }
        const [owner, watts, start, target, phase, pair, frame] = rest;
        const got = await t.control(owner, watts, { start });
        if (phase === null) continue;
        assert.deepEqual(
          [t.target, t.match.phase, t.matchPair, got],
          [target, phase, pair, frame],
          `${profile} step ${i}`,
        );
      }
    }
  });

  test("stored heart rate matches the Python service", () => {
    const { heart } = JSON.parse(
      readFileSync(new URL("./vectors/protocol.json", import.meta.url)),
    );
    for (const [hex, expected] of heart) {
      const t = new Trainer({}, clock);
      t.pulse(Uint8Array.from(Buffer.from(hex, "hex")));
      assert.equal(t.samples.belt?.[0] ?? null, expected, hex);
    }
  });
});

class FakeRadio {
  constructor() {
    this.devices = {};
    this.attempts = [];
  }
  async connect(address, lost) {
    this.attempts.push(address);
    const device = this.devices[address];
    if (!device || device.asleep) {
      const e = new Error("GATT 133");
      e.name = "BleError";
      throw e;
    }
    const link = new Fixture(address, device.trainer, device.chars);
    device.link = link;
    device.lost = () => {
      link.isConnected = false;
      lost();
    };
    return link;
  }
}

describe("Bluetooth setup", () => {
  let radio, t;
  const list = () => {
    for (const { advert } of Object.values(radio.devices)) t.listing[advert.address] = advert;
  };
  const hear = (address) => (t.awake.add(address), t.maintain());
  beforeEach(() => {
    radio = new FakeRadio();
    t = new Trainer(radio, clock);
    radio.devices = {
      kickr: {
        advert: { address: "kickr", name: "KICKR", uuids: [FTMS, CYCLING_POWER] },
        chars: [BIKE, CONTROL, FEATURE, POWER],
        trainer: t,
      },
      crank: {
        advert: { address: "crank", name: "4iiii", uuids: [CYCLING_POWER] },
        chars: [POWER],
        trainer: t,
      },
      strap: {
        advert: { address: "strap", name: "HRM", uuids: [HEART_RATE] },
        chars: [HEART],
        trainer: t,
      },
    };
  });

  test("connect, read notifications, reconnect after a dropout", async () => {
    list();
    await t.connect("trainer", "kickr");
    await t.connect("power", "crank");
    await t.connect("belt", "strap");
    assert.deepEqual(t.features, { erg: true, grade: false, resistance: false });
    const kickr = radio.devices.kickr.link;
    kickr.listeners[BIKE](Uint8Array.of(0x44, 0, 0, 0, 0xb0, 0, 0xc8, 0));
    radio.devices.crank.link.listeners[POWER](Uint8Array.of(0, 0, 0xcb, 0));
    radio.devices.strap.link.listeners[HEART](Uint8Array.of(0, 131));
    let s = t.status();
    assert.deepEqual([s.watts, s.rpm, s.hr], [200, 88, 131]);
    assert.equal(s.raw.power.watts, 203);
    assert.deepEqual(s.devices, { trainer: "KICKR", power: "4iiii", belt: "HRM" });

    radio.devices.crank.lost();
    assert.equal(t.status().devices.power, undefined);
    await t.maintain();
    assert.equal(t.clients.power.isConnected, false, "silent until heard");
    await hear("crank");
    assert.equal(t.clients.power.isConnected, true);
    assert.equal(t.errors.power, undefined);
    assert.equal(t.wanted.power, "crank");
  });

  test("a reconnect keeps the learned bias; another device resets it", async () => {
    radio.devices.pedals = {
      advert: { address: "pedals", name: "Pedals", uuids: [CYCLING_POWER] },
      chars: [POWER],
      trainer: t,
    };
    list();
    await t.connect("trainer", "kickr");
    await t.connect("power", "crank");
    t.configure({ mode: "match" });
    const learn = () => {
      t.matchContext = ["ride", "kickr", "power", "crank"];
      t.match.ratio = 0.05;
    };
    learn();
    radio.devices.crank.lost();
    await hear("crank");
    assert.equal(t.match.ratio, 0.05);
    await t.connect("power", "pedals");
    assert.equal(t.match.ratio, 0);
    learn();
    await t.connect("trainer", "");
    assert.deepEqual([t.match.ratio, t.matchContext], [0, null]);
  });

  test("a failed setup waits until the sensor is heard, and a while after a failure", async () => {
    list();
    radio.devices.crank.asleep = true;
    await t.connect("power", "crank");
    assert.match(t.errors.power, /No answer/);
    assert.equal(t.wanted.power, "crank");
    now += 16;
    await t.maintain();
    assert.equal(radio.attempts.length, 1);
    await hear("crank");
    await hear("crank");
    assert.equal(radio.attempts.length, 2);
    radio.devices.crank.asleep = false;
    now += 16;
    await hear("crank");
    assert.equal(t.clients.power.isConnected, true);
    assert.deepEqual(t.errors, {});
  });

  test("wrong role is refused with a reason", async () => {
    list();
    await assert.rejects(t.connect("trainer", "crank"), /offers Cycling Power/);
    await assert.rejects(t.connect("power", "unknown"), /Scan Bluetooth again/);
  });
});

describe("service", () => {
  test("operations answer like aero.py", async () => {
    const t = sources();
    const network = async (...args) => ({ network: args });
    const service = createService(t, {
      record: createRecords(memoryStore()),
      intervals: network,
      catalog: (body) => network("import-files", body),
      coach: (body) => network("coach", body),
    });
    const state = await service.call("status");
    assert.equal(state.watts, 188);
    assert.equal(state.fitDir, "");
    await assert.rejects(
      service.call("control", { owner: "x", watts: 200 }),
      /^Error: Control • Ride paused\. Press Play to resume\.$/,
    );
    const elsewhere = ["athlete", "wellness", "activities", "streams", "upload"];
    for (const op of [...elsewhere, "import-files", "coach"])
      assert.deepEqual(await service.call(op, { key: "k" }), {
        network: [op, { key: "k" }],
      });
    await assert.rejects(service.call("nope"), /Nope • Unknown operation/);
    // The route as Devices.jsx sends it.
    const routed = await service.call("route", { mode: "match", sensitivity: "smooth" });
    assert.equal(routed.route.watts, "power");
    assert.equal(routed.route.sensitivity, "smooth");
    await assert.rejects(
      service.call("route", { sensitivity: "unbounded" }),
      /Route • Unknown source/,
    );
    const ride = { owner: "x", watts: 200, start: true };
    assert.equal((await service.call("control", ride)).powerFrame, null);
    now += 1;
    t.store("power", { watts: 210 });
    const { powerFrame, target } = await service.call("control", ride);
    assert.deepEqual(powerFrame.power, { mean: 210, events: [[0, 210]] });
    assert.equal(powerFrame.durationMs, 1000);
    assert.equal(target, 200);
  });

  test("the left half of a Zwift Ride comes along with the right one", async () => {
    const t = new Trainer({});
    t.listing = {
      r: { roles: ["playRight"], zwiftKind: "rideRight" },
      l: { roles: ["playLeft"], zwiftKind: "rideLeft" },
    };
    const made = [];
    t.connect = async (kind, address) => {
      made.push([kind, address]);
      if (address === "l") throw Error("asleep");
      t.wanted[kind] = address;
    };
    const service = createService(t, {});
    await service.call("connect", { kind: "playRight", address: "r" });
    assert.deepEqual(made, [["playRight", "r"], ["playLeft", "l"]]);
    await service.call("connect", { kind: "playRight", address: "" });
    assert.equal(made.length, 3);
    t.listing = {};
    await assert.rejects(service.call("connect-zwift"), /Connect-Zwift • No Zwift Ride or Play/);
  });

  test("recordings", async () => {
    const service = createService(sources(), { record: createRecords(memoryStore()) });
    const record = (action, id, data) => service.call("record", { action, id, data });
    assert.equal(await record("put", "pending", { samples: [1] }), true);
    assert.deepEqual(await record("get", "pending"), { samples: [1] });
    await record("finish", "a", { samples: [1], log: { start: 2 } });
    await record("finish", "b", { samples: [2], log: { start: 5 } });
    await record("put", "c", { samples: [] });
    assert.equal(await record("get", "pending"), null);
    assert.deepEqual(await record("logs"), [{ start: 5 }, { start: 2 }]);
    await record("delete", "b");
    assert.deepEqual(await record("logs"), [{ start: 2 }]);
    await assert.rejects(record("zap"), /Record • Invalid recording operation/);
  });
});
