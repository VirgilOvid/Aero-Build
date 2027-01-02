// What COROS sends, as activities of Aero: its list of workouts is text, and a workout is a FIT
// file, which every watch writes in the same way.
import { rawStats } from "./power.mjs";
import { dayKey } from "./training.mjs";

/** The ids of these activities, in every list of Aero */
export const PREFIX = "coros-";
export const isFromCoros = ({ id }) => String(id).startsWith(PREFIX);

/** A number with more digits than JavaScript keeps, as in the ids there */
const readJson = (text) => {
  try {
    return JSON.parse(text.replace(/([:[,]\s*)(\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
  } catch {
    return null;
  }
};
const moment = (value) => (+value > 1e12 ? +value : +value * 1000);
function record(label, sport, start, end) {
  const [from, to] = [moment(start), moment(end)];
  return /^\w{1,40}$/.test(label ?? "") ? { label: String(label), sport: sport == null ? null : +sport, start: from > 0 ? from : null, end: to > from ? to : null } : null;
}
function inJson(value) {
  if (!value || typeof value !== "object") return [];
  if (value.labelId != null) return [record(String(value.labelId), value.sportType, value.startTimestamp, value.endTimestamp)];
  return Object.values(value).flatMap(inJson);
}
/** The workouts in an answer of querySportRecords, as a list of { label, sport, start, end }, and
 * whether there are `more` than it shows. */
export function recordsOf({ content = [], structuredContent } = {}) {
  const texts = content.filter((part) => part.type === "text").map((part) => part.text);
  const list = [];
  let said = 0;
  for (const text of texts) {
    const json = readJson(text);
    if (json) list.push(...inJson(json));
    else {
      said += +(/\((\d+) records?\)/i.exec(text)?.[1] ?? 0);
      const field = (block, name) => new RegExp(`\\b${name}\\b["'\`*]*\\s*[:=]?\\s*["'\`*]*([\\w-]+)`, "i").exec(block)?.[1];
      // Each one begins with its number.
      for (const block of text.split(/^(?=\s*\d+\. )/m))
        if (/label\s?_?id/i.test(block))
          list.push(record(field(block, "label\\s?_?id"), field(block, "sport\\s?_?type") ?? /Sport\((\d+)\)/.exec(block)?.[1], field(block, "start\\s?_?time(?:stamp)?"), field(block, "end\\s?_?time(?:stamp)?")));
    }
  }
  if (!list.length) list.push(...inJson(structuredContent));
  const found = [...new Map(list.filter(Boolean).map((one) => [one.label, one])).values()];
  if (said && !found.length) throw Error("Aero can’t read the list of COROS. Update Aero, then try again.");
  return { list: found, more: said > found.length };
}

const isFit = (bytes) => bytes.length > 14 && String.fromCharCode(...bytes.subarray(8, 12)) === ".FIT";
function bytesOf(text) {
  if (typeof text !== "string" || text.length < 24) return null;
  try {
    // The name of the format is in the first bytes, so the rest can wait.
    if (!atob(text.slice(0, 20)).slice(8).startsWith(".FIT")) return null;
    return Uint8Array.from(atob(text.replace(/\s/g, "")), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
/** The FIT files in an answer, wherever they are in it */
export function filesOf(result) {
  const files = [];
  const look = (value) => {
    if (typeof value === "string") {
      const bytes = bytesOf(value);
      if (bytes && isFit(bytes)) files.push(bytes);
      else if (/^\s*[{[]/.test(value)) look(readJson(value));
    } else if (value && typeof value === "object") Object.values(value).forEach(look);
  };
  look(result?.content);
  if (!files.length) look(result?.structuredContent);
  return files;
}

/** The names of Intervals.icu, which the rest of Aero knows, and what to call one without a name */
const TYPES = {
  running: ["Run", "Run"],
  cycling: ["Ride", "Ride"],
  eBiking: ["EBikeRide", "E-bike ride"],
  swimming: ["Swim", "Swim"],
  walking: ["Walk", "Walk"],
  hiking: ["Hike", "Hike"],
  mountaineering: ["Hike", "Mountain climb"],
  rowing: ["Rowing", "Row"],
  paddling: ["Canoeing", "Paddling"],
  kayaking: ["Kayaking", "Kayaking"],
  crossCountrySkiing: ["NordicSki", "Cross-country ski"],
  alpineSkiing: ["AlpineSki", "Ski"],
  snowboarding: ["Snowboard", "Snowboard"],
  snowshoeing: ["Snowshoe", "Snowshoe walk"],
  inlineSkating: ["InlineSkate", "Skate"],
  iceSkating: ["IceSkate", "Skate"],
  rockClimbing: ["RockClimbing", "Climb"],
};
const SPECIAL = {
  "running trail": ["TrailRun", "Trail run"],
  "running treadmill": ["VirtualRun", "Treadmill run"],
  "running indoorRunning": ["VirtualRun", "Indoor run"],
  "cycling mountain": ["MountainBikeRide", "Mountain bike ride"],
  "cycling gravelCycling": ["GravelRide", "Gravel ride"],
  "cycling eBikeFitness": ["EBikeRide", "E-bike ride"],
  "cycling eBikeMountain": ["EMountainBikeRide", "E-bike ride"],
  "cycling indoorCycling": ["Ride", "Indoor ride"],
  "cycling virtualActivity": ["VirtualRide", "Virtual ride"],
  "swimming openWater": ["OpenWaterSwim", "Open water swim"],
  "training strengthTraining": ["WeightTraining", "Strength"],
  "fitnessEquipment strengthTraining": ["WeightTraining", "Strength"],
  "fitnessEquipment indoorRowing": ["VirtualRow", "Indoor row"],
  "rowing indoorRowing": ["VirtualRow", "Indoor row"],
  "fitnessEquipment elliptical": ["Elliptical", "Elliptical"],
  "fitnessEquipment stairClimbing": ["StairStepper", "Stairs"],
  "training yoga": ["Yoga", "Yoga"],
};
const INDOOR = /^(treadmill|indoor|virtual)/;

/** What an hour at a pulse weighs (Banister). The effort grows faster than the pulse. */
const weight = (share) => share * Math.exp(1.92 * share);
/** The load of a workout: 100 for an hour at the threshold. Power says it best. A run or a swim
 * on the road or in a pool counts by its pace, as in the plan (sports.mjs). Everything else has
 * the pulse. null if nothing tells. */
export function loadOf({ type, seconds, meters, samples }, { ftp, runPace, swimPace, lthr, maxHr, restingHr } = {}) {
  const watts = samples.map(([, w]) => w).filter((w) => w != null);
  if (/Ride$/.test(type) && ftp > 0 && watts.length >= 0.9 * seconds && watts.some(Boolean)) {
    const { tss, ifVal } = rawStats(samples.map(([, w]) => [1, w ?? 0]), ftp);
    return { tss: Math.round(tss), intensity: Math.round(ifVal * 100) };
  }
  const by = (share, tss) => ({ tss: Math.round(tss), intensity: Math.round(share * 100) });
  const swim = /Swim$/.test(type);
  const threshold = swim ? swimPace : type === "Run" || type === "VirtualRun" ? runPace : null;
  if (threshold > 0 && meters > 0) {
    const share = threshold / (seconds / (meters / (swim ? 100 : 1000)));
    // Nobody is this fast. The distance or the pace in the profile is wrong.
    if (share < 1.5) return by(share, (seconds / 36) * share ** (swim ? 3 : 2));
  }
  const beats = samples.map(([, , beat]) => beat).filter((beat) => beat > 30 && beat < 250);
  const rest = restingHr || 60;
  if (lthr > rest && maxHr > lthr && beats.length >= 0.8 * samples.length && beats.length) {
    const part = (beat) => Math.min(1, Math.max(0, (beat - rest) / (maxHr - rest)));
    const each = beats.reduce((sum, beat) => sum + weight(part(beat)), 0) / beats.length / weight(part(lthr));
    return by(Math.sqrt(each), (seconds / 36) * each);
  }
  return { tss: null, intensity: null };
}

const finite = (value) => (Number.isFinite(value) ? value : null);
/** The workouts of a FIT file, which can have more than one, as a triathlon does: { activity,
 * samples }. An activity is as Intervals.icu would have it, and a sample is a second with its
 * power, pulse and cadence. Places aren't read. */
export async function workoutsOf(bytes, label, profile) {
  const { Decoder, Stream } = await import("@garmin/fitsdk");
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  if (!decoder.isFIT() || !decoder.checkIntegrity()) throw Error("Damaged file");
  const { messages } = decoder.read();
  const records = (messages.recordMesgs ?? []).filter((row) => row.timestamp);
  return (messages.sessionMesgs ?? []).flatMap((session, n) => {
    const start = +(session.startTime ?? NaN);
    const seconds = Math.round(session.totalTimerTime ?? session.totalElapsedTime ?? 0);
    if (!Number.isFinite(start) || !(seconds > 0 && seconds <= 7 * 86400)) return [];
    const end = start + 1000 * Math.max(seconds, session.totalElapsedTime ?? 0);
    const last = session === messages.sessionMesgs.at(-1);
    const samples = [];
    for (const row of records) {
      const at = Math.round((row.timestamp - start) / 1000);
      if (at < 0 || (!last && +row.timestamp > end) || at <= (samples.at(-1)?.[0] ?? -1)) continue;
      samples.push([at, finite(row.power), finite(row.heartRate), finite(row.cadence)]);
    }
    const [type, name] = SPECIAL[`${session.sport} ${session.subSport}`] ?? TYPES[session.sport] ?? ["Workout", "Workout"];
    const meters = finite(session.totalDistance);
    return {
      activity: {
        id: PREFIX + label + (n ? "-" + (n + 1) : ""),
        day: dayKey(0, start),
        start: new Date(start).toISOString(),
        name,
        type,
        source: "COROS",
        seconds,
        meters,
        ...loadOf({ type, seconds, meters, samples }, profile),
        rpe: null,
        kcal: finite(session.totalCalories),
        trainer: INDOOR.test(session.subSport ?? ""),
        map: false,
      },
      samples,
    };
  });
}

const spanOf = ({ start, seconds }) => [Date.parse(start), (seconds || 0) * 1000];
/** Whether two are the same workout: more than half of the shorter one is at the same time. */
export function isTwin(a, b) {
  const [from, time] = spanOf(a);
  const [other, length] = spanOf(b);
  return Math.min(from + time, other + length) - Math.max(from, other) > 0.5 * Math.min(time, length);
}
/** COROS can send the same workouts to Intervals.icu too. That one stays, as it knows more, such
 * as the name and the route. Only a day that Strava keeps to itself knows less. */
export function withoutTwins(list) {
  const mine = list.filter(isFromCoros);
  if (!mine.length) return list;
  const days = new Map();
  // At midnight the days can differ.
  for (const a of list) if (!isFromCoros(a)) days.set(a.start?.slice(0, 10), [...(days.get(a.start?.slice(0, 10)) ?? []), a]);
  const near = (start) => [-1, 0, 1].flatMap((n) => days.get(new Date(Date.parse(start) + n * 86400000).toISOString().slice(0, 10)) ?? []);
  const gone = new Set();
  for (const a of mine)
    for (const b of near(a.start)) {
      if (b.source === "STRAVA" && !b.seconds) {
        if (Math.abs(Date.parse(a.start) - Date.parse(b.start)) < 5 * 60000) gone.add(b);
      } else if (isTwin(a, b)) gone.add(a);
    }
  return gone.size ? list.filter((a) => !gone.has(a)) : list;
}
