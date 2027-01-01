// How much to run, swim and ride in a plan with more than rides, and on which days.
// All sports share the week. The planner asks here before it makes the rides, and
// sports.mjs makes the runs and swims of what this gives them. The rules and where they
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
/** The plans for a run (docs/running.md), for new, regular and experienced runners: the runs and
 * the hard ones in a week, the biggest week and the longest run. `from` is the running a week
 * that makes a regular and an experienced runner, `taper` the part of it in the last weeks,
 * `needed` the long run that the race needs, `weeks` the usual length, and `second` the part of
 * the long run that a medium-long one beside it has. */
const RUNNING = {
  run_5k: { from: [90, 180], runs: [3, 4, 5], hard: [1, 1, 2], run: [120, 180, 315], long: [45, 65, 85], taper: [0.6], needed: 0, weeks: 10 },
  run_10k: { from: [110, 195], runs: [3, 4, 5], hard: [1, 1, 2], run: [150, 225, 340], long: [60, 80, 100], taper: [0.6], needed: 45, weeks: 10, second: 0.7 },
  run_half: { from: [140, 205], runs: [4, 5, 5], hard: [1, 1, 2], run: [215, 270, 375], long: [95, 110, 120], taper: [0.75, 0.5], needed: 80, weeks: 14, second: 0.65 },
  run_marathon: { from: [190, 240], runs: [4, 5, 6], hard: [1, 2, 2], run: [375, 400, 450], long: [160, 160, 160], taper: [0.8, 0.6, 0.4], needed: 120, weeks: 18, second: 0.6 },
};
/** What the race itself takes of its week, in minutes with the warm-up. Before a long one, all of
 * the week is beside it. */
export const RACE_DAY = { run_5k: 40, run_10k: 65, run_half: 0, run_marathon: 0 };
/** After a race: the days without a run, and the part of the biggest week in each of the easy weeks.
 * They are about a day for each mile of the race. */
export const AFTER = {
  run_5k: { off: 1, parts: [0.6] },
  run_10k: { off: 2, parts: [0.5] },
  run_half: { off: 3, parts: [0.25, 0.55] },
  run_marathon: { off: 5, parts: [0.1, 0.3, 0.5] },
};
export const isRunning = (disciplineId) => disciplineId in RUNNING;
/** What a goal is for: "ride", "run" or "tri" */
export const sportOfGoal = (disciplineId) => (isRunning(disciplineId) ? "run" : isTriathlon(disciplineId) ? "tri" : "ride");
/** The length of a plan until the runner sets another one, or undefined for other goals */
export const usualWeeks = (disciplineId) => RUNNING[disciplineId]?.weeks;
/** The most runs in a week for a runner of this `level` */
export const usualRuns = (disciplineId, level) => RUNNING[disciplineId]?.runs[level];
/** Next to a goal on the bike */
const BESIDE = { run: [90, 150, 240], long: [45, 60, 90], swim: [60, 105, 150] };
/** The long run that a goal needs. */
const NEEDED = { tri_sprint: 30, tri_olympic: 45, tri_half: 75, tri_full: 120 };
export const isTriathlon = (disciplineId) => disciplineId in MOST;

/** A run or a swim has at least this. */
export const SHORTEST = 20;
/** The first runs of somebody who doesn't run yet, and the least to start a plan for a race with */
export const FIRST = 30;
/** Next to other sports, a week and the long run grow by a tenth at most. */
const MORE = 1.1;
/** In a plan for a race, they grow evenly up to the biggest one, by at most these minutes a week,
 * or by `more` for a regular runner who wants more than usual. */
const STEP = { run: 30, more: 45, long: 10 };
/** For short runs a tenth is less than anybody could notice. */
export const longerRun = (minutes) => Math.max(minutes * MORE, minutes + 3);
const inFives = (minutes) => Math.floor(minutes / 5 + 1e-6) * 5;
/** Steps of five minutes, but not if a short run couldn't grow by a tenth then. */
export const inSteps = (minutes) => (minutes < 50 ? Math.floor(minutes + 1e-6) : inFives(minutes));
/** The long run is at most half of a week's running, and less of it in a plan for a race with
 * many runs. The other runs are shorter. */
