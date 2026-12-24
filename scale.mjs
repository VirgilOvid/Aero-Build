// The scale of a planned workout's chart, in watts and minutes. PowerChart.jsx draws it.

/** The watts at the top. It's the same for all workouts of a rider, except for sprints, so
 * that the FTP line stays at one height and two workouts compare at a glance. */
export function topWatts(intervals, ftp, scale = 100) {
  const peak = Math.max(0, ...intervals.filter((b) => !b.free).map((b) => b.pctFtp)) * (scale / 100);
  return Math.round((ftp * Math.max(150, peak * 1.06)) / 100);
}

/** Round numbers up to `top`, not closer than `gap` in a chart of `size`. The last one
 * leaves half a gap, so that its label isn't cut off. */
function round(steps, top, size, gap) {
  const step = steps.find((n) => (n / top) * size >= gap) ?? steps.at(-1);
  const end = top - (top * gap) / (2 * size);
  return Array.from({ length: Math.max(0, Math.floor(end / step)) }, (_, i) => (i + 1) * step);
}
/** Few enough to stay quiet on a large chart. */
export const wattSteps = (top, height) => round([50, 100, 200, 250, 500, 1000], top, height, Math.max(18, height / 6));
export const minuteSteps = (minutes, width) => round([1, 2, 5, 10, 15, 20, 30, 60, 120], minutes, width, Math.max(58, width / 10));
