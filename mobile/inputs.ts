// Zwift Play, Ride and Click over Bluetooth, ported from inputs.py, and what a
// scan says about them, from trainer.py. Ordinary gamepads are in gamepads.ts.
import type { ButtonPacket } from "../shared/controls.ts";
import { within } from "./async.ts";
import { Refusal } from "./errors.ts";
import type { Advert, Link } from "./trainer.ts";

const ZAP_SUFFIX = "-19ca-4651-86e5-fa29dcdd09d1";
export const ZAP = "00000001" + ZAP_SUFFIX;
/** Zwift Ride firmware since January 2025. */
export const ZWIFT_RIDE_SERVICE = "0000fc82-0000-1000-8000-00805f9b34fb";
export const ZWIFT_ASYNC = "00000002" + ZAP_SUFFIX;
export const ZWIFT_SYNC_RX = "00000003" + ZAP_SUFFIX;
export const ZWIFT_SYNC_TX = "00000004" + ZAP_SUFFIX;
export const ZWIFT_COMPANY = 0x094a;

/** First byte of the manufacturer data -> name, role and kind. */
const DEVICE_IDS: Record<number, [string, string, string]> = {
  0x02: ["Zwift Play (Right)", "playRight", "playRight"],
  0x03: ["Zwift Play (Left)", "playLeft", "playLeft"],
  0x07: ["Zwift Ride (Right)", "playRight", "rideRight"],
  0x08: ["Zwift Ride (Left • Primary)", "playLeft", "rideLeft"],
  0x09: ["Zwift Click", "playRight", "click"],
};

/** Zwift Ride buttons. A cleared bit means pressed. */
const RIDE_BITS: [number, string][] = [
  [0x00001, "left"],
  [0x00002, "up"],
  [0x00004, "right"],
  [0x00008, "down"],
  [0x00010, "a"],
  [0x00020, "b"],
  [0x00040, "y"],
  [0x00100, "x"], // Z on the controller
  [0x00200, "lb"], // both left shifters
  [0x00400, "lb"],
  [0x00800, "back"], // power-up and on/off, left
  [0x01000, "back"],
  [0x02000, "rb"], // both right shifters
  [0x04000, "rb"],
  [0x10000, "menu"], // power-up and on/off, right
  [0x20000, "menu"],
];

const sorted = (keys: string[]) => [...new Set(keys)].sort();

/** The buttons held on each controller, and changes to them. */
export class Controllers {
  names: Record<string, string> = {};
  states: Record<string, string[]> = {};
  error = "";
  report: (packet: ButtonPacket) => void = () => {};

  update(id: string, name: string | null, buttons: string[]) {
    const held = sorted(buttons);
    const before = this.states[id] ?? [];
    if (before.join() === held.join() && (this.names[id] ?? null) === name) return;
    if (name) this.names[id] = name;
    else delete this.names[id];
    this.states[id] = held;
    this.report({ id, name, buttons: held });
  }
}

const STICK_DEADZONE = 16000;

/** The left stick (signed 16-bit, down is positive) as D-pad directions. */
export function stickDirections(x: number, y: number) {
  const directions: string[] = [];
  if (x <= -STICK_DEADZONE) directions.push("left");
  else if (x >= STICK_DEADZONE) directions.push("right");
  if (y <= -STICK_DEADZONE) directions.push("up");
  else if (y >= STICK_DEADZONE) directions.push("down");
  return directions;
}

/** Top-level protobuf varints by field number. Throws on a damaged message.
 * BigInt, because a 64-bit value would lose its low bits as a number. */
function varints(data: Uint8Array) {
  let i = 0;
  const next = () => {
    if (i >= data.length) throw RangeError("Message ends early");
    return data[i++];
  };
  const number = () => {
    let n = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      const b = next();
      n |= BigInt(b & 127) << shift;
      if (b < 128) return n;
    }
    throw RangeError("Invalid varint");
  };
  const skip = (length: bigint) => {
    for (let n = 0n; n < length; n++) next();
  };
  const fields = new Map<number, bigint>();
  while (i < data.length) {
    const tag = next();
    const wire = tag & 7;
    if (wire === 0) fields.set(tag >> 3, number());
    else if (wire === 2) skip(number());
    else if (wire === 1) skip(8n);
    else if (wire === 5) skip(4n);
    else throw RangeError("Unsupported wire type");
  }
  return fields;
}

/** Zwift Play, message 0x07. One half reports its own buttons, 0 is pressed. */
export function playButtons(data: Uint8Array) {
  const fields = varints(data);
  const keys =
    fields.get(1) === 0n
      ? ["y", "x", "a", "b", "menu", "rb"]
      : ["up", "left", "right", "down", "back", "lb"];
  return sorted(keys.filter((_, i) => fields.get(i + 2) === 0n));
}