const longShare = (runs, race) => (runs < 2 ? 1 : ((race && { 5: 0.4, 6: 0.35 }[runs]) ?? 0.5));
/** Nobody runs for more than three hours, or 2 h 40 before a race. */
const LONGEST = 180;
const LONGEST_RACE = 160;
/** With this much running a week, an experienced runner can have a sixth run. */
const MANY = 330;
/** The longest ride of a runner */
export const CROSS = { most: 90 };
export const EASY_MOST = 75;
/** What a runner can ask for in a plan for a race, in minutes a week. With more than is usual for
 * the level (RUNNING), there are more runs, so that they have `each` on average. The easy ones can
 * have `easy`, and the long run a quarter of the week, up to `long`. */
export const ASKED = { most: 600, each: 75, easy: 90, long: 150 };
/** An easy week has a shorter long run, and the bike gets the time. Short ones stay. */
const calmer = (long) => Math.min(long, Math.max(40, long * 0.75));
const TAPER = [0.65, 0.5];
/** The weeks of taper for a race, at most a quarter of the plan. `lastDays` are those before
 * the race in its week, or 0 without one. */
export const taperWeeks = (disciplineId, weeks, lastDays) =>
  Math.min(RUNNING[disciplineId].taper.length, Math.max(1, Math.floor(weeks / 4))) + (lastDays > 0 && lastDays < 4 ? 1 : 0);

/** New, regular or experienced: 0, 1 or 2, from the minutes of running a week. */
export function runLevel({ minutes = 0 } = {}, disciplineId) {
  const [regular, experienced] = RUNNING[disciplineId]?.from ?? [90, 210];
  return minutes >= experienced ? 2 : minutes >= regular ? 1 : 0;
}
/** The level of a runner for another race, by the minutes a week that the level needs. */
export const levelFor = (level, race, other) => runLevel({ minutes: level ? RUNNING[race].from[level - 1] : 0 }, other);
const levelOf = (experience) => Math.max(0, EXPERIENCE.indexOf(experience ?? "intermediate"));

/** The most minutes a week for a run or swim plan of this goal. Who does more now keeps it. */
export function mostFor(sport, { disciplineId, experience, runLevel: level }, now) {
  const most = (MOST[disciplineId] ?? RUNNING[disciplineId])?.[sport] ?? BESIDE[sport];
  return Math.max(most[sport === "run" ? (level ?? runLevel(now, disciplineId)) : levelOf(experience)], Math.floor((now?.minutes ?? 0) / 15) * 15);
}

/** The biggest week in a plan for a race, and if that is more than is usual for the level. */
function wantedRun({ disciplineId, runHours, runLevel: level }, now) {
  const usual = mostFor("run", { disciplineId, runLevel: level }, now);
  const minutes = runHours ? Math.min(runHours * 60, Math.max(ASKED.most, usual)) : usual;
  return { minutes, more: minutes > RUNNING[disciplineId].run[level] };
}

/** The longest run of a week with more than usual */
const longAsked = (race, level, minutes) => Math.max(race.long[level], Math.min(ASKED.long, minutes / 4));

const near = (a, b) => [1, 6].includes((a - b + 7) % 7);
const after = (a, b) => (a - b + 7) % 7 === 1;
const weekend = (d) => [0, 6].includes(d);

/** The day for a medium-long run beside the long one, or null: the one after it or before it,
 * and at the weekend if there's a choice. It isn't a day for a hard run, and it needs a week
 * with at least four runs. */
function secondDay(days, long, hard) {
  if (long === null || days.length < 4) return null;
  const beside = [(long + 1) % 7, (long + 6) % 7].filter((d) => days.includes(d) && !hard.includes(d));
  return beside.find(weekend) ?? beside[0] ?? null;
}

/** How many days in a row are big ones: a hard workout, the long ride or the long run. */
function inARow(big) {
  let [row, most] = [0, 0];
  for (let d = 0; d < 14; d++) most = Math.max(most, (row = big.includes(d % 7) ? row + 1 : 0));
  return Math.min(7, most);
}

/** The weekdays for the long run and the hard ones (0=Sun), next to the hard and the long
 * rides of a normal week. `long` is null and `hard` has less than `wantHard` of them if there
 * is no good day. `longOn` is the runner's day for the long run, and `cost` tells how well
 * they fit. With `pair`, a medium-long run can be beside the long one, on the day `second`. */
