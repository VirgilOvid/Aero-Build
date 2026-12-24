// Spin down and zero offset on Android. The cases mirror tests/test_calibration.py.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { calibrationPage } from "../mobile/ant-data.ts";
import { UsbAntRadio } from "../mobile/ant.ts";
import { NOT_OFFERED, SPIN_FAILED, ZERO_FAILED } from "../mobile/calibration.ts";
import { BIKE, CONTROL, FEATURE, METER_POINT, POWER, TRAINER_STATUS } from "../mobile/protocol.ts";
import { createService } from "../mobile/service.ts";
import { Trainer } from "../mobile/trainer.ts";
import { FakeAntStick } from "./fake-ant-stick.mjs";
import { FakePhone } from "./fake-phone.mjs";

const SPEEDS = [1, 0xb0, 4, 0x10, 0x0e]; // 12 to 36 km/h
let t, phone, service;

beforeEach(() => {
  phone = new FakePhone();
  phone.answers = { 0x13: SPEEDS };
  phone.answer = ([, op, ok]) => t.response(Uint8Array.of(128, op, ...(phone.answers[op] ?? [ok])));
  t = new Trainer(phone);
  for (const address of Object.keys(phone.devices)) t.listing[address] = { name: address };
  service = createService(t, {});
});

afterEach(() => t.calibration.stop());

const calibrate = (kind) => service.call("calibrate", { kind });
const link = (kind) => phone.link(kind === "trainer" ? "kickr" : "meter");
const connect = (kind, chars) => {
  const address = kind === "trainer" ? "kickr" : "meter";
  phone.devices[address].chars = chars;
  return t.connect(kind, address);
};
async function until(step) {
  for (let i = 0; t.calibration.state?.step !== step; i++) {
    assert(i < 300, `${step}, but ${JSON.stringify(t.calibration.state)}`);
    await new Promise((r) => setTimeout(r, 10));
  }
  return t.status().calibration;
}
const ended = async () => {
  while (t.calibration.active) await new Promise((r) => setTimeout(r, 5));
};
const TRAINER = [BIKE, CONTROL, FEATURE, TRAINER_STATUS];

test("a spin down follows the trainer", async () => {
  await connect("trainer", TRAINER);
  const { frames, listeners } = link("trainer");
  frames.length = 0;
  await calibrate("trainer");
  assert.deepEqual(await until("faster"), { kind: "trainer", step: "faster", target: 36 });
  const say = (...data) => listeners[TRAINER_STATUS](Uint8Array.from(data));
  say(0x14, 1);
  say(0x14, 4);
  await until("coast");
  say(0x14, 2);
  await until("done");
  await ended();
  assert.deepEqual(frames, [[0], [0x13, 1], [8, 1]]);
  assert.equal(t.owner, null);
  // Later messages belong to nothing.
  say(0x14, 3);
  assert.equal(t.status().calibration.step, "done");
  await calibrate("trainer");
  await until("faster");
});

test("it says when to stop pedaling if the trainer does not", async () => {
  await connect("trainer", TRAINER);
  await calibrate("trainer");
  await until("faster");
  t.samples.kph = [36.8, t.clock()];
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(t.calibration.state.step, "faster");
  t.samples.kph = [37.2, t.clock()];
  await until("coast");
});

test("a spin down that fails, or that the trainer does not offer", async () => {
  await connect("trainer", TRAINER);
  await calibrate("trainer");
  await until("faster");
  link("trainer").listeners[TRAINER_STATUS](Uint8Array.of(0x14, 3));
  assert.equal((await until("failed")).error, SPIN_FAILED);
  for (const [chars, answers, error] of [
    [[BIKE, CONTROL, FEATURE], { 0x13: SPEEDS }, NOT_OFFERED],
    [TRAINER, { 0x13: [2] }, NOT_OFFERED],
    [TRAINER, { 0: [5] }, "Another app controls the trainer."],
  ]) {
    await t.connect("trainer", "");
    phone.answers = answers;
    await connect("trainer", chars);
    await calibrate("trainer");
    assert.equal((await until("failed")).error, error);
  }
});

test("closing lets go of the trainer, and a lost one ends it", async () => {
  await connect("trainer", TRAINER);
  await calibrate("trainer");
  await until("faster");
  const { frames } = link("trainer");
  frames.length = 0;
  await service.call("calibrate");
  assert.deepEqual(frames, [[0x13, 2], [8, 1]]);
  assert.equal(t.status().calibration, null);
  await calibrate("trainer");
  await until("faster");
  link("trainer").drop();
  assert.match((await until("failed")).error, /Signal lost/);
});

