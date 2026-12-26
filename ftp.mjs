// Keeps the FTP right between ramp tests. The levels say how hard a ride is for its FTP,
// so rides that shouldn't be possible at an FTP say that it is too low, and rides that
// stay too hard, although the plan follows the rider, say that it is too high.
import { feltEasy, PROGRESS } from "./levels.mjs";
import { addDaysStr, defaultProgressionLevels } from "./planner.mjs";

/** From this level on, hardly anyone can finish a ride at a right FTP: threshold level 7 is
 * about 45 minutes at FTP in long intervals. Riders with more experience last longer. */
const STRONG = { beginner: 6, intermediate: 7, experienced: 8 };
/** How much harder a ride could have been that felt easy. */
const SPARE = 1.5;
const STEP = 0.04;
const DAYS = 28;

const tooHard = (l) => !!l.uncorroboratedHard;
/** The last hard rides with the FTP of today, newest first. */
const hardRides = (logs, { ftp }, today, after = "") =>
  logs
    .filter((l) => PROGRESS[l.kind] && l.ftp === ftp && l.dateLabel <= today)
    .filter((l) => l.dateLabel > addDaysStr(today, -DAYS) && l.dateLabel > after)
    .sort((a, b) => b.start - a.start)
    .slice(0, 5);

/** A better FTP that the last hard rides show, or null: { ftp, up }. Rides from before the
 * rider kept their FTP don't count. */
export function ftpAdvice({ logs, profile, levels, today }) {
  const rides = hardRides(logs, profile, today, profile.ftpKept);
  const [latest] = rides;
  if (!latest) return null;
  const strong = STRONG[profile.experience] ?? STRONG.intermediate;
  const tooStrong = (l) => !tooHard(l) && l.level + (feltEasy(l) ? SPARE : 0) >= strong;
  const up = tooStrong(latest) && rides.filter(tooStrong).length >= 2;
  // A rider whose level is still well above the usual one needs an easier plan instead.
  const usual = defaultProgressionLevels(profile.ftp, profile.weightKg, profile.experience)[latest.kind];
  const down = tooHard(latest) && rides.filter(tooHard).length >= 3 && levels[latest.kind] <= usual + 0.5;
  if (!up && !down) return null;
  const ftp = Math.max(50, Math.min(600, Math.round(profile.ftp * (up ? 1 + STEP : 1 - STEP))));
  return ftp === profile.ftp ? null : { ftp, up };
}

export const ftpReason = ({ up }) => (up ? "Recent rides were strong" : "Hard rides have been too hard");

/** Why a ramp test is probably wrong, or "". Far below the rider's FTP it probably ended
 * early ("early"). And riders who do their hard rides don't have a lower FTP ("rides"). */
export function doubtTest({ calculatedFtp: found }, logs, profile, today) {
  if (!profile.saved || found >= profile.ftp * 0.97) return "";
  if (found < profile.ftp * 0.9) return "early";
  const rides = hardRides(logs, profile, today);
  return rides.length >= 3 && rides.filter(tooHard).length <= 1 ? "rides" : "";
}
export const doubtReason = { early: "Much lower than the current FTP", rides: "Recent rides fit the current FTP" };

/** The FTP as a part of the best minute of a ramp test is different for each rider. After
 * a test that was wrong, the next one knows better, but goes only half of the way, as a
 * test is never exact. */
export const learnRatio = ({ ftpToMapRatio: ratio = 0.75 }, ftp, best) =>
  +((ratio + Math.max(0.68, Math.min(0.8, ftp / best))) / 2).toFixed(3);
/** The same when the rides soon after a test show another FTP. */
export function rampRatio(logs, profile, ftp, today) {
  const test = logs
    .filter((l) => l.rampMapWatts > 0 && l.dateLabel >= addDaysStr(today, -42))
    .sort((a, b) => b.start - a.start)[0];
  return test?.rampCalculatedFtp === profile.ftp ? learnRatio(profile, ftp, test.rampMapWatts) : (profile.ftpToMapRatio ?? 0.75);
}
