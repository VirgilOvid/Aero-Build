// How much to run, swim and ride in a plan with more than one sport, and on which days.
// All sports share one budget for the week. The planner asks here before it makes the rides,
// and sports.mjs makes the runs and swims of what this gives them. The rules and where they
// come from are in docs/running.md and docs/multisport.md.

const EXPERIENCE = ["beginner", "intermediate", "experienced"];
/** The biggest week and the longest run in minutes, for new, regular and experienced athletes.
 * The runs are about three quarters of a running plan for the same distance. */
const MOST = {
  tri_sprint: { all: [210, 300, 420], run: [70, 100, 150], long: [35, 45, 60], swim: [60, 75, 105] },
  tri_olympic: { all: [360, 480, 600], run: [120, 165, 240], long: [55, 70, 85], swim: [75, 105, 150] },
  tri_half: { all: [480, 630, 810], run: [165, 210, 285], long: [80, 95, 110], swim: [90, 135, 180] },
  tri_full: { all: [690, 870, 1080], run: [285, 300, 345], long: [140, 150, 160], swim: [120, 150, 210] },
};
/** Next to a goal on the bike */
const BESIDE = { run: [90, 150, 240], long: [45, 60, 90], swim: [60, 105, 150] };
/** The long run that a goal needs. */
const NEEDED = { tri_sprint: 30, tri_olympic: 45, tri_half: 75, tri_full: 120 };
export const isTriathlon = (disciplineId) => disciplineId in MOST;

/** A run or a swim has at least this. */
export const SHORTEST = 20;
/** A week, and the long run, are at most a tenth more than the biggest one so far. */
const MORE = 1.1;
/** For short runs a tenth is less than anybody could notice. */
export const longerRun = (minutes) => Math.max(minutes * MORE, minutes + 3);
/** The long run is at most half of a week's running, and nobody runs for more than three hours.
 * The other runs are shorter. */
const LONG_SHARE = 0.5;
const LONGEST = 180;
export const EASY_MOST = 75;
/** An easy week has a shorter long run, and the bike gets the time. Short ones stay. */
const calmer = (long) => Math.min(long, Math.max(40, long * 0.75));
export const TAPER = [0.65, 0.5];
/** Who can't run for 20 minutes yet starts with these minutes of running, with walks between. */
export const WALKS = ["8x1", "6x2", "5x3", "4x5", "3x7", "2x12"];
const running = (sets) => sets.split("x").reduce((n, m) => n * m);

/** New, regular or experienced: 0, 1 or 2, from the minutes of running a week. */
export const runLevel = ({ minutes = 0 } = {}) => (minutes >= 210 ? 2 : minutes >= 90 ? 1 : 0);
const levelOf = (experience) => Math.max(0, EXPERIENCE.indexOf(experience ?? "intermediate"));

/** The most minutes a week for a run or swim plan of this goal. Who does more now keeps it. */
export function mostFor(sport, { disciplineId, experience }, now) {
  const most = (MOST[disciplineId] ?? BESIDE)[sport];
  return Math.max(most[sport === "run" ? runLevel(now) : levelOf(experience)], Math.floor((now?.minutes ?? 0) / 15) * 15);
}

const near = (a, b) => [1, 6].includes((a - b + 7) % 7);
const after = (a, b) => (a - b + 7) % 7 === 1;
const weekend = (d) => [0, 6].includes(d);

/** How many days in a row are big ones: a hard workout, the long ride or the long run. */
function inARow(big) {
  let [row, most] = [0, 0];
  for (let d = 0; d < 14; d++) most = Math.max(most, (row = big.includes(d % 7) ? row + 1 : 0));
  return Math.min(7, most);
}

/** The weekdays for the long and the hard run (0=Sun), next to the rides of a normal week.
 * null for one that has no good day. `cost` tells how well they fit. */
export function runDaysFor(days, { hard = [], long = [], wantHard = true, level = 1 }) {
  const free = days.filter((d) => !long.includes(d));
  let best = { long: null, hard: null, cost: free.length ? Infinity : 0 };
  // A new runner has the long run on fresh legs.
  const longCost = (d) =>
    (hard.includes(d) ? 6 : 0) + (hard.some((h) => near(h, d)) ? 1.5 : 0) +
    (long.some((l) => after(d, l)) ? (level ? 1 : 3) : 0) + (long.some((l) => after(l, d)) ? 1.5 : 0) - (weekend(d) ? 1.5 : 0);
  // One hard workout a day, and a day between two of them for the legs.
  const hardCost = (d, longRun) =>
    hard.some((h) => h === d || near(d, h)) ? Infinity : (long.some((l) => near(d, l)) ? 1 : 0) + (near(d, longRun) ? 1.5 : 0);
  for (const a of free)
    for (const b of wantHard ? [null, ...free] : [null]) {
      if (a === b) continue;
      const row = inARow([...hard, ...long, a, b]);
      const cost = longCost(a) + (b !== null ? hardCost(b, a) : wantHard ? 6 : 0) + 6 * Math.max(0, row - 2);
      if (cost < best.cost) best = { long: a, hard: b, cost };
    }
  return best;
}

