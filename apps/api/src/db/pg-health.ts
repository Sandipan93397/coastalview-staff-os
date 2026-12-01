import pg from "pg";
import { config } from "../config/env.js";

const { Pool } = pg;

let pgPool: pg.Pool | null = null;

function getPool(): pg.Pool {
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: config.DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 10000
    });
  }
  return pgPool;
}

export async function checkPostgresHealth(): Promise<{ ok: boolean; migrationsApplied?: number; error?: string }> {
  try {
    const pool = getPool();
    await pool.query("SELECT 1");
    let migrationsApplied = 0;
    try {
      const mRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM schema_migrations");
      migrationsApplied = mRes.rows?.[0]?.cnt ?? 0;
    } catch {
      // schema_migrations may not exist yet before first migration run
    }
    return { ok: true, migrationsApplied };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
