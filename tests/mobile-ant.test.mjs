// ANT+ on Android. The vectors come from ant.py and openant. The rest repeats
// the Python radio tests through a fake stick that speaks real frames.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { AntData, fec, manufacturer } from "../mobile/ant-data.ts";
import { Frames } from "../mobile/ant-stick.ts";
import { UsbAntRadio } from "../mobile/ant.ts";
import { SETUP_WINDOW, Trainer } from "../mobile/trainer.ts";
import { FakeAntStick, ant } from "./fake-ant-stick.mjs";

const vectors = JSON.parse(readFileSync(new URL("./vectors/ant.json", import.meta.url)));
const bytes = (hex) => Uint8Array.from(Buffer.from(hex, "hex"));
const hex = (data) => Buffer.from(data).toString("hex");

describe("same as ant.py", () => {
  test("sensor pages, with rollovers, gaps and wheel sizes", () => {
    const seen = new Set();
    for (const [type, wheel, steps] of vectors.pages) {
      const data = new AntData(type);
      for (const [packet, now, values] of steps) {
        assert.deepEqual(data.parse(bytes(packet), wheel, now), values, `${type} ${now}`);
        for (const [k, v] of Object.entries(values)) seen.add(`${type} ${k} ${v > 0}`);
      }
    }
    for (const want of ["17 watts", "17 rpm", "17 kph", "17 hr", "11 watts", "11 rpm", "120 hr"])
      assert(seen.has(`${want} true`), want);
    for (const want of ["121 rpm", "121 kph", "122 rpm", "123 kph"])
      assert(seen.has(`${want} true`) && seen.has(`${want} false`), want);
  });

  test("control pages and refused targets", () => {
    for (const [mode, value, expected] of vectors.targets)
      if (expected === null) assert.throws(() => fec(mode, value), /Unsupported/, `${mode} ${value}`);
      else assert.equal(hex(fec(mode, value)), expected, `${mode} ${value}`);
  });

  test("makers", () => {
    for (let code = 0; code < 6000; code++)
      assert.equal(manufacturer(code), vectors.makers[code] ?? "");
  });
});

describe("messages in a byte stream", () => {
  const messages = [
    [0x4e, [3, 1, 2, 3, 4, 5, 6, 7, 8]],
    [0x4e, [0xa4, 0xa4, 0xa4, 9, 0x4e, 0xa4, 1, 0x40, 0]],
    [0x40, [0, 1, 5]],
    [0x6f, [0]],
  ];
  const stream = messages.flatMap(([id, data]) => ant(id, ...data));
  const read = (...chunks) => {
    const frames = new Frames();
    return chunks.flatMap((c) => frames.push(Uint8Array.from(c)).map(([id, d]) => [id, [...d]]));
  };

  test("reads can end anywhere", () => {
    for (let i = 0; i <= stream.length; i++)
      for (let j = i; j <= stream.length; j++)
        assert.deepEqual(read(stream.slice(0, i), stream.slice(i, j), stream.slice(j)), messages);
    assert.deepEqual(read(...stream.map((b) => [b])), messages);
  });

  test("damaged bytes cost at most the message they hit", () => {
    const good = messages[0];
    const frame = ant(good[0], ...good[1]);
    for (let i = 0; i < frame.length; i++)
      for (const value of [0, 0xa4, 0xff, frame[i] ^ 16]) {
        const damaged = [...frame];
        damaged[i] = value;
        // Enough intact messages to end the longest message a wrong length can claim.
        const got = read(damaged, ...Array(8).fill(frame));
        assert(got.length >= 3, `byte ${i} = ${value}: ${got.length}`);
        for (const message of got) assert.deepEqual(message, good);
      }
    assert.deepEqual(read([0, 0xa4, 0, 0xa4, 0, 0xa4], stream), messages);
    // The end of a message from before the stick was opened.
    assert.deepEqual(read(frame.slice(5), stream), messages);
  });
});

