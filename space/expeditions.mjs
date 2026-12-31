// The twelve expeditions, one for each month: four weeks from its first Monday on, named
// after a real mission from that month. rules.mjs has the rule. The order is the calendar's,
// and also the order of the drawings (art/expeditions.py).

export const EXPEDITIONS = [
  { id: "huygens", name: "Huygens", fact: "Landed on Titan, 2005" },
  { id: "perseverance", name: "Perseverance", fact: "Landed on Mars, 2021" },
  { id: "giotto", name: "Giotto", fact: "Flew past Halley’s comet, 1986" },
  { id: "vostok", name: "Vostok 1", fact: "First person in space, 1961" },
  { id: "skylab", name: "Skylab", fact: "First American space station, 1973" },
  { id: "hayabusa", name: "Hayabusa", fact: "Brought home asteroid dust, 2010" },
  { id: "apollo", name: "Apollo 11", fact: "First people on the Moon, 1969" },
  { id: "voyager", name: "Voyager 2", fact: "Left for the outer planets, 1977" },
  { id: "dart", name: "DART", fact: "Moved an asteroid, 2022" },
  { id: "sputnik", name: "Sputnik", fact: "First satellite, 1957" },
  { id: "zarya", name: "Zarya", fact: "First part of the space station, 1998" },
  { id: "webb", name: "Webb", fact: "Telescope launched, 2021" },
];

export const WEEKS = 4;
/** This part of the planned rides earns the patch, so a missed ride or two change nothing. */
export const NEEDED = 0.75;
/** At least this many rides, also after a holiday. */
export const LEAST = 4;

/** The patch gets a new edge in the second year, and another one in the third. */
export const EDGES = 3;
