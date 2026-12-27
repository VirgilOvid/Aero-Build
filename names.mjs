import { STELLAR } from "./stellar.mjs";

// Only names are editable. Variants use the same permanent key as their parent.
export function rename(names, id, value) {
  if (!Object.hasOwn(STELLAR, id)) return names;
  const next = { ...names };
  const name = value.trim().slice(0, 48);
  if (name && name !== STELLAR[id]) next[id] = name;
  else delete next[id];
  return next;
}

export function namedRecipe(row, names) {
  const name = names?.[row.id];
  return typeof name === "string" && name.trim() ? { ...row, name } : row;
}

const time = (seconds) => Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
const unique = (values) => [...new Set(values)];

/** Derived from the prescription only. The editable display name never enters it. */
export function technicalName(w, kind) {
  const work = w.intervals.filter((b) => b.phase === "work");
  const recovery = w.intervals.filter((b) => b.phase === "recovery" || b.phase === "set-rest");
  const pct = work.length ? work.map((b) => b.pctFtp) : w.intervals.map((b) => b.pctFtp);
  const low = Math.round(Math.min(...pct)), high = Math.round(Math.max(...pct));
  const power = (low === high ? low : low + "–" + high) + "% FTP";
  const rest = unique(recovery.map((b) => time(b.durationSec)));
  return [w.brief || kind, power, rest.length && rest.join("/") + " recovery", w.durationMin + " min"].filter(Boolean).join(" · ");
}
