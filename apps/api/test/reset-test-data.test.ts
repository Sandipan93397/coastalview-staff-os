import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import os from "os";
import { MemoryDbClient } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { RESET_REGISTRY } from "../src/db/reset-registry.js";
import { getIstDateString, runResetTestData } from "../src/tools/reset-test-data.js";

async function createThrowawayEnv() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "coastal-reset-test-"));
  const dataFile = path.join(tmpDir, "throwaway_test.json");
  const vaultDir = path.join(tmpDir, "vault");
  const backupDir = path.join(tmpDir, "backups");

  const db = new MemoryDbClient(dataFile);
  await seedDatabase(db);

  // Add real staff accounts + a demo user
  const roleMap = new Map(db.data.roles.map(r => [r.name, r.id]));
  const realRoles = ["owner", "manager", "reception", "waiter", "cook", "housekeeping"];
  for (let i = 0; i < realRoles.length; i++) {
    const r = realRoles[i];
    if (!db.data.users.some(u => u.role_id === roleMap.get(r))) {
      db.data.users.push({
        id: `usr_real_${r}`,
        username: `real_${r}`,
        email: `${r}@coastalview.test`,
        full_name: `Real ${r}`,
        password_hash: "$argon2id$v=19$m=65536,t=3,p=1$fakehash",
        role_id: roleMap.get(r)!,
        is_active: true,
        totp_enabled: r === "owner" || r === "manager",
        created_at: new Date().toISOString()
      } as any);
    }
  }
  db.data.users.push({
    id: "demo_waiter_1",
    username: "demo_waiter",
    email: "waiter@demo.local",
    full_name: "Demo Waiter",
    password_hash: "x",
    role_id: roleMap.get("waiter")!,
    is_active: true,
    created_at: new Date().toISOString()
  } as any);

  // Seed test activity across CLEAR tables
  db.data.guests.push({ id: "gst_1", full_name: "Test Guest", mobile: "9999999999", created_at: new Date().toISOString() } as any);
  db.data.reservations.push({ id: "res_1", guest_id: "gst_1", status: "confirmed", created_at: new Date().toISOString() } as any);
  db.data.stays.push({ id: "sty_1", guest_id: "gst_1", room_id: db.data.rooms[0].id, status: "active", check_in_date: "2026-12-01", check_out_date: "2026-12-03", created_at: new Date().toISOString() } as any);
  db.data.invoices.push({ id: "inv_1", invoice_number: "CV/2026-27/000001", sequence_number: 1, financial_year: "2026-27", total_paise: 300000, created_at: new Date().toISOString() } as any);
  db.data.externalPayments.push({ id: "pay_1", amount_paise: 300000, created_at: new Date().toISOString() } as any);
  db.data.orders.push({ id: "ord_1", order_number: "KOT-20261204-001", status: "placed", total_paise: 50000, created_at: new Date().toISOString() } as any);
  db.data.kots.push({ id: "kot_1", order_id: "ord_1", kot_number: "KOT-20261204-001", status: "new", created_at: new Date().toISOString() } as any);
  db.data.alarms.push({ id: "alm_1", title: "Test Alarm", status: "active", created_at: new Date().toISOString() } as any);
  (db.data.expenses = db.data.expenses || []).push({ id: "exp_1", date: "2026-12-04", category_id: "c1", category_name: "Misc", vendor_name: "V", amount_paise: 1000, gst_paise: 0, payment_mode: "cash", created_at: new Date().toISOString() } as any);
  (db.data.stockLedger = db.data.stockLedger || []).push({ id: "sl_1", inventory_item_id: "item_1", delta_base: 100, created_at: new Date().toISOString() } as any);
  db.data.userSessions.push({ id: "ses_1", user_id: "usr_real_owner", token_hash: "abc", is_revoked: false, created_at: new Date().toISOString() } as any);

  // Dirty room, busy table, on-duty staff
  db.data.rooms[0].status = "occupied";
  db.data.rooms[0].housekeeping_status = "dirty";
  if (db.data.restaurantTables[0]) {
    db.data.restaurantTables[0].status = "busy";
    db.data.restaurantTables[0].current_order_id = "ord_1";
  }
  db.data.staffStatuses = [
    { user_id: db.data.users[0].id, on_duty: true, status: "BUSY", manual_flag: false, updated_at: new Date().toISOString() } as any
  ];

  // Seed vault files
  fs.mkdirSync(path.join(vaultDir, "invoices"), { recursive: true });
  fs.mkdirSync(path.join(vaultDir, "stays"), { recursive: true });
  fs.writeFileSync(path.join(vaultDir, "invoices", "inv_1.pdf"), "%PDF-1.4 test");
  fs.writeFileSync(path.join(vaultDir, "stays", "id_1.jpg"), "fakejpg");

  db.save();

  return { tmpDir, dataFile, vaultDir, backupDir };
}

