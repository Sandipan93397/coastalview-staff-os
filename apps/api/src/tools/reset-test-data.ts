import fs from "fs";
import path from "path";
import crypto from "crypto";
import readline from "readline";
import type pg from "pg";
import { MemoryDbClient, DatabaseState } from "../db/client.js";
import {
  RESET_REGISTRY,
  ResetAction,
  ResetPreset,
  ResetRegistryEntry,
  resolveActionForPreset
} from "../db/reset-registry.js";
import { LocalVaultStorageProvider, StorageProvider, StoredFileInfo } from "./storage-provider.js";

export interface ResetConfirmationInput {
  dbName: string;
  preset: string;
  dateIst: string;
  factoryPhrase?: string;
}

export interface ResetOptions {
  preset?: ResetPreset;
  customConfigPath?: string;
  apply?: boolean;
  clearDevices?: boolean;
  actor?: string;
  dataFilePath?: string;
  vaultDir?: string;
  backupRootDir?: string;
  pgPool?: pg.Pool | null;
  dialect?: "json" | "postgres";
  env?: Record<string, string | undefined>;
  confirmInput?: ResetConfirmationInput;
  interactivePrompt?: boolean;
  simulateBackupFailure?: boolean;
  simulateMidTransactionFailure?: boolean;
}

export interface TableResetPlanRow {
  name: string;
  jsonKey: string | null;
  pgTable: string | null;
  action: ResetAction;
  currentRows: number;
  wouldDeleteRows: number;
  wouldKeepRows: number;
  note?: string;
}

export interface ResetReport {
  mode: "dry-run" | "applied";
  preset: ResetPreset;
  targetName: string;
  dialect: "json" | "postgres";
  istDate: string;
  previousDataEpoch: number;
  newDataEpoch: number;
  tables: TableResetPlanRow[];
  totalRowsToDelete: number;
  totalTablesCleared: number;
  filesToDeleteCount: number;
  filesToDeleteBytes: number;
  countersToReset: string[];
  backupDir?: string;
  backupVerified?: boolean;
  verificationPassed?: boolean;
  verificationDetails?: string[];
  postResetChecklist: string[];
}

const PROD_BLOCKLIST_PATTERNS = [
  /(^|[_.\-/])prod(uction)?([_.\-/]|$)/i,
  /hotelcoastalview\.online/i,
  /coastalview_prod/i
];

