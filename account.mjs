// The rider's account on this device: who is signed in, and when it syncs. The rules
// are in shared/account.ts. The requests and the key are in mobile/account.ts on
// Android and in account.py on the desktop.
import { useSyncExternalStore } from "react";
import { past } from "./pastStore.mjs";
import { newRider, onEdit, put, setting } from "./saved.mjs";
import { api } from "./services.mjs";
import { newState, same, syncAccount } from "./shared/account.ts";
import { readItem } from "./shared/checks.ts";
import { HOME } from "./shared/keys.ts";

/** The server of this build. Another one: VITE_ACCOUNT_SERVER=https://… npm run build */
export const SERVER = import.meta.env?.VITE_ACCOUNT_SERVER || HOME;

const SOON = 5000; // After the last change.
const OFTEN = 5 * 60000; // For news from the other devices.
const FRESH = 60000;

/** Where the history is (pastStore.mjs). */
const nowhere = { open: async () => {}, months: () => ({}), put: async () => {}, forget() {} };

export function createAccount({ call, now = Date.now, past = nowhere }) {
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
  /** Where this device keeps the login to Intervals.icu (Providers.jsx). */
  let vault = null;
  let taken = ""; // The login that Intervals.icu took last.
  let missed = false; // The vault wasn't open yet.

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
    sessions: setting("sessions"),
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
    await past.open();
    return { data: { workouts, rides }, state: { ...newState(), ...state } };
  }

  class Stopped extends Error {}
  /** A sync ends when a ride starts or the rider signs out. */
  function device(stopped) {
    const go = () => {
      if (stopped()) throw new Stopped();
    };
    return {
      // Before it was in the account, the game could be on at one device and off at another. Then
      // it's on: a device where it was off says nothing until the rider turns it off there.
      fresh: { ...newRider, useSpace: false },
      check: readItem,
      now,
      async read() {
        const { data, state } = await local();
        go();
        return { local: { ...settings(), ...data, past: past.months() }, state: { ...state, edited: edited() } };
      },
      async save(change) {
        const { data, state } = await local();
        go();
        // Up to put() without a pause, so that nothing the rider does gets lost.
        const before = past.months();
        const next = change({ ...settings(), ...data, past: before }, { ...state, edited: edited() });
        const { edited: left, ...known } = next.state;
        const { workouts, rides, past: months, ...rest } = next.local;
        const written = past.put(changes(before, months));
        put({ ...rest, account: { ...setting("account"), edited: left } });
        const news = {
          workouts: changes(data.workouts, workouts),
          rides: changes(data.rides, rides),
          state: known.version === state.version ? null : known,
        };
        const changed = Object.keys({ ...news.workouts, ...news.rides }).length > 0;
        // Aero never asks again for what it has by then.
        await written;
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

  const login = () => setting("account")?.login ?? { version: 0 };
  /** The rider connects Intervals.icu once, for all devices. Only a login that works goes to
   * the account, so that a wrong one can't replace it on the others. */
  async function shareLogin(stopped) {
    const mine = vault?.read();
    missed = mine === undefined;
    if (missed) return;
    const { version, edited, gone = false, other } = login();
    const works = mine === taken;
    // A vault that was lost doesn't mean that the rider disconnected it.
    const changed = edited && gone === !mine;
    if (changed && mine && !works) return;
    const { version: latest, login: theirs } = await ask("login", {
      service: "intervals",
      since: mine || changed ? version : 0,
      ...(changed
        ? { login: mine || null, age: Math.max(0, now() - edited) }
        : mine && works && !version && !other && { login: mine }),
    });
    const same = () => vault?.read() === mine && login().edited === edited;
    if (stopped()) throw new Stopped();
    if (latest === undefined || !same()) return;
    // First, because a version without its login would never be asked for again.
    const next = typeof theirs === "string" ? theirs : "";
    if (latest && theirs !== undefined && next !== mine) await vault.write(next);
    if (stopped()) throw new Stopped();
    put({
      account: { ...setting("account"), login: { version: latest, ...(!latest && other && { other }) } },
    });
  }

  let session = 0;
  async function run() {
    const mine = session;
    const stopped = () => paused || mine !== session;
    update({ busy: true, rides: 0 });
    try {
      // Before the rides, which can take long on a new device.
      let failed = null;
      await shareLogin(stopped).catch((e) => {
        if (e instanceof Stopped) throw e;
        failed = e;
      });
      await syncAccount(device(stopped)).catch((e) => {
        throw e instanceof Stopped ? e : (failed ?? e);
      });
      if (failed) throw failed;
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
  function begin(email, id) {
    const other = !!setting("account") && setting("account").email !== email;
    const login = { version: 0, other };
    if (other) void past.forget();
    put({ account: { email, id, on: true, edited: {}, last: null, ...(other && { login }) } });
  }

  const name = (email) => email.trim().toLowerCase();
  /** `way` is "in", "new", or "forgot" for a new password. */
  async function signIn({ way, email, password, code, agreed }) {
    const kept = setting("account");
    // The same account goes on where it stopped. An address can get a new account.
    const keep = kept?.on ? kept.id : null;
    const { account } = await ask({ in: "sign-in", new: "create", forgot: "recover" }[way], {
      server: SERVER,
      email: name(email),
      password,
      code,
      keep,
      ...(way === "new" && { agreed }),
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
    /** `read` returns the login to Intervals.icu, "" without one, or undefined if it isn't
     * known or the rider is typing. `write` saves the one of the account. */
    keepLogin(place) {
      vault = place;
      return () => {
        vault = null;
      };
    },
    loginKnown() {
      if (missed) later();
    },
    /** The rider connected or disconnected Intervals.icu here. */
    loginChanged(gone) {
      if (!setting("account")?.on) return;
      put({ account: { ...setting("account"), login: { ...login(), edited: now(), gone } } });
      later();
    },
    /** Intervals.icu took this login. */
    loginWorks(which) {
      if (taken === which) return;
      taken = which;
      if (info.on && (login().edited || !login().version)) later();
    },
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

export const account = createAccount({ call: (body) => api("account", body), past });
export const useAccount = () => useSyncExternalStore(account.watch, account.info);

if (typeof document !== "undefined") {
  onEdit(() => account.later());
  document.addEventListener("visibilitychange", () =>
    document.hidden ? account.rest() : account.wake(),
  );
  window.addEventListener("online", () => account.sync());
  setInterval(() => document.hidden || account.sync(), OFTEN);
}
