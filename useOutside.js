// Rides from Intervals.icu or COROS that are a ride of the plan (outside.mjs). They are saved like
// rides in Aero, so the calendar, the levels and the game know them too.
import { useEffect, useRef, useState } from "react";
import { useAccount } from "./account.mjs";
import { levelsLost } from "./levels.mjs";
import { asPlanned, candidates, LOOK_BACK, outsideId } from "./outside.mjs";
import { own } from "./own.mjs";
import { evaluatePostRideAdaptation, recountLevels } from "./planner.mjs";
import { setting } from "./saved.mjs";
import { api, recordings } from "./services.mjs";
import { dayKey } from "./training.mjs";

/** Which workout each ride was compared with. Only here, as it only saves time. */
const KEY = "aero:compared";
function compared() {
  try {
    return JSON.parse(own.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}
function note(id, workoutId) {
  try {
    const known = Object.entries({ ...compared(), [id]: workoutId }).slice(-300);
    own.setItem(KEY, JSON.stringify(Object.fromEntries(known)));
  } catch {} // Then it's compared again
}

/** The rides that the rider took off the plan. In the profile, so that the rider's other
 * devices leave them out too. */
const off = (profile) => (profile.notPlanned ?? "").split(" ").filter(Boolean);

/** `onRides` gets the logs of new rides, with a line about them, and `samplesOf` finds the seconds
 * of one that this device has itself. */
export function useOutside({ ready, apiKey, samplesOf, activities, logs, plans, find, rideDays, today, setProfile, onRides, onForget, onError }) {
  const { on, loaded } = useAccount();
  const [busy, setBusy] = useState(false);
  const latest = useRef();
  latest.current = { logs, rideDays, onRides };
  // The search can start over while a ride is saved. It must not count twice.
  const brought = useRef(new Set());
  // It also starts over whenever the list loads. A request that runs then goes on.
  const asked = useRef(new Map());
  // Rides from the rider's other devices come first.
  const go = ready && (!on || loaded);

  function streamsOf(id) {
    const key = apiKey + " " + id;
    if (!asked.current.has(key))
      asked.current.set(
        key,
        api("streams", { key: apiKey, id })
          .catch((e) => {
            if (/HTTP 404/.test(e.message)) return {}; // Without a recording
            throw e;
          })
          .finally(() => asked.current.delete(key)),
      );
    return asked.current.get(key);
  }
  async function compare(activity, workout) {
    const samples = samplesOf(activity);
    if (samples) {
      const streams=Object.fromEntries(["time","watts","heartrate","cadence"].map((k,i)=>[k,samples.map(s=>s[i])]))
      return asPlanned(activity,streams,workout,setting("profile").ftp)
    }
    return asPlanned(activity, await streamsOf(activity.id), workout, setting("profile").ftp);
  }
  /** Saves a ride. Returns what changed. */
  async function bring({ log, samples }, workout) {
    brought.current.add(log.id);
    const profile = setting("profile");
    let change = null;
    if (log.level != null && log.avgWatts != null) {
      const lost = levelsLost(latest.current.rideDays, profile.levelsDay, log.dateLabel);
      change = evaluatePostRideAdaptation(log, workout, profile, samples, lost, log.level);
      log.uncorroboratedHard = change.uncorroboratedHard;
    }
    await recordings("put", log.id, { samples, workout, log });
    if (change)
      setProfile((prev) => ({
        ...prev,
        progressionLevels: change.updatedLevels,
        levelsFtp: prev.ftp,
        levelsDay: [prev.levelsDay ?? "", log.dateLabel].sort().at(-1),
      }));
    return { log, note: change?.levelDelta ? change.summary : "" };
  }

  useEffect(() => {
    if (!go || !activities.length) return;
    const request = new AbortController();
    (async () => {
      const news = [];
      const rides = candidates({
        activities, plans, find, today,
        logs: latest.current.logs,
        from: dayKey(-LOOK_BACK),
        compared: compared(),
        off: off(setting("profile")),
      });
      for (const [workout, activity] of rides) {
        if (news.some(({ log }) => log.dateLabel === activity.day) || brought.current.has(outsideId(activity))) continue;
        // Without an answer, it's compared again the next time.
        const ride = await compare(activity, workout).catch(() => undefined);
        if (request.signal.aborted || brought.current.has(outsideId(activity))) break;
        if (ride === undefined) continue;
        if (ride?.done) news.push(await bring(ride, workout));
        note(outsideId(activity), workout.id);
      }
      if (news.length) latest.current.onRides(news);
    })().catch((e) => console.error(e));
    return () => request.abort();
  }, [go, activities, plans, find, today]);

  return {
    busy,
    /** Whether a ride still has to be compared with the plan. */
    waits: (activity) =>
      activities.some(({ id }) => id === activity.id) &&
      candidates({ activities: [activity], logs, plans, find, today, from: dayKey(-LOOK_BACK), compared: compared(), off: off(setting("profile")) }).length > 0,
    /** The places of an activity, for its map. */
    track: (id, signal) => api("track", { key: apiKey, id }, signal),
    /** The rider says that a ride is the planned one. */
    async count(activity, workout) {
      setBusy(true);
      try {
        const ride = await compare(activity, workout);
        if (!ride) throw Error("This ride has no details");
        note(outsideId(activity), workout.id);
        latest.current.onRides([await bring(ride, workout)]);
      } catch (e) {
        onError(e.message);
      } finally {
        setBusy(false);
      }
    },
    /** And that it isn't. The levels are counted again without it (useLevels.js). */
    async forget(log) {
      await recordings("delete", log.id);
      const others = latest.current.logs.length > 1;
      onForget(log);
      setProfile((prev) => ({
        ...prev,
        notPlanned: [...off(prev), log.id].slice(-40).join(" "),
        ...(others ? { levelRules: undefined } : recountLevels(prev, [])),
      }));
    },
  };
}
