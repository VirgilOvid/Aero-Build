import { libraryId } from "./search.mjs";

// The position before the first numerical tick is Off. An empty range has no
// lower or upper bound, even if a manual range was applied previously.
export const sliders = {
  minutes: {
    label: "Duration",
    unit: "min",
    first: 15,
    last: 180,
    step: 15,
    limit: 720,
    precision: 1,
    color: "#34d399",
  },
  // How hard a workout is within its zone, as every card shows it.
  level: {
    label: "Level",
    unit: "Level",
    first: 1,
    last: 10,
    step: 1,
    limit: 10,
    precision: 0.1,
    color: "#22d3ee",
  },
  tss: {
    label: "Training stress",
    unit: "TSS",
    first: 20,
    last: 250,
    step: 5,
    limit: 19200,
    precision: 1,
    color: "#fb923c",
  },
};
export const offPosition = (id) =>
  +(sliders[id].first - sliders[id].step).toFixed(2);
// A duration also accepts rides up to one step shorter or longer. The search
// lists the exact length first. The end positions are open: ≤ 15 min and ≥ 3 h.
// A level works the same way, one level up and down.
export function atPosition(id, value) {
  const { first, last, step } = sliders[id];
  if (value < first) return {};
  if (id === "level") return { target: value, min: value - step, max: value + step };
  if (id !== "minutes") return { max: value };
  if (value <= first) return { target: value, max: value };
  if (value >= last) return { target: value, min: value };
  return { target: value, min: value - step, max: value + step };
}
export function sliderPosition(id, range = {}) {
  const value = range.target ?? range.max ?? range.min;
  if (value == null) return offPosition(id);
  const { first, last, step } = sliders[id];
  const nearest = first + step * Math.round((value - first) / step);
  return +Math.max(first, Math.min(last, nearest)).toFixed(2);
}
/** What the Library lists. It has some workouts more than once, from several sources: the
 * first one shows, and every favorite. */
export function listed(rows, { favorites, onlyFavorites, ranges, copyOf }) {
  const seen = new Set();
  return rows.filter((w) => {
    if (!withinRanges(w, ranges)) return false;
    if (favorites.includes(libraryId(w.id))) return true;
    if (onlyFavorites || seen.has(copyOf(w))) return false;
    seen.add(copyOf(w));
    return true;
  });
}
export function withinRanges(w, ranges) {
  for (const id in ranges) {
    const { min, max } = ranges[id];
    const value =
      id === "minutes"
        ? w.durationSec != null
          ? w.durationSec / 60
          : w.durationMin
        : w[id];
    if ((min != null && value < min) || (max != null && value > max))
      return false;
  }
  return true;
}
export function rangeText(id, { min, max, target } = {}) {
  if (target != null && min != null && max != null)
    return target + " ± " + sliders[id].step + (id === "minutes" ? " min" : "");
  if (min == null && max == null) return "Off";
  if (id === "minutes" && min === 180 && max == null) return "≥ 3 h";
  const fmt = String;
  const suffix = id === "minutes" ? " min" : "";
  return (
    (min != null && max != null
      ? min === max
        ? fmt(min)
        : fmt(min) + "–" + fmt(max)
      : min != null
        ? "≥ " + fmt(min)
        : "≤ " + fmt(max)) + suffix
  );
}