export function runDaysFor(days, { hard = [], long = [], wantHard = 1, level = 1, longOn = null, pair = 0 }) {
  const free = days.filter((d) => !long.includes(d));
  let best = { long: null, hard: [], second: null, cost: free.length ? Infinity : 0 };
  // A new runner has the long run on fresh legs.
  const longCost = (d) =>
    (hard.includes(d) ? 6 : 0) + (hard.some((h) => near(h, d)) ? 1.5 : 0) +
    (long.some((l) => after(d, l)) ? (level ? 1 : 3) : 0) + (long.some((l) => after(l, d)) ? 1.5 : 0) - (d === longOn ? 20 : weekend(d) ? 1.5 : 0);
  // One hard workout a day, and a day between two of them for the legs.
  const hardCost = (d, longRun) =>
    hard.some((h) => h === d || near(d, h)) ? Infinity : (long.some((l) => near(d, l)) ? 1 : 0) + (near(d, longRun) ? 1.5 : 0);
  const pairs = free.flatMap((a, i) => free.slice(i + 1).filter((b) => !near(a, b)).map((b) => [a, b]));
  const sets = [[], ...free.map((d) => [d]), ...pairs].filter((some) => some.length <= wantHard);
  for (const a of free)
    for (const some of sets) {
      if (some.includes(a)) continue;
      const row = inARow([...hard, ...long, a, ...some]);
      const second = pair ? secondDay(days, a, some) : null;
      // Two long days together, the longer one first, with a free day after them or at least no
      // hard one. This decides only between days that are as good otherwise, and not for new
      // runners.
      const first = second !== null && after(second, a);
      const next = ((first ? second : a) + 1) % 7;
      const two = second === null || !level ? 0 : (first ? 0 : 0.25) + (days.includes(next) ? 0.5 : 0) + (some.includes(next) ? 1 : 0) - 0.75;
      const cost = longCost(a) + some.reduce((n, d) => n + hardCost(d, a), 0) + 6 * (wantHard - some.length) + 6 * Math.max(0, row - 2) + two;
      if (cost < best.cost) best = { long: a, hard: some, second, cost };
    }
  // In the order after the long run
  return { ...best, hard: [...best.hard].sort((a, b) => ((a - best.long + 7) % 7) - ((b - best.long + 7) % 7)) };
}

/** Which of the chosen days get what. One day of the week stays free, whatever was chosen.
 * New runners run three times a week and never on two days in a row, regular ones four times
 * and experienced ones five times.
 * A plan for a race has its own number of runs, and more for `runHours` above the usual ones, up
 * to six. Its rides are on all the days that the runner chose, also with a run or without a free
 * day. `pair` is the part of the long run for a medium-long one, or 0. New runners have a shorter
 * one. `needs` is the number of runs for more time than usual, or 0. */
export function sportDays({ rideDays, long, runDays = [], swimDays = [], disciplineId, experience, mastersMode, now = {}, level = runLevel(now.run, disciplineId), longOn, runHours }) {
  const race = RUNNING[disciplineId];
  const wanted = race && wantedRun({ disciplineId, runHours, runLevel: level }, now.run);
  const mostRuns = race ? Math.min(6, Math.max(race.runs[level] + (now.run?.minutes >= MANY), wanted.more ? Math.ceil(wanted.minutes / ASKED.each) : 0)) : 3 + level;
  // Most runs are easy, so two hard ones need four.
  const hardOf = (runs) => (race ? Math.min(race.hard[level], mastersMode || runs < 4 ? 1 : 2, Math.max(0, runs - 2)) : 0);
  const apart = !level && !race;
  const all = [1, 5, 3, 4, 2, 0, 6]; // The first ones are the best free days.
  const lost = (d) =>
    (long.includes(d) ? 20 : rideDays.includes(d) ? 3 : 0) +
    (runDays.includes(d) ? (runDays.length > (race ? mostRuns : 2) ? 2 : 6) : 0) +
    (swimDays.includes(d) ? (swimDays.length > 1 ? 1 : 6) : 0);
  const taken = race ? runDays : all.filter((d) => lost(d) > 0);
  const free = taken.length > 6 ? all.reduce((a, b) => (lost(b) < lost(a) ? b : a)) : null;
  const without = (days) => days.filter((d) => d !== free);

  const open = without(runDays);
  let run = [];
  let best = -Infinity;
  for (let set = 0; set < 128; set++) {
    const some = open.filter((d) => (set >> d) & 1);
    if (some.length > mostRuns || (apart && some.some((a) => some.some((b) => near(a, b))))) continue;
    const { cost } = runDaysFor(some, { long, wantHard: hardOf(some.length), level, longOn, pair: race?.second });
    // Runs in a row, and one after the long ride of a new runner, are the first to go.
    const score = some.length * 20 - (some.length ? cost : 0) - some.filter((a) => some.some((b) => after(a, b))).length -
      (level ? 0 : some.filter((d) => long.includes(d)).length * 5);
    if (score > best) [best, run] = [score, some];
  }
  const swim = race ? swimDays : without(swimDays);
  const hardest = mastersMode || experience === "beginner" ? 2 : 3;
  // A new runner is only hard on the bike, and so is somebody with a goal on the bike. A plan
  // for a race has nothing hard on the bike.
  if (race) {
    const other = rideDays.includes(free) || swim.includes(free);
    const needs = wanted.more ? 1 + Math.ceil((wanted.minutes - longAsked(race, level, wanted.minutes)) / ASKED.easy) : 0;
    return { level, free: other ? null : free, ride: rideDays, run, bricks: 0, swim, wantHard: hardOf(run.length), hardSwim: false, hardRides: 0, pair: (race.second ?? 0) * (level ? 1 : 0.8), needs, easyMost: wanted.more ? ASKED.easy : EASY_MOST };
  }
  const hardRun = isTriathlon(disciplineId) && level > 0 && run.length > 1;
  const hardSwim = isTriathlon(disciplineId) && hardest > 2 && swim.length > 1;
  const bricks = run.filter((d) => long.includes(d)).length; // Short runs after the long ride
  return { level, free, ride: without(rideDays), run, bricks, swim, wantHard: +hardRun, hardSwim, hardRides: hardest - hardRun - hardSwim };
}

