// The seven chart bands. Tempo and sweet spot share a color but are separate prescriptions.
export const ZONE_TOPS = [54, 75, 94, 105, 120, 150];
export function zone(pct) {
  if (pct < 55) return 1;
  if (pct < 95 && pct > 75) return 3;
  return ZONE_TOPS.findIndex((top) => pct <= top) + 1 || 7;
}
export const PULSE_TOPS = [60, 70, 80, 90];

// Normalized power estimate from a 1 Hz series. Skip duplicate full windows on flat steps.
export function rawStats(steps, ftp) {
  const window = new Float64Array(30);
  let n = 0,
    at = 0,
    sum = 0,
    total = 0,
    fourth = 0;
  for (const [seconds, power] of steps) {
    total += seconds * power;
    const edge = Math.min(seconds, 30);
    for (let j = 0; j < edge; j++) {
      sum += power - window[at];
      window[at] = power;
      if (++at === 30) at = 0;
      // Not `** 4`: it takes ten times as long, and the library has six million seconds.
      const square = (sum / 30) * (sum / 30);
      if (++n >= 30) fourth += square * square;
    }
    if (seconds > edge) {
      fourth += (seconds - edge) * power ** 4;
      n += seconds - edge;
    }
  }
  const avg = total / (n || 1);
  const np = n < 30 ? avg : (fourth / (n - 29)) ** 0.25;
  const factor = np / ftp;
  return {
    durationMin: Math.ceil(n / 60),
    avgWatts: Math.round(avg),
    ifVal: factor,
    tss: (n * factor ** 2) / 36,
  };
}

// Round only for storage and display. Candidate limits use the unrounded values.
export function stats(steps, ftp) {
  const m = rawStats(steps, ftp);
  return { ...m, ifVal: +m.ifVal.toFixed(2), tss: Math.round(m.tss) };
}
