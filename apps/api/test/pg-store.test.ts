import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { MemoryDbClient } from "../src/db/client.js";
import {
  initPostgresRuntimeStore,
  flushPostgresWrites,
  refreshAuthFromPostgres,
  closePostgresRuntimeStore,
  setPostgresStorePoolForTest,
  getPostgresStoreHealth
} from "../src/db/pg-store.js";
import { checkPostgresHealth } from "../src/db/pg-health.js";

function createFakePgPool(seedTables: Partial<Record<string, any[]>> = {}) {
  const executedSql: Array<{ sql: string; params?: any[] }> = [];
  const tables: Record<string, any[]> = {
    app_state_collections: [],
    roles: [],
    permissions: [],
    role_permissions: [],
    users: [],
    user_sessions: [],
    staff_shifts: [],
    staff_statuses: [],
    system_settings: [],
    audit_logs: [],
    invoices: [],
    external_payments: [],
    room_types: [],
    rooms: [],
    guests: [],
    reservations: [],
    reservation_rooms: [],
    stays: [],
    ...seedTables
  };

  const runQuery = async (sql: string, params?: any[]) => {
    const trimmed = sql.trim().replace(/\s+/g, " ");
    executedSql.push({ sql: trimmed, params });

    if (trimmed === "BEGIN" || trimmed === "COMMIT" || trimmed === "ROLLBACK" || trimmed.startsWith("CREATE TABLE")) {
      return { rows: [] };
    }
    if (trimmed.startsWith("SELECT collection_key, payload FROM app_state_collections")) {
      return { rows: tables.app_state_collections };
    }
    if (trimmed.startsWith("SELECT id, name, description, created_at FROM roles")) return { rows: tables.roles };
    if (trimmed.startsWith("SELECT id, code, description FROM permissions")) return { rows: tables.permissions };
    if (trimmed.startsWith("SELECT role_id, permission_id FROM role_permissions")) return { rows: tables.role_permissions };
    if (trimmed.startsWith("SELECT * FROM users")) return { rows: tables.users };
    if (trimmed.startsWith("SELECT * FROM user_sessions")) return { rows: tables.user_sessions };
    if (trimmed.startsWith("SELECT * FROM staff_shifts")) return { rows: tables.staff_shifts };
    if (trimmed.startsWith("SELECT * FROM staff_statuses")) return { rows: tables.staff_statuses };
    if (trimmed.startsWith("SELECT * FROM system_settings")) return { rows: tables.system_settings };
    if (trimmed.startsWith("SELECT * FROM audit_logs")) return { rows: tables.audit_logs };
    if (trimmed.startsWith("SELECT * FROM invoices")) return { rows: tables.invoices };
    if (trimmed.startsWith("SELECT * FROM external_payments")) return { rows: tables.external_payments };
    if (trimmed.startsWith("SELECT * FROM room_types")) return { rows: tables.room_types };
    if (trimmed.startsWith("SELECT * FROM rooms")) return { rows: tables.rooms };
    if (trimmed.startsWith("SELECT * FROM guests")) return { rows: tables.guests };
    if (trimmed.startsWith("SELECT * FROM reservations")) return { rows: tables.reservations };
    if (trimmed.startsWith("SELECT * FROM reservation_rooms")) return { rows: tables.reservation_rooms };
    if (trimmed.startsWith("SELECT * FROM stays")) return { rows: tables.stays };

    if (trimmed.startsWith("INSERT INTO app_state_collections")) {
      const [collection_key, payloadJson] = params || [];
      const payload = JSON.parse(payloadJson);
      const idx = tables.app_state_collections.findIndex(r => r.collection_key === collection_key);
      if (idx >= 0) tables.app_state_collections[idx].payload = payload;
      else tables.app_state_collections.push({ collection_key, payload });
      return { rows: [] };
    }

    return { rows: [] };
  };

  const fakeClient = {
    query: runQuery,
    release: () => {}
  };

  const fakePool: any = {
    connect: async () => fakeClient,
    end: async () => {},
    executedSql,
    tables
  };
  return fakePool;
}

