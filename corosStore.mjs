// Loads the finished workouts from COROS: the list first, and then the file of each new one
// (corosData.mjs). The workouts themselves are in the rider's history (pastStore.mjs), and this
// device also keeps what it has seen, and the seconds of the newest rides for the plan.
import { get, set } from "idb-keyval";
import { useSyncExternalStore } from "react";
import { filesOf, isFromCoros, isTwin, PREFIX, recordsOf, workoutsOf } from "./corosData.mjs";
import { LOOK_BACK } from "./outside.mjs";
import { riderKey } from "./own.mjs";
import { past } from "./pastStore.mjs";
import { addDaysStr } from "./planner.mjs";
import { dayKey } from "./training.mjs";

/** As far back as the training load and the levels need */
export const DAYS = 90;
/** COROS gives 50 files in 24 hours to all apps of a rider together. */
export const FILES = 40;
/** And it asks for an hour between two looks that nobody asked for. */
export const AGAIN = 60 * 60_000;
const DAY = 86_400_000;
/** Without a limit in the request, COROS answers with this many. */
const PAGE = 20;
/** A workout whose file doesn't come after this many tries is left out. */
const TRIES = 3;
/** Once everything is here, a look goes this far back. A watch can be away from its phone. */
const RECENT = 14;
const EMPTY = { of: "", from: "", since: "", at: 0, seen: {}, got: [], rides: {} };

const compact = (day) => day.replaceAll("-", "");
/** The workout that an activity belongs to. A file can have several. */
const labelOf = (id) => id.slice(PREFIX.length).replace(/-\d{1,2}$/, "");

