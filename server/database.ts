import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

// Versions and counts stay far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export type Database = pg.Pool;
export type Connection = pg.PoolClient;

export const connect = (url: string): Database =>
  new pg.Pool({ connectionString: url, max: 10, statement_timeout: 30_000 });

/** Applies every change, or none of them. */
export async function transaction<T>(db: Database, work: (c: Connection) => Promise<T>) {
  const connection = await db.connect();
  let broken: Error | undefined;
  try {
    await connection.query("BEGIN");
    const result = await work(connection);
    await connection.query("COMMIT");
    return result;
  } catch (e) {
    await connection.query("ROLLBACK").catch((error) => (broken = error));
    throw e;
  } finally {
    connection.release(broken);
  }
}

/** Runs the files in migrations/ that this database hasn't had. */
export async function migrate(db: Database) {
  const folder = new URL("migrations/", import.meta.url);
  const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
  return transaction(db, async (c) => {
    // Two servers can start at the same time.
    await c.query("SELECT pg_advisory_xact_lock(18733)");
    await c.query(
      "CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())",
    );
    const { rows } = await c.query("SELECT name FROM migrations");
    const done = new Set(rows.map((row) => row.name));
    const next = files.filter((name) => !done.has(name));
    for (const name of next) {
      await c.query(await readFile(new URL(name, folder), "utf8"));
      await c.query("INSERT INTO migrations (name) VALUES ($1)", [name]);
    }
    return next;
  });
}
