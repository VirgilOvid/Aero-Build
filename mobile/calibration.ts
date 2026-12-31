// Spin down of a trainer and zero offset of a power meter, ported from
// calibration.py. One runs at a time, and never during a ride.
import { sleep } from "./ant-stick.ts";
import { Refusal } from "./errors.ts";
import {
  CONTROL,
  METER_POINT,
  METER_ROLES,
  TRAINER_STATUS,
  control as frame,
} from "./protocol.ts";
import type { AntLink, Link, Trainer } from "./trainer.ts";

const SPIN_DOWN = 0x13;
const ZERO_OFFSET = 0x0c;
// Of ANT+ page 1
const ANT_SPIN_DOWN = 0x80;
const ANT_ZERO_OFFSET = 0xaa;

export const NOT_OFFERED =
  "Not available here. Use the maker's app. Some devices never need it.";
const NO_ANSWER = "No answer. Try again.";
export const SPIN_FAILED = "It didn't work. Don't pedal while it slows down.";
export const ZERO_FAILED = "It didn't work. Keep the crank still.";

/** What the screen shows. */
export type State = {
  kind: string;
  step: "start" | "faster" | "coast" | "done" | "failed";
  /** km/h */
  target?: number | null;
  offset?: number | null;
  seconds?: number | null;
  error?: string;
};
type Result = Pick<State, "offset" | "seconds">;

/** A number of two bytes, or null if the device leaves it out. */
function word(data: Uint8Array, i: number, signed = false): number | null {
  if (data.length < i + 2) return null;
  const value = data[i] | (data[i + 1] << 8);
  if (value === 0xffff) return null;
  return signed && value >= 0x8000 ? value - 0x10000 : value;
}

class Stopped extends Error {}

/** One attempt, with the messages that arrive for it. */
class Run {
  trainer: Trainer;
  kind: string;
  link: Link | AntLink;
  until: number;
  inbox: Uint8Array[] = [];
  stopped = false;
  done: Promise<void> = Promise.resolve();

  constructor(trainer: Trainer, kind: string, link: Link | AntLink, seconds: number) {
    this.trainer = trainer;
    this.kind = kind;
    this.link = link;
    this.until = trainer.clock() + seconds;
  }

  /** The next message, or null after a quarter of a second. */
  async heard(): Promise<Uint8Array | null> {
    for (let wait = 0; wait < 5; wait++) {
      if (this.stopped) throw new Stopped();
      if (this.trainer.clients[this.kind] !== this.link || !this.link.isConnected)
        throw new Refusal("Signal lost. Try again.");
      if (this.trainer.clock() > this.until) throw new Refusal(NO_ANSWER);
      if (this.inbox.length) return this.inbox.shift()!;
      await sleep(50);
    }
    return null;
  }
}

export class Calibration {
  limits = { spin: 300, zero: 30, answer: 15 };
  state: State | null = null;
  private trainer: Trainer;
  private run: Run | null = null;
  /** Bluetooth characteristics that already report here. */
  private subscribed = new WeakMap<Link, Set<string>>();

  constructor(trainer: Trainer) {
    this.trainer = trainer;
  }

  get active() {
    return this.run !== null;
  }

  async start(kind: string) {
    const t = this.trainer;
    if (kind !== "trainer" && !(METER_ROLES as readonly string[]).includes(kind))
      throw new Refusal("Choose a trainer or power meter");
    await this.stop();
    // Aero may be looking for another sensor that is asleep.
    if (!t.owner) await t.foreground();
    if (t.owner || t.lock.locked || t.setup.locked)
      throw new Refusal("Wait for pause or connection to finish");
    const link = t.clients[kind];
    if (!link?.isConnected) throw new Refusal("Wake it first: turn the pedals");
    const { spin, zero } = this.limits;
    const run = new Run(t, kind, link, kind === "trainer" ? spin : zero);
    this.state = { kind, step: "start" };
    this.run = run;
    run.done = this.attempt(run);
  }

  /** Also lets go of a trainer that waits for its spin down. */
  async stop() {
    const { run } = this;
    if (run) {
      run.stopped = true;
      await run.done;
    }
    this.state = null;
  }

  private step(step: State["step"], values: Partial<State> = {}) {
    this.state = { ...this.state!, ...values, step };
  }

  private async attempt(run: Run) {
    const { link } = run;
    const spin = run.kind === "trainer";
    try {
      const result =
        "requestPage" in link
          ? await (spin ? this.spinAnt(run, link) : this.zeroAnt(run, link))
          : await (spin ? this.spinBle(run, link) : this.zeroBle(run, link));
      this.step("done", result);
    } catch (e) {
      if (!(e instanceof Stopped)) {
        const { name, message } = e as Error;
        const error =
          e instanceof Refusal
            ? message
            : name === "TimeoutError"
              ? NO_ANSWER
              : spin
                ? SPIN_FAILED
                : ZERO_FAILED;
        this.step("failed", { error });
      }
    } finally {
      if ("requestPage" in link) link.pages = null;
      this.run = null;
    }
  }

