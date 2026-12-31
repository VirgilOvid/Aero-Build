// The rider's own workouts: steps and repeats in the editor, and blocks in the Library.
//
// They are saved like imported files, as rows of source "Local". So the account, phone sync
// and backups have them too, also with an older Aero. Such a row never changes there: only its
// id counts. An edited workout is therefore a new row, and its id says of which one:
//   Local: + ae00 + 20 random digits for the workout + 8 digits for the time of this version
// The Library lists the newest version. An older one stays if it was ridden, for that ride.
import { zone } from "./power.mjs";
import { libraryId } from "./search.mjs";

/** From percent of FTP and seconds to what the services accept (shared/checks.ts). */
export const LIMITS = { sec: [5, 14400], pct: [10, 400], times: [2, 99], total: 43200, blocks: 1500 };
const clamp = (x, [low, high]) => Math.max(low, Math.min(high, x));
const round2 = (x) => Math.round(x * 100) / 100;

let made = 0;
/** For the screen only. */
const key = () => ++made;

export const step = (sec, from, to = from, more) => ({ key: key(), sec, from, to, cadence: null, ...more });
export const repeat = (times, steps) => ({ key: key(), times, steps });

/** What the buttons add, each with a new key. */
export const ADD = {
  warmup: ["Warm-up", () => step(600, 45, 70, { name: "Warm-up" })],
  steady: ["Steady", () => step(600, 65)],
  intervals: ["Intervals", () => repeat(4, [step(240, 105), step(180, 50)])],
  ramp: ["Ramp", () => step(300, 60, 90)],
  cooldown: ["Cool-down", () => step(300, 60, 40, { name: "Cool-down" })],
};
export const blank = () => [ADD.warmup[1](), ADD.cooldown[1]()];

const NAMES = ["", "Recovery", "Endurance", "Tempo", "Threshold", "VO₂ max", "Anaerobic", "Sprint"];
const zoneName = (pct) => (pct >= 88 && pct < 95 ? "Sweet spot" : NAMES[zone(pct)]);
/** What the ride screen calls a step. A name from elsewhere stays until the power changes. */
export const nameOf = (s) => s.name || (s.from === s.to ? zoneName(s.from) : "Ramp");

/** Every step in the order of the ride: its key, and the round and place it's in. */
export const ridden = (steps) =>
  steps.flatMap((one) =>
    one.steps
      ? Array.from({ length: one.times }, (_, round) => one.steps.map((s, i) => ({ step: s, group: one, round, i }))).flat()
      : [{ step: one }],
  );
export const seconds = (steps) => ridden(steps).reduce((sum, { step }) => sum + step.sec, 0);

/** A ramp as small steps, as with files (catalog.py): of 15 seconds or more, 60 at most. */
function stairs({ sec, from, to }) {
  if (from === to) return [[sec, from]];
  const n = Math.min(60, Math.max(1, Math.floor((sec + 14) / 15)));
  return Array.from({ length: n }, (_, i) => [
    Math.round(((i + 1) * sec) / n) - Math.round((i * sec) / n),
    round2(from + ((to - from) * (i + 0.5)) / n),
  ]);
}

/** The blocks of a row, [name, seconds, % of FTP, cadence]. The first step of a repeat has the
 * number of its round in its name, and toSteps() finds the repeat by it. */
export const toBlocks = (steps) =>
  ridden(steps).flatMap(({ step: s, round, i }) =>
    stairs(s).map(([sec, pct]) => [nameOf(s) + (i === 0 ? " " + (round + 1) : ""), sec, pct, s.cadence || null]),
  );

/** Blocks as steps, where small ones that make a ramp are one. */
function parts(blocks) {
  const found = [];
  for (let at = 0; at < blocks.length; ) {
    const [name, sec, pct, cadence] = blocks[at];
    let next = at + 1;
    while (next < blocks.length && next - at < 60 && blocks[next][0] === name && blocks[next][3] === cadence) next++;
    // The longest one that the blocks of a ramp are exactly.
    let ramp = null;
    for (; next - at > 1 && !ramp; next--) {
      const some = blocks.slice(at, next);
      const rise = (some.at(-1)[2] - pct) / (some.length - 1);
      const whole = (x) => (Math.abs(x - Math.round(x)) < 0.06 ? Math.round(x) : round2(x));
      const one = { sec: some.reduce((sum, b) => sum + b[1], 0), from: whole(pct - rise / 2), to: whole(some.at(-1)[2] + rise / 2) };
      const same = stairs(one);
      if (rise && same.length === some.length && same.every(([s, p], i) => s === some[i][1] && Math.abs(p - some[i][2]) < 0.02))
        ramp = { ...one, count: some.length };
    }
    found.push({ name, sec: ramp?.sec ?? sec, from: ramp?.from ?? pct, to: ramp?.to ?? pct, cadence: cadence || null });
    at += ramp?.count ?? 1;
  }
  return found;
}

