import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import type { Connection, Database } from "./database.ts";
import { transaction } from "./database.ts";
import { mails, type Send } from "./mail.ts";
import { Refused } from "./refused.ts";
import { used } from "./sync.ts";

// 32 MB and about 0.1 s for each guess. The numbers are in the hash, so that they
// can go up later.
const COST = { N: 2 ** 15, r: 8, p: 3 };

const derive = (password: string, salt: Buffer, cost: typeof COST) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 32, { ...cost, maxmem: 2 ** 26 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );

async function hash(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return [COST.N, COST.r, COST.p, salt.toString("base64"), key.toString("base64")].join("$");
}

async function matches(password: string, saved: string) {
  const [N, r, p, salt, key] = saved.split("$");
  const cost = { N: Number(N), r: Number(r), p: Number(p) };
  const given = await derive(password, Buffer.from(salt!, "base64"), cost);
  return timingSafeEqual(given, Buffer.from(key!, "base64"));
}
// Checked when there is no such account, so that the answer takes as long.
const nobody = hash(randomBytes(16).toString("hex"));

const sha256 = (text: string) => createHash("sha256").update(text).digest();

function readEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  // Also keeps out what an email service could read as a name or as two addresses.
  if (email.length > 254 || !/^[^\s@\0<>()[\]",;:\\]+@[^\s@\0<>()[\]",;:\\]+\.[\p{L}\p{N}-]{2,}$/u.test(email))
    throw new Refused(400, "Check your email address");
  return email;
}

function readPassword(value: unknown) {
  if (typeof value !== "string" || value.length < 10 || value.length > 200)
    throw new Refused(400, "Use a password of at least 10 characters");
  return value;
}

