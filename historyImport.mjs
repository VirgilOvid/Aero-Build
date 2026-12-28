import { analyze } from "./riderData.mjs";
import { dayKey } from "./training.mjs";
import Papa from "papaparse";
const num = (x) => (x == null || x === "" || !Number.isFinite(+x) ? null : +x);
export async function activity(row, source, ftp) {
  const time = Date.parse(row.start),
    seconds = Math.round(row.seconds);
  if (!Number.isFinite(time) || !(seconds > 0 && seconds <= 86400)) throw Error("Check start date and duration");
  if (row.tss != null && (!Number.isFinite(+row.tss) || row.tss < 0 || row.tss > 5000))
    throw Error("Check training load");
  const start = new Date(time).toISOString();
  const samples = (row.samples || [])
    .map(([s, p, h, c]) => [Math.round(s), num(p), num(h), num(c)])
    .filter((s) => s[0] >= 0 && s[0] < seconds);
  if (samples.some((s, i) => i && s[0] <= samples[i - 1][0])) throw Error("Non-increasing timestamps");
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      source,
      row.externalId ? [row.externalId, start] : [start, seconds, row.meters, row.avgWatts, row.tss, samples],
    ]),
  );
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const id = "import-" + Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join("");
  return analyze(
    {
      ...row,
      id,
      source,
      map: false,
      type: row.type || "Ride",
      start,
      day: dayKey(0, time),
      seconds,
      samples,
      name: String(row.name || source + " ride").slice(0, 180),
    },
    ftp,
  );
}
function fromPoints(name, points, seconds, meters) {
  const first = points[0]?.[0];
  if (!Number.isFinite(first)) throw Error("No timestamped cycling data");
  return {
    name,
    start: new Date(first).toISOString(),
    seconds: seconds || 1 + Math.round((points.at(-1)[0] - first) / 1000),
    meters,
    samples: points.map(([t, ...rest]) => [(t - first) / 1000, ...rest]),
  };
}
export async function parseFile(name, bytes) {
  if (/\.csv$/i.test(name)) {
    const csv = Papa.parse(new TextDecoder().decode(bytes), {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (k) =>
        k
          .trim()
          .toLowerCase()
          .replace(/[\s_]+/g, ""),
    });
    if (csv.errors.length) throw Error(csv.errors[0].message);
    return csv.data
      .filter((r) => !r.type || /ride|cycling|bike/i.test(r.type))
      .map((r) => ({
        name: r.name || r.title,
        start: r.start || r.startdate || r.date,
        seconds: num(r.seconds || r.durationseconds),
        meters: num(r.meters),
        avgWatts: num(r.avgwatts || r.averagepower),
        tss: num(r.tss),
        externalId: r.id,
      }));
  }
  if (/\.tcx$/i.test(name)) {
    const xml = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
    if (xml.getElementsByTagName("parsererror").length) throw Error("Malformed TCX");
    const nodes = (el, tag) => Array.from(el.getElementsByTagNameNS("*", tag));
    const val = (el, tag) => nodes(el, tag)[0]?.textContent;
    return nodes(xml, "Activity")
      .filter((a) => a.getAttribute("Sport") === "Biking")
      .map((a) =>
        fromPoints(
          name,
          nodes(a, "Trackpoint").map((t) => [
            Date.parse(val(t, "Time")),
            val(t, "Watts"),
            val(t, "Value"),
            val(t, "Cadence"),
          ]),
          null,
          nodes(a, "Lap").reduce((n, l) => n + Number(val(l, "DistanceMeters") || 0), 0),
        ),
      );
  }
  if (/\.fit$/i.test(name)) {
    const { Decoder, Stream } = await import("@garmin/fitsdk");
    const decoder = new Decoder(Stream.fromByteArray(bytes));
    if (!decoder.checkIntegrity()) throw Error("Invalid FIT integrity");
    const { messages, errors } = decoder.read();
    if (errors.length) throw Error("Incomplete FIT file");
    const session = messages.sessionMesgs?.[0];
    if (!session || messages.sessionMesgs.length !== 1 || session.sport !== "cycling")
      throw Error("Expected a single cycling session");
    return [
      fromPoints(
        name,
        (messages.recordMesgs || [])
          .filter((r) => r.timestamp)
          .map((r) => [+r.timestamp, r.power, r.heartRate, r.cadence]),
        null,
        session.totalDistance,
      ),
    ];
  }
  throw Error("Unknown format");
}
export async function importFiles(files, ftp, signal, progress) {
  const rides = [],
    errors = [];
  let total = 0,
    count = 0;
  async function parse(name, bytes) {
    signal.throwIfAborted();
    progress(++count + " · " + name);
    await new Promise((r) => setTimeout(r, 0));
    try {
      const rows = await parseFile(name, bytes);
      if (!rows.length) throw Error("No cycling sessions");
      for (const row of rows) {
        signal.throwIfAborted();
        rides.push(await activity(row, name.split(".").pop().toUpperCase(), ftp));
      }
    } catch (e) {
      signal.throwIfAborted();
      errors.push(name + " — " + e.message);
    }
  }
  for (const f of files) {
    signal.throwIfAborted();
    if (f.size > 100_000_000) throw Error("Split files larger than 100 MB");
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!/\.zip$/i.test(f.name)) {
      await parse(f.name, bytes);
      continue;
    }
    const { unzipSync } = await import("fflate");
    const unpacked = unzipSync(bytes, {
      filter(e) {
        if (!/\.(fit|csv|tcx)$/i.test(e.name)) return false;
        total += e.originalSize;
        if (e.originalSize > 25000000 || total > 150000000) throw Error("Expanded archive too large");
        return true;
      },
    });
    if (!Object.keys(unpacked).length) errors.push(f.name + " — no supported rides");
    for (const [key, data] of Object.entries(unpacked)) await parse(key, data);
  }
  return { rides, errors };
}