/** Which of the chosen days get what. One day of the week stays free, whatever was chosen.
 * New runners run three times a week and never on two days in a row, regular ones four times
 * and experienced ones five times. */
export function sportDays({ rideDays, long, runDays = [], swimDays = [], disciplineId, experience, mastersMode, now = {} }) {
  const level = runLevel(now.run);
  const all = [1, 5, 3, 4, 2, 0, 6]; // The first ones are the best free days.
  const lost = (d) =>
    (long.includes(d) ? 20 : rideDays.includes(d) ? 3 : 0) +
    (runDays.includes(d) ? (runDays.length > 2 ? 2 : 6) : 0) +
    (swimDays.includes(d) ? (swimDays.length > 1 ? 1 : 6) : 0);
  const taken = all.filter((d) => lost(d) > 0);
  const free = taken.length > 6 ? taken.reduce((a, b) => (lost(b) < lost(a) ? b : a)) : null;
  const without = (days) => days.filter((d) => d !== free);

  const open = without(runDays);
  let run = [];
  let best = -Infinity;
  for (let set = 0; set < 128; set++) {
    const some = open.filter((d) => (set >> d) & 1);
    if (some.length > 3 + level || (!level && some.some((a) => some.some((b) => near(a, b))))) continue;
    const { cost } = runDaysFor(some, { long, wantHard: false, level });
    // Runs in a row, and one after the long ride of a new runner, are the first to go.
    const score = some.length * 20 - (some.length ? cost : 0) - some.filter((a) => some.some((b) => after(a, b))).length -
      (level ? 0 : some.filter((d) => long.includes(d)).length * 5);
    if (score > best) [best, run] = [score, some];
  }
  const swim = without(swimDays);
  const hardest = mastersMode || experience === "beginner" ? 2 : 3;
  // A new runner is only hard on the bike, and so is somebody with a goal on the bike.
  const hardRun = isTriathlon(disciplineId) && level > 0 && run.length > 1;
  const hardSwim = isTriathlon(disciplineId) && hardest > 2 && swim.length > 1;
  const bricks = run.filter((d) => long.includes(d)).length; // Short runs after the long ride
  return { level, free, ride: without(rideDays), run, bricks, swim, hardRun, hardSwim, hardRides: hardest - hardRun - hardSwim };
}

/** From `start` to `most` until the last week of training, by a tenth a week at most. */
function climb(weeks, current, start, most) {
  const builds = weeks.filter((w, i) => i >= current && w.weekRole === "Build").length;
  const rate = builds > 1 && start < most ? Math.min(MORE, (most / start) ** (1 / (builds - 1))) : 1;
  let value = Math.min(start, most);
  let begun = false;
  return weeks.map(({ weekRole }, i) => {
    if (i >= current && weekRole === "Build") {
      if (begun) value = Math.min(most, value * rate);
      begun = true;
    }
    return value;
  });
}

/** The minutes of each week: { run, long, swim, ride }. `rides` has what the rides of each week
 * would take on their own, and `now` what the athlete does a week: { ride, run, swim }, where
 * a ride of null is unknown. Weeks before `current` are over. */
