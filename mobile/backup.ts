// Backup and restore: one gzip file with a line of JSON per ride. Only one ride
// is in memory at a time, because 200 long rides are several hundred megabytes.
import type { Row } from "./catalog.ts";
import type { Change, Store } from "./store.ts";
import { Refusal } from "./errors.ts";
import { deletedRides, keepRides } from "./records.ts";
import { noteItems, saveSettings } from "../shared/account.ts";
import { object, readRide, readSettings, readWorkout, SETTINGS, text, type Ride } from "../shared/checks.ts";

const VERSION = 1;
/** In the library table while a restore runs, so that the next start can undo one
 * that was cut short, or finish one that was done but for the settings. */
const JOURNAL = "restore";
type Journal = { rides?: string[]; settings?: Record<string, unknown> };

const DAMAGED = "This isn't an Aero backup, or the file is damaged. Nothing was changed.";
// A 12-hour ride is about 20 million characters.
const MAX_LINE = 64_000_000;

type Part = { ride?: Ride; workout?: Row; settings?: Record<string, any> };

export type Contents = {
  created: string;
  rides: number;
  /** Rides that this phone doesn't have. */
  newRides: string[];
  workouts: number;
  newWorkouts: number;
  settings: boolean;
  /** Rides and workouts with missing or impossible values. */
  unreadable: number;
};

const saved = (storage: Storage, key: string) => {
  try {
    return JSON.parse(storage.getItem("aero:" + key) ?? "null");
  } catch {
    return null;
  }
};
const workoutsOf = async (store: Store): Promise<Record<string, Row>> =>
  (await store.get("library", "Local")) ?? {};

export type Options = { signal?: AbortSignal; onRide?: (done: number, total: number) => void };

async function* contents(store: Store, storage: Storage, { signal, onRide }: Options) {
  yield { aero: "backup", version: VERSION, created: new Date().toISOString() };
  yield { settings: Object.fromEntries(SETTINGS.map((key) => [key, saved(storage, key)])) };
  for (const workout of Object.values(await workoutsOf(store))) yield { workout };
  const ids = await store.keys("logs");
  for (const [i, id] of ids.entries()) {
    signal?.throwIfAborted();
    const [data, entry] = await Promise.all([store.get("rides", id), store.get("logs", id)]);
    if (data && entry) yield { ride: { id, updated: entry.updated, data } };
    onRide?.(i + 1, ids.length);
  }
}

export function createBackup(
  store: Store,
  storage: Storage,
  options: Options = {},
): ReadableStream<Uint8Array> {
  const lines = contents(store, storage, options);
  const encoder = new TextEncoder();
  const text = new ReadableStream<BufferSource>(
    {
      async pull(controller) {
        const { value, done } = await lines.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
      },
      cancel: async () => void (await lines.return()),
    },
    // Read a ride only when the previous one has been written.
    { highWaterMark: 0 },
  );
  return text.pipeThrough(new CompressionStream("gzip"));
}

