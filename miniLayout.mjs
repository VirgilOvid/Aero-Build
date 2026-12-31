// Use the mini window's own viewport. Switching layouts only changes the grid,
// never the size or position of the underlying desktop window.
export function miniLayout(width, height) {
  const ratio = width / height;
  if (width >= 940 && (ratio >= 7.2 || height < 178))
    return { mode: "strip", unit: Math.min(width / 99, height / 7.4, 23) };
  if (width >= 550 && height >= 162 && ratio >= 2.32)
    return { mode: "stack", unit: Math.min(width / 53, height / 13.5, 27) };
  if (width >= 520 && height >= 262 && ratio >= 1.22)
    return { mode: "chart", unit: Math.min(width / 39, height / 20.5, 28) };
  if (height >= 326)
    return { mode: "pip", unit: Math.min(width / 20.5, height / 32.5, 27) };
  return { mode: "compact", unit: Math.min(width / 37, height / 9.6, 20) };
}

// Four divisions. Leave three ahead of the rider, clamping at both ends.
export function miniTimeline(total, elapsed, minutes) {
  const duration = Math.max(1, total);
  const span = minutes ? Math.min(duration, 4 * 60 * minutes) : duration;
  const start = Math.max(0, Math.min(elapsed - span / 4, duration - span));
  return {
    scale: duration / span,
    offset: -100 * start / span,
    marker: Math.min(100, Math.max(0, 100 * (elapsed - start) / span)),
    divided: minutes > 0 && span === 4 * 60 * minutes,
  };
}
