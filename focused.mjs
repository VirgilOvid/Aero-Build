// Aero's own catalog. Each workout trains one thing and has a name from space. A row has only
// its core prescription. The family determines which lengths the Library offers.
import { enduranceLimit } from "./dose.mjs";
import { STELLAR } from "./stellar.mjs";
import { buildIntervals } from "./builder.mjs";
import { PROGRESS } from "./levels.mjs";

/** The catalog. Each kind has its own names from space. A row has the power in % of FTP, then
 * its workouts: a permanent key, the number of intervals and their length in minutes or seconds. */
const CATALOG = {
  // Dwarf planets
  recovery: {
    steady: "ceres 48, pluto 50, makemake 51",
    build: "eris 45-54",
    waves: "haumea 46-54",
  },
  // Probes
  endurance: {
    steady: "stardust 56, huygens 58, galileo 60, pioneer 62, voyager 64, cassini 66, juno 68, dawn 70, mariner 72, hayabusa 74",
    build: "sputnik 48-58, new-horizons 56-64, magellan 58-68, ulysses 60-72, viking 64-74",
    waves: "parker 50-57, lucy 53-58, messenger 56-66, rosetta 60-70, giotto 62-74",
  },
  // Planets and moons
  tempo: {
    78: "jupiter 2x8, luna 2x10, venus 2x12, saturn 2x15, io 2x18, europa 2x20",
    80: "ganymede 2x8, triton 2x10, umbriel 2x12, phobos 1x30, titan 2x15, uranus 2x18, mars 2x20, charon 3x15, miranda 2x25, neptune 2x30, mimas 3x20",
    82: "rhea 1x20, mercury 1x30, dione 2x15, callisto 2x20, ariel 3x15, oberon 3x18, earth 2x30, hyperion 3x20, phoebe 4x20, proteus 3x30",
    84: "tethys 1x20, enceladus 1x30, deimos 2x30, nereid 3x30",
    86: "titania 1x20, iapetus 2x30, janus 4x25, amalthea 5x20",
  },
  // Stars
  sweet: {
    88: "merak 2x5, pollux 3x5, polaris 3x6, castor 3x8, arcturus 4x6, bellatrix 2x15, sirius 3x10, betelgeuse 3x12, vega 4x10, markab 3x15",
    90: "alpheratz 2x5, mintaka 3x5, alioth 3x6, saiph 1x20, achernar 3x8, alcor 4x6, procyon 2x15, deneb 3x10, regulus 3x12, aldebaran 2x20, rigel 4x10, canopus 3x15, dubhe 3x20",
    91: "mizar 1x20, fomalhaut 2x15, antares 3x10, alnilam 2x18, alphard 3x12, altair 2x20, capella 4x10, spica 3x15, alnitak 3x18, mira 3x20, thuban 4x20",
    93: "algol 1x20, hamal 2x15, mirach 3x10, denebola 2x20, alkaid 3x15, albireo 3x20, scheat 4x15, sadr 5x15, shaula 4x20",
    94: "almach 2x20, acrux 4x20",
  },
  // Constellations
  threshold: {
    95: "aquarius 3x4, hercules 3x5, lyra 3x6, cassiopeia 3x7, pegasus 3x8, taurus 4x7, perseus 3x10",
    97: "corvus 3x4, canis-major 3x5, phoenix 2x8, cygnus 3x6, virgo 3x7, vela 2x12, gemini 3x8, leo 4x7, scorpius 2x15, orion 3x10, draco 3x12, ursa-minor 4x10, grus 3x15",
    98: "crux 2x8, bootes 3x6, canis-minor 3x7, cepheus 3x8, delphinus 2x15, sagittarius 3x10, aquila 3x12, carina 2x20, libra 4x10, lynx 3x15, columba 3x20, volans 4x15",
    "98 over": "cetus 2x9, ursa-major 3x9, auriga 2x15, centaurus 3x12, capricornus 4x9",
    100: "sagitta 5x6, tucana 2x8, lepus 3x6, aries 2x15, ophiuchus 3x10, pisces 3x12, serpens 2x20, cancer 4x10, hydra 3x15, dorado 4x12, corona-borealis 3x20, vulpecula 4x15, lacerta 5x12",
    102: "lupus 2x15, eridanus 3x12, puppis 4x10, monoceros 3x15, pavo 4x12, camelopardalis 3x20",
  },
  // Galaxies and nebulae
  vo2: {
    108: "cigar-galaxy 6x1.5, helix-nebula 9x1, dumbbell-nebula 7x1.5, pinwheel-galaxy 6x2, triangulum-galaxy 8x1.5, crab-nebula 7x2, horsehead-nebula 6x2.5",
    110: "spindle-galaxy 5x1, black-eye-galaxy 6x1.5, heart-nebula 5x2, cats-eye-nebula 7x1.5, lagoon-nebula 6x2, eagle-nebula 7x2, milky-way 5x3, andromeda-galaxy 6x2.5, sombrero-galaxy 7x2.5, tarantula-nebula 6x3, omega-nebula 4x5, needle-galaxy 5x4, tadpole-galaxy 7x3",
    113: "sunflower-galaxy 6x2, butterfly-nebula 7x2, ring-nebula 5x3, whirlpool-galaxy 6x2.5, fireworks-galaxy 7x2.5, rosette-nebula 6x3, antennae-galaxies 4x5, bubble-nebula 5x4, owl-nebula 7x3",
    115: "trifid-nebula 5x3, cartwheel-galaxy 6x2.5, whale-galaxy 6x3, veil-nebula 4x5, flame-nebula 5x4, bodes-galaxy 7x3, sculptor-galaxy 5x5, southern-pinwheel 7x4, large-magellanic-cloud 6x5",
    "115 40/20": "crescent-nebula 2x8, pelican-nebula 3x10, boomerang-nebula 4x12",
    "116 30/15": "carina-nebula 3x6, california-nebula 3x9, witch-head-nebula 4x9",
    118: "centaurus-a 5x5, small-magellanic-cloud 6x5",
    "118 30/30": "soul-nebula 2x6, hourglass-nebula 3x8, cone-nebula 3x12, iris-nebula 4x12",
  },
  // Comets
  anaerobic: {
    122: "neowise 4x30s, tempel-tuttle 5x30s, shoemaker-levy 6x30s, lovejoy 7x30s, halleys-comet 8x30s, lexell 9x30s",
    128: "donati 5x30s, borrelly 6x30s, holmes 7x30s, hyakutake 8x30s, hale-bopp 6x45s, kohoutek 9x30s, ikeya-seki 5x1, swift-tuttle 7x45s, machholz 9x45s, wirtanen 7x1",
    135: "hartley 6x45s, encke 5x1, mcnaught 7x45s, biela 8x1",
    142: "giacobini-zinner 8x1, west 10x1",
    150: "borisov 8x45s, olbers 7x1, ison 10x1",
  },
  // Meteor showers
  sprint: {
    155: "hydrids 5x10s, ursids 7x10s, orionids 8x10s, capricornids 7x15s, perseids 8x15s, draconids 7x20s, phoenicids 9x20s",
    165: "aquariids 9x10s, andromedids 7x15s, geminids 6x20s, leonids 8x15s, quadrantids 7x20s, arietids 8x20s, lyrids 9x20s, aurigids 8x30s",
    175: "virginids 6x30s, taurids 9x20s, monocerotids 8x30s",
    200: "puppids 8x30s, centaurids 10x30s",
  },
};

