// The rider's login to another service, the same on every device. The database only has it
// encrypted, and the key for that is not in the database, so a copy of the database
// opens nothing. Whoever runs the server can still read it.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Database } from "./database.ts";
import { transaction } from "./database.ts";
import { Refused } from "./refused.ts";

export const SERVICE = /^[a-z]{1,20}$/;
const LOGIN = /^[\x21-\x7e]{1,2000}$/;
const NONCE = 12;
const TAG = 16;

export type Seal = ReturnType<typeof createSeal>;

/** `place` is part of the seal: in another account's row it doesn't open. */
export function createSeal(secret: string) {
  if (secret.length < 32) throw Error("LOGIN_SECRET needs 32 characters or more");
  const key = createHash("sha256").update(secret).digest();
  return {
    close(text: string, place: string) {
      const nonce = randomBytes(NONCE);
      const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(place));
      const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), data]);
    },
    /** Undefined if it was closed with another secret. */
    open(sealed: Buffer, place: string) {
      try {
        const cipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, NONCE), { authTagLength: TAG })
          .setAAD(Buffer.from(place))
          .setAuthTag(sealed.subarray(NONCE, NONCE + TAG));
        return cipher.update(sealed.subarray(NONCE + TAG), undefined, "utf8") + cipher.final("utf8");
      } catch {
        return undefined;
      }
    },
  };
}

export type Login = {
  /** 0 if the account has none. */
  version: number;
  /** Only if the device has another version. null if the rider disconnected it. */
  login?: string | null;
};

const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** `since` is the version that the device has. With `login`, the device also sends its own,
 * and `age` as in sync.ts: milliseconds since the rider changed it, or null to only fill in
 * what the account doesn't have. */
export function shareLogin(
  db: Database,
  seal: Seal,
  account: string,
  service: string,
  body: any,
  now: number,
): Promise<Login> {
  const { since, login, age = null } = body ?? {};
  const good =
    whole(since) &&
    (login === undefined || login === null || (typeof login === "string" && LOGIN.test(login))) &&
    (age === null || (Number.isFinite(age) && Math.abs(age) < 1e12));
  if (!good) throw new Refused(400, "Unreadable request");
  const place = account + "/" + service;
  return transaction(db, async (c) => {
    // One device at a time, as in sync.ts.
    const found = await c.query("SELECT FROM accounts WHERE id = $1 FOR UPDATE", [account]);
    if (!found.rowCount) throw new Refused(401, "Sign in again");
    const { rows } = await c.query(
      "SELECT sealed, version, edited_at FROM logins WHERE account_id = $1 AND service = $2",
      [account, service],
    );
    const [row] = rows;
    let version: number = row?.version ?? 0;
    let current: string | null | undefined = row?.sealed ? seal.open(row.sealed, place) : row && null;
    const at = new Date(age === null ? 0 : now - Math.max(0, age));
    // The account has nothing that opens, or the device knew it as it is, or its change is later.
    if (
      login !== undefined &&
      (current === undefined || (age !== null && (since === version || at > row.edited_at)))
    ) {
      version++;
      current = login as string | null;
      await c.query(
        `INSERT INTO logins (account_id, service, sealed, version, edited_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (account_id, service) DO UPDATE SET sealed = excluded.sealed,
           version = excluded.version, edited_at = greatest(excluded.edited_at, logins.edited_at)`,
        [account, service, login === null ? null : seal.close(login, place), version, at],
      );
    }
    if (current === undefined) return { version: 0 };
    return { version, ...(version !== since && { login: current }) };
  });
}
