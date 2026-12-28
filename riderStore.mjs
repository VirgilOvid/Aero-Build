import { get, update } from "idb-keyval";
import { useEffect, useSyncExternalStore } from "react";
import { emptyData, validate } from "./riderData.mjs";
import { learn } from "./variety.mjs";
import { riderKey } from "./own.mjs";
const listeners = new Set();
let state = emptyData(),
  ready;
function publish(s) {
  state = s;
  for (const f of listeners) f();
}
function subscribe(f) {
  listeners.add(f);
  return () => listeners.delete(f);
}
const key = () => riderKey() + "rider-history-v1";
function initialize() {
  return (ready ??= get(key())
    .then((d) => publish(d ? validate(d) : emptyData()))
    .catch(() => publish({ ...emptyData(), error: "History unavailable. Check device storage." })));
}
export function useData() {
  useEffect(() => {
    initialize();
  }, []);
  return useSyncExternalStore(subscribe, () => state);
}
export async function change(fn) {
  await initialize();
  let next;
  await update(key(), (old) => (next = validate(fn(old ? validate(old) : emptyData()))));
  publish(next);
}
export function remember(w, rating) {
  return change((d) => ({ ...d, prefs: learn(d.prefs, w, rating) }));
}
/** No choice counts as neither. */
export const ratings = [
  [-3, "Never again"],
  [-1, "Disliked"],
  [1, "Liked"],
  [3, "Loved"],
];
