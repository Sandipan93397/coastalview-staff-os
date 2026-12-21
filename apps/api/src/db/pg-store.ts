import pg from "pg";
import { config } from "../config/env.js";
import type { MemoryDbClient, DatabaseState } from "./client.js";

// Keep DATE (OID 1082) columns as plain YYYY-MM-DD strings without timezone shift
pg.types.setTypeParser(1082, (val: string) => val);
// Parse BIGINT (OID 20) and NUMERIC (OID 1700) columns as JS numbers to prevent string concatenation
pg.types.setTypeParser(20, (val: string) => Number(val));
pg.types.setTypeParser(1700, (val: string) => Number(val));

let pool: pg.Pool | null = null;
let testPoolOverride: pg.Pool | null = null;
let initialized = false;
let initPromise: Promise<void> | null = null;
let persistChain: Promise<void> = Promise.resolve();
let periodicTimer: NodeJS.Timeout | null = null;

const lastSavedJsonByKey = new Map<string, string>();
const syncedAuditIds = new Set<string>();
const syncedInvoiceIds = new Set<string>();
const syncedPaymentIds = new Set<string>();
const syncedRowJsonByTable = new Map<string, Map<string, string>>();

const QUOTA_BACKOFF_MS = 5 * 60 * 1000;
const TRANSIENT_BACKOFF_MS = 30 * 1000;
const PERIODIC_FLUSH_MS = 30 * 1000;
const SAVE_DEBOUNCE_MS = 250;

let pgBackoffUntilMs = 0;
let lastBackoffLogMs = 0;
let lastAuthRefreshAtMs = 0;
let authRefreshInFlight: Promise<void> | null = null;
let saveDebounceTimer: NodeJS.Timeout | null = null;

export function isQuotaOrComputeError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as { code?: string; status?: number; statusCode?: number; message?: string };
  if (anyErr.code === "53000" || anyErr.status === 402 || anyErr.statusCode === 402) return true;
  const msg = String(anyErr.message || "");
  return /quota|402|exceeded|compute time|suspended/i.test(msg);
}

export function getPostgresStoreHealth(): {
  backoffActive: boolean;
  backoffUntil: string | null;
  quotaExceeded: boolean;
} {
  const active = Date.now() < pgBackoffUntilMs;
  return {
    backoffActive: active,
    backoffUntil: active ? new Date(pgBackoffUntilMs).toISOString() : null,
    quotaExceeded: lastFailureWasQuota && active
  };
}

let lastFailureWasQuota = false;

function recordPgFailure(err: unknown, context: string): void {
  const quota = isQuotaOrComputeError(err);
  lastFailureWasQuota = quota;
  const backoffMs = quota ? QUOTA_BACKOFF_MS : TRANSIENT_BACKOFF_MS;
  const now = Date.now();
  pgBackoffUntilMs = Math.max(pgBackoffUntilMs, now + backoffMs);
  if (now - lastBackoffLogMs >= 30_000) {
    lastBackoffLogMs = now;
    const msg = (err as Error)?.message || String(err);
    console.warn(
      `[PG-Store] ${context} paused for ${Math.round(backoffMs / 1000)}s (${quota ? "Neon quota/compute limit reached" : "connection error"}): ${msg}. Local/in-memory data remains preserved and will sync automatically when Postgres recovers.`
    );
  }
}

function clearPgBackoff(): void {
  if (pgBackoffUntilMs > 0) {
    pgBackoffUntilMs = 0;
    lastFailureWasQuota = false;
    console.log("[PG-Store] PostgreSQL connection recovered; queued writes resumed.");
  }
}

export function isPostgresStoreEnabled(): boolean {
  return Boolean(testPoolOverride) || (config.DATABASE_DIALECT === "postgres" && config.NODE_ENV !== "test");
}

export function setPostgresStorePoolForTest(customPool: pg.Pool | null): void {
  testPoolOverride = customPool;
  initialized = false;
  initPromise = null;
  persistChain = Promise.resolve();
  lastSavedJsonByKey.clear();
  syncedAuditIds.clear();
  syncedInvoiceIds.clear();
  syncedPaymentIds.clear();
  syncedRowJsonByTable.clear();
  pgBackoffUntilMs = 0;
  lastBackoffLogMs = 0;
  lastAuthRefreshAtMs = 0;
  lastFailureWasQuota = false;
  authRefreshInFlight = null;
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  if (periodicTimer) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
}

function getPool(): pg.Pool {
  if (testPoolOverride) return testPoolOverride;
  if (!pool) {
    const maxConns = Math.max(2, Number(process.env.PG_POOL_MAX || 10));
    pool = new pg.Pool({
      connectionString: config.DATABASE_URL,
      max: maxConns,
      idleTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      connectionTimeoutMillis: 8_000,
      query_timeout: 8_000,
      statement_timeout: 8_000
    });
    pool.on("error", (err) => {
      console.error("[PG-Store] Unexpected idle pool client error (recovered):", err.message);
    });
  }
  return pool;
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const s = String(val).trim();
  return s || null;
}

function toIsoRequired(val: unknown, fallback = new Date().toISOString()): string {
  return toIsoOrNull(val) ?? fallback;
}

function mapPgUserRow(row: any): any {
  let recoveryCodes = row.totp_recovery_codes ?? [];
  if (typeof recoveryCodes === "string") {
    try { recoveryCodes = JSON.parse(recoveryCodes); } catch { recoveryCodes = []; }
  }
  let passwordHistory = row.password_history ?? [];
  if (typeof passwordHistory === "string") {
    try { passwordHistory = JSON.parse(passwordHistory); } catch { passwordHistory = []; }
  }
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    mobile: row.mobile ?? null,
    full_name: row.full_name,
    role_id: row.role_id,
    lead_cook: Boolean(row.lead_cook),
    password_hash: row.password_hash,
    password_history: Array.isArray(passwordHistory) ? passwordHistory : [],
    pin_hash: row.pin_hash ?? null,
    must_change_password: Boolean(row.must_change_password),
    temp_password_expires_at: toIsoOrNull(row.temp_password_expires_at),
    require_2fa_setup: Boolean(row.require_2fa_setup),
    totp_enabled: Boolean(row.totp_enabled),
    totp_secret: row.totp_secret ?? null,
    pending_totp_secret: row.pending_totp_secret ?? null,
    totp_recovery_codes: Array.isArray(recoveryCodes) ? recoveryCodes : [],
    is_demo: Boolean(row.is_demo),
    is_active: row.is_active !== false,
    failed_login_count: Number(row.failed_login_count ?? 0),
    locked_until: toIsoOrNull(row.locked_until),
    failed_pin_count: Number(row.failed_pin_count ?? 0),
    pin_locked_until: toIsoOrNull(row.pin_locked_until),
    last_login_at: toIsoOrNull(row.last_login_at),
    created_at: toIsoRequired(row.created_at),
    updated_at: toIsoRequired(row.updated_at)
  };
}

