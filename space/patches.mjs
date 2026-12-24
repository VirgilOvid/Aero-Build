// The eight patches, and when the rider earned them.

const HUNDRED = 100 * 3600;

/** `logs` are all rides, also those from before the game. */
export function patches(book, logs) {
  const rides = [...logs].sort((a, b) => a.start - b.start);
  const end = (log) => log && log.start + log.seconds * 1000;
  const stop = (id) => book["stop-" + id]?.at;
  let seconds = 0;
  const hundredth = rides.find((log) => (seconds += log.seconds) >= HUNDRED);
  const easy = Object.values(book)
    .filter((entry) => entry.easy)
    .map((entry) => entry.at)
    .sort((a, b) => a - b)[0];
  return [
    { id: "launch", name: "First launch", how: "Finish the first ride", at: end(rides[0]) },
    { id: "ramp", name: "Ramp test", how: "Do a ramp test", at: end(rides.find((log) => log.rampCalculatedFtp > 0)) },
    { id: "moon", name: "Moon flyby", how: "Reach the Moon", at: stop("moon") },
    { id: "rest", name: "Rest week", how: "Finish an easy week as planned", at: easy },
    { id: "mars", name: "Mars arrival", how: "Reach Mars", at: stop("mars") },
    {
      id: "hours",
      name: "100 hours",
      how: "Ride for 100 hours",
      at: end(hundredth),
      so: Math.floor(seconds / 3600) + " so far",
    },
    { id: "saturn", name: "Ringed giant", how: "Reach Saturn", at: stop("saturn") },
    { id: "centauri", name: "Alpha Centauri", how: "Finish the trip", at: stop("centauri") },
  ].map((patch) => ({ ...patch, at: patch.at || null }));
}
