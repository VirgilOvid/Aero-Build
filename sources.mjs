import { api } from "./services.mjs";
import { activity } from "./historyImport.mjs";
import { dayKey } from "./training.mjs";
export const partners = ["TrainingPeaks", "Wahoo"];
export async function pull(source, from, day, ftp, icu, signal, progress) {
  const rides = [],
    wellness = [],
    errors = [];
  if (!from || !day || day < from) throw Error("Check the selected dates");
  if (source === "Health Connect") {
    const { Health } = await import("@capgo/capacitor-health");
    if (!(await Health.isAvailable()).available) throw Error("Health Connect is unavailable");
    const read = ["workouts", "sleep", "heartRateVariability", "restingHeartRate"];
    const rights = await Health.requestAuthorization({
      read,
      write: [],
      requestHistoryAccess: Date.parse(from) < Date.now() - 30 * 86400000,
    });
    if (!rights.readAuthorized.length) throw Error("No read access granted");
    const options = {
      startDate: new Date(from + "T00:00:00").toISOString(),
      endDate: new Date(day + "T23:59:59").toISOString(),
      limit: 10000,
    };
    if (rights.readAuthorized.includes("workouts")) {
      const result = await Health.queryWorkouts(options);
      if (result.workouts.length === options.limit) throw Error("Shorten the import range");
      for (const w of result.workouts) {
        if (!["cycling", "bikingStationary"].includes(w.workoutType)) continue;
        rides.push(
          await activity(
            {
              start: w.startDate,
              seconds: w.duration,
              meters: w.totalDistance,
              externalId: w.platformId,
              name: w.sourceName || "Cycling",
              trainer: w.workoutType === "bikingStationary",
            },
            source,
            ftp,
          ),
        );
      }
    }
    for (const dataType of read.slice(1))
      if (rights.readAuthorized.includes(dataType)) {
        const { samples } = await Health.readSamples({ ...options, dataType });
        if (samples.length === options.limit) throw Error("Shorten the import range");
        for (const s of samples)
          wellness.push({
            source,
            day: dayKey(0, Date.parse(s.endDate)),
            type: dataType,
            value: s.value,
            unit: s.unit,
            origin: s.sourceId,
            start: s.startDate,
          });
      }
    if (rights.readDenied.length) errors.push("Unavailable permissions: " + rights.readDenied.join(", "));
  } else {
    for (let date = from; date <= day;) {
      signal.throwIfAborted();
      const end = dayKey(29, Date.parse(date + "T12:00:00")) < day ? dayKey(29, Date.parse(date + "T12:00:00")) : day;
      progress(source + " · " + date + " – " + end);
      const ic = source === "Intervals.icu";
      const list = ic
        ? await api("activities", { key: icu, from: date, day: end }, signal)
        : await api("partner", { provider: source, action: "read", from: date, day: end }, signal);
      for (const row of list) {
        signal.throwIfAborted();
        if (ic && (!/Ride$/.test(row.type) || !row.seconds || row.source === "STRAVA")) continue;
        let samples = [];
        if (ic) {
          progress(date + " · " + (rides.length + 1) + " rides");
          try {
            const s = await api("streams", { key: icu, id: row.id }, signal);
            samples = (s.time || []).map((t, i) => [t, s.watts?.[i], s.heartrate?.[i], s.cadence?.[i]]);
          } catch (e) {
            signal.throwIfAborted();
            errors.push(row.day + " · " + e.message);
          }
        }
        const rec = await activity(
          {
            ...row,
            externalId: row.externalId ?? row.id,
            origin: row.source,
            seconds: Math.max(row.seconds, (samples.at(-1)?.[0] ?? -1) + 1),
            samples,
          },
          source,
          ftp,
        );
        rides.push(rec);
      }
      date = dayKey(1, Date.parse(end + "T12:00:00"));
    }
  }
  return { rides, wellness, errors };
}
export function healthDays(records, today) {
  const daily = {};
  for (const r of records) {
    const d = (daily[r.day] ??= { day: r.day });
    if (r.type === "sleep" && r.unit === "minute") d.sleepSecs = Math.max(d.sleepSecs || 0, 60 * r.value);
    if (r.type === "heartRateVariability") d.hrv = r.value;
    if (r.type === "restingHeartRate") d.restingHR = r.value;
  }
  return daily[today] ? { ...daily[today], past: Object.values(daily).filter((d) => d.day < today) } : null;
}