/** Zwift Ride, message 0x23. The left half reports both sides. */
export function rideButtons(data: Uint8Array) {
  const bits = varints(data).get(1);
  if (bits === undefined) return [];
  return sorted(RIDE_BITS.filter(([mask]) => !(bits & BigInt(mask))).map(([, key]) => key));
}

/** Zwift Click, message 0x37: plus and minus. */
export function clickButtons(data: Uint8Array) {
  const fields = varints(data);
  return sorted([
    ...(fields.get(1) === 0n ? ["rb"] : []),
    ...(fields.get(2) === 0n ? ["lb"] : []),
  ]);
}

const DECODERS: Record<number, (data: Uint8Array) => string[]> = {
  0x23: rideButtons,
  0x07: playButtons,
  0x37: clickButtons,
};

type Bytes = Uint8Array<ArrayBuffer>;
const join = (...parts: ArrayLike<number>[]): Bytes =>
  Uint8Array.from(parts.flatMap((p) => Array.from(p)));
const text = (s: string) => new TextEncoder().encode(s);
const starts = (data: Uint8Array, prefix: ArrayLike<number>) =>
  Array.from(prefix).every((b, i) => data[i] === b);

type Session = { ctr: CryptoKey; cbc: CryptoKey; iv: Uint8Array };

/** The shared key: ECDH on P-256, then HKDF-SHA256 salted with both public keys. */
async function agree(own: CryptoKeyPair, ownPublic: Uint8Array, peer: Uint8Array): Promise<Session> {
  const { subtle } = crypto;
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const point = await subtle.importKey("raw", join([4], peer), curve, false, []);
  const secret = await subtle.deriveBits({ name: "ECDH", public: point }, own.privateKey, 256);
  const material = new Uint8Array(
    await subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: join(peer, ownPublic), info: new Uint8Array() },
      await subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]),
      36 * 8,
    ),
  );
  const key = (name: string, use: KeyUsage) =>
    subtle.importKey("raw", material.slice(0, 32), name, false, [use]);
  return {
    ctr: await key("AES-CTR", "decrypt"),
    cbc: await key("AES-CBC", "encrypt"),
    iv: material.slice(32),
  };
}

/** AES-CCM with an 8-byte nonce and a 4-byte tag. Browsers don't offer CCM, but
 * it is CTR for the text and CBC-MAC for the tag, and they do offer both. */
async function decrypt({ ctr, cbc, iv }: Session, packet: Uint8Array) {
  const nonce = join(iv, packet.subarray(0, 4));
  const body = packet.subarray(4, -4);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-CTR", counter: join([6], nonce, new Uint8Array(7)), length: 56 },
      ctr,
      // The tag is encrypted with the first counter block, the text with the rest.
      join(packet.subarray(-4), new Uint8Array(12), body),
    ),
  );
  const message = plain.subarray(16);
  const header = join([14], nonce, new Uint8Array(5), [message.length >> 8, message.length & 255]);
  const padding = new Uint8Array((16 - (message.length % 16)) % 16);
  const chain = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-CBC", iv: new Uint8Array(16) },
      cbc,
      join(header, message, padding),
    ),
  );
  // Web Crypto adds a block of padding. The MAC is the block before it.
  if (!starts(plain, chain.subarray(-32, -28))) throw Error("Invalid tag");
  return message;
}

function findCharacteristics(link: Link) {
  const all = link.services.flatMap((s) => s.characteristics);
  const named = (uuid: string) => all.find((c) => c.uuid === uuid);
  let notify = named(ZWIFT_ASYNC);
  let rx = named(ZWIFT_SYNC_RX);
  let tx = named(ZWIFT_SYNC_TX);
  if (notify && rx && tx) return { notify, rx, tx };
  for (const uuid of [ZWIFT_RIDE_SERVICE, ZAP])
    for (const c of link.services.find((s) => s.uuid === uuid)?.characteristics ?? []) {
      const { properties: can } = c;
      if (!rx && (can.write || can.writeWithoutResponse)) rx = c;
      else if (!tx && can.indicate) tx = c;
      else if (!notify && can.notify) notify = c;
    }
  return { notify, rx, tx };
}

