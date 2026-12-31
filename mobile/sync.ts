// Copies rides and imported workouts to and from the rider's computer (sync.py).
// The computer listens on the home network once the rider turns that on there.
// This phone starts every sync, and talks only to the certificate it paired with.
import { readRide, readWorkout } from "../shared/checks.ts";
import type { Row } from "./catalog.ts";
import type { LocalNetwork } from "./coach.ts";
import { Refusal } from "./errors.ts";
import { pack, unpack } from "./gzip.ts";
import { deletedRides, removeRides } from "./records.ts";
import type { Store } from "./store.ts";

export const PORT = 18733;
const KEY = "aero:sync";

/** LanPlugin.java. Rejects with the code "unreachable" or "certificate". */
export interface Lan {
  /** What the computer shows, before anything is sent to it. */
  certificate(options: { host: string; port: number }): Promise<{
    fingerprint: string;
    model: string;
  }>;
  /** Bodies are Base64. Sends nothing if the certificate is a different one. */
  request(options: {
    host: string;
    port: number;
    path: string;
    fingerprint: string;
    key: string;
    body: string;
  }): Promise<{ status: number; body: string }>;
}

/** The key that the computer gave this phone, encrypted by the Keystore. */
export interface Vault {
  get(options: { name: string }): Promise<{ value: string | null }>;
  set(options: { name: string; value: string }): Promise<void>;
  clear(options: { name: string }): Promise<void>;
}

type Computer = {
  host: string;
  fingerprint: string;
  name: string;
  /** When the last sync finished. */
  last: number | null;
  /** Workouts that both had then. One that is missing now was removed. */
  workouts: string[];
  /** Deleted rides that both sides know of. */
  deleted?: string[];
};

export type Result = {
  received: number;
  sent: number;
  workouts: number;
  skipped: number;
  /** Rides that went because the computer deleted them. */
  deleted?: number;
};
export type Options = { signal?: AbortSignal; onProgress?: (done: number, total: number) => void };

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes as ArrayBuffer), (b) => b.toString(16).padStart(2, "0")).join("");

