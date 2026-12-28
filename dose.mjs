// Coaching defaults for selection and generation. See RESEARCH.md for assumptions.
import { intervalEffort, kindOf, PROGRESS, tooMuchFor } from "./levels.mjs";
import { PULSE_TOPS, rawStats } from "./power.mjs";

/** The most minutes at work Aero will schedule in one session. */
export const MOST_WORK = {
  beginner: { tempo: 60, sweet: 45, threshold: 40, vo2: 15, anaerobic: 5, sprint: 3 },
  intermediate: { tempo: 75, sweet: 60, threshold: 50, vo2: 22, anaerobic: 8, sprint: 4 },
  experienced: { tempo: 100, sweet: 75, threshold: 60, vo2: 30, anaerobic: 10, sprint: 5 },
};

// The session window includes warm-up and cooling. Additional time is aerobic only.
// Load is budgeted separately: the first hour plus a marginal TSS allowance per hour.
export const BANDS = {
  tempo:     { low: 76, high: 87,  window: 150, factor: .83, decay: .04, extra: 47 },
  sweet:     { low: 88, high: 94,  window: 120, factor: .87, decay: .05, extra: 48 },
  threshold: { low: 95, high: 105, window: 105, factor: .90, decay: .08, extra: 58 },
  vo2:       { low: 106, high: 120, window: 75, factor: .91, decay: .11, extra: 46 },
  anaerobic: { low: 121, high: 150, window: 75, factor: .89, decay: .12, extra: 44 },
  sprint:    { low: 151, high: 200, window: 60, factor: .86, decay: .12, extra: 43 },
};

// Easy days stay easy. Cap standalone recovery suggestions at an hour.
export function enduranceLimit(minutes) {
  return Math.max(.66, .72 - .01 * Math.max(0, (minutes - 60) / 20));
}

export function easyEnough(w) {
  return w.zone === 1 ? w.durationMin <= 60 && w.peak < 55 :
    w.peak <= 78 && w.ifVal <= enduranceLimit(w.durationMin);
}

export function limits(kind, minutes) {
  const { factor, decay, extra } = BANDS[kind];
  const hours = minutes / 60;
  return {
    maxIF: Math.max(.72, factor - decay * Math.max(0, hours - 1)),
    maxTss: 100 * factor ** 2 * Math.min(1, hours) + extra * Math.max(0, hours - 1),
  };
}

export function withinLoad(intervals, kind) {
  const m = rawStats(intervals.map((b) => [b.durationSec, b.pctFtp]), 100);
  // Generated aerobic sessions also have work blocks, but no interval load band.
  if (kind === "endurance" || kind === "recovery") {
    const peak = intervals.reduce((high, b) => Math.max(high, b.pctFtp), 0);
    return easyEnough({ ...m, peak, zone: kind === "recovery" ? 1 : 2 });
  }
  if (!Object.hasOwn(BANDS, kind)) return false;
  const { maxIF, maxTss } = limits(kind, m.durationMin);
  return m.ifVal <= maxIF && m.tss <= maxTss;
}

// Differential W′ balance. Power is based on FTP even when CP is available. Below CP,
// recover a fraction of the current deficit. At CP neither spend nor restore reserve.
export function reserve(intervals, rider = {}) {
  const ftp = Number(rider.ftp) || 250;
  const cp = Number(rider.cpWatts) || ftp;
  const capacity = Number(rider.wPrime) > 0 ? Number(rider.wPrime) : 75 * ftp;
  let deficit = 0, peak = 0;
  for (const { pctFtp, durationSec } of intervals) {
    const delta = (ftp * pctFtp) / 100 - cp;
    if (delta > 0) {
      deficit += delta * durationSec;
      peak = Math.max(peak, deficit);
    } else if (delta < 0) deficit *= Math.exp((delta * durationSec) / capacity);
  }
  return Math.max(0, 1 - peak / capacity);
}
export const RESERVE_FLOOR = .15;

