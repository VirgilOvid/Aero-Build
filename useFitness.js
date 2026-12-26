// The fitness of each day on Intervals.icu, for Progress.
import { useEffect, useState } from "react";
import { api } from "./services.mjs";

let kept = {};

/** undefined while it loads, and null without a connection. */
export function useFitness(key, from, today) {
  const wanted = key && from ? [key, from, today].join() : "";
  const [found, setFound] = useState(kept);
  useEffect(() => {
    if (!wanted || kept.wanted === wanted) return;
    const stop = new AbortController();
    api("wellness", { key, from, day: today }, stop.signal)
      .then(({ past, ...now }) => [...(past ?? []), { ...now, day: today }])
      .catch(() => null)
      .then((days) => {
        if (stop.signal.aborted) return;
        if (days) kept = { wanted, days };
        setFound({ wanted, days });
      });
    return () => stop.abort();
  }, [wanted]);
  if (!wanted) return null;
  return [kept, found].find((one) => one.wanted === wanted)?.days;
}
