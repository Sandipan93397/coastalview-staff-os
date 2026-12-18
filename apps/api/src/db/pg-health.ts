import pg from "pg";
import { config } from "../config/env.js";
import { getPostgresStoreHealth } from "./pg-store.js";

const { Pool } = pg;

export interface PostgresHealthResult {
  ok: boolean;
  migrationsApplied?: number;
  error?: string;
  cached?: boolean;
  backoffActive?: boolean;
}

let pgPool: pg.Pool | null = null;
let cachedHealth: { result: PostgresHealthResult; recordedAtMs: number } | null = null;
let inFlightHealthCheck: Promise<PostgresHealthResult> | null = null;
let knownMigrationsApplied: number | undefined;

function getPool(): pg.Pool {
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: config.DATABASE_URL,
      max: 5,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 10000,
      allowExitOnIdle: true
    });
    pgPool.on("error", err => {
      console.warn("[PG-Health] Idle pool client error (recovered):", err.message);
    });
  }
  return pgPool;
}

export async function checkPostgresHealth(options?: {
  maxCacheMs?: number;
  force?: boolean;
}): Promise<PostgresHealthResult> {
  const storeHealth = getPostgresStoreHealth();
  if (storeHealth.backoffActive) {
    return {
      ok: false,
      backoffActive: true,
      error: storeHealth.quotaExceeded
        ? "Neon quota limit reached — retry backoff active (data safe in memory)"
        : "PostgreSQL reconnect backoff active"
    };
  }

  const maxCacheMs = options?.maxCacheMs ?? 60_000;
  const now = Date.now();
  if (!options?.force && cachedHealth) {
    const ttl = cachedHealth.result.ok ? maxCacheMs : Math.min(maxCacheMs, 30_000);
    if (now - cachedHealth.recordedAtMs < ttl) {
      return { ...cachedHealth.result, cached: true };
    }
  }

  if (inFlightHealthCheck) {
    return inFlightHealthCheck;
  }

  inFlightHealthCheck = (async () => {
    try {
      const pool = getPool();
      await pool.query("SELECT 1");
      if (knownMigrationsApplied === undefined) {
        try {
          const mRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM schema_migrations");
          knownMigrationsApplied = mRes.rows?.[0]?.cnt ?? 0;
        } catch {
          // schema_migrations may not exist yet before first migration run
        }
      }
      const result: PostgresHealthResult = { ok: true, migrationsApplied: knownMigrationsApplied ?? 0 };
      cachedHealth = { result, recordedAtMs: Date.now() };
      return result;
    } catch (err) {
      const result: PostgresHealthResult = { ok: false, error: (err as Error).message };
      cachedHealth = { result, recordedAtMs: Date.now() };
      return result;
    } finally {
      inFlightHealthCheck = null;
    }
  })();

  return inFlightHealthCheck;
}
