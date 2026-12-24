// Remembered sensors and the rider's scan on Android, second by second.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Finder } from "../mobile/finder.ts";
import { HEART, BIKE } from "../mobile/protocol.ts";
import { createService } from "../mobile/service.ts";
import { Trainer } from "../mobile/trainer.ts";
import { FakePhone, settle } from "./fake-phone.mjs";

let now, kept, phone, t, finder, service, bluetooth, screen, ride;
const storage = {
  getItem: (key) => kept[key] ?? null,
  setItem: (key, value) => (kept[key] = value),
};
const ROLES = { trainer: "kickr", power: "meter", belt: "strap" };

/** Starts the app, with the sensors that it remembers. */
function start() {
  t = new Trainer(phone, () => now);
  finder = new Finder(t, {
    storage,
    ready: async () => bluetooth,
    screen: () => screen,
    ride: () => ride,
  });
  service = createService(t, { finder });
}

async function pass(seconds) {
  for (let i = 0; i < seconds; i++) {
    void finder.tick();
    await settle();
    phone.advertise();
    await settle(3);
    now += 1;
  }
}

/** Closes the app: Android ends its connections and its scan. */
function close() {
  for (const link of phone.links) link.isConnected = false;
  phone.pace = null;
  phone.log = [];
}

async function pair(roles = ROLES) {
  await service.call("scan", { protocol: "ble", on: true });
  await pass(1);
  for (const [kind, address] of Object.entries(roles))
    await service.call("connect", { kind, address });
  await service.call("scan", { protocol: "ble", on: false });
}

const connected = () => Object.keys(t.status().devices).sort();

beforeEach(() => {
  now = 1000;
  kept = {};
  bluetooth = screen = true;
  ride = false;
  phone = new FakePhone();
  phone.devices.pedals = { ...phone.devices.meter };
  start();
});

test("four sensors that wake at different times connect without a tap", async () => {
  await pair({ ...ROLES, powerB: "pedals" });
  close();
  const all = ["kickr", "meter", "strap", "pedals"];
  phone.asleep = new Set(all);
  start();
  assert.deepEqual(t.status().names, {
    trainer: "kickr", power: "meter", belt: "strap", powerB: "pedals",
  });
  await pass(5);
  assert.deepEqual([phone.log, connected()], [[], []], "nothing is tried while all sleep");
  for (const [i, address] of ["strap", "pedals", "kickr", "meter"].entries()) {
    phone.asleep.delete(address);
    await pass(2);
    assert.equal(connected().length, i + 1, address);
    await pass(40);
  }
  assert.deepEqual(phone.log, ["strap", "pedals", "kickr", "meter"].map((a) => "connect " + a));
  assert.equal(phone.pace, null, "no scan once all are there");
  phone.link("kickr").listeners[BIKE](Uint8Array.of(0x40, 0, 0, 0, 0xc8, 0));
  assert.equal(t.status().watts, 200);
  assert.deepEqual([t.owner, phone.link("kickr").frames], [null, []], "and no trainer control");
});

test("a sensor that is heard but doesn't answer lets the others in", async () => {
  await pair();
  close();
  start();
  const { connect } = phone;
  phone.connect = function (address, lost, signal) {
    return address === "kickr" ? Promise.reject(Error("timeout")) : connect.call(this, address, lost, signal);
  };
  await pass(3);
  assert.deepEqual(connected(), ["belt", "power"]);
  assert.match(t.errors.trainer, /No answer/);
  phone.connect = connect;
  await pass(16);
  assert.deepEqual([connected(), t.errors], [["belt", "power", "trainer"], {}]);
});

test("a live scan fills while it goes on, and Connect works meanwhile", async () => {
  phone.asleep = new Set(["strap", "meter", "pedals", "other", "strap2"]);
  let s = await service.call("scan", { protocol: "ble", on: true });
  assert.deepEqual([s.scanning, s.found], [true, {}]);
  await pass(1);
  s = await service.call("status");
  assert.deepEqual(Object.keys(s.found), ["kickr"]);
  assert.deepEqual(s.found.kickr.roles, ["trainer"]);
  phone.asleep.delete("strap");
  await pass(10);
  assert.deepEqual(Object.keys(finder.status().found), ["kickr", "strap"]);
  s = await service.call("connect", { kind: "trainer", address: "kickr" });
  assert.deepEqual([s.devices, s.scanning, phone.listening], [{ trainer: "kickr" }, true, true]);
  phone.asleep.delete("meter");
  phone.asleep.add("strap");
  await pass(15);
  assert.ok(finder.status().found.meter && finder.status().found.strap);
  await pass(10);
  assert.equal(finder.status().found.strap, undefined, "not heard for a while");
  await assert.rejects(service.call("connect", { kind: "belt", address: "strap" }), /Scan/);
  await pass(90);
  s = await service.call("status");
  assert.equal(s.scanning, false, "ends after two minutes");
  assert.ok(s.found.meter, "and leaves the list");
  await pass(60);
  assert.ok(finder.status().found.meter);
  assert.equal(phone.pace, null);
});

