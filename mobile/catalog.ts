// ZWO, ERG and MRC files from the phone, ported from catalog.py.
import { readWorkout } from "../shared/checks.ts";
import { pyRound, pyRoundTo } from "./pymath.ts";
import type { Store } from "./store.ts";
import { Refusal } from "./trainer.ts";

const MAX_FILE = 500_000;

/** Name, seconds, percent of FTP and cadence. */
type Block = [string, number, number, string | null];
export type Row = {
  id?: string;
  source: string;
  name: string;
  description: string;
  blocks: Block[];
};
export type ParseXml = (text: string) => Document;

const slice = (text: string, size: number) => [...text].slice(0, size).join("");
const basename = (path: string) => path.split("/").filter(Boolean).pop() ?? "";
/** PurePath.suffix: ".zwo" itself has none. */
const suffix = (name: string) => /[^.].*(\.[^.]+)$/.exec(name)?.[1] ?? "";

/** float(): unlike Number(), refuses missing and empty text. */
function float(text: string | null): number {
  if (text === null || !/^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(text))
    throw Error("Not a number");
  return Number(text);
}

export const domParser: ParseXml = (text) => {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error("Invalid XML");
  return doc;
};

function decode(data: Uint8Array): string {
  const start = String.fromCharCode(...data.subarray(0, 200));
  const label = start.startsWith("\xff\xfe")
    ? "utf-16le"
    : start.startsWith("\xfe\xff")
      ? "utf-16be"
      : (/^<\?xml[^>]*\sencoding=["']([\w.-]+)["']/.exec(start)?.[1] ?? "utf-8");
  return new TextDecoder(label, { fatal: true }).decode(data);
}

const children = (node: Element) =>
  [...(node.childNodes as unknown as Iterable<Element>)].filter((n) => n.nodeType === 1);
// A namespaced tag never matches, as in ElementTree.
const tag = (node: Element) => (node.namespaceURI ? "" : node.tagName);

/** The text before the first child element, or null without such a tag. */
function findText(root: Element, name: string): string | null {
  const node = children(root).find((n) => tag(n) === name);
  if (!node) return null;
  let text = "";
  for (const part of node.childNodes as unknown as Iterable<Node>) {
    if (part.nodeType === 1) break;
    if (part.nodeType === 3) text += part.nodeValue;
  }
  return text;
}

export function parseZwo(text: string, key: string, source: string, parse: ParseXml): Row {
  if (text.replaceAll("<!--", "").includes("<!")) throw Error("Unsupported declaration");
  const root = parse(text).documentElement;
  if ((findText(root, "sportType") ?? "bike").toLowerCase() !== "bike")
    throw Error("Not cycling");
  const blocks: Block[] = [];
  let total = 0;

  const add = (name: string, length: number, power: number, cadence: string | null) => {
    const seconds = pyRound(length);
    const pct = pyRoundTo(power * 100, 2);
    total += seconds;
    if (
      !(0 <= seconds && seconds <= 43200) ||
      !(0 < pct && pct <= 400) ||
      total > 43200 ||
      blocks.length >= 1500
    )
      throw Error("Outside supported range");
    if (seconds) blocks.push([name, seconds, pct, cadence]);
  };

  const workout = children(root).find((n) => tag(n) === "workout");
  if (!workout) throw Error("No workout");
  for (const step of children(workout)) {
    const kind = tag(step);
    const a = (name: string) => step.getAttribute(name);
    const rpm = a("Cadence");
    if (kind === "IntervalsT") {
      const count = /^\s*[+-]?\d+\s*$/.test(a("Repeat") ?? "") ? Number(a("Repeat")) : 0;
      if (!(1 <= count && count <= 500)) throw Error("Invalid repeat");
      for (let i = 0; i < count; i++) {
        add(`Effort ${i + 1}`, float(a("OnDuration")), float(a("OnPower")), rpm);
        if (float(a("OffDuration")))
          add("Recovery", float(a("OffDuration")), float(a("OffPower")), a("CadenceResting"));
      }
    } else if (kind === "SteadyState" && a("Power") !== null) {
      add("Steady", float(a("Duration")), float(a("Power")), rpm);
    } else if (["Warmup", "Cooldown", "Ramp", "SteadyState"].includes(kind)) {
      // Midpoint staircase, with boundaries rounded only once.
      const seconds = pyRound(float(a("Duration")));
      const [start, end] = [float(a("PowerLow")), float(a("PowerHigh"))];
      const n = Math.min(60, Math.max(1, Math.floor((seconds + 14) / 15)));
      for (let i = 0; i < n; i++)
        add(
          kind,
          pyRound(((i + 1) * seconds) / n) - pyRound((i * seconds) / n),
          start + ((end - start) * (i + 0.5)) / n,
          rpm,
        );
    } else {
      // FreeRide has no ERG target. Never invent one.
      throw Error(kind);
    }
  }
  if (!blocks.length) throw Error("No blocks");
  return {
    id: `${source}:${key}`,
    source,
    name: slice(findText(root, "name") || key, 160),
    description: slice(findText(root, "description") || "", 1000),
    blocks,
  };
}

/** Read ERG watts and MRC percent-of-FTP time points, allowing step boundaries. */
export function parseCourse(text: string, name: string, ftp: number): Row {
  const points: [number, number][] = [];
  let description = "";
  let collecting = false;
  let finished = false;
  const absolute = name.toLowerCase().endsWith(".erg");
  if (!(50 <= ftp && ftp <= 600))
    throw Error("Profile FTP outside the supported range");
  for (const raw of text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/)) {
    const line = raw.trim();
    if (!line || line.startsWith(";") || line.startsWith("#")) continue;
    const upper = line.toUpperCase();
    if (upper === "[COURSE DATA]") {
      collecting = true;
    } else if (upper === "[END COURSE DATA]") {
      finished = true;
      break;
    } else if (!collecting) {
      if (upper.startsWith("DESCRIPTION") && line.includes("="))
        description = line.slice(line.indexOf("=") + 1).trim();
      if (upper.startsWith("MINUTES") && upper.includes("WATTS") !== absolute)
        throw Error("Unexpected power unit");
    } else {
      const fields = line.split(/\s+/);
      if (fields.length !== 2 || points.length > 5000)
        throw Error("Invalid course point");
      const time = pyRound(float(fields[0]) * 60);
      const pct = float(fields[1]) * (absolute ? 100 / ftp : 1);
      if (
        !(0 <= time && time <= 43200) ||
        !(0 < pct && pct <= 400) ||
        (points.length && time < points[points.length - 1][0])
      )
        throw Error("Invalid time or intensity");
      points.push([time, pct]);
    }
  }
  if (!finished || !points.length || points[0][0] !== 0 || !points[points.length - 1][0])
    throw Error("Missing course data");
  const blocks: Block[] = [];
  for (let k = 1; k < points.length; k++) {
    const [[start, power], [end, other]] = [points[k - 1], points[k]];
    const duration = end - start;
    if (!duration) continue;
    const steps = power === other ? 1 : Math.min(60, Math.floor((duration + 14) / 15));
    for (let i = 0; i < steps; i++) {
      const seconds =
        pyRound((duration * (i + 1)) / steps) - pyRound((duration * i) / steps);
      const pct = pyRoundTo(power + ((other - power) * (i + 0.5)) / steps, 2);
      if (pct <= 0 || blocks.length >= 1500) throw Error("Unsupported course size");
      blocks.push([power === other ? "Steady" : "Ramp", seconds, pct, null]);
    }
  }
  if (absolute) description = `Converted from watts at ${ftp} W FTP. ` + description;
  return {
    name: slice(name.slice(0, name.length - suffix(name).length), 160),
    description: slice(description, 1000),
    source: "Local",
    blocks,
  };
}

async function fileKey(extension: string, content: Uint8Array): Promise<string> {
  const start = new TextEncoder().encode(extension);
  const data = new Uint8Array(start.length + content.length);
  data.set(start);
  data.set(content, start.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash.subarray(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function createCatalog(store: Store, { parse = domParser }: { parse?: ParseXml } = {}) {
  async function localFiles(body: Record<string, any>) {
    const rows: Record<string, Row> = (await store.get("library", "Local")) ?? {};
    const files: { name: string; text: string }[] = body.files ?? [];
    if (files.length > 50) throw new Refusal("50 files at most");
    const skipped: string[] = [];
    let added = 0;
    for (const item of files) {
      const name = basename(item.name);
      const content = item.text.replace(/^\ufeff+/, "");
      const extension = suffix(name).toLowerCase();
      try {
        const data = new TextEncoder().encode(content);
        if (data.length > MAX_FILE) throw Error("File too large");
        let row: Row;
        if (extension === ".zwo") row = parseZwo(content, name, "Local", parse);
        else if (extension === ".erg" || extension === ".mrc")
          row = parseCourse(content, name, body.ftp);
        else throw Error("Unsupported extension");
        row.id = "Local:" + (await fileKey(extension, data));
        if (!(row.id in rows)) added++;
        rows[row.id] = row;
      } catch {
        skipped.push(slice(name, 80));
      }
    }
    // A workout that was made here (custom.mjs). An older version of it can go at once.
    if (body.save) {
      const row = readWorkout(body.save);
      if (!row) throw new Refusal("This workout can’t be saved");
      rows[row.id!] = row;
    }
    const remove: string[] = [body.remove || []].flat();
    for (const id of remove) delete rows[id];
    if (files.length || body.save || remove.length)
      await store.write([{ table: "library", key: "Local", value: rows }]);
    return { rows: Object.values(rows), added, skipped };
  }

  return localFiles;
}
