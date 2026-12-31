// PowerBuffer and PowerMatch, ported line for line from sensors.py.
// tests/vectors/powermatch.json holds outputs of the Python classes that this
// port must reproduce exactly.
import { mean, median, pyRound, pyRound1 } from "./pymath.ts";

type Pair = [number, number];

export type RoleFrame = { mean: number | null; events: Pair[] };

/** Power at monotonic receipt times, independent of the UI heartbeat. */
export class PowerBuffer {
  points: Pair[] = [];

  add(stamp: number, watts: number) {
    while (this.points.length && stamp - this.points[0][0] > 8)
      this.points.shift();
    this.points.push([stamp, watts]);
    if (this.points.length > 256) this.points.shift();
  }

  average(start: number, end: number): number | null {
    // A notification represents the period since the previous one.
    // Clip at both boundaries. Hold only a short unfinished tail.
    if (!this.points.length || end <= start || this.points[0][0] > start)
      return null;
    let previous = this.points[0][0];
    let total = 0;
    for (const [stamp, watts] of this.points) {
      if (stamp > start) {
        if (stamp - previous > 1.8) return null;
        total += (Math.min(end, stamp) - Math.max(start, previous)) * watts;
        if (stamp >= end) return total / (end - start);
      }
      previous = stamp;
    }
    if (end - previous > 1.8) return null;
    const last = this.points[this.points.length - 1][1];
    return (total + (end - Math.max(start, previous)) * last) / (end - start);
  }

  frame(start: number, end: number): RoleFrame {
    const value = this.average(start, end);
    return {
      mean: value === null ? null : pyRound1(value),
      events: this.points
        .filter(([t]) => start < t && t <= end)
        .map(([t, w]) => [pyRound((t - end) * 1000), w]),
    };
  }
}

/** Seconds to settle, fast observations, slow horizon, review spacing, max step. */
export const PROFILES: Record<string, [number, number, number, number, number]> = {
  smooth: [7, 5, 25, 5, 1],
  balanced: [5, 5, 20, 4, 2],
  responsive: [4, 4, 15, 3, 3],
};

// Seconds a hold can shape the correction, and how strongly the fit prefers
// a proportional difference (watts squared of spread between the holds).
const MEMORY = 300;
const PRIOR = 2000;

/** Adjust the ERG setpoint. Only repeated, settled discrepancies qualify. */
export class PowerMatch {
  delay: number;
  fast: number;
  horizon: number;
  period: number;
  step: number;
  ratio = 0;
  lastActive: number | null = null;
  learned: [number, number, number] | null = null;
  holds: [number, number, number][] = [];
  plan: number | null = null;
  previous: Pair | null = null;
  cadence: number | null = null;
  offset = 0;
  window: [number, number, number, number | null][] = [];
  settle = 0;
  review = 0;
  phase = "settling";

  constructor(profile = "balanced") {
    [this.delay, this.fast, this.horizon, this.period, this.step] =
      PROFILES[profile];
  }

  /** Release segment state. The trainer scopes the ratio to one ride and pair. */
  pause() {
    this.plan = this.previous = this.cadence = null;
    this.offset = 0;
    this.window = [];
    this.settle = this.review = 0;
    this.phase = "settling";
  }

  static bounded(target: number, value: number) {
    const limit = Math.min(20, pyRound(target * 0.08));
    return Math.max(-limit, Math.min(limit, 2000 - target, value)) || 0;
  }

  /** Keep a verified difference. The newest replaces others near its target. */
  private note(target: number, bias: number, now: number) {
    this.learned = [target, bias, now];
    this.holds = this.holds.filter(
      ([p, , t]) => Math.abs(p - target) > target * 0.03 && now - t < MEMORY,
    );
    this.holds.push(this.learned);
  }

  /** The difference to expect at a new target, or null from one hold.
   *
   * One hold cannot tell a fixed difference from a proportional one. Holds
   * at different targets can. Fit a line through them, pulled towards a
   * proportional difference until they lie tens of watts apart. Older holds
   * count for less, because the difference drifts as a trainer warms up. */
  fit(target: number, now: number): number | null {
    let weight = 0;
    let watts = 0;
    let bias = 0;
    const rows = this.holds
      .map(([p, b, t]) => [1 - (now - t) / MEMORY, p, b])
      .filter(([w]) => w > 0);
    if (rows.length < 2) return null;
    for (const [w, p, b] of rows) {
      weight += w;
      watts += w * p;
      bias += w * b;
    }
    watts /= weight;
    bias /= weight;
    let spread = PRIOR;
    let slope = (PRIOR * bias) / watts;
    for (const [w, p, b] of rows) {
      spread += w * (p - watts) * (p - watts);
      slope += w * (p - watts) * (b - bias);
    }
    return bias + (slope / spread) * (target - watts);
  }

  private hold(target: number) {
    this.phase = "holding";
    return target + this.offset;
  }

