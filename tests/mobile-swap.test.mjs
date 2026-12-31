// Swapping a sensor on Android, as the desktop's test_ride_sensors.py and
// test_ble_rescan.py, and what a phone with little room does.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { BIKE, FEATURE, HEART } from "../mobile/protocol.ts";
import { Trainer } from "../mobile/trainer.ts";
import { FakePhone, settle } from "./fake-phone.mjs";

let phone, t, now;
const beat = (address, hr) => phone.link(address).listeners[HEART](Uint8Array.of(0, hr));

beforeEach(async () => {
  now = 1000;
  phone = new FakePhone();
  t = new Trainer(phone, () => now);
  for (const address of Object.keys(phone.devices)) t.listing[address] = { name: address };
  await t.connect("belt", "strap");
  beat("strap", 130);
  phone.log = [];
});

test("the old sensor stays until its replacement has subscribed", async () => {
  let during;
  const connect = phone.connect.bind(phone);
  phone.connect = async (...args) => {
    beat("strap", 131);
    during = t.status();
    return connect(...args);
  };
  await t.connect("belt", "strap2");
  assert.deepEqual([during.hr, during.devices.belt], [131, "strap"]);
  assert.deepEqual(phone.log, ["connect strap2", "disconnect strap"]);
  assert.equal(t.wanted.belt, "strap2");
  assert.equal(t.status().hr, undefined, "no reading left from the old strap");
  beat("strap2", 121);
  beat("strap", 137);
  assert.equal(t.status().hr, 121);
});

test("a failed replacement keeps the old one", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    phone.asleep.add("strap2");
    const swap = assert.rejects(t.connect("belt", "strap2"), /strap2 didn't connect. Still using strap/);
    await settle(5);
    mock.timers.tick(48000);
    await swap;
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual([t.status().hr, t.wanted.belt, t.errors.belt], [130, "strap", undefined]);
  assert.deepEqual([phone.open(), t.connecting.size], [["strap"], 0]);
  beat("strap", 132);
  assert.equal(t.status().hr, 132);
});

test("the wrong kind of replacement is closed again", async () => {
  await assert.rejects(t.connect("belt", "meter"), /Still using/);
  assert.deepEqual([phone.open(), t.status().hr], [["strap"], 130]);
});

test("a trainer keeps its features if its replacement fails", async () => {
  await t.connect("trainer", "kickr");
  const { features } = t;
  assert.equal(features.erg, true);
  phone.link("kickr").listeners[BIKE](Uint8Array.of(0x40, 0, 0, 0, 0xc8, 0));
  phone.feature = 0;
  const { chars } = phone.devices.other;
  phone.devices.other.chars = [FEATURE];
  await assert.rejects(t.connect("trainer", "other"), /Still using/);
  assert.deepEqual([t.features, t.status().watts], [features, 200]);
  phone.devices.other.chars = chars;
  await t.connect("trainer", "other");
  assert.equal(t.features.erg, false);
  assert.deepEqual(phone.open(), ["strap", "other"]);
});

test("a phone without room for both lets the old one go first", async () => {
  phone.room = 1;
  await t.connect("belt", "strap2");
  assert.deepEqual(phone.log, ["connect strap2", "disconnect strap", "connect strap2"]);
  beat("strap2", 121);
  assert.deepEqual([t.status().hr, t.wanted.belt], [121, "strap2"]);
});

test("and takes it back if the new one still fails", async () => {
  phone.room = 1;
  phone.devices.strap2.chars = [];
  await assert.rejects(t.connect("belt", "strap2"), /Still using/);
  assert.deepEqual([phone.open(), t.wanted.belt], [["strap"], "strap"]);
  beat("strap", 133);
  assert.equal(t.status().hr, 133);
});

test("a full phone says so", async () => {
  phone.room = 1;
  await t.connect("power", "meter");
  assert.match(t.errors.power, /Too many Bluetooth connections/);
  assert.equal(t.status().hr, 130);
});
