// One account on several devices. A device sends what the rider changed and gets
// what is new. Every change gets the next version of the account, so "new" is
// everything above the version that the device got last time.
import type { Database } from "./database.ts";
import { transaction } from "./database.ts";
import { Refused } from "./refused.ts";

export type Change = {
  kind: string;
  id: string;
  /** null deletes it. */
  value: unknown;
  /** The version that this device had when the rider changed it. 0 if none. */
  base: number;
  /** Milliseconds since then. null if the device can't tell. */
  age: number | null;
};
export type Item = { kind: string; id: string; value: unknown; version: number };
export type Reply = {
  version: number;
  changes: Item[];
  /** There is more above `version`. Ask again. */
  more: boolean;
  refused: { kind: string; id: string; reason: "value" | "recording" }[];
  /** The account is older than the device remembers, for example after a backup was
   * restored. Nothing was changed. The device sends everything again from 0. */
  reset?: true;
};

export const MAX_CHANGES = 1000;
const MAX_VALUE = 256_000;
const MAX_ITEMS = 100_000;
const PAGE = 500;
const PAGE_SIZE = 4_000_000;
const TEN_YEARS = 10 * 365 * 86_400_000;

const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

function read(body: any): { since: number; changes: Change[] } {
  const { since, changes } = body ?? {};
  const seen = new Set<string>();
  const good =
    whole(since) &&
    Array.isArray(changes) &&
    changes.length <= MAX_CHANGES &&
    changes.every(
      (c) =>
        typeof c?.kind === "string" &&
        /^[a-z]{1,20}$/.test(c.kind) &&
        typeof c.id === "string" &&
        /^[\x21-\x7e]{1,200}$/.test(c.id) &&
        c.value !== undefined &&
        whole(c.base) &&
        (c.age === null || Number.isFinite(c.age)) &&
        !seen.has(c.kind + "/" + c.id) &&
        seen.add(c.kind + "/" + c.id),
    );
  if (!good) throw new Refused(400, "Unreadable request");
  return { since, changes };
}

/** PostgreSQL can't store these characters in JSON. */
function storable(value: unknown) {
  let good = true;
  const text = JSON.stringify(value, (key, v) => {
    for (const part of [key, v])
      if (typeof part === "string" && (part.includes("\0") || !part.isWellFormed())) good = false;
    return v;
  });
  return good && Buffer.byteLength(text) <= MAX_VALUE;
}

/** What an account takes up, in bytes. */
export async function used(db: Pick<Database, "query">, account: string) {
  const { rows } = await db.query(
    `SELECT (SELECT coalesce(sum(pg_column_size(value)), 0) FROM items WHERE account_id = $1)
          + (SELECT coalesce(sum(length(data)), 0) FROM recordings WHERE account_id = $1) AS bytes,
            (SELECT count(*) FROM items WHERE account_id = $1) AS items`,
    [account],
  );
  return { bytes: Number(rows[0].bytes), items: rows[0].items as number };
}

const FULL = "Your Aero account is full";

