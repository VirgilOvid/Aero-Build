// Free ride explicitly supports recording without watts. Control modes still require power.
export function requiredMetric(route) {
  return route.mode === "free" && ["rpm", "kph"].includes(route.watts)
    ? route.watts
    : "watts";
}

export const signals = {
  watts: "Power",
  rpm: "Cadence",
  both: "Power and cadence",
  kph: "Wheel speed",
};
/** `sources` are those that have readings. Without the chosen one, a ride would never start. */
export function motionSignal(route, choice, sources) {
  const metric = requiredMetric(route);
  if (metric !== "watts") return metric;
  const missing = sources && (choice === "both" ? !sources.rpm : !sources[choice]);
  return missing ? "watts" : choice || "watts";
}

const LEAST = { watts: 5, rpm: 10, kph: 2 };
const FRESH = 2200;
/** The readings of a rider who pedals can be low or late for a moment. Less than this is no stop. */
export const GAP = 2500;

/** Whether the rider pedals now. A wheel can coast, so its speed only counts without power. */
export const pedaling = (state) =>
  ["rpm", requiredMetric(state.route)].some((key) => state.ageMs?.[key] < FRESH && state[key] >= LEAST[key]);

/** A key that was hit by accident shouldn't pause a rider who pedals. It takes another press,
 * after the first one was seen. `asked` is the time of the first. */
export const AGAIN = 4000;
export const pressedAgain = (asked, now) => now - asked >= 400 && now - asked < AGAIN;

// Count only fresh observations on the same route. Never advance from a timer
// alone, or let a stale value survive a gap in status polling. A short gap in
// the readings doesn't start the count over, and never ends it.
export function observeMotion(last, state, signal, seconds, now) {
  const metrics = signal === "both" ? ["rpm", "watts"] : [signal];
  const required = new Set([...metrics, requiredMetric(state.route)]);
  if (state.owner || state.releaseUnconfirmed || state.connecting?.length)
    return null;
  const riding =
    [...required].every((k) => state.sources[k] && state.ageMs?.[k] < FRESH) &&
    metrics.every((k) => state[k] >= LEAST[k]);
  const id = JSON.stringify([
    signal,
    seconds,
    state.route,
    ...Array.from(required, (k) => [
      state.sources[k],
      state.wanted?.[state.sources[k]],
    ]),
  ]);
  const same = last?.id === id && now >= last.now && now - last.now < FRESH;
  if (!riding) return same && now - last.seen < GAP ? { ...last, now } : null;
  const since = same ? last.since : now;
  return {
    ...{ id, since, now, seen: now },
    remaining: Math.max(0, Math.ceil(seconds - (now - since) / 1000)),
  };
}
