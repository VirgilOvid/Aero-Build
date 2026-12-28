// Names are display-only. Keep these lists in order so a saved ID has
// the same title when regenerated on another device.
const families = {
  endurance: [
    "Pioneer",
    "Akatsuki",
    "Mariner",
    "Psyche",
    "BepiColombo",
    "Magellan",
    "Viking",
    "Lucy",
    "Rosetta",
    "Hayabusa",
  ],
  tempo: ["Phobos", "Deimos", "Tethys", "Io", "Dione", "Titan", "Rhea", "Umbriel", "Miranda", "Triton"],
  sweet: [
    "Vega",
    "Aldebaran",
    "Altair",
    "Bellatrix",
    "Rigel",
    "Capella",
    "Alcor",
    "Sirius",
    "Antares",
    "Deneb",
    "Spica",
    "Mira",
  ],
  threshold: [
    "Orion",
    "Lyra",
    "Corvus",
    "Cygnus",
    "Draco",
    "Andromeda",
    "Pegasus",
    "Ursa Major",
    "Perseus",
    "Pavo",
    "Phoenix",
  ],
  vo2: [
    "Ring Nebula",
    "Whirlpool Galaxy",
    "Crab Nebula",
    "Helix Nebula",
    "Lagoon Nebula",
    "Carina Nebula",
    "Pinwheel Galaxy",
  ],
  anaerobic: ["Encke", "Borrelly", "Hale–Bopp", "Halley", "Tempel", "NEOWISE"],
  sprint: ["Perseids", "Geminids", "Orionids", "Leonids", "Lyrids", "Taurids"],
};
const originals = {
  drift: "Deep Impact",
  orbit: "Himalia",
  sunrise: "Nashira",
  zenith: "Alhena",
  "twin-peaks": "Canes Venatici",
  switchback: "Reticulum",
  eclipse: "Circinus",
  comet: "North America Nebula",
  pulsar: "Ghost Nebula",
  meteor: "Coggia",
  solstice: "Telescopium",
  "altair-rise": "Aludra",
};
export function variantTitle(slug) {
  return originals[slug];
}
export function stellarTitle(kind, id) {
  const pool = families[kind];
  let index = 2166136261;
  for (const ch of id) index = Math.imul(index ^ ch.charCodeAt(0), 16777619) >>> 0;
  return pool[index % pool.length] + " " + (1000 + (Math.floor(index / pool.length) % 9000));
}
