import { replay } from "./compose.mjs";
import { RESERVE_FLOOR, reserve, withinLoad } from "./dose.mjs";
import { technicalName } from "./names.mjs";
import { extractRecipe, keepCore } from "./builder.mjs";
import { leastOf, maxMinutes, originalRide, rideOf, ROWS } from "./focused.mjs";
import { kindOf, levelOf } from "./levels.mjs";
import { libraryId } from "./search.mjs";

import { stats, zone } from "./power.mjs";
export { stats, zone };

export function stepAt(intervals, elapsedSec) {
  let end = 0;
  for (const [currentIdx, currentBlock] of intervals.entries()) {
    end += currentBlock.durationSec;
    if (elapsedSec < end || currentIdx === intervals.length - 1) {
      return {
        currentIdx,
        currentBlock,
        blockRemaining: Math.max(0, end - elapsedSec),
      };
    }
  }
  throw Error("The workout contains no intervals");
}

/** The longest block of a generated slope is 75 seconds, and a rider can add a minute. */
const MOST_STEP = 135;

/** What a rider calls an interval. A slope is cut into many short blocks, so for the clock, the
 * beeps and Skip it's one. In the catalog each block is up to 15 seconds, and 60 at most, and all
 * rise by the same. Generated ones have whole percents, so the target can stay for some blocks.
 * A block that got an extra minute still belongs to it. */
export function partsOf(intervals) {
  const same = (a, b) => a.name === b.name && a.cadenceTarget === b.cadenceTarget;
  const short = (b) => (b.durationSec - 1) % 60 < 15;
  const even = (first, from) => {
    const rise = intervals[from + 1]?.pctFtp - first.pctFtp;
    let next = from + 1;
    while (
      rise && next < intervals.length && same(first, intervals[next]) &&
      Math.abs(intervals[next].pctFtp - intervals[next - 1].pctFtp - rise) < 0.03
    ) next++;
    const blocks = intervals.slice(from, next);
    return blocks.length >= 60 || (blocks.length > 2 && blocks.every(short)) ? next : from + 1;
  };
  // Up or down in small steps. At the top of a wave the next slope begins.
  const rounded = (first, from) => {
    let next = from + 1, way = 0;
    for (; next < intervals.length && same(first, intervals[next]); next++) {
      const [a, b] = [intervals[next - 1], intervals[next]];
      const step = b.pctFtp - a.pctFtp;
      if (Math.max(a.durationSec, b.durationSec) > MOST_STEP || Math.abs(step) > 3 || step * way < 0) break;
      way ||= step;
    }
    return way && next - from > 2 ? next : from + 1;
  };
  const parts = [];
  for (let from = 0, start = 0; from < intervals.length; ) {
    const first = intervals[from];
    const blocks = intervals.slice(from, Math.max(even(first, from), rounded(first, from)));
    const durationSec = blocks.reduce((sum, b) => sum + b.durationSec, 0);
    parts.push({ name: first.name, start, end: start + durationSec, durationSec, pct: [first.pctFtp, blocks.at(-1).pctFtp] });
    start += durationSec;
    from += blocks.length;
  }
  return parts;
}

const cooling = ({ name, pct: [from, to] }) => /cool/i.test(name) || to < from || from <= 55;
/** The intervals with one more minute at `elapsedSec`. In the cool-down it's a minute of the
 * ride before it, at endurance power at most, and then the cool-down goes on. */
export function addMinute(intervals, elapsedSec) {
  const { currentIdx, currentBlock, blockRemaining } = stepAt(intervals, elapsedSec);
  const parts = partsOf(intervals);
  const now = parts.findIndex((p) => elapsedSec < p.end);
  const before = parts.slice(0, parts.findLastIndex((p) => !cooling(p)) + 1);
  if (!before.length || (now >= 0 && now < before.length))
    return intervals.map((b, i) => (i === currentIdx ? { ...b, durationSec: b.durationSec + 60 } : b));
  const { name, pct } = before.at(-1);
  const pctFtp = Math.min(75, pct[1]);
  const ridden = currentBlock.durationSec - blockRemaining;
  return [
    ...intervals.slice(0, currentIdx),
    ridden > 0 && { ...currentBlock, durationSec: ridden },
    { name, durationSec: 60, pctFtp, cadenceTarget: null, zone: zone(pctFtp) },
    blockRemaining > 0 && { ...currentBlock, durationSec: blockRemaining },
    ...intervals.slice(currentIdx + 1),
  ].filter(Boolean);
}

