// A USB ANT+ stick for tests. It speaks real frames, keeps the state of each
// channel as the ANT protocol describes it, and splits its output at random
// places. The framing here is written separately from mobile/ant-stick.ts.
const CONFIG = { 0x43: "period", 0x44: "timeout", 0x45: "frequency", 0x51: "id", 0x63: "low", 0x66: "extended" };

export function ant(id, ...data) {
  const bytes = [0xa4, data.length, id, ...data];
  return [...bytes, bytes.reduce((x, b) => x ^ b)];
}

export class FakeAntStick {
  constructor({ channels = 8, lowPriority = true, allowed = true } = {}) {
    Object.assign(this, { limit: channels, lowPriority, allowed });
    this.plugged = 1;
    this.isOpen = false;
    this.written = [];
    this.channels = new Map();
    this.changed = () => {};
    // How a trainer answers control pages: "ok", "fail", "silent" or "refuse".
    this.reply = [];
    // Message IDs that get no response.
    this.mute = new Set();
    this.asked = 0;
    this.answer = true;
    this.seed = 7;
    this.pending = [];
    this.sent = [];
  }

  // The USB port, as AntUsbPlugin.java provides it.
  async find() {
    return this.plugged ? { id: `/dev/bus/usb/001/00${this.plugged}`, allowed: this.allowed } : null;
  }
  async open(ask, receive, lost) {
    if (!this.allowed && ask) {
      this.asked++;
      this.allowed = this.answer;
    }
    if (!this.plugged) throw Error("The ANT+ stick was unplugged");
    if (!this.allowed) throw Error("Aero needs permission to use the ANT+ stick.");
    if (this.isOpen) throw Error("Already open");
    Object.assign(this, { isOpen: true, receive, lost });
  }
  async close() {
    this.isOpen = false;
  }
  watch(changed) {
    this.changed = changed;
  }
  async write(bytes) {
    if (!this.isOpen) throw Error("The ANT+ stick stopped answering.");
    this.written.push(Buffer.from(bytes).toString("hex"));
    if (bytes[0] !== 0xa4 || bytes[1] !== bytes.length - 4 || bytes.reduce((x, b) => x ^ b))
      throw Error("Bad frame");
    this.handle(bytes[2], [...bytes.slice(3, -1)]);
  }

  unplug() {
    this.plugged = 0;
    this.allowed = false;
    const { lost, isOpen } = this;
    this.isOpen = false;
    if (isOpen) lost();
    this.changed();
  }
  plug(number = 2, allowed = false) {
    this.plugged = number;
    this.allowed = allowed;
    this.channels.clear();
    this.changed();
  }

  handle(id, data) {
    if (this.mute.has(id)) return;
    const [number] = data;
    const channel = this.channels.get(number);
    const say = (code) => this.say(ant(0x40, number, id, code));
    if (id === 0x4a) {
      this.channels.clear();
      return this.say(ant(0x6f, 0));
    }
    if (id === 0x4d) {
      const answers = {
        0x54: [this.limit, 8, 0, this.lowPriority ? 0xba : 0x9a, 54, 0],
        0x61: [1, 2, 3, 4],
        0x3e: [..."AJK1.04RAF\0"].map((c) => c.charCodeAt(0)),
      };
      return this.say(ant(data[1], ...answers[data[1]]));
    }
    if (id === 0x46) return say(0);
    if (id === 0x42) {
      if (number >= this.limit || channel) return say(21);
      this.channels.set(number, { type: data[1], ext: data[3] ?? 0, state: "assigned" });
      return say(0);
    }
    if (!channel) return say(21);
    if (id === 0x4f) return this.control(number, channel, data.slice(1));
    if (id === 0x4b) {
      if (channel.state !== "assigned" || !channel.id) return say(channel.id ? 21 : 24);
      channel.state = "open";
      return say(0);
    }
    if (id === 0x4c) {
      if (channel.state !== "open") return say(21);
      channel.state = "closing";
      say(0);
      // The radio finishes its time slot first.
      setTimeout(() => {
        channel.state = "assigned";
        this.say(ant(0x40, number, 1, 7));
      }, 200);
      return;
    }
    if (CONFIG[id]) {
      if (channel.state !== "assigned" && id !== 0x66) return say(21);
      channel[CONFIG[id]] = data.slice(1);
      return say(0);
    }
    say(40);
  }

  control(number, channel, page) {
    const reply = this.reply.shift() ?? "ok";
    if (channel.type !== 0 || channel.state !== "open" || reply === "refuse")
      return this.say(ant(0x40, number, 0x4f, 21));
    if (reply === "silent") return;
    if (reply === "ok") {
      this.sent.push(page);
      this.onpage?.(page);
    }
    // The answer comes in the next time slot.
    setTimeout(() => this.say(ant(0x40, number, 1, reply === "ok" ? 5 : 6)), 125);
  }

  /** A sensor transmits. Every matching channel receives it. */
  transmit(type, number, page, id = 0x4e) {
    for (const [channel, { state, id: mask, period, frequency }] of this.channels) {
      if (state !== "open" || frequency[0] !== 57 || !period) continue;
      const [low, high, kind] = mask;
      if ((low | high && (low | (high << 8)) !== number) || (kind && kind !== type)) continue;
      this.say(ant(id, channel, ...page, 0x80, number & 255, number >> 8, type, 5));
    }
  }

  /** Output reaches the app in pieces that ignore where a message ends. */
  say(bytes) {
    this.pending.push(...bytes);
    this.seed = (this.seed * 48271) % 2147483647;
    const late = this.seed % 4 ? 0 : this.seed % bytes.length;
    this.deliver(this.pending.length - late);
    if (late) setTimeout(() => this.deliver(this.pending.length), 1);
  }
  deliver(count) {
    const chunk = this.pending.splice(0, count);
    if (this.isOpen && chunk.length) this.receive(Uint8Array.from(chunk));
  }
}
