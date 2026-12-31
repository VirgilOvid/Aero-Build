// Intervals.icu client, ported from aero.py (athlete, wellness, activities and
// upload). Requests go through Capacitor's native HTTP client, because the
// WebView would apply browser cross-origin rules.
import { Refusal } from "./trainer.ts";

const ICU = "https://intervals.icu/api/v1/athlete/0";
/** The seconds of a ride: what to ask for. */
const STREAMS = ["time", "watts", "heartrate", "cadence", "velocity_smooth"];

/** What Aero reads of an activity. */
const FIELDS =
  "id,start_date_local,start_date,name,type,source,trainer,moving_time,distance,icu_distance,icu_training_load,icu_rpe,icu_intensity,calories,stream_types";
/** Whether the days are there, as without `fields`. */
const isList = (rows: unknown) => Array.isArray(rows) && rows.every((row) => row?.start_date_local);

export interface HttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  data?: unknown;
  /** With "file", `data` is Base64. */
  dataType?: "formData" | "file";
  /** Base64 instead of text, unless it is JSON. */
  responseType?: "arraybuffer";
  disableRedirects: boolean;
  connectTimeout: number;
  readTimeout: number;
}
export type Http = (
  request: HttpRequest,
) => Promise<{ status: number; data: any }>;

const base64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};

function isoDay(value: unknown): string {
  const day = String(value);
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day)))
    throw new Refusal("Invalid date");
  return day;
}