/** Shows that this side knows the code, for this one certificate. As in sync.py. */
export async function proof(code: string, side: string, fingerprint: string, nonce: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(code),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = `aero-sync-1|${side}|${fingerprint}|${nonce}`;
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Codes have no I, L, O or U, so these can only be misread letters. */
export const cleanCode = (typed: string) =>
  typed
    .toUpperCase()
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0")
    .replace(/[^0-9A-Z]/g, "");

export function createSync({
  lan,
  network,
  vault,
  store,
  storage,
  riding,
  now = Date.now,
}: {
  lan: Lan;
  network: LocalNetwork;
  vault: Vault;
  store: Store;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  riding: () => boolean;
  now?: () => number;
}) {
  let busy = false;

  function saved(): Computer | null {
    try {
      return JSON.parse(storage.getItem(KEY) ?? "null");
    } catch {
      return null;
    }
  }

  async function reach<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      const { code } = e as { code?: string };
      if (code === "certificate")
        throw new Refusal("This isn’t the paired computer. Disconnect, then pair again.");
      if (code === "unreachable")
        throw new Refusal("Can’t reach the computer. Is Aero open there, on the same Wi-Fi?");
      throw e;
    }
  }

  async function ask(
    { host, fingerprint }: Pick<Computer, "host" | "fingerprint">,
    key: string,
    path: string,
    body: unknown = {},
  ) {
    const { status, body: packed } = await reach(async () =>
      lan.request({ host, port: PORT, path, fingerprint, key, body: await pack(body) }),
    );
    const reply = await unpack(packed).catch(() => ({}));
    if (status === 200) return reply;
    const error = new Refusal(
      typeof reply.error === "string" ? reply.error.slice(0, 200) : "Sync failed. Try again.",
    );
    throw Object.assign(error, { status });
  }

  async function allowed(host: string) {
    const { granted } = await network.allow({ url: `https://${host}:${PORT}` });
    if (!granted) throw new Refusal("Allow Nearby devices for Aero, then try again.");
  }

  /** One at a time, and never during a ride. */
  async function alone<T>(work: () => Promise<T>): Promise<T> {
    if (busy) throw new Refusal("A sync is running");
    if (riding()) throw new Refusal("Pause the ride first");
    busy = true;
    try {
      return await work();
    } finally {
      busy = false;
    }
  }

  const status = () => {
    const computer = saved();
    return computer && { host: computer.host, name: computer.name, last: computer.last };
  };

  const pair = (address: string, typed: string) =>
    alone(async () => {
      const host = address.trim();
      const code = cleanCode(typed);
      if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw new Refusal("Check the address");
      if (code.length !== 12) throw new Refusal("The code has 12 letters and digits");
      await allowed(host);
      const { fingerprint, model } = await reach(() => lan.certificate({ host, port: PORT }));
      const nonce = hex(crypto.getRandomValues(new Uint8Array(32)));
      const reply = await ask({ host, fingerprint }, "", "pair", {
        name: model,
        nonce,
        proof: await proof(code, "phone", fingerprint, nonce),
      });
      // Someone in between can't know this without the code.
      if (reply.proof !== (await proof(code, "computer", fingerprint, nonce)))
        throw new Refusal("That wasn’t the computer. Nothing was sent. Check the address.");
      await vault.set({ name: "sync", value: String(reply.key) });
      const name = String(reply.name || "Computer").slice(0, 60);
      const computer: Computer = { host, fingerprint, name, last: null, workouts: [] };
      storage.setItem(KEY, JSON.stringify(computer));
      return status();
    });

  /** For a computer that has a new address. The certificate shows it is the same one. */
  function move(address: string) {
    const computer = saved();
    const host = address.trim();
    if (!computer || !/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw new Refusal("Check the address");
    storage.setItem(KEY, JSON.stringify({ ...computer, host }));
    return status();
  }

  const run = ({ signal, onProgress }: Options = {}): Promise<Result> =>
    alone(async () => {
      const computer = saved();
      if (!computer) throw new Refusal("Pair with the computer first");
      const { value: key } = await vault.get({ name: "sync" }).catch(() => ({ value: null }));
      // A transfer to a new phone leaves the key behind.
      if (!key) throw new Refusal("Disconnect, then pair again");
      await allowed(computer.host);
      const send = (path: string, body?: unknown) => {
        signal?.throwIfAborted();
        return ask(computer, key, path, body);
      };
      const ids = (value: unknown) =>
        (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string");
      // A deletion crosses over once, so that a ride which comes back later stays.
      const mine = await deletedRides(store);
      const crossed = new Set(computer.deleted);
      const list = await send("list", { deleted: mine.filter((id) => !crossed.has(id)) });
      const theirs = ids(list.deleted);
      const there = new Set(ids(list.rides));
      const here = new Set(await store.keys("logs"));
      const drop = theirs.filter((id) => here.has(id) && !crossed.has(id));
      for (const id of drop) here.delete(id);
      const receive = [...there].filter((id) => !here.has(id) && !mine.includes(id));
      const give = [...here].filter((id) => !there.has(id) && !theirs.includes(id));
      const total = receive.length + give.length;
      const result: Result = { received: 0, sent: 0, workouts: 0, skipped: 0 };
      const step = () => onProgress?.(result.received + result.sent + result.skipped, total);
      /** One ride that can't be copied doesn't stop the others. */
      const skip = (e: unknown) => {
        if ((e as { status?: number }).status !== 422) throw e;
        result.skipped++;
      };
      step();
      for (const id of receive) {
        try {
          const { data } = await send("ride", { id });
          const ride = readRide({ id, updated: now() * 1000, data });
          if (ride) {
            await store.write([
              { table: "rides", key: id, value: ride.data },
              { table: "logs", key: id, value: { updated: ride.updated, log: ride.data.log } },
            ]);
            result.received++;
          } else result.skipped++;
        } catch (e) {
          skip(e);
        }
        step();
      }
      for (const id of give) {
        try {
          await send("add-ride", { id, data: await store.get("rides", id) });
          result.sent++;
        } catch (e) {
          skip(e);
        }
        step();
      }
      // Last, so that the screens note it for the account right after.
      if (drop.length) {
        await store.write(await removeRides(store, drop));
        result.deleted = drop.length;
      }
      // An older Aero on the computer doesn't say, and hears of them after its update.
      const deleted = list.deleted ? [...new Set([...mine, ...theirs])] : computer.deleted;
      result.workouts = await syncWorkouts({ ...computer, deleted }, ids(list.workouts), send);
      return result;
    });

  /** A workout that only one side has is new there, or was removed on the other.
   * The last sync tells which. An empty side is new, so it never removes any. */
  async function syncWorkouts(
    computer: Computer,
    there: string[],
    send: (path: string, body?: unknown) => Promise<any>,
  ) {
    const local: Record<string, Row> = (await store.get("library", "Local")) ?? {};
    const here = Object.keys(local);
    const both = new Set(computer.workouts);
    const gone = (from: string[]) =>
      from.length ? [...both].filter((id) => !from.includes(id)) : [];
    const goneHere = new Set(gone(here));
    const goneThere = new Set(gone(there));
    const get = there.filter((id) => !(id in local) && !goneHere.has(id));
    const give = here.filter((id) => !there.includes(id) && !goneThere.has(id));
    const remove = there.filter((id) => goneHere.has(id));
    const drop = here.filter((id) => goneThere.has(id));

    const rows = get.length ? (await send("workouts", { ids: get })).rows : [];
    const added = (Array.isArray(rows) ? rows : [])
      .map(readWorkout)
      .filter((row): row is Row => row !== null && get.includes(row.id!));
    if (give.length || remove.length)
      await send("change-workouts", { add: give.map((id) => local[id]), remove });
    // The rider may have imported one meanwhile.
    const next: Record<string, Row> = { ...((await store.get("library", "Local")) ?? {}) };
    for (const id of drop) delete next[id];
    for (const row of added) next[row.id!] = row;
    if (added.length || drop.length)
      await store.write([{ table: "library", key: "Local", value: next }]);
    const shared = [...there.filter((id) => id in next && !goneHere.has(id)), ...give];
    storage.setItem(KEY, JSON.stringify({ ...computer, last: now(), workouts: shared }));
    return added.length + give.length + remove.length + drop.length;
  }

  /** Forgets the computer. It forgets this phone too, if it can be reached. */
  const leave = () =>
    alone(async () => {
      const computer = saved();
      const { value: key } = await vault.get({ name: "sync" }).catch(() => ({ value: null }));
      storage.removeItem(KEY);
      await vault.clear({ name: "sync" });
      if (computer && key) await ask(computer, key, "bye").catch(() => {});
    });

  return { status, pair, move, run, leave };
}
