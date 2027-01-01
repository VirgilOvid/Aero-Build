// Why a ride went wrong: the question at its end, and the answer in the ride history.
import { FINE, toExplain } from "./levels.mjs";

const causes = [
  ["too_hard", "Too hard"],
  ["time", "Short on time"],
  ["hardware", "Equipment"],
  ["nutrition", "Fueling"],
  ["sleep", "Sleep"],
  ["illness", "Illness"],
];
/** What the end of a ride asks. "Too hard" is a choice only if the ride did not go as planned. */
export function causeQuestion(ride) {
  const short = ride.workout.isTrainerTest
    ? ""
    : toExplain({ ...ride, seconds: ride.elapsedSec }, ride.workout, ride.samples);
  if (!short) return { label: "Anything wrong?", options: causes.filter(([id]) => id !== "too_hard") };
  return {
    label: short === "early" ? "Why cut short?" : "Why did you struggle?",
    options: [...causes, [FINE, "I didn’t struggle", 3]],
  };
}
/** For the ride history. Empty when the rider gave no reason. */
export const causeText = (log) =>
  log.failureCauseCode === "too_hard"
    ? "Too hard"
    : causes.find(([id]) => id === log.failureCauseCode)?.[1] || "";