/** `history` has the activities of the rider, and `read` and `write` are for this device. */
export function createCorosStore({ read, write, history, now = Date.now, today = dayKey }) {
  let state = EMPTY;
  let view = { since: "", at: 0, rides: {}, progress: null };
  let ready = null;
  let running = null;
  const screens = new Set();

  function publish(next, progress = view.progress) {
    state = next;
    view = { since: next.since, at: next.at, rides: next.rides, progress };
    for (const changed of screens) changed();
  }
  const open = () =>
    (ready ??= Promise.resolve()
      .then(read)
      .catch(() => null)
      .then((saved) => publish({ ...EMPTY, ...saved })));
  async function keep(next, progress) {
    publish(next, progress);
    await Promise.resolve(write(next)).catch(() => {});
  }

  /** All workouts from one day to another. A full answer can have left some out. */
  async function list(tool, from, to) {
    const { list: found, more } = recordsOf(await tool("querySportRecords", { startDate: compact(from), endDate: compact(to) }));
    if ((found.length < PAGE && !more) || from === to) return found;
    const middle = addDaysStr(from, Math.floor((Date.parse(to) - Date.parse(from)) / DAY / 2));
    const halves = [await list(tool, addDaysStr(middle, 1), to), await list(tool, from, middle)];
    return [...new Map(halves.flat().map((one) => [one.label, one])).values()];
  }

  async function load({ tool, known, profile, all, stopped }) {
    await history.open();
    await keep({ ...state, at: now() });
    const to = today();
    const begin = state.from || addDaysStr(to, 1 - DAYS);
    const whole = all || state.since !== begin;
    const from = whole ? begin : [begin, addDaysStr(to, -RECENT)].sort().at(-1);
    const records = (await list(tool, from, to)).sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
    if (stopped()) return 0;

    // Also those that another device of the rider loaded
    const have = new Map();
    for (const a of history.list()) if (isFromCoros(a)) have.set(labelOf(a.id), [...(have.get(labelOf(a.id)) ?? []), a]);
    const there = new Set(records.map(({ label }) => label));
    // Deleted at COROS. The first and the last day can have another date there.
    const gone = [...have].filter(([label, [a]]) => !there.has(label) && a.day > from && a.day < to);
    if (gone.length) await history.patch([], gone.flatMap(([, list]) => list.map(({ id }) => id)));

    const others = known();
    const isHere = ({ label, start, end }) =>
      have.has(label) || (state.seen[label] ?? 0) >= TRIES || (start && end && others.some((a) => isTwin(a, { start: new Date(start).toISOString(), seconds: (end - start) / 1000 })));
    const missing = records.filter((one) => !isHere(one));
    const open = new Set(missing);
    let added = 0;
    let failed = null;
    let fresh = [];
    let rides = Object.fromEntries(Object.entries(state.rides).filter(([, { day }]) => day >= addDaysStr(to, -LOOK_BACK)));
    const save = async () => {
      if (fresh.length) await history.patch(fresh);
      fresh = [];
      await keep({ ...state, rides }, { done: added, of: missing.length });
    };
    publish(state, { done: 0, of: missing.length });
    for (const one of missing) {
      const got = state.got.filter((at) => now() - at < DAY);
      if (stopped()) break;
      if (got.length >= FILES) {
        failed = Error("COROS only gives so many workouts a day. The rest comes tomorrow.");
        break;
      }
      state = { ...state, got: [...got, now()] };
      try {
        const files = filesOf(await tool("downloadActivityFitFiles", { labelId: one.label, ...(one.sport != null && { sportType: one.sport }) }));
        if (!files.length) throw Object.assign(Error("No file"), { refused: true });
        const workouts = await workoutsOf(files[0], one.label, profile()).catch(() => []);
        fresh.push(...workouts.map(({ activity }) => activity));
        for (const { activity, samples } of workouts)
          if (/Ride$/.test(activity.type) && activity.day >= addDaysStr(to, -LOOK_BACK)) rides = { ...rides, [activity.id]: { day: activity.day, samples } };
        // One without a workout in it doesn't come again.
        if (!workouts.length) state = { ...state, seen: { ...state.seen, [one.label]: TRIES } };
        open.delete(one);
        added++;
      } catch (e) {
        failed = e;
        // Without a connection, every other one would fail too.
        if (!e.refused) break;
        state = { ...state, seen: { ...state.seen, [one.label]: (state.seen[one.label] ?? 0) + 1 } };
        if (state.seen[one.label] >= TRIES) open.delete(one);
      }
      if (fresh.length >= 5) await save();
      else publish(state, { done: added, of: missing.length });
    }
    // From this day on, nothing is missing.
    const newest = [...open].map(({ start }) => (start ? dayKey(0, start) : to)).sort().at(-1);
    state = { ...state, from: begin, since: newest ? addDaysStr(newest, 1) : whole ? begin : state.since, at: now() };
    await save();
    if (failed) throw failed;
    return added;
  }

  return {
    view: () => view,
    watch(changed) {
      void open();
      screens.add(changed);
      return () => screens.delete(changed);
    },
    open,
    /** The account that was here when the rider signed in */
    of: () => state.of,
    /** Whether it's time to look again */
    due: () => now() - state.at >= AGAIN || now() < state.at,
    /** Loads what is new, and returns how many that were. `known` are the workouts that Aero has from
     * elsewhere, and `all` looks at all days again. */
    load(options) {
      return (running ??= open()
        .then(() => load({ all: false, stopped: () => false, ...options }))
        .catch((e) => {
          // It doesn't count as a look.
          if (/^Could not reach/.test(e.message)) state = { ...state, at: 0 };
          throw e;
        })
        .finally(() => {
          running = null;
          publish(state, null);
        }));
    },
    /** A new login, for the account `of` */
    async begin(of) {
      await open();
      await keep({ ...EMPTY, got: state.got, of }, null);
    },
    /** The rider disconnected COROS. */
    async clear() {
      await open();
      await running?.catch(() => {});
      await keep({ ...EMPTY, got: state.got }, null);
      await history.patch([], history.list().filter(isFromCoros).map(({ id }) => id));
    },
  };
}

const key = () => riderKey() + "rider-coros-v1";
export const corosStore = createCorosStore({
  read: () => get(key()),
  write: (state) => set(key(), state),
  history: { open: past.open, list: () => past.view().list, patch: past.patch },
});
export const useCorosStore = () => useSyncExternalStore(corosStore.watch, corosStore.view);