/** From `start` to `most` until the last week of training: by a tenth a week at most, or
 * evenly by at most `step` minutes. */
function climb(weeks, current, start, most, step) {
  const times = weeks.filter((w, i) => i >= current && w.weekRole === "Build").length - 1;
  const rate = !step && times > 0 && start < most ? Math.min(MORE, (most / start) ** (1 / times)) : 1;
  const more = step && times > 0 ? Math.min(step, Math.max(0, most - start) / times) : 0;
  let value = Math.min(start, most);
  let begun = false;
  return weeks.map(({ weekRole }, i) => {
    if (i >= current && weekRole === "Build") {
      if (begun) value = Math.min(most, value * rate + more);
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
  const race = RUNNING[disciplineId];
  const { level } = days;
  const goesOn = current > 0;
  const ran = { minutes: 0, longest: 0, ...now.run };
  const firstWeek = FIRST * days.run.length;
  const nowRun =
    race || ran.longest < SHORTEST
      ? { minutes: Math.max(ran.minutes, firstWeek), most: Math.max(ran.most ?? ran.minutes, firstWeek), longest: Math.max(ran.longest, FIRST) }
      : ran;
  const taper = race?.taper ?? TAPER;
  const taperOf = (i) => taper.at(i - weeks.length) ?? taper[0];

  // Runs
  const least = days.run.length * SHORTEST;
  const wanted = race ? wantedRun({ ...config, runLevel: level }, ran) : { minutes: Math.min(runHours * 60, mostFor("run", { ...config, runLevel: level }, ran)) };
  const mostLong = Math.max((goal ?? race ?? BESIDE).long[level], Math.min(race ? LONGEST_RACE : LONGEST, nowRun.longest), wanted.more ? longAsked(race, level, wanted.minutes) : 0);
  const others = Math.max(0, days.run.length - days.bricks - 1);
  const easyMost = days.easyMost ?? EASY_MOST;
  const room = (days.run.length > days.bricks ? mostLong : 0) + others * easyMost + days.bricks * 25;
  const mostRun = Math.max(least, Math.min(wanted.minutes, room));
  const first = Math.max(least, Math.min(mostRun, goesOn ? (nowRun.most ?? nowRun.minutes) : nowRun.minutes));
  const minutes = climb(weeks, current, first, mostRun, race && (wanted.more && level ? STEP.more : STEP.run));
  // The longest one is about three weeks before a long event, not two.
  const lastBuild = ["tri_half", "tri_full"].includes(disciplineId) && weeks.at(-1).weekRole === "Taper" ? weeks.findLastIndex((w) => w.weekRole === "Build") : -1;
  let longest = Math.max(SHORTEST, nowRun.longest);
  const evenly = race && climb(weeks, current, longest, mostLong, STEP.long);
  let begun = false;
  const run = weeks.map(({ weekRole }, i) => {
    if (!days.run.length) return { run: 0, long: 0 };
    const most = Math.min(mostLong, Math.max(SHORTEST, minutes[i] * longShare(days.run.length, race)));
    if (weekRole === "Taper") return { run: Math.max(least * taperOf(i), minutes[i] * taperOf(i)), long: Math.min(most, longest) * taperOf(i) };
    if (weekRole === "Build" && i >= current) {
      longest = race ? inFives(Math.min(most, evenly[i])) : Math.min(most, begun ? longerRun(longest) : longest);
      begun = true;
    }
    const long = Math.min(most, longest);
    const calm = weekRole === "Deload" || (i === lastBuild && i > current) ? calmer(long) : long;
    // The long run of a race plan is the longest one of the week.
    const all = race ? Math.min(minutes[i], long + others * (wanted.more ? Math.min(long, easyMost) : long)) : minutes[i];
    return { run: all - long + calm, long: calm, less: long - calm };
  });

  // Swims
  const leastSwim = days.swim.length * SHORTEST;
  const mostSwim = days.swim.length ? Math.max(leastSwim, Math.min(swimHours * 60, mostFor("swim", config, now.swim))) : 0;
  const swims = climb(weeks, current, Math.max(leastSwim, Math.min(mostSwim, now.swim ? (goesOn ? (now.swim.most ?? now.swim.minutes) : now.swim.minutes) : mostSwim * 0.6)), mostSwim);
  const swim = weeks.map(({ weekRole }, i) => (weekRole === "Taper" ? swims[i] * taperOf(i) : swims[i]));

  // The bike goes along with the runs of a race plan. It takes over what the long run loses.
  if (race)
    return weeks.map((week, i) => {
      const { less = 0, ...runs } = run[i];
      return { ...runs, swim: swim[i], ride: Math.min(days.ride.length * CROSS.most, rides[i] + less) };
    });

  // All of it, with the rest for the rides. A goal on the bike has the time of its rides.
  const known = now.ride == null ? null : now.ride + ran.minutes + (now.swim?.minutes ?? 0);
  const fewest = 30 * days.ride.length;
  const mostRide = Math.max(...rides);
  const most = goal && Math.max(fewest + run[current].run + swim[current], Math.min(mostRide + mostRun + mostSwim, Math.max(goal.all[levelOf(experience)], known ?? 0)));
  const all = goal && climb(weeks, current, Math.max(fewest + run[current].run + swim[current], Math.min(most, known ?? most * 0.65)), most);
  return weeks.map((week, i) => {
    const budget = goal ? all[i] : rides[i];
    const { less, ...runs } = run[i];
    return { ...runs, swim: swim[i], ride: Math.max(fewest, Math.min(rides[i], budget - run[i].run - swim[i])) };
  });
}

/** The biggest week of a plan for a race, from those that are left (sportWeeks): in the taper, the
 * last one says how big it was. */
export const biggestWeek = (disciplineId, weeks) => Math.max(...weeks.map((w) => w.run), weeks.at(-1).run / RUNNING[disciplineId].taper.at(-1));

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

/** The rides of a runner in a week with `total` minutes for them: those on days without a run get
 * longer first, in steps of 15. */
export function longerRides(minutes, total, runDays) {
  const next = { ...minutes };
  const days = Object.keys(minutes).filter((d) => minutes[d] > 0);
  let spare = Math.floor((total - days.reduce((n, d) => n + minutes[d], 0)) / 15 + 1e-6);
  while (spare > 0) {
    const open = days.filter((d) => next[d] + 15 <= CROSS.most);
    if (!open.length) break;
    const rank = (d) => (runDays.includes(+d) ? 1000 : 0) + next[d];
    next[open.reduce((a, b) => (rank(b) < rank(a) ? b : a))] += 15;
    spare--;
  }
  return next;
}

/** What the athlete should know when there is too little time to build up the runs, or "". */
export const runWarning = ({ disciplineId, sports }) =>
  sports?.run.length && Math.max(...sports.weeks.map((w) => w.long)) < (NEEDED[disciplineId] ?? RUNNING[disciplineId]?.needed ?? 0) - 1
    ? "Too few weeks to build up the runs. A later event or a shorter distance is safer."
    : "";
