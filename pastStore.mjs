// The rider's history from Intervals.icu (past.mjs) on this device. It loads once, year by
// year, and again after a month, because somebody can change or delete an old activity there.
import { get, set } from "idb-keyval";
import { useSyncExternalStore } from "react";
import { riderKey } from "./own.mjs";
import { isFromCoros } from "./corosData.mjs";
import { changedMonths, FIRST, fromRow, fromStrava, onlyCoros, patchedMonths, stravaDays, withMonths } from "./past.mjs";
import { notePast, setting } from "./saved.mjs";
import { api } from "./services.mjs";
import { dayKey } from "./training.mjs";

const AGAIN = 30 * 86400000;
/** `since` is the first day of what was loaded here, `next` the year that comes next, and `at`
 * when everything was there last. */
const EMPTY = { months: {}, strava: [], since: "", next: null, at: 0 };

/** `mine` tells whether the login here belongs to the rider of the account. */
export function createPast({ read, write, note, load, mine = () => true, now = Date.now, today = dayKey }) {
  let state = EMPTY;
  let view = { list: [], since: "", loading: null };
  let ready = null;
  let running = null;
  let wanted = { key: "", stopped: () => true };
  let session = 0;
  const screens = new Set();

  function publish(next, loading = view.loading) {
    const first = Object.keys(next.months).filter((month) => next.months[month].some(([id]) => !isFromCoros({ id }))).sort()[0];
    if (next.months !== state.months || next.strava !== state.strava)
      view = { ...view, list: [...Object.values(next.months).flat().map(fromRow), ...next.strava.map(fromStrava)] };
    state = next;
    // Without the login, it's what the account has.
    const since = [state.since, first && first + "-01"].filter(Boolean).sort()[0] ?? "";
    view = { ...view, since: state.at ? FIRST : since, loading };
    for (const changed of screens) changed();
  }
  const open = () =>
    (ready ??= Promise.resolve()
      .then(read)
      .catch(() => null)
      .then((saved) => publish({ ...EMPTY, ...saved })));
  function keep(next, loading) {
    publish(next, loading);
    // Without room on the disk it loads again the next time.
    return Promise.resolve(write(next)).catch(() => {});
  }
  function merge(list, from, to, more = {}, loading) {
    const changed = changedMonths(state.months, list, from, to);
    const months = Object.keys(changed);
    const saved = keep(
      {
        ...state,
        ...(months.length && { months: withMonths(state.months, changed) }),
        strava: list.some(({ source }) => source === "STRAVA") || state.strava.length ? stravaDays(state.strava, list, from, to) : state.strava,
        ...more,
      },
      loading,
    );
    if (months.length) note(months);
    return saved;
  }

  const thisYear = () => +today().slice(0, 4);
  async function fill() {
    await open();
    if (state.next === null && now() - state.at < AGAIN) return;
    if (state.next === null) publish({ ...state, next: thisYear() });
    const before = session;
    const over = () => before !== session || wanted.stopped() || !mine();
    while (state.next >= +FIRST.slice(0, 4)) {
      const year = state.next;
      if (over()) return;
      publish(state, year);
      const from = `${year}-01-01`;
      const to = [`${year}-12-31`, today()].sort()[0];
      const list = await load({ key: wanted.key, from, day: to, brief: true });
      if (over()) return;
      // It can start over meanwhile.
      if (state.next !== year) continue;
      const since = [state.since, from].filter(Boolean).sort()[0];
      await merge(list, from, to, { since, next: year - 1 }, year);
    }
    await keep({ ...state, next: null, at: now() });
  }

  return {
    view: () => view,
    watch(changed) {
      void open();
      screens.add(changed);
      return () => screens.delete(changed);
    },
    open,
    /** What the account has of it. */
    months: () => state.months,
    /** Months from the account. null removes one. They are here at once, and then on the disk. */
    async put(changed) {
      if (Object.keys(changed).length) await keep({ ...state, months: withMonths(state.months, changed) });
    },
    /** Activities from COROS (corosStore.mjs), and the ids of those that are gone. */
    async patch(list, gone) {
      await open();
      const changed = patchedMonths(state.months, list, gone);
      const months = Object.keys(changed);
      if (!months.length) return;
      await keep({ ...state, months: withMonths(state.months, changed) });
      note(months);
    },
    /** The newest activities, as Aero loads them all the time. */
    async recent(list, from, to) {
      await open();
      // A month is only right as a whole.
      if (mine() && state.since && state.since <= from) await merge(list, from, to);
    },
    /** Goes on where it stopped. After a problem, the next try does. */
    fill(key, stopped = () => false) {
      wanted = { key, stopped };
      return (running ??= fill()
        .catch(() => {})
        .finally(() => {
          running = null;
          publish(state, null);
        }));
    },
    /** Everything once more, for example with another login. */
    async again() {
      await open();
      await keep({ ...state, next: thisYear() });
    },
    /** Another account is on this device now. The history isn't for that one. */
    forget() {
      session++;
      return (ready = open().then(() => keep(EMPTY, null)));
    },
    /** The rider disconnected Intervals.icu. */
    async clear() {
      session++;
      await open();
      const left = onlyCoros(state.months);
      const months = Object.keys(state.months).filter((month) => left[month]?.length !== state.months[month].length);
      await keep({ ...EMPTY, months: left }, null);
      if (months.length) note(months);
    },
  };
}

const key = () => riderKey() + "rider-past-v1";
export const past = createPast({
  read: () => get(key()),
  write: (state) => set(key(), state),
  note: notePast,
  mine: () => !setting("account")?.login?.other,
  load: (body) =>
    api("activities", body).catch((e) => {
      // Should Intervals.icu not know one of the fields.
      if (/HTTP 4(00|04|22)/.test(e.message)) return api("activities", { ...body, brief: false });
      throw e;
    }),
});
export const usePast = () => useSyncExternalStore(past.watch, past.view);
