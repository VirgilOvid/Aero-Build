import { variantTitle } from "./stellarVariants.mjs";
import { kindOf } from "./levels.mjs";
import { withinLoad, reserve, RESERVE_FLOOR, easyEnough } from "./dose.mjs";
const step = (seconds, power, phase = "work") => [[phase === "work" ? "Effort" : "Easy", seconds, power, null, phase]];
const easy = (s, p = 55) => step(s, p, "recovery");
const repeat = (n, fn, rest = []) => Array.from({ length: n }, (_, i) => [...(i ? rest : []), ...fn(i)]).flat();
const ramp = (s, a, b) => repeat(s / 10, (i) => step(10, Math.round(a + ((b - a) * i) / (s / 10 - 1))));
const wave = (s, a, b) => [...ramp(s / 2, a, b), ...ramp(s / 2, b, a)];
const over = () => repeat(5, () => [...step(90, 95), ...step(30, 104)]);
// v1 traces are immutable. New recipes or changed timing require a new ID.
const recipes = [
  [
    "Drift",
    "Rolling",
    () =>
      [
        [58, 70],
        [59, 72],
        [60, 68],
      ].flatMap(([a, b]) => wave(840, a, b)),
  ],
  ["Orbit", "Sustained", () => repeat(3, () => step(720, 82), easy(180))],
  ["Sunrise", "Ramped", () => repeat(3, () => ramp(720, 88, 94), easy(180))],
  ["Zenith", "Peaking", () => repeat(5, (i) => step(360, [88, 91, 94, 91, 88][i]), easy(180))],
  ["Twin Peaks", "Pyramid", () => repeat(3, () => repeat(2, () => wave(300, 95, 104)), easy(360))],
  ["Switchback", "Over-unders", () => repeat(3, over, easy(360))],
  ["Eclipse", "Mixed", () => [...step(600, 98), ...easy(360), ...over(), ...easy(360), ...ramp(600, 95, 101)]],
  [
    "Comet",
    "Hard starts",
    () => [
      ...repeat(5, () => [...step(30, 120), ...step(150, 108)], easy(180, 50)),
      ...easy(180, 50),
      ...step(720, 65, "endurance"),
    ],
  ],
  [
    "Pulsar",
    "Microbursts",
    () => [
      ...repeat(3, (i) => repeat(6, () => [...step(40 - i * 10, 115), ...easy(20 + i * 10, 50)]), easy(240, 50)),
      ...step(960, 64, "endurance"),
    ],
  ],
  [
    "Meteor",
    "Progressive",
    () => [
      ...repeat(
        3,
        (i) => repeat(4, () => [...step(45 - i * 15, [122, 130, 145][i]), ...easy(75 + i * 15, 48)]),
        easy(300, 48),
      ),
      ...step(480, 62, "endurance"),
    ],
  ],
  ["Solstice", "Fast finish", () => repeat(3, () => [...step(480, 95), ...ramp(120, 96, 104)], easy(360))],
  [
    "Altair Rise",
    "Staircase",
    () => repeat(3, () => [...step(240, 88), ...step(240, 91), ...step(240, 94)], easy(180)),
  ],
];
export const styles = [...recipes.map((r) => r[1]), "Clustered"];
export function styleOf(w) {
  if (w.styleName) return w.styleName;
  const work = w.intervals?.filter((b) => b.phase === "work") || [];
  if (work.some((b) => b.name === "Under")) return "Over-unders";
  if (work.length >= 5 && work.every((b) => b.durationSec <= 40) && w.zone === 5) return "Microbursts";
  if (w.tags?.some((t) => /waves/i.test(t))) return "Rolling";
  if (w.tags?.some((t) => /rising/i.test(t))) return "Staircase";
  return new Set(work.map((b) => b.pctFtp)).size > 1 ? "Mixed" : "Sustained";
}
export function shape(w) {
  const bands = {};
  let crossings = 0,
    above = 0,
    run = 0,
    longest = 0,
    high = false,
    work = 0,
    prior = 0,
    first = null;
  for (const b of w.intervals) {
    const on = b.phase === "work",
      s = b.durationSec;
    if (on) {
      const p = b.pctFtp;
      const band =
        p < 76
          ? "Endurance"
          : p < 88
            ? "Tempo"
            : p < 95
              ? "Sweet spot"
              : p < 106
                ? "Threshold"
                : p <= 120
                  ? "VO₂"
                  : "Anaerobic";
      bands[band] = (bands[band] || 0) + s;
      work += s;
      if (first === null) first = prior;
    }
    prior += (s * b.pctFtp) / 100;
    if (on && b.pctFtp > 100) {
      if (!high) crossings++;
      above += s;
      high = true;
    } else high = false;
    run = on ? run + s : 0;
    longest = Math.max(longest, run);
  }
  return { bands, crossings, above, longest, work, preload: first ?? 0, density: work / w.durationSec };
}
export function variants(build) {
  const result = [];
  for (const [name, styleName, make] of recipes) {
    const core = make(),
      slug = name.toLowerCase().replaceAll(" ", "-");
    for (const min of [45, 60, 75, 90]) {
      let main = core;
      if (min === 45) {
        if (!["Ramped", "Sustained", "Pyramid", "Mixed", "Over-unders", "Fast finish", "Staircase"].includes(styleName))
          continue;
        const cut = core.findLastIndex((b) => b[4] === "recovery");
        main = core.slice(0, cut);
      }
      const remain = min * 60 - 1080 - main.reduce((n, b) => n + b[1], 0);
      if (remain < 0) continue;
      const blocks = [
        ...step(240, 48, "warmup"),
        ...step(240, 60, "warmup"),
        ...step(240, 70, "warmup"),
        ...main,
        ...(remain
          ? [...easy(Math.min(120, remain), 50), ...(remain > 120 ? step(remain - 120, 63, "endurance") : [])]
          : []),
        ...step(180, 52, "cooldown"),
        ...step(180, 43, "cooldown"),
      ];
      const w = build({
        id: "aero-v1-" + slug + "-" + min,
        name: variantTitle(slug),
        styleName,
        blocks,
        least: min,
        longest: min,
        source: "Aero",
        tags: [styleName, name],
        brief: styleName + " · " + min + " min",
      });
      const kind = kindOf(w);
      if (min > ({ vo2: 75, anaerobic: 60, sprint: 60 }[kind] ?? 180)) continue;
      if (!(w.zone === 2 ? easyEnough(w) : withinLoad(w.intervals, kind)) || reserve(w.intervals) < RESERVE_FLOOR)
        continue;
      w.structure = shape(w);
      w.technicalName = w.technicalName.replace(styleName + " · " + min + " min", styleName);
      w.effortSummary =
        Object.entries(w.structure.bands)
          .map(([k, s]) => k + " " + (s / 60).toFixed(1) + " min")
          .join(" · ") +
        " · Longest effort " +
        (w.structure.longest / 60).toFixed(1) +
        " min";
      // Keep the base level comparable. Only new traces carry a small bounded adjustment.
      if (w.zone >= 4)
        w.level = Math.min(
          10,
          +(w.level + Math.min(0.4, w.structure.crossings * 0.015 + w.structure.above / 6000)).toFixed(1),
        );
      result.push(w);
    }
  }
  return result;
}
export function fitEvidence(w, rider) {
  const a = rider?.historyAbility;
  if (!a || a.count < 3 || !rider.ftp || w.zone < 4) return 0;
  // Observed powers are lower bounds on ability. Use a small tie-breaker only.
  const peak = w.intervals.filter((b) => b.phase === "work").sort((x, y) => y.pctFtp - x.pctFtp)[0];
  if (!peak) return 0;
  const duration = Object.keys(a.curve)
    .map(Number)
    .filter((n) => n <= peak.durationSec)
    .at(-1);
  if (!duration || !a.curve[duration]) return 0;
  return Math.min(0.35, Math.max(0, (rider.ftp * peak.pctFtp) / 100 / a.curve[duration] - 1));
}
export function preference(w, prefs) {
  if (!prefs || w.isTrainerTest || w.isRampTest) return 0;
  const key = kindOf(w) + "/" + styleOf(w);
  const score = prefs.scores?.[key] ?? 0;
  const repeats = (prefs.recent || []).filter((x) => x === key).length;
  return (
    Math.max(-1, Math.min(1, score / 5)) * (prefs.mode === "Familiar" ? 1.5 : 0.8) -
    repeats * ({ Familiar: 0.03, Balanced: 0.2, Adventurous: 0.5 }[prefs.mode] ?? 0.2)
  );
}
export function learn(prefs, w, rating) {
  const key = kindOf(w) + "/" + styleOf(w);
  const scores = Object.fromEntries(Object.entries(prefs.scores).map(([k, v]) => [k, v * 0.98]));
  scores[key] = Math.max(-8, Math.min(8, (scores[key] || 0) + rating));
  return { ...prefs, scores, recent: [key, ...prefs.recent].slice(0, 5) };
}
