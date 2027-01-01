// Reports of errors: from the apps (faults.mjs) and from the server itself. Each one is kept
// once, and the one who runs the server gets an email about the new ones.
import { createHash } from "node:crypto";
import type { Database } from "./database.ts";
import type { Send } from "./mail.ts";
import { Refused } from "./refused.ts";

export type Fault = {
  version: string;
  app: string;
  system: string;
  kind: string;
  text: string;
  place: string[];
};

/** As shared/faults.ts makes them. Anyone can send a report, so nothing else gets in. */
const FIELDS = {
  version: /^\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  app: /^(desktop|phone)$/,
  system: /^(Windows|Mac|Linux|(Android|iOS) \d{1,3})$/,
  kind: /^[A-Za-z]\w{0,39}$/,
  text: /^[\w$.' #():-]{0,160}$/,
};
const PLACE = /^([\w$.]{1,60} )?[\w.-]{1,60}:\d{1,7}(:\d{1,7})?$/;

const MOST = 2000;
const KEPT = 90 * 24 * 3600_000;
const IN_ONE_EMAIL = 20;

export function readFault(body: any): Fault {
  const bad = new Refused(400, "Unreadable request");
  const fault = Object.fromEntries(
    Object.entries(FIELDS).map(([name, form]) => {
      if (typeof body?.[name] !== "string" || !form.test(body[name])) throw bad;
      return [name, body[name]];
    }),
  );
  const { place } = body;
  if (!Array.isArray(place) || place.length > 12 || !place.every((at) => typeof at === "string" && PLACE.test(at))) throw bad;
  return { ...fault, place } as Fault;
}

export async function keepFault(db: Database, fault: Fault, now: number) {
  const { version, app, system, kind, text, place } = fault;
  const id = createHash("sha256").update(JSON.stringify([version, app, kind, text, place])).digest();
  await db.query(
    `INSERT INTO faults (id, version, app, system, kind, text, place, first_at, last_at)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $8
     WHERE (SELECT count(*) FROM faults) < $9 OR EXISTS (SELECT FROM faults WHERE id = $1)
     ON CONFLICT (id) DO UPDATE
       SET times = faults.times + 1, last_at = excluded.last_at, system = excluded.system`,
    [id, version, app, system, kind, text, place, new Date(now), MOST],
  );
}

/** An error of the server itself. Its message can quote what a rider sent, so only the code of
 * the database stays. */
export function ownFault(error: unknown, version: string): Fault {
  const { name, stack, code } = (error ?? {}) as Error & { code?: unknown };
  const place = String(stack ?? "")
    .split("\n")
    .flatMap((line) => {
      const [, called, file, at] = /^\s+at (?:async )?(?:([\w$.]{1,60}) )?\(?(?:.*\/)?([\w.-]{1,60}):(\d{1,7}:\d{1,7})\)?$/.exec(line) ?? [];
      return file ? [[called, `${file}:${at}`].filter(Boolean).join(" ")] : [];
    });
  return {
    version,
    app: "server",
    system: "Linux",
    kind: /^[A-Za-z]{1,40}$/.test(name ?? "") ? name : "Unknown",
    text: /^\w{1,40}$/.test(String(code ?? "")) ? String(code) : "",
    place: place.slice(0, 12),
  };
}

const describe = ({ version, app, system, kind, text, place, times }: Fault & { times: number }) =>
  [`${kind}${text && ": " + text}`, ...place.map((at) => "  " + at), `${times}× in ${version}, ${app}, ${system}`].join("\n");

/** One email with everything that is new. */
export async function tellFaults(db: Database, send: Send, to: string, now: number) {
  await db.query("DELETE FROM faults WHERE last_at < $1", [new Date(now - KEPT)]);
  const { rows } = await db.query(
    "SELECT * FROM faults WHERE NOT told ORDER BY times DESC, first_at LIMIT $1",
    [IN_ONE_EMAIL],
  );
  if (!rows.length) return;
  await send({
    to,
    subject: `Aero: ${rows.length === 1 ? "a new error" : rows.length + " new errors"}`,
    text: rows.map(describe).join("\n\n"),
  });
  await db.query("UPDATE faults SET told = true WHERE id = ANY($1)", [rows.map((row) => row.id)]);
}
