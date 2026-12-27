import { rawStats } from "./power.mjs";
export const emptyData = () => ({
  version: 1,
  rides: {},
  rules: {},
  prefs: { mode: "Balanced", scores: {}, recent: [] },
  wellness: [],
  sync: {},
});
export function validate(d) {
  const record = (x) => x && typeof x === "object" && !Array.isArray(x);
  if (
    !record(d) ||
    ![d.rides, d.rules, d.prefs?.scores, d.sync].every(record) ||
    Object.values(d.sync).some((s) => !record(s) || !Number.isFinite(s.at) || typeof s.day !== "string")
  )
    throw Error("Invalid history format");
  if (
    !d ||
    d.version !== 1 ||
    !d.rides ||
    !d.rules ||
    !Array.isArray(d.wellness) ||
    !d.prefs?.scores ||
    !Array.isArray(d.prefs.recent) ||
    !d.sync
  )
    throw Error("Invalid Aero rider backup");
  if (
    !["Familiar", "Balanced", "Adventurous"].includes(d.prefs.mode) ||
    Object.values(d.prefs.scores).some((v) => !Number.isFinite(v)) ||
    Object.values(d.rules).some((v) => !v || typeof v !== "object") ||
    d.wellness.some((v) => !v || typeof v.day !== "string" || !Number.isFinite(v.value))
  )
    throw Error("Invalid settings or wellness data");
  for (const [key, a] of Object.entries(d.rides)) {
    if (
      typeof a?.day !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(a.day) ||
      !Number.isInteger(a.seconds) ||
      (a.tss != null && (!Number.isFinite(+a.tss) || a.tss < 0 || a.tss > 5000)) ||
      !Array.isArray(a.samples) ||
      a.samples.some(
        (s, i) =>
          !Array.isArray(s) ||
          !Number.isInteger(s[0]) ||
          s[0] < 0 ||
          s[0] >= a.seconds ||
          (i > 0 && s[0] <= a.samples[i - 1][0]) ||
          s.some((x) => x != null && !Number.isFinite(x)),
      )
    )
      throw Error("Invalid time series");
    if (a.curve && (!record(a.curve) || Object.values(a.curve).some((p) => !Number.isFinite(p) || p < 0 || p > 3000)))
      throw Error("Invalid power curve");
    if (
      !key.startsWith("import-") ||
      a.id !== key ||
      !Number.isFinite(Date.parse(a.start)) ||
      !(a.seconds > 0 && a.seconds <= 86400) ||
      !Array.isArray(a.samples) ||
      a.samples.length > 86401 ||
      typeof a.name !== "string" ||
      typeof a.source !== "string"
    )
      throw Error("Invalid activity in backup");
  }
  return d;
}
export function bestEfforts(samples) {
  const curve = {};
  for (const seconds of [5, 15, 30, 60, 120, 180, 300, 480, 720, 1200, 1800, 3600]) {
    let sum = 0,
      best = 0,
      run = 0;
    for (let i = 0; i < samples.length; i++) {
      const [t, p] = samples[i];
      if (!Number.isFinite(p) || p < 0 || p > 3000) {
        run = sum = 0;
        continue;
      }
      if (i && t !== samples[i - 1][0] + 1) run = sum = 0;
      sum += p;
      run++;
      if (run > seconds) sum -= samples[i - seconds][1];
      if (run >= seconds) best = Math.max(best, sum / seconds);
    }
    if (best) curve[seconds] = Math.round(best);
  }
  return curve;
}
export function analyze(a, ftp) {
  const samples = a.samples || [];
  const watts = samples.filter((s) => Number.isFinite(s[1]) && s[1] >= 0 && s[1] <= 3000);
  const coverage = Math.min(1, watts.length / a.seconds);
  const stats =
    coverage >= 0.95 && ftp > 0 && watts.length === a.seconds
      ? rawStats(
          watts.map((s) => [1, s[1]]),
          ftp,
        )
      : null;
  const hr = samples.filter((s) => s[2] > 0 && s[2] < 250).length;
  return {
    ...a,
    coverage,
    quality: Math.round(70 * coverage + 20 * Math.min(1, hr / a.seconds) + (a.tss != null ? 10 : 0)),
    curve: bestEfforts(samples),
    avgWatts: watts.length ? Math.round(watts.reduce((n, s) => n + s[1], 0) / watts.length) : (a.avgWatts ?? null),
    tss: a.tss ?? (stats ? Math.round(stats.tss) : null),
    intensity: a.intensity ?? (stats ? Math.round(stats.ifVal * 100) : null),
    estimatedFtp: a.tss == null && stats ? ftp : null,
  };
}
export function match(a, b) {
  if (a.id === b.id) return "same";
  const dt = Math.abs(Date.parse(a.start) - Date.parse(b.start)) / 1000;
  if (!Number.isFinite(dt) || !a.seconds || !b.seconds || dt >= Math.min(a.seconds, b.seconds)) return "";
  const diff = Math.abs(a.seconds - b.seconds);
  const power = a.avgWatts > 0 && b.avgWatts > 0 && Math.abs(a.avgWatts - b.avgWatts) <= 3;
  const distance = a.meters > 100 && b.meters > 100 && Math.abs(a.meters - b.meters) < Math.max(25, a.meters * 0.005);
  const load = a.tss > 0 && b.tss > 0 && Math.abs(a.tss - b.tss) <= 2;
  const fingerprint =
    (a.externalId && a.source === "Intervals.icu" && String(a.externalId) === String(b.id)) ||
    (b.externalId && b.source === "Intervals.icu" && String(b.externalId) === String(a.id));
  if (fingerprint) return "same";
  if (dt <= 15 && diff <= Math.max(30, a.seconds * 0.01) && (power || distance || load || (dt === 0 && diff === 0)))
    return "same";
  return dt <= 120 || dt < Math.min(a.seconds, b.seconds) * 0.5 ? "review" : "";
}
// Automatic grouping uses a fixed representative to avoid transitive merges.
export function reconcile(rows, rules = {}) {
  const groups = [],
    byId = new Map(),
    pending = [];
  const sorted = [...new Map(rows.map((a) => [a.id, a])).values()].sort(
    (a, b) => Date.parse(a.start) - Date.parse(b.start) || String(a.id).localeCompare(String(b.id)),
  );
  for (const a of sorted) {
    const rule = rules[a.id] || {};
    if (rule.merge && rule.merge !== a.id) {
      pending.push(a);
      continue;
    }
    let found = null,
      review = null;
    if (!rule.split && a.seconds)
      for (let i = groups.length - 1; i >= 0; i--) {
        const g = groups[i],
          b = g.items[0];
        if (Date.parse(a.start) - Date.parse(b.start) > 86400000) break;
        if (rules[b.id]?.split || !b.seconds || !(/Ride$/.test(a.type) && /Ride$/.test(b.type))) continue;
        const result = match(a, b);
        if (result === "same") {
          found = g;
          break;
        }
        if (result === "review") review = g;
      }
    if (!found) {
      found = { items: [], review: review?.items[0].id };
      groups.push(found);
    }
    found.items.push(a);
    byId.set(a.id, found);
  }
  for (const a of pending) {
    const target = byId.get(rules[a.id].merge);
    if (target) {
      target.items.push(a);
      byId.set(a.id, target);
    } else groups.push({ items: [a] });
  }
  for (const g of groups) {
    const eligible = g.items.filter((a) => !rules[a.id]?.exclude);
    const rank = (a) => (rules[a.id]?.primary ? 1000 : 0) + (a.quality ?? (a.tss != null ? 10 : 0));
    g.best = eligible.sort((a, b) => rank(b) - rank(a))[0];
    if (g.best && eligible.length > 1) {
      g.best = combine(g.best, eligible, rules);
      const loadSource = eligible.find((a) => a.tss != null && !rules[a.id]?.load);
      if (g.best.tss == null && loadSource) g.best = { ...g.best, tss: loadSource.tss, loadSource: loadSource.id };
    }
    if (g.best && rules[g.best.id]?.split) g.best = { ...g.best, separate: true };
    if (g.best && rules[g.best.id]?.load) g.best = { ...g.best, tss: null };
  }
  return groups;
}
// Transfer only whole secondary channels with exact wall-clock alignment.
export function combine(base, eligible, rules) {
  if (!base.samples?.length) return base;
  const streams = { power: base.id },
    selected = {};
  for (const [key, col] of [
    ["heart", 2],
    ["cadence", 3],
  ]) {
    const coverage = (a) => (a.samples || []).filter((s) => s[col] > 0).length;
    const rank = (a) => coverage(a) + (rules[a.id]?.[key] ? 100000 : 0);
    const source = eligible
      .filter(
        (a) => a.samples?.length && coverage(a) > 0 && Math.abs(Date.parse(a.start) - Date.parse(base.start)) <= 15000,
      )
      .sort((a, b) => rank(b) - rank(a))[0];
    if (!source) continue;
    streams[key] = source.id;
    if (source !== base)
      selected[col] = new Map(source.samples.map((s) => [Date.parse(source.start) + 1000 * s[0], s[col]]));
  }
  const start = Date.parse(base.start);
  return {
    ...base,
    streams,
    samples: Object.keys(selected).length
      ? base.samples.map((s) => s.map((v, i) => (selected[i] ? (selected[i].get(start + s[0] * 1000) ?? null) : v)))
      : base.samples,
  };
}
export function capability(rows, now = Date.now()) {
  const recent = rows.filter(
    (a) => Date.parse(a.start) <= now && Date.parse(a.start) >= now - 90 * 86400000 && a.coverage >= 0.8,
  );
  const curve = {};
  for (const a of recent) for (const [s, p] of Object.entries(a.curve || {})) curve[s] = Math.max(curve[s] || 0, p);
  const usable = recent.filter((a) => a.curve?.[300]);
  return {
    curve,
    count: recent.length,
    confidence:
      usable.length >= 8 && curve[1200]
        ? "Good coverage"
        : usable.length
          ? "Limited coverage"
          : "No recent five-minute samples",
  };
}