export function sportWeeks({ days, weeks, rides, current = 0, now = {}, config }) {
  const { disciplineId, experience, runHours = Infinity, swimHours = Infinity } = config;
  const goal = MOST[disciplineId];
  const { level } = days;
  const goesOn = current > 0;
  const nowRun = { minutes: 0, longest: 0, ...now.run };
  const taperOf = (i) => TAPER[weeks[i + 1] ? 0 : 1];

  // Runs
  const least = days.run.length * SHORTEST;
  const mostLong = Math.max((goal ?? BESIDE).long[level], Math.min(LONGEST, nowRun.longest));
  const others = Math.max(0, days.run.length - days.bricks - 1);
  const room = (days.run.length > days.bricks ? mostLong : 0) + others * EASY_MOST + days.bricks * 25;
  const mostRun = Math.max(least, Math.min(runHours * 60, mostFor("run", config, nowRun), room));
  const first = Math.max(least, Math.min(mostRun, goesOn ? (nowRun.most ?? nowRun.minutes) : nowRun.minutes));
  const from = WALKS.findIndex((sets) => running(sets) > nowRun.longest);
  const walks = days.run.length && nowRun.longest < SHORTEST ? WALKS.slice(from) : [];
  // Weeks with walks don't count for the growth of the others.
  let left = walks.length;
  const walk = weeks.map(({ weekRole }, i) => {
    if (i < current || !left) return weekRole === "Taper" && left ? walks.at(-1) : "";
    // An easy week stays at the step before.
    if (weekRole !== "Build") return walks[Math.max(0, walks.length - left - 1)];
    return walks[walks.length - left--];
  });
  const begins = weeks.findIndex((w, i) => i >= current && w.weekRole === "Build" && !walk[i]);
  const start = walks.length ? Math.max(least, longerRun(running(walks.at(-1))) * days.run.length) : first;
  const minutes = climb(weeks, begins < 0 ? weeks.length : begins, start, Math.max(start, mostRun));
  // The longest one is about three weeks before a long event, not two.
  const lastBuild = ["tri_half", "tri_full"].includes(disciplineId) && weeks.at(-1).weekRole === "Taper" ? weeks.findLastIndex((w) => w.weekRole === "Build") : -1;
  let longest = walks.length ? running(walks.at(-1)) : Math.max(SHORTEST, nowRun.longest);
  let begun = false;
  const run = weeks.map(({ weekRole }, i) => {
    if (!days.run.length) return { run: 0, long: 0 };
    if (walk[i]) return { run: 30 * days.run.length, long: 30, walk: walk[i] };
    const most = Math.min(mostLong, Math.max(SHORTEST, minutes[i] * (days.run.length > 1 ? LONG_SHARE : 1)));
    if (weekRole === "Taper") return { run: Math.max(least * taperOf(i), minutes[i] * taperOf(i)), long: Math.min(most, longest) * taperOf(i) };
    if (weekRole === "Build" && i >= current) {
      longest = Math.min(most, begun || walks.length ? longerRun(longest) : longest);
      begun = true;
    }
    const long = Math.min(most, longest);
    const calm = weekRole === "Deload" || (i === lastBuild && i > current) ? calmer(long) : long;
    return { run: minutes[i] - long + calm, long: calm };
  });

  // Swims
  const leastSwim = days.swim.length * SHORTEST;
  const mostSwim = days.swim.length ? Math.max(leastSwim, Math.min(swimHours * 60, mostFor("swim", config, now.swim))) : 0;
  const swims = climb(weeks, current, Math.max(leastSwim, Math.min(mostSwim, now.swim ? (goesOn ? (now.swim.most ?? now.swim.minutes) : now.swim.minutes) : mostSwim * 0.6)), mostSwim);
  const swim = weeks.map(({ weekRole }, i) => (weekRole === "Taper" ? swims[i] * taperOf(i) : swims[i]));

  // All of it, with the rest for the rides. A goal on the bike has the time of its rides.
  const known = now.ride == null ? null : now.ride + nowRun.minutes + (now.swim?.minutes ?? 0);
  const fewest = 30 * days.ride.length;
  const mostRide = Math.max(...rides);
  const most = goal && Math.max(fewest + run[current].run + swim[current], Math.min(mostRide + mostRun + mostSwim, Math.max(goal.all[levelOf(experience)], known ?? 0)));
  const all = goal && climb(weeks, current, Math.max(fewest + run[current].run + swim[current], Math.min(most, known ?? most * 0.65)), most);
  return weeks.map((week, i) => {
    const budget = goal ? all[i] : rides[i];
    return { ...run[i], swim: swim[i], ride: Math.max(fewest, Math.min(rides[i], budget - run[i].run - swim[i])) };
  });
}

/** The lengths of a week's rides in `total` minutes, in steps of 15. The long ride is the last
 * one to get shorter. */
export function fitRides(minutes, total, long) {
  const days = Object.keys(minutes).filter((d) => minutes[d] > 0);
  const sum = (list, of = minutes) => list.reduce((n, d) => n + of[d], 0);
  if (sum(days) <= total) return minutes;
  const isLong = (d) => long.includes(+d);
  const next = { ...minutes };
  const cut = (list, least) => {
    const over = sum(days, next) - total;
    const room = list.reduce((n, d) => n + Math.max(0, next[d] - least(d)), 0);
    if (over > 0 && room > 0) for (const d of list) next[d] -= Math.max(0, next[d] - least(d)) * Math.min(1, over / room);
  };
  const others = days.filter((d) => !isLong(d));
  cut(others, () => 45);
  cut(days, (d) => (isLong(d) ? 60 : 45));
  cut(days, () => 30);
  const rounded = Object.fromEntries(days.map((d) => [d, Math.floor(next[d] / 15 + 1e-6) * 15]));
  let spare = Math.floor((total - sum(days, rounded)) / 15 + 1e-6);
  for (const d of [...days].sort((a, b) => next[b] - rounded[b] - (next[a] - rounded[a]) || isLong(b) - isLong(a)))
    if (spare > 0 && rounded[d] < minutes[d]) (rounded[d] += 15), spare--;
  return { ...minutes, ...rounded };
}

/** What the athlete should know when there is too little time to build up the runs, or "". */
export const runWarning = ({ disciplineId, sports }) =>
  sports?.run.length && Math.max(...sports.weeks.map((w) => (w.walk ? 0 : w.long))) < (NEEDED[disciplineId] ?? 0) - 1
    ? "Too few weeks to build up the runs. A later event or a shorter distance is safer."
    : "";