/** The intervals between two seconds, the first and the last one cut. */
function between(intervals, from, to) {
  let end = 0;
  return intervals.flatMap((b) => {
    const start = end;
    end += b.durationSec;
    const durationSec = Math.min(end, to) - Math.max(start, from);
    return durationSec > 0 ? [{ ...b, durationSec }] : [];
  });
}
/** Where the efforts of a workout start and end. Without a rest between them, they're one. */
function effortsOf(intervals) {
  const all = [];
  let end = 0;
  for (const { name, pctFtp, durationSec } of intervals) {
    const start = end;
    end += durationSec;
    if (pctFtp < 76 || /warm|cool/i.test(name)) continue;
    if (all.at(-1)?.end === start) all.at(-1).end = end;
    else all.push({ start, end });
  }
  return all;
}
/** The intervals with the effort at `elapsedSec` once more, or the last one before it. In the
 * warm-up, it's the last one of the workout. The rest after it starts over. Undefined for a
 * workout without efforts that repeat. */
export function addEffort(intervals, elapsedSec) {
  const efforts = effortsOf(intervals);
  if (efforts.length < 2) return;
  const begun = efforts.findLastIndex((e) => e.start <= elapsedSec);
  const at = begun < 0 ? efforts.length - 1 : begun;
  const { start, end } = efforts[at];
  const gaps = [at && [efforts[at - 1].end, start], efforts[at + 1] && [end, efforts[at + 1].start]].filter(Boolean);
  // A long rest can stand between two sets.
  const [from, to] = gaps.sort((a, b) => a[1] - a[0] - (b[1] - b[0]))[0];
  const now = Math.max(end, elapsedSec);
  const rested = Math.min(now - end, Math.max(0, to - from - 10));
  return [
    ...between(intervals, 0, now),
    ...between(intervals, from + rested, to),
    ...between(intervals, start, end),
    ...between(intervals, end, now),
    ...between(intervals, now, Infinity),
  ];
}

export function targetPower(block, ftp, intensityPct) {
  return Math.max(1, Math.round((ftp * block.pctFtp * intensityPct) / 10000));
}
/** The watts of one of partsOf(): one number, or both ends of a slope. */
export function wattsOf(part, ftp, intensityPct) {
  const [first, last] = part.pct.map((pctFtp) => targetPower({ pctFtp }, ftp, intensityPct));
  return first === last ? `${first} W` : `${first}–${last} W`;
}

/** Calories are an estimate: a rider burns about 1 kcal for each kJ at the pedals, because
 * the body turns only about 24% of its energy into work. */
const kcal = (joules) => Math.round(joules / 10_000) * 10;
/** A ramp test ends for most riders where FTP is 75% of the last minute, so its later steps
 * don't count. */
const usualPart = (w, intervals = w.intervals) => intervals.filter((b) => !w.isRampTest || b.pctFtp <= 100 / 0.75);
/** The numbers of a workout, for any FTP. */
export const workoutStats = (w, intervals) => stats(usualPart(w, intervals).map((b) => [b.durationSec, b.pctFtp]), 100);
/** For a workout with this FTP, at `scale` percent of its intensity. */
export const workoutKcal = (w, ftp, scale = 100) =>
  kcal(usualPart(w).reduce((sum, b) => sum + b.durationSec * (b.pctFtp || 0), 0) * (ftp / 100) * (scale / 100));
/** For a ride, or null without a power meter. */
export const rideKcal = (avgWatts, seconds) => (avgWatts == null ? null : kcal(avgWatts * seconds));

// Aerobic decoupling (Pa:Hr drift %) from 1 Hz [ms, watts, hr, ...] samples
export function computeAerobicDecoupling(samples) {
  const valid = (samples || []).filter((s) => s[1] > 40 && s[2] > 60);
  if (valid.length < 600) return null;
  const mid = Math.floor(valid.length / 2);
  const ef = (slice) => {
    const avgW = slice.reduce((a, s) => a + s[1], 0) / slice.length;
    const avgHr = slice.reduce((a, s) => a + s[2], 0) / slice.length;
    return avgHr > 0 ? avgW / avgHr : 0;
  };
  const ef1 = ef(valid.slice(0, mid));
  const ef2 = ef(valid.slice(mid));
  if (!ef1) return null;
  return +(((ef1 - ef2) / ef1) * 100).toFixed(1);
}

