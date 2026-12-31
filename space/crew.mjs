// The crew: six people, one for each kind of riding. Each comes aboard with the first
// finished ride of their kind and grows with the next ones. Every finished ride counts for
// somebody, an easy one as much as a hard one. Their ranks aren't in the log book: they follow from the rides, so
// rides from before the crew count too, and two devices always agree.
import { kindOf } from "../levels.mjs";
import { finished } from "./rides.mjs";

/** With the rides that it takes. The drawings (art/crew.py) have a suit for each one. */
export const RANKS = [
  ["Cadet", 1],
  ["Flyer", 5],
  ["Specialist", 12],
  ["Officer", 25],
  ["Commander", 45],
  ["Chief", 75],
  ["Legend", 120],
];

/** `type` says which rides are theirs, and `first` which one brings them aboard. `story` has
 * a line for each rank, at most 60 characters. Rides save a place in this list, so a new
 * person goes at the end. */
export const CREW = [
  {
    id: "juno",
    name: "Juno",
    job: "Medic",
    kinds: ["recovery"],
    type: "Recovery",
    first: "recovery workout",
    story: [
      "Came aboard with a heating pad and no watch.",
      "Put a chair in the engine room. It’s always taken.",
      "Says rest makes riders stronger. It does.",
      "Hid the stopwatch. Nobody missed it.",
      "Grows lavender next to the airlock.",
      "Talked the whole crew into a nap before launch.",
      "Every ship wants a Juno now. This one stays.",
    ],
  },
  {
    id: "ines",
    name: "Ines",
    job: "Navigator",
    kinds: ["endurance"],
    type: "Endurance",
    first: "endurance workout",
    story: [
      "Brought paper maps, just in case.",
      "Counts the hours in songs. Knows a lot of songs.",
      "Can find north in deep space. There is no north.",
      "Never asks how far it is. Asks what’s on the way.",
      "Drew a chart of every quiet place out here.",
      "Kept the course for 40 hours and made soup.",
      "The star charts back home carry Ines’s name.",
    ],
  },
  {
    id: "otto",
    name: "Otto",
    job: "Engineer",
    kinds: ["tempo", "sweet"],
    type: "Sweet spot and tempo",
    first: "sweet spot or tempo workout",
    story: [
      "Came aboard with one toolbox and a spare chain.",
      "Fixed the coffee machine first.",
      "Hears a loose bolt from two decks away.",
      "Named the engine Marge. Nobody asked why.",
      "Rebuilt a pump in flight. It never stopped.",
      "Wrote the repair manual. The drawings are good.",
      "Ten other ships now fly with an engine like Marge.",
    ],
  },
  {
    id: "mika",
    name: "Mika",
    job: "Pilot",
    kinds: ["threshold"],
    type: "Threshold",
    first: "threshold workout",
    story: [
      "Learned to fly before learning to park.",
      "Holds a line so steady that the soup stays flat.",
      "Sits right at the edge and calls it cruising.",
      "Flew through a gap in the rings. Twice, for the photo.",
      "One hand on the stick, one on a sandwich.",
      "Landed without lights. Blamed the moon.",
      "Pilots call a perfect hour “a Mika”.",
    ],
  },
  {
    id: "amara",
    name: "Amara",
    job: "Botanist",
    kinds: ["vo2"],
    type: "VO₂ max",
    first: "VO₂ max workout",
    story: [
      "Carried a fern through the airlock. It lived.",
      "Turned a storage room into a small jungle.",
      "The air on board is much fresher since.",
      "Talks to the tomatoes. They grow, so it works.",
      "Grew a strawberry in zero gravity. It’s a ball.",
      "One deep breath on deck four cures most things.",
      "The ship makes its own air now. Thank Amara.",
    ],
  },
  {
    id: "kit",
    name: "Kit",
    job: "Scout",
    kinds: ["anaerobic", "sprint", "ramp"],
    type: "Sprints and ramp tests",
    first: "sprint ride or ramp test",
    story: [
      "Arrived early, out of breath, with one bag.",
      "Raced the elevator. Won.",
      "Takes the shuttle out and is back for lunch.",
      "Has two speeds. The other one is asleep.",
      "Caught a loose satellite by hand.",
      "Found a shortcut. Won’t say where.",
      "Fastest shuttle anywhere, and a very small trophy.",
    ],
  },
];

export const place = (kind) => CREW.findIndex((member) => member.kinds.includes(kind));
/** Whose ride it is, as a place in CREW. A ride without a workout is an endurance ride. In an
 * `easy` week of the plan, endurance rides are there to recover. */
export function seat(workout, easy) {
  const kind = workout ? (workout.isRampTest ? "ramp" : kindOf(workout)) : "endurance";
  return place(easy && kind === "endurance" ? "recovery" : kind);
}
/** The same for a ride from before the crew, from its log or else its workout. */
const oldSeat = (log, workoutOf) =>
  log?.rampMapWatts ? place("ramp") : log?.kind ? place(log.kind) : seat(workoutOf(log?.workoutId));

/** Everyone, with their number of `rides`, the `steps` that they took so far (one for each
 * rank, the latest one last), and how many rides are `left` to the `next` rank. A ride has
 * saved whose it is, or else its log tells. */
export function crew(book, logs, workoutOf) {
  const times = CREW.map(() => []);
  const byId = new Map(logs.map((log) => ["ride-" + log.id, log]));
  for (const [id, ride] of Object.entries(book))
    if (id.startsWith("ride-") && finished(ride)) times[ride.crew ?? oldSeat(byId.get(id), workoutOf)]?.push(ride.at);
  return CREW.map((member, i) => {
    const rides = times[i].sort((a, b) => a - b);
    const steps = RANKS.filter(([, from]) => rides.length >= from).map(([name, from], r) => ({ name, at: rides[from - 1], story: member.story[r] }));
    const had = RANKS[steps.length - 1]?.[1] ?? 0;
    const [next, from] = RANKS[steps.length] ?? [null, had];
    return { ...member, rides: rides.length, steps, next, left: from - rides.length, part: next ? (rides.length - had) / (from - had) : 1 };
  });
}

/** Who has a new rank because of a ride. `added` is from settle(). */
export function promoted(book, added, logs, workoutOf) {
  const before = Object.fromEntries(Object.entries(book).filter(([id]) => !added[id]));
  const had = crew(before, logs, workoutOf);
  return crew({ ...book, ...added }, logs, workoutOf).filter((member, i) => member.steps.length > had[i].steps.length);
}