const plain = (name) => name.replace(/ \d+$/, "");
const alike = (a, b) => ["sec", "from", "to", "cadence"].every((k) => a[k] === b[k]) && plain(a.name) === plain(b.name);
const AUTO = new Set([...NAMES.slice(1), "Sweet spot", "Ramp", "Steady"]);
function toStep({ name, ...rest }) {
  const label = plain(name);
  return { ...step(rest.sec, rest.from, rest.to, rest), ...(!AUTO.has(label) && label && { name: label }) };
}

/** The steps of a workout, to change them. `own`: it was made here, so its names tell the
 * repeats. Those of any other workout are what comes again and again. */
export function toSteps(blocks, own) {
  const all = parts(blocks);
  const steps = [];
  /** How often `size` parts come from `at` on. */
  const rounds = (at, size) => {
    let n = 1;
    while (
      at + (n + 1) * size <= all.length &&
      all.slice(at, at + size).every((part, i) => {
        const other = all[at + n * size + i];
        return alike(part, other) && (!own || i || other.name === plain(part.name) + " " + (n + 1));
      })
    )
      n++;
    return n;
  };
  for (let at = 0; at < all.length; ) {
    let best = { n: 1, size: 1 };
    if (!own || / 1$/.test(all[at].name))
      for (let size = 1; size <= Math.min(own ? 50 : 8, (all.length - at) / 2); size++) {
        const n = Math.min(rounds(at, size), LIMITS.times[1]);
        if (n > 1 && (n - 1) * size > (best.n - 1) * best.size) best = { n, size };
      }
    const some = all.slice(at, at + best.size).map(toStep);
    steps.push(...(best.n > 1 ? [repeat(best.n, some)] : some));
    at += best.n * best.size;
  }
  return steps;
}

/** The steps of any workout in the Library, for a copy. */
export const stepsOf = (w) =>
  toSteps(w.intervals.map((b) => [b.name, b.durationSec, b.pctFtp, b.cadenceTarget ?? null]), isOwn(w.id));
/** Not a test, whose steps are its meaning. */
export const canEdit = (w) => !w.isRampTest && !w.isTrainerTest && w.intervals.length > 0 && !w.intervals.some((b) => b.free);

/** Changes the step or repeat with this key. `change` returns what takes its place, as a list. */
export const edit = (steps, key, change) =>
  steps.flatMap((one) => {
    if (one.key === key) return change(one);
    if (!one.steps?.some((s) => s.key === key)) return [one];
    const inside = edit(one.steps, key, change);
    return inside.length ? [{ ...one, steps: inside }] : [];
  });
export const find = (steps, key) => {
  for (const one of steps) {
    if (one.key === key) return one;
    const inside = one.steps && find(one.steps, key);
    if (inside) return inside;
  }
};
const fresh = (one) => ({ ...one, key: key(), ...(one.steps && { steps: one.steps.map(fresh) }) });
export const copy = (steps, id) => {
  let last;
  const next = edit(steps, id, (one) => [one, (last = fresh(one))]);
  return [next, last?.key];
};
/** One place earlier or later, within its repeat. The same list if there is none. */
export function move(steps, key, way) {
  const at = steps.findIndex((one) => one.key === key);
  if (at < 0) return steps.map((one) => (one.steps?.some((s) => s.key === key) ? { ...one, steps: move(one.steps, key, way) } : one));
  const to = at + way;
  if (to < 0 || to >= steps.length) return steps;
  const next = [...steps];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}
export const canMove = (steps, key, way) => {
  const list = steps.some((one) => one.key === key) ? steps : (steps.find((one) => one.steps?.some((s) => s.key === key))?.steps ?? []);
  const to = list.findIndex((one) => one.key === key) + way;
  return to >= 0 && to < list.length;
};
/** After what is picked. Without that, before the cool-down. */
export function add(steps, one, after) {
  const at = steps.findIndex((s) => s.key === after || s.steps?.some((t) => t.key === after));
  const cool = steps.at(-1)?.name === "Cool-down" && one.name !== "Cool-down" ? steps.length - 1 : steps.length;
  const to = at < 0 || one.name === "Cool-down" ? cool : at + 1;
  return [...steps.slice(0, to), one, ...steps.slice(to)];
}
/** Several times, with a rest in between, or once. */
export const group = (steps, key) => edit(steps, key, (one) => [repeat(4, [one, step(Math.max(30, Math.min(300, one.sec)), 50)])]);
export const ungroup = (steps, key) => edit(steps, key, (one) => one.steps);

/** Changes of a step, within what a trainer and the services take. Another power gives it
 * another name. */
export function change(one, { sec, from, to, cadence, times }) {
  const next = { ...one };
  if (times != null) next.times = clamp(Math.round(times), LIMITS.times);
  if (sec != null) next.sec = clamp(Math.round(sec), LIMITS.sec);
  if (from != null) next.from = clamp(round2(from), LIMITS.pct);
  if (to != null) next.to = clamp(round2(to), LIMITS.pct);
  if (cadence !== undefined) next.cadence = cadence;
  if ((next.from !== one.from || next.to !== one.to) && !/^(Warm-up|Cool-down)$/.test(one.name)) delete next.name;
  return next;
}

