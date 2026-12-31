import { stellarTitle } from "./stellarVariants.mjs";
import { LABELS, ROWS } from "./focused.mjs";
import { kindOf } from "./levels.mjs";
import { MOST_WORK, suitsRider, reserve, RESERVE_FLOOR, withinLoad, easyEnough } from "./dose.mjs";
import { shape, styleOf, preference, fitEvidence } from "./variety.mjs";

// Version 1. An ID captures every choice needed for playback, including the
// work dose. Never consult current preferences or the catalog during replay. Plans and
// rides keep the ID alone, so a change to these steps needs a new version (gen2).
export const profiles = [
  "Sustained",
  "Ramped",
  "Peaking",
  "Pyramid",
  "Rolling",
  "Staircase",
  "Progressive",
  "Fast finish",
  "Mixed",
  "Over-unders",
  "Hard starts",
  "Microbursts",
  "Clustered",
];
const aerobic = [...profiles.slice(0, 9), "Clustered"];
export const objectives = {
  endurance: ["Endurance", 58, 72, 120, aerobic],
  tempo: ["Tempo", 77, 86, 120, aerobic],
  sweet: ["Sweet spot", 88, 94, 120, aerobic],
  threshold: ["Threshold", 95, 104, 105, [...aerobic, "Over-unders"]],
  vo2: ["VO₂ max", 106, 119, 75, ["Sustained", "Progressive", "Hard starts", "Microbursts", "Peaking", "Mixed"]],
  anaerobic: ["Anaerobic", 122, 140, 60, ["Sustained", "Progressive", "Peaking", "Mixed"]],
  sprint: ["Sprint", 155, 180, 60, ["Sustained", "Progressive", "Peaking"]],
};
const step = (s, p, phase = "work") => [phase === "work" ? "Effort" : phase, s, p, null, phase];
const rest = (s, p = 50) => step(s, p, "recovery");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const scaled = (s, n, fn) =>
  Array.from({ length: n }, (_, i) =>
    step(Math.floor(((i + 1) * s) / n) - Math.floor((i * s) / n), Math.round(fn(i / (n - 1)))),
  );
