// Zwift controllers and gamepads on Android. tests/input_vectors.py wrote the
// vectors with the desktop's code, the other cases follow test_inputs_htpc.py.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, mock, test } from "node:test";
import { Finder } from "../mobile/finder.ts";
import { watchGamepads } from "../mobile/gamepads.ts";
import {
  Controllers,
  clickButtons,
  connectPlay,
  playButtons,
  rideButtons,
  stickDirections,
} from "../mobile/inputs.ts";
import { createPads } from "../mobile/pads.ts";
import { Trainer } from "../mobile/trainer.ts";

const vectors = JSON.parse(readFileSync(new URL("./vectors/inputs.json", import.meta.url)));
const hex = (s) => Uint8Array.from(Buffer.from(s, "hex"));
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A link whose far end plays a stored session. */
function controller({ service, characteristics, replies, writes }) {
  const listeners = [];
  const properties = { write: "write", "write-without-response": "writeWithoutResponse" };
  return {
    address: "zwift",
    isConnected: true,
    listeners,
    written: [],
    services: [
      {
        uuid: service,
        characteristics: characteristics.map(([uuid, props]) => ({
          uuid,
          properties: Object.fromEntries(props.map((p) => [properties[p] ?? p, true])),
        })),
      },
    ],
    async notify(uuid, listener) {
      listeners.push([uuid, listener]);
    },
    async write(uuid, data, response) {
      this.written.push([uuid, Buffer.from(data).toString("hex"), response]);
      const reply = replies[this.written.length - 1];
      for (const packet of reply) listeners.at(-1)[1](hex(packet));
      // Python waited for the answer too.
      if (this.written.length < writes.length || !reply.length)
        setImmediate(() => mock.timers.tick(3600));
    },
  };
}

async function play(session) {
  const { subtle } = crypto;
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const keys = {
    privateKey: await subtle.importKey("pkcs8", hex(session.private), curve, false, ["deriveBits"]),
    publicKey: await subtle.importKey("raw", hex(session.public), curve, true, []),
  };
  const generate = mock.method(subtle, "generateKey", async () => keys);
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const link = controller(session);
    const pads = new Controllers();
    const reports = [];
    pads.report = ({ id, name, buttons }) => reports.push([id, name, buttons]);
    let refused = null;
    const setup = connectPlay(link, session.kind, pads, session.zwiftKind).catch((e) => {
      refused = { Refusal: "ValueError" }[e.name] ?? e.name;
    });
    await setup;
    for (const packet of session.sent) link.listeners[0][1](hex(packet));
    const limit = performance.now() + 10_000;
    while (reports.length < session.reports.length && performance.now() < limit) await settle();
    for (let i = 0; i < 20; i++) await settle();
    return { link, pads, reports, refused };
  } finally {
    generate.mock.restore();
    mock.timers.reset();
  }
}

describe("as inputs.py", () => {
  test("button messages", () => {
    const decode = { 0x23: rideButtons, 0x07: playButtons, 0x37: clickButtons };
    for (const [kind, data, expected] of vectors.decode) {
      let buttons = null;
      try {
        buttons = decode[kind](hex(data));
      } catch {}
      assert.deepEqual(buttons, expected, kind + " " + data);
    }
  });

  test("stick directions", () => {
    for (const [x, y, expected] of vectors.sticks)
      assert.deepEqual(stickDirections(x, y).sort(), expected, x + "," + y);
  });

  test("whole connections, with and without encryption", async () => {
    for (const [i, session] of vectors.sessions.entries()) {
      const { link, pads, reports, refused } = await play(session);
      const name = `session ${i}`;
      assert.deepEqual(link.listeners.map(([uuid]) => uuid), session.listeners, name);
      assert.deepEqual(link.written, session.writes, name);
      assert.deepEqual(reports, session.reports, name);
      assert.equal(refused, session.refused, name);
      assert.equal(pads.error, session.error, name);
    }
  });

  test("a message that was still being decrypted doesn't outlive its connection", async () => {
    const session = vectors.sessions[0];
    const { link, pads } = await play({ ...session, sent: [], reports: [] });
    link.isConnected = false;
    pads.update(session.kind, null, []);
    const { states } = pads;
    for (const packet of session.sent) link.listeners[0][1](hex(packet));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual([pads.names, states[session.kind], pads.error], [{}, [], ""]);
  });

  test("scan results", async () => {
    const { adverts, rows } = vectors.scan;
    const found = adverts.map((a) => ({
      ...a,
      manufacturer: Object.fromEntries(
        Object.entries(a.manufacturer).map(([company, data]) => [company, hex(data)]),
      ),
    }));
    const radio = { listen() {}, connected: async () => [] };
    const finder = new Finder(new Trainer(radio), {
      storage: { getItem: () => null },
      ready: async () => true,
      screen: () => true,
      ride: () => false,
    });
    await finder.scan(true);
    found.forEach((advert) => radio.heard(advert));
    assert.deepEqual(finder.status().found, rows);
  });

  test("which controllers are linked", async () => {
    for (const [listing, wanted, asleep, calls, linked] of vectors.link) {
      const t = new Trainer({});
      const made = [];
      Object.assign(t, { listing, wanted });
      t.connect = async (role, address) => {
        made.push([role, address]);
        t.wanted[role] = address;
        t.clients[role] = { isConnected: address !== asleep };
      };
      assert.deepEqual(await t.linkZwift().catch((e) => e.message), linked);
      assert.deepEqual(made, calls);
    }
  });
});