export function workout(row) {
  const { blocks, ...meta } = row;
  const intervals = blocks
    ? blocks.map(([name, durationSec, pctFtp, cadenceTarget, phase]) => ({
        name,
        durationSec,
        pctFtp,
        cadenceTarget,
        ...(phase && { phase }),
        zone: zone(pctFtp),
      }))
    : row.intervals.map((b) => ({ ...b, zone: zone(b.pctFtp) }));
  const metrics = stats(
    intervals.map((b) => [b.durationSec, b.pctFtp]),
    100,
  );
  const peak = intervals.reduce((p, b) => Math.max(p, b.pctFtp), 0);
  // Classify by meaningful time at intensity, so a short opener doesn't define an hour.
  const zones = Array(8).fill(0);
  for (const block of intervals) zones[block.zone] += block.durationSec;
  const duration = zones.reduce((a, b) => a + b);
  const focus =
    [7, 6, 5, 4, 3, 2].find(
      (z) =>
        zones[z] >=
        Math.min(
          [0, 0, 600, 480, 360, 180, 90, 30][z],
          duration * [0, 0, 0.3, 0.22, 0.18, 0.1, 0.05, 0.02][z],
        ),
    ) || zone(peak);
  const sweetSpotSec = intervals
    .filter((b) => b.pctFtp >= 88 && b.pctFtp < 95)
    .reduce((n, b) => n + b.durationSec, 0);
  const isSweetSpot =
    sweetSpotSec >= Math.min(480, duration * 0.2) && peak <= 105;
  const isKeyStress = isSweetSpot || focus >= 4;
  const result = {
    ...meta,
    ...metrics,
    sweetSpotSec,
    isSweetSpot,
    isKeyStress,
    source: row.source || "Aero",
    intervals,
    durationSec: duration,
    zone: focus,
    zones,
    peak,
    tags: row.tags || [row.source, "Z" + focus],
  };
  result.level = row.level ?? levelOf(result);
  result.technicalName = technicalName(result, kindOf(result));
  return result;
}

const fitted = new WeakMap();
/** The least minutes that a ride with this workout can have. */
export const shortest = (w) => w.least ?? w.durationMin;

const originals = new WeakMap();
const recipes = new WeakMap();

function recipeOf(w) {
  if (!recipes.has(w)) recipes.set(w, extractRecipe(w, kindOf(w)));
  return recipes.get(w);
}

/** The calendar stores only an id. A version distinguishes rebuilt variants from
 * previously scheduled @minutes rides. Never scale an already modified structure. */
export function fitWorkout(w, minutes, fixed = false) {
  if (!w.isRampTest && !w.isTrainerTest) {
    // Imported sessions retain their original steps and duration. Limit new
    // extensions in the alternate catalog as well, including mixed formats.
    const longest = w.longest ?? (w.zone === 2 ? 240 : w.zone === 1 ? 180 : Math.max(90, maxMinutes[kindOf(w)]));
    if (minutes % 15 || minutes < (w.least ?? 30) || minutes > longest) return w;
  }
  return rebuild(w, minutes, fixed);
}

/** The same intervals with endurance riding up to `minutes`, also past the longest length that the
 * ride is offered in. */
export const fillUp = (w, minutes) => rebuild(w, minutes, true);

// Replay old calendar IDs even if this length is no longer offered.
function rebuild(w, minutes, fixed) {
  if (w.isTrainerTest || !Number.isInteger(minutes) || minutes < 1 || minutes > 300) return w;
  const base = originals.get(w) ?? w;
  const id = libraryId(base.id);
  const row = ROWS.get(id);
  if (minutes < (row ? Math.min(leastOf(row), base.least) : shortest(base))) return w;
  // Bare IDs retain authored steps. Even at that same duration a new request
  // must pass the same guardrails as adjacent lengths.
  if (minutes === base.durationMin &&
      (!row || !row.sets || (withinLoad(base.intervals, row.kind) && reserve(base.intervals) >= RESERVE_FLOOR))) return base;
  if (minutes === w.durationMin && base !== w) return w;
  if (base.isRampTest || (!row && base.zone <= 2 && base.peak <= 75)) return originalFit(base, minutes);
  const recipe = row ?? recipeOf(base);
  if ((fixed || !recipe) && base.zone > 2 && minutes > base.durationMin) return fixedDose(base, minutes);
  if (!recipe) return w;
  const known = fitted.get(base) ?? new Map();
  fitted.set(base, known);
  if (!known.has(minutes)) {
    const built = rideOf(recipe, minutes);
    if (!built) return w;
    const { source, least, longest } = base;
    // Descriptions and names of imported files may include the old prescription.
    const name = row ? base.name : built.brief + " · " + minutes + " min";
    const result = workout({
      id: id + "~b1@" + minutes, name, source, least, longest, ...built,
      tags: [built.brief], description: "",
    });
    originals.set(result, base);
    known.set(minutes, result);
  }
  return known.get(minutes);
}

