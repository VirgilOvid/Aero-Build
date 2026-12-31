// Bluetooth fitness profiles, ported from trainer.py and sensors.py.
import { ZAP, ZWIFT_RIDE_SERVICE } from "./inputs.ts";
import { pyRound, pyRound1 } from "./pymath.ts";

const uuid16 = (n: number) =>
  `0000${n.toString(16).padStart(4, "0")}-0000-1000-8000-00805f9b34fb`;

export const FTMS = uuid16(0x1826);
export const CYCLING_POWER = uuid16(0x1818);
export const HEART_RATE = uuid16(0x180d);
export const CSC_SERVICE = uuid16(0x1816);

export const BIKE = uuid16(0x2ad2);
export const CONTROL = uuid16(0x2ad9);
export const FEATURE = uuid16(0x2acc);
export const POWER = uuid16(0x2a63);
export const HEART = uuid16(0x2a37);
export const CSC = uuid16(0x2a5b);
export const TRAINER_STATUS = uuid16(0x2ada);
export const METER_POINT = uuid16(0x2a66);

/** Advertised service -> sensor role, as ROLES in sensors.py. */
export const ROLES: Record<string, string> = {
  [FTMS]: "trainer",
  [CYCLING_POWER]: "power",
  [HEART_RATE]: "belt",
  [CSC_SERVICE]: "combined",
  [ZAP]: "play",
  [ZWIFT_RIDE_SERVICE]: "play",
};

export const METER_ROLES = ["power", "powerB", "powerC"] as const;

export function sensorProfile(role: string): string {
  return (METER_ROLES as readonly string[]).includes(role) ? "power" : role;
}

export type Readings = Partial<Record<"watts" | "rpm" | "kph" | "hr", number>>;

const u16 = (d: Uint8Array, i: number) => d[i] | (d[i + 1] << 8);
const uint = (d: Uint8Array, i: number, size: number) => {
  let v = 0;
  for (let k = size - 1; k >= 0; k--) v = v * 256 + d[i + k];
  return v;
};

/** FTMS Indoor Bike Data (bike_data in trainer.py). Throws on a short packet. */
export function bikeData(data: Uint8Array): Readings {
  if (data.length < 2) throw RangeError("Short packet");
  const flags = u16(data, 0);
  let i = flags & 1 ? 2 : 4;
  const values: Readings = {};
  const fields: [number, number, "rpm" | "watts" | "hr" | null][] = [
    [1, 2, null],
    [2, 2, "rpm"],
    [3, 2, null],
    [4, 3, null],
    [5, 2, null],
    [6, 2, "watts"],
    [7, 2, null],
    [8, 5, null],
    [9, 1, "hr"],
  ];
  for (const [bit, size, key] of fields) {
    if (!(flags & (1 << bit))) continue;
    if (i + size > data.length) throw RangeError("Short packet");
    if (key) {
      let value = uint(data, i, size);
      if (key === "watts" && value >= 0x8000) value -= 0x10000;
      values[key] = Math.max(0, key === "rpm" ? pyRound(value / 2) : value);
    }
    i += size;
  }
  // trainer.update() reads instantaneous speed when the More Data bit is clear.
  if (!(data[0] & 1)) {
    if (data.length < 4) throw RangeError("Short packet");
    values.kph = u16(data, 2) / 100;
  }
  return values;
}

/** Heart Rate Measurement (Trainer.pulse). Returns undefined if too short. */
export function heartRate(data: Uint8Array): number | undefined {
  const wide = data.length ? data[0] & 1 : 0;
  if (data.length < 2 + wide) return undefined;
  return wide ? u16(data, 1) : data[1];
}

/** Fitness Machine Feature: which target modes the trainer accepts. */
export function ftmsFeatures(data: Uint8Array) {
  if (data.length < 8) return null;
  const targets = uint(data, 4, 4);
  return {
    erg: Boolean(targets & 8),
    grade: Boolean(targets & (1 << 13)),
    resistance: Boolean(targets & 4),
  };
}

/** Cycling Power and CSC revolution counters (Revolutions in sensors.py). */
export class Revolutions {
  previous: Record<string, [number, number, number]> = {};

  parse(data: Uint8Array, power: boolean, wheel: number, now: number): Readings {
    const result: Readings = {};
    let flags: number;
    let i: number;
    if (power) {
      if (data.length < 4) throw RangeError("Short packet");
      const raw = u16(data, 0);
      const watts = u16(data, 2);
      result.watts = Math.max(0, watts >= 0x8000 ? watts - 0x10000 : watts);
      i = 4 + (raw & 1 ? 1 : 0) + 2 * (raw & 4 ? 1 : 0);
      flags = (raw >> 4) & 3;
    } else {
      if (!data.length) throw RangeError("Short packet");
      flags = data[0];
      i = 1;
    }
    const counters: [number, "kph" | "rpm", number, number][] = [
      [1, "kph", 4, power ? 2048 : 1024],
      [2, "rpm", 2, 1024],
    ];
    for (const [bit, key, size, ticks] of counters) {
      if (!(flags & bit)) continue;
      if (i + size + 2 > data.length) throw RangeError("Short packet");
      const turns = uint(data, i, size);
      const event = u16(data, i + size);
      i += size + 2;
      const last = this.previous[key];
      if (last && now - last[2] < 60) {
        const delta = (event - last[1]) & 65535;
        const change = (turns - last[0]) % 2 ** (size * 8);
        const wrapped = change < 0 ? change + 2 ** (size * 8) : change;
        if (!delta || !wrapped) {
          if (now - last[2] >= 3) result[key] = 0;
          continue;
        }
        const rate =
          ((wrapped * ticks) / delta) * (bit === 2 ? 60 : wheel * 3.6);
        if (rate <= (bit === 2 ? 260 : 160))
          result[key] = bit === 1 ? pyRound1(rate) : pyRound(rate);
      }
      this.previous[key] = [turns, event, now];
    }
    return result;
  }
}

/** FTMS control point frames, as Trainer.command() sends them. */
export const control = {
  request: () => Uint8Array.of(0),
  start: () => Uint8Array.of(7),
  stop: () => Uint8Array.of(8, 1),
  power: (watts: number) => Uint8Array.of(5, watts & 255, (watts >> 8) & 255),
  resistance: (percent: number) => {
    const v = pyRound(percent * 10);
    return Uint8Array.of(4, v & 255, (v >> 8) & 255);
  },
  grade: (percent: number) => {
    const v = pyRound(percent * 100) & 0xffff;
    return Uint8Array.of(17, 0, 0, v & 255, v >> 8, 40, 51);
  },
};
