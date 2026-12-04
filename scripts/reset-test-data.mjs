#!/usr/bin/env node
/**
 * Safe "Reset Test Data" CLI
 * Dry-run by default. Never runs in production or without ALLOW_DATA_RESET=true.
 *
 * Usage:
 *   node scripts/reset-test-data.mjs [--preset keep-setup|keep-setup-and-guests|full-factory|custom] [--config path] [--clear-devices] [--apply]
 */
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
// Load env from root .env if present
try {
  const dotenv = require("dotenv");
  dotenv.config({ path: path.resolve(process.cwd(), ".env") });
} catch {}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : undefined;
  };
  const preset = getArg("--preset") || "keep-setup";
  const customConfigPath = getArg("--config");
  const dataFilePath = getArg("--data-file");
  const apply = args.includes("--apply");
  const clearDevices = args.includes("--clear-devices");

  // Import compiled or tsx-loaded module
  const { runResetTestData } = await import("../apps/api/src/tools/reset-test-data.ts");
  let pgPool = null;
  if (process.env.DATABASE_DIALECT === "postgres" && process.env.DATABASE_URL) {
    const pgMod = await import("pg");
    const Pool = pgMod.default?.Pool || pgMod.Pool;
    pgPool = new Pool({ connectionString: process.env.DATABASE_URL });
  }
  try {
    const report = await runResetTestData({
      preset,
      customConfigPath,
      dataFilePath,
      pgPool,
      apply,
      clearDevices,
      interactivePrompt: apply
    });

    console.log(`\n=== COASTAL VIEW RESET TEST DATA (${report.mode.toUpperCase()}) ===`);
    console.log(`Target: ${report.targetName} (${report.dialect}) | Preset: ${report.preset} | IST Date: ${report.istDate}`);
    console.log(`Data Epoch: ${report.previousDataEpoch} -> ${report.newDataEpoch}`);
    console.log(`Vault files to delete: ${report.filesToDeleteCount} (${report.filesToDeleteBytes} bytes)\n`);

    console.log("Table / Collection Plan:");
    for (const t of report.tables) {
      console.log(
        `  [${t.action.padEnd(5)}] ${t.name.padEnd(28)} current=${String(t.currentRows).padStart(4)}  delete=${String(t.wouldDeleteRows).padStart(4)}  keep=${String(t.wouldKeepRows).padStart(4)}`
      );
    }

    console.log("\nCounters to Reset:");
    for (const c of report.countersToReset) console.log(`  - ${c}`);

    if (report.backupDir) {
      console.log(`\nBackup verified at: ${report.backupDir}`);
      console.log(`Restore command: node scripts/restore.js "${path.join(report.backupDir, path.basename(report.targetName) + ".enc")}"`);
    }

    if (report.verificationDetails) {
      console.log(`\nVerification (${report.verificationPassed ? "PASSED" : "FAILED"}):`);
      for (const v of report.verificationDetails) console.log(`  - ${v}`);
    }

    console.log("\nPost-Reset Checklist:");
    for (const item of report.postResetChecklist) console.log(`  ${item}`);

    if (report.mode === "applied" && !report.verificationPassed) {
      process.exit(1);
    }
  } finally {
    if (pgPool) await pgPool.end().catch(() => {});
  }
}

main().catch(err => {
  console.error(`\n[RESET ABORTED] ${err.message}`);
  process.exit(1);
});