/** The shortest warm-up and cool-down, in seconds, and the longest ones. */
const WARM = [300, 840];
const COOL = [180, 480];
/** % of FTP for the time that is left in a long ride. An opener wakes up the legs before
 * an event, so the ride around it is easier. */
const EASY = 65;
const EASY_OPENER = 55;

const half = (seconds) => Math.round(seconds / 30) * 30;
const between = (n, [from, to]) => Math.max(from, Math.min(to, n));
const total = (blocks) => blocks.reduce((sum, [, seconds]) => sum + seconds, 0);

/** The minutes between two intervals of `minutes`. */
const REST = {
  tempo: (minutes) => between(minutes * 0.2, [2, 5]),
  sweet: (minutes) => between(minutes * 0.3, [2, 5]),
  threshold: (minutes) => between(minutes * 0.35, [2, 6]),
  vo2: (minutes) => between(minutes, [1, 4]),
  anaerobic: (minutes) => minutes * 4,
  sprint: (minutes) => between(minutes * 10, [2, 4]),
};

/** The parts of one interval. */
const STYLES = {
  steady: (minutes, pct) => [["Work", minutes * 60, pct]],
  // Two minutes just under FTP, one just over it.
  over: (minutes) => Array.from({ length: minutes / 3 }, () => [["Under", 120, 95], ["Over", 60, 105]]).flat(),
  // Many short ones in a row, such as 30 seconds hard and 30 easy.
  short: (minutes, pct, [on, off]) =>
    Array.from({ length: Math.round((minutes * 60) / (on + off)) }, () => [["Work", on, pct], ["Easy", off, 50]]).flat().slice(0, -1),
};

