// The serial protocol of a USB ANT+ stick: message framing, channels and
// acknowledged data. It sends the same bytes, in the same order and with the
// same time limits, as the desktop's openant package.
import { PERIOD } from "./ant-data.ts";
import { Refusal } from "./errors.ts";

const SYNC = 0xa4;
/** Aero's longest message has 14 data bytes. A higher count is a damaged one. */
const LONGEST = 64;

const ID = {
  RESPONSE: 0x40,
  ASSIGN: 0x42,
  PERIOD: 0x43,
  SEARCH_TIMEOUT: 0x44,
  FREQUENCY: 0x45,
  NETWORK_KEY: 0x46,
  RESET: 0x4a,
  OPEN: 0x4b,
  CLOSE: 0x4c,
  REQUEST: 0x4d,
  BROADCAST: 0x4e,
  ACKNOWLEDGED: 0x4f,
  CHANNEL_ID: 0x51,
  CAPABILITIES: 0x54,
  SERIAL_NUMBER: 0x61,
  LOW_PRIORITY_SEARCH: 0x63,
  EXTENDED: 0x66,
  VERSION: 0x3e,
} as const;

// A response with this in place of a message ID reports a channel event.
const EVENT = 1;
const TX_COMPLETED = 5;
const TX_FAILED = 6;
const CHANNEL_CLOSED = 7;

const ANT_PLUS_KEY = [0xb9, 0xa5, 0x21, 0xfb, 0xbd, 0x72, 0xc3, 0x45];
/** 2457 MHz, counted from 2400. */
const ANT_PLUS_FREQUENCY = 57;

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The stick gave no answer in time. */
export class Silent extends Refusal {}
/** The stick reported that the trainer didn't confirm a message. */
export class TransferError extends Refusal {}

const unplugged = () => new Refusal("The ANT+ stick was unplugged");
const xor = (bytes: Uint8Array) => bytes.reduce((x, b) => x ^ b, 0);

export function encode(id: number, data: number[]): Uint8Array {
  const bytes = Uint8Array.of(SYNC, data.length, id, ...data, 0);
  bytes[bytes.length - 1] = xor(bytes);
  return bytes;
}

/** A page that the trainer has to confirm. */
export const acknowledged = (channel: number, page: number[]) =>
  encode(ID.ACKNOWLEDGED, [channel, ...page]);

/** Finds messages in a byte stream. A read can end anywhere in a message. */
export class Frames {
  held = new Uint8Array();

  push(bytes: Uint8Array): [id: number, data: Uint8Array][] {
    const all = new Uint8Array(this.held.length + bytes.length);
    all.set(this.held);
    all.set(bytes, this.held.length);
    const messages: [number, Uint8Array][] = [];
    let i = 0;
    for (;;) {
      i = all.indexOf(SYNC, i);
      if (i < 0) i = all.length;
      if (all.length - i < 2) break;
      const length = all[i + 1];
      const end = i + length + 4;
      if (length && length <= LONGEST && end > all.length) break;
      const message = all.subarray(i, end);
      if (!length || length > LONGEST || xor(message)) {
        // Not a message. The next one can start at the very next byte.
        i++;
        continue;
      }
      messages.push([message[2], message.subarray(3, -1)]);
      i = end;
    }
    this.held = all.slice(i);
    return messages;
  }
}

export interface Channel {
  id: number;
  scan: boolean;
  /** Broadcast or acknowledged data: 8 bytes, then the sender's identity. */
  receive: (data: Uint8Array) => void;
}

export class Stick {
  port: (bytes: Uint8Array) => Promise<void>;
  frames = new Frames();
  channels: Channel[] = [];
  maxChannels = 8;
  lowPrioritySearch = false;
  stopped = false;
  waiting = new Set<{
    message: (id: number, data: Uint8Array) => void;
    stop: () => void;
  }>();

  constructor(port: (bytes: Uint8Array) => Promise<void>) {
    this.port = port;
  }

  receive(bytes: Uint8Array) {
    for (const [id, data] of this.frames.push(bytes)) {
      if (id === ID.BROADCAST || id === ID.ACKNOWLEDGED)
        this.channels[data[0]]?.receive(data.subarray(1));
      if (id === ID.CAPABILITIES) {
        this.maxChannels = data[0];
        this.lowPrioritySearch = Boolean(data[3] & 32);
      }
      for (const waiter of [...this.waiting]) waiter.message(id, data);
    }
  }

  /** The stick is gone. Whatever waits for it fails now. */
  stop() {
    this.stopped = true;
    for (const waiter of [...this.waiting]) waiter.stop();
  }

  async write(id: number, data: number[]) {
    if (this.stopped) throw unplugged();
    await this.port(encode(id, data));
  }