function effort(style, s, i, n, low, high, pattern) {
  const mid = Math.round((low + high) / 2),
    x = i / (n - 1);
  const rise = (t) => low + (high - low) * t;
  const wave = (t) => 1 - Math.abs(2 * t - 1);
  const steps = Math.min(48, Math.floor(s / 15));
  switch (style) {
    case "Clustered": {
      // Keep the set window fixed. Short floats replace work within it.
      const count = s >= 540 ? 3 : 2;
      const gap = pattern % 2 ? 30 : 45;
      const work = s - (count - 1) * gap;
      const reps = scaled(work, count, rise);
      return reps.flatMap((rep, j) => (j ? [rest(gap, 62), rep] : [rep]));
    }
    case "Ramped":
      return scaled(s, steps, rise);
    case "Pyramid":
      return scaled(s, steps, (t) => rise(wave(t)));
    case "Rolling":
      return scaled(s, steps, (t) => rise(wave((t * (2 + (pattern % 2))) % 1)));
    case "Staircase":
      return scaled(s, 3 + (pattern % 2), rise);
    case "Fast finish":
      return [step(s - 90, low), ...scaled(90, 6, rise)];
    case "Over-unders":
      return scaled(s, 2 * Math.max(2, Math.round(s / (pattern % 2 ? 120 : 180))), (t) => mid).map(([_, d], j) =>
        step(d, j % 2 ? 102 : 96),
      );
    case "Peaking":
      return [step(s, Math.round(rise(wave(x))))];
    case "Progressive":
      return [step(s, Math.round(rise(x)))];
    case "Hard starts":
      return [step(30, high), step(s - 30, low + 2)];
    case "Microbursts": {
      const on = pattern % 2 ? 30 : 40;
      return Array.from({ length: s / 60 }, () => [step(on, high), rest(60 - on)]).flat();
    }
    case "Mixed": {
      const shapes =
        low >= 121
          ? ["Progressive", "Peaking", "Sustained"]
          : low >= 106
            ? ["Hard starts", "Sustained", "Progressive"]
            : ["Sustained", low === 95 ? "Over-unders" : "Rolling", "Ramped", "Fast finish"];
      return effort(shapes[(i + pattern) % shapes.length], s, i, n, low, high, pattern);
    }
    default:
      return [step(s, mid)];
  }
}
/** `replayed` is for a saved ride. It stays what it was when the load rules change. */
function construct(build, kind, min, style, n, seconds, pattern, center, replayed) {
  const [label, lo, hi, max, allowed] = objectives[kind];
  if (
    !allowed.includes(style) ||
    min < 30 ||
    min > max ||
    min % 15 ||
    n < 2 ||
    (style === "Peaking" && n < 3) ||
    n > 14 ||
    seconds < 10 ||
    seconds > 3600 ||
    pattern > 11 ||
    center < lo ||
    center > hi
  )
    return;
  const short = kind === "sprint" || kind === "anaerobic",
    vo = kind === "vo2";
  if (
    (short && (seconds > 60 || seconds % 5)) ||
    (vo && (seconds < 120 || seconds > 360 || seconds % 60)) ||
    (!short && !vo && seconds < 240)
  )
    return;
  const width = Math.round((hi - lo) * 0.4);
  const low = Math.max(lo, center - width),
    high = Math.min(hi, center + width);
  const warm = min === 30 ? 480 : 720,
    cool = min === 30 ? 240 : 360;
  const main = [];
  const lengths = [];
  for (let i = 0; i < n; i++) {
    const pos = [0, 1 - (2 * i) / (n - 1), (2 * i) / (n - 1) - 1, 1 - 2 * Math.abs((2 * i) / (n - 1) - 1)][pattern % 4];
    const delta = short ? 5 : vo ? 60 : Math.max(60, Math.floor(seconds / 240) * 60);
    const s = clamp(
      seconds + Math.round((pos * delta) / (short ? 5 : 60)) * (short ? 5 : 60),
      short ? 10 : vo ? 120 : 180,
      kind === "sprint" ? 20 : short ? 60 : vo ? 360 : 3600,
    );
    const gap =
      kind === "endurance"
        ? 60
        : kind === "sprint"
          ? 180
          : kind === "anaerobic"
            ? Math.max(90, seconds * 3)
            : vo
              ? Math.max(120, seconds)
              : kind === "threshold"
                ? 240
                : 180;
    const recovery = gap + (pattern >= 8 && i % 2 === 0 ? 60 : pattern >= 4 && i % 2 === 1 ? 30 : 0);
    if (i) main.push(rest(recovery, kind === "endurance" ? 57 : pattern >= 4 ? 55 : 50));
    lengths.push(s);
    main.push(...effort(style, s, i, n, low, high, pattern));
  }
  const spare = min * 60 - warm - cool - main.reduce((a, b) => a + b[1], 0);
  if (spare < 0) return;
  const intro =
    pattern % 3 === 0
      ? [step(warm / 3, 47, "warmup"), step(warm / 3, 58, "warmup"), step(warm / 3, 68, "warmup")]
      : pattern % 3 === 1
        ? scaled(warm, 24, (t) => 46 + 24 * t).map(([, s, p]) => step(s, p, "warmup"))
        : [
            step(warm / 2, 50, "warmup"),
            step(warm / 4, 63, "warmup"),
            step(warm / 8, 73, "warmup"),
            step(warm / 8, 55, "warmup"),
          ];
  const blocks = [...intro, ...main];
  if (spare) blocks.push(rest(Math.min(spare, 90)));
  if (spare > 90) blocks.push(step(spare - 90, 62, "endurance"));
  blocks.push(step(cool / 2, 52, "cooldown"), step(cool / 2, 43, "cooldown"));
  const id = ["gen1", kind, min, profiles.indexOf(style), n, seconds, pattern, center].join("-");
  const unit = short ? 1 : 60;
  const least = Math.min(...lengths) / unit, most = Math.max(...lengths) / unit;
  const sketch =
    (least === most ? n + "×" + most : n > 4 ? n + "×" + least + "–" + most : lengths.map((s) => s / unit).join("/")) +
    (short ? " s" : "");
  const w = build({
    id,
    name: stellarTitle(kind, id),
    styleName: style,
    brief: LABELS[kind] + " " + sketch + (style === "Sustained" ? "" : ", " + style.toLowerCase()),
    tags: [style, label, "Generated"],
    least: min,
    longest: min,
    blocks,
  });
  if (w.durationSec !== min * 60) return;
  if (
    !replayed &&
    (kindOf(w) !== kind ||
      !(kind === "endurance" ? easyEnough(w) : withinLoad(w.intervals, kind)) ||
      reserve(w.intervals) < RESERVE_FLOOR)
  )
    return;
  w.structure = shape(w);
  return w;
}
export function replay(build, id) {
  if (typeof id !== "string" || !/^gen1-[a-z0-9]{3,10}(-[0-9]{1,4}){6}$/.test(id)) return;
  const [_, kind, m, k, n, s, p, c] = id.split("-");
  if (!Object.hasOwn(objectives, kind)) return;
  const w = construct(build, kind, +m, profiles[k], +n, +s, +p, +c, true);
  return w?.id === id ? w : undefined;
}

