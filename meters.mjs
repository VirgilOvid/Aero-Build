// Slots identify independent subscriptions. A keeps the original route key.
export const meterRoles = ["power", "powerB", "powerC"];
export const meterNames = {
  power: "Power meter A",
  powerB: "Power meter B",
  powerC: "Power meter C",
};

export function availableMeter(wanted) {
  return meterRoles.find((role) => !wanted[role]);
}

// Keep the primary sample in column 1 of the ride for FIT, TCX and ride stats.
// This extra data stays local unless the rider explicitly exports a CSV.
export function recordedPower(data) {
  if (data.watts == null) return null;
  const frame = data.powerFrame?.[data.sources?.watts];
  return frame?.mean == null ? data.watts : Math.round(frame.mean);
}

export function powerSnapshot(data, applied, segmentStart = false) {
  const meters = {};
  for (const role of meterRoles) {
    const row = data.raw?.[role];
    const id = data.wanted?.[role];
    const name = data.devices?.[role];
    if (!row && !id && !name) continue;
    meters[role] = {
      name: name && name !== id ? name.slice(0, 80) : null,
      transport: id ? (id.startsWith("ant:") ? "ANT+" : "BLE") : null,
      watts: row?.watts ?? null,
      rpm: row?.rpm ?? null,
      ageMs: row?.watts == null ? null : (data.powerAgeMs?.[role] ?? null),
    };
  }
  const primary = meterRoles.includes(data.route.watts)
    ? data.route.watts
    : "power";
  return {
    mode: data.route.mode,
    sensitivity:
      data.route.mode === "match" ? data.route.sensitivity : undefined,
    frame: data.powerFrame ?? undefined,
    pair: applied.pair ?? undefined,
    segmentStart: segmentStart || undefined,
    command: applied.command ?? null,
    phase: applied.phase ?? null,
    trainer: data.raw?.trainer?.watts ?? null,
    trainerRpm: data.raw?.trainer?.rpm ?? null,
    trainerAgeMs: data.powerAgeMs?.trainer ?? null,
    meter: meters[primary]?.watts ?? null,
    meterAgeMs: meters[primary]?.ageMs ?? null,
    meters,
    powerSource: data.sources?.watts ?? null,
    cadenceSource: data.sources?.rpm ?? null,
  };
}