  /** The next message that `match` accepts. */
  answer(
    seconds: number,
    match: (id: number, data: Uint8Array) => boolean,
    late = "The ANT+ stick isn't answering. Unplug it and plug it in again.",
  ): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      if (this.stopped) return reject(unplugged());
      const done = (finish: () => void) => {
        clearTimeout(timer);
        this.waiting.delete(waiter);
        finish();
      };
      const waiter = {
        message: (id: number, data: Uint8Array) => {
          if (match(id, data)) done(() => resolve(data));
        },
        stop: () => done(() => reject(unplugged())),
      };
      const timer = setTimeout(() => done(() => reject(new Silent(late))), seconds * 1000);
      this.waiting.add(waiter);
    });
  }

  async command(id: number, ...data: number[]) {
    const [response] = await Promise.all([
      this.answer(10, (i, d) => i === ID.RESPONSE && d[1] === id),
      this.write(id, data),
    ]);
    if (response[2])
      throw new Refusal(
        `The ANT+ stick refused a command (${id.toString(16)}, code ${response[2]})`,
      );
  }

  async start() {
    await this.write(ID.RESET, [0]);
    // It takes no commands while it restarts.
    await sleep(1000);
    // The version arrives last, so the capabilities are known by then.
    const version = this.answer(1.2, (id) => id === ID.VERSION).catch(() => {});
    for (const id of [ID.CAPABILITIES, ID.SERIAL_NUMBER, ID.VERSION])
      await this.write(ID.REQUEST, [0, id]);
    await version;
    await this.command(ID.NETWORK_KEY, 0, ...ANT_PLUS_KEY);
  }

  /** ANT AN11: a background scan (0x01) can't send to a sensor, so a scan
   * channel stays one. Reopening it with a trainer's ID doesn't change that. */
  async assign(scan: boolean): Promise<Channel> {
    const id = this.channels.length;
    if (id >= this.maxChannels)
      throw new Refusal(
        `This ANT+ stick has ${this.maxChannels} channels and all are in use. Disconnect an ANT+ sensor first.`,
      );
    const channel: Channel = { id, scan, receive: () => {} };
    this.channels.push(channel);
    if (scan) await this.command(ID.ASSIGN, id, 0x40, 0, 1);
    else await this.command(ID.ASSIGN, id, 0, 0);
    return channel;
  }

  async open({ id }: Channel, type: number, number: number) {
    // Keep a sleeping optional sensor from starving live trainer traffic. USB2
    // and USB-m sticks can search forever at low priority. Trainer.maintain()
    // ends an assignment after 20 minutes.
    if (this.lowPrioritySearch) {
      await this.command(ID.LOW_PRIORITY_SEARCH, id, 255);
      await this.command(ID.SEARCH_TIMEOUT, id, 0);
    } else await this.command(ID.SEARCH_TIMEOUT, id, 255);
    await this.command(ID.CHANNEL_ID, id, number & 255, number >> 8, type, 0);
    await this.command(ID.EXTENDED, id, 1);
    await this.command(ID.PERIOD, id, PERIOD[type] & 255, PERIOD[type] >> 8);
    await this.command(ID.FREQUENCY, id, ANT_PLUS_FREQUENCY);
    await this.command(ID.OPEN, id);
  }

  async close({ id }: Channel) {
    // The response only confirms the command. The channel can't be set up again
    // until the event that follows.
    const closed = this.answer(1, isEvent(id, CHANNEL_CLOSED)).catch(() => {});
    await this.command(ID.CLOSE, id);
    await closed;
  }

  /** Send a page and wait until the trainer confirms it. */
  async acknowledge(channel: number, page: number[]) {
    const [answer] = await Promise.all([
      this.answer(
        2,
        (id, d) =>
          isEvent(channel, TX_COMPLETED, TX_FAILED)(id, d) ||
          // Without this, the result of an earlier page could count for this one.
          (id === ID.RESPONSE && d[0] === channel && d[1] === ID.ACKNOWLEDGED && d[2] !== 0),
        "FE-C command timed out",
      ),
      this.write(ID.ACKNOWLEDGED, [channel, ...page]),
    ]);
    if (answer[1] === ID.ACKNOWLEDGED)
      throw new Refusal(`The ANT+ stick refused the FE-C command (code ${answer[2]})`);
    if (answer[2] === TX_FAILED)
      throw new TransferError("Lost the trainer. Move it closer to the ANT+ stick.");
  }
}

const isEvent =
  (channel: number, ...codes: number[]) =>
  (id: number, d: Uint8Array) =>
    id === ID.RESPONSE && d[0] === channel && d[1] === EVENT && codes.includes(d[2]);
