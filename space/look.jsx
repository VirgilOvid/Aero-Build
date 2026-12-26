// Aero's logo and icons, and the steps of a setup. The rest of the look is in look.css,
// desk.css and colors.js.
import React from "react";

const icon = (paths) =>
  function Icon({ size = 22, strokeWidth = 2 }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} aria-hidden="true">
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    );
  };
/** The same as public/assets/aero.svg, but with the square corners of the rest. */
export const Logo = ({ size = 27 }) => (
  <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <path fill="#0b3d91" d="M0 0h32v32H0z" />
    <path fill="#fff" d="M16 4 27 27h-5.6L16 14.6 10.6 27H5z" />
    <path fill="#f64137" d="M16 18.4 19.8 27h-7.6z" />
  </svg>
);
export const TodayIcon = icon([
  "M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0",
  "M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
]);
export const LibraryIcon = icon(["M4 4v16M9 4v16M14 4v16M18 5l3 15"]);
export const CalendarIcon = icon(["M3 5h18v16H3zM3 10h18M8 2v5M16 2v5"]);
export const PlanIcon = icon(["M3 20h4v-5h5v-5h5V5h4"]);
export const ProgressIcon = icon(["M3 17l6-6 4 4 8-9", "M15 6h6v6"]);
export const ShipIcon = icon([
  "M12 2c4 4 5 8 5 13H7c0-5 1-9 5-13z",
  "M7 12l-4 5v3l4-2M17 12l4 5v3l-4-2M10 19v3M14 19v3",
]);

/** "Step 3 of 4", also as a row of bars. */
export function Steps({ head }) {
  const [, step, all] = /(\d+) of (\d+)/.exec(head) ?? [];
  if (!step) return null;
  return (
    <div className="steps" aria-hidden="true">
      {Array.from({ length: all }, (_, i) => (
        <i key={i} className={i + 1 < step ? "done" : i + 1 == step ? "now" : ""} />
      ))}
    </div>
  );
}