const held = new WeakMap();
function fixedDose(base, minutes) {
  const known = held.get(base) ?? new Map();
  held.set(base, known);
  if (!known.has(minutes)) {
    const intervals = keepCore(base, minutes);
    if (!intervals) return base;
    const { source, tags, least, brief } = base;
    const name = least ? base.name : base.name.replace(/(?<![×x\d/])(\d+)( ?min\b(?!\/)|$)/g, (text, n, unit) =>
      Math.abs(n - base.durationMin) <= 1 ? minutes + unit : text,
    );
    const result = workout({ id: base.id + "~f1@" + minutes, name, source, tags, least, longest: base.longest, brief, intervals });
    originals.set(result, base);
    known.set(minutes, result);
  }
  return known.get(minutes);
}

const legacy = new WeakMap();
/** Existing calendar ids, steady files and the ramp test (endRamp needs "Easy"). */
function originalFit(w, minutes) {
  if (minutes === w.durationMin) return w;
  const row = ROWS.get(w.id);
  if (row) {
    if (minutes < leastOf(row)) return w;
    const result = workout({ ...w, id: w.id + "@" + minutes, level: undefined, blocks: originalRide(row, minutes) });
    originals.set(result, w);
    return result;
  }
  const extra = minutes * 60 - w.durationSec;
  if (extra < 60) return w;
  const known = legacy.get(w) || new Map();
  legacy.set(w, known);
  if (known.has(minutes)) return known.get(minutes);

  const blocks = w.intervals;
  let end = blocks.length; // Where the cool-down starts.
  while (
    end > 0 &&
    blocks[end - 1].pctFtp <= 75 &&
    (end === blocks.length || blocks[end - 1].pctFtp >= blocks[end].pctFtp)
  )
    end--;
  // An endurance ride goes on at its own power.
  const steady = blocks
    .filter((b) => b.pctFtp >= 56 && b.pctFtp <= 75)
    .reduce((best, b) => (b.durationSec > (best?.durationSec || 0) ? b : best), null);
  const pctFtp = w.zone === 1 || w.isRampTest ? 50 : (w.zone === 2 && steady?.pctFtp) || 62;
  const intervals = [...blocks];
  if (blocks[end]?.pctFtp === pctFtp) {
    intervals[end] = { ...blocks[end], durationSec: blocks[end].durationSec + extra };
  } else {
    intervals.splice(end, 0, {
      name: "Easy",
      durationSec: extra,
      pctFtp,
      cadenceTarget: null,
      zone: zone(pctFtp),
    });
  }
  const zones = [...w.zones];
  zones[zone(pctFtp)] += extra;
  const full = {
    ...w,
    ...workoutStats(w, intervals),
    durationMin: minutes,
    id: `${w.id}@${minutes}`,
    name: w.name.replace(/(?<![×x\d/])(\d+)( ?min\b(?!\/)|$)/g, (text, n, unit) =>
      Math.abs(n - w.durationMin) <= 1 ? minutes + unit : text,
    ),
    intervals,
    zones,
    durationSec: minutes * 60,
  };
  // A longer endurance ride is a harder one.
  if (!w.isTrainerTest) full.level = levelOf(full);
  full.technicalName = technicalName(full, kindOf(full));
  originals.set(full, w);
  known.set(minutes, full);
  return full;
}

/** The next offered length in this family, or null at the boundary. Old calendar
 * rides outside the menu can step back to the nearest allowed length. */
