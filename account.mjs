// The rider's account on this device: who is signed in, and when it syncs. The rules
// are in shared/account.ts. The requests and the key are in mobile/account.ts on
// Android and in account.py on the desktop.
import { useSyncExternalStore } from "react";
import { newRider, onEdit, put, setting } from "./saved.mjs";
import { api } from "./services.mjs";
import { newState, same, syncAccount } from "./shared/account.ts";
import { readItem } from "./shared/checks.ts";

/** The server of this build. Another one: VITE_ACCOUNT_SERVER=https://… npm run build */
export const SERVER =
  import.meta.env?.VITE_ACCOUNT_SERVER || "https://accounts-production-4ac6ff4e.up.railway.app";

const SOON = 5000; // After the last change.
const OFTEN = 5 * 60000; // For news from the other devices.
const FRESH = 60000;

export function createAccount({ call, now = Date.now }) {
  let info = {
    /** Signed in. */
    on: false,
    email: "",
    /** The account wants this device to sign in again. */
    again: false,
    busy: false,
    /** Rides copied in this sync. */
    rides: 0,
    problem: "",
    last: null,
    /** The account's data is here, since Aero started or the rider signed in. */
    loaded: false,
  };
  const screens = new Set();
  let refresh = () => {};
  let running = null;
  let again = false; // Something changed during the sync.
  let timer = 0;
  let paused = false;
  /** Rides that can't be read. Not asked for again until Aero starts again. */
  const unreadable = new Set();

  function update(news) {
    info = { ...info, ...news };
    for (const changed of screens) changed();
  }
  const ask = (action, body) =>
    call({ action, ...body }).catch((e) => {
      // The service puts the name of the operation first.
      throw Error(e.message.replace(/^Account • /, ""));
    });

  const settings = () => ({
    profile: setting("profile"),
    favorites: setting("favorites"),
    plans: setting("plans"),
    planMeta: setting("planMeta"),
    space: setting("space"),
  });
  const edited = () => setting("account")?.edited ?? {};
  const changes = (before, after) =>
    Object.fromEntries(
      Object.keys({ ...before, ...after })
        .filter((id) => !same(before[id], after[id]))
        .map((id) => [id, after[id] ?? null]),
    );
  /** What syncs, and what is known of the account. */
  async function local() {
    const { workouts, rides, state } = await ask("local");
    return { data: { workouts, rides }, state: { ...newState(), ...state } };
  }

  class Stopped extends Error {}
  /** A sync ends when a ride starts or the rider signs out. */
  function device(stopped) {
    const go = () => {
      if (stopped()) throw new Stopped();
    };
    return {
      fresh: newRider,
      check: readItem,
      now,
      async read() {
        const { data, state } = await local();
        go();
        return { local: { ...settings(), ...data }, state: { ...state, edited: edited() } };
      },
      async save(change) {
        const { data, state } = await local();
        go();
        // Up to put() without a pause, so that nothing the rider does gets lost.
        const next = change({ ...settings(), ...data }, { ...state, edited: edited() });
        const { edited: left, ...known } = next.state;
        const { workouts, rides, ...rest } = next.local;
        put({ ...rest, account: { ...setting("account"), edited: left } });
        const news = {
          workouts: changes(data.workouts, workouts),
          rides: changes(data.rides, rides),
          state: known.version === state.version ? null : known,
        };
        const changed = Object.keys({ ...news.workouts, ...news.rides }).length > 0;
        if (news.state || changed) await ask("apply", news);
        update({ loaded: true });
        if (changed) refresh();
      },
      async post(body) {
        go();
        return ask("sync", body);
      },
      async sendRecording(id) {
        go();
        await ask("send", { id });
        update({ rides: info.rides + 1 });
      },
      async addRide(id, log) {
        go();
        if (unreadable.has(id)) return;
        const { added } = await ask("add", { id, log });
        if (added) update({ rides: info.rides + 1 });
        else unreadable.add(id);
      },
    };
  }

  let session = 0;
  async function run() {
    const mine = session;
    const stopped = () => paused || mine !== session;
    update({ busy: true, rides: 0 });
    try {
      await syncAccount(device(stopped));
      if (!stopped()) {
        put({ account: { ...setting("account"), last: now() } });
        update({ problem: "", last: now() });
      }
    } catch (e) {
      if (!(e instanceof Stopped)) {
        update({ problem: e.message });
        await look().catch(() => {});
      }
    } finally {
      if (info.rides) refresh();
      update({ busy: false, rides: 0 });
    }
  }
  /** One at a time. What changes meanwhile is for the next one. */
  function sync() {
    clearTimeout(timer);
    timer = 0;
    if (!info.on || paused) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    again = false;
    running = run().finally(() => {
      running = null;
      if (again) later();
    });
    return running;
  }
  function later(ms = SOON) {
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
  }

  /** Asks the service who is signed in. */
  async function look() {
    const { email, account } = await ask("status");
    const kept = setting("account");
    // The key can outlive the settings, and the other way round.
    if (email && !(kept?.on && kept.id === account)) begin(email, account);
    update({
      on: !!email,
      email: email ?? kept?.email ?? "",
      again: !email && !!kept?.on,
      last: setting("account")?.last ?? null,
    });
  }
  const begin = (email, id) => put({ account: { email, id, on: true, edited: {}, last: null } });

  const name = (email) => email.trim().toLowerCase();
  /** `way` is "in", "new", or "forgot" for a new password. */
  async function signIn({ way, email, password, code }) {
    const kept = setting("account");
    // The same account goes on where it stopped. An address can get a new account.
    const keep = kept?.on ? kept.id : null;
    const { account } = await ask({ in: "sign-in", new: "create", forgot: "recover" }[way], {
      server: SERVER,
      email: name(email),
      password,
      code,
      keep,
    });
    session++;
    unreadable.clear();
    if (account !== keep) begin(name(email), account);
    update({ on: true, email: name(email), again: false, problem: "", loaded: false });
    sync();
  }
  async function leave(action, body) {
    session++;
    await running;
    try {
      await ask(action, body);
    } catch (e) {
      await look().catch(() => {});
      later();
      throw e;
    }
    clearTimeout(timer);
    // The address shows whose data this is, when someone else signs in.
    put({ account: { ...setting("account"), on: false, edited: {}, last: null } });
    update({ on: false, again: false, problem: "", last: null, loaded: false });
  }

  return {
    info: () => info,
    watch(changed) {
      screens.add(changed);
      return () => screens.delete(changed);
    },
    /** `changed` runs when there may be other rides and workouts. */
    onData(changed) {
      refresh = changed;
      return () => {
        refresh = () => {};
      };
    },
    async start() {
      await look().catch(() => {});
      await sync();
    },
    sync,
    later,
    /** During a ride nothing syncs. */
    pause(on) {
      if (on === paused) return;
      paused = on;
      if (!on) later();
    },
    /** The app comes to the front, goes away, or has a connection again. */
    wake: () => (now() - (info.last ?? 0) > FRESH ? sync() : undefined),
    rest: () => (timer ? sync() : undefined),
    /** Emails a code to the rider, for a new account or a new password. */
    sendCode: ({ way, email }) =>
      ask("code", { server: SERVER, email: name(email), for: way === "new" ? "account" : "password" }),
    signIn,
    /** Whose data is here, if it isn't from this rider. */
    other: (email) => {
      const kept = setting("account");
      return kept && kept.email !== name(email) ? kept.email : "";
    },
    signOut: () => leave("sign-out"),
    close: (password) => leave("delete", { password }),
    overview: () => ask("overview"),
    remove: (id) => ask("remove", { device: id }),
    changePassword: (current, password) => ask("password", { current, password }),
  };
}

export const account = createAccount({ call: (body) => api("account", body) });
export const useAccount = () => useSyncExternalStore(account.watch, account.info);

if (typeof document !== "undefined") {
  onEdit(() => account.later());
  document.addEventListener("visibilitychange", () =>
    document.hidden ? account.rest() : account.wake(),
  );
  window.addEventListener("online", () => account.sync());
  setInterval(() => document.hidden || account.sync(), OFTEN);
}