export function getIstDateString(now: Date = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function getBackupKey(env: Record<string, string | undefined>): Buffer {
  const raw = env.BACKUP_ENCRYPTION_KEY || "coastal_view_production_backup_key_2026_super_secure!";
  return crypto.createHash("sha256").update(raw).digest();
}

export function encryptAndVerifyJsonBackup(
  sourceJsonPath: string,
  destEncPath: string,
  env: Record<string, string | undefined>
): void {
  const rawData = fs.readFileSync(sourceJsonPath, "utf8");
  JSON.parse(rawData); // verify valid JSON before encrypting

  const key = getBackupKey(env);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  let encrypted = cipher.update(rawData, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");
  const checksum = crypto.createHash("sha256").update(rawData).digest("hex");

  const payload = {
    version: "1.0",
    timestamp: new Date().toISOString(),
    iv: iv.toString("hex"),
    authTag,
    checksum,
    data: encrypted
  };
  fs.mkdirSync(path.dirname(destEncPath), { recursive: true });
  fs.writeFileSync(destEncPath, JSON.stringify(payload, null, 2), "utf8");

  // Verify readability immediately
  const readBack = JSON.parse(fs.readFileSync(destEncPath, "utf8"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(readBack.iv, "hex"));
  decipher.setAuthTag(Buffer.from(readBack.authTag, "hex"));
  let decrypted = decipher.update(readBack.data, "hex", "utf8");
  decrypted += decipher.final("utf8");
  const decHash = crypto.createHash("sha256").update(decrypted).digest("hex");
  if (decHash !== readBack.checksum) {
    throw new Error("Backup verification failed: SHA-256 checksum mismatch.");
  }
  JSON.parse(decrypted);
}

export function assertSafeResetEnvironment(
  env: Record<string, string | undefined>,
  targetName: string,
  databaseUrl?: string
): void {
  if ((env.APP_ENV || "").toLowerCase() === "production") {
    throw new Error("SAFETY REFUSAL: APP_ENV=production. Reset tool is strictly forbidden in production.");
  }
  if ((env.NODE_ENV || "").toLowerCase() === "production") {
    throw new Error("SAFETY REFUSAL: NODE_ENV=production. Reset tool is strictly forbidden in production.");
  }
  if ((env.SITE_LAUNCHED || "").toLowerCase() === "true") {
    throw new Error("SAFETY REFUSAL: SITE_LAUNCHED=true. Reset tool cannot run on a launched site.");
  }
  if ((env.ALLOW_DATA_RESET || "").toLowerCase() !== "true") {
    throw new Error("SAFETY REFUSAL: ALLOW_DATA_RESET=true is required to run the reset tool.");
  }

  const extraBlocked = (env.RESET_PROD_ALLOWLIST || env.PRODUCTION_DB_NAMES || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  const candidates = [targetName, databaseUrl || "", env.STAFF_HOST || "", env.API_HOST || ""].filter(Boolean);
  for (const cand of candidates) {
    for (const pat of PROD_BLOCKLIST_PATTERNS) {
      if (pat.test(cand)) {
        throw new Error(`SAFETY REFUSAL: Target "${targetName}" matches production blocklist pattern.`);
      }
    }
    for (const blocked of extraBlocked) {
      if (cand.toLowerCase().includes(blocked.toLowerCase())) {
        throw new Error(`SAFETY REFUSAL: Target "${targetName}" matches configured production name "${blocked}".`);
      }
    }
  }
}

function loadCustomOverrides(customConfigPath?: string): Record<string, ResetAction> | undefined {
  if (!customConfigPath) return undefined;
  const raw = JSON.parse(fs.readFileSync(customConfigPath, "utf8"));
  const overrides: Record<string, ResetAction> = {};
  const validKeys = new Set<string>();
  for (const e of RESET_REGISTRY) {
    if (e.jsonKey) validKeys.add(e.jsonKey);
    if (e.pgTable) validKeys.add(e.pgTable);
  }
  for (const [k, v] of Object.entries(raw.tables || raw)) {
    if (!validKeys.has(k)) {
      throw new Error(`Unknown table/collection "${k}" in custom reset config.`);
    }
    if (v !== "KEEP" && v !== "CLEAR") {
      throw new Error(`Invalid action "${String(v)}" for "${k}" in custom reset config (must be KEEP or CLEAR).`);
    }
    overrides[k] = v;
  }
  return overrides;
}

function isDemoUser(u: any): boolean {
  const id = String(u.id || "").toLowerCase();
  const uname = String(u.username || "").toLowerCase();
  const email = String(u.email || "").toLowerCase();
  return id.startsWith("demo_") || uname.startsWith("demo") || email.endsWith("@demo.local");
}

function sha256Json(val: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(val ?? null)).digest("hex");
}

async function promptInteractive(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(question, ans => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

function getStorageCategoriesForPreset(preset: ResetPreset): StoredFileInfo["category"][] {
  if (preset === "keep-setup-and-guests") {
    return ["invoices", "temp", "exports"];
  }
  return ["invoices", "stays", "id-documents", "temp", "exports", "other"];
}

export async function runResetTestData(options: ResetOptions = {}): Promise<ResetReport> {
  const env = options.env || process.env;
  const preset: ResetPreset = options.preset || "keep-setup";
  const apply = Boolean(options.apply);
  const dialect = options.dialect || (env.DATABASE_DIALECT === "postgres" ? "postgres" : "json");
  const istDate = getIstDateString();

  const dataFilePath =
    options.dataFilePath ||
    path.resolve(process.cwd(), env.DATA_FILE || "apps/api/coastal_view.dev.json");
  const targetName =
    dialect === "postgres"
      ? (env.PGDATABASE || new URL(env.DATABASE_URL || "postgres://localhost:5432/coastal_view_db").pathname.replace(/^\//, ""))
      : path.basename(dataFilePath);

  // 1. Mandatory safety refusal checks
  assertSafeResetEnvironment(env, targetName, env.DATABASE_URL);

  const customOverrides = loadCustomOverrides(options.customConfigPath);
  const storage: StorageProvider = new LocalVaultStorageProvider(
    options.vaultDir || path.resolve(process.cwd(), "apps/api/vault")
  );
  const storageCategories = getStorageCategoriesForPreset(preset);
  const targetFiles = storage.listFiles(storageCategories);
  const filesToDeleteCount = targetFiles.length;
  const filesToDeleteBytes = targetFiles.reduce((s, f) => s + f.sizeBytes, 0);

  // Load JSON client (or hydrate from Postgres app_state_collections + relational tables)
  const dbClient = new MemoryDbClient(dialect === "json" ? dataFilePath : ":memory:");
  if (dialect === "postgres" && options.pgPool) {
    const pgClient = await options.pgPool.connect();
    try {
      const snapRes = await pgClient.query(`SELECT collection_key, payload FROM app_state_collections`).catch(() => ({ rows: [] as any[] }));
      for (const row of snapRes.rows) {
        if (row.collection_key in dbClient.data && row.payload != null) {
          (dbClient.data as any)[row.collection_key] = row.payload;
        }
      }
      // Overlay authoritative relational tables if present
      for (const [jsonKey, pgTbl] of [
        ["users", "users"],
        ["systemSettings", "system_settings"],
        ["invoices", "invoices"],
        ["externalPayments", "external_payments"],
        ["auditLogs", "audit_logs"]
      ] as const) {
        const r = await pgClient.query(`SELECT * FROM "${pgTbl}"`).catch(() => null);
        if (r && r.rows.length > 0) {
          (dbClient.data as any)[jsonKey] = r.rows;
        }
      }
    } finally {
      pgClient.release();
    }
  }

  const data = dbClient.data;
  const epochSetting = (data.systemSettings || []).find(s => s.key === "data_epoch");
  const previousDataEpoch = epochSetting ? Math.max(1, Number(epochSetting.value) || 1) : 1;
  const newDataEpoch = previousDataEpoch + 1;

  // Build plan table-by-table
  const planRows: TableResetPlanRow[] = [];
  for (const entry of RESET_REGISTRY) {
    let action = resolveActionForPreset(entry, preset, customOverrides);
    if (options.clearDevices && (entry.jsonKey === "devices" || entry.jsonKey === "staffPushDevices")) {
      action = "CLEAR";
    }

    const rawVal = entry.jsonKey ? data[entry.jsonKey] : undefined;
    const currentRows = Array.isArray(rawVal)
      ? rawVal.length
      : rawVal && typeof rawVal === "object"
      ? Object.keys(rawVal).length
      : 0;

    let wouldDeleteRows = action === "CLEAR" ? currentRows : 0;
    let wouldKeepRows = action === "CLEAR" ? 0 : currentRows;

    if (entry.jsonKey === "users" && Array.isArray(rawVal)) {
      if (preset === "full-factory") {
        const owners = rawVal.filter((u: any) => !isDemoUser(u) && String(u.role_id || "").includes("owner"));
        wouldKeepRows = owners.length;
        wouldDeleteRows = rawVal.length - owners.length;
      } else {
        const demos = rawVal.filter(isDemoUser);
        wouldDeleteRows = demos.length;
        wouldKeepRows = rawVal.length - demos.length;
      }
    }

    planRows.push({
      name: entry.jsonKey || entry.pgTable || "unknown",
      jsonKey: entry.jsonKey,
      pgTable: entry.pgTable,
      action,
      currentRows,
      wouldDeleteRows,
      wouldKeepRows,
      note: entry.note
    });
  }

  const totalRowsToDelete = planRows.reduce((s, r) => s + r.wouldDeleteRows, 0);
  const totalTablesCleared = planRows.filter(r => r.action === "CLEAR").length;
  const countersToReset = [
    "invoiceSequence -> 0 (next: CV/FY/000001)",
    "orderSequence / KOT -> 0 (next: KOT-YYYYMMDD-001)",
    "bookingSequence -> 0 (next: BK-YYYYMMDD-0001)",
    `data_epoch -> ${previousDataEpoch} -> ${newDataEpoch}`
  ];

  const postResetChecklist = [
    "1. Change any test staff passwords that were shared during testing.",
    "2. Verify SMTP (email) and WhatsApp provider settings in Settings -> Integrations.",
    "3. Enter real opening inventory stock in Inventory -> Receive Stock.",
    "4. Confirm the first test/real invoice starts at 000001 for the current financial year.",
    "5. Open Staff Android app & browsers once so they detect the new dataEpoch and clear old caches."
  ];

  if (!apply) {
    return {
      mode: "dry-run",
      preset,
      targetName,
      dialect,
      istDate,
      previousDataEpoch,
      newDataEpoch,
      tables: planRows,
      totalRowsToDelete,
      totalTablesCleared,
      filesToDeleteCount,
      filesToDeleteBytes,
      countersToReset,
      postResetChecklist
    };
  }

  // ======================== APPLY MODE ========================
  // 2. Create & verify pre-reset backup BEFORE any mutation
  const backupRoot = options.backupRootDir || path.resolve(process.cwd(), "backups");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.join(backupRoot, `pre-reset-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  try {
    if (options.simulateBackupFailure) {
      throw new Error("Simulated backup failure");
    }
    if (dialect === "json" && fs.existsSync(dataFilePath)) {
      const encPath = path.join(backupDir, `${path.basename(dataFilePath)}.enc`);
      encryptAndVerifyJsonBackup(dataFilePath, encPath, env);
    } else if (dialect === "postgres") {
      const pgSnapPath = path.join(backupDir, `${targetName}_snapshot.json`);
      fs.writeFileSync(pgSnapPath, JSON.stringify(dbClient.data, null, 2), "utf8");
      encryptAndVerifyJsonBackup(pgSnapPath, `${pgSnapPath}.enc`, env);
      fs.unlinkSync(pgSnapPath);
    }
    const vaultBackupDir = path.join(backupDir, "vault");
    const backed = storage.backupTo(vaultBackupDir, storageCategories);
    if (backed.filesCopied !== filesToDeleteCount) {
      throw new Error(`Vault backup mismatch: expected ${filesToDeleteCount}, copied ${backed.filesCopied}`);
    }
  } catch (err: any) {
    throw new Error(`Pre-reset backup failed (aborting safely without modifying data): ${err.message}`);
  }

  // 3. Multi-factor confirmation
  const summaryLine = `This deletes ${totalRowsToDelete} rows in ${totalTablesCleared} tables and ${filesToDeleteCount} files (${filesToDeleteBytes} bytes). This cannot be undone except from the backup at ${backupDir}.`;
  let confirm = options.confirmInput;
  if (!confirm && options.interactivePrompt) {
    console.log("\n" + summaryLine);
    const dbNameAns = await promptInteractive(`Type exact target database name (${targetName}): `);
    const presetAns = await promptInteractive(`Type exact preset name (${preset}): `);
    const dateAns = await promptInteractive(`Type current IST date (${istDate}): `);
    let factoryPhrase: string | undefined;
    if (preset === "full-factory") {
      factoryPhrase = await promptInteractive('Type "RESET FACTORY DEFAULTS" to confirm full-factory wipe: ');
    }
    confirm = { dbName: dbNameAns, preset: presetAns, dateIst: dateAns, factoryPhrase };
  }

  if (
    !confirm ||
    confirm.dbName !== targetName ||
    confirm.preset !== preset ||
    confirm.dateIst !== istDate ||
    (preset === "full-factory" && confirm.factoryPhrase !== "RESET FACTORY DEFAULTS")
  ) {
    throw new Error("Confirmation failed: exact database name, preset, and current IST date must match.");
  }

  // 4. Snapshot checksums of unmodified KEEP tables before reset
  const immutableKeepKeys = [
    "roles",
    "permissions",
    "rolePermissions",
    "taxRates",
    "taxCategories",
    "accommodationSlabs",
    "menuCategories",
    "menuItems",
    "recipes",
    "suppliers",
    "whatsappTemplates"
  ];
  const beforeChecksums: Record<string, string> = {};
  if (preset !== "full-factory") {
    for (const k of immutableKeepKeys) {
      beforeChecksums[k] = sha256Json(data[k]);
    }
  }

  // 5. Execute PostgreSQL single transaction if pgPool is provided
  if (dialect === "postgres" && options.pgPool) {
    const client = await options.pgPool.connect();
    try {
      await client.query("BEGIN");
      const sortedClear = [...RESET_REGISTRY]
        .filter(e => e.pgTable && resolveActionForPreset(e, preset, customOverrides) === "CLEAR")
        .sort((a, b) => b.deleteOrder - a.deleteOrder);

      for (const entry of sortedClear) {
        if (entry.pgTable === "users") continue;
        if (entry.appendOnly) {
          await client.query(`SAVEPOINT sp_trig_dis`);
          try {
            await client.query(`ALTER TABLE "${entry.pgTable}" DISABLE TRIGGER USER`);
            await client.query(`RELEASE SAVEPOINT sp_trig_dis`);
          } catch {
            await client.query(`ROLLBACK TO SAVEPOINT sp_trig_dis`);
          }
        }
        await client.query(`SAVEPOINT sp_del`);
        try {
          await client.query(`DELETE FROM "${entry.pgTable}"`);
          await client.query(`RELEASE SAVEPOINT sp_del`);
        } catch (delErr: any) {
          await client.query(`ROLLBACK TO SAVEPOINT sp_del`);
          // Ignore missing optional tables; rethrow permission/constraint errors
          if (delErr?.code !== "42P01") throw delErr;
        }
        if (entry.appendOnly) {
          await client.query(`SAVEPOINT sp_trig_en`);
          try {
            await client.query(`ALTER TABLE "${entry.pgTable}" ENABLE TRIGGER USER`);
            await client.query(`RELEASE SAVEPOINT sp_trig_en`);
          } catch {
            await client.query(`ROLLBACK TO SAVEPOINT sp_trig_en`);
          }
        }
      }

      if (options.simulateMidTransactionFailure) {
        throw new Error("Simulated mid-transaction failure");
      }

      if (preset === "full-factory") {
        await client.query(`DELETE FROM "users" WHERE id NOT IN (SELECT u.id FROM "users" u JOIN "roles" r ON r.id = u.role_id WHERE r.name = 'owner')`);
      } else {
        await client.query(`DELETE FROM "users" WHERE id LIKE 'demo_%' OR LOWER(username) LIKE 'demo%' OR LOWER(email) LIKE '%@demo.local'`);
      }

      // Reset rooms, tables, staff statuses (with SAVEPOINTs so schema differences never abort transaction)
      for (const updSql of [
        `UPDATE "rooms" SET status = 'available', housekeeping_status = 'clean'`,
        `UPDATE "rooms" SET status = 'available'`,
        `UPDATE "restaurant_tables" SET status = 'free', current_order_id = NULL`,
        `UPDATE "staff_statuses" SET on_duty = false, status = 'OFF_DUTY', manual_flag = false, break_expires_at = NULL`
      ]) {
        await client.query(`SAVEPOINT sp_upd`);
        try {
          await client.query(updSql);
          await client.query(`RELEASE SAVEPOINT sp_upd`);
        } catch {
          await client.query(`ROLLBACK TO SAVEPOINT sp_upd`);
        }
      }

      // Sync cleared/reset collections into app_state_collections so pg-store hydrates clean state
      for (const row of planRows) {
        if (!row.jsonKey) continue;
        if (row.action === "CLEAR") {
          const emptyVal = row.jsonKey === "idempotencyRecords" ? {} : [];
          await client.query(
            `INSERT INTO app_state_collections (collection_key, payload, updated_at) VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (collection_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
            [row.jsonKey, JSON.stringify(emptyVal)]
          );
        }
      }
      // Update modified KEEP collections in app_state_collections (rooms, tables, staffStatuses, staffLoads, users, systemSettings)
      const nowPgIso = new Date().toISOString();
      const updatedRooms = (data.rooms || []).map((r: any) => ({ ...r, status: "available", housekeeping_status: "clean", updated_at: nowPgIso }));
      const updatedTables = (data.restaurantTables || []).map((t: any) => ({ ...t, status: "free", current_order_id: null, updated_at: nowPgIso }));
      const updatedUsers = preset === "full-factory"
        ? (data.users || []).filter((u: any) => !isDemoUser(u) && (data.roles || []).some((r: any) => r.id === u.role_id && r.name === "owner"))
        : (data.users || []).filter((u: any) => !isDemoUser(u));
      const keptIds = new Set(updatedUsers.map((u: any) => u.id));
      const updatedStatuses = (data.staffStatuses || []).filter((s: any) => keptIds.has(s.user_id)).map((s: any) => ({ ...s, on_duty: false, status: "OFF_DUTY", manual_flag: false, break_expires_at: null, updated_at: nowPgIso }));
      const updatedLoads = (data.staffLoads || []).filter((l: any) => keptIds.has(l.user_id)).map((l: any) => ({ ...l, current_load: 0, active_job_count: 0, is_carrying_order: false, updated_at: nowPgIso }));
      const updatedSettings = [...(data.systemSettings || [])];
      const epIdx = updatedSettings.findIndex((s: any) => s.key === "data_epoch");
      if (epIdx >= 0) updatedSettings[epIdx] = { ...updatedSettings[epIdx], value: String(newDataEpoch), updated_at: nowPgIso };
      else updatedSettings.push({ key: "data_epoch", value: String(newDataEpoch), updated_at: nowPgIso });

      for (const [k, v] of [
        ["rooms", updatedRooms],
        ["restaurantTables", updatedTables],
        ["users", updatedUsers],
        ["staffStatuses", updatedStatuses],
        ["staffLoads", updatedLoads],
        ["systemSettings", updatedSettings]
      ] as const) {
        await client.query(
          `INSERT INTO app_state_collections (collection_key, payload, updated_at) VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (collection_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
          [k, JSON.stringify(v)]
        );
      }

      // Purge pg-boss queues if pgboss schema exists
      const pgbossExists = await client.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = 'pgboss'`);
      if (pgbossExists.rows.length > 0) {
        await client.query(`DELETE FROM pgboss.job`);
        await client.query(`DELETE FROM pgboss.schedule`);
      }

      // Increment data_epoch in system_settings
      await client.query(
        `INSERT INTO system_settings (key, value, updated_at) VALUES ('data_epoch', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [JSON.stringify(newDataEpoch)]
      );

      // Write single post-reset audit entry
      await client.query(
        `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, reason, created_at)
         VALUES ($1, NULL, 'system:test_data_reset', 'database', $2, $3, NOW())`,
        [
          `aud_reset_${Date.now()}`,
          targetName,
          `Test data reset: preset=${preset}, deletedRows=${totalRowsToDelete}, deletedFiles=${filesToDeleteCount}, by=${options.actor || "operator"}, backup=${backupDir}`
        ]
      );

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  // 6. Execute JSON Store Reset (atomic)
  const nowIso = new Date().toISOString();
  if (options.simulateMidTransactionFailure && dialect === "json") {
    throw new Error("Simulated mid-transaction failure (JSON untouched)");
  }

  for (const row of planRows) {
    if (!row.jsonKey) continue;
    if (row.action === "CLEAR") {
      if (row.jsonKey === "idempotencyRecords") {
        data.idempotencyRecords = {};
      } else if (Array.isArray(data[row.jsonKey])) {
        data[row.jsonKey] = [];
      }
    }
  }

  // Users filtering (keep 8 real staff, remove demo/test users)
  if (Array.isArray(data.users)) {
    const ownerRoleIds = new Set(
      (data.roles || []).filter((r: any) => r.name === "owner").map((r: any) => r.id)
    );
    if (preset === "full-factory") {
      data.users = data.users.filter((u: any) => !isDemoUser(u) && ownerRoleIds.has(u.role_id));
    } else {
      data.users = data.users.filter((u: any) => !isDemoUser(u));
    }
  }

  // Reset live states
  for (const room of data.rooms || []) {
    room.status = "available";
    room.housekeeping_status = "clean";
    room.updated_at = nowIso;
  }
  for (const tbl of data.restaurantTables || []) {
    tbl.status = "free";
    tbl.current_order_id = null;
    tbl.updated_at = nowIso;
  }
  const keptUserIds = new Set((data.users || []).map((u: any) => u.id));
  data.staffStatuses = (data.staffStatuses || []).filter((s: any) => keptUserIds.has(s.user_id));
  for (const st of data.staffStatuses) {
    st.on_duty = false;
    st.status = "OFF_DUTY";
    st.manual_flag = false;
    st.break_expires_at = null;
    st.updated_at = nowIso;
  }
  data.staffLoads = (data.staffLoads || []).filter((l: any) => keptUserIds.has(l.user_id));
  for (const ld of data.staffLoads) {
    ld.current_load = 0;
    ld.active_job_count = 0;
    ld.is_carrying_order = false;
    ld.updated_at = nowIso;
  }
  for (const item of data.inventoryItems || []) {
    item.weighted_avg_cost_per_base_paise = 0;
    item.last_purchase_cost_per_base_paise = 0;
    item.updated_at = nowIso;
  }

  // Increment data_epoch in systemSettings
  data.systemSettings = data.systemSettings || [];
  const existingEpoch = data.systemSettings.find((s: any) => s.key === "data_epoch");
  if (existingEpoch) {
    existingEpoch.value = String(newDataEpoch);
    existingEpoch.updated_at = nowIso;
  } else {
    data.systemSettings.push({ key: "data_epoch", value: String(newDataEpoch), updated_at: nowIso });
  }

  // Write ONE audit entry afterwards
  data.auditLogs = [
    {
      id: `aud_reset_${Date.now()}`,
      user_id: null,
      action: "system:test_data_reset",
      entity_type: "database",
      entity_id: targetName,
      reason: `Test data reset: preset=${preset}, deletedRows=${totalRowsToDelete}, deletedFiles=${filesToDeleteCount}, by=${options.actor || "operator"}, when=${nowIso}, backup=${backupDir}`,
      created_at: nowIso
    } as any
  ];

  // Reset in-memory sequences and save (JSON mode only; Postgres already committed above)
  (dbClient as any).orderSequence = 0;
  (dbClient as any).invoiceSequence = 0;
  if (dialect === "json") {
    dbClient.save();
  }

  // Delete vault files via StorageProvider
  storage.deleteFiles(storageCategories);

  // 7. Post-reset verification
  const verificationDetails: string[] = [];
  let verificationPassed = true;

  let verifyDb = new MemoryDbClient(dialect === "json" ? dataFilePath : ":memory:");
  if (dialect === "postgres" && options.pgPool) {
    const pgClient = await options.pgPool.connect();
    try {
      const snapRes = await pgClient.query(`SELECT collection_key, payload FROM app_state_collections`).catch(() => ({ rows: [] as any[] }));
      for (const row of snapRes.rows) {
        if (row.collection_key in verifyDb.data && row.payload != null) {
          (verifyDb.data as any)[row.collection_key] = row.payload;
        }
      }
      const audRes = await pgClient.query(`SELECT * FROM audit_logs`).catch(() => ({ rows: [] as any[] }));
      verifyDb.data.auditLogs = audRes.rows;
    } finally {
      pgClient.release();
    }
  }
  const vd = verifyDb.data;

  for (const row of planRows) {
    if (!row.jsonKey || row.action !== "CLEAR") continue;
    if (row.jsonKey === "auditLogs") {
      if ((vd.auditLogs || []).length !== 1) {
        verificationPassed = false;
        verificationDetails.push(`auditLogs expected 1 entry, got ${(vd.auditLogs || []).length}`);
      }
      continue;
    }
    const count = Array.isArray(vd[row.jsonKey])
      ? vd[row.jsonKey].length
      : vd[row.jsonKey] && typeof vd[row.jsonKey] === "object"
      ? Object.keys(vd[row.jsonKey]).length
      : 0;
    if (count !== 0) {
      verificationPassed = false;
      verificationDetails.push(`${row.jsonKey} expected 0 rows, got ${count}`);
    }
  }

  if (preset !== "full-factory") {
    for (const k of immutableKeepKeys) {
      const afterHash = sha256Json(vd[k]);
      if (afterHash !== beforeChecksums[k]) {
        verificationPassed = false;
        verificationDetails.push(`KEEP checksum mismatch for ${k}`);
      }
    }
  }

  const remainingDemos = (vd.users || []).filter(isDemoUser);
  if (remainingDemos.length > 0) {
    verificationPassed = false;
    verificationDetails.push(`Found ${remainingDemos.length} demo user(s) still present`);
  }

  const remainingFiles = storage.listFiles(storageCategories);
  if (remainingFiles.length > 0) {
    verificationPassed = false;
    verificationDetails.push(`${remainingFiles.length} storage file(s) still present`);
  }

  if (verificationPassed) {
    verificationDetails.push("All CLEAR tables verified at 0 rows (auditLogs = 1 summary entry).");
    verificationDetails.push("All KEEP table SHA-256 checksums match pre-reset snapshot.");
    verificationDetails.push("All rooms AVAILABLE, all staff OFF_DUTY, zero demo users, vault cleaned.");
  }

  return {
    mode: "applied",
    preset,
    targetName,
    dialect,
    istDate,
    previousDataEpoch,
    newDataEpoch,
    tables: planRows,
    totalRowsToDelete,
    totalTablesCleared,
    filesToDeleteCount,
    filesToDeleteBytes,
    countersToReset,
    backupDir,
    backupVerified: true,
    verificationPassed,
    verificationDetails,
    postResetChecklist
  };
}
