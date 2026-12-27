// A recipe is a repeated effort, an over-under, or a cluster with a fixed on/off beat.
// All budgets below are in seconds. The returned intervals are the actual ERG steps.
import { BANDS, MOST_WORK, reserve, RESERVE_FLOOR, responseScore, withinLoad } from "./dose.mjs";
import { PROGRESS } from "./levels.mjs";
import { zone } from "./power.mjs";

const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const round = (x, unit) => Math.round(x / unit) * unit;
const block = (phase, name, durationSec, pctFtp, cadenceTarget = null) =>
  ({ phase, name, durationSec, pctFtp, cadenceTarget, zone: zone(pctFtp) });

/** Split extra aerobic work into complete waves, up to 15 minutes each. Keep the
 * early part short before severe efforts. Recovery always comes before riding on. */
function aerobic(seconds, phase, kind) {
  if (!seconds) return [];
  if (seconds < 120) return [block(phase, "Endurance", seconds, 60)];
  const n = Math.ceil(seconds / 900);
  const low = ["sprint", "anaerobic", "vo2"].includes(kind) ? 58 : 61;
  const steps = [];
  for (let i = 0; i < n; i++) {
    const duration = Math.floor(seconds / (n - i));
    seconds -= duration;
    const part = Math.floor(duration / 3);
    steps.push(
      block(phase, "Endurance", part, low + 3, "85-90"),
      block(phase, "Endurance", duration - 2 * part, low + (i % 2 ? 6 : 9), "90-95"),
      block(phase, "Endurance", part, low, "85-90"),
    );
  }
  return steps;
}

function assemble(row, c, seconds) {
  const { kind, style, beat, cadence } = row;
  const { reps, work, rest, power, split, setRest, duration } = c;
  const free = seconds - duration;
  const warm = Math.min(round(clamp(seconds * .15, 480, 1080), 30), free - 210);
  const cool = Math.min(round(clamp(seconds * .08, 300, 600), 30), free - warm - 30);
  let taper = Math.min(round(clamp(seconds * .055, 180, 480), 30), free - warm - cool);
  let extra = free - warm - cool - taper;
  if (extra < 240) {
    taper += extra;
    extra = 0;
  }
  const severe = ["vo2", "anaerobic", "sprint"].includes(kind);
  const before = extra >= 600 ? Math.min(severe ? 600 : 1200, round(extra * (severe ? .2 : .45), 30)) : 0;
  const prime = warm >= 540 && (severe || kind === "threshold") ? 150 : 0;
  const step = Math.floor((warm - prime) / 3);
  const intervals = [
    block("warmup", "Warm-up", step, 48),
    block("warmup", "Warm-up", step, 59),
    block("warmup", "Warm-up", warm - prime - 2 * step, 70),
    ...aerobic(before, "preload", kind),
  ];
  if (prime) intervals.push(block("opener", "Opener", 60, 85), block("opener", "Settle", 90, 54));

  for (let i = 0; i < reps; i++) {
    if (i) intervals.push(i === split
      ? block("set-rest", "Set recovery", setRest, 50)
      : block("recovery", "Recovery", rest, row.restPct ?? 52));
    if (style === "over") {
      for (let j = 0; j < work; j += 180) {
        intervals.push(block("work", "Under", 120, 95, cadence), block("work", "Over", 60, power, cadence));
      }
    } else if (beat) {
      const [on, off] = beat;
      for (let j = 0; j < work; j += on + off) {
        if (j) intervals.push(block("recovery", "Float", off, row.floatPct ?? 50));
        intervals.push(block("work", "Work", on, power, cadence));
      }
    } else intervals.push(block("work", "Work", work, power, cadence));
  }
  intervals.push(
    block("taper", "Recover", taper, severe ? 50 : 53),
    ...aerobic(extra - before, "endurance", kind),
    block("cooldown", "Cool-down", Math.floor(cool / 2), 50),
    block("cooldown", "Cool-down", Math.ceil(cool / 2), 43),
  );
  return intervals;
}

// Preferred interval recovery depends on format. Allow more recovery as dose grows.
// Each value is in seconds, including the rest between clusters (not between pulses).
const restOf = {
  tempo: (work) => clamp(.22 * work, 120, 300),
  sweet: (work) => clamp(.32 * work, 120, 300),
  threshold: (work) => clamp(.4 * work, 120, 360),
  vo2: (work) => clamp(work, 60, 300),
  anaerobic: (work) => 4 * work,
  sprint: (work) => clamp(12 * work, 150, 300),
};

