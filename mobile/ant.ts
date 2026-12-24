// Shared ANT+ radio, ported from ant.py. Only an explicitly assigned FE-C link
// can send control pages.
import { AntData, LABEL, TYPES, calibrationPage, fec, manufacturer } from "./ant-data.ts";
import { Silent, Stick, TransferError, acknowledged, sleep, type Channel } from "./ant-stick.ts";
import { sensorProfile, type Readings } from "./protocol.ts";
import { Mutex } from "./async.ts";
import { Refusal } from "./errors.ts";
import { SETUP_WINDOW, type AntLink, type AntRadio } from "./trainer.ts";

/** The phone's USB port. It only moves bytes. */
export interface AntPort {
  /** The attached stick. Its ID changes each time it's plugged in. */
  find(): Promise<{ id: string; allowed: boolean } | null>;
  /** Open the stick. `ask` shows Android's permission question if it's needed. */
  open(ask: boolean, receive: (bytes: Uint8Array) => void, lost: () => void): Promise<void>;
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
  /** Calls back when a stick is plugged in, pulled out or allowed. */
  watch(changed: () => void): void;
}

const NO_STICK = "Plug in a USB ANT+ stick with a USB OTG adapter, then scan again.";

export class UsbAntRadio implements AntRadio {
  port: AntPort;
  clock: () => number;
  present = false;
  allowed = false;
  error = "";
  /** The attached stick, and the one that was opened. */
  receiver: string | null = null;
  opened: string | null = null;
  /** The open stick has gone, even if one is plugged in again. */
  detached = false;
  stick: Stick | null = null;
  links: Record<string, UsbAntLink> = {};
  // Channels to open again, for scans and for sensors.
  free: { scan: Channel[]; sensor: Channel[] } = { scan: [], sensor: [] };
  lock = new Mutex();
  used: number;

  constructor(port: AntPort, clock: () => number = () => performance.now() / 1000) {
    this.port = port;
    this.clock = clock;
    this.used = clock();
    port.watch(() => void this.detect());
    void this.detect();
  }

  async detect() {
    try {
      const found = await this.port.find();
      this.receiver = found?.id ?? null;
      this.allowed = found?.allowed ?? false;
      this.error = "";
    } catch (e) {
      this.receiver = null;
      this.error = `USB detection failed • ${(e as Error).message}`;
    }
    // A reinserted stick has no open channels. Keep the old one unavailable
    // until the ride has paused and maintain() has closed it.
    if (this.stick && this.receiver !== this.opened) this.drop(this.stick);
    this.present = this.receiver !== null && !this.detached;
  }

  /** The open stick was pulled out or stopped working. */
  drop(stick: Stick) {
    stick.stop();
    if (this.stick !== stick) return;
    this.detached = true;
    this.present = false;
  }

  async start(ask: boolean): Promise<Stick> {
    if (this.stick) return this.stick;
    const stick = new Stick((bytes) => this.port.write(bytes));
    this.opened = this.receiver;
    await this.port.open(ask, (bytes) => stick.receive(bytes), () => this.drop(stick));
    try {
      await stick.start();
    } catch (e) {
      await this.port.close().catch(() => {});
      throw e;
    }
    return (this.stick = stick);
  }

  /** Close the stick. Its channels go with it. */
  async reset() {
    const { stick } = this;
    this.stick = null;
    stick?.stop();
    if (stick) await this.port.close().catch(() => {});
    this.links = {};
    this.free = { scan: [], sensor: [] };
    this.detached = false;
  }

  /** A person asked for the stick, so replace one that was pulled out now. */
  async require() {
    if (this.detached) await this.reset();
    await this.detect();
    if (!this.present) throw new Refusal(this.error || NO_STICK);
  }

  async allocate(
    type: number,
    number: number,
    receive: Channel["receive"],
    ask: boolean,
  ): Promise<Channel> {
    for (let retry = false; ; retry = true) {
      try {
        this.used = this.clock();
        return await this.open(type, number, receive, ask);
      } catch (e) {
        if (!(e instanceof Silent) || retry || Object.keys(this.links).length) throw e;
        await this.reset();
        await sleep(250);
      }
    }
  }

  async open(
    type: number,
    number: number,
    receive: Channel["receive"],
    ask: boolean,
  ): Promise<Channel> {
    const stick = await this.start(ask);
    const scan = type === 0;
    const channel =
      this.free[scan ? "scan" : "sensor"].pop() ?? (await stick.assign(scan));
    channel.receive = receive;
    await stick.open(channel, type, number);
    return channel;
  }

  async release(stick: Stick, channel: Channel) {
    channel.receive = () => {};
    this.used = this.clock();
    try {
      await stick.close(channel);
    } finally {
      this.free[channel.scan ? "scan" : "sensor"].push(channel);
    }
  }

