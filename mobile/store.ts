// On-device database (IndexedDB). localStorage holds about 5 MB, which is two
// hour-long rides.
import { Refusal } from "./trainer.ts";

const TABLES = ["rides", "logs", "library"] as const;
export type Table = (typeof TABLES)[number];
/** A change without a value deletes the key. */
export type Change = { table: Table; key: string; value?: unknown };

export interface Store {
  get(table: Table, key: string): Promise<any>;
  all(table: Table): Promise<any[]>;
  keys(table: Table): Promise<string[]>;
  /** Apply every change, or none of them. */
  write(changes: Change[]): Promise<void>;
}

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export function openStore(name = "aero"): Store {
  let database: Promise<IDBDatabase> | null = null;
  const open = () =>
    (database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        for (const table of TABLES) request.result.createObjectStore(table);
      };
      request.onsuccess = () => {
        // Android can close the database, for example when storage runs low.
        request.result.onclose = () => (database = null);
        resolve(request.result);
      };
      request.onerror = () => {
        database = null;
        reject(request.error);
      };
    }));
  const read = async (table: Table) =>
    (await open()).transaction(table).objectStore(table);
  return {
    get: async (table, key) => answer((await read(table)).get(key)),
    all: async (table) => answer((await read(table)).getAll()),
    keys: async (table) => (await answer((await read(table)).getAllKeys())) as string[],
    async write(changes) {
      const tables = [...new Set(changes.map((c) => c.table))];
      if (!tables.length) return;
      // "strict" waits for the disk, so a saved ride survives a dead battery.
      const work = (await open()).transaction(tables, "readwrite", {
        durability: "strict",
      });
      await new Promise<void>((resolve, reject) => {
        work.oncomplete = () => resolve();
        work.onabort = () =>
          reject(
            work.error?.name === "QuotaExceededError"
              ? new Refusal("This phone is out of storage space")
              : work.error,
          );
        try {
          for (const { table, key, value } of changes)
            if (value === undefined) work.objectStore(table).delete(key);
            else work.objectStore(table).put(value, key);
        } catch (e) {
          reject(e); // A value that can't be stored. Undo the ones before it.
          work.abort();
        }
      });
    },
  };
}
