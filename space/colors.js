// The colors that the screens set in code: Aero's own, and those of the space look.
import { ZONES } from "../IntervalProfileChart.jsx";
import { PHASES } from "../PlanFields.jsx";

const own = {
  zones: Object.values(ZONES).map((zone) => zone.color),
  phases: PHASES.map((phase) => phase[2]),
  easy: "#7b8493",
  /** How well the power fits the target: on it, near it, or off it. */
  lock: { none: "#94a3b8", on: "#22C55E", near: "#F59E0B", off: "#EF4444" },
  noWatts: "#475569",
  cadence: "#22d3ee",
  ready: { GREEN: "#34d399", YELLOW: "#fbbf24", RED: "#fb7185" },
};
const space = {
  zones: ["#77777a", "#1c67e3", "#609af6", "#fa8c87", "#f64137", "#c41d14", "#8f0f08"],
  phases: ["#1c67e3", "#fa8c87", "#f64137", "#b9b9bb"],
  easy: "#77777a",
  lock: { none: "#959599", on: "#ffffff", near: "#ffb224", off: "#ff6b62" },
  noWatts: "#77777a",
  cadence: undefined,
  ready: { GREEN: "#47da84", YELLOW: "#ffb224", RED: "#ff6b62" },
};

/** The current ones. Read them while a screen renders. */
export const COLORS = { ...own };

export function paint(on) {
  const look = on ? space : own;
  if (COLORS.zones === look.zones) return;
  Object.assign(COLORS, look);
  Object.values(ZONES).forEach((zone, i) => (zone.color = look.zones[i]));
  PHASES.forEach((phase, i) => (phase[2] = look.phases[i]));
}