let now, stick, radio, t;
const flush = () => new Promise((resolve) => setImmediate(resolve));
/** Let time pass in small steps. `each` runs four times a second. */
async function wait(seconds, each) {
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    if (each && i % 5 === 0) each();
    now += 0.05;
    mock.timers.tick(50);
    await flush();
  }
}
/** Let time pass until the work is done. */
async function finish(work, each) {
  let done = false;
  const mark = () => (done = true);
  work.then(mark, mark);
  await flush();
  for (let i = 0; !done; i++) {
    assert(i < 1000, "still busy after 50 s");
    if (each && i % 5 === 0) each();
    await wait(0.05);
  }
  return work;
}
function setup(options) {
  now = 1000;
  stick = new FakeAntStick(options);
  radio = new UsbAntRadio(stick, () => now);
  t = new Trainer({}, () => now);
  t.ant = radio;
}
const u16 = (v) => [v & 255, v >> 8];
const trainerPage = (watts, rpm = 88) => [25, 0, rpm, 0, 0, ...u16(watts), 0x20];
const meterPage = (watts, rpm = 90) => [16, 0, 0xff, rpm, 0, 0, ...u16(watts)];
const strapPage = (hr) => [4, 0, 0, 0, 0, 0, 0, hr];
const FLYWHEEL = 1234;
/** A trainer that rides at its ERG target, a meter and a strap. */
function gym({ watts = 100, meter = 0 } = {}) {
  const state = { watts, asleep: false };
  stick.onpage = (page) => {
    if (page[0] === 49) state.watts = (page[6] | (page[7] << 8)) / 4;
  };
  state.beat = () => {
    if (state.asleep) return;
    stick.transmit(17, FLYWHEEL, trainerPage(state.watts));
    stick.transmit(11, 22, meterPage(state.watts + meter));
    stick.transmit(120, 300, strapPage(131));
  };
  return state;
}
async function connect(...roles) {
  const all = { trainer: "ant:17:1234", power: "ant:11:22", belt: "ant:120:300" };
  const beat = gym().beat;
  await finish(t.scan("ant"), beat);
  for (const role of roles) await finish(t.connect(role, all[role]));
  await wait(0.5, beat);
}
const pages = () => stick.sent.map((page) => hex(page));
const erg = (watts) => hex(fec("erg", watts));
const release = hex(fec("resistance", 0));

beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

