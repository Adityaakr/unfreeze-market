import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// NUMERIC comes back as a string (exact); int8 as string too. Leave both as strings.
export type Db = pg.Pool;

export function createPool(url: string): Db {
  const ssl = /sslmode=require|railway|rlwy\.net/.test(url) && !/sslmode=disable/.test(url) && !/\.railway\.internal/.test(url)
    ? { rejectUnauthorized: false }
    : undefined;
  return new pg.Pool({ connectionString: url, max: 5, ssl });
}

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

export async function migrate(db: Db): Promise<string[]> {
  await db.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name));
  const applied: string[] = [];
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const client = await db.connect();
    try {
      await client.query("begin");
      await client.query(readFileSync(join(MIGRATIONS, f), "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [f]);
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

/** Multi-row insert in chunks. `rows` are arrays in column order. */
export async function insertMany(db: Db | pg.PoolClient, table: string, columns: string[], rows: unknown[][], suffix = ""): Promise<number> {
  const per = Math.max(1, Math.floor(30000 / columns.length));
  let n = 0;
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const params: unknown[] = [];
    const values = chunk.map((r) => {
      const ph = r.map((v) => {
        params.push(v);
        return `$${params.length}`;
      });
      return `(${ph.join(",")})`;
    });
    await db.query(`insert into ${table} (${columns.join(",")}) values ${values.join(",")} ${suffix}`, params);
    n += chunk.length;
  }
  return n;
}
