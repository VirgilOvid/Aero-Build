// backup/backup.sh with a database, and a bucket that only this test has.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect } from "../database.ts";
import { pack, start, type Aero } from "./aero.ts";

const ADMIN = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/postgres";
/** PostgreSQL doesn't start as root, and its version has to fit. So this can be another
 * command for the same script, such as `docker run`. */
const COMMAND = process.env.BACKUP ?? fileURLToPath(new URL("../../backup/backup.sh", import.meta.url));

const files = new Map<string, Buffer>();
const bucket = createServer(async (req, res) => {
  const body = Buffer.concat(await req.toArray());
  const name = `${req.headers.host!.split(".")[0]}${req.url}`;
  const signed = req.headers.authorization?.startsWith("AWS4-HMAC-SHA256 Credential=the-key/");
  const hash = createHash("sha256").update(body).digest("hex");
  if (!signed || (req.method === "PUT" && req.headers["x-amz-content-sha256"] !== hash)) res.statusCode = 403;
  else if (req.method === "PUT") files.set(name, body);
  else if (!files.has(name)) res.statusCode = 404;
  else res.setHeader("Last-Modified", "Fri, 01 Jan 2027 10:00:00 GMT").write(files.get(name));
  res.end();
});

let aero: Aero;
const admin = connect(ADMIN);
const target = "aero_restore_" + crypto.randomUUID().replaceAll("-", "");
const address = (name: string) => Object.assign(new URL(ADMIN), { pathname: "/" + name }).href;
before(async () => {
  aero = await start();
  await admin.query(`CREATE DATABASE ${target}`);
  await new Promise<void>((resolve) => bucket.listen(0, "127.0.0.1", resolve));
});
after(async () => {
  bucket.close();
  await aero.stop();
  await admin.query(`DROP DATABASE ${target}`);
  await admin.end();
});

async function backup(...args: string[]) {
  const { rows } = await aero.db.query("SELECT current_database() AS name");
  const [command, ...first] = COMMAND.split(" ");
  const env = {
    ...process.env,
    DATABASE_URL: address(rows[0].name),
    TARGET_URL: address(target),
    BUCKET: "copies",
    ENDPOINT: `http://localhost:${(bucket.address() as AddressInfo).port}`,
    ACCESS_KEY_ID: "the-key",
    SECRET_ACCESS_KEY: "the-secret",
  };
  return new Promise<{ ok: boolean; out: string }>((resolve) =>
    execFile(command!, [...first, ...args], { env }, (error, stdout, stderr) =>
      resolve({ ok: !error, out: stdout + stderr }),
    ),
  );
}
const TABLES = ["accounts", "devices", "items", "recordings", "logins", "codes", "migrations"];
const content = async (db: Aero["db"]) =>
  Promise.all(TABLES.map(async (t) => (await db.query(`SELECT t::text FROM ${t} t ORDER BY 1`)).rows));

test("a day's copy brings everything back", async () => {
  // Without accounts, something is wrong, and no older copy may go.
  const empty = await backup("save");
  assert.ok(!empty.ok && empty.out.includes("The database has no accounts"), empty.out);
  assert.equal(files.size, 0);

  const { key } = await aero.signUp("rider@example.com");
  const edited = Date.now();
  await aero.good("PUT", "/v1/recordings/ride-1", pack({ samples: [[1, 200, 140, 90]] }), key);
  await aero.db.query(
    `INSERT INTO items SELECT id, 'favorites', 'größe "1"', '{"on": true}'::jsonb, 1, to_timestamp($1 / 1000.0) FROM accounts
     UNION ALL SELECT id, 'favorites', 'gone', NULL, 2, now() FROM accounts`,
    [edited],
  );
  const saved = await backup("save");
  assert.match(saved.out, /^Saved accounts-\d\d\.dump: 1 accounts, \d+ bytes\n$/);
  assert.ok(saved.ok);
  assert.equal(files.size, 1);
  assert.match([...files.keys()][0]!, /^copies\/accounts-\d\d\.dump$/);
  assert.ok(!saved.out.includes("the-secret"));

  const before = await content(aero.db);
  const restored = await backup("restore", "0");
  assert.ok(restored.ok, restored.out);
  const db = connect(address(target));
  assert.deepEqual(await content(db), before);
  assert.ok(before.slice(0, 4).every((rows) => rows.length));
  await db.end();

  // Never over a database that's in use, and never a copy that isn't there.
  const again = await backup("restore", "0");
  assert.ok(!again.ok && again.out.includes("TARGET_URL isn't empty"), again.out);
  for (const days of ["30", "x", ""]) assert.ok(!(await backup("restore", days)).ok);
});

test("a copy that isn't there changes nothing", async () => {
  await admin.query(`DROP DATABASE ${target}`);
  await admin.query(`CREATE DATABASE ${target}`);
  const { ok, out } = await backup("restore", "7");
  assert.ok(!ok && out.includes("404"), out);
});
