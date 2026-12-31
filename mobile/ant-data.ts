// ANT+ device profiles, ported from ant.py: sensor pages and FE-C control pages.
import { MANUFACTURERS } from "./manufacturers.ts";
import type { Readings } from "./protocol.ts";
import { pyRound, pyRound1 } from "./pymath.ts";
import { Refusal } from "./trainer.ts";

/** ANT+ device type -> sensor role. */
export const TYPES: Record<number, string> = {
  17: "trainer",
  11: "power",
  120: "belt",
  121: "combined",
  122: "cadence",
  123: "speed",
};
/** Message period in 1/32768 s. Type 0 is a scan. */
export const PERIOD: Record<number, number> = {
  17: 8192,
  11: 8182,
  120: 8070,
  121: 8086,
  122: 8102,
  123: 8118,
  0: 8070,
};
export const LABEL: Record<number, string> = {
  17: "FE-C trainer",
  11: "Power",
  120: "Heart rate",
  121: "Speed + cadence",
  122: "Cadence",
  123: "Speed",
};

export const manufacturer = (code: number) => MANUFACTURERS[code] ?? "";

const u16 = (d: Uint8Array, i: number) => d[i] | (d[i + 1] << 8);

/** Use consecutive event counters, as the first packet is a lifetime total. */
export class AntData {
  type: number;
  previous: Record<string, [number, number, number]> = {};

  constructor(type: number) {
    this.type = type;
  }

  /** `wheel` is the circumference in metres, `now` a time in seconds. */
  parse(d: Uint8Array, wheel: number, now: number): Readings {
    const values: Readings = {};
    if (d.length < 8) return values;
    if (this.type === 17) {
      if (d[0] === 25) {
        const watts = u16(d, 5) & 4095;
        if (watts !== 4095) values.watts = watts;
        if (d[2] !== 255) values.rpm = d[2];
      }
      if (d[0] === 16) {
        const speed = u16(d, 4);
        if (speed !== 65535) values.kph = pyRound1(speed * 0.0036);
        if (d[6] > 0 && d[6] < 255) values.hr = d[6];
      }
    }
    if (this.type === 120 && d[7] > 0 && d[7] < 255) values.hr = d[7];
    if (this.type === 11 && d[0] === 16) {
      const watts = u16(d, 6);
      if (watts !== 65535) values.watts = watts;
      if (d[3] !== 255) values.rpm = d[3];
    }
    const counters: Record<number, ["rpm" | "kph", number][]> = {
      121: [
        ["rpm", 0],
        ["kph", 4],
      ],
      122: [["rpm", 4]],
      123: [["kph", 4]],
    };
    for (const [metric, i] of counters[this.type] ?? []) {
      const event = u16(d, i);
      const total = u16(d, i + 2);
      const last = this.previous[metric];
      if (last && now - last[2] < 60) {
        const ticks = (event - last[0]) & 65535;
        if (!ticks) {
          if (now - last[2] >= 3) values[metric] = 0;
          continue;
        }
        const delta = (total - last[1]) & 65535;
        const rate = ((delta * 1024) / ticks) * (metric === "rpm" ? 60 : wheel * 3.6);
        if (rate <= (metric === "rpm" ? 260 : 160))
          values[metric] = metric === "rpm" ? pyRound(rate) : pyRound1(rate);
      }
      this.previous[metric] = [event, total, now];
    }
    return values;
  }
}

/** The FE-C control page for a target. */
/** Page 1. An FE-C trainer reads a temperature and a zero where a meter has no field. */
export const calibrationPage = (kind: string, request: number) =>
  [1, request, kind === "trainer" ? 0 : 255, 255, 255, 255, 255, 255];

export function fec(mode: string, value: number): number[] {
  if (mode === "erg" && value >= 1 && value <= 2000) {
    const v = pyRound(value * 4);
    return [49, 255, 255, 255, 255, 255, v & 255, v >> 8];
  }
  if (mode === "grade" && value >= -10 && value <= 15) {
    const v = pyRound((value + 200) * 100);
    return [51, 255, 255, 255, 255, v & 255, v >> 8, 255];
  }
  if (mode === "resistance" && value >= 0 && value <= 100)
    return [48, 255, 255, 255, 255, 255, 255, pyRound(value * 2)];
  throw new Refusal("Unsupported ANT+ target");
}