export function stepLength(w, way) {
  if (!w.least) return null;
  const minutes = way > 0
    ? Math.max(w.least, (Math.floor(w.durationMin / 15) + 1) * 15)
    : Math.min(w.longest, (Math.ceil(w.durationMin / 15) - 1) * 15);
  if (minutes < w.least || minutes > w.longest) return null;
  const next = fitWorkout(w, minutes);
  return next.durationMin === minutes ? next : null;
}

/** The workouts that plans, the search and suggestions choose from. `others` can still be in
 * a plan, a ride or the favorites, so findWorkout() knows them too. */
export const libraryOf = (list, others) => Object.assign(list, { others });

const indexes = new WeakMap();
/** The workouts of a library by id, made once for each library. */
function byId(library) {
  let known = indexes.get(library);
  if (!known) {
    known = new Map();
    for (const w of [...library, ...(library.others ?? [])]) if (!known.has(w.id)) known.set(w.id, w);
    indexes.set(library, known);
  }
  return known;
}

/** A planned or ridden workout by its id. */
export function findWorkout(library, id) {
  if (!id) return undefined;
  const known = byId(library);
  const first = known.has(id) ? id : libraryId(id);
  // A ride that Aero composed has its steps in its id, also when a plan made it longer.
  if (String(first).startsWith("gen1-") && !known.has(first)) {
    const generated = replay(workout, first);
    if (!generated) return undefined;
    known.set(first, generated);
  }
  if (first === id) return known.get(id);
  const short = known.get(first);
  const minutes = Number(id.slice(id.lastIndexOf("@") + 1));
  if (!short || !Number.isInteger(minutes) || minutes < 1 || minutes > 300) return undefined;
  if (!/~[bf]1@\d+$/.test(id)) return originalFit(short, minutes);
  const ride = rebuild(short, minutes, /~f1@\d+$/.test(id));
  return ride.id === id ? ride : undefined;
}

/** A newer Aero can plan rides that this one has no steps for. Its day isn't a rest day. */
export const needsUpdate = (library, id) => /^(gen\d|aero-)/.test(id ?? "") && !findWorkout(library, id);
export const UPDATE_HINT = "Update Aero to see this ride";

export { preferences, recommend } from "./search.mjs";

export function dayKey(offset = 0, timestamp = Date.now()) {
  const d = new Date(timestamp);
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

// Checkpoints may outlive a profile change, a calendar day or the original
// workout file. Compute the summary only from recorded active seconds.
export function rideSummary({
  samples,
  workout,
  intervals,
  ftp,
  minIntensityPct,
  ergBailoutCount,
  feeling,
}) {
  if (!samples?.length) throw Error("No recorded seconds");
  const metrics = samples.every(row => Number.isFinite(row[1]))
    ? stats(samples.map((row) => [1, row[1]]), ftp)
    : {durationMin: Math.ceil(samples.length / 60), avgWatts:null, ifVal:null, tss:null};
  const decouplingPct = computeAerobicDecoupling(samples);
  return {
    workout: { ...workout, intervals: intervals ?? workout.intervals },
    samples,
    ftp,
    start: samples[0][0] - 1000,
    elapsedSec: samples.length,
    ...metrics,
    earnedTss: metrics.tss,
    decouplingPct,
    minIntensityPct: minIntensityPct ?? 100,
    ergBailoutCount: ergBailoutCount ?? 0,
    feeling: feeling || null,
  };
}

export function tcx(log) {
  const iso = (ms) => new Date(ms).toISOString();
  const start = iso(log.start);
  const points = log.samples
    .map(
      ([ms, power, hr, rpm, rowSpeed]) =>
        `<Trackpoint><Time>${iso(ms)}</Time>${hr ? "<HeartRateBpm><Value>" + hr + "</Value></HeartRateBpm>" : ""}${rpm != null ? "<Cadence>" + Math.min(254, rpm) + "</Cadence>" : ""}${power == null && rowSpeed == null ? "" : `<Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2">${rowSpeed != null ? `<Speed>${rowSpeed / 3.6}</Speed>` : ""}${power != null ? `<Watts>${power}</Watts>` : ""}</TPX></Extensions>`}</Trackpoint>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Biking"><Id>${start}</Id><Lap StartTime="${start}"><TotalTimeSeconds>${log.samples.length}</TotalTimeSeconds><DistanceMeters>0</DistanceMeters><Calories>0</Calories><Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>${points}</Track></Lap><Notes>Aero indoor ride RPE ${log.rpe}/10</Notes></Activity></Activities></TrainingCenterDatabase>`;
}