function candidates(row, minutes) {
  const { kind, sets, style, beat, anchor } = row;
  const { window, low, high } = BANDS[kind];
  const [short, long] = PROGRESS[kind].minutes;
  const unit = beat ? beat[0] + beat[1] : style === "over" ? 180 :
    kind === "sprint" ? 5 : kind === "anaerobic" ? 15 : kind === "vo2" ? 30 : 60;
  const min = beat ? unit * 5 : style === "over" ? 360 : Math.ceil(short * 60 / unit) * unit;
  const max = beat ? unit * 20 : long * 60;
  const fraction = beat ? beat[0] / unit : 1;
  const length = row.minutes * 60;
  const original = sets * length * fraction;
  const available = Math.min(minutes, window);
  const delta = Math.max(0, available - anchor);
  // Preserve differences between introductory and advanced recipes. Extra time grows
  // the original dose, never directly fills the rider's maximum.
  const growth = minutes < anchor ? minutes / anchor : 1 + Math.min(1.5, delta / Math.max(45, anchor));
  const ceiling = Math.min(MOST_WORK.experienced[kind] * 60, Math.max(original, MOST_WORK.intermediate[kind] * 60));
  const goal = Math.min(ceiling, original * growth);
  const targetLength = clamp(round(length * (kind === "threshold" ? 1 - Math.min(.18, delta / 180) :
    kind === "vo2" && !beat ? 1 + Math.min(.5, delta / 60) : 1 + Math.min(.3, delta / 240)), unit), min, max);
  const targetCount = Math.max(1, Math.round(goal / (targetLength * fraction)));
  const startPower = style === "over" ? 105 : row.pct;
  const floor = style === "over" ? 101 : low;
  const trim = Math.round(Math.min(1, delta / 30) * ({ tempo: 2, sweet: 2, threshold: 4, vo2: 3, anaerobic: 4, sprint: 5 })[kind]);
  const preferred = clamp(startPower - trim, floor, high);
  const options = [];
  const countLimit = beat ? 5 : kind === "vo2" || kind === "sprint" ? 16 : 12;
  for (let reps = Math.min(sets, 2); reps <= Math.min(countLimit, targetCount + 2); reps++) {
    const split = !beat && reps >= 8 ? Math.ceil(reps / 2) : 0;
    const rests = reps - 1 - Number(!!split);
    const ideal = round(goal / (reps * fraction), unit);
    for (const work of new Set([targetLength, ideal, ideal - unit, targetLength - unit, min])) {
      const dose = reps * work * fraction;
      if (work < min || work > max || dose > ceiling || dose < PROGRESS[kind].work[0] * 30) continue;
      const ordinary = beat ? 240 : restOf[kind](work);
      const normal = round(ordinary * (1 + Math.min(.2, delta / 240)), 15);
      for (const rest of new Set([normal, normal + 30, round(ordinary * .85, 15)])) {
        const setRest = split ? Math.max(300, rest + 60) : 0;
        const duration = reps * (work - (beat?.[1] ?? 0)) + rests * rest + setRest;
        if (duration > available * 60 - 480) continue;
        const cost = 5 * Math.abs(dose - goal) / goal + 1.3 * Math.abs(work - targetLength) / targetLength
          + .5 * Math.abs(reps - targetCount) / targetCount + .35 * Math.abs(rest - normal) / normal;
        options.push({ reps, work, rest, setRest, split, duration, dose, cost });
      }
    }
  }
  return { options: options.sort((a, b) => a.cost - b.cost), preferred, floor };
}

/** Best feasible combination. Reject on actual load and reserve before ranking. Once
 * the lower bound exceeds our best cost even perfect HR/VO₂ scores cannot improve it. */
export function buildIntervals(row, minutes) {
  const { options, preferred, floor } = candidates(row, minutes);
  let best = null, least = Infinity;
  for (const c of options) {
    if (c.cost >= least) break;
    const step = row.kind === "sprint" ? 5 : row.kind === "anaerobic" ? 3 : 1;
    for (let power = preferred; ; power = Math.max(floor, power - step)) {
      const cost = c.cost + .14 * (preferred - power) / step;
      if (cost >= least) break;
      const intervals = assemble(row, { ...c, power }, minutes * 60);
      if (reserve(intervals) >= RESERVE_FLOOR && withinLoad(intervals, row.kind)) {
        const score = cost + .08 * (1 - responseScore(intervals, row.kind, c.dose));
        if (score < least) {
          least = score;
          best = { intervals, sets: c.reps, minutes: c.work / 60, pct: power, workSec: Math.round(c.dose) };
        }
        break;
      }
      if (power === floor) break;
    }
  }
  return best;
}