describe("buttons on the screens", () => {
  function setup(stored) {
    const kept = { "aero:controls": stored };
    const page = { visible: true };
    const pads = createPads(
      { getItem: (key) => kept[key] ?? null, setItem: (key, value) => (kept[key] = value) },
      () => page.visible,
    );
    const events = [];
    pads.listen((event) => event.type !== "button" && events.push(event));
    const press = (key) => {
      events.length = 0;
      pads.update({ id: "pad", name: "Pad", buttons: [key] });
      pads.update({ id: "pad", name: "Pad", buttons: [] });
      return events.map((e) => e.action ?? e.key);
    };
    return { pads, page, kept, events, press };
  }

  test("menus use the physical buttons, a ride its own layout", () => {
    const { pads, press, events } = setup();
    assert.deepEqual(press("a"), ["a"]);
    assert.deepEqual(events, [{ type: "navigate", key: "a", quick: false }]);
    pads.ride(true, false);
    assert.deepEqual(press("a"), ["playPause"]);
    assert.deepEqual(events, [{ type: "ride", action: "playPause" }]);
    assert.deepEqual([press("lb"), press("rb"), press("menu")], [["less"], ["more"], ["pause"]]);
    pads.ride(true, true);
    assert.deepEqual(press("a"), ["a"]);
    assert.equal(events[0].quick, true);
  });

  test("shifters act at once, also together", () => {
    const { pads, events } = setup();
    pads.ride(true, false);
    pads.update({ id: "pad", name: "Pad", buttons: ["lb"] });
    assert.deepEqual(events.map((e) => e.action), ["less"]);
    pads.update({ id: "pad", name: "Pad", buttons: ["lb", "rb"] });
    assert.deepEqual(events.map((e) => e.action), ["less", "more"]);
  });

  test("a hidden app can be paused but never started", () => {
    const { pads, page, press } = setup();
    page.visible = false;
    assert.deepEqual(press("a"), [], "nothing is selected in a menu");
    pads.ride(true, false);
    assert.deepEqual(press("a"), ["pause"]);
    pads.ride(true, true);
    assert.deepEqual(press("a"), [], "nor Resume in Quick settings");
  });

  test("the layout is saved, and a switch action does nothing", () => {
    const { pads, kept, press } = setup("not json");
    pads.ride(true, false);
    pads.configure({ workoutMap: { ...pads.controls().workoutMap, a: "right", b: "switch", x: "zap" } });
    assert.deepEqual([press("a"), press("b"), press("x")], [["right"], [], ["left"]]);
    assert.equal(setup(kept["aero:controls"]).pads.controls().workoutMap.a, "right");
  });
});

test("gamepads through the browser", () => {
  const listeners = {};
  const pads = [null, null];
  const page = { visible: true };
  const button = (pressed) => ({ pressed });
  mock.timers.enable({ apis: ["setInterval"] });
  globalThis.window = { addEventListener: (type, fn) => (listeners[type] = fn) };
  const getGamepads = navigator.getGamepads;
  navigator.getGamepads = () => pads;
  try {
    const controllers = new Controllers();
    watchGamepads(controllers, () => page.visible);
    const pad = {
      index: 1,
      id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)",
      buttons: Array.from({ length: 17 }, () => button(false)),
      axes: [0, 0, 0, 0],
    };
    pads[1] = pad;
    listeners.gamepadconnected({ gamepad: pad });
    mock.timers.tick(20);
    assert.deepEqual(controllers.names, { pad1: "Xbox Wireless Controller" });
    const held = (...on) => {
      pad.buttons = pad.buttons.map((_, i) => button(on.includes(i)));
      mock.timers.tick(20);
      return controllers.states.pad1;
    };
    const expected = ["a", "b", "x", "y", "lb", "rb", , , "back", "menu", , , "up", "down", "left", "right"];
    for (let i = 0; i < 17; i++) assert.deepEqual(held(i), expected[i] ? [expected[i]] : [], "button " + i);
    pad.axes = [0.9, -1, 0, 0];
    assert.deepEqual(held(), ["right", "up"]);
    page.visible = false;
    assert.deepEqual(held(0), [], "released while the app is hidden");
    page.visible = true;
    pads[1] = null;
    listeners.gamepaddisconnected({ gamepad: pad });
    assert.deepEqual([controllers.names, controllers.states.pad1], [{}, []]);
  } finally {
    mock.timers.reset();
    delete globalThis.window;
    navigator.getGamepads = getGamepads;
  }
});
