// The paces of a runner from the time of one race. The formulas are those of Jack Daniels and
// Jimmy Gilbert (Oxygen Power, 1979): what a speed costs, and how hard a race of some length
// can be run. Together they give one score for a runner, and the score gives every pace.
// docs/running.md says how Aero uses them.

/** Each with its meters */
export const RACES = { "5k": ["5K", 5000], "10k": ["10K", 10000], half: ["Half", 21097.5], marathon: ["Marathon", 42195] };
/** The slowest and the fastest pace at threshold that Aero keeps, in seconds a km */
const [FASTEST, SLOWEST] = [120, 900];
/** Of a runner's greatest oxygen uptake, at threshold: what can be held for about an hour */
const THRESHOLD = 0.88;

/** Oxygen in ml a minute and kg, at a speed in m a minute */
const costOf = (speed) => -4.6 + 0.182258 * speed + 0.000104 * speed ** 2;
const speedOf = (cost) => (Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * (cost + 4.6)) - 0.182258) / (2 * 0.000104);
/** The part of the greatest uptake that a race of so many minutes takes */
const heldFor = (minutes) => 0.8 + 0.1894393 * Math.exp(-0.012778 * minutes) + 0.2989558 * Math.exp(-0.1932605 * minutes);

/** A runner's score, from the pace at threshold in seconds a km */
const scoreOf = (pace) => costOf(60000 / pace) / THRESHOLD;

/** The pace at threshold of who runs the race in so many seconds, or null if nobody does. */
export function thresholdOf(race, seconds) {
  const score = costOf((RACES[race][1] / seconds) * 60) / heldFor(seconds / 60);
  const pace = 60000 / speedOf(score * THRESHOLD);
  // Exact enough to show the same time again
  return pace >= FASTEST && pace <= SLOWEST ? Math.round(pace * 100) / 100 : null;
}

/** The seconds that a race takes a runner with this pace at threshold */
export function raceTime(race, pace) {
  const [score, meters] = [scoreOf(pace), RACES[race][1]];
  let [low, high] = [60, 60 * 3600];
  while (high - low > 0.01) {
    const middle = (low + high) / 2;
    if (costOf((meters / middle) * 60) / heldFor(middle / 60) > score) low = middle;
    else high = middle;
  }
  return high;
}

let last = {}; // A plan asks for the same runner hundreds of times.
/** The speed for a part of the greatest uptake, or for a race, as a part of the speed at
 * threshold. */
export function shareOf(pace, aim) {
  if (last.pace !== pace) last = { pace, shares: {} };
  return (last.shares[aim] ??= RACES[aim]
    ? pace / (raceTime(aim, pace) / (RACES[aim][1] / 1000))
    : (speedOf(scoreOf(pace) * aim) * pace) / 60000);
}

/** A time as "22:15" or "1:45:00" */
export function timeText(seconds) {
  const s = Math.round(seconds);
  const two = (n) => String(n).padStart(2, "0");
  const [hours, minutes] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return hours ? `${hours}:${two(minutes)}:${two(s % 60)}` : `${minutes}:${two(s % 60)}`;
}

/** The pace at threshold for a typed time. It can be short ("22"), without its colons
 * ("2215") or without its seconds ("1:45" for a half). Null if it can't be a time of the race. */
export function readRace(race, typed) {
  const text = typed.trim();
  const parts = (/^\d+$/.test(text) ? text.replace(/\B(?=(\d\d)+$)/g, ":") : text).split(/[:.,\s]+/);
  if (parts.length > 3 || !parts.every((part, i) => /^\d{1,3}$/.test(part) && (!i || (part.length === 2 && part < 60)))) return null;
  const seconds = parts.reduce((n, part) => n * 60 + +part, 0);
  // As it stands, then with the seconds, then with the minutes that were left out
  for (const by of [1, 60, 3600]) {
    const pace = seconds && thresholdOf(race, seconds * by);
    if (pace) return pace;
  }
  return null;
}