describe("Safe Reset Test Data Tool", () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    for (const d of dirsToClean.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("1. Registry completeness: every DatabaseState key and SQL migration table is classified", () => {
    const freshDb = new MemoryDbClient(":memory:");
    const dbKeys = Object.keys(freshDb.data);
    const registeredJsonKeys = new Set(RESET_REGISTRY.map(r => r.jsonKey).filter(Boolean));
    for (const k of dbKeys) {
      expect(registeredJsonKeys.has(k), `Unclassified DatabaseState key: ${k}`).toBe(true);
    }

    const migrationsDir = path.resolve(process.cwd(), "../../infra/migrations");
    const altMigrationsDir = path.resolve(process.cwd(), "infra/migrations");
    const migDir = fs.existsSync(migrationsDir) ? migrationsDir : altMigrationsDir;
    const sqlFiles = fs.readdirSync(migDir).filter(f => f.endsWith(".sql"));
    const registeredPgTables = new Set(RESET_REGISTRY.map(r => r.pgTable).filter(Boolean));

    for (const file of sqlFiles) {
      const sql = fs.readFileSync(path.join(migDir, file), "utf8");
      const matches = sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-zA-Z0-9_]+)/gi);
      for (const m of matches) {
        const tbl = m[1];
        expect(registeredPgTables.has(tbl), `Unclassified PostgreSQL table in ${file}: ${tbl}`).toBe(true);
      }
    }
  });

  it("2. Dry run makes zero changes to DB or vault files", async () => {
    const envCtx = await createThrowawayEnv();
    dirsToClean.push(envCtx.tmpDir);
    const beforeBytes = fs.readFileSync(envCtx.dataFile, "utf8");

    const report = await runResetTestData({
      preset: "keep-setup",
      apply: false,
      dataFilePath: envCtx.dataFile,
      vaultDir: envCtx.vaultDir,
      backupRootDir: envCtx.backupDir,
      env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" }
    });

    expect(report.mode).toBe("dry-run");
    expect(report.totalRowsToDelete).toBeGreaterThan(0);
    expect(report.filesToDeleteCount).toBe(2);
    expect(fs.readFileSync(envCtx.dataFile, "utf8")).toBe(beforeBytes);
    expect(fs.existsSync(path.join(envCtx.vaultDir, "invoices", "inv_1.pdf"))).toBe(true);
  });

  it("3. Apply keep-setup clears test data, keeps setup & real staff, resets states/counters, increments dataEpoch, and is idempotent", async () => {
    const envCtx = await createThrowawayEnv();
    dirsToClean.push(envCtx.tmpDir);
    const targetName = path.basename(envCtx.dataFile);
    const istDate = getIstDateString();

    const report = await runResetTestData({
      preset: "keep-setup",
      apply: true,
      dataFilePath: envCtx.dataFile,
      vaultDir: envCtx.vaultDir,
      backupRootDir: envCtx.backupDir,
      env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" },
      confirmInput: { dbName: targetName, preset: "keep-setup", dateIst: istDate }
    });

    expect(report.mode).toBe("applied");
    expect(report.backupVerified).toBe(true);
    expect(report.verificationPassed).toBe(true);
    expect(report.newDataEpoch).toBe(report.previousDataEpoch + 1);

    const afterDb = new MemoryDbClient(envCtx.dataFile);

    expect(afterDb.data.guests.length).toBe(0);
    expect(afterDb.data.reservations.length).toBe(0);
    expect(afterDb.data.stays.length).toBe(0);
    expect(afterDb.data.invoices.length).toBe(0);
    expect(afterDb.data.orders.length).toBe(0);
    expect(afterDb.data.userSessions.length).toBe(0);
    expect(afterDb.data.auditLogs.length).toBe(1);
    expect(afterDb.data.users.some(u => u.id === "demo_waiter_1")).toBe(false);
    expect(afterDb.data.rooms.every(r => r.status === "available")).toBe(true);
    expect(afterDb.data.restaurantTables.every(t => t.status === "free" && !t.current_order_id)).toBe(true);
    expect(afterDb.data.staffStatuses!.every(s => !s.on_duty && s.status === "OFF_DUTY")).toBe(true);
    expect(afterDb.getNextInvoiceSequence("2026-27").sequenceNumber).toBe(1);
    expect(fs.existsSync(path.join(envCtx.vaultDir, "invoices", "inv_1.pdf"))).toBe(false);
    expect(fs.existsSync(path.join(envCtx.vaultDir, "stays", "id_1.jpg"))).toBe(false);

    // Idempotent second run
    const report2 = await runResetTestData({
      preset: "keep-setup",
      apply: true,
      dataFilePath: envCtx.dataFile,
      vaultDir: envCtx.vaultDir,
      backupRootDir: envCtx.backupDir,
      env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" },
      confirmInput: { dbName: targetName, preset: "keep-setup", dateIst: istDate }
    });
    expect(report2.verificationPassed).toBe(true);
    expect(report2.newDataEpoch).toBe(report.newDataEpoch + 1);
  });

  it("4. keep-setup-and-guests preserves guests and stay ID files while clearing billing/stays", async () => {
    const envCtx = await createThrowawayEnv();
    dirsToClean.push(envCtx.tmpDir);

    const report = await runResetTestData({
      preset: "keep-setup-and-guests",
      apply: true,
      dataFilePath: envCtx.dataFile,
      vaultDir: envCtx.vaultDir,
      backupRootDir: envCtx.backupDir,
      env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" },
      confirmInput: { dbName: path.basename(envCtx.dataFile), preset: "keep-setup-and-guests", dateIst: getIstDateString() }
    });

    expect(report.verificationPassed).toBe(true);
    const afterDb = new MemoryDbClient(envCtx.dataFile);
    expect(afterDb.data.guests.length).toBeGreaterThanOrEqual(1);
    expect(afterDb.data.guests.some(g => g.id === "gst_1")).toBe(true);
    expect(afterDb.data.stays.length).toBe(0);
    expect(afterDb.data.invoices.length).toBe(0);
    expect(fs.existsSync(path.join(envCtx.vaultDir, "stays", "id_1.jpg"))).toBe(true);
    expect(fs.existsSync(path.join(envCtx.vaultDir, "invoices", "inv_1.pdf"))).toBe(false);
  });

  it("5. full-factory keeps only Owner and requires extra confirmation phrase", async () => {
    const envCtx = await createThrowawayEnv();
    dirsToClean.push(envCtx.tmpDir);

    await expect(
      runResetTestData({
        preset: "full-factory",
        apply: true,
        dataFilePath: envCtx.dataFile,
        vaultDir: envCtx.vaultDir,
        backupRootDir: envCtx.backupDir,
        env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" },
        confirmInput: { dbName: path.basename(envCtx.dataFile), preset: "full-factory", dateIst: getIstDateString() }
      })
    ).rejects.toThrow(/Confirmation failed/);

    const report = await runResetTestData({
      preset: "full-factory",
      apply: true,
      dataFilePath: envCtx.dataFile,
      vaultDir: envCtx.vaultDir,
      backupRootDir: envCtx.backupDir,
      env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" },
      confirmInput: {
        dbName: path.basename(envCtx.dataFile),
        preset: "full-factory",
        dateIst: getIstDateString(),
        factoryPhrase: "RESET FACTORY DEFAULTS"
      }
    });
    expect(report.verificationPassed).toBe(true);
    const afterDb = new MemoryDbClient(envCtx.dataFile);
    expect(afterDb.data.rooms.length).toBe(0);
    expect(afterDb.data.users.length).toBeGreaterThanOrEqual(1);
  });

  it("6. Safety refusals: production env, prod DB name, missing ALLOW_DATA_RESET, bad confirmation, backup failure, mid-tx failure", async () => {
    const envCtx = await createThrowawayEnv();
    dirsToClean.push(envCtx.tmpDir);
    const before = fs.readFileSync(envCtx.dataFile, "utf8");

    await expect(
      runResetTestData({ dataFilePath: envCtx.dataFile, env: { APP_ENV: "production", ALLOW_DATA_RESET: "true" } })
    ).rejects.toThrow(/APP_ENV=production/);

    await expect(
      runResetTestData({ dataFilePath: envCtx.dataFile, env: { APP_ENV: "development" } })
    ).rejects.toThrow(/ALLOW_DATA_RESET/);

    await expect(
      runResetTestData({
        dataFilePath: path.join(envCtx.tmpDir, "coastalview_prod.json"),
        env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" }
      })
    ).rejects.toThrow(/production blocklist/);

    await expect(
      runResetTestData({
        apply: true,
        dataFilePath: envCtx.dataFile,
        vaultDir: envCtx.vaultDir,
        backupRootDir: envCtx.backupDir,
        simulateBackupFailure: true,
        env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" },
        confirmInput: { dbName: path.basename(envCtx.dataFile), preset: "keep-setup", dateIst: getIstDateString() }
      })
    ).rejects.toThrow(/Pre-reset backup failed/);

    await expect(
      runResetTestData({
        apply: true,
        dataFilePath: envCtx.dataFile,
        vaultDir: envCtx.vaultDir,
        backupRootDir: envCtx.backupDir,
        simulateMidTransactionFailure: true,
        env: { APP_ENV: "development", ALLOW_DATA_RESET: "true" },
        confirmInput: { dbName: path.basename(envCtx.dataFile), preset: "keep-setup", dateIst: getIstDateString() }
      })
    ).rejects.toThrow(/Simulated mid-transaction failure/);

    expect(fs.readFileSync(envCtx.dataFile, "utf8")).toBe(before);
  });

  it("7. Privilege separation: coastalview_app remains append-only; only coastalview_reset_maint gets DELETE", () => {
    const rootDir = fs.existsSync(path.resolve(process.cwd(), "infra"))
      ? process.cwd()
      : path.resolve(process.cwd(), "../..");
    const appPrivSql = fs.readFileSync(path.join(rootDir, "infra/postgres/roles_and_privileges.sql"), "utf8");
    const maintSql = fs.readFileSync(path.join(rootDir, "infra/postgres/reset_maintenance_role.sql"), "utf8");

    expect(appPrivSql).toContain("REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM coastalview_app");
    expect(appPrivSql).toContain("REVOKE UPDATE, DELETE, TRUNCATE ON TABLE invoices FROM coastalview_app");
    expect(appPrivSql).toContain("REVOKE UPDATE, DELETE, TRUNCATE ON TABLE external_payments FROM coastalview_app");
    expect(maintSql).toContain("GRANT DELETE ON TABLE audit_logs, invoices, external_payments, stock_ledger TO coastalview_reset_maint");
  });
});