test("a connection doesn't age the list, and hiding the app ends the scan", async () => {
  await service.call("scan", { protocol: "ble", on: true });
  await pass(2);
  phone.setups++;
  await pass(40);
  phone.setups--;
  assert.ok(finder.status().found.strap);
  screen = false;
  await pass(1);
  assert.deepEqual([finder.live, phone.pace], [false, null]);
});

test("the rider's connection goes ahead of a reconnect", async () => {
  await pair({ belt: "strap" });
  close();
  start();
  const { connect } = phone;
  let hanging;
  phone.connect = function (address, lost, signal) {
    if (address !== "strap") return connect.call(this, address, lost, signal);
    return new Promise((_, reject) => {
      hanging = signal;
      signal.addEventListener("abort", () => reject(signal.reason));
    });
  };
  void service.call("scan", { protocol: "ble", on: true });
  await pass(2);
  assert.deepEqual(t.status().connecting, ["belt"]);
  await service.call("connect", { kind: "trainer", address: "kickr" });
  assert.deepEqual([hanging.aborted, connected()], [true, ["trainer"]]);
  phone.connect = connect;
  await pass(1);
  assert.deepEqual([connected(), t.errors], [["belt", "trainer"], {}]);
  // So does a change of sources.
  phone.link("strap").drop();
  phone.connect = () => new Promise((_, reject) => setImmediate(() => reject(Error("slow"))));
  void t.awake.add("strap");
  void t.maintain();
  assert.equal((await service.call("route", { mode: "free" })).route.mode, "free");
});

test("a strap returns during a ride, the trainer only after it paused", async () => {
  await pair();
  phone.answer = (data) => t.response(data);
  const pedal = () => {
    phone.link("kickr").listeners[BIKE]?.(Uint8Array.of(0x40, 0, 0, 0, 0xc8, 0));
    return t.control("ride", 200, { start: !t.owner });
  };
  ride = true;
  await pedal();
  phone.link("strap").drop();
  phone.asleep.add("strap");
  for (let i = 0; i < 30; i++) {
    await pass(1);
    await pedal();
  }
  assert.deepEqual([connected(), phone.pace], [["power", "trainer"], "medium"]);
  phone.asleep.delete("strap");
  await pass(1);
  await pedal();
  assert.deepEqual(connected(), ["belt", "power", "trainer"]);
  phone.link("strap").listeners[HEART](Uint8Array.of(0, 140));
  assert.equal(t.status().hr, 140);
  assert.equal(t.owner, "ride", "the ride went on");

  const before = phone.link("kickr");
  before.drop();
  await pass(1);
  assert.equal(phone.link("kickr"), before, "not while Aero still controls it");
  await assert.rejects(t.control("ride", 200));
  assert.equal(t.owner, null);
  await pass(2);
  const again = phone.link("kickr");
  assert.notEqual(again, before);
  assert.deepEqual([connected().length, again.frames], [3, []], "connected, not controlled");
  again.listeners[BIKE](Uint8Array.of(0x40, 0, 0, 0, 0xc8, 0));
  await assert.rejects(t.control("ride", 200), /Press Play/);
  assert.deepEqual(again.frames, []);
});

test("a ride in the background still waits for its sensors, a hidden menu doesn't", async () => {
  await pair();
  phone.link("strap").drop();
  screen = false;
  await pass(3);
  assert.deepEqual([phone.pace, connected()], [null, ["power", "trainer"]]);
  ride = true;
  await pass(2);
  assert.deepEqual(connected(), ["belt", "power", "trainer"]);
});

test("a disconnected sensor stays forgotten after a restart", async () => {
  await pair();
  await service.call("connect", { kind: "belt", address: "" });
  await pass(5);
  assert.deepEqual(connected(), ["power", "trainer"]);
  close();
  start();
  await pass(5);
  assert.deepEqual(connected(), ["power", "trainer"]);
  assert.ok(!phone.log.includes("connect strap"));
});