// Ignore bookends, titles and small intensity changes. Compare work geometry
// and recovery placement, grouping contiguous steps into one effort.
export function signature(w) {
  const runs = [];
  for (const b of w.intervals) {
    if (b.phase !== "work" && b.phase !== "recovery") continue;
    const last = runs.at(-1);
    if (last?.phase === b.phase) {
      last.s += b.durationSec;
      last.power.push(b.pctFtp);
    } else runs.push({ phase: b.phase, s: b.durationSec, power: [b.pctFtp] });
  }
  if (runs.at(-1)?.phase === "recovery") runs.pop();
  let previous;
  return runs
    .map(({ phase, s, power }) => {
      if (phase === "recovery") return "r" + Math.round(s / 60);
      let slope = 0,
        turns = "";
      for (let j = 1; j < power.length; j++) {
        const dir = Math.sign(power[j] - power[j - 1]);
        if (dir && dir !== slope) {
          turns += dir > 0 ? "+" : "-";
          slope = dir;
        }
      }
      const change = previous == null || power[0] === previous ? "" : power[0] > previous ? ">" : "<";
      previous = power[0];
      return change + s + (turns ? (power.length > 6 ? "~" : "_") + turns : "");
    })
    .join("/");
}

// Use the focused catalog as a distribution of authored doses. Choose a
// comparable dose before composing its sets, pacing and recovery pattern.
export function generate(build, { kind, min, rider = {}, levels = {}, seed = 0, count = 24, style = "", recent = [] }) {
  if (
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    !Object.hasOwn(objectives, kind) ||
    !Number.isInteger(min) ||
    min % 15 ||
    min < 30
  )
    return [];
  const [, lo, hi, max, allowed] = objectives[kind];
  if (min > max) return [];
  const prefs = rider.variety;
  const choices = allowed.filter((x) => !style || style === x);
  if (!choices.length) return [];
  const short = ["anaerobic", "sprint"].includes(kind);
  const vo = kind === "vo2";
  const available = min - (min === 30 ? 12 : 18);
  const scale = rider.experience === "beginner" ? 0.8 : rider.experience === "experienced" ? 1.08 : 1;
  const budget = MOST_WORK[rider.experience] ?? MOST_WORK.intermediate;
  const target = Math.min(
    (budget[kind] ?? Infinity) * 0.96,
    available *
      { endurance: 0.9, tempo: 0.78, sweet: 0.75, threshold: 0.67, vo2: 0.35, anaerobic: 0.115, sprint: 0.047 }[kind] *
      scale,
  );
  const anchors = [...ROWS.values()]
    .filter((r) => r.kind === kind && r.minutes && Number.isFinite(r.pct))
    .sort((a, b) => Math.abs(a.sets * a.minutes - target) - Math.abs(b.sets * b.minutes - target));
  const pool = [],
    seen = new Set(recent.map(signature));
  const offset = seed % choices.length;
  const affinity = (x) =>
    preference(
      {
        styleName: x,
        zone: ["", "", "endurance", "tempo", "threshold", "vo2", "anaerobic", "sprint"].indexOf(kind),
        isSweetSpot: kind === "sweet",
      },
      prefs,
    );
  const ordered = [...choices.slice(offset), ...choices.slice(0, offset)].sort((a, b) => affinity(b) - affinity(a));
  const seenShapes = new Set();
  for (let i = 0; i < Math.min(220, Math.max(40, count * 6)); i++) {
    const round = Math.floor(i / ordered.length);
    const form = ordered[i % ordered.length];
    const k = round + seed * 5;
    const anchor = anchors.length ? anchors[(k * 3 + i) % Math.min(anchors.length, 12)] : null;
    const micro = form === "Microbursts";
    const base = kind === "sprint" ? 15 : 30;
    const units = 5;
    const seconds = short
      ? clamp(Math.round((anchor?.minutes * 60 || base) / units) * units, 10, kind === "sprint" ? 20 : 45)
      : vo
        ? micro
          ? 300
          : 120 + (k % 3) * 60
        : 0;
    const dose = target * (1 - (k % 3) * 0.08) * (micro ? 1.4 : 1);
    const n =
      short || vo
        ? clamp(Math.round((dose * 60) / seconds), micro ? 2 : 3, short ? 10 : 8)
        : clamp((anchor?.sets || 3) + (k % 3) - 1, 2, Math.min(6, Math.floor(available / 5)));
    const sec =
      seconds ||
      clamp(
        Math.floor(
          Math.min(dose, available - (n - 1) * (kind === "threshold" ? 4 : kind === "endurance" ? 1 : 3)) / n,
        ) * 60,
        240,
        3600,
      );
    const center = clamp(Math.round(((anchor?.pct || (lo + hi) / 2) + (lo + hi) / 2) / 2), lo, hi);
    const pattern = (k + Math.floor(i / 3) + Math.floor(min / 75)) % 12;
    const w = construct(build, kind, min, form, n, sec, pattern, center);
    if (!w || !suitsRider(w, rider, levels)) continue;
    const key = signature(w);
    if (seen.has(key)) continue;
    seen.add(key);
    const geometry = key.replace(/[~_+<>-]/g, "");
    const score = preference(w, prefs) - fitEvidence(w, rider) - Math.abs(w.structure.work / 60 - target) / target;
    pool.push({ w, score, geometry });
    if (pool.length >= count * 2 + 4) break;
  }
  // Greedily spread set lengths and pacing among equally suitable candidates.
  const result = [],
    used = new Map();
  while (result.length < count && pool.length) {
    const rank = ({ w, score, geometry }) =>
      score -
      (used.get(styleOf(w)) || 0) * (prefs?.mode === "Familiar" ? 0.45 : 1.2) -
      (seenShapes.has(geometry) ? 0.45 : 0);
    let top = 0;
    for (let i = 1; i < pool.length; i++) if (rank(pool[i]) > rank(pool[top])) top = i;
    const [{ w, geometry }] = pool.splice(top, 1);
    result.push(w);
    seenShapes.add(geometry);
    used.set(styleOf(w), (used.get(styleOf(w)) || 0) + 1);
  }
  return result;
}
export function selections(build, rider, levels, seed = 0) {
  return Object.keys(objectives).flatMap((kind) =>
    [30, 45, 60, 75, 90, 105, 120].flatMap((min) => generate(build, { kind, min, rider, levels, seed, count: 4 })),
  );
}
