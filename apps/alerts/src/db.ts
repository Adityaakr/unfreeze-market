import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

export type Db = pg.Pool;

export function createPool(url: string): Db {
  const ssl =
    /sslmode=require|railway|rlwy\.net/.test(url) && !/sslmode=disable/.test(url) && !/\.railway\.internal/.test(url)
      ? { rejectUnauthorized: false }
      : undefined;
  return new pg.Pool({ connectionString: url, max: 4, ssl });
}

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

/** Applies migrations/*.sql once each. Tracked in its own table so it never collides with the recorder's. */
export async function migrate(db: Db): Promise<string[]> {
  await db.query(
    "create table if not exists alert_schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await db.query<{ name: string }>("select name from alert_schema_migrations")).rows.map((r) => r.name));
  const applied: string[] = [];
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const client = await db.connect();
    try {
      await client.query("begin");
      await client.query(readFileSync(join(MIGRATIONS, f), "utf8"));
      await client.query("insert into alert_schema_migrations (name) values ($1)", [f]);
      await client.query("commit");
      applied.push(f);
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally {
      client.release();
    }
  }
  return applied;
}