/** Shake hands with a controller and decode its buttons (connect_play). */
export async function connectPlay(
  link: Link,
  kind: string,
  controllers: Controllers,
  zwiftKind = "",
) {
  const keys = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  )) as CryptoKeyPair;
  const own = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)).subarray(1);
  let isReady = () => {};
  const ready = new Promise<void>((resolve) => (isReady = resolve));
  let session: Session | null = null;
  const name =
    { rideLeft: "Zwift Ride (Left + Right)", rideRight: "Zwift Ride (Right)", click: "Zwift Click" }[
      zwiftKind
    ] ?? kind;

  async function message(data: Uint8Array) {
    if (starts(data, text("RideOn"))) {
      const encrypted = data[6] === 1 && (data[7] === 3 || data[7] === 1) && data.length >= 72;
      session = encrypted ? await agree(keys, own, data.subarray(8, 72)) : null;
      isReady();
      return;
    }
    let plain = data;
    if (session) {
      if (data.length <= 8) return;
      plain = await decrypt(session, data);
    } else if (data.length < 2 || !(data[0] in DECODERS)) return;
    else isReady();
    // The connection may have ended while the message was being decrypted.
    if (plain[0] in DECODERS && link.isConnected)
      controllers.update(kind, name, DECODERS[plain[0]](plain.subarray(1)));
  }
  // Web Crypto answers later. Messages still have to take effect in order.
  let queue = Promise.resolve();
  const listener = (data: Uint8Array) => {
    queue = queue
      .then(() => message(data))
      .catch(() => {
        controllers.error = "Can’t read the Zwift controller. Update it in the Zwift app.";
      });
  };

  const { notify, rx, tx } = findCharacteristics(link);
  if (!rx || !(notify || tx)) throw new Refusal("This Zwift controller doesn’t work with Aero");
  if (notify) await link.notify(notify.uuid, listener);
  if (tx && tx !== notify) await link.notify(tx.uuid, listener);

  const plain = text("RideOn");
  const encrypted = join(plain, [0, 9], own);
  const plainFirst =
    ["rideLeft", "rideRight", "click"].includes(zwiftKind) ||
    link.services.some((s) => s.uuid === ZWIFT_RIDE_SERVICE);
  const [first, fallback] = plainFirst ? [plain, encrypted] : [encrypted, plain];
  const response = Boolean(rx.properties.write);
  await link.write(rx.uuid, first, response);
  try {
    await within(2500, ready);
  } catch {
    await link.write(rx.uuid, fallback, response);
    await within(3500, ready);
  }
  if (link.isConnected) controllers.update(kind, name, []);
}

export const isPlay = (role: string) => role === "playLeft" || role === "playRight";

/** Name, roles and kind of a scan result (Trainer._scan). */
export function identify(
  advert: Advert,
  roles: string[],
): { name: string; roles: string[]; zwiftKind?: string } {
  const { address, manufacturer } = advert;
  const name = advert.name || address;
  const data = manufacturer?.[ZWIFT_COMPANY];
  if (data?.length) {
    const known = DEVICE_IDS[data[0]];
    if (!known) return { name, roles };
    const [label, role, zwiftKind] = known;
    return {
      name: `${label} • ${address.slice(-5).replaceAll(":", "")}`,
      roles: roles.length ? sorted(roles.map((r) => (r === "play" ? role : r))) : [role],
      zwiftKind,
    };
  }
  if (!/zwift sf2|zwift ride/i.test(name)) return { name, roles };
  return { name, roles: sorted([...roles, "play"]), zwiftKind: "rideUnknown" };
}

type Listing = Record<string, { roles?: string[]; zwiftKind?: string }>;

/** Which controller goes to which role, and what to call it (auto_link_zwift).
 * A Zwift Ride needs only its left half, which reports both sides. */
export function pairControllers(listing: Listing, wanted: Record<string, string>) {
  const pairs: Record<string, [string, string]> = {};
  const byKind: Record<string, string> = {};
  const unknown: string[] = [];
  for (const [address, { zwiftKind, roles = [] }] of Object.entries(listing)) {
    if (address.startsWith("ant:")) continue;
    if (zwiftKind && zwiftKind !== "rideUnknown") byKind[zwiftKind] ??= address;
    else if (roles.some((r) => r === "play" || isPlay(r))) unknown.push(address);
  }
  if (byKind.rideLeft) {
    pairs.playLeft = [byKind.rideLeft, "Zwift Ride (Left + Right)"];
    return pairs;
  }
  for (const [zwiftKind, role, label] of [
    ["playLeft", "playLeft", "Zwift Play (Left)"],
    ["playRight", "playRight", "Zwift Play (Right)"],
    ["rideRight", "playRight", "Zwift Ride (Right)"],
    ["click", "playRight", "Zwift Click"],
  ])
    if (byKind[zwiftKind]) pairs[role] ??= [byKind[zwiftKind], label];
  for (const address of unknown) {
    const role = ["playLeft", "playRight"].find(
      (r) => !pairs[r] && (wanted[r] ?? address) === address,
    );
    if (role) pairs[role] = [address, `Zwift controller (${role})`];
  }
  return pairs;
}