// Count whole seconds ending at or above each boundary, including during recovery.
// Solving the crossing once per step avoids sampling every second of every candidate.
function above(start, end, target, tau, seconds, edge) {
  if (start >= edge && end >= edge) return seconds;
  if (start < edge && end < edge) return 0;
  const crossing = tau * Math.log((start - target) / (edge - target));
  return end > start ? seconds - Math.ceil(crossing) + 1 : Math.floor(crossing);
}

/** Relative demand proxies for comparing similar rides, never recorded physiology.
 * HR zones match Progress (% max HR). MAP from a ramp is only a proxy for power at VO₂max. */
export function response(intervals, rider = {}) {
  const ratio = Math.max(.5, Math.min(1, Number(rider.ftpToMapRatio) || .75));
  const threshold = rider.lthr / rider.maxHr;
  const atFtp = threshold > .65 && threshold < 1 ? threshold * 100 : 89;
  let hr = 50, oxygen = 35, peak = 0, high = 0;
  const counts = PULSE_TOPS.map(() => 0);
  let total = 0;
  for (const { pctFtp, durationSec: seconds } of intervals) {
    const heart = Math.min(100, 42 + (atFtp - 42) * pctFtp / 100);
    const demand = Math.min(100, 10 + .9 * pctFtp * ratio);
    const th = heart > hr ? 75 : 90;
    const tv = demand > oxygen ? 38 : 45;
    const nextHr = heart + (hr - heart) * Math.exp(-seconds / th);
    const nextOxygen = demand + (oxygen - demand) * Math.exp(-seconds / tv);
    for (let i = 0; i < counts.length; i++)
      counts[i] += above(hr, nextHr, heart, th, seconds, PULSE_TOPS[i]);
    high += above(oxygen, nextOxygen, demand, tv, seconds, 90);
    peak = Math.max(peak, nextOxygen);
    hr = nextHr;
    oxygen = nextOxygen;
    total += seconds;
  }
  const hrZoneSec = [total, ...counts].map((n, i) => n - (counts[i] || 0));
  return { hrZoneSec, peakVo2Pct: +peak.toFixed(1), vo2At90Sec: high };
}

// A small preference, bounded so estimates cannot override the requested dose or limits.
export function responseScore(intervals, kind, seconds, rider) {
  if (kind === "anaerobic" || kind === "sprint") return 0;
  const { hrZoneSec, peakVo2Pct, vo2At90Sec } = response(intervals, rider);
  if (kind === "vo2") return .5 * peakVo2Pct / 100 + .5 * Math.min(1, vo2At90Sec / seconds);
  const target = kind === "tempo" ? hrZoneSec[2] : hrZoneSec[3];
  return Math.min(1, target / seconds);
}

export const minutesFrom = (w, pct) =>
  w.intervals.reduce((n, b) => n + (b.pctFtp >= pct ? b.durationSec / 60 : 0), 0);

// A mixed ride still has to fit the limits on the other intensities it contains.
export function overBudget(w, category, most) {
  const kind = kindOf(w);
  return intervalEffort(w, category).work > most[category] ||
    (PROGRESS[kind] && minutesFrom(w, PROGRESS[kind].core) > most[kind]) ||
    minutesFrom(w, 84) > most.sweet * 1.4 ||
    minutesFrom(w, 95) > most.threshold * 1.15 ||
    minutesFrom(w, 106) > most.vo2 * 1.15 ||
    minutesFrom(w, 121) > most.anaerobic * 1.15;
}

/** Automatic picks apply the same checks to authored rides and built variants.
 * The library keeps every manual choice accessible. */
export function suitsRider(w, rider, levels) {
  const kind = kindOf(w);
  if (!rider) return true;
  if (!PROGRESS[kind]) return easyEnough(w);
  const most = MOST_WORK[rider.experience] ?? MOST_WORK.intermediate;
  return w.level < tooMuchFor(rider.experience, levels?.[kind]) &&
    !overBudget(w, kind, most) && withinLoad(w.intervals, kind) &&
    reserve(w.intervals, rider) >= RESERVE_FLOOR;
}