async function* lines(file: Blob, signal?: AbortSignal): AsyncGenerator<any> {
  const reader = (file.stream() as ReadableStream<BufferSource>)
    .pipeThrough(new DecompressionStream("gzip") as TransformStream<BufferSource, BufferSource>)
    .pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
    .getReader();
  let line = "";
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      signal?.throwIfAborted();
      const [rest, ...next] = part.value.split("\n");
      line += rest;
      for (const start of next) {
        yield JSON.parse(line);
        line = start;
      }
      if (line.length > MAX_LINE) throw new Refusal(DAMAGED);
    }
    if (line) throw new Refusal(DAMAGED);
  } catch (e) {
    signal?.throwIfAborted();
    throw e instanceof Refusal ? e : new Refusal(DAMAGED);
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** The header, then every part. `null` is a ride or workout that can't be used. */
async function* read(file: Blob, signal?: AbortSignal): AsyncGenerator<Part | string | null> {
  let started = false;
  for await (const line of lines(file, signal)) {
    if (!started) {
      if (line?.aero !== "backup" || !Number.isInteger(line.version)) throw new Refusal(DAMAGED);
      if (line.version > VERSION)
        throw new Refusal("This backup is from a newer version of Aero. Update the app first.");
      started = true;
      yield text(40)(line.created) ? line.created : "";
    } else if (object(line?.ride)) {
      const ride = readRide(line.ride);
      yield ride && { ride };
    } else if (object(line?.workout)) {
      const workout = readWorkout(line.workout);
      yield workout && { workout };
    } else if (object(line?.settings)) yield { settings: readSettings(line.settings) };
  }
  if (!started) throw new Refusal(DAMAGED);
}

/** Read the whole file and change nothing. */
export async function checkBackup(
  store: Store,
  file: Blob,
  signal?: AbortSignal,
): Promise<Contents> {
  const onPhone = new Set(await store.keys("logs"));
  const local = await workoutsOf(store);
  const rides = new Set<string>();
  const workouts = new Set<string>();
  const result = { created: "", settings: false, unreadable: 0 };
  for await (const part of read(file, signal)) {
    if (typeof part === "string") result.created = part;
    else if (!part) result.unreadable++;
    else if (part.ride) rides.add(part.ride.id);
    else if (part.workout) workouts.add(part.workout.id!);
    else if (part.settings) result.settings = Object.keys(part.settings).length > 0;
  }
  return {
    ...result,
    rides: rides.size,
    newRides: [...rides].filter((id) => !onPhone.has(id)),
    workouts: workouts.size,
    newWorkouts: [...workouts].filter((id) => !(id in local)).length,
  };
}

/** Add what this phone doesn't have. What it has stays, so nothing newer is lost.
 * A ride shows up only once its log is there, and the logs, the workouts and the
 * settings go in together at the end. */
export async function restoreBackup(
  store: Store,
  storage: Storage,
  file: Blob,
  found: Contents,
  { settings, signal, onRide }: Options & { settings: boolean },
) {
  await settleRestore(store, storage);
  const onPhone = new Set(await store.keys("logs"));
  const missing = new Set(found.newRides.filter((id) => !onPhone.has(id)));
  const total = missing.size;
  const journal = (value?: Journal): Change => ({ table: "library", key: JOURNAL, value });
  await store.write([journal({ rides: [...missing] })]);
  try {
    const logs: Change[] = [];
    const workouts: Record<string, Row> = {};
    let next: Record<string, any> | undefined;
    for await (const part of read(file, signal)) {
      if (!part || typeof part === "string") continue;
      if (part.workout) workouts[part.workout.id!] = part.workout;
      if (part.settings && settings) next = part.settings;
      // delete() is false for a ride that is here already, or twice in the file.
      if (part.ride && missing.delete(part.ride.id)) {
        const { id, updated, data } = part.ride;
        await store.write([{ table: "rides", key: id, value: data }]);
        logs.push({ table: "logs", key: id, value: { updated, log: data.log } });
        onRide?.(logs.length, total);
      }
    }
    if (missing.size) throw new Refusal(DAMAGED);
    if (next) next.profile = { ...saved(storage, "profile"), ...next.profile };
    signal?.throwIfAborted();
    const local = await workoutsOf(store);
    const restored = logs.map((change) => change.key);
    const deleted = new Set(await deletedRides(store));
    await store.write([
      ...logs,
      ...(await keepRides(store, restored)),
      { table: "library", key: "Local", value: { ...workouts, ...local } },
      journal(next && { settings: next }),
    ]);
    // The rider may have removed one of these from the account.
    noteItems(storage, [
      ...restored.filter((id) => deleted.has(id)).map((id) => "ride/" + id),
      ...Object.keys(workouts).filter((id) => !(id in local)).map((id) => "workout/" + id),
    ]);
  } catch (e) {
    // If this fails too, the next start tries again.
    await settleRestore(store, storage).catch(() => {});
    throw e;
  }
  await settleRestore(store, storage);
}

/** Undo a restore that was cut short, or finish one. Runs before the screens start. */
export async function settleRestore(store: Store, storage: Storage) {
  const journal: Journal | undefined = await store.get("library", JOURNAL);
  if (!journal) return;
  const undo: Change[] = [];
  if (journal.settings) {
    // The space game only ever adds to its log book. So an older one takes nothing away,
    // here or on the rider's other devices.
    const { space, ...settings } = journal.settings;
    const book = saved(storage, "space");
    saveSettings(storage, space || book ? { ...settings, space: { ...(space as object), ...book } } : settings);
  } else {
    const complete = new Set(await store.keys("logs"));
    for (const id of journal.rides ?? [])
      if (!complete.has(id)) undo.push({ table: "rides", key: id });
  }
  await store.write([...undo, { table: "library", key: JOURNAL }]);
}