test("a replacement is remembered, a failed one isn't", async () => {
  await pair();
  await service.call("scan", { protocol: "ble", on: true });
  await pass(1);
  phone.devices.strap2.chars = [];
  await assert.rejects(service.call("connect", { kind: "belt", address: "strap2" }), /Still using strap/);
  assert.equal(JSON.parse(kept["aero:sensors"]).belt.address, "strap");
  phone.devices.strap2.chars = [HEART];
  await service.call("connect", { kind: "belt", address: "strap2" });
  close();
  start();
  assert.equal(t.wanted.belt, "strap2");
});

test("Bluetooth off and on", async () => {
  await pair();
  bluetooth = false;
  for (const address of Object.values(ROLES)) phone.link(address).drop();
  await pass(10);
  assert.deepEqual([phone.pace, connected()], [null, []]);
  bluetooth = true;
  await pass(3);
  assert.deepEqual(connected(), ["belt", "power", "trainer"]);
});

test("without permission the app start does nothing", async () => {
  await pair();
  close();
  bluetooth = false;
  start();
  await pass(5);
  assert.deepEqual([phone.log, phone.pace], [[], null]);
  assert.equal(t.status().names.belt, "strap");
});

test("eager for two minutes, then gentle, and eager again for a new dropout", async () => {
  await pair();
  phone.asleep = new Set(["strap", "meter"]);
  phone.link("strap").drop();
  await pass(100);
  assert.equal(phone.pace, "fast");
  await pass(30);
  assert.equal(phone.pace, "slow");
  phone.link("meter").drop();
  await pass(1);
  assert.equal(phone.pace, "fast");
  await pass(130);
  assert.equal(phone.pace, "slow");
  screen = false;
  await pass(1);
  screen = true;
  await pass(1);
  assert.equal(phone.pace, "fast", "back on screen");
  await pass(3000);
  phone.asleep.clear();
  await pass(2);
  assert.deepEqual(connected(), ["belt", "power", "trainer"], "however long it took");
});

test("a sensor that the phone already holds doesn't advertise", async () => {
  await pair({ belt: "strap" });
  close();
  phone.asleep.add("strap");
  phone.held = ["strap"];
  const { connect } = phone;
  phone.connect = function (...args) {
    this.asleep.delete("strap");
    return connect.apply(this, args);
  };
  start();
  await pass(2);
  assert.deepEqual(connected(), ["belt"]);
});

test("damaged data doesn't stop the app", () => {
  for (const bad of ["nope", "null", '{"belt":null}']) {
    kept["aero:sensors"] = bad;
    start();
  }
});

test("a sensor that sleeps stays remembered when another one is refused", async () => {
  await pair();
  close();
  start();
  phone.asleep.add("strap");
  await pass(3);
  await assert.rejects(service.call("connect", { kind: "belt", address: "gone" }), /Scan Bluetooth again/);
  assert.equal(t.wanted.belt, "strap");
  assert.equal(JSON.parse(kept["aero:sensors"]).belt.address, "strap");
  phone.asleep.clear();
  await pass(40);
  assert.ok(connected().includes("belt"));
});

test("a watch under a new address is still the rider's watch", async () => {
  const [old, next, stranger] = ["5a:00:00:00:00:01", "6b:00:00:00:00:02", "7c:00:00:00:00:03"];
  const name = (address) => ({ [old]: "Watch", [next]: "Watch", [stranger]: "Other" })[address] ?? address;
  phone.advert = (address) => ({ address, name: name(address), uuids: phone.devices[address].uuids });
  const watch = phone.devices.strap;
  phone.devices = { [old]: watch };
  await pair({ belt: old });
  assert.deepEqual(connected(), ["belt"]);
  close();
  start();
  phone.devices = { [stranger]: watch };
  await pass(10);
  assert.deepEqual(connected(), []);
  phone.devices = { [stranger]: watch, [next]: watch };
  await pass(10);
  assert.deepEqual(connected(), ["belt"]);
  assert.equal(t.wanted.belt, next);
  assert.equal(JSON.parse(kept["aero:sensors"]).belt.address, next);
});

test("a sensor that Aero gave up on is looked for again when the rider is back", async () => {
  await pair();
  t.nextRetry.power = Infinity;
  t.errors.power = "No signal";
  await service.call("seek", {});
  assert.equal(t.nextRetry.power, undefined);
  assert.equal(t.errors.power, undefined);
  assert.equal(t.wanted.power, "meter");
});
