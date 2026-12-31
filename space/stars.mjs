// The stars that the ship can fly to after Alpha Centauri (rules.mjs). All are real, and
// the light-years are rounded. A fact is short, true, and says nothing that a new
// discovery could soon make wrong.

/** How many full weeks a voyage takes: as many as a short, a usual or a long plan. */
export const LENGTHS = [8, 12, 16];
/** What waits at a star, for each week of the way. So a long voyage pays no better. */
const PAY = { alloy: 25, crystal: 10 };

/** The stars of each length, in the order in which they are offered. New ones go at the
 * end: [id for the drawing (art/stars.py), name, light-years, fact]. */
const BY_LENGTH = [
  [
    ["barnard", "Barnard’s Star", 6, "The closest star to us after the three of Alpha Centauri."],
    ["wolf359", "Wolf 359", 8, "Not even one and a half times as wide as Jupiter."],
    ["lalande", "Lalande 21185", 8, "The brightest red dwarf in the northern sky."],
    ["luyten726", "Luyten 726-8", 9, "Two red stars. One can flare up within seconds."],
    ["ross154", "Ross 154", 10, "Found in 1925 by comparing old and new photographs."],
    ["ross248", "Ross 248", 10, "Voyager 2 will pass near it in about 40,000 years."],
    ["lacaille", "Lacaille 9352", 11, "The first red dwarf whose width was measured."],
    ["ross128", "Ross 128", 11, "Its planet is at least a third heavier than Earth."],
    ["teegarden", "Teegarden’s Star", 12, "Found only in 2003, though few stars are closer."],
    ["gliese876", "Gliese 876", 15, "The first red dwarf where a planet was found."],
  ],
  [
    ["sirius", "Sirius", 9, "Ancient Egypt’s new year began when it rose before the Sun."],
    ["epseridani", "Epsilon Eridani", 10, "In 1960 a radio telescope listened to it for signals."],
    ["cygni61", "61 Cygni", 11, "Two orange stars that circle each other in about 700 years."],
    ["procyon", "Procyon", 11, "Its name means before the dog, because it rises before Sirius."],
    ["epsindi", "Epsilon Indi", 12, "From here, the Sun would shine near the Big Dipper’s bowl."],
    ["tauceti", "Tau Ceti", 12, "Visible by eye in the Whale."],
    ["kapteyn", "Kapteyn’s Star", 13, "It’s more than twice as old as the Sun."],
    ["gliese581", "Gliese 581", 20, "In 2008 a message was sent here. It arrives in 2029."],
    ["oph70", "70 Ophiuchi", 17, "Two orange stars that circle each other in 88 years."],
    ["etacas", "Eta Cassiopeiae", 19, "From here, the Sun would shine in the Southern Cross."],
  ],
  [
    ["altair", "Altair", 17, "It spins once in less than ten hours. The Sun takes 25 days."],
    ["vega", "Vega", 25, "In 12,000 years it will be the North Star."],
    ["fomalhaut", "Fomalhaut", 25, "A huge ring of dust and ice surrounds it."],
    ["pollux", "Pollux", 34, "The closest giant star. It outshines Castor, its twin."],
    ["arcturus", "Arcturus", 37, "Its light opened the world’s fair in Chicago in 1933."],
    ["trappist", "TRAPPIST-1", 41, "Seven rocky planets, all closer to it than Mercury to the Sun."],
    ["capella", "Capella", 43, "Its two main stars circle each other in 104 days."],
    ["pegasi51", "51 Pegasi", 50, "Its first known planet has a year of only four days."],
    ["betapic", "Beta Pictoris", 63, "It’s so young that no dinosaur ever saw it shine."],
    ["aldebaran", "Aldebaran", 65, "Pioneer 10 flies toward it, and needs two million years."],
  ],
];
export const STARS = BY_LENGTH.flatMap((stars, i) =>
  stars.map(([id, name, lightYears, fact]) => ({
    id,
    name,
    lightYears,
    fact,
    weeks: LENGTHS[i],
    alloy: PAY.alloy * LENGTHS[i],
    crystal: PAY.crystal * LENGTHS[i],
  })),
);
