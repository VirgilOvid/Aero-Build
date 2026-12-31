// A server with an empty database of its own, and devices that sync with it.
import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { gunzipSync, gzipSync } from "node:zlib";
import { createApp, type Options } from "../app.ts";
import { connect, migrate } from "../database.ts";
import { createSeal } from "../logins.ts";
import type { Mail } from "../mail.ts";
import {
  newState,
  note,
  syncAccount,
  toItems,
  type Change,
  type Device,
  type Local,
  type State,
} from "../../shared/account.ts";

const ADMIN = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/postgres";
/** The real time, which the tests move. */
export const TIME = { now: 1.8e12 };
export const SECRET = "the secret of these tests, 32 or more";
export const PASSWORD = "correct horse battery";

export async function start(options: Options = {}) {
  const admin = connect(ADMIN);
  const name = "aero_test_" + crypto.randomUUID().replaceAll("-", "");
  await admin.query(`CREATE DATABASE ${name}`);
  // The tests save thousands of times, and nobody needs the data after a power cut.
  await admin.query(`ALTER DATABASE ${name} SET synchronous_commit = off`);
  const url = new URL(ADMIN);
  url.pathname = "/" + name;
  const db = connect(url.href);
  await migrate(db);
  const errors: unknown[] = [];
  /** What the server sent. */
  const sent: Mail[] = [];
  const server = createApp(db, {
    send: async (mail) => void sent.push(mail),
    seal: createSeal(SECRET),
    log: (_, e) => errors.push(e),
    now: () => TIME.now,
    ...options,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(method: string, path: string, body?: unknown, key?: string, ip = "10.0.0.1") {
    const binary = body instanceof Uint8Array;
    const res = await fetch(base + path, {
      method,
      headers: { "X-Real-IP": ip, ...(key ? { Authorization: "Bearer " + key } : {}) },
      ...(body === undefined ? {} : { body: binary ? (body as BodyInit) : JSON.stringify(body) }),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    const file = res.headers.get("content-type") === "application/gzip";
    return { status: res.status, data: file ? bytes : JSON.parse(bytes.toString() || "null") };
  }
  async function good(...args: Parameters<typeof call>) {
    const { status, data } = await call(...args);
    if (status !== 200) throw Error(`${args[0]} ${args[1]}: ${status} ${data.error}`);
    return data;
  }
  let riders = 0;
  return {
    db,
    base,
    errors,
    sent,
    call,
    good,
    async signUp(email = `rider${++riders}@example.com`, platform = "android") {
      const device = { name: "Test", platform };
      // As if it came by email. accounts.test.ts has the real way.
      const code = String(riders).padStart(8, "0");
      await db.query("INSERT INTO codes VALUES (lower(trim($1)), $2, 0, $3)", [
        email,
        createHash("sha256").update(code).digest(),
        new Date(8e15),
      ]);
      const body = { email, password: PASSWORD, code, device };
      // Each rider has another address, so that the limit doesn't stop the tests.
      const { key } = await good("POST", "/v1/accounts", body, undefined, "10.1.0." + riders);
      return { email, key: key as string };
    },
    async signIn(email: string, platform = "desktop") {
      const body = { email, password: PASSWORD, device: { name: "Test", platform } };
      const { key } = await good("POST", "/v1/devices", body, undefined, "10.2.0." + riders);
      return key as string;
    },
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.end();
      await admin.query(`DROP DATABASE ${name}`);
      await admin.end();
    },
  };
}
export type Aero = Awaited<ReturnType<typeof start>>;

/** As newRider in App.jsx. */
export const FRESH = {
  name: "Rider",
  riderType: "Indoor cycling",
  ftp: 200,
  weightKg: 75.5,
  maxHr: 184,
  restingHr: 47,
  audioCues: true,
};

export const pack = (value: unknown) => new Uint8Array(gzipSync(JSON.stringify(value)));

/** A phone or a computer with Aero. `clock` is how far its clock is off. */
export function createDevice(aero: Aero, key: string, clock = 0) {
  let local: Local = {
    profile: { ...FRESH },
    favorites: [],
    plans: {},
    planMeta: null,
    workouts: {},
    rides: {},
    sessions: {},
    past: {},
  };
  let state: State = newState();
  const recordings = new Map<string, unknown>();
  const now = () => TIME.now + clock;
  /** Runs in the middle of a sync. */
  const hooks: { post?: (sent: Change[]) => void; save?: () => void } = {};
  const copy = <T>(value: T): T => structuredClone(value);

  const device: Device = {
    read: async () => copy({ local, state }),
    async save(change) {
      hooks.save?.();
      ({ local, state } = copy(change(local, state)));
    },
    async post(body) {
      const reply = await aero.good("POST", "/v1/sync", body, key);
      hooks.post?.(body.changes);
      return reply;
    },
    async sendRecording(id) {
      await aero.good("PUT", "/v1/recordings/" + id, pack(recordings.get(id)), key);
    },
    async addRide(id, log) {
      const data = await aero.good("GET", "/v1/recordings/" + id, undefined, key);
      recordings.set(id, JSON.parse(gunzipSync(data).toString()));
      local = { ...local, rides: { ...local.rides, [id]: log } };
    },
    // Its own tests are in tests/account.test.mjs.
    check: (_, value) => value,
    // As in account.mjs.
    fresh: { ...FRESH, useSpace: false },
    now,
  };
  return {
    hooks,
    recordings,
    get local() {
      return local;
    },
    get state() {
      return state;
    },
    /** As the app saves something. */
    edit(change: (local: Local) => void) {
      const before = toItems(local);
      const next = copy(local);
      change(next);
      state = note(state, before, toItems(next), now());
      local = next;
    },
    /** What was on the device before it was signed in, or came by another way. */
    put(change: (local: Local) => void) {
      change(local);
    },
    ride(id: string, log: Record<string, unknown> = {}) {
      recordings.set(id, { samples: [[1.8e12, 200, 140, 90]], workout: null });
      const before = toItems(local);
      local = { ...local, rides: { ...local.rides, [id]: { id, name: "Ride", ...log } } };
      state = note(state, before, toItems(local), now());
    },
    sync: () => syncAccount(device),
  };
}
export type TestDevice = ReturnType<typeof createDevice>;

/** Devices of one rider that share the real time, but not a clock. */
export async function devices(aero: Aero, count: number, clocks: number[] = []) {
  // Without a password, which takes long to hash on purpose.
  const { rows } = await aero.db.query(
    "INSERT INTO accounts (email, password) VALUES ($1, '') RETURNING id",
    [crypto.randomUUID() + "@example.com"],
  );
  const keys = Array.from({ length: count }, () => randomBytes(32).toString("base64url"));
  for (const key of keys)
    await aero.db.query(
      "INSERT INTO devices (account_id, name, platform, key_hash) VALUES ($1, 'Test', 'android', $2)",
      [rows[0].id, createHash("sha256").update(key).digest()],
    );
  const list = keys.map((key, i) => createDevice(aero, key, clocks[i]));
  const wait = (ms: number) => void (TIME.now += ms);
  return { list, wait, key: keys[0]!, account: rows[0].id as string };
}
export const synced = ({ local }: TestDevice) => toItems(local);
export const workout = (n: number) => ({
  id: "Local:" + n.toString(16).padStart(32, "0"),
  source: "Local",
  name: "Workout " + n,
  description: "",
  blocks: [["Warm up", 600, 55.5, null], ["Main", 1200, 90, "Söt spot 🚴"]],
});
export const plan = (createdAt: number, startDate: string, days: Record<string, string>) => ({
  plans: days,
  planMeta: {
    config: { startDate, totalWeeks: 4 },
    phases: { base: 4 },
    createdAt,
    dayMeta: Object.fromEntries(
      Object.entries(days).map(([date, id]) => [date, { id, week: 1, phase: "Base" }]),
    ),
  },
});