/** Seconds as "4:30" or "1:05:00". */
export function clock(sec) {
  const [h, m, s] = [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), String(sec % 60).padStart(2, "0")];
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
/** What somebody types for a length, in seconds, or null: "4:30", "1:05:00", "90 s", "1 h 30",
 * and "5" or "7,5" for minutes. */
export function readClock(text) {
  const entry = text.trim().toLowerCase().replace(",", ".");
  if (/^\d+(:[0-5]?\d){1,2}$/.test(entry)) return entry.split(":").reduce((sum, n) => sum * 60 + +n, 0);
  const parts = /^(?:([\d.]+) ?h)? ?(?:([\d.]+) ?(?:m|min|'|$))? ?(?:([\d.]+) ?(?:s|sec|"))?$/.exec(entry);
  if (!entry || !parts) return null;
  const [, h = 0, m = 0, s = 0] = parts;
  const sec = Math.round(h * 3600 + m * 60 + +s);
  return Number.isFinite(sec) ? sec : null;
}
/** The next longer or shorter length: short steps change by a few seconds, long ones by minutes. */
export function nextLength(sec, way) {
  const at = way < 0 ? sec - 1 : sec;
  const unit = at < 60 ? 5 : at < 300 ? 15 : 60;
  return way > 0 ? Math.floor(sec / unit) * unit + unit : Math.ceil(sec / unit) * unit - unit;
}
/** "90-95" or "90", null for none, and undefined for anything else. */
export function readCadence(text) {
  const entry = text.trim().replace(/\s|rpm/gi, "").replace("–", "-");
  if (!entry) return null;
  const [low, high = low] = entry.split("-").map(Number);
  return /^\d+(-\d+)?$/.test(entry) && low >= 30 && high >= low && high <= 200 ? entry : undefined;
}

/** What it's called unless the rider says something else: "VO₂ max 4×4" or "Endurance 60 min". */
export function autoName(steps) {
  let hardest = null;
  const load = (s) => Math.max(s.from, s.to) ** 4 * s.sec;
  for (const one of steps)
    for (const s of one.steps ?? [one]) {
      const times = one.times ?? 1;
      if (!hardest || times * load(s) > hardest.load) hardest = { s, times, load: times * load(s) };
    }
  if (!hardest) return "";
  const { s, times } = hardest;
  const name = zoneName(Math.max(s.from, s.to));
  if (times === 1) return `${name} ${Math.round(seconds(steps) / 60)} min`;
  return `${name} ${times}×${s.sec % 60 ? (s.sec < 60 ? s.sec + " s" : Math.floor(s.sec / 60) + ":" + String(s.sec % 60).padStart(2, "0")) : s.sec / 60}`;
}

/** Why it can't be saved, or "". */
export function problem(steps) {
  if (!steps.length) return "No steps";
  if (seconds(steps) > LIMITS.total) return "12 hours at most";
  if (toBlocks(steps).length > LIMITS.blocks) return "Too many steps";
  return "";
}

// The ids
const OWN = /^Local:ae00[0-9a-f]{28}$/;
export const isOwn = (id) => OWN.test(id);
/** The same for every version of a workout. */
export const familyOf = (id) => (isOwn(id) ? id.slice(0, 30) : id);
const versionOf = (id) => (isOwn(id) ? parseInt(id.slice(30), 16) : 0);
const hex = (n, digits) => n.toString(16).padStart(digits, "0");
/** An id for a new workout, or for the next version of one. A file keeps its own. */
export function newId(before, now = Date.now(), random = crypto.getRandomValues(new Uint8Array(10))) {
  const time = Math.floor(now / 1000);
  if (isOwn(before)) return familyOf(before) + hex(Math.max(time, versionOf(before) + 1), 8);
  return "Local:ae00" + [...random].map((b) => hex(b, 2)).join("") + hex(time, 8);
}

/** The rows that the Library lists, and older versions that only their rides need. */
export function versions(rows) {
  const newest = new Map();
  for (const { id } of rows) {
    const last = newest.get(familyOf(id));
    if (!last || versionOf(id) > versionOf(last)) newest.set(familyOf(id), id);
  }
  const listed = (row) => newest.get(familyOf(row.id)) === row.id;
  return { rows: rows.filter(listed), older: rows.filter((row) => !listed(row)) };
}

/** What an edited workout changes besides itself: the coming days and the favorite are of the
 * new version. A ridden day keeps the one that was ridden. */
export function replaceIn({ plans, favorites }, before, after, ridden, today) {
  const old = (id) => typeof id === "string" && familyOf(libraryId(id)) === familyOf(before);
  const kept = (day) => day < today || ridden.has(day);
  return {
    plans: Object.fromEntries(Object.entries(plans).map(([day, id]) => [day, old(id) && !kept(day) ? after : id])),
    favorites: [...new Set(favorites.map((id) => (old(id) ? after : id)))],
  };
}
