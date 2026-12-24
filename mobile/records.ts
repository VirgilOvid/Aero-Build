// Ride recordings, as record() in storage.py. Ride logs have their own table,
// so listing them doesn't load every sample of every ride.
import type { Change, Store } from "./store.ts";
import { Refusal } from "./trainer.ts";

type Entry = { updated: number; log: Record<string, any> };

/** In the library table: the rides that the rider deleted, so that a sync with the
 * computer doesn't bring them back. */
const DELETED = "deletedRides";
export const deletedRides = async (store: Store): Promise<string[]> =>
  (await store.get("library", DELETED)) ?? [];

/** The changes that delete these rides. */
export async function removeRides(store: Store, ids: string[]): Promise<Change[]> {
  const deleted = new Set([...(await deletedRides(store)), ...ids]);
  return [
    ...ids.flatMap((id): Change[] => [
      { table: "rides", key: id },
      { table: "logs", key: id },
    ]),
    { table: "library", key: DELETED, value: [...deleted] },
  ];
}

/** The change for rides that are here again, if they had been deleted. */
export async function keepRides(store: Store, ids: string[]): Promise<Change[]> {
  const deleted = await deletedRides(store);
  const left = deleted.filter((id) => !ids.includes(id));
  return left.length < deleted.length ? [{ table: "library", key: DELETED, value: left }] : [];
}

export function createRecords(store: Store, now: () => number = Date.now) {
  let sequence = 0;
  return async function record(body: Record<string, any>) {
    const id: string = body.id ?? "";
    const action = body.action;
    if (action === "put" || action === "finish") {
      const log = id === "pending" ? undefined : body.data?.log;
      const changes: Change[] = [
        { table: "rides", key: id, value: body.data },
        {
          table: "logs",
          key: id,
          // Same-millisecond writes still sort in order.
          value: log && { updated: now() * 1000 + (sequence++ % 1000), log },
        },
      ];
      if (action === "finish" && log) changes.push({ table: "rides", key: "pending" });
      // A ride from Intervals.icu can count again after it didn't.
      if (log) changes.push(...(await keepRides(store, [id])));
      await store.write(changes);
    } else if (action === "delete") {
      // The unfinished ride is thrown away, not deleted from the history.
      await store.write(
        id === "pending" ? [{ table: "rides", key: id }] : await removeRides(store, [id]),
      );
    } else if (action === "deleted") {
      return deletedRides(store);
    } else if (action === "get") {
      return (await store.get("rides", id)) ?? null;
    } else if (action === "logs") {
      const rows: Entry[] = await store.all("logs");
      rows.sort((a, b) => b.updated - a.updated);
      return rows
        .map((r) => r.log)
        .sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
    } else {
      throw new Refusal("Invalid recording operation");
    }
    return true;
  };
}

/** Move rides saved by the first Android builds out of localStorage. */
export async function migrateRecords(store: Store, old: Storage) {
  const prefix = "aero:record:";
  const keys = Object.keys(old).filter((k) => k.startsWith(prefix));
  for (const key of keys) {
    const id = key.slice(prefix.length);
    let entry: { updated: number; data: any };
    try {
      entry = JSON.parse(old.getItem(key)!);
    } catch {
      continue; // Damaged. Leave it, and move the others.
    }
    const { updated, data } = entry;
    const log = id === "pending" ? undefined : data?.log;
    await store.write([
      { table: "rides", key: id, value: data },
      { table: "logs", key: id, value: log && { updated, log } },
    ]);
    // Only after the database has it.
    old.removeItem(key);
  }
}