export function sync(
  db: Database,
  account: string,
  body: unknown,
  { quota, now }: { quota: number; now: () => number },
): Promise<Reply> {
  const { since, changes } = read(body);
  return transaction(db, async (c) => {
    // One device at a time. Without the lock, a device could get version 8 before
    // another one has finished writing 7, and never hear of 7.
    const lock = changes.length ? "FOR UPDATE" : "FOR SHARE";
    const found = await c.query(`SELECT version FROM accounts WHERE id = $1 ${lock}`, [account]);
    if (!found.rowCount) throw new Refused(401, "Sign in again");
    const before: number = found.rows[0].version;
    if (since > before) return { version: 0, changes: [], more: false, refused: [], reset: true };

    const refused: Reply["refused"] = [];
    let sent = changes.filter((change) => {
      const good = storable(change.value);
      if (!good) refused.push({ kind: change.kind, id: change.id, reason: "value" });
      return good;
    });
    const rides = sent.filter((s) => s.kind === "ride" && s.value !== null).map((s) => s.id);
    if (rides.length) {
      // Or another device would show a ride that it can't open.
      const { rows } = await c.query(
        "SELECT ride_id FROM recordings WHERE account_id = $1 AND ride_id = ANY($2)",
        [account, rides],
      );
      const recorded = new Set(rows.map((row) => row.ride_id));
      const missing = new Set(rides.filter((id) => !recorded.has(id)));
      for (const id of missing) refused.push({ kind: "ride", id, reason: "recording" });
      sent = sent.filter((s) => s.kind !== "ride" || !missing.has(s.id));
    }
    if (sent.length) {
      const { bytes, items } = await used(c, account);
      const size = Buffer.byteLength(JSON.stringify(sent));
      if (bytes + size > quota || items + sent.length > MAX_ITEMS) throw new Refused(413, FULL);
      await write(c, account, before, sent, now());
    }

    const page = await c.query(
      `SELECT kind, id, value, version FROM (
         SELECT *, sum(size) OVER (ORDER BY version) - size AS before
         FROM (SELECT *, coalesce(length(value::text), 0) AS size
               FROM items WHERE account_id = $1 AND version > $2
               ORDER BY version LIMIT ${PAGE}) AS next
       ) AS page WHERE before <= ${PAGE_SIZE} ORDER BY version`,
      [account, since],
    );
    const next: Item[] = page.rows;
    const last = next.at(-1)?.version ?? since;
    const { rows } = await c.query("SELECT version FROM accounts WHERE id = $1", [account]);
    return { version: last, changes: next, more: last < rows[0].version, refused };
  });
}

/** Two devices can change the same item while one of them is offline. Then the later
 * change stays, whichever arrives first. A device says how long ago a change was,
 * because its clock may be wrong. */
async function write(
  c: Parameters<Parameters<typeof transaction>[1]>[0],
  account: string,
  version: number,
  sent: Change[],
  now: number,
) {
  const rows = sent.map(({ age, ...change }, n) => ({
    ...change,
    n,
    at: age === null ? null : new Date(now - Math.min(TEN_YEARS, Math.max(0, age))),
  }));
  const written = await c.query(
    `WITH sent AS (
       SELECT s.*, i.version AS current, i.edited_at
       FROM jsonb_to_recordset($3::jsonb)
         AS s(n int, kind text, id text, value jsonb, base bigint, at timestamptz)
       LEFT JOIN items i ON i.account_id = $1 AND i.kind = s.kind AND i.id = s.id
     )
     INSERT INTO items (account_id, kind, id, value, version, edited_at)
     SELECT $1, kind, id, value, $2 + row_number() OVER (ORDER BY n),
            greatest(coalesce(at, 'epoch'), edited_at)
     FROM sent
     -- It isn't there yet, or the device knew it as it is, or its change is later.
     -- Also if the value is the same: an older change must not win afterwards.
     WHERE current IS NULL OR base = current OR at > edited_at
     ON CONFLICT (account_id, kind, id) DO UPDATE
       SET value = excluded.value, version = excluded.version, edited_at = excluded.edited_at
     RETURNING kind, id, value IS NULL AS deleted`,
    [account, version, JSON.stringify(rows)],
  );
  if (!written.rowCount) return;
  await c.query("UPDATE accounts SET version = version + $2 WHERE id = $1", [
    account,
    written.rowCount,
  ]);
  const gone = written.rows.filter((row) => row.kind === "ride" && row.deleted);
  if (gone.length)
    await c.query("DELETE FROM recordings WHERE account_id = $1 AND ride_id = ANY($2)", [
      account,
      gone.map((row) => row.id),
    ]);
}

export const RIDE = /^[\w-]{1,100}$/;

/** A ride never changes after it was saved, so the first one stays. */
export async function saveRecording(
  db: Database,
  account: string,
  ride: string,
  data: Buffer,
  quota: number,
) {
  if (data[0] !== 0x1f || data[1] !== 0x8b) throw new Refused(400, "Unreadable request");
  if ((await used(db, account)).bytes + data.length > quota) throw new Refused(413, FULL);
  await db.query(
    "INSERT INTO recordings (account_id, ride_id, data) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
    [account, ride, data],
  );
}

export async function loadRecording(db: Database, account: string, ride: string): Promise<Buffer> {
  const { rows } = await db.query(
    "SELECT data FROM recordings WHERE account_id = $1 AND ride_id = $2",
    [account, ride],
  );
  if (!rows.length) throw new Refused(404, "This ride isn’t in your account");
  return rows[0].data;
}
