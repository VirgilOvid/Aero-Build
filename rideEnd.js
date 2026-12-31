import { useEffect, useReducer, useRef } from "react";

/** When a ride ends, in ms, with `left` seconds to go. `last` is the answer from before. A
 * ride counts its seconds a little early or late, so that one stays until it's 3 s off.
 * Otherwise the minute on the screen could change back and forth. */
export function endOf(left, last, now = Date.now()) {
  const end = now + left * 1000;
  return Math.abs(end - last) < 3000 ? last : end;
}

/** The time of day when the ride ends. It moves on while the ride is paused. */
export function useRideEnd(left) {
  const [, again] = useReducer((n) => n + 1, 0);
  const last = useRef(0);
  useEffect(() => {
    const timer = setInterval(again, 5000);
    return () => clearInterval(timer);
  }, []);
  last.current = endOf(left, last.current);
  return new Date(last.current).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