  discover() {
    return this.lock.run(async () => {
      await this.require();
      const rows: Record<string, Record<string, unknown>> = {};
      const channel = await this.allocate(
        0,
        0,
        (d) => {
          if (d.length < 13 || !(d[8] & 128)) return;
          const number = d[9] + (d[10] << 8);
          const type = d[11] & 127;
          if (!(type in TYPES)) return;
          const row = (rows[`ant:${type}:${number}`] ??= {
            name: `${LABEL[type]} ${number}`,
            roles: [TYPES[type]],
            source: "ANT+",
          });
          if (d[0] === 80 && type !== 121) {
            const maker = manufacturer(d[4] + 256 * d[5]);
            if (maker) row.name = `${maker} • ${LABEL[type]} ${number}`;
          }
        },
        true,
      );
      const { stick } = this;
      await sleep(7000);
      await this.release(stick!, channel);
      return rows;
    });
  }

  async subscribe(
    kind: string,
    address: string,
    wheel: () => number,
    receive: (link: AntLink, values: Readings) => void,
    ask: boolean,
  ): Promise<AntLink> {
    const [, type, number] = address.split(":").map(Number);
    if (TYPES[type] !== sensorProfile(kind) || !(number >= 1 && number <= 65535))
      throw new Refusal("Select a matching ANT+ profile");
    const link = new UsbAntLink(this, kind, address);
    const data = new AntData(type);
    const update = (d: Uint8Array) => {
      if (d.length < 8) return;
      if (
        d.length >= 13 &&
        d[8] & 128 &&
        (d[9] + 256 * d[10] !== number || (d[11] & 127) !== type)
      )
        return;
      link.last = this.clock();
      if (d[0] === 80 && (type === 11 || type === 17) && !link.maker)
        link.maker = manufacturer(d[4] + 256 * d[5]);
      if (type === 17 && d[0] === 54)
        link.capabilities = {
          resistance: Boolean(d[7] & 1),
          erg: Boolean(d[7] & 2),
          grade: Boolean(d[7] & 4),
        };
      if (type === 17 && d[0] === 71) link.commandStatus = [d[1], d[2], d[3], link.last];
      if ((d[0] === 1 || d[0] === 2) && (type === 11 || type === 17))
        link.pages?.(d.slice(0, 8));
      const values = data.parse(d, wheel(), link.last);
      if (Object.keys(values).length) receive(link, values);
    };
    return this.lock.run(async () => {
      await this.require();
      link.channel = await this.allocate(type, number, update, ask);
      return (this.links[kind] = link);
    });
  }

  /** Notice a stick that came or went, and close one that nothing uses. */
  async maintain(busy: boolean) {
    await this.detect();
    const idle =
      !Object.keys(this.links).length && this.clock() - this.used >= SETUP_WINDOW;
    if ((idle || !this.present) && this.stick && !busy && !this.lock.locked) {
      await this.lock.run(() => this.reset());
      await this.detect();
    }
  }
}

export class UsbAntLink implements AntLink {
  radio: UsbAntRadio;
  kind: string;
  address: string;
  channel: Channel | null = null;
  last: number | null = null;
  maker = "";
  capabilities: Record<string, boolean> | null = null;
  probed = false;
  /** The last command page the trainer reports, its sequence, status and time. */
  commandStatus: [number, number, number, number] | null = null;
  transfer = new Mutex();
  pages: AntLink["pages"] = null;

  constructor(radio: UsbAntRadio, kind: string, address: string) {
    this.radio = radio;
    this.kind = kind;
    this.address = address;
  }

  get isConnected() {
    return (
      this.radio.present &&
      this.radio.links[this.kind] === this &&
      this.last !== null &&
      this.radio.clock() - this.last < 6
    );
  }

  get release() {
    return acknowledged(this.channel!.id, fec("resistance", 0));
  }

  disconnect() {
    return this.transfer.run(() =>
      this.radio.lock.run(async () => {
        const { links, stick, present } = this.radio;
        if (links[this.kind] !== this) return;
        delete links[this.kind];
        if (stick && present) await this.radio.release(stick, this.channel!);
      }),
    );
  }

  send(mode: string, value: number) {
    return this.deliver("trainer", () => fec(mode, value));
  }

  calibrate(request: number) {
    const role = this.kind === "trainer" ? "trainer" : "power";
    return this.deliver(role, () => calibrationPage(role, request));
  }

  private deliver(role: "trainer" | "power", page: () => number[]) {
    return this.transfer.run(async () => {
      // Retry a failed radio frame once. Missing acknowledgements time out
      // instead of leaving a command to be retried when the bike wakes.
      for (let retry = false; ; retry = true) {
        const { stick, present, links } = this.radio;
        const mine = sensorProfile(this.kind) === role && links[this.kind] === this;
        if (!mine || !stick || !present)
          throw new Refusal(`No ${role === "trainer" ? "FE-C trainer" : "power meter"} connected`);
        try {
          return await stick.acknowledge(this.channel!.id, page());
        } catch (e) {
          if (!(e instanceof TransferError) || retry || !this.isConnected) throw e;
          await sleep(80);
        }
      }
    });
  }

  async requestPage(page: number) {
    if (![54, 71, 80].includes(page) || this.kind !== "trainer" || !this.isConnected)
      throw new Refusal("Unavailable FE-C information");
    await this.transfer.run(async () => {
      if (!this.isConnected) throw new Refusal("Trainer unavailable");
      const request = [70, 255, 255, 255, 255, 1, page, 1];
      await this.radio.stick!.acknowledge(this.channel!.id, request);
    });
  }
}