function mapPgSessionRow(row: any): any {
  return {
    id: row.id,
    user_id: row.user_id,
    token_hash: row.token_hash,
    device_id: row.device_id ?? null,
    device_key: row.device_key ?? null,
    login_type: row.login_type || "password",
    user_agent: row.user_agent ?? null,
    ip_address: row.ip_address ?? null,
    is_revoked: Boolean(row.is_revoked),
    expires_at: toIsoRequired(row.expires_at),
    idle_expires_at: toIsoOrNull(row.idle_expires_at),
    absolute_expires_at: toIsoOrNull(row.absolute_expires_at),
    created_at: toIsoRequired(row.created_at),
    last_active_at: toIsoRequired(row.last_active_at)
  };
}

function mergeById(existing: any[], incoming: any[], keyField = "id"): any[] {
  const byKey = new Map<string, any>();
  for (const item of existing) {
    if (item && item[keyField] !== undefined) byKey.set(String(item[keyField]), item);
  }
  for (const item of incoming) {
    if (item && item[keyField] !== undefined) {
      const k = String(item[keyField]);
      const prev = byKey.get(k);
      byKey.set(k, prev ? { ...prev, ...item } : item);
    }
  }
  return Array.from(byKey.values());
}

async function ensureSnapshotTable(client: pg.PoolClient): Promise<void> {
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_state_collections (
        collection_key TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } catch (err: any) {
    // Least-privilege DB roles rely on migration 005; confirm table is readable
    const check = await client.query(`SELECT to_regclass('public.app_state_collections') AS reg`);
    if (!check.rows[0]?.reg) {
      throw new Error(
        `app_state_collections table missing and cannot be auto-created (${err.message}). Run node scripts/run-migrations.mjs first.`
      );
    }
  }
}