/** The hard part, without the ride around it. */
function hardPart({ kind, sets, minutes, pct, style = "steady", beat }) {
  const work = STYLES[style](minutes, pct, beat);
  const rest = ["Easy", half((style === "short" ? 4 : REST[kind](minutes)) * 60), 52];
  return Array.from({ length: sets }, (_, i) => (i ? [rest, ...work] : work)).flat();
}

/** From easy to the first interval. */
function warmUp(seconds, kind) {
  const ready = seconds >= 600 && ["threshold", "vo2", "anaerobic", "sprint"].includes(kind);
  const steps = [50, 60, 70];
  const each = half((seconds - (ready ? 150 : 0)) / steps.length);
  const blocks = steps.map((pct) => ["Warm-up", each, pct]);
  blocks[0][1] += seconds - (ready ? 150 : 0) - each * steps.length;
  return ready ? [...blocks, ["Warm-up", 60, 85], ["Warm-up", 90, 55]] : blocks;
}

const HARD = Object.keys(REST);
const main = new WeakMap();
const partOf = (row) => {
  if (!main.has(row)) main.set(row, hardPart(row));
  return main.get(row);
};
/** An easy ride is longer or shorter as a whole. */
const EASY_STYLES = {
  steady: (seconds, [pct]) => [["Steady", seconds, pct]],
  // Four steps up.
  build: (seconds, [from, to]) => split(seconds, 4).map((each, i) => ["Steady", each, from + ((to - from) * i) / 3]),
  // Up and down every five minutes.
  waves: (seconds, [low, high]) =>
    split(seconds, between(2 * Math.round(seconds / 600) + 1, [3, 99])).map((each, i) => ["Steady", each, i % 2 ? high : low]),
};
/** Seconds in parts of whole half minutes that are as equal as possible. */
function split(seconds, parts) {
  const end = (i) => (i < parts ? half((seconds * i) / parts) : seconds);
  return Array.from({ length: parts }, (_, i) => end(i + 1) - end(i));
}
function easyRide({ kind, pct, style = "steady" }, seconds) {
  if (kind === "recovery") return EASY_STYLES[style](seconds, pct);
  const warm = half(between(seconds * 0.1, [180, 600]));
  const cool = half(between(seconds * 0.07, [120, 300]));
  return [["Warm-up", warm, 50], ...EASY_STYLES[style](seconds - warm - cool, pct), ["Cool-down", cool, 45]];
}

/** The least minutes for a ride with it. */
export const leastOf = (row) =>
  HARD.includes(row.kind) ? Math.ceil((WARM[0] + total(partOf(row)) + COOL[0]) / 60) : row.kind === "recovery" ? 15 : 20;

export const LABELS = {
  recovery: "Recovery",
  endurance: "Endurance",
  tempo: "Tempo",
  sweet: "Sweet Spot",
  threshold: "Threshold",
  vo2: "VO₂ max",
  anaerobic: "Anaerobic",
  sprint: "Sprint",
};
/** What a workout is, in a few characters: "Threshold 3×10". */
export function briefOf({ kind, sets, minutes, style, beat }) {
  if (!sets) return LABELS[kind] + ({ build: ", rising", waves: ", waves" }[style] ?? "");
  const times = `${sets}×${minutes >= 1 ? +minutes.toFixed(1) : Math.round(minutes * 60) + " s"}`;
  if (beat) return `${LABELS[kind]} ${beat.join("/")}s ${times}`;
  return `${style === "over" ? "Over-unders" : LABELS[kind]} ${times}`;
}

function rowsOf(kind, key, list) {
  return list.split(", ").map((text) => {
    const [, keyName, what] = text.match(/^(\S+) (\S+)$/);
    const id = "aero-" + keyName;
    const name = STELLAR[id];
    if (EASY_STYLES[key]) return { id, name, kind, style: key, pct: what.split("-").map(Number) };
    const [pct, format] = key.split(" ");
    const [sets, length] = what.split("x");
    const minutes = length.endsWith("s") ? parseInt(length) / 60 : Number(length);
    return {
      id, name,
      kind,
      sets: Number(sets),
      minutes,
      pct: Number(pct),
      ...(format === "over" ? { style: "over" } : format && { style: "short", beat: format.split("/").map(Number) }),
      opener: sets * minutes < PROGRESS[kind].work[0] * 0.75,
    };
  });
}

/** The rows by the id of their workout. */
export const ROWS = new Map(
  Object.entries(CATALOG)
    .flatMap(([kind, groups]) => Object.entries(groups).flatMap(([key, list]) => rowsOf(kind, key, list)))
    .map((row) => [row.id, row]),
);

