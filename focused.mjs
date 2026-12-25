// Aero's own catalog. Each workout trains one thing and has a name from space. A row has only
// its hard part, because Aero builds the ride around it, as long as the rider wants (`rideOf`).
import { PROGRESS } from "./levels.mjs";

/** The catalog. Each kind has its own names from space. A row has the power in % of FTP, then
 * its workouts: a name, the number of intervals and their length in minutes or seconds. */
const CATALOG = {
  // Dwarf planets
  recovery: {
    steady: "Ceres 48, Pluto 50, Makemake 51",
    build: "Eris 45-54",
    waves: "Haumea 46-54",
  },
  // Probes
  endurance: {
    steady: "Stardust 56, Huygens 58, Galileo 60, Pioneer 62, Voyager 64, Cassini 66, Juno 68, Dawn 70, Mariner 72, Hayabusa 74",
    build: "Sputnik 48-58, New Horizons 56-64, Magellan 58-68, Ulysses 60-72, Viking 64-74",
    waves: "Parker 50-57, Lucy 53-58, Messenger 56-66, Rosetta 60-70, Giotto 62-74",
  },
  // Planets and moons
  tempo: {
    78: "Jupiter 2x8, Luna 2x10, Venus 2x12, Saturn 2x15, Io 2x18, Europa 2x20",
    80: "Ganymede 2x8, Triton 2x10, Umbriel 2x12, Phobos 1x30, Titan 2x15, Uranus 2x18, Mars 2x20, Charon 3x15, Miranda 2x25, Neptune 2x30, Mimas 3x20",
    82: "Rhea 1x20, Mercury 1x30, Dione 2x15, Callisto 2x20, Ariel 3x15, Oberon 3x18, Earth 2x30, Hyperion 3x20, Phoebe 4x20, Proteus 3x30",
    84: "Tethys 1x20, Enceladus 1x30, Deimos 2x30, Nereid 3x30",
    86: "Titania 1x20, Iapetus 2x30, Janus 4x25, Amalthea 5x20",
  },
  // Stars
  sweet: {
    88: "Merak 2x5, Pollux 3x5, Polaris 3x6, Castor 3x8, Arcturus 4x6, Bellatrix 2x15, Sirius 3x10, Betelgeuse 3x12, Vega 4x10, Markab 3x15",
    90: "Alpheratz 2x5, Mintaka 3x5, Alioth 3x6, Saiph 1x20, Achernar 3x8, Alcor 4x6, Procyon 2x15, Deneb 3x10, Regulus 3x12, Aldebaran 2x20, Rigel 4x10, Canopus 3x15, Dubhe 3x20",
    91: "Mizar 1x20, Fomalhaut 2x15, Antares 3x10, Alnilam 2x18, Alphard 3x12, Altair 2x20, Capella 4x10, Spica 3x15, Alnitak 3x18, Mira 3x20, Thuban 4x20",
    93: "Algol 1x20, Hamal 2x15, Mirach 3x10, Denebola 2x20, Alkaid 3x15, Albireo 3x20, Scheat 4x15, Sadr 5x15, Shaula 4x20",
    94: "Almach 2x20, Acrux 4x20",
  },
  // Constellations
  threshold: {
    95: "Aquarius 3x4, Hercules 3x5, Lyra 3x6, Cassiopeia 3x7, Pegasus 3x8, Taurus 4x7, Perseus 3x10",
    97: "Corvus 3x4, Canis Major 3x5, Phoenix 2x8, Cygnus 3x6, Virgo 3x7, Vela 2x12, Gemini 3x8, Leo 4x7, Scorpius 2x15, Orion 3x10, Draco 3x12, Ursa Minor 4x10, Grus 3x15",
    98: "Crux 2x8, Boötes 3x6, Canis Minor 3x7, Cepheus 3x8, Delphinus 2x15, Sagittarius 3x10, Aquila 3x12, Carina 2x20, Libra 4x10, Lynx 3x15, Columba 3x20, Volans 4x15",
    "98 over": "Cetus 2x9, Ursa Major 3x9, Auriga 2x15, Centaurus 3x12, Capricornus 4x9",
    100: "Tucana 2x8, Lepus 3x6, Aries 2x15, Ophiuchus 3x10, Pisces 3x12, Serpens 2x20, Cancer 4x10, Hydra 3x15, Dorado 4x12, Corona Borealis 3x20, Vulpecula 4x15, Lacerta 5x12",
    102: "Lupus 2x15, Eridanus 3x12, Puppis 4x10, Monoceros 3x15, Pavo 4x12, Camelopardalis 3x20",
  },
  // Galaxies and nebulae
  vo2: {
    108: "Cigar Galaxy 6x1.5, Helix Nebula 9x1, Dumbbell Nebula 7x1.5, Pinwheel Galaxy 6x2, Triangulum Galaxy 8x1.5, Crab Nebula 7x2, Horsehead Nebula 6x2.5",
    110: "Spindle Galaxy 5x1, Black Eye Galaxy 6x1.5, Heart Nebula 5x2, Cat’s Eye Nebula 7x1.5, Lagoon Nebula 6x2, Eagle Nebula 7x2, Milky Way 5x3, Andromeda Galaxy 6x2.5, Sombrero Galaxy 7x2.5, Tarantula Nebula 6x3, Omega Nebula 4x5, Needle Galaxy 5x4, Tadpole Galaxy 7x3",
    113: "Sunflower Galaxy 6x2, Butterfly Nebula 7x2, Ring Nebula 5x3, Whirlpool Galaxy 6x2.5, Fireworks Galaxy 7x2.5, Rosette Nebula 6x3, Antennae Galaxies 4x5, Bubble Nebula 5x4, Owl Nebula 7x3",
    115: "Trifid Nebula 5x3, Cartwheel Galaxy 6x2.5, Whale Galaxy 6x3, Veil Nebula 4x5, Flame Nebula 5x4, Bode’s Galaxy 7x3, Sculptor Galaxy 5x5, Southern Pinwheel 7x4, Large Magellanic Cloud 6x5",
    "115 40/20": "Crescent Nebula 2x8, Pelican Nebula 3x10, Boomerang Nebula 4x12",
    "116 30/15": "Carina Nebula 3x6, California Nebula 3x9, Witch Head Nebula 4x9",
    118: "Centaurus A 5x5, Small Magellanic Cloud 6x5",
    "118 30/30": "Soul Nebula 2x6, Hourglass Nebula 3x8, Cone Nebula 3x12, Iris Nebula 4x12",
  },
  // Comets
  anaerobic: {
    122: "NEOWISE 4x30s, Tempel–Tuttle 5x30s, Shoemaker–Levy 6x30s, Lovejoy 7x30s, Halley’s Comet 8x30s, Lexell 9x30s",
    128: "Donati 5x30s, Borrelly 6x30s, Holmes 7x30s, Hyakutake 8x30s, Hale–Bopp 6x45s, Kohoutek 9x30s, Ikeya–Seki 5x1, Swift–Tuttle 7x45s, Machholz 9x45s, Wirtanen 7x1",
    135: "Hartley 6x45s, Encke 5x1, McNaught 7x45s, Biela 8x1",
    142: "Giacobini–Zinner 8x1, West 10x1",
    150: "Borisov 8x45s, Olbers 7x1, ISON 10x1",
  },
  // Meteor showers
  sprint: {
    155: "Hydrids 5x10s, Ursids 7x10s, Orionids 8x10s, Capricornids 7x15s, Perseids 8x15s, Draconids 7x20s, Phoenicids 9x20s",
    165: "Aquariids 9x10s, Andromedids 7x15s, Geminids 6x20s, Leonids 8x15s, Quadrantids 7x20s, Arietids 8x20s, Lyrids 9x20s, Aurigids 8x30s",
    175: "Virginids 6x30s, Taurids 9x20s, Monocerotids 8x30s",
    200: "Puppids 8x30s, Centaurids 10x30s",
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

const LABELS = {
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
function briefOf({ kind, sets, minutes, style, beat }) {
  if (!sets) return LABELS[kind] + ({ build: ", rising", waves: ", waves" }[style] ?? "");
  const times = `${sets}×${minutes >= 1 ? +minutes.toFixed(1) : Math.round(minutes * 60) + " s"}`;
  if (beat) return `${LABELS[kind]} ${beat.join("/")}s ${times}`;
  return `${style === "over" ? "Over-unders" : LABELS[kind]} ${times}`;
}

function rowsOf(kind, key, list) {
  return list.split(", ").map((text) => {
    const [, name, what] = text.match(/^(.+) (\S+)$/);
    if (EASY_STYLES[key]) return { name, kind, style: key, pct: what.split("-").map(Number) };
    const [pct, format] = key.split(" ");
    const [sets, length] = what.split("x");
    const minutes = length.endsWith("s") ? parseInt(length) / 60 : Number(length);
    return {
      name,
      kind,
      sets: Number(sets),
      minutes,
      pct: Number(pct),
      ...(format === "over" ? { style: "over" } : format && { style: "short", beat: format.split("/").map(Number) }),
      opener: sets * minutes < PROGRESS[kind].work[0] * 0.75,
    };
  });
}

const idOf = (name) =>
  "aero-" + name.normalize("NFKD").replace(/[^\w –-]/g, "").toLowerCase().replace(/[ –]/g, "-");
/** The rows by the id of their workout. */
export const ROWS = new Map(
  Object.entries(CATALOG)
    .flatMap(([kind, groups]) => Object.entries(groups).flatMap(([key, list]) => rowsOf(kind, key, list)))
    .map((row) => [idOf(row.name), row]),
);

/** The blocks of a ride of `minutes`. */
export function rideOf(row, minutes) {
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

/** The length that the Library shows first: the shortest one that is a quarter of an hour. */
const usual = { recovery: 30, endurance: 60 };
/** The workouts of the catalog, for `workout` in training.mjs. */
export const FOCUSED = [...ROWS].map(([id, row]) => {
  const least = leastOf(row);
  const brief = briefOf(row);
  return {
    id,
    name: row.name,
    source: "Aero",
    tags: [brief],
    description: "",
    brief,
    least,
    blocks: rideOf(row, usual[row.kind] ?? Math.ceil(least / 15) * 15),
  };
});