/** Opt in only unambiguous repeated work. Keep pyramids, changing targets, free rides
 * and mixed goals as authored. Never treat a sequence of short on/offs as long reps. */
export function extractRecipe(w, kind) {
  const band = BANDS[kind];
  if (!band || w.isRampTest || w.isTrainerTest || /\b(?:ftp|ramp) test\b/i.test(w.name)) return null;
  const rows = w.intervals;
  const hard = (b) => b.pctFtp >= band.low;
  const first = rows.findIndex(hard);
  const last = rows.findLastIndex(hard);
  if (first < 0 || first === last || rows.some((b, i) => b.pctFtp > band.high ||
    (i > last && b.pctFtp > 75) || (i < first && b.pctFtp > 75 && !/opener|warm/i.test(b.name)))) return null;
  const middle = rows.slice(first, last + 1);
  const [on, off] = middle;
  const common = { kind, anchor: w.durationMin, pct: on.pctFtp, cadence: on.cadenceTarget };
  const same = (a, b) => a.durationSec === b.durationSec && a.pctFtp === b.pctFtp && a.cadenceTarget === b.cadenceTarget;
  const group = (rest) => {
    const groups = [[]];
    for (const b of middle) {
      if (rest(b)) groups.push([]);
      else groups.at(-1).push(b);
    }
    return groups;
  };
  if (kind === "threshold" && on.pctFtp === 95 && off.pctFtp === 105 && on.durationSec === 120 && off.durationSec === 60) {
    const groups = group((b) => b.pctFtp <= 75);
    if (groups[0].length % 2 || !groups.every((g) => g.length === groups[0].length && g.every((b, i) => same(b, i % 2 ? off : on)))) return null;
    return { ...common, sets: groups.length, minutes: groups[0].length * 1.5, style: "over" };
  }
  if (off.pctFtp > 75) return null;
  if (kind === "vo2" && on.durationSec <= 40 && off.durationSec <= 40) {
    const beat = [on.durationSec, off.durationSec];
    if (!["30/15", "30/30", "40/20"].includes(beat.join("/"))) return null;
    const groups = group((b) => !hard(b) && b.durationSec >= 90);
    const count = Math.ceil(groups[0].length / 2);
    if (count < 5 || !groups.every((g) => Math.ceil(g.length / 2) === count && g.every((b, i) => same(b, i % 2 ? off : on)))) return null;
    return { ...common, sets: groups.length, minutes: count * (beat[0] + beat[1]) / 60, style: "short", beat, floatPct: off.pctFtp };
  }
  if (!middle.every((b, i) => same(b, i % 2 ? off : on))) return null;
  const [min, max] = PROGRESS[kind].minutes;
  const minutes = on.durationSec / 60;
  if (minutes < min || minutes > max || off.durationSec < 45) return null;
  return { ...common, sets: (middle.length + 1) / 2, minutes, restPct: off.pctFtp };
}

/** A second option for the planner when progression calls for the original dose.
 * Never split a ladder or a mixed set. Leave an authored final recovery in place. */
export function keepCore(w, minutes) {
  const blocks = w.intervals;
  const extra = 60 * minutes - w.durationSec;
  const first = blocks.findIndex((b) => b.pctFtp > 75 && !/warm|opener/i.test(b.name));
  const last = blocks.findLastIndex((b) => b.pctFtp > 75);
  if (extra <= 0 || first < 0 || w.isRampTest || w.isTrainerTest) return null;
  let end = last + 1;
  while (end < blocks.length - 1 && /^(easy|recovery|rest|off|float)/i.test(blocks[end].name)) end++;
  const kind = ["", "", "", "tempo", "threshold", "vo2", "anaerobic", "sprint"][w.zone];
  const release = end === last + 1 ? Math.min(extra, 180) : 0;
  const free = extra - release;
  const before = free >= 600 ? Math.min(w.zone >= 5 ? 600 : 1200, round(free / 3, 30)) : 0;
  const ordered = (start, stop, phase) => blocks.slice(start, stop).map((b) => ({ ...b, phase: phase || (b.pctFtp > 75 ? "work" : "recovery") }));
  return [
    ...ordered(0, first, "warmup"),
    ...aerobic(before, "preload", kind),
    ...ordered(first, last + 1),
    ...ordered(last + 1, end, "taper"),
    ...(release ? [block("taper", "Recover", release, 50)] : []),
    ...aerobic(free - before, "endurance", kind),
    ...ordered(end, blocks.length, "cooldown"),
  ];
}