/** Preserve the original power steps of existing catalog entries and saved @minutes IDs. */
export function originalRide(row, minutes) {
  const all = minutes * 60;
  if (!HARD.includes(row.kind)) return easyRide(row, all);
  const hard = partOf(row);
  const free = all - total(hard);
  const least = WARM[0] + COOL[0];
  const warm = half(between(WARM[0] + (free - least) * 0.6, WARM));
  let cool = between(free - warm, COOL);
  let easy = free - warm - cool;
  if (easy < 240) [cool, easy] = [cool + easy, 0];
  return [...warmUp(warm, row.kind), ...hard, ...(easy ? [["Easy", easy, row.opener ? EASY_OPENER : EASY]] : []), ["Cool-down", cool, 45]];
}

const withPhases = (blocks) => blocks.map(([name, seconds, pct, cadence]) => [
  name, seconds, pct, cadence, name === "Warm-up" ? "warmup" : name === "Cool-down" ? "cooldown" :
    name === "Recover" ? "taper" : name === "Easy" ? "recovery" : name === "Steady" ? "endurance" : "work",
]);

// The exceptions are keyed by permanent family ID. Changing the theme cannot
// change a workout's length. Other families stay close to the authored effort.
const longEndurance = new Set(["aero-galileo", "aero-voyager", "aero-magellan", "aero-rosetta"]);
const openers = {
  "aero-spindle-galaxy": [3, 60, 60],
  "aero-neowise": [3, 30, 120],
  "aero-hydrids": [3, 10, 120],
};
export const maxMinutes = { recovery: 60, endurance: 180, tempo: 180, sweet: 135, threshold: 120, vo2: 75, anaerobic: 60, sprint: 60 };

function lengthRange(row) {
  const { id, kind, anchor } = row;
  const least = openers[id] ? 15 : id === "aero-sagitta" ? 30 : HARD.includes(kind) ? anchor : 30;
  const more = ["sprint", "anaerobic", "vo2"].includes(kind) ? 30 : 45;
  const longest = longEndurance.has(id) ? 240 :
    HARD.includes(kind) ? Math.min(maxMinutes[kind], anchor + more) : maxMinutes[kind];
  return { least, longest };
}

// A short primer gets its own ramp and complete rests. Never compress a full session.
function primer(row) {
  const [sets, seconds, rest] = openers[row.id];
  const blocks = [...warmUp(360, row.kind)];
  for (let i = 0; i < sets; i++) {
    if (i) blocks.push(["Easy", rest, 50]);
    blocks.push(["Work", seconds, row.pct]);
  }
  blocks.push(["Cool-down", 900 - total(blocks), 45]);
  return { blocks: withPhases(blocks), brief: briefOf({ ...row, sets, minutes: seconds / 60 }) };
}

/** Default lengths for the two easy categories. */
const usual = { recovery: 30, endurance: 60 };
/** The workouts of the catalog, for `workout` in training.mjs. */
export const FOCUSED = [...ROWS].map(([id, row]) => {
  const least = id === "aero-sagitta" ? 30 : leastOf(row);
  row.anchor = id === "aero-sagitta" ? 60 : usual[row.kind] ?? Math.ceil(least / 15) * 15;
  const brief = briefOf(row);
  // A purpose-built one-hour threshold prescription, also a seed for longer rides.
  const blocks = id === "aero-sagitta" ? [
    ...warmUp(600, row.kind),
    ...Array.from({ length: 5 }, (_, i) => [...(i ? [["Easy", 150, 52]] : []), ["Work", 360, 100]]).flat(),
    ["Recover", 240, 53], ["Cool-down", 180, 50], ["Cool-down", 180, 43],
  ] : originalRide(row, row.anchor);
  return {
    id,
    name: row.name,
    source: "Aero",
    tags: [brief],
    description: "",
    brief,
    ...lengthRange(row),
    blocks: withPhases(blocks),
  };
});

/** The hard blocks, recoveries and power are solved together. Easy rides keep their style. */
export function rideOf(row, minutes) {
  if (minutes === 15 && openers[row.id]) return primer(row);
  if (!HARD.includes(row.kind)) {
    const ceiling = Math.floor(100 * enduranceLimit(minutes) + 1e-8);
    const excess = Math.max(0, Math.max(...row.pct) - ceiling);
    const pct = row.pct.map((power) => power - excess);
    return { blocks: withPhases(easyRide({ ...row, pct }, minutes * 60)), brief: briefOf(row) };
  }
  const result = buildIntervals(row, minutes);
  if (!result) return null;
  return { intervals: result.intervals, brief: briefOf({ ...row, ...result }) };
}