  /** Subscribes once. The messages count only while something runs. */
  private async listen(run: Run, link: Link, characteristic: string) {
    const known = this.subscribed.get(link) ?? new Set();
    this.subscribed.set(link, known);
    if (known.has(characteristic)) return;
    await this.trainer.notify(run.kind, link, characteristic, (data) =>
      this.run?.inbox.push(data),
    );
    known.add(characteristic);
  }

  private async spinBle(run: Run, link: Link): Promise<Result> {
    const t = this.trainer;
    if (!link.has(TRAINER_STATUS) || !link.has(CONTROL)) throw new Refusal(NOT_OFFERED);
    await this.listen(run, link, TRAINER_STATUS);
    const refused = (text: string) => (e: Error) => {
      throw e instanceof Refusal ? new Refusal(text) : e;
    };
    let held = false;
    let waiting = false;
    try {
      await t.command(0, frame.request()).catch(refused("Another app controls the trainer."));
      held = true;
      const speeds = await t
        .command(SPIN_DOWN, Uint8Array.of(SPIN_DOWN, 1))
        .catch(refused(NOT_OFFERED));
      waiting = true;
      // The trainer slows down from the higher to the lower speed.
      const target = Math.max(word(speeds, 0) ?? 0, word(speeds, 2) ?? 0) / 100;
      this.step("faster", { target: target || null });
      while (true) {
        const data = await run.heard();
        if (data && data.length > 1 && data[0] === 0x14) {
          if (data[1] === 4) this.step("coast");
          if (data[1] === 2 || data[1] === 3) {
            waiting = false;
            if (data[1] === 3) throw new Refusal(SPIN_FAILED);
            return {};
          }
        } else if (data?.[0] === 0xff) {
          held = waiting = false;
          throw new Refusal("Another app took over the trainer.");
        }
        // Not every trainer says when to stop. Leave those that do some room.
        const [speed, at] = t.samples.kph ?? [0, 0];
        if (target && speed > target + 1 && t.clock() - at < 3) this.step("coast");
      }
    } finally {
      if (waiting) await t.command(SPIN_DOWN, Uint8Array.of(SPIN_DOWN, 2)).catch(() => {});
      if (held) await t.command(8, frame.stop()).catch(() => {});
    }
  }

  private async zeroBle(run: Run, link: Link): Promise<Result> {
    if (!link.has(METER_POINT)) throw new Refusal(NOT_OFFERED);
    await this.listen(run, link, METER_POINT);
    await link.write(METER_POINT, Uint8Array.of(ZERO_OFFSET));
    while (true) {
      const data = await run.heard();
      if (!data || data.length < 3 || data[0] !== 0x20 || data[1] !== ZERO_OFFSET) continue;
      if (data[2] === 1) return { offset: word(data, 3, true) };
      throw new Refusal(data[2] === 2 || data[2] === 3 ? NOT_OFFERED : ZERO_FAILED);
    }
  }

  private async ask(run: Run, link: AntLink, request: number) {
    link.pages = (page) => run.inbox.push(page);
    await link.calibrate(request);
  }

  private async spinAnt(run: Run, link: AntLink): Promise<Result> {
    const { clock } = this.trainer;
    const since = clock();
    let waiting = true;
    try {
      await this.ask(run, link, ANT_SPIN_DOWN);
      while (true) {
        const page = await run.heard();
        const { step } = this.state!;
        if (!page) {
          if (step === "start" && clock() - since > this.limits.answer)
            throw new Refusal(NO_ANSWER);
        } else if (page[0] === 2 && page[1] & ANT_SPIN_DOWN) {
          const speed = word(page, 4);
          const target = speed && Math.round(speed * 0.036) / 10;
          // Once fast enough, slowing down is what the trainer waits for.
          this.step(page[2] & 0x80 || step === "coast" ? "coast" : "faster", { target });
        } else if (page[0] === 1) {
          waiting = false;
          if (!(page[1] & ANT_SPIN_DOWN))
            throw new Refusal(step === "start" ? NOT_OFFERED : SPIN_FAILED);
          const took = word(page, 6);
          return { seconds: took && Math.round(took / 100) / 10 };
        }
      }
    } finally {
      if (waiting) await link.calibrate(0).catch(() => {});
    }
  }

  private async zeroAnt(run: Run, link: AntLink): Promise<Result> {
    await this.ask(run, link, ANT_ZERO_OFFSET);
    while (true) {
      const page = await run.heard();
      if (page?.[0] !== 1) continue;
      if (page[1] === 0xac) return { offset: word(page, 6, true) };
      if (page[1] === 0xaf) throw new Refusal(ZERO_FAILED);
    }
  }
}