/** Signs a device in. Its key is shown once; the database has only the hash. */
async function addDevice(c: Pick<Connection, "query">, account: string, device: any) {
  const platform = device?.platform;
  if (platform !== "android" && platform !== "desktop")
    throw new Refused(400, "Unreadable request");
  const name = String(device.name ?? "").replace(/[^\p{L}\p{N} .()'’+-]/gu, "").trim().slice(0, 60);
  const key = randomBytes(32).toString("base64url");
  const { rows } = await c.query(
    "INSERT INTO devices (account_id, name, platform, key_hash) VALUES ($1, $2, $3, $4) RETURNING id",
    [account, name || (platform === "android" ? "Phone" : "Computer"), platform, sha256(key)],
  );
  return { key, device: rows[0].id as string, account };
}

export type Who = { account: string; device: string };

const CODE_LASTS = 15 * 60_000;
const CODE_TRIES = 5;

const taken = () => new Refused(409, "This email has an account. Sign in instead.");

export const forgetCodes = (db: Database, now = Date.now()) =>
  db.query("DELETE FROM codes WHERE expires_at < $1", [new Date(now)]);

/** Emails a code for a new account or a new password. An address with an account can't have
 * a new one, and hears that right away. `limit` counts what goes out by email. */
export async function sendCode(db: Database, body: any, send: Send, now: () => number, limit: () => void) {
  const email = readEmail(body?.email);
  const { rowCount: exists } = await db.query("SELECT FROM accounts WHERE email = $1", [email]);
  if (body?.for !== "account" && body?.for !== "password") throw new Refused(400, "Unreadable request");
  const forNew = body.for === "account";
  if (forNew && exists) throw taken();
  limit();
  if (!forNew && !exists) return send({ to: email, ...mails.unknown() });
  const code = String(randomInt(1e8)).padStart(8, "0");
  await forgetCodes(db, now());
  await db.query(
    `INSERT INTO codes (email, code_hash, expires_at) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE
       SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0`,
    [email, sha256(code), new Date(now() + CODE_LASTS)],
  );
  const shown = code.slice(0, 4) + " " + code.slice(4);
  await send({ to: email, ...(forNew ? mails.account(shown) : mails.password(shown)) });
}

/** Checks the code from the email. Returns what takes it away, so that it works once. */
async function checkCode(db: Database, email: string, given: unknown, now: () => number) {
  const wrong = new Refused(403, "That code isn’t right. Check it, or send a new one.");
  const hash = sha256(String(given ?? "").replace(/\D/g, ""));
  // Counts also when the rest fails.
  const { rows } = await db.query(
    `UPDATE codes SET tries = tries + 1 WHERE email = $1 AND expires_at > $2 AND tries < $3
     RETURNING code_hash`,
    [email, new Date(now()), CODE_TRIES],
  );
  if (!rows.length || !timingSafeEqual(rows[0].code_hash, hash)) throw wrong;
  return async (c: Connection) => {
    const { rowCount } = await c.query("DELETE FROM codes WHERE email = $1 AND code_hash = $2", [email, hash]);
    if (!rowCount) throw wrong;
  };
}

/** A new account, once the rider has the code from the email. */
export async function signUp(db: Database, body: any, now: () => number) {
  const email = readEmail(body?.email);
  const given = readPassword(body?.password);
  const useCode = await checkCode(db, email, body?.code, now);
  const password = await hash(given);
  return transaction(db, async (c) => {
    await useCode(c);
    const { rows } = await c.query(
      `INSERT INTO accounts (email, password, agreed_at) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING RETURNING id`,
      [email, password, body.agreed === true ? new Date(now()) : null],
    );
    if (!rows.length) throw taken();
    return addDevice(c, rows[0].id, body?.device);
  });
}

/** A new password for a rider who forgot the old one. Every device has to sign in again,
 * but for the one that asks. */
export async function recover(db: Database, body: any, now: () => number) {
  const email = readEmail(body?.email);
  const given = readPassword(body?.password);
  const useCode = await checkCode(db, email, body?.code, now);
  const password = await hash(given);
  return transaction(db, async (c) => {
    await useCode(c);
    const { rows } = await c.query("UPDATE accounts SET password = $2 WHERE email = $1 RETURNING id", [
      email,
      password,
    ]);
    if (!rows.length) throw new Refused(404, "There is no account any more. Create a new one.");
    await c.query("DELETE FROM devices WHERE account_id = $1", [rows[0].id]);
    return addDevice(c, rows[0].id, body?.device);
  });
}

export async function signIn(db: Database, body: any) {
  const email = readEmail(body?.email);
  const { rows } = await db.query("SELECT id, password FROM accounts WHERE email = $1", [email]);
  const good = await matches(String(body?.password ?? "").slice(0, 200), rows[0]?.password ?? (await nobody));
  if (!rows.length || !good) throw new Refused(401, "Wrong email or password");
  return addDevice(db, rows[0].id, body?.device);
}

/** The device that has this key. */
export async function known(db: Database, key: string): Promise<Who> {
  const { rows } = await db.query(
    "UPDATE devices SET seen_at = now() WHERE key_hash = $1 RETURNING id AS device, account_id AS account",
    [sha256(key)],
  );
  if (!rows.length) throw new Refused(401, "Sign in again");
  return rows[0];
}

export async function overview(db: Database, { account, device }: Who, quota: number) {
  const [{ rows: accounts }, { rows: devices }, { bytes }] = await Promise.all([
    db.query("SELECT email FROM accounts WHERE id = $1", [account]),
    db.query(
      `SELECT id, name, platform, seen_at AS seen, id = $2 AS here
       FROM devices WHERE account_id = $1 ORDER BY seen_at DESC`,
      [account, device],
    ),
    used(db, account),
  ]);
  if (!accounts.length) throw new Refused(401, "Sign in again");
  return { email: accounts[0].email, devices, used: bytes, quota };
}

export const signOut = (db: Database, { account }: Who, device: string) =>
  db.query("DELETE FROM devices WHERE account_id = $1 AND id::text = $2", [account, device]);

async function checkPassword(db: Database, account: string, given: unknown) {
  const { rows } = await db.query("SELECT email, password FROM accounts WHERE id = $1", [account]);
  if (!rows.length || !(await matches(String(given ?? "").slice(0, 200), rows[0].password)))
    throw new Refused(403, "Wrong password");
  return rows[0].email as string;
}

/** Signs out the other devices. Returns the address, which hears about it. */
export async function changePassword(db: Database, { account, device }: Who, body: any) {
  const given = readPassword(body?.password);
  const email = await checkPassword(db, account, body?.current);
  const password = await hash(given);
  await transaction(db, async (c) => {
    await c.query("UPDATE accounts SET password = $2 WHERE id = $1", [account, password]);
    await c.query("DELETE FROM devices WHERE account_id = $1 AND id <> $2", [account, device]);
  });
  return email;
}

/** Deletes the account and all its data. */
export async function close(db: Database, { account }: Who, body: any) {
  await checkPassword(db, account, body?.password);
  await db.query("DELETE FROM accounts WHERE id = $1", [account]);
}
