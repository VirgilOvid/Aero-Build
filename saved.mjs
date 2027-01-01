// The rider's settings: in memory for the screens, in localStorage (own.mjs), and on the
// desktop in the rider file too. A change is saved at once, together with the note
// that the account needs it (shared/account.ts).
import { useEffect, useState, useSyncExternalStore } from "react";
import { own } from "./own.mjs";
import { noteItems, same, saveSettings } from "./shared/account.ts";

/** The profile that nobody has filled in yet. */
export const newRider = {
  name: "Rider",
  riderType: "Indoor cycling",
  ftp: 200,
  weightKg: 75.5,
  audioCues: true,
};

/** Until something is saved. */
const first = { profile: newRider, favorites: [], plans: {}, space: {}, sessions: {} };

/** Aero once gave everybody the same two heart rates. They say nothing about the rider. */
const clean = (key, value) => {
  if (key !== "profile" || value?.maxHr !== 184 || value.restingHr !== 47) return value;
  const { maxHr, restingHr, ...profile } = value;
  return profile;
};
const values = new (class extends Map {
  set(key, value) {
    return super.set(key, clean(key, value));
  }
})();
const screens = new Set();
const edits = new Set();

export function setting(key) {
  if (!values.has(key)) {
    let saved = null;
    try {
      saved = JSON.parse(own.getItem("aero:" + key) ?? "null");
    } catch {}
    values.set(key, saved ?? first[key] ?? null);
  }
  return values.get(key);
}

/** Saves with `work`, which returns what it saved, and tells the screens. */
function keep(work) {
  let saved = {};
  try {
    saved = work();
  } catch {
    window.alert(
      "Local storage is unavailable. Export any new recordings before closing Aero.",
    );
  }
  for (const [key, value] of Object.entries(saved)) {
    values.set(key, value);
    window.aero
      ?.savePreference(key, value)
      .catch(() => window.alert("Could not save the rider file. Check available disk space."));
  }
  for (const update of screens) update();
  return saved;
}
/** What the rider changes. */
function edit(work) {
  if (keep(work).account) for (const changed of edits) changed();
}

export function save(changes) {
  // Also if it can't be saved.
  for (const [key, value] of Object.entries(changes)) values.set(key, value);
  edit(() => saveSettings(own, changes));
}

/** What comes from the account, or is about it. Without a note. */
export function put(changes) {
  const news = Object.entries(changes).filter(([key, value]) => !same(setting(key), value));
  if (news.length) store(Object.fromEntries(news));
}
function store(changes) {
  keep(() => {
    for (const [key, value] of Object.entries(changes))
      own.setItem("aero:" + key, JSON.stringify(value));
    return changes;
  });
}

/** Reads everything again, after a restore changed localStorage. */
export const reload = () => values.clear();

/** Rides that were saved again, by id. */
export const noteRides = (...ids) =>
  edit(() => noteItems(own, ids.map((id) => "ride/" + id)));

/** Months of the history that changed (past.mjs). */
export const notePast = (months) =>
  edit(() => noteItems(own, months.map((month) => "past/" + month)));

/** Imported workouts that came or went, as rows. */
export function noteWorkouts(before, after) {
  const without = (rows, others) => {
    const ids = new Set(others.map((row) => row.id));
    return rows.filter((row) => !ids.has(row.id)).map((row) => "workout/" + row.id);
  };
  const keys = [...without(before, after), ...without(after, before)];
  edit(() => noteItems(own, keys));
}

/** `changed` runs after everything the account doesn't have yet. */
export function onEdit(changed) {
  edits.add(changed);
  return () => edits.delete(changed);
}

const watch = (update) => {
  screens.add(update);
  return () => screens.delete(update);
};

/** useState, but saved. */
export function useSaved(key) {
  const value = useSyncExternalStore(watch, () => setting(key));
  const [set] = useState(
    () => (next) =>
      save({ [key]: typeof next === "function" ? next(setting(key)) : next }),
  );
  // The rider file and a backup have the first values too.
  useEffect(() => store({ [key]: setting(key) }), []);
  return [value, set];
}