test("zero offset", async () => {
  for (const [answer, step, values] of [
    [[1, 0xf4, 0xff], "done", { offset: -12 }],
    [[1, 0xff, 0xff], "done", { offset: null }],
    [[1], "done", { offset: null }],
    [[4], "failed", { error: ZERO_FAILED }],
    [[2], "failed", { error: NOT_OFFERED }],
  ]) {
    await t.connect("power", "");
    await connect("power", [POWER, METER_POINT]);
    const { frames, listeners } = link("power");
    await calibrate("power");
    while (!frames.length) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(frames, [[12]]);
    listeners[METER_POINT](Uint8Array.of(0x20, 12, ...answer));
    assert.deepEqual(await until(step), { kind: "power", step, ...values });
  }
  await t.connect("power", "");
  await connect("power", [POWER]);
  await calibrate("power");
  assert.equal((await until("failed")).error, NOT_OFFERED);
});

test("silence has a time limit", async () => {
  await connect("power", [POWER, METER_POINT]);
  t.calibration.limits.zero = 0.05;
  await calibrate("power");
  assert.match((await until("failed")).error, /No answer/);
});

test("never during a ride, and a ride goes first", async () => {
  await connect("trainer", TRAINER);
  const { frames } = link("trainer");
  t.owner = "rider";
  await assert.rejects(calibrate("trainer"), /Wait for pause/);
  t.owner = null;
  await calibrate("trainer");
  await until("faster");
  t.store("trainer", { watts: 180, rpm: 90, kph: 20 });
  // Pedaling for the spin down is not a start.
  await assert.rejects(t.control("rider", 180, { start: true, motion: "watts" }), /Finish the cal/);
  assert.equal(t.calibration.active, true);
  frames.length = 0;
  await t.control("rider", 180, { start: true });
  assert.equal(t.calibration.active, false);
  assert.deepEqual([t.owner, frames], ["rider", [[0x13, 2], [8, 1], [0], [7], [5, 180, 0]]]);
});

test("a sleeping strap does not block it", async () => {
  await connect("trainer", TRAINER);
  await t.connect("belt", "strap");
  phone.link("strap").drop();
  phone.asleep.add("strap");
  t.awake.add("strap");
  void t.maintain();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(t.setup.locked, true);
  await calibrate("trainer");
  await until("faster");
});

test("only what can be calibrated", async () => {
  await assert.rejects(calibrate("belt"), /Choose/);
  await assert.rejects(calibrate("power"), /Wake it/);
});

test("over ANT+", async () => {
  const stick = new FakeAntStick();
  t.ant = new UsbAntRadio(stick);
  const beat = setInterval(() => {
    stick.transmit(17, 1234, [25, 0, 88, 0, 0, 100, 0, 0x20]);
    stick.transmit(11, 22, [16, 0, 0xff, 90, 0, 0, 100, 0]);
  }, 50);
  const asked = async (count) => {
    while (stick.sent.length < count) await new Promise((r) => setTimeout(r, 5));
  };
  try {
    t.listing["ant:17:1234"] = { roles: ["trainer"] };
    t.listing["ant:11:22"] = { roles: ["power"] };
    await t.connect("trainer", "ant:17:1234");
    await t.connect("power", "ant:11:22");
    await until(undefined);
    while (!t.clients.trainer.isConnected || !t.clients.power.isConnected)
      await new Promise((r) => setTimeout(r, 5));
    stick.sent.length = 0;

    await calibrate("trainer");
    await asked(1);
    assert.deepEqual(stick.sent, [[1, 0x80, 0, 255, 255, 255, 255, 255]]);
    // 36 km/h in 0.001 m/s
    stick.transmit(17, 1234, [2, 0x80, 0x40, 90, 0x10, 0x27, 0x28, 0x23]);
    assert.equal((await until("faster")).target, 36);
    stick.transmit(17, 1234, [2, 0x80, 0x80, 90, 0x10, 0x27, 0x28, 0x23]);
    await until("coast");
    // Slower again, as it should be.
    stick.transmit(17, 1234, [2, 0x80, 0x40, 90, 0x10, 0x27, 0x28, 0x23]);
    stick.transmit(17, 1234, [1, 0x80, 0, 90, 0, 0, 0xd6, 0x24]);
    assert.deepEqual(await until("done"), { kind: "trainer", step: "done", target: 36, seconds: 9.4 });

    await calibrate("trainer");
    await asked(2);
    await service.call("calibrate");
    assert.deepEqual(stick.sent[2], calibrationPage("trainer", 0));

    await calibrate("power");
    await asked(4);
    assert.deepEqual(stick.sent[3], [1, 0xaa, 255, 255, 255, 255, 255, 255]);
    stick.transmit(11, 22, [1, 0x12, 0, 0, 0, 0, 0, 0]);
    stick.transmit(11, 22, [1, 0xac, 255, 255, 255, 255, 0xf4, 1]);
    assert.deepEqual(await until("done"), { kind: "power", step: "done", offset: 500 });
    assert.equal(t.clients.power.pages, null);
  } finally {
    clearInterval(beat);
    await t.ant.reset();
  }
});