async function hydrateFromPostgres(targetDb: MemoryDbClient, client: pg.PoolClient): Promise<void> {
  // 1. Load full-fidelity JSONB state collections (preserves all fields & auxiliary arrays)
  const snapRes = await client.query(`SELECT collection_key, payload FROM app_state_collections`);
  const loadedKeys = new Set<string>();
  for (const row of snapRes.rows) {
    const key = row.collection_key as keyof DatabaseState;
    if (key in targetDb.data && row.payload !== undefined && row.payload !== null) {
      (targetDb.data as any)[key] = row.payload;
      loadedKeys.add(String(key));
    }
  }

  // 2. Authoritative overlay from relational Auth & Settings tables
  //    (Ensures scripts like staff:create, owner:recover, and SQL tools take effect immediately)
  const [
    rolesRes,
    permsRes,
    rolePermsRes,
    usersRes,
    sessionsRes,
    shiftsRes,
    statusesRes,
    settingsRes,
    auditRes,
    invRes,
    payRes
  ] = await Promise.all([
    client.query(`SELECT id, name, description, created_at FROM roles`),
    client.query(`SELECT id, code, description FROM permissions`),
    client.query(`SELECT role_id, permission_id FROM role_permissions`),
    client.query(`SELECT * FROM users`),
    client.query(`SELECT * FROM user_sessions WHERE expires_at > NOW() - INTERVAL '1 day'`),
    client.query(`SELECT * FROM staff_shifts`).catch(() => ({ rows: [] })),
    client.query(`SELECT * FROM staff_statuses`).catch(() => ({ rows: [] })),
    client.query(`SELECT * FROM system_settings`),
    client.query(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 2000`),
    client.query(`SELECT * FROM invoices ORDER BY created_at ASC`),
    client.query(`SELECT * FROM external_payments ORDER BY created_at ASC`)
  ]);

  if (rolesRes.rows.length > 0) {
    targetDb.data.roles = mergeById(
      targetDb.data.roles,
      rolesRes.rows.map(r => ({ ...r, created_at: toIsoRequired(r.created_at) }))
    );
  }
  if (permsRes.rows.length > 0) {
    targetDb.data.permissions = mergeById(targetDb.data.permissions, permsRes.rows);
  }
  if (rolePermsRes.rows.length > 0) {
    const seen = new Set(targetDb.data.rolePermissions.map(rp => `${rp.role_id}:${rp.permission_id}`));
    for (const rp of rolePermsRes.rows) {
      const k = `${rp.role_id}:${rp.permission_id}`;
      if (!seen.has(k)) {
        targetDb.data.rolePermissions.push({ role_id: rp.role_id, permission_id: rp.permission_id });
        seen.add(k);
      }
    }
  }

  // Users in relational table are authoritative over snapshot (staff:create / owner:recover write here)
  if (usersRes.rows.length > 0) {
    const pgUsers = usersRes.rows.map(mapPgUserRow);
    targetDb.data.users = mergeById(targetDb.data.users, pgUsers);
  }

  if (sessionsRes.rows.length > 0) {
    targetDb.data.userSessions = mergeById(targetDb.data.userSessions, sessionsRes.rows.map(mapPgSessionRow));
  }

  if (shiftsRes.rows.length > 0) {
    const normalizedShifts = shiftsRes.rows.map((s: any) => ({
      ...s,
      staff_id: s.staff_id || s.user_id,
      user_id: s.user_id || s.staff_id,
      on_duty: Boolean(s.on_duty),
      shift_start: toIsoOrNull(s.shift_start || s.started_at),
      shift_end: toIsoOrNull(s.shift_end || s.ended_at),
      updated_at: toIsoRequired(s.updated_at)
    }));
    targetDb.data.staffShifts = mergeById(targetDb.data.staffShifts, normalizedShifts, "staff_id");
  }

  if (statusesRes.rows.length > 0) {
    const normalizedStatuses = statusesRes.rows.map((st: any) => ({
      ...st,
      on_duty: Boolean(st.on_duty),
      updated_at: toIsoRequired(st.updated_at)
    }));
    targetDb.data.staffStatuses = mergeById(targetDb.data.staffStatuses ?? [], normalizedStatuses, "user_id");
  }

  if (settingsRes.rows.length > 0) {
    targetDb.data.systemSettings = mergeById(
      targetDb.data.systemSettings,
      settingsRes.rows.map((s: any) => ({ ...s, updated_at: toIsoRequired(s.updated_at) })),
      "key"
    );
  }

  if (auditRes.rows.length > 0) {
    const pgAudits = [...auditRes.rows].reverse().map((a: any) => ({
      ...a,
      before_state: a.before_state ?? (a.old_value ? JSON.stringify(a.old_value) : null),
      after_state: a.after_state ?? (a.new_value ? JSON.stringify(a.new_value) : null),
      created_at: toIsoRequired(a.created_at)
    }));
    for (const a of pgAudits) syncedAuditIds.add(a.id);
    targetDb.data.auditLogs = mergeById(targetDb.data.auditLogs, pgAudits);
  }

  if (invRes.rows.length > 0) {
    for (const inv of invRes.rows as any[]) {
      if (inv?.id) syncedInvoiceIds.add(String(inv.id));
    }
    if (!loadedKeys.has("invoices")) {
      const pgInvoices = invRes.rows.map((inv: any) => {
        const parsedItems = typeof inv.items === "string"
          ? (() => { try { return JSON.parse(inv.items); } catch { return []; } })()
          : (inv.items || []);
        return {
          ...inv,
          sequence_number: Number(inv.sequence_number ?? 0),
          nights: Number(inv.nights ?? 0),
          items: parsedItems,
          subtotal_paise: Number(inv.subtotal_paise ?? 0),
          cgst_paise: Number(inv.cgst_paise ?? 0),
          sgst_paise: Number(inv.sgst_paise ?? 0),
          igst_paise: Number(inv.igst_paise ?? 0),
          advance_paise: Number(inv.advance_paise ?? 0),
          guest_charges_paise: Number(inv.guest_charges_paise ?? 0),
          cancellation_charges_paise: Number(inv.cancellation_charges_paise ?? 0),
          total_receipt_paise: Number(inv.total_receipt_paise ?? inv.total_paise ?? 0),
          total_paise: Number(inv.total_paise ?? inv.total_receipt_paise ?? 0),
          amount_in_words: inv.amount_in_words ?? inv.total_in_words,
          created_at: toIsoRequired(inv.created_at)
        };
      });
      targetDb.data.invoices = mergeById(targetDb.data.invoices, pgInvoices);
    }
  }

  if (payRes.rows.length > 0) {
    for (const p of payRes.rows as any[]) {
      if (p?.id) syncedPaymentIds.add(String(p.id));
    }
    if (!loadedKeys.has("externalPayments")) {
      const pgPayments = payRes.rows.map((p: any) => ({
        ...p,
        amount_paise: Number(p.amount_paise ?? 0),
        verified: Boolean(p.verified),
        created_at: toIsoRequired(p.created_at)
      }));
      targetDb.data.externalPayments = mergeById(targetDb.data.externalPayments, pgPayments);
    }
  }

  // 3. Fallback hydration from core PMS/POS relational tables when any collection snapshot is absent
  const missingRoomTypes = !loadedKeys.has("roomTypes");
  const missingRooms = !loadedKeys.has("rooms");
  const missingGuests = !loadedKeys.has("guests");
  const missingReservations = !loadedKeys.has("reservations");
  const missingReservationRooms = !loadedKeys.has("reservationRooms");
  const missingStays = !loadedKeys.has("stays");
  if (missingRoomTypes || missingRooms || missingGuests || missingReservations || missingReservationRooms || missingStays) {
    const [rtRes, rmRes, gstRes, resvRes, rrRes, stayRes] = await Promise.all([
      missingRoomTypes ? client.query(`SELECT * FROM room_types`) : Promise.resolve({ rows: [] }),
      missingRooms ? client.query(`SELECT * FROM rooms`) : Promise.resolve({ rows: [] }),
      missingGuests ? client.query(`SELECT * FROM guests`) : Promise.resolve({ rows: [] }),
      missingReservations ? client.query(`SELECT * FROM reservations`) : Promise.resolve({ rows: [] }),
      missingReservationRooms ? client.query(`SELECT * FROM reservation_rooms`) : Promise.resolve({ rows: [] }),
      missingStays ? client.query(`SELECT * FROM stays`) : Promise.resolve({ rows: [] })
    ]);
    if (missingRoomTypes && rtRes.rows.length > 0) targetDb.data.roomTypes = rtRes.rows;
    if (missingRooms && rmRes.rows.length > 0) {
      targetDb.data.rooms = rmRes.rows.map((r: any) => ({
        ...r,
        custom_rate_paise: r.base_rate_paise != null ? Number(r.base_rate_paise) : r.custom_rate_paise,
        created_at: toIsoRequired(r.updated_at),
        updated_at: toIsoRequired(r.updated_at)
      }));
    }
    if (missingGuests && gstRes.rows.length > 0) {
      targetDb.data.guests = gstRes.rows.map((g: any) => ({ ...g, created_at: toIsoRequired(g.created_at) }));
    }
    if (missingReservations && resvRes.rows.length > 0) {
      targetDb.data.reservations = resvRes.rows.map((r: any) => ({
        ...r,
        created_at: toIsoRequired(r.created_at),
        updated_at: toIsoRequired(r.updated_at)
      }));
    }
    if (missingReservationRooms && rrRes.rows.length > 0) {
      targetDb.data.reservationRooms = rrRes.rows.map((rr: any) => ({
        ...rr,
        gst_rate_percent: Number(rr.gst_rate_percent ?? 5),
        created_at: toIsoRequired(rr.created_at)
      }));
    }
    if (missingStays && stayRes.rows.length > 0) {
      targetDb.data.stays = stayRes.rows.map((s: any) => ({
        ...s,
        rent_per_night_paise: Number(s.rate_per_night_paise ?? 0),
        expected_check_in_at: toIsoOrNull(s.expected_check_in_at),
        expected_check_out_at: toIsoOrNull(s.expected_check_out_at),
        actual_check_out_at: toIsoOrNull(s.actual_check_out_at),
        created_at: toIsoRequired(s.created_at),
        updated_at: toIsoRequired(s.updated_at)
      }));
    }
  }
}

function getSyncedRowMap(table: string): Map<string, string> {
  let map = syncedRowJsonByTable.get(table);
  if (!map) {
    map = new Map<string, string>();
    syncedRowJsonByTable.set(table, map);
  }
  return map;
}

async function syncChangedRow(
  client: pg.PoolClient,
  table: string,
  rowKey: string,
  sql: string,
  params: any[],
  pendingCommits: Array<() => void>,
  isolateWithSavepoint = false
): Promise<void> {
  const rowMap = getSyncedRowMap(table);
  const sig = JSON.stringify(params);
  if (rowMap.get(rowKey) === sig) return;
  if (!isolateWithSavepoint) {
    await client.query(sql, params);
    pendingCommits.push(() => {
      rowMap.set(rowKey, sig);
    });
    return;
  }
  const sp = `sp_${table}_${rowKey}`.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 60);
  await client.query(`SAVEPOINT ${sp}`);
  try {
    await client.query(sql, params);
    await client.query(`RELEASE SAVEPOINT ${sp}`);
    pendingCommits.push(() => {
      rowMap.set(rowKey, sig);
    });
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
    console.warn(`[PG-Store] Relational row sync skipped (${table}:${rowKey}): ${(err as Error)?.message || String(err)}`);
  }
}

async function withMirrorSavepoint(
  client: pg.PoolClient,
  label: string,
  fn: (localCommits: Array<() => void>) => Promise<void>,
  pendingCommits: Array<() => void>
): Promise<void> {
  const sp = `sp_${label.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 56)}`;
  const localCommits: Array<() => void> = [];
  await client.query(`SAVEPOINT ${sp}`);
  try {
    await fn(localCommits);
    await client.query(`RELEASE SAVEPOINT ${sp}`);
    pendingCommits.push(...localCommits);
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
    console.warn(`[PG-Store] Relational mirror section '${label}' skipped: ${(err as Error)?.message || String(err)}`);
  }
}

async function syncRelationalTables(
  targetDb: MemoryDbClient,
  client: pg.PoolClient,
  dirtyKeys: Set<string>,
  pendingCommits: Array<() => void>
): Promise<void> {
  const validRoleIds = new Set(targetDb.data.roles.map(r => r.id));
  const validUserIds = new Set(targetDb.data.users.map(u => u.id));
  const validRoomTypeIds = new Set(targetDb.data.roomTypes.map(rt => rt.id));
  const validRoomIds = new Set(targetDb.data.rooms.map(r => r.id));
  const validGuestIds = new Set(targetDb.data.guests.map(g => g.id));
  const validReservationIds = new Set(targetDb.data.reservations.map(r => r.id));

  if (dirtyKeys.has("roles")) {
    await withMirrorSavepoint(
      client,
      "roles_sync",
      async (localCommits) => {
        for (const r of targetDb.data.roles) {
          await syncChangedRow(
            client,
            "roles",
            String(r.id),
            `INSERT INTO roles (id, name, description, created_at)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (name) DO NOTHING`,
            [r.id, r.name, r.description ?? null, toIsoRequired(r.created_at)],
            localCommits
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("permissions")) {
    await withMirrorSavepoint(
      client,
      "permissions_sync",
      async (localCommits) => {
        for (const p of targetDb.data.permissions) {
          await syncChangedRow(
            client,
            "permissions",
            String(p.id),
            `INSERT INTO permissions (id, code, description)
             VALUES ($1, $2, $3)
             ON CONFLICT (code) DO NOTHING`,
            [p.id, p.code, p.description ?? null],
            localCommits
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("users")) {
    await withMirrorSavepoint(
      client,
      "users_sync",
      async (localCommits) => {
        for (const u of targetDb.data.users) {
          if (!validRoleIds.has(u.role_id)) continue;
          await syncChangedRow(
            client,
            "users",
            String(u.id),
            `INSERT INTO users (
               id, username, email, mobile, full_name, role_id, lead_cook, password_hash, password_history,
               pin_hash, must_change_password, temp_password_expires_at, require_2fa_setup, totp_enabled,
               totp_secret, pending_totp_secret, totp_recovery_codes, is_demo, is_active,
               failed_login_count, locked_until, failed_pin_count, pin_locked_until, last_login_at,
               created_at, updated_at
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,
               $10,$11,$12,$13,$14,
               $15,$16,$17::jsonb,$18,$19,
               $20,$21,$22,$23,$24,
               $25,$26
             )
             ON CONFLICT (id) DO UPDATE SET
               username = EXCLUDED.username,
               email = EXCLUDED.email,
               mobile = EXCLUDED.mobile,
               full_name = EXCLUDED.full_name,
               role_id = EXCLUDED.role_id,
               lead_cook = EXCLUDED.lead_cook,
               password_hash = EXCLUDED.password_hash,
               password_history = EXCLUDED.password_history,
               pin_hash = EXCLUDED.pin_hash,
               must_change_password = EXCLUDED.must_change_password,
               temp_password_expires_at = EXCLUDED.temp_password_expires_at,
               require_2fa_setup = EXCLUDED.require_2fa_setup,
               totp_enabled = EXCLUDED.totp_enabled,
               totp_secret = EXCLUDED.totp_secret,
               pending_totp_secret = EXCLUDED.pending_totp_secret,
               totp_recovery_codes = EXCLUDED.totp_recovery_codes,
               is_demo = EXCLUDED.is_demo,
               is_active = EXCLUDED.is_active,
               failed_login_count = EXCLUDED.failed_login_count,
               locked_until = EXCLUDED.locked_until,
               failed_pin_count = EXCLUDED.failed_pin_count,
               pin_locked_until = EXCLUDED.pin_locked_until,
               last_login_at = EXCLUDED.last_login_at,
               updated_at = EXCLUDED.updated_at`,
            [
              u.id,
              u.username,
              u.email,
              u.mobile ?? null,
              u.full_name,
              u.role_id,
              Boolean(u.lead_cook),
              u.password_hash,
              JSON.stringify(u.password_history ?? []),
              u.pin_hash ?? null,
              Boolean(u.must_change_password),
              toIsoOrNull(u.temp_password_expires_at),
              Boolean(u.require_2fa_setup),
              Boolean(u.totp_enabled),
              u.totp_secret ?? null,
              u.pending_totp_secret ?? null,
              JSON.stringify(u.totp_recovery_codes ?? []),
              Boolean(u.is_demo),
              u.is_active !== false,
              Number(u.failed_login_count ?? 0),
              toIsoOrNull(u.locked_until),
              Number(u.failed_pin_count ?? 0),
              toIsoOrNull(u.pin_locked_until),
              toIsoOrNull(u.last_login_at),
              toIsoRequired(u.created_at),
              toIsoRequired(u.updated_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("userSessions")) {
    await withMirrorSavepoint(
      client,
      "user_sessions_sync",
      async (localCommits) => {
        for (const s of targetDb.data.userSessions) {
          if (!validUserIds.has(s.user_id)) continue;
          await syncChangedRow(
            client,
            "user_sessions",
            String(s.id),
            `INSERT INTO user_sessions (
               id, user_id, token_hash, device_id, device_key, login_type, user_agent, ip_address,
               is_revoked, expires_at, idle_expires_at, absolute_expires_at, created_at, last_active_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
             ON CONFLICT (id) DO UPDATE SET
               is_revoked = EXCLUDED.is_revoked,
               idle_expires_at = EXCLUDED.idle_expires_at,
               last_active_at = EXCLUDED.last_active_at`,
            [
              s.id,
              s.user_id,
              s.token_hash,
              s.device_id ?? null,
              s.device_key ?? null,
              s.login_type || "password",
              s.user_agent ?? null,
              s.ip_address ?? null,
              Boolean(s.is_revoked),
              toIsoRequired(s.expires_at),
              toIsoOrNull(s.idle_expires_at),
              toIsoOrNull(s.absolute_expires_at),
              toIsoRequired(s.created_at),
              toIsoRequired(s.last_active_at || s.last_activity_at || s.created_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("staffShifts")) {
    await withMirrorSavepoint(
      client,
      "staff_shifts_sync",
      async (localCommits) => {
        for (const sh of targetDb.data.staffShifts as any[]) {
          const sid = sh.staff_id || sh.user_id;
          if (!sid || !validUserIds.has(sid)) continue;
          const u = targetDb.data.users.find(x => x.id === sid);
          const roleName = sh.role || targetDb.data.roles.find(r => r.id === u?.role_id)?.name || "staff";
          await syncChangedRow(
            client,
            "staff_shifts",
            String(sid),
            `INSERT INTO staff_shifts (id, user_id, staff_id, staff_name, role, on_duty, shift_start, shift_end, updated_at)
             VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (staff_id) DO UPDATE SET
               on_duty = EXCLUDED.on_duty,
               shift_start = EXCLUDED.shift_start,
               shift_end = EXCLUDED.shift_end,
               updated_at = EXCLUDED.updated_at`,
            [
              sh.id || `shf_${sid}`,
              sid,
              sh.staff_name || u?.full_name || "Staff",
              roleName,
              Boolean(sh.on_duty),
              toIsoOrNull(sh.shift_start || sh.started_at),
              toIsoOrNull(sh.shift_end || sh.ended_at),
              toIsoRequired(sh.updated_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("staffStatuses")) {
    await withMirrorSavepoint(
      client,
      "staff_statuses_sync",
      async (localCommits) => {
        for (const st of targetDb.data.staffStatuses as any[]) {
          if (!st.user_id || !validUserIds.has(st.user_id)) continue;
          await syncChangedRow(
            client,
            "staff_statuses",
            String(st.user_id),
            `INSERT INTO staff_statuses (user_id, on_duty, status, manual_override, auto_off_duty, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (user_id) DO UPDATE SET
               on_duty = EXCLUDED.on_duty,
               status = EXCLUDED.status,
               manual_override = EXCLUDED.manual_override,
               auto_off_duty = EXCLUDED.auto_off_duty,
               updated_at = EXCLUDED.updated_at`,
            [
              st.user_id,
              Boolean(st.on_duty),
              st.status || "OFF_DUTY",
              Boolean(st.manual_override),
              Boolean(st.auto_off_duty),
              toIsoRequired(st.updated_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("systemSettings")) {
    await withMirrorSavepoint(
      client,
      "system_settings_sync",
      async (localCommits) => {
        for (const s of targetDb.data.systemSettings as any[]) {
          await syncChangedRow(
            client,
            "system_settings",
            String(s.key),
            `INSERT INTO system_settings (key, value, category, description, updated_by, updated_by_name, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (key) DO UPDATE SET
               value = EXCLUDED.value,
               category = COALESCE(EXCLUDED.category, system_settings.category),
               updated_by = EXCLUDED.updated_by,
               updated_by_name = EXCLUDED.updated_by_name,
               updated_at = EXCLUDED.updated_at`,
            [
              s.key,
              String(s.value ?? ""),
              s.category ?? null,
              s.description ?? null,
              s.updated_by ?? null,
              s.updated_by_name ?? null,
              toIsoRequired(s.updated_at)
            ],
            localCommits
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("roomTypes")) {
    await withMirrorSavepoint(
      client,
      "room_types_sync",
      async (localCommits) => {
        for (const rt of targetDb.data.roomTypes as any[]) {
          await syncChangedRow(
            client,
            "room_types",
            String(rt.id),
            `INSERT INTO room_types (id, name, base_rate_paise, base_occupancy, max_occupancy, extra_bed_rate_paise)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               base_rate_paise = EXCLUDED.base_rate_paise,
               base_occupancy = EXCLUDED.base_occupancy,
               max_occupancy = EXCLUDED.max_occupancy,
               extra_bed_rate_paise = EXCLUDED.extra_bed_rate_paise`,
            [
              rt.id,
              rt.name,
              Math.round(Number(rt.base_rate_paise ?? 0)),
              Number(rt.base_occupancy ?? 2),
              Number(rt.max_occupancy ?? 3),
              Math.round(Number(rt.extra_bed_rate_paise ?? 50000))
            ],
            localCommits
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("rooms")) {
    await withMirrorSavepoint(
      client,
      "rooms_sync",
      async (localCommits) => {
        for (const rm of targetDb.data.rooms as any[]) {
          if (!validRoomTypeIds.has(rm.room_type_id)) continue;
          await syncChangedRow(
            client,
            "rooms",
            String(rm.id),
            `INSERT INTO rooms (id, room_number, floor, room_type_id, status, base_rate_paise, notes, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (id) DO UPDATE SET
               room_number = EXCLUDED.room_number,
               floor = EXCLUDED.floor,
               room_type_id = EXCLUDED.room_type_id,
               status = EXCLUDED.status,
               base_rate_paise = EXCLUDED.base_rate_paise,
               notes = EXCLUDED.notes,
               updated_at = EXCLUDED.updated_at`,
            [
              rm.id,
              String(rm.room_number),
              Number(rm.floor ?? 1),
              rm.room_type_id,
              rm.status || "available",
              (rm.custom_rate_paise ?? rm.base_rate_paise) != null
                ? Math.round(Number(rm.custom_rate_paise ?? rm.base_rate_paise))
                : null,
              rm.notes ?? null,
              toIsoRequired(rm.updated_at)
            ],
            localCommits
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("guests")) {
    await withMirrorSavepoint(
      client,
      "guests_sync",
      async (localCommits) => {
        for (const g of targetDb.data.guests as any[]) {
          await syncChangedRow(
            client,
            "guests",
            String(g.id),
            `INSERT INTO guests (id, full_name, mobile, email, nationality, id_type, id_number, address, visits_count, do_not_message, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             ON CONFLICT (id) DO UPDATE SET
               full_name = EXCLUDED.full_name,
               mobile = EXCLUDED.mobile,
               email = EXCLUDED.email,
               id_type = EXCLUDED.id_type,
               id_number = EXCLUDED.id_number,
               address = EXCLUDED.address,
               visits_count = EXCLUDED.visits_count,
               do_not_message = EXCLUDED.do_not_message`,
            [
              g.id,
              g.full_name || "Guest",
              g.mobile || "",
              g.email ?? null,
              g.nationality || "India",
              g.id_type ?? null,
              g.id_number ?? null,
              g.address ?? null,
              Number(g.visits_count ?? 1),
              Boolean(g.do_not_message),
              toIsoRequired(g.created_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("reservations")) {
    await withMirrorSavepoint(
      client,
      "reservations_sync",
      async (localCommits) => {
        const activeResIds = (targetDb.data.reservations as any[])
          .map(r => String(r?.id || ""))
          .filter(Boolean);
        await client.query(
          `UPDATE stays SET reservation_id = NULL WHERE reservation_id IS NOT NULL AND NOT (reservation_id = ANY($1::text[]))`,
          [activeResIds]
        );
        await client.query(
          `DELETE FROM reservations WHERE NOT (id = ANY($1::text[]))`,
          [activeResIds]
        );
        const activeSet = new Set(activeResIds);
        const resRowMap = getSyncedRowMap("reservations");
        localCommits.push(() => {
          for (const k of Array.from(resRowMap.keys())) {
            if (!activeSet.has(k)) resRowMap.delete(k);
          }
        });
        for (const resv of targetDb.data.reservations as any[]) {
          if (!validGuestIds.has(resv.guest_id)) continue;
          await syncChangedRow(
            client,
            "reservations",
            String(resv.id),
            `INSERT INTO reservations (
               id, guest_id, status, booked_by, source, external_reference, booking_reference,
               special_requests, idempotency_key, cancel_reason, cancellation_fee_paise, is_test, room_change_log,
               created_at, updated_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)
             ON CONFLICT (id) DO UPDATE SET
               guest_id = EXCLUDED.guest_id,
               source = EXCLUDED.source,
               external_reference = EXCLUDED.external_reference,
               status = EXCLUDED.status,
               booking_reference = EXCLUDED.booking_reference,
               special_requests = EXCLUDED.special_requests,
               cancel_reason = EXCLUDED.cancel_reason,
               cancellation_fee_paise = EXCLUDED.cancellation_fee_paise,
               room_change_log = EXCLUDED.room_change_log,
               updated_at = EXCLUDED.updated_at`,
            [
              resv.id,
              resv.guest_id,
              resv.status || "confirmed",
              resv.booked_by ?? null,
              resv.source ?? null,
              resv.external_reference ?? null,
              resv.booking_reference ?? null,
              resv.special_requests ?? null,
              resv.idempotency_key ?? null,
              resv.cancel_reason ?? null,
              Math.round(Number(resv.cancellation_fee_paise ?? 0)),
              Boolean(resv.is_test),
              JSON.stringify(resv.room_change_log ?? []),
              toIsoRequired(resv.created_at),
              toIsoRequired(resv.updated_at || resv.created_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("reservationRooms") || dirtyKeys.has("reservations")) {
    await withMirrorSavepoint(
      client,
      "reservation_rooms_sync",
      async (localCommits) => {
        const activeRrIds = (targetDb.data.reservationRooms as any[])
          .map(rr => String(rr?.id || ""))
          .filter(Boolean);
        await client.query(
          `DELETE FROM reservation_rooms WHERE NOT (id = ANY($1::text[]))`,
          [activeRrIds]
        );
        const rrActiveSet = new Set(activeRrIds);
        const rrRowMap = getSyncedRowMap("reservation_rooms");
        localCommits.push(() => {
          for (const k of Array.from(rrRowMap.keys())) {
            if (!rrActiveSet.has(k)) rrRowMap.delete(k);
          }
        });
        for (const rr of targetDb.data.reservationRooms as any[]) {
          if (!validReservationIds.has(rr.reservation_id) || !validRoomIds.has(rr.room_id)) continue;
          await syncChangedRow(
            client,
            "reservation_rooms",
            String(rr.id),
            `INSERT INTO reservation_rooms (
               id, reservation_id, room_id, check_in_date, check_out_date, rate_per_night_paise, gst_rate_percent, status, created_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (id) DO UPDATE SET
               room_id = EXCLUDED.room_id,
               check_in_date = EXCLUDED.check_in_date,
               check_out_date = EXCLUDED.check_out_date,
               rate_per_night_paise = EXCLUDED.rate_per_night_paise,
               gst_rate_percent = EXCLUDED.gst_rate_percent,
               status = EXCLUDED.status`,
            [
              rr.id,
              rr.reservation_id,
              rr.room_id,
              String(rr.check_in_date).slice(0, 10),
              String(rr.check_out_date).slice(0, 10),
              Math.round(Number(rr.rate_per_night_paise ?? 0)),
              Number(rr.gst_rate_percent ?? 5),
              rr.status || "confirmed",
              toIsoRequired(rr.created_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  if (dirtyKeys.has("stays")) {
    await withMirrorSavepoint(
      client,
      "stays_sync",
      async (localCommits) => {
        const activeStayIds = (targetDb.data.stays as any[])
          .map(s => String(s?.id || ""))
          .filter(Boolean);
        await client.query(
          `UPDATE stays SET status = 'cancelled', updated_at = NOW() WHERE status = 'active' AND NOT (id = ANY($1::text[]))`,
          [activeStayIds]
        );
        for (const s of targetDb.data.stays as any[]) {
          if (!validRoomIds.has(s.room_id)) continue;
          const inDate = String(s.check_in_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
          const outDate = String(s.check_out_date || new Date(Date.now() + 86400000).toISOString().slice(0, 10)).slice(0, 10);
          const expIn = toIsoOrNull(s.expected_check_in_at) || `${inDate}T12:00:00+05:30`;
          let expOut = toIsoOrNull(s.expected_check_out_at) || `${outDate}T09:30:00+05:30`;
          if (new Date(expOut).getTime() <= new Date(expIn).getTime()) {
            expOut = new Date(new Date(expIn).getTime() + 3600_000).toISOString();
          }
          const resvId = s.reservation_id && validReservationIds.has(s.reservation_id) ? s.reservation_id : null;
          const leadGuestId = s.lead_guest_id && validGuestIds.has(s.lead_guest_id) ? s.lead_guest_id : null;
          await syncChangedRow(
            client,
            "stays",
            String(s.id),
            `INSERT INTO stays (
               id, reservation_id, room_id, room_number, lead_guest_id, check_in_date, check_out_date,
               rate_per_night_paise, status, stay_type, billing_unit, hours_booked,
               expected_check_in_at, expected_check_out_at, actual_check_out_at,
               price_mode, price_set_by, price_reason, do_not_message, created_at, updated_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
             ON CONFLICT (id) DO UPDATE SET
               room_id = EXCLUDED.room_id,
               room_number = EXCLUDED.room_number,
               status = EXCLUDED.status,
               check_out_date = EXCLUDED.check_out_date,
               expected_check_out_at = EXCLUDED.expected_check_out_at,
               actual_check_out_at = EXCLUDED.actual_check_out_at,
               rate_per_night_paise = EXCLUDED.rate_per_night_paise,
               updated_at = EXCLUDED.updated_at`,
            [
              s.id,
              resvId,
              s.room_id,
              String(s.room_number),
              leadGuestId,
              inDate,
              outDate,
              Math.round(Number(s.rate_per_night_paise ?? s.rent_per_night_paise ?? 0)),
              s.status || "active",
              s.stay_type === "hourly" ? "hourly" : "overnight",
              s.billing_unit === "hour" ? "hour" : "night",
              s.hours_booked != null ? Number(s.hours_booked) : null,
              expIn,
              expOut,
              toIsoOrNull(s.actual_check_out_at),
              s.price_mode === "manual" ? "manual" : "rate_plan",
              s.price_set_by ?? null,
              s.price_reason ?? null,
              Boolean(s.do_not_message),
              toIsoRequired(s.created_at),
              toIsoRequired(s.updated_at || s.created_at)
            ],
            localCommits,
            true
          );
        }
      },
      pendingCommits
    );
  }

  // Append-only tables: strictly INSERT ... ON CONFLICT (id) DO NOTHING for new rows ONLY
  if (dirtyKeys.has("auditLogs")) {
    for (const a of targetDb.data.auditLogs as any[]) {
      if (!a?.id || syncedAuditIds.has(a.id)) continue;
      await withMirrorSavepoint(
        client,
        `audit_${a.id}`,
        async (localCommits) => {
          await client.query(
            `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, before_state, after_state, reason, ip_address, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (id) DO NOTHING`,
            [
              a.id,
              a.user_id ?? null,
              a.action || "audit:event",
              a.entity_type || "system",
              a.entity_id ?? null,
              a.before_state != null ? String(a.before_state) : null,
              a.after_state != null ? String(a.after_state) : null,
              a.reason ?? null,
              a.ip_address ?? null,
              toIsoRequired(a.created_at)
            ]
          );
          localCommits.push(() => {
            syncedAuditIds.add(a.id);
          });
        },
        pendingCommits
      );
    }
  }

  if (dirtyKeys.has("invoices")) {
    for (const inv of targetDb.data.invoices as any[]) {
      const invId = inv?.id || inv?.invoice_number;
      if (!invId || syncedInvoiceIds.has(invId)) continue;
      await withMirrorSavepoint(
        client,
        `inv_${invId}`,
        async (localCommits) => {
          await client.query(
            `INSERT INTO invoices (
               id, invoice_number, financial_year, sequence_number, stay_id, group_booking_id,
               customer_name, customer_mobile, customer_gstin, no_of_pax, total_rooms,
               invoice_date, check_in_date, check_out_date, nights, items,
               subtotal_paise, cgst_paise, sgst_paise, igst_paise,
               advance_paise, guest_charges_paise, cancellation_charges_paise,
               total_receipt_paise, total_in_words, payment_mode, payment_reference, settled_by, created_at
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,
               $17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29
             )
             ON CONFLICT (id) DO NOTHING`,
            [
              invId,
              inv.invoice_number,
              inv.financial_year || "26-27",
              Number(inv.sequence_number ?? 1),
              inv.stay_id || "",
              inv.group_booking_id ?? null,
              inv.customer_name || "Guest",
              inv.customer_mobile || "",
              inv.customer_gstin ?? null,
              String(inv.no_of_pax ?? "1"),
              String(inv.total_rooms ?? "1"),
              String(inv.invoice_date || ""),
              String(inv.check_in_date || ""),
              String(inv.check_out_date || ""),
              Number(inv.nights ?? 1),
              JSON.stringify(inv.items ?? []),
              Math.round(Number(inv.subtotal_paise ?? 0)),
              Math.round(Number(inv.cgst_paise ?? 0)),
              Math.round(Number(inv.sgst_paise ?? 0)),
              Math.round(Number(inv.igst_paise ?? 0)),
              Math.round(Number(inv.advance_paise ?? 0)),
              Math.round(Number(inv.guest_charges_paise ?? 0)),
              Math.round(Number(inv.cancellation_charges_paise ?? 0)),
              Math.round(Number(inv.total_receipt_paise ?? inv.total_paise ?? 0)),
              String(inv.total_in_words ?? inv.amount_in_words ?? ""),
              String(inv.payment_mode ?? "Cash"),
              inv.payment_reference ?? null,
              inv.settled_by ?? inv.created_by ?? null,
              toIsoRequired(inv.created_at)
            ]
          );
          localCommits.push(() => {
            syncedInvoiceIds.add(invId);
          });
        },
        pendingCommits
      );
    }
  }

  if (dirtyKeys.has("externalPayments")) {
    for (const p of targetDb.data.externalPayments as any[]) {
      if (!p?.id || syncedPaymentIds.has(p.id)) continue;
      await withMirrorSavepoint(
        client,
        `pay_${p.id}`,
        async (localCommits) => {
          await client.query(
            `INSERT INTO external_payments (id, reservation_id, gateway_reference, amount_paise, payment_mode, verified, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (id) DO NOTHING`,
            [
              p.id,
              p.reservation_id ?? null,
              String(p.gateway_reference ?? p.id),
              Math.round(Number(p.amount_paise ?? 0)),
              String(p.payment_mode ?? "UPI"),
              Boolean(p.verified),
              toIsoRequired(p.created_at)
            ]
          );
          localCommits.push(() => {
            syncedPaymentIds.add(p.id);
          });
        },
        pendingCommits
      );
    }
  }
}

function getDirtyCollections(targetDb: MemoryDbClient): {
  dirtyEntries: Array<[string, string]>;
  dirtyKeys: Set<string>;
} {
  const dirtyEntries: Array<[string, string]> = [];
  const dirtyKeys = new Set<string>();
  for (const key of Object.keys(targetDb.data) as Array<Extract<keyof DatabaseState, string>>) {
    const serialized = JSON.stringify(targetDb.data[key]);
    if (lastSavedJsonByKey.get(key) !== serialized) {
      dirtyEntries.push([key, serialized]);
      dirtyKeys.add(key);
    }
  }
  return { dirtyEntries, dirtyKeys };
}

async function persistDirtyToPostgres(
  targetDb: MemoryDbClient,
  options?: { force?: boolean }
): Promise<void> {
  if (!isPostgresStoreEnabled()) return;

  const { dirtyEntries, dirtyKeys } = getDirtyCollections(targetDb);
  if (dirtyEntries.length === 0) return;

  if (!options?.force && Date.now() < pgBackoffUntilMs) {
    // Keep dirty keys unsaved so pending in-memory mutations flush once backoff expires
    return;
  }

  let client: pg.PoolClient | null = null;
  try {
    client = await getPool().connect();

    // 1. Commit authoritative JSONB collections FIRST in an isolated transaction so
    //    secondary relational mirror constraints NEVER roll back saved bookings or app state.
    await client.query("BEGIN");
    for (const [key, serialized] of dirtyEntries) {
      await client.query(
        `INSERT INTO app_state_collections (collection_key, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (collection_key) DO UPDATE SET
           payload = EXCLUDED.payload,
           updated_at = NOW()`,
        [key, serialized]
      );
    }
    await client.query("COMMIT");

    for (const [key, serialized] of dirtyEntries) {
      lastSavedJsonByKey.set(key, serialized);
    }
    clearPgBackoff();
  } catch (err) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }
    recordPgFailure(err, "Persistence");
    if (client) {
      try {
        client.release();
      } catch {
        // ignore release error
      }
    }
    return;
  }

  // 2. Sync normalized relational mirror tables in a separate savepoint-isolated transaction
  try {
    await client.query("BEGIN");
    const pendingCommits: Array<() => void> = [];
    await syncRelationalTables(targetDb, client, dirtyKeys, pendingCommits);
    await client.query("COMMIT");
    for (const applyCommit of pendingCommits) {
      applyCommit();
    }
  } catch (err) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }
    console.warn(
      `[PG-Store] Relational mirror sync warning (primary JSONB snapshot already committed): ${(err as Error)?.message || String(err)}`
    );
  } finally {
    if (client) {
      try {
        client.release();
      } catch {
        // ignore release error
      }
    }
  }
}

function scheduleCoalescedPersist(targetDb: MemoryDbClient): void {
  if (!isPostgresStoreEnabled() || !initialized) return;
  if (Date.now() < pgBackoffUntilMs || saveDebounceTimer) return;
  saveDebounceTimer = setTimeout(() => {
    saveDebounceTimer = null;
    void enqueuePostgresPersist(targetDb);
  }, SAVE_DEBOUNCE_MS);
  if (saveDebounceTimer.unref) saveDebounceTimer.unref();
}

export function enqueuePostgresPersist(
  targetDb: MemoryDbClient,
  options?: { force?: boolean }
): Promise<void> {
  if (!isPostgresStoreEnabled() || !initialized) return Promise.resolve();
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  persistChain = persistChain
    .then(() => persistDirtyToPostgres(targetDb, options))
    .catch(err => {
      recordPgFailure(err, "Background flush");
    });
  return persistChain;
}

export async function flushPostgresWrites(
  targetDb: MemoryDbClient,
  options?: { force?: boolean; timeoutMs?: number }
): Promise<void> {
  if (!isPostgresStoreEnabled() || !initialized) return;
  if (!options?.force && Date.now() < pgBackoffUntilMs) return;
  const timeoutMs = Math.max(250, Number(options?.timeoutMs ?? 6_000));
  try {
    await Promise.race([
      enqueuePostgresPersist(targetDb, { force: options?.force }),
      new Promise<void>(resolve => setTimeout(resolve, timeoutMs))
    ]);
  } catch (err) {
    recordPgFailure(err, "flushPostgresWrites");
  }
}

/**
 * Reloads roles, users, active sessions, shifts & statuses from PostgreSQL so
 * external scripts (npm run staff:create, owner:recover) take effect without restarting the server.
 */
export async function refreshAuthFromPostgres(
  targetDb: MemoryDbClient,
  options?: { minIntervalMs?: number }
): Promise<void> {
  if (!isPostgresStoreEnabled()) return;
  const now = Date.now();
  if (now < pgBackoffUntilMs) return;
  if (options?.minIntervalMs && lastAuthRefreshAtMs > 0 && now - lastAuthRefreshAtMs < options.minIntervalMs) {
    return;
  }
  if (authRefreshInFlight) {
    return authRefreshInFlight;
  }

  authRefreshInFlight = (async () => {
    let client: pg.PoolClient | null = null;
    try {
      if (initialized && getDirtyCollections(targetDb).dirtyEntries.length > 0) {
        await flushPostgresWrites(targetDb);
      }
      client = await Promise.race([
        getPool().connect(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("pg connect timeout")), 5_000))
      ]);
      const [rolesRes, usersRes, sessionsRes, shiftsRes, statusesRes] = await Promise.race([
        Promise.all([
          client.query(`SELECT id, name, description, created_at FROM roles`),
          client.query(`SELECT * FROM users`),
          client.query(`SELECT * FROM user_sessions WHERE expires_at > NOW() - INTERVAL '1 day'`),
          client.query(`SELECT * FROM staff_shifts`).catch(() => ({ rows: [] })),
          client.query(`SELECT * FROM staff_statuses`).catch(() => ({ rows: [] }))
        ]),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("pg auth refresh query timeout")), 5_000))
      ]);
      if (rolesRes.rows.length > 0) {
        targetDb.data.roles = mergeById(
          targetDb.data.roles,
          rolesRes.rows.map(r => ({ ...r, created_at: toIsoRequired(r.created_at) }))
        );
      }
      if (usersRes.rows.length > 0) {
        targetDb.data.users = mergeById(targetDb.data.users, usersRes.rows.map(mapPgUserRow));
      }
      if (sessionsRes.rows.length > 0) {
        targetDb.data.userSessions = mergeById(targetDb.data.userSessions, sessionsRes.rows.map(mapPgSessionRow));
      }
      if (shiftsRes.rows.length > 0) {
        targetDb.data.staffShifts = mergeById(
          targetDb.data.staffShifts,
          shiftsRes.rows.map((s: any) => ({
            ...s,
            staff_id: s.staff_id || s.user_id,
            user_id: s.user_id || s.staff_id,
            on_duty: Boolean(s.on_duty),
            shift_start: toIsoOrNull(s.shift_start || s.started_at),
            shift_end: toIsoOrNull(s.shift_end || s.ended_at),
            updated_at: toIsoRequired(s.updated_at)
          })),
          "staff_id"
        );
      }
      if (statusesRes.rows.length > 0) {
        targetDb.data.staffStatuses = mergeById(
          targetDb.data.staffStatuses ?? [],
          statusesRes.rows.map((st: any) => ({
            ...st,
            on_duty: Boolean(st.on_duty),
            updated_at: toIsoRequired(st.updated_at)
          })),
          "user_id"
        );
      }
      for (const key of ["roles", "users", "userSessions", "staffShifts", "staffStatuses"] as Array<Extract<keyof DatabaseState, string>>) {
        lastSavedJsonByKey.set(key, JSON.stringify(targetDb.data[key]));
      }
      lastAuthRefreshAtMs = Date.now();
      clearPgBackoff();
    } catch (err) {
      recordPgFailure(err, "refreshAuthFromPostgres");
    } finally {
      if (client) {
        try {
          client.release();
        } catch {
          // ignore release errors
        }
      }
      authRefreshInFlight = null;
    }
  })();

  return authRefreshInFlight;
}

async function connectWithRetry(maxAttempts = 8): Promise<pg.PoolClient> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await getPool().connect();
    } catch (err) {
      lastErr = err;
      if (isQuotaOrComputeError(err)) {
        throw new Error(
          `[PG-Store] Neon compute quota reached (SQLSTATE 53000 / HTTP 402): ${(err as Error).message}. Existing data remains intact in PostgreSQL; reset/upgrade plan in Neon Console or wait for monthly reset.`
        );
      }
      const delayMs = Math.min(30_000, 1000 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 500);
      console.warn(`[PG-Store] Connect attempt ${attempt}/${maxAttempts} failed (${(err as Error).message}). Retrying in ${delayMs}ms...`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

export async function initPostgresRuntimeStore(targetDb: MemoryDbClient): Promise<void> {
  if (!isPostgresStoreEnabled()) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const client = await connectWithRetry();
    try {
      await ensureSnapshotTable(client);
      await hydrateFromPostgres(targetDb, client);
      for (const key of Object.keys(targetDb.data) as Array<Extract<keyof DatabaseState, string>>) {
        lastSavedJsonByKey.set(key, JSON.stringify(targetDb.data[key]));
      }
      initialized = true;
      pgBackoffUntilMs = 0;
      lastFailureWasQuota = false;
      targetDb.setSaveHook(() => {
        scheduleCoalescedPersist(targetDb);
      });
      if (!periodicTimer) {
        periodicTimer = setInterval(() => {
          void enqueuePostgresPersist(targetDb);
        }, PERIODIC_FLUSH_MS);
        periodicTimer.unref();
      }
      console.log(
        `[PG-Store] Hydrated PostgreSQL runtime store (${targetDb.data.users.length} users, ${targetDb.data.rooms.length} rooms, ${targetDb.data.reservations.length} reservations, ${targetDb.data.invoices.length} invoices).`
      );
    } finally {
      client.release();
    }
  })();

  return initPromise;
}

export async function closePostgresRuntimeStore(targetDb: MemoryDbClient): Promise<void> {
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
  }
  if (periodicTimer) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
  await flushPostgresWrites(targetDb, {
    force: !lastFailureWasQuota,
    timeoutMs: 8_000
  });
  if (pool) {
    await pool.end();
    pool = null;
  }
  initialized = false;
  initPromise = null;
}
