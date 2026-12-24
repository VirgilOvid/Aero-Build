import { useEffect } from "react";
import { useAccount } from "./account.mjs";
import { LEVEL_RULES, recountLevels } from "./planner.mjs";
import { recordings } from "./services.mjs";
import { findWorkout } from "./training.mjs";

/** A ride with its workout, and with its seconds if something was easier or missing. */
async function rideOf(log, library) {
  const workout = findWorkout(library, log.workoutId);
  const whole =
    workout && log.seconds >= workout.durationSec && (log.minIntensityPct ?? 100) === 100 && !log.ergBailoutCount;
  if (whole) return { log, workout };
  const ride = await recordings("get", log.id).catch(() => null);
  return { log, workout: workout ?? ride?.workout, samples: ride?.samples };
}

/** Levels that follow older rules are counted again, once, from every ride. Returns
 * whether that is still to be done. */
export function useLevels({ ready, logs, library, profile, setProfile }) {
  const { on, loaded } = useAccount();
  const due = ready && (!on || loaded) && logs.length > 0 && !!profile.progressionLevels && profile.levelRules !== LEVEL_RULES;
  useEffect(() => {
    if (!due) return;
    let current = true;
    (async () => {
      const rides = [];
      for (const log of [...logs].sort((a, b) => a.start - b.start)) {
        if (!current) return;
        rides.push(await rideOf(log, library));
      }
      if (current) setProfile((prev) => ({ ...prev, ...recountLevels(prev, rides) }));
    })();
    // A new ride or a larger library starts over.
    return () => {
      current = false;
    };
  }, [due, logs, library]);
  return due;
}