describe("PostgreSQL Runtime Persistence Store", () => {
  afterEach(() => {
    setPostgresStorePoolForTest(null);
  });

  it("hydrates staff:create relational users on startup and picks up newly inserted Postgres users without restart", async () => {
    const fakePool = createFakePgPool({
      roles: [{ id: "role_owner", name: "owner", description: "Owner", created_at: "2026-12-01T00:00:00.000Z" }],
      users: [
        {
          id: "usr_staff_anirban",
          username: "anirban",
          email: "anirban@coastalview.local",
          full_name: "Anirban Owner",
          role_id: "role_owner",
          password_hash: "$argon2id$v=19$m=19456,t=2,p=1$fakehash",
          must_change_password: true,
          require_2fa_setup: true,
          totp_enabled: false,
          is_demo: false,
          is_active: true,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-01T00:00:00.000Z"
        }
      ]
    });

    setPostgresStorePoolForTest(fakePool);
    const testDb = new MemoryDbClient(":memory:");
    await initPostgresRuntimeStore(testDb);

    expect(testDb.findUserByUsernameOrEmail("anirban")?.id).toBe("usr_staff_anirban");

    // Simulate external `npm run staff:create -- --pg` adding a second cook while server is running
    fakePool.tables.roles.push({ id: "role_cook", name: "cook", description: "Cook", created_at: "2026-12-01T00:00:00.000Z" });
    fakePool.tables.users.push({
      id: "usr_staff_cook2",
      username: "rakesh",
      email: "rakesh@coastalview.local",
      full_name: "Rakesh Cook",
      role_id: "role_cook",
      password_hash: "$argon2id$v=19$m=19456,t=2,p=1$fakehash2",
      must_change_password: true,
      totp_enabled: false,
      is_demo: false,
      is_active: true,
      created_at: "2026-12-01T01:00:00.000Z",
      updated_at: "2026-12-01T01:00:00.000Z"
    });

    await refreshAuthFromPostgres(testDb);
    expect(testDb.findUserByUsernameOrEmail("rakesh")?.id).toBe("usr_staff_cook2");
    await closePostgresRuntimeStore(testDb);
  });

  it("persists collections and enforces append-only inserts (never UPDATE/DELETE) on audit_logs, invoices, external_payments", async () => {
    const fakePool = createFakePgPool({
      roles: [{ id: "role_owner", name: "owner", description: "Owner", created_at: "2026-12-01T00:00:00.000Z" }]
    });

    setPostgresStorePoolForTest(fakePool);
    const testDb = new MemoryDbClient(":memory:");
    await initPostgresRuntimeStore(testDb);

    testDb.data.auditLogs.push({
      id: "aud_1",
      user_id: "usr_staff_anirban",
      action: "auth:login",
      entity_type: "user_session",
      created_at: "2026-12-01T02:00:00.000Z"
    });
    testDb.data.invoices.push({
      id: "inv_1",
      invoice_number: "CV/26-27/000001",
      financial_year: "26-27",
      sequence_number: 1,
      stay_id: "sty_1",
      customer_name: "Guest",
      customer_mobile: "9000000001",
      no_of_pax: "2",
      total_rooms: "1",
      invoice_date: "2026-12-01",
      check_in_date: "2026-12-01",
      check_out_date: "2026-12-02",
      nights: 1,
      total_paise: 250000,
      amount_in_words: "Two Thousand Five Hundred",
      created_by: "usr_staff_anirban",
      created_at: "2026-12-01T02:00:00.000Z",
      updated_at: "2026-12-01T02:00:00.000Z"
    });
    testDb.data.externalPayments.push({
      id: "pay_1",
      gateway_reference: "rzp_test_123",
      amount_paise: 250000,
      payment_mode: "UPI",
      verified: true,
      created_at: "2026-12-01T02:00:00.000Z"
    });
    testDb.save();

    await flushPostgresWrites(testDb);

    // Trigger a second flush after adding another audit log; aud_1/inv_1/pay_1 must NOT be re-inserted or updated
    testDb.data.auditLogs.push({
      id: "aud_2",
      user_id: "usr_staff_anirban",
      action: "order:create",
      entity_type: "order",
      created_at: "2026-12-01T02:05:00.000Z"
    });
    testDb.save();
    await flushPostgresWrites(testDb);

    const queries = fakePool.executedSql.map((q: any) => q.sql);
    expect(queries.some((s: string) => s.startsWith("INSERT INTO audit_logs") && s.includes("ON CONFLICT (id) DO NOTHING"))).toBe(true);
    expect(queries.some((s: string) => s.startsWith("INSERT INTO invoices") && s.includes("ON CONFLICT (id) DO NOTHING"))).toBe(true);
    expect(queries.some((s: string) => s.startsWith("INSERT INTO external_payments") && s.includes("ON CONFLICT (id) DO NOTHING"))).toBe(true);
    expect(queries.some((s: string) => /\b(UPDATE|DELETE)\b.*\b(audit_logs|invoices|external_payments)\b/i.test(s))).toBe(false);

    await closePostgresRuntimeStore(testDb);
  });

  it("coerces string-encoded BIGINT invoice fields from Postgres without string concatenation in GST reports", async () => {
    const fakePool = createFakePgPool({
      invoices: [
        {
          id: "inv_pg_str_1",
          invoice_number: "CV/26-27/000001",
          financial_year: "26-27",
          sequence_number: "1",
          stay_id: "sty_pg_1",
          customer_name: "SHUBHRANGSU CHOUDHURY",
          customer_mobile: "9830011111",
          no_of_pax: "6 Persons",
          total_rooms: "03 Rooms",
          invoice_date: "06.12.2026",
          check_in_date: "04.12.2026",
          check_out_date: "06.12.2026",
          nights: "2",
          items: [
            { description: "Accommodation Charges — Deluxe", amountPaise: 600000, taxRatePercent: 5, sacCode: "996311" },
            { description: "Restaurant Dining (Order #1)", amountPaise: 18000, taxRatePercent: 5, sacCode: "996331" }
          ],
          subtotal_paise: "618000",
          cgst_paise: "15450",
          sgst_paise: "15450",
          igst_paise: "0",
          advance_paise: "0",
          guest_charges_paise: "0",
          cancellation_charges_paise: "0",
          total_receipt_paise: "648900",
          total_in_words: "Rupees Six Thousand Four Hundred Eighty Nine Only",
          payment_mode: "upi",
          created_at: "2026-12-06T10:00:00.000Z"
        }
      ]
    });

    setPostgresStorePoolForTest(fakePool);
    const testDb = new MemoryDbClient(":memory:");
    await initPostgresRuntimeStore(testDb);

    const report = testDb.getGstComplianceReport("2026-12-01", "2026-12-07");
    expect(report.invoicesCount).toBe(1);
    expect(report.totals.accommodationTaxablePaise).toBe(600000);
    expect(report.totals.foodTaxablePaise).toBe(18000);
    expect(report.totals.cgstPaise).toBe(15450);
    expect(report.totals.sgstPaise).toBe(15450);
    expect(report.totals.totalGstPaise).toBe(30900);
    expect(report.totals.grandTotalPaise).toBe(648900);

    await closePostgresRuntimeStore(testDb);
  });

  it("syncs only modified relational rows on subsequent flushes (per-row delta diffing)", async () => {
    const fakePool = createFakePgPool({
      roles: [{ id: "role_owner", name: "owner", description: "Owner", created_at: "2026-12-01T00:00:00.000Z" }],
      users: [
        {
          id: "usr_owner",
          username: "owner",
          email: "owner@coastalview.local",
          full_name: "Owner",
          role_id: "role_owner",
          password_hash: "h",
          is_active: true,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-01T00:00:00.000Z"
        }
      ]
    });

    setPostgresStorePoolForTest(fakePool);
    const testDb = new MemoryDbClient(":memory:");
    await initPostgresRuntimeStore(testDb);

    testDb.data.userSessions.push(
      {
        id: "ses_1",
        user_id: "usr_owner",
        token_hash: "th_1",
        is_revoked: false,
        expires_at: "2026-12-10T00:00:00.000Z",
        idle_expires_at: "2026-12-01T00:15:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
        last_active_at: "2026-12-01T00:00:00.000Z"
      } as any,
      {
        id: "ses_2",
        user_id: "usr_owner",
        token_hash: "th_2",
        is_revoked: false,
        expires_at: "2026-12-10T00:00:00.000Z",
        idle_expires_at: "2026-12-01T00:15:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
        last_active_at: "2026-12-01T00:00:00.000Z"
      } as any
    );
    await flushPostgresWrites(testDb);

    const firstCount = fakePool.executedSql.filter((q: any) => q.sql.startsWith("INSERT INTO user_sessions")).length;
    expect(firstCount).toBe(2);

    fakePool.executedSql.length = 0;
    testDb.data.userSessions[0].last_active_at = "2026-12-01T00:05:00.000Z";
    testDb.data.userSessions[0].idle_expires_at = "2026-12-01T00:20:00.000Z";
    await flushPostgresWrites(testDb);

    const secondQueries = fakePool.executedSql.filter((q: any) => q.sql.startsWith("INSERT INTO user_sessions"));
    expect(secondQueries).toHaveLength(1);
    expect(secondQueries[0].params?.[0]).toBe("ses_1");

    await closePostgresRuntimeStore(testDb);
  });

  it("backs off on Neon quota limit (SQLSTATE 53000) without dropping data and syncs once quota recovers", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = new Date("2026-12-18T10:00:00.000Z").getTime();
    vi.setSystemTime(t0);

    try {
      const fakePool = createFakePgPool({
        roles: [{ id: "role_owner", name: "owner", description: "Owner", created_at: "2026-12-01T00:00:00.000Z" }]
      });

      let rejectWrites = false;
      const baseConnect = fakePool.connect.bind(fakePool);
      fakePool.connect = async () => {
        const client = await baseConnect();
        return {
          query: async (sql: string, params?: any[]) => {
            if (rejectWrites && sql.trim().startsWith("INSERT INTO app_state_collections")) {
              const quotaErr: any = new Error("Your project has exceeded the compute time quota");
              quotaErr.code = "53000";
              throw quotaErr;
            }
            return client.query(sql, params);
          },
          release: () => client.release()
        };
      };

      setPostgresStorePoolForTest(fakePool);
      const testDb = new MemoryDbClient(":memory:");
      await initPostgresRuntimeStore(testDb);

      // Simulate hitting Neon Free compute quota
      rejectWrites = true;
      testDb.data.guests.push({
        id: "gst_safe_1",
        full_name: "Safe Guest",
        mobile: "9999988888",
        nationality: "India",
        visits_count: 1,
        do_not_message: false,
        created_at: "2026-12-18T10:00:00.000Z"
      });

      await expect(flushPostgresWrites(testDb)).resolves.toBeUndefined();
      const healthDuringQuota = getPostgresStoreHealth();
      expect(healthDuringQuota.backoffActive).toBe(true);
      expect(healthDuringQuota.quotaExceeded).toBe(true);

      // Health check must immediately report degraded without hitting Postgres during backoff
      const pgHealth = await checkPostgresHealth({ force: true });
      expect(pgHealth.ok).toBe(false);
      expect(pgHealth.backoffActive).toBe(true);

      // Further saves during the 5-minute backoff must stay queued locally without hammering Neon
      fakePool.executedSql.length = 0;
      testDb.data.guests.push({
        id: "gst_safe_2",
        full_name: "Second Safe Guest",
        mobile: "9999977777",
        nationality: "India",
        visits_count: 1,
        do_not_message: false,
        created_at: "2026-12-18T10:01:00.000Z"
      });
      await flushPostgresWrites(testDb);
      expect(fakePool.executedSql).toHaveLength(0);
      expect(testDb.data.guests).toHaveLength(2);

      // Neon quota resets / recovers after backoff expires -> all pending rows sync completely
      rejectWrites = false;
      vi.setSystemTime(t0 + 6 * 60 * 1000);
      await flushPostgresWrites(testDb);

      expect(getPostgresStoreHealth().backoffActive).toBe(false);
      const guestSnap = fakePool.tables.app_state_collections.find((r: any) => r.collection_key === "guests");
      expect(guestSnap?.payload).toHaveLength(2);

      // Verify refreshAuthFromPostgres honors minIntervalMs cooldown
      fakePool.executedSql.length = 0;
      await refreshAuthFromPostgres(testDb, { minIntervalMs: 60_000 });
      expect(fakePool.executedSql.length).toBeGreaterThan(0);

      fakePool.executedSql.length = 0;
      await refreshAuthFromPostgres(testDb, { minIntervalMs: 60_000 });
      expect(fakePool.executedSql).toHaveLength(0);

      await closePostgresRuntimeStore(testDb);
    } finally {
      vi.useRealTimers();
    }
  });
});
