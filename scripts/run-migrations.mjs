#!/usr/bin/env node
/**
 * Forward-only PostgreSQL migration runner with SHA-256 checksum tracking.
 * Usage:
 *   DATABASE_URL=postgres://... node scripts/run-migrations.mjs
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { Pool } = require("pg");

const MIGRATIONS_DIR = path.resolve(process.cwd(), "infra/migrations");
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("FATAL: DATABASE_URL environment variable is required.");
  process.exit(1);
}

async function run() {
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum_sha256 TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => /^\d+_.*\.sql$/i.test(f) && !/_rollback\.sql$/i.test(f))
      .sort();

    for (const file of files) {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      const sql = fs.readFileSync(fullPath, "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");

      const existing = await client.query(
        "SELECT checksum_sha256 FROM schema_migrations WHERE version = $1",
        [file]
      );

      if (existing.rows.length > 0) {
        if (existing.rows[0].checksum_sha256 !== checksum) {
          throw new Error(
            `Checksum mismatch for already-applied migration ${file}. Forward-only migrations cannot be edited after apply.`
          );
        }
        console.log(`[SKIP] ${file} (already applied)`);
        continue;
      }

      console.log(`[APPLY] ${file}...`);
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (version, checksum_sha256) VALUES ($1, $2)",
        [file, checksum]
      );
      console.log(`[OK] ${file}`);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error("[MIGRATION FAILED]:", err.message);
  process.exit(1);
});