describe("the stick", () => {
  test("a session writes the same bytes as openant", async () => {
    for (const { options, rows, written } of vectors.sessions) {
      setup({ lowPriority: Boolean(options & 32) });
      const scan = radio.discover();
      const found = await finish(scan, () => {
        stick.transmit(17, 1234, [25, 1, 90, 0, 0, 200, 0, 32]);
        stick.transmit(17, 1234, [80, 255, 255, 1, 86, 0, 1, 0]);
        stick.transmit(120, 65535, strapPage(120));
        stick.transmit(11, 22, [80, 255, 255, 1, 7, 1, 1, 0]);
        stick.transmit(121, 9, [80, 0, 1, 0, 32, 0, 1, 0]);
        stick.transmit(99, 5, [80, 0, 1, 0, 32, 0, 1, 0]);
      });
      assert.deepEqual(found, rows);
      const add = (kind, address) =>
        finish(radio.subscribe(kind, address, () => 2.105, () => {}, true));
      const trainer = await add("trainer", "ant:17:1234");
      const belt = await add("belt", "ant:120:65535");
      await add("power", "ant:11:22");
      await add("combined", "ant:121:9");
      await add("cadence", "ant:122:300");
      await add("speed", "ant:123:301");
      trainer.last = now;
      await finish(trainer.requestPage(54));
      await finish(trainer.send("erg", 250));
      await finish(trainer.send("grade", -1.5));
      await finish(trainer.send("resistance", 0));
      await finish(belt.disconnect());
      await add("belt", "ant:120:77");
      assert.deepEqual(stick.written, written);
    }
  });

  test("scan and tracking channels never trade assignments", async () => {
    setup();
    const slots = [];
    for (let i = 0; i < 3; i++) {
      await finish(radio.discover());
      const link = await finish(radio.subscribe("trainer", "ant:17:123", () => 2, () => {}, true));
      slots.push(link.channel.id);
      await finish(link.disconnect());
    }
    assert.deepEqual(slots, [1, 1, 1]);
    assert.deepEqual([...stick.channels.values()].map((c) => [c.type, c.ext]), [[0x40, 1], [0, 0]]);
  });

  test("no more channels than the stick reports", async () => {
    setup({ channels: 3 });
    await finish(radio.discover());
    const add = (kind, address) =>
      finish(radio.subscribe(kind, address, () => 2, () => {}, true));
    const belt = await add("belt", "ant:120:1");
    await add("power", "ant:11:2");
    await assert.rejects(add("powerB", "ant:11:3"), /has 3 channels and all are in use/);
    await finish(belt.disconnect());
    await add("powerB", "ant:11:3");
    assert.deepEqual(Object.keys(radio.links), ["power", "powerB"]);
    // A scan still has its own channel.
    await finish(radio.discover());
  });

  test("no stick, and permission refused, then given", async () => {
    setup({ allowed: false });
    stick.plugged = 0;
    await flush();
    await radio.detect();
    assert.equal(t.status().ant, false);
    await assert.rejects(finish(t.scan("ant")), /Plug in a USB ANT\+ stick with a USB OTG adapter/);
    stick.plug(1);
    await flush();
    assert.equal(t.status().ant, true);
    stick.answer = false;
    await assert.rejects(finish(t.scan("ant")), /needs permission/);
    assert.deepEqual([stick.asked, stick.written], [1, []]);
    stick.answer = true;
    assert.deepEqual(await finish(t.scan("ant")), {});
    assert.equal(stick.asked, 2);
  });

  test("a silent stick is restarted once, then reported", async () => {
    setup();
    stick.mute.add(0x46);
    await assert.rejects(finish(radio.discover()), /isn't answering/);
    assert.equal(stick.written.filter((m) => m === "a4014a00ef").length, 2);
    assert.equal(stick.isOpen, false);
    stick.mute.clear();
    await finish(radio.discover());
  });

  test("an unused stick is closed after 20 minutes, a used one is not", async () => {
    setup();
    await connect("belt");
    now += SETUP_WINDOW;
    await finish(t.maintain());
    assert.equal(stick.isOpen, true);
    await finish(t.connect("belt", ""));
    now += SETUP_WINDOW - 1;
    await finish(t.maintain());
    assert.equal(stick.isOpen, true);
    now += 1;
    await finish(t.maintain());
    assert.equal(stick.isOpen, false);
    assert.equal(t.status().ant, true);
  });
});

describe("control pages", () => {
  let link;
  beforeEach(async () => {
    setup();
    await connect("trainer");
    link = t.clients.trainer;
    stick.written = [];
  });

  test("only a definitively lost frame is retried, once", async () => {
    await finish(link.send("erg", 50));
    assert.equal(stick.written.length, 1);
    stick.reply = ["fail", "ok"];
    await finish(link.send("erg", 60));
    assert.deepEqual(pages(), [erg(50), erg(60)]);
    assert.equal(stick.written.length, 3);
    stick.reply = ["fail", "fail"];
    await assert.rejects(finish(link.send("erg", 70)), /Lost the trainer/);
    assert.equal(stick.written.length, 5);
    for (const [reply, error] of [["silent", /timed out/], ["refuse", /refused/]]) {
      stick.written = [];
      stick.reply = [reply];
      const start = now;
      await assert.rejects(finish(link.send("erg", 80)), error);
      assert.equal(stick.written.length, 1);
      assert(now - start < 2.2);
    }
  });

  test("the result of an earlier page never confirms a refused one", async () => {
    stick.reply = ["silent", "refuse"];
    await assert.rejects(finish(link.send("erg", 80)), /timed out/);
    const release = link.send("resistance", 0);
    await flush();
    stick.say(ant(0x40, 1, 1, 5));
    await assert.rejects(finish(release), /refused/);
  });

  test("results of other channels don't count", async () => {
    stick.reply = ["silent"];
    const sending = link.send("erg", 80);
    await flush();
    stick.say(ant(0x40, 2, 1, 5));
    stick.say(ant(0x40, 1, 1, 3));
    await assert.rejects(finish(sending), /timed out/);
  });

  test("a scan channel or another role can't send", async () => {
    await finish(t.connect("belt", "ant:120:300"));
    await assert.rejects(finish(t.clients.belt.send("erg", 100)), /No FE-C/);
    await assert.rejects(finish(link.requestPage(1)), /Unavailable/);
    assert.throws(() => fec("erg", 99999), /Unsupported/);
  });
});

describe("through the trainer service", () => {
  test("scan, names, routing, disconnect and wrong roles", async () => {
    setup();
    const { beat } = gym();
    t.listing.kickr = { name: "KICKR", roles: ["trainer"] };
    const rows = await finish(t.scan("ant"), () => {
      beat();
      stick.transmit(17, FLYWHEEL, [80, 255, 255, 1, 86, 0, 1, 0]);
    });
    assert.equal(rows["ant:17:1234"].name, "Elite • FE-C trainer 1234");
    assert("kickr" in t.listing, "an ANT+ scan keeps the Bluetooth results");
    await assert.rejects(t.connect("power", "ant:17:1234"), /compatible ANT\+/);
    await assert.rejects(t.connect("power", "ant:11:99"), /compatible ANT\+/);
    await finish(t.connect("trainer", "ant:17:1234"));
    await finish(t.connect("power", "ant:11:22"));
    assert.deepEqual(t.status().devices, {});
    assert.equal(t.status().waiting.trainer, SETUP_WINDOW);
    await wait(1, beat);
    await finish(t.maintain());
    const s = t.status();
    assert.deepEqual(s.devices, { trainer: "Elite • FE-C trainer 1234", power: "Power 22" });
    assert.deepEqual([s.watts, s.rpm, s.waiting, s.errors], [100, 90, {}, {}]);
    stick.transmit(11, 22, [80, 255, 255, 1, 7, 1, 1, 0]);
    assert.equal(t.status().devices.power, "Favero Electronics • Power 22");
    // A sensor that shares the channel but isn't the assigned one.
    stick.say(ant(0x4e, 2, ...meterPage(999), 0x80, 23, 0, 11, 5));
    assert.equal(t.status().raw.power.watts, 100);
    await finish(t.connect("power", ""));
    stick.transmit(11, 22, meterPage(777));
    assert.equal(t.samples["power.watts"], undefined);
    await assert.rejects(finish(radio.subscribe("powerC", "ant:17:1", () => 2, () => {}, true)), /matching/);
  });

  test("two meters keep separate channels", async () => {
    setup();
    const beat = () => {
      stick.transmit(11, 11, meterPage(161, 81));
      stick.transmit(11, 22, meterPage(172, 92));
    };
    await finish(t.scan("ant"), beat);
    await finish(t.connect("power", "ant:11:11"));
    await finish(t.connect("powerB", "ant:11:22"));
    await wait(0.5, beat);
    t.configure({ mode: "free", watts: "powerB", rpm: "power" });
    let s = t.status();
    assert.deepEqual([s.watts, s.rpm, s.raw.power.watts], [172, 81, 161]);
    await finish(t.connect("power", ""));
    s = t.status();
    assert.deepEqual([s.watts, s.rpm], [172, undefined]);
  });

  test("swapping sensors never uses up the channels of the stick", async () => {
    setup();
    const beat = () => {
      stick.transmit(17, 1, trainerPage(100));
      stick.transmit(17, 2, trainerPage(200));
    };
    await finish(t.scan("ant"), beat);
    for (let i = 0; i < 10; i++) {
      await finish(t.connect("trainer", `ant:17:${1 + (i % 2)}`), beat);
      await wait(0.5, beat);
      assert.equal(t.status().watts, i % 2 ? 200 : 100);
    }
    const open = [...stick.channels.values()].filter((c) => c.state === "open");
    assert.deepEqual([open.length, stick.channels.size], [1, 2]);
  });

  test("speed and cadence use the wheel size that is set", async () => {
    setup();
    let turns = 0;
    const beat = () => {
      turns++;
      stick.transmit(123, 5, [0, 0, 0, 0, ...u16((turns * 1024) & 65535), ...u16(turns)]);
      stick.transmit(122, 6, [0, 0, 0, 0, ...u16((turns * 1024) & 65535), ...u16(turns)]);
    };
    await finish(t.scan("ant"), beat);
    await finish(t.connect("speed", "ant:123:5"));
    await finish(t.connect("cadence", "ant:122:6"));
    await wait(1, beat);
    assert.deepEqual([t.status().kph, t.status().rpm], [7.6, 60]);
    t.configure({ wheel: 1000 });
    await wait(1, beat);
    assert.equal(t.status().kph, 3.6);
    // The same page again and again: the wheel stands still.
    await wait(4, () => (turns--, beat()));
    assert.deepEqual([t.status().kph, t.status().rpm], [0, 0]);
  });

  test("a ride: start, repeat, pause, restart, lost signal", async () => {
    setup();
    await connect("trainer");
    const { beat } = gym();
    stick.sent = [];
    const guard = [];
    t.guard = { hold: (address, bytes) => guard.push([address, [...bytes]]), letGo: () => guard.push(null) };
    const control = (watts, options) => finish(t.control("rider", watts, options), beat);
    await assert.rejects(control(50), /Press Play/);
    assert.deepEqual(pages(), []);
    await control(50, { start: true });
    // The native guard gets the same bytes that a pause sends.
const { address, channel } = t.clients.trainer;
    const message = [...ant(0x4f, channel.id, ...fec("resistance", 0))];
    assert.deepEqual(guard, [[address, message]]);
    await control(50);
    await wait(2, beat);
    await control(50);
    await control(null);
    assert("trainer" in t.status().devices);
    await assert.rejects(control(50), /Press Play/);
    await control(60, { start: true });
    const link = t.clients.trainer;
    await wait(4.2);
    await assert.rejects(finish(t.control("rider", 60)), /heartbeat expired/);
    assert.equal(t.owner, null);
    assert.deepEqual(pages(), [erg(50), erg(50), release, erg(60), release]);
    assert.equal(t.clients.trainer, link);
  });

  test("grade, resistance and unsupported modes", async () => {
    setup();
    await connect("trainer");
    const { beat } = gym();
    stick.sent = [];
    for (const [mode, level] of [["grade", -1.5], ["resistance", 12.5]]) {
      t.configure({ mode, level });
      await finish(t.control("rider", 200, { start: true }), beat);
      await finish(t.control("rider", null), beat);
    }
    assert.deepEqual(pages(), [hex(fec("grade", -1.5)), release, hex(fec("resistance", 12.5)), release]);
    stick.sent = [];
    stick.transmit(17, FLYWHEEL, [54, 0, 0, 0, 0, 0, 0, 2]);
    assert.deepEqual(t.status().features, { resistance: false, erg: true, grade: false });
    await assert.rejects(finish(t.control("rider", 200, { start: true })), /Unsupported trainer mode/);
    assert.deepEqual(pages(), []);
  });

  test("the watchdog releases the trainer and nothing takes it back", async () => {
    setup();
    await connect("trainer");
    const { beat } = gym();
    stick.sent = [];
    await finish(t.control("ride", 200, { start: true }), beat);
    await wait(3.5, beat);
    await finish(t.watchdog(), beat);
    assert.equal(t.status().owner, true);
    await wait(0.6, beat);
    await finish(t.watchdog(), beat);
    assert.deepEqual([t.owner, pages()], [null, [erg(200), release]]);
    await assert.rejects(finish(t.control("ride", 200)), /Press Play/);
    await wait(5, beat);
    assert.equal(stick.sent.length, 2);
  });

  test("an unconfirmed release is reported and retried by nothing", async () => {
    setup();
    await connect("trainer");
    const { beat } = gym();
    await finish(t.control("ride", 200, { start: true }), beat);
    stick.reply = ["silent"];
    await assert.rejects(finish(t.control("ride", null), beat), /timed out/);
    assert.match(t.status().alert, /Release not confirmed/);
    assert.equal(t.owner, null);
    await finish(t.control("ride", 210, { start: true }), beat);
    assert.equal(t.status().releaseUnconfirmed, false);
  });

  test("a stick pulled out mid-ride pauses, and comes back without control", async () => {
    setup();
    await connect("trainer", "belt");
    const { beat } = gym();
    stick.sent = [];
    await finish(t.control("ride", 80, { start: true }), beat);
    const old = t.clients.trainer;
    const started = now;
    stick.unplug();
    await assert.rejects(finish(t.control("ride", 80)), /No signal|signal missing/);
    assert(now - started < 0.2, "a missing stick is known at once");
    assert.deepEqual([t.owner, t.status().ant], [null, false]);
    assert.match(t.status().alert, /Release not confirmed/);

    // Plugged in again before the old session was closed.
    stick.plug(2, true);
    await flush();
    assert.equal(radio.present, false, "the old session must stay offline");
    await assert.rejects(finish(old.send("erg", 80)), /No FE-C/);
    await finish(t.maintain());
    assert.equal(radio.present, true);
    assert.notEqual(t.clients.trainer, old);
    assert.equal(t.status().watts, undefined);
    await wait(1, beat);
    assert.deepEqual([t.status().watts, t.status().hr], [80, 131]);
    assert.match(t.status().alert, /Release not confirmed/);
    await assert.rejects(finish(t.control("ride", 80)), /Press Play/);
    assert.deepEqual(pages(), [erg(80)]);
    await finish(t.control("ride", 80, { start: true }), beat);
    assert.equal(t.status().releaseUnconfirmed, false);
  });

  test("a new USB address alone shows that the old session is gone", async () => {
    setup();
    await connect("trainer");
    const old = t.clients.trainer;
    // The reader hasn't noticed yet.
    stick.lost = () => {};
    stick.unplug();
    stick.plug(2, true);
    await flush();
    assert.equal(old.isConnected, false);
    await assert.rejects(finish(old.send("erg", 80)), /No FE-C/);
    await finish(t.maintain());
    await wait(0.5, gym().beat);
    assert.equal(t.clients.trainer.isConnected, true);
  });

  test("a stick pulled out while a page is on its way fails at once", async () => {
    setup();
    await connect("trainer");
    const { beat } = gym();
    stick.reply = ["silent"];
    const start = t.control("ride", 80, { start: true });
    await wait(0.2, beat);
    const at = now;
    stick.unplug();
    await assert.rejects(finish(start), /unplugged/);
    assert(now - at < 0.2);
    assert.equal(t.status().releaseUnconfirmed, true);
  });

  test("a stick without permission after it comes back asks only on a scan", async () => {
    setup();
    await connect("belt");
    const { beat } = gym();
    stick.unplug();
    await finish(t.maintain());
    stick.plug(2, false);
    await flush();
    await finish(t.maintain());
    assert.equal(stick.asked, 0);
    assert.match(t.status().errors.belt, /Tap Scan ANT\+/);
    // Android's own "Open Aero?" question also gives access.
    stick.allowed = true;
    stick.changed();
    await finish(t.maintain());
    await wait(0.5, beat);
    assert.deepEqual([t.status().hr, t.status().errors], [131, {}]);
    assert.equal(stick.asked, 0);
  });

  test("a stick unplugged during a scan", async () => {
    setup();
    const scan = t.scan("ant");
    await wait(3);
    stick.unplug();
    await assert.rejects(finish(scan), /unplugged/);
    stick.plug(2);
    assert.deepEqual(await finish(t.scan("ant"), gym().beat).then((r) => Object.keys(r).length), 3);
  });

  test("a sleeping sensor keeps its channel for 20 minutes", async () => {
    setup();
    await connect("trainer");
    const { beat } = gym();
    const link = t.clients.trainer;
    await finish(t.maintain());
    await wait(7);
    assert.deepEqual(t.status().devices, {});
    await finish(t.maintain());
    now += SETUP_WINDOW - 1;
    await finish(t.maintain());
    assert.equal(t.status().waiting.trainer, 1);
    await wait(0.5, beat);
    await finish(t.maintain());
    assert.deepEqual(t.status().waiting, {});
    assert.equal(t.clients.trainer, link);
    now += 7;
    await finish(t.maintain());
    now += SETUP_WINDOW;
    await finish(t.maintain());
    assert.match(t.errors.trainer, /20 minutes/);
    assert.equal(stick.channels.get(1).state, "assigned");
    // It is remembered, but only a scan that hears it opens a channel again.
    await finish(t.maintain(), beat);
    assert.deepEqual([t.wanted, t.clients], [{ trainer: "ant:17:1234" }, {}]);
    await finish(t.scan("ant"), beat);
    await finish(t.maintain(), beat);
    await wait(0.5, beat);
    assert("trainer" in t.status().devices);
  });

  test("a remembered sensor connects once the stick is there, however late", async () => {
    setup();
    stick.unplug();
    const { beat } = gym();
    t.wanted.trainer = "ant:17:1234";
    t.listing["ant:17:1234"] = { name: "Trainer", roles: ["trainer"], source: "Remembered" };
    await finish(t.maintain());
    now += 2 * SETUP_WINDOW;
    await finish(t.maintain());
    stick.plug(2, true);
    await flush();
    await finish(t.maintain(), beat);
    await wait(0.5, beat);
    await finish(t.maintain(), beat);
    assert("trainer" in t.status().devices);
    assert.deepEqual(t.status().waiting, {});
  });

  test("capabilities are asked once, and no answer changes nothing", async () => {
    setup();
    await connect("trainer");
    const { beat } = gym();
    stick.sent = [];
    stick.reply = ["silent"];
    for (let i = 0; i < 3; i++) await finish(t.maintain(), beat);
    assert.equal(stick.written.filter((m) => m.startsWith("a4094f0146")).length, 1);
    assert.deepEqual([t.errors, t.features], [{}, {}]);
    await finish(t.control("ride", 80, { start: true }), beat);
    assert.equal(t.status().owner, true);
    await finish(t.control("ride", null), beat);
    assert.deepEqual(pages(), [erg(80), release]);
  });

  test("PowerMatch with an ANT+ trainer and meter", async () => {
    setup();
    await connect("trainer", "power");
    const room = gym({ watts: 200, meter: -12 });
    t.configure({ mode: "match", watts: "power" });
    await wait(1, room.beat);
    stick.sent = [];
    await finish(t.control("ride", 200, { start: true }), room.beat);
    for (let i = 0; i < 90; i++) {
      await wait(1, room.beat);
      await finish(t.control("ride", 200), room.beat);
    }
    // The meter reads 12 W less, so the trainer has to do more.
    assert(t.target >= 208 && t.target <= 213, `target ${t.target}`);
    assert.equal(t.status().raw.power.watts, Math.round(t.target) - 12);
    assert.equal(pages().at(-1), erg(t.target));
    const learned = t.match;
    await finish(t.control("ride", null), room.beat);
    // The same devices on a new channel keep what was learned.
    stick.unplug();
    stick.plug(2, true);
    await flush();
    await finish(t.maintain());
    await wait(1, room.beat);
    assert.equal(t.match, learned);
    room.asleep = true;
    await wait(4.2);
    await assert.rejects(finish(t.control("ride", 200, { start: true })), /No signal/);
    assert.equal(t.owner, null);
  });
});