function csvCell(value) {
  if (value == null) return "";
  if (typeof value === "number") return String(value);
  // Sensor names come from nearby devices. Keep them in a single text cell.
  const text = String(value)
    .replace(/[\r\n\t]/g, " ")
    .trim();
  const prefix = /^[=+@-]/.test(text) ? "'" : "";
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

export function sensorCsv(samples) {
  const roles = meterRoles.filter((role) =>
    samples.some(
      (row) =>
        row[7]?.meters?.[role] ||
        (role === "power" && !row[7]?.meters && row[7]?.meter != null),
    ),
  );
  const columns = [
    "time_utc",
    "active_s",
    "mode",
    "target_w",
    "trainer_command",
    "match_phase",
    "primary_source",
    "primary_w",
    "cadence_source",
    "cadence_rpm",
    "trainer_w",
    "trainer_rpm",
    "trainer_age_ms",
  ];
  for (const role of roles) {
    const slot = "meter_" + "abc"[meterRoles.indexOf(role)];
    for (const suffix of ["name", "link", "w", "rpm", "age_ms"])
      columns.push(slot + "_" + suffix);
  }
  const buffered = samples.some((row) => row[7]?.frame);
  if (buffered) {
    columns.push(
      "match_response",
      "segment_start",
      "offset_w",
      "meter_minus_trainer_age_ms",
      "frame_ms",
      "feedback_trainer_w",
      "feedback_meter_w",
      "feedback_age_ms",
    );
    for (const role of ["trainer", ...roles]) {
      const name =
        role === "trainer" ? role : "meter_" + "abc"[meterRoles.indexOf(role)];
      columns.push(name + "_mean_w", name + "_events_ms_w");
    }
  }
  const lines = [columns.join(",")];
  samples.forEach(([ms, watts, , rpm, , target, , sample], i) => {
    const d = sample || {};
    const values = [
      new Date(ms).toISOString(),
      i + 1,
      d.mode,
      target,
      d.command,
      d.phase,
      d.powerSource,
      watts,
      d.cadenceSource,
      rpm,
      d.trainer,
      d.trainerRpm,
      d.trainerAgeMs,
    ];
    for (const role of roles) {
      const m =
        d.meters?.[role] ??
        (!d.meters && role === "power"
          ? { watts: d.meter, ageMs: d.meterAgeMs }
          : {});
      values.push(m.name, m.transport, m.watts, m.rpm, m.ageMs);
    }
    if (buffered) {
      values.push(
        d.sensitivity,
        Number(!!d.segmentStart),
        d.mode === "match" && d.command != null ? d.command - target : null,
        meterRoles.includes(d.powerSource) &&
          d.meterAgeMs != null &&
          d.trainerAgeMs != null
          ? d.meterAgeMs - d.trainerAgeMs
          : null,
        d.frame?.durationMs,
        d.pair?.[0],
        d.pair?.[1],
        d.pair?.[2],
      );
      for (const role of ["trainer", ...roles]) {
        const series = d.frame?.[role];
        values.push(
          series?.mean,
          series ? JSON.stringify(series.events) : null,
        );
      }
    }
    lines.push(values.map(csvCell).join(","));
  });
  return lines.join("\r\n") + "\r\n";
}

// The displayed rolling mean begins again after Play or a target change.
// No averaging crosses a pause, a meter replacement or an interval step.
export function powerWindow(samples, start, target) {
  let sum = 0,
    count = 0;
  const means = {};
  for (let i = samples.length - 1; i >= start && count < 10; --i) {
    const row = samples[i];
    if (row[5] !== target || !Number.isFinite(row[1])) break;
    sum += row[1];
    count++;
    means[count] = Math.round(sum / count);
  }
  return { means, count };
}

// One row per uninterrupted target. Settling includes the transition, while
// every sample contributing to steady-state metrics follows the first 6 s.
export function ergReport(samples) {
  const lines = [
    "start_active_s,duration_s,mode,response,source,target_w,settled_by_s,steady_samples,mean_w,within_5_pct,mae_3s_w,mae_5s_w,mae_10s_w,within_5_pct_10s,corrections,max_abs_offset_w,mean_abs_age_gap_ms,cadence_jumps_over_8rpm,missing_power_s",
  ];
  const mean = (arr) =>
    arr.length
      ? Math.round((10 * arr.reduce((a, b) => a + b, 0)) / arr.length) / 10
      : null;
  let start = 0;
  while (start < samples.length) {
    const row = samples[start];
    const target = row[5],
      d = row[7] ?? {};
    let end = start + 1;
    while (end < samples.length) {
      const next = samples[end],
        other = next[7] ?? {};
      if (
        next[5] !== target ||
        other.segmentStart ||
        next[0] - samples[end - 1][0] > 2000 ||
        other.mode !== d.mode ||
        other.sensitivity !== d.sensitivity ||
        other.powerSource !== d.powerSource
      )
        break;
      end++;
    }
    const block = samples.slice(start, end);
    start = end;
    if (!["erg", "match"].includes(d.mode) || !(target > 0)) continue;
    const gap = [],
      offsets = [],
      steady = [],
      errors = { 3: [], 5: [], 10: [] };
    const within = (error) => Math.abs(error) <= target * 0.05;
    const pct = (arr) => mean(arr.map((e) => (within(e) ? 100 : 0)));
    let settled = null,
      run = 0,
      changes = 0,
      jumps = 0,
      missing = 0;
    const window = [];
    block.forEach((r, i) => {
      const p = r[7],
        prev = block[i - 1];
      if (p.command != null) {
        offsets.push(Math.abs(p.command - target));
        if (prev?.[7]?.command != null && p.command !== prev[7].command)
          changes++;
      }
      if (
        p.trainerAgeMs != null &&
        p.meterAgeMs != null &&
        meterRoles.includes(p.powerSource)
      )
        gap.push(Math.abs(p.trainerAgeMs - p.meterAgeMs));
      if (r[3] != null && prev?.[3] != null && Math.abs(r[3] - prev[3]) > 8)
        jumps++;
      if (!Number.isFinite(r[1])) {
        missing++;
        run = 0;
        window.length = 0;
        return;
      }
      run = within(r[1] - target) ? run + 1 : 0;
      if (run === 5 && settled == null) settled = i + 1;
      if (i < 6) return;
      steady.push(r[1]);
      window.push(r[1]);
      if (window.length > 10) window.shift();
      for (const size of [3, 5, 10]) {
        if (window.length >= size)
          errors[size].push(
            Math.abs(
              window.slice(-size).reduce((a, b) => a + b, 0) / size - target,
            ),
          );
      }
    });
    lines.push(
      [
        end - block.length + 1,
        block.length,
        d.mode,
        d.sensitivity,
        d.powerSource,
        target,
        settled,
        steady.length,
        mean(steady),
        pct(steady.map((w) => w - target)),
        mean(errors[3]),
        mean(errors[5]),
        mean(errors[10]),
        pct(errors[10]),
        changes,
        offsets.length ? Math.max(...offsets) : null,
        mean(gap),
        jumps,
        missing,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}