  correct(
    target: number,
    trainer: number,
    meter: number,
    now: number,
    {
      stamps = null,
      cadence = null,
      aligned = true,
    }: { stamps?: Pair | null; cadence?: number | null; aligned?: boolean } = {},
  ): number {
    if (this.lastActive !== null && now - this.lastActive > 120) {
      this.ratio = 0;
      this.holds = [];
      this.learned = this.lastActive = null;
      this.pause();
    }
    const coasting = Math.min(trainer, meter) < 30;
    if (!coasting) this.lastActive = now;
    if (target !== this.plan) {
      this.pause();
      this.plan = target;
      // Scale the last correction to the target, or replace it with the
      // fit. Without a correction there is nothing to carry.
      const fit = this.fit(target, now);
      if (this.ratio && fit !== null)
        this.ratio = PowerMatch.bounded(target, fit) / target;
      this.offset = PowerMatch.bounded(target, pyRound(this.ratio * target));
      this.settle = this.review = now + this.delay;
      return target + this.offset;
    }
    if (coasting) {
      this.window = [];
      this.previous = this.cadence = null;
      this.settle = now + this.delay;
      this.phase = "settling";
      return target + this.offset;
    }

    const times: Pair = stamps ?? [now, now];
    const previous = this.previous;
    if (
      !aligned ||
      now - Math.min(...times) > 1.8 ||
      Math.abs(times[0] - times[1]) > 1.2 ||
      (previous && times.some((t, k) => t <= previous[k]))
    )
      return this.hold(target);

    this.previous = times;
    const jump =
      cadence !== null &&
      this.cadence !== null &&
      Math.abs(cadence - this.cadence) > 8;
    this.cadence = cadence;
    if (jump || (cadence !== null && cadence < 40)) {
      this.settle = now + 5;
      this.window = [];
    }
    if (now < this.settle) {
      this.phase = "settling";
      return target + this.offset;
    }

    if (this.window.length && now - this.window[this.window.length - 1][0] > 2.5)
      this.window = [];
    this.window = this.window.filter((p) => now - p[0] < this.horizon);
    this.window.push([
      now,
      trainer - meter,
      trainer - target - this.offset,
      cadence,
    ]);
    this.phase = "sampling";
    if (now < this.review || this.window.length < this.fast)
      return target + this.offset;

    const recent = this.window.slice(-this.fast);
    const rpm = recent.map((p) => p[3]).filter((v) => v !== null);
    if (now - recent[0][0] > this.fast + 0.5) return this.hold(target);
    if (
      (rpm.length && Math.max(...rpm) - Math.min(...rpm) > 5) ||
      recent.some((p) => Math.abs(p[2]) > Math.max(12, target * 0.08))
    )
      return this.hold(target);

    // Fast path requires consistent evidence on every sample. A previously
    // verified offset may lower the threshold, never bypass verification.
    const deadband = Math.max(2, target * 0.015);
    const fast = recent.map((p) => p[1]);
    let bias = mean(fast);
    let known = false;
    if (this.learned) {
      const [plan, estimate, when] = this.learned;
      known =
        now - when <= 120 &&
        Math.abs(plan - target) <= plan * 0.3 &&
        Math.abs(estimate - bias) <= Math.max(3, target * 0.02);
    }
    const threshold = known ? deadband : Math.max(14, target * 0.07);
    let direction = bias > this.offset ? 1 : -1;
    const quick =
      now - recent[0][0] >= this.fast - 1.5 &&
      Math.max(...fast) - Math.min(...fast) <= Math.max(8, target * 0.05) &&
      fast.every((v) => (v - this.offset) * direction > threshold);
    if (!quick) {
      if (this.window.length < 12 || now - this.window[0][0] < 11)
        return target + this.offset;
      // Clip isolated spikes around the median before comparing halves.
      const errors = this.window.map((p) => p[1]);
      const center = median(errors);
      const spread = Math.max(9, target * 0.065);
      const near = errors.filter((v) => Math.abs(v - center) <= spread).length;
      let checks: number[];
      if (near * 3 < errors.length * 2) {
        // Uneven pedal strokes can mask a persistent bias. Require three
        // independent five-sample averages to agree before adjusting.
        if (
          errors.length < 15 ||
          mean(errors.map((v) => Math.abs(v - center))) > target * 0.15
        )
          return this.hold(target);
        const tail = errors.slice(-15);
        checks = [0, 5, 10].map((i) => mean(tail.slice(i, i + 5)));
        if (Math.max(...checks) - Math.min(...checks) > spread)
          return this.hold(target);
        bias = mean(checks);
      } else {
        const clipped = errors.map((v) =>
          Math.max(center - spread, Math.min(center + spread, v)),
        );
        const mid = clipped.length >> 1;
        checks = [mean(clipped.slice(0, mid)), mean(clipped.slice(mid)), mean(fast)];
        bias = mean(clipped);
      }
      if (Math.abs(bias - this.offset) <= deadband) {
        if (checks.every((v) => Math.abs(v - bias) <= deadband))
          this.note(target, bias, now);
        this.phase = "steady";
        return target + this.offset;
      }
      direction = bias > this.offset ? 1 : -1;
      if (checks.some((v) => (v - this.offset) * direction <= deadband))
        return this.hold(target);
    }

    if (Math.abs(bias) > Math.max(40, target * 0.22)) return this.hold(target);
    if (
      this.window.length >= 12 &&
      Math.abs(median(this.window.map((p) => p[1])) - bias) <= deadband
    )
      this.note(target, bias, now);
    this.review = now + this.period;
    const step = Math.max(
      -this.step,
      Math.min(this.step, pyRound((bias - this.offset) * 0.5)),
    );
    const offset = PowerMatch.bounded(target, this.offset + step);
    this.phase = offset !== this.offset ? "adjusting" : "holding";
    // Only a real adjustment updates the ratio. Repeated rounding at
    // short targets must not accumulate error across a ramp.
    if (offset !== this.offset) this.ratio = offset / target;
    this.offset = offset;
    return target + offset;
  }
}