/** Return only fields used by Aero, in the profile form's units and ranges. */
export function athleteProfile(data: any): Record<string, string | number> {
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Refusal("Invalid athlete profile");
  const profile: Record<string, string | number> = {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const name =
    text(data.name) ||
    [text(data.firstname), text(data.lastname)].filter(Boolean).join(" ");
  if (name) profile.name = [...name].slice(0, 40).join("");

  const add = (field: string, value: unknown, low: number, high: number) => {
    if (field in profile) return;
    if (typeof value !== "number" || !(low <= value && value <= high)) return;
    if (field === "weightKg" || Number.isInteger(value)) profile[field] = value;
  };

  add("weightKg", data.icu_weight, 20, 300);
  add("weightKg", data.weight, 20, 300);
  add("restingHr", data.icu_resting_hr, 25, 160);
  // Virtual rides can have their own settings, or share the Ride profile.
  const sports = Array.isArray(data.sportSettings) ? data.sportSettings : [];
  for (const kind of ["VirtualRide", "Ride", "GravelRide", "MountainBikeRide"])
    for (const sport of sports) {
      if (!Array.isArray(sport?.types) || !sport.types.includes(kind)) continue;
      add("ftp", sport.indoor_ftp, 50, 600);
      add("ftp", sport.ftp, 50, 600);
      add("maxHr", sport.max_hr, 90, 240);
      add("lthr", sport.lthr, 60, 230);
      add("eFtp", sport.mmp_model?.ftp, 50, 600);
      add("wPrime", sport.mmp_model?.wPrime, 1, 200000);
    }
  add("ftp", data.icu_ftp, 50, 600);
  // Threshold paces come in meters a second. Aero has seconds a km, and for 100 m.
  for (const [field, kind, meters, low, high] of [["runPace", "Run", 1000, 120, 900], ["swimPace", "Swim", 100, 40, 400]] as const)
    for (const sport of sports)
      if (Array.isArray(sport?.types) && sport.types.includes(kind) && typeof sport.threshold_pace === "number" && sport.threshold_pace > 0)
        add(field, Math.round(meters / sport.threshold_pace), low, high);
  return profile;
}

export function createIntervals(http: Http) {
  async function request(key: string, options: Partial<HttpRequest> & { url: string }) {
    try {
      return await http({
        method: "GET",
        connectTimeout: 30000,
        readTimeout: 30000,
        // Never follow a redirect with the key attached.
        disableRedirects: true,
        ...options,
        headers: {
          Authorization: "Basic " + base64("API_KEY:" + key),
          ...options.headers,
        },
      });
    } catch (e) {
      // Native errors can quote the request, so never pass them on.
      if ((e as { code?: string }).code === "SocketTimeoutException") {
        const late = new Error("Timed out");
        late.name = "TimeoutError";
        throw late;
      }
      throw new Refusal(
        "Could not reach Intervals.icu. Check the internet connection.",
      );
    }
  }

  async function read(key: string, url: string) {
    const { status, data } = await request(key, { url });
    if (status === 401 || status === 403)
      throw new Refusal(
        `Intervals.icu refused the API key (HTTP ${status}). Check the key and try again.`,
      );
    if (!(status >= 200 && status < 300))
      throw new Refusal(
        `Provider returned HTTP ${status}. Check access and try again.`,
      );
    if (typeof data !== "string") return data;
    try {
      return data ? JSON.parse(data) : null;
    } catch {
      throw new Refusal("Unexpected answer from Intervals.icu");
    }
  }

  return async function call(op: string, body: Record<string, any>) {
    const key = String(body.key ?? "").trim();
    if (!key) throw new Refusal("Enter the Intervals.icu API key");
    if (op === "athlete") return athleteProfile(await read(key, ICU));
    if (op === "activities") {
      const range = new URLSearchParams({
        oldest: isoDay(body.from),
        newest: isoDay(body.day),
      });
      const all = () => read(key, `${ICU}/activities?${range}`);
      // Years of them are megabytes with all their fields.
      const recent = body.brief
        ? await read(key, `${ICU}/activities?${range}&fields=${FIELDS}`).then((rows) => (isList(rows) ? rows : all()))
        : await all();
      if (!Array.isArray(recent))
        throw new Refusal("Unexpected answer from Intervals.icu");
      return recent
        .filter((row) => row.start_date_local)
        .map((row) => ({
          id: String(row.id),
          day: row.start_date_local.slice(0, 10),
          start: row.start_date || row.start_date_local,
          name: row.name || row.type || null,
          tss: row.icu_training_load ?? null,
          seconds: row.moving_time ?? null,
          rpe: row.icu_rpe ?? null,
          intensity: row.icu_intensity ?? null,
          type: row.type ?? null,
          trainer: row.trainer === true,
          source: row.source ?? null,
          meters: row.distance || row.icu_distance || null,
          kcal: row.calories ?? null,
          map: (row.stream_types ?? ["latlng"]).includes("latlng"),
        }));
    }
    if (op === "streams" || op === "track") {
      if (!/^[\w-]{1,40}$/.test(String(body.id))) throw new Refusal("Unknown ride");
      const ride = `${ICU.replace("/athlete/0", "")}/activity/${body.id}`;
      if (op === "track") {
        const points = (await read(key, ride + "/map"))?.latlngs;
        return (Array.isArray(points) ? points : []).filter(
          (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite),
        );
      }
      const rows = await read(key, `${ride}/streams.json?types=${STREAMS}`);
      return Object.fromEntries(
        (Array.isArray(rows) ? rows : [])
          .filter((row) => STREAMS.includes(row?.type) && Array.isArray(row.data))
          .map((row) => [row.type, row.data]),
      );
    }
    if (op === "wellness") {
      const data = await read(key, `${ICU}/wellness/${isoDay(body.day)}`);
      if (!data || !Object.keys(data).length)
        throw new Refusal("No wellness data for today");
      const today = Object.fromEntries(
        ["ctl", "atl", "restingHR", "weight", "hrv", "sleepSecs", "rampRate"].map(
          (k) => [k, data[k] ?? null],
        ),
      );
      if (!body.from) return today;
      // What is normal for this rider. Today counts without it too.
      const range = new URLSearchParams({ oldest: isoDay(body.from), newest: isoDay(body.day) });
      const past = await read(key, `${ICU}/wellness?${range}`).catch(() => []);
      return {
        ...today,
        past: (Array.isArray(past) ? past : [])
          .filter((row) => row?.id && row.id !== body.day)
          .map((row) => ({
            day: String(row.id),
            hrv: row.hrv ?? null,
            restingHR: row.restingHR ?? null,
            sleepSecs: row.sleepSecs ?? null,
            ctl: row.ctl ?? null,
            atl: row.atl ?? null,
            load: row.ctlLoad ?? null,
          })),
      };
    }
    const about = new URLSearchParams({
      name: body.name,
      device_name: "Aero",
      description: `Indoor ride • RPE ${body.rpe}/10`,
    });
    const { status } = await request(key, {
      url: `${ICU}/activities?${about}`,
      method: "POST",
      // The native client adds the boundary. Without this header it sends no body.
      headers: { "Content-Type": "multipart/form-data" },
      dataType: "formData",
      data: [
        {
          type: "base64File",
          key: "file",
          fileName: "aero.tcx",
          contentType: "application/xml",
          value: base64(body.tcx),
        },
      ],
    });
    if (status !== 200 && status !== 201)
      throw new Refusal(`Not uploaded (HTTP ${status}). The ride stays on this device.`);
    return { duplicate: status === 200 };
  };
}
