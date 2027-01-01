// The rider's account: what syncs, and how. Both apps use this file. The server
// (server/) keeps the items without looking into them.
//
// Everything is split into small items, so that a new weight on the phone and a new
// FTP on the computer are both kept. Only the same item can be in conflict, and then
// the later change stays. docs/account-sync.md explains the rules.

type Data = Record<string, any>;

/** What is on this device, as the screens and the service have it. */
export type Local = {
  profile: Data;
  favorites: string[];
  /** A workout's id for each day. */
  plans: Record<string, string | null>;
  planMeta: Data | null;
  /** Imported workouts, by id. The downloaded library doesn't sync. */
  workouts: Record<string, Data>;
  /** The logs of finished rides, by id. */
  rides: Record<string, Data>;
  /** The log book of the space game (space/rules.mjs), by id. */
  space?: Record<string, Data>;
  /** The runs and swims of the plan (sports.mjs), by id. */
  sessions?: Record<string, Data>;
  /** What the rider did before, from Intervals.icu (past.mjs): rows by month. */
  past?: Record<string, unknown[][]>;
};

/** By "kind/id". */
export type Items = Record<string, unknown>;

export type State = {
  /** All changes up to this version of the account are here. */
  version: number;
  /** The account's items, as this device last got them. null is a deleted one. */
  known: Record<string, { value: unknown; version: number }>;
  /** When the rider changed an item that the account doesn't have yet. */
  edited: Record<string, number>;
};
export const newState = (): State => ({ version: 0, known: {}, edited: {} });

/** Fields that only make sense together are one item. A field that isn't here stays on
 * the device: sound, pedal and trainer settings, and which services it uses. The space game
 * is no service: its log book is in the account, so whether it's on is too. */
const PROFILE = [
  ["name"],
  ["riderType"],
  ["sport"],
  ["sendPlan"],
  ["ftp", "saved"],
  ["ftpKept"],
  ["ftpToMapRatio"],
  ["progressionLevels", "levelsFtp", "levelRules", "levelsDay"],
  ["notPlanned"],
  ["look"],
  ["weightKg"],
  ["maxHr"],
  ["restingHr"],
  ["lthr"],
  ["runPace", "runRace"],
  ["swimPace"],
  ["wPrime"],
  ["workoutNames"],
  ["experience"],
  ["mastersMode"],
  ["fullCatalog"],
  ["imperial"],
  ["useSpace"],
];
/** Where the FIT file is matters only on that computer. As in sync.py. */
const HERE = ["fitFile", "fitFilename"];

const pick = (source: Data, fields: string[]): Data =>
  Object.fromEntries(fields.filter((f) => source[f] != null).map((f) => [f, source[f]]));
const omit = (source: Data, fields: string[]): Data =>
  Object.fromEntries(Object.entries(source).filter(([f]) => !fields.includes(f)));

