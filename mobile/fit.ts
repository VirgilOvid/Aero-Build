// FIT export, as fit_bytes() in storage.py. The desktop uses fit_tool. This
// writes the same bytes for the seven message types a ride needs.
import { localDay, toBase64 } from "./files.ts";
import { pyRound } from "./pymath.ts";
import { Refusal } from "./trainer.ts";

/** Milliseconds, watts, heart rate, cadence, km/h. The rest stays in Aero. */
export type Sample = [number, ...(number | null | undefined)[]];

// Size in bytes and base type.
const ENUM = [1, 0x00] as const;
const U8 = [1, 0x02] as const;
const U16 = [2, 0x84] as const;
const U32 = [4, 0x86] as const;
type Field = [id: number, type: readonly [number, number], value: number | null | undefined];

const CYCLING = 2;
const INDOOR_CYCLING = 6;
const START = 0;
const STOP_ALL = 4;

const CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800,
  0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
];

function checksum(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data)
    for (const nibble of [byte & 15, byte >> 4])
      crc = (crc >> 4) ^ CRC_TABLE[crc & 15] ^ CRC_TABLE[nibble];
  return crc;
}

/** FIT counts seconds from the end of 1989. */
const time = (ms: number) => pyRound((ms - 631065600000) * 0.001);
const thousandths = (value: number) => pyRound(value * 1000);

function writer() {
  const out: number[] = [];
  let shape = "";
  const put = (value: number, size: number) => {
    for (let i = 0; i < size; i++) out.push(Math.floor(value / 2 ** (8 * i)) & 255);
  };
  return {
    message(global: number, fields: Field[]) {
      const present = fields.filter((f) => f[2] != null);
      // A definition holds until a message with other fields needs a new one.
      const next = global + ":" + present.map((f) => f[0]).join();
      if (next !== shape) {
        shape = next;
        out.push(0x40, 0, 0);
        put(global, 2);
        out.push(present.length);
        for (const [id, type] of present) out.push(id, ...type);
      }
      out.push(0);
      for (const [, [size], value] of present) {
        const whole = Math.trunc(value!);
        if (!(whole >= 0 && whole < 2 ** (8 * size)))
          throw new Refusal("This ride has a reading that FIT can't hold. Export TCX instead.");
        put(whole, size);
      }
    },
    file() {
      const header = [12, 0x20, 0, 0, 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54];
      const data = new Uint8Array(header.length + out.length + 2);
      data.set(header);
      const view = new DataView(data.buffer);
      view.setUint16(2, 21222, true); // Profile 21.222, the one fit_tool uses.
      view.setUint32(4, out.length, true);
      data.set(out, header.length);
      view.setUint16(data.length - 2, checksum(data.subarray(0, -2)), true);
      return data;
    },
  };
}

const average = (values: number[]) =>
  values.length ? pyRound(values.reduce((a, b) => a + b, 0) / values.length) : null;
const highest = (values: number[]) =>
  values.length ? values.reduce((a, b) => Math.max(a, b)) : null;

export function fitBytes(samples: Sample[]): Uint8Array<ArrayBuffer> {
  if (!samples?.length) throw new Refusal("No samples recorded");
  const { message, file } = writer();
  const start = samples[0][0] - 1000;
  const end = samples[samples.length - 1][0];
  const timer = (ms: number, type: number) =>
    message(21, [[253, U32, time(ms)], [0, ENUM, 0], [1, ENUM, type]]);

  message(0, [[0, ENUM, 4], [1, U16, 255], [2, U16, 1], [4, U32, time(start)]]);
  let previous = start;
  const watts: number[] = [];
  const beats: number[] = [];
  const cadences: number[] = [];
  for (const [ms, power, hr, rpm, kph] of samples) {
    const paused = ms - previous > 1800;
    if (paused) timer(previous, STOP_ALL);
    if (previous === start || paused) timer(ms - 1000, START);
    // FIT reserves 0xff for an invalid cadence.
    const cadence = rpm != null && rpm >= 0 && rpm < 255 ? pyRound(rpm) : null;
    if (power != null && power >= 0) watts.push(pyRound(power));
    if (hr != null && hr > 0 && hr < 255) beats.push(pyRound(hr));
    if (cadence) cadences.push(cadence);
    message(20, [
      [253, U32, time(ms)],
      [3, U8, hr],
      [4, U8, cadence],
      [6, U16, kph != null && kph >= 0 && kph < 230 ? thousandths(kph / 3.6) : null],
      [7, U16, power],
    ]);
    previous = ms;
  }
  timer(end, STOP_ALL);

  const day: Field[] = [[253, U32, time(end)], [2, U32, time(start)]];
  const length: Field[] = [
    [7, U32, thousandths((end - start) / 1000)],
    [8, U32, samples.length * 1000],
  ];
  const totals = (first: number): Field[] => [
    [first, U8, average(beats)],
    [first + 1, U8, highest(beats)],
    [first + 2, U8, average(cadences)],
    [first + 3, U8, highest(cadences)],
    [first + 4, U16, average(watts)],
    [first + 5, U16, highest(watts)],
  ];
  // Lap, session, activity.
  message(19, [...day, ...length, ...totals(15), [25, ENUM, CYCLING]]);
  message(18, [
    ...day,
    [5, ENUM, CYCLING],
    [6, ENUM, INDOOR_CYCLING],
    ...length,
    ...totals(16),
    [25, U16, 0],
    [26, U16, 1],
  ]);
  message(34, [day[0], [0, U32, samples.length * 1000], [1, U16, 1]]);
  return file();
}

/** For example 2026-12-19_Sweet_Spot_3x12.fit. */
export function fitFilename(dateLabel: unknown, name: unknown, today = localDay()): string {
  const day = String(dateLabel || "").replace(/[^0-9-]/g, "").slice(0, 10) || today;
  const slug = String(name || "Indoor_Ride")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return `${day}_${slug || "Indoor_Ride"}.fit`;
}

/** The `fit` operation in aero.py. */
export function fitExport(ride: Record<string, any> | null) {
  if (!ride) throw new Refusal("Recording not found");
  const log = ride.log ?? {};
  return {
    fit: toBase64(fitBytes(ride.samples)),
    filename: log.fitFilename || fitFilename(log.dateLabel, log.name),
    // The desktop also keeps a folder of FIT files. The phone has none.
    fitDir: "",
    fitFile: null,
  };
}