/** JSON with its keys in order, because the database doesn't keep their order. */
const text = (value: unknown) =>
  JSON.stringify(value ?? null, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
export const same = (a: unknown, b: unknown) => a === b || text(a) === text(b);

export function toItems({ profile, favorites, plans, planMeta, workouts, rides, space, sessions, past }: Local): Items {
  const items: Items = {};
  for (const fields of PROFILE) {
    const value = pick(profile, fields);
    if (Object.keys(value).length) items["profile/" + fields[0]] = value;
  }
  for (const id of favorites) items["favorite/" + id] = true;
  if (planMeta) items["plan/current"] = omit(planMeta, ["dayMeta"]);
  const dayMeta: Data = planMeta?.dayMeta ?? {};
  for (const date of new Set([...Object.keys(plans), ...Object.keys(dayMeta)])) {
    const workout = plans[date] ?? null;
    // A day from the plan has the plan's id, for fromItems().
    if (dayMeta[date])
      items["day/" + date] = { workout, meta: dayMeta[date], plan: planMeta!.createdAt ?? 0 };
    else if (workout) items["day/" + date] = { workout };
  }
  for (const [id, workout] of Object.entries(workouts)) items["workout/" + id] = workout;
  for (const [id, log] of Object.entries(rides)) items["ride/" + id] = omit(log, HERE);
  for (const [id, entry] of Object.entries(space ?? {})) items["space/" + id] = entry;
  // A run that the athlete chose has a kind of its own. An Aero that doesn't know it would
  // take it for a part of an old plan, and delete it everywhere.
  for (const [id, session] of Object.entries(sessions ?? {})) items[(session.own ? "own/" : "session/") + id] = session;
  for (const [month, rows] of Object.entries(past ?? {})) items["past/" + month] = { rows };
  return items;
}

/** The items on this device. What doesn't sync stays as it is in `local`. */
export function fromItems(items: Items, local: Local): Local {
  const of = (kind: string) =>
    Object.entries(items)
      .filter(([key, value]) => key.startsWith(kind + "/") && value != null)
      .map(([key, value]) => [key.slice(kind.length + 1), value as Data] as const);

  let profile = local.profile;
  for (const fields of PROFILE) {
    const value = items["profile/" + fields[0]] as Data | undefined;
    if (value) profile = { ...omit(profile, fields), ...pick(value, fields) };
  }

  const liked = new Set(of("favorite").map(([id]) => id));
  const favorites = [...new Set([...local.favorites.filter((id) => liked.has(id)), ...liked])];

  const plan = (items["plan/current"] as Data | undefined) ?? null;
  const plans: Local["plans"] = {};
  const dayMeta: Data = {};
  for (const [date, { workout, meta, plan: from }] of of("day")) {
    // Two devices can each make a plan while they are offline. The later plan stays,
    // and the days that are left of the other one go, except for the past and for
    // workouts that the rider chose. As in mergeSchedule() in planner.mjs.
    const fits = plan && (from === (plan.createdAt ?? 0) || date < (plan.config?.startDate ?? ""));
    const chosen = !meta || (meta.id && meta.id !== workout);
    if (meta && fits) dayMeta[date] = meta;
    if (workout && (fits || chosen)) plans[date] = workout;
  }

  return {
    profile,
    favorites,
    plans,
    planMeta: plan && { ...plan, dayMeta },
    workouts: Object.fromEntries(of("workout")),
    // A ride comes with its recording, through addRide(). One that was deleted goes.
    rides: Object.fromEntries(
      Object.entries(local.rides).flatMap(([id, log]) => {
        const synced = items["ride/" + id] as Data | null | undefined;
        if (synced === null) return [];
        return [[id, synced ? { ...synced, ...pick(log, HERE) } : log]];
      }),
    ),
    ...(local.space && { space: Object.fromEntries(of("space")) }),
    // As with the days of a plan that another one replaced.
    ...(local.sessions && {
      sessions: Object.fromEntries([
        ...of("session").filter(([, s]) => s.done || s.by || (plan && (s.plan === plan.createdAt || s.day < (plan.config?.startDate ?? "")))),
        ...of("own"),
      ]),
    }),
    ...(local.past && { past: Object.fromEntries(of("past").map(([month, { rows }]) => [month, rows])) }),
  };
}

/** Whenever something is saved: remembers what the rider changed, added or removed.
 * Without this, a difference is taken for lost data, and the account's value returns. */
export function note(state: State, before: Items, after: Items, now: number): State {
  const changed = Object.keys({ ...before, ...after }).filter((k) => !same(before[k], after[k]));
  if (!changed.length) return state;
  return {
    ...state,
    edited: { ...state.edited, ...Object.fromEntries(changed.map((key) => [key, now])) },
  };
}

export type Change = { kind: string; id: string; value: unknown; base: number; age: number | null };
export type Reply = {
  version: number;
  changes: { kind: string; id: string; value: unknown; version: number }[];
  more: boolean;
  refused: { kind: string; id: string; reason: string }[];
  reset?: true;
};

const split = (key: string) => {
  const at = key.indexOf("/");
  return { kind: key.slice(0, at), id: key.slice(at + 1) };
};

/** What the account needs from this device: the rider's changes, and what was here
 * before the device was signed in. `fresh` is the profile that Aero starts with. */
function outgoing(state: State, items: Items, fresh: Items, now: number): Change[] {
  return Object.keys({ ...items, ...state.edited }).flatMap((key) => {
    const known = state.known[key];
    const at = state.edited[key];
    if (at === undefined && (known || same(items[key], fresh[key]))) return [];
    return {
      ...split(key),
      value: items[key] ?? null,
      base: known?.version ?? 0,
      // Without a time it only fills in what the account doesn't have.
      age: at === undefined ? null : Math.max(0, now - at),
    };
  });
}

// Below the limits in server/sync.ts and server/app.ts.
const MAX_CHANGES = 1000;
const MAX_SIZE = 4_000_000;
function batches(changes: Change[]) {
  const result: Change[][] = [[]];
  let size = 0;
  for (const change of changes) {
    const length = JSON.stringify(change).length;
    if (result.at(-1)!.length >= MAX_CHANGES || (size && size + length > MAX_SIZE)) {
      result.push([]);
      size = 0;
    }
    result.at(-1)!.push(change);
    size += length;
  }
  return result;
}

export interface Device {
  read(): Promise<{ local: Local; state: State }>;
  /** Changes both at once. `change` gets what is here at that moment. */
  save(
    change: (local: Local, state: State) => { local: Local; state: State },
  ): Promise<void>;
  /** POST /v1/sync */
  post(body: { since: number; changes: Change[] }): Promise<Reply>;
  /** PUT /v1/recordings/{id} */
  sendRecording(id: string): Promise<void>;
  /** GET /v1/recordings/{id}, then saves the ride. Leaves out one that can't be read. */
  addRide(id: string, log: Data): Promise<void>;
  /** The value as this Aero can use it, or undefined. readItem() in checks.ts. */
  check(key: string, value: unknown): unknown;
  /** The profile of a new rider. */
  fresh: Data;
  now(): number;
}

/** Stops at the first error. The next sync sends the same again, and the account
 * ignores what it has already. The rides come last, one by one, because a new device
 * may need hundreds. The next sync gets those that are missing then. */
export async function syncAccount(device: Device) {
  const start = await device.read();
  const sent = toItems(start.local);
  const fresh = toItems({ ...empty, profile: device.fresh });
  let { known, version } = start.state;
  known = { ...known };
  const settled = new Set<string>();
  const uploaded = new Set<string>();

  for (let tries = 0; ; tries++) {
    const state = { ...start.state, known, version };
    let queue = batches(outgoing(state, sent, fresh, device.now()));
    let reset = false;
    while (queue.length) {
      const changes = queue.shift()!;
      const reply = await device.post({ since: version, changes });
      if (reply.reset) {
        if (tries) throw Error("The account can’t be read");
        reset = true;
        break;
      }
      for (const { kind, id, value, version } of reply.changes)
        known[kind + "/" + id] = { value, version };
      version = reply.version;
      const refused = new Set(reply.refused.map(({ kind, id }) => kind + "/" + id));
      for (const { kind, id } of changes)
        if (!refused.has(kind + "/" + id)) settled.add(kind + "/" + id);
      const again: Change[] = [];
      for (const { kind, id, reason } of reply.refused) {
        if (reason !== "recording" || uploaded.has(id)) continue;
        await device.sendRecording(id);
        uploaded.add(id);
        again.push(changes.find((c) => c.kind === kind && c.id === id)!);
      }
      if (again.length) queue.unshift(again);
      if (reply.more && !queue.length) queue = [[]];
    }
    if (!reset) break;
    known = {};
    version = 0;
  }

  await device.save((local, state) => {
    const now = toItems(local);
    const edited = { ...state.edited };
    for (const key of settled)
      if (edited[key] === start.state.edited[key] && same(now[key], sent[key])) delete edited[key];
    // The account's values, except for what the rider changed meanwhile.
    const items = { ...now };
    for (const [key, entry] of Object.entries(known)) {
      // A deleted ride goes when the news arrives. One that a backup brought back
      // after that stays.
      if (key.startsWith("ride/") && entry.value === null && entry === start.state.known[key])
        continue;
      const usable = key in edited ? undefined : device.check(key, entry.value);
      if (usable !== undefined) items[key] = usable;
    }
    const next = fromItems(items, local);
    const kept = toItems(next);
    // The days that are left of a plan that another one replaced.
    for (const key of Object.keys(items))
      if (/^(day|session)\//.test(key) && !same(items[key], kept[key])) edited[key] = device.now();
    return { local: next, state: { version, known, edited } };
  });

  for (const [key, { value }] of Object.entries(known))
    if (key.startsWith("ride/") && value && !start.local.rides[key.slice(5)])
      await device.addRide(key.slice(5), value as Data);
}

const empty: Local = {
  profile: {},
  favorites: [],
  plans: {},
  planMeta: null,
  workouts: {},
  rides: {},
};

/** What a device keeps about its account in localStorage, next to the settings. The key
 * is elsewhere, and so are the items that the device knows, which can be megabytes. */
export type Account = {
  email: string;
  /** From the server. An address can get a new account after the old one was deleted. */
  id: string;
  /** Changes are noted. Also while the account wants the rider to sign in again. */
  on: boolean;
  edited: State["edited"];
  /** When the last sync finished. */
  last: number | null;
  /** About the login to Intervals.icu, which itself is only in the vault. */
  login?: Login;
};
export type Login = {
  /** The one of the account that this device has. */
  version: number;
  /** When the rider connected or disconnected it here, until the account knows. */
  edited?: number;
  gone?: boolean;
  /** It's from the rider of another account. */
  other?: boolean;
};
type Kept = Pick<Storage, "getItem" | "setItem">;

function load(storage: Kept, key: string) {
  try {
    return JSON.parse(storage.getItem("aero:" + key) ?? "null");
  } catch {
    return null;
  }
}
const keep = (storage: Kept, key: string, value: unknown) =>
  storage.setItem("aero:" + key, JSON.stringify(value));
export const readAccount = (storage: Kept): Account | null => load(storage, "account");

/** Saves settings that the rider changed, with the note for the account in the same
 * step. Returns everything it saved. */
export function saveSettings(storage: Kept, changes: Data, now = Date.now()): Data {
  const account = readAccount(storage);
  const saved = { ...changes };
  if (account?.on) {
    const items = (values: Data) =>
      toItems({
        ...empty,
        profile: values.profile ?? {},
        favorites: values.favorites ?? [],
        plans: values.plans ?? {},
        planMeta: values.planMeta ?? null,
        space: values.space ?? {},
        sessions: values.sessions ?? {},
      });
    const names = ["profile", "favorites", "plans", "planMeta", "space", "sessions"];
    const before = Object.fromEntries(names.map((key) => [key, load(storage, key)]));
    const state = { ...newState(), edited: account.edited };
    const { edited } = note(state, items(before), items({ ...before, ...changes }), now);
    // First, because a note without its change does no harm.
    if (edited !== account.edited) keep(storage, "account", (saved.account = { ...account, edited }));
  }
  for (const [key, value] of Object.entries(changes)) keep(storage, key, value);
  return saved;
}

/** The same for rides and workouts, which are in the database. */
export function noteItems(storage: Kept, keys: string[], now = Date.now()): Data {
  const account = readAccount(storage);
  if (!account?.on || !keys.length) return {};
  const edited = { ...account.edited, ...Object.fromEntries(keys.map((key) => [key, now])) };
  const saved = { account: { ...account, edited } };
  keep(storage, "account", saved.account);
  return saved;
}
