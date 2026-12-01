#!/usr/bin/env node
/**
 * JSON -> PostgreSQL Data Migration Script with --dry-run, row counts, and SHA-256 checksums.
 * Usage:
 *   DATABASE_URL=postgres://... node scripts/migrate-json-to-pg.mjs --source ./apps/api/coastal_view.json --dry-run
 *   DATABASE_URL=postgres://... node scripts/migrate-json-to-pg.mjs --source ./apps/api/coastal_view.json --apply
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { Pool } = require("pg");

const args = process.argv.slice(2);
const isApply = args.includes("--apply");
const isDryRun = args.includes("--dry-run") || !isApply;
const srcIdx = args.indexOf("--source");
const sourcePath = path.resolve(
  process.cwd(),
  srcIdx >= 0 && args[srcIdx + 1] ? args[srcIdx + 1] : "./apps/api/coastal_view.json"
);

if (!process.env.DATABASE_URL) {
  console.error("FATAL: DATABASE_URL is required.");
  process.exit(1);
}
if (!fs.existsSync(sourcePath)) {
  console.error(`FATAL: Source JSON file not found: ${sourcePath}`);
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(sourcePath, "utf8"));

function sha256Ids(rows) {
  const normalized = (rows || [])
    .map((r) => `${r.id || r.key || ""}|${r.created_at || ""}`)
    .sort()
    .join("\n");
  return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

function sumPaise(rows, field) {
  return (rows || []).reduce((acc, r) => acc + Number(r[field] || 0), 0);
}

async function migrate() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  const summary = [
    ["roles", raw.roles || []],
    ["permissions", raw.permissions || []],
    ["users", raw.users || []],
    ["room_types", raw.roomTypes || []],
    ["rooms", raw.rooms || []],
    ["guests", raw.guests || []],
    ["reservations", raw.reservations || []],
    ["stays", raw.stays || []],
    ["orders", raw.orders || []],
    ["invoices", raw.invoices || []],
    ["external_payments", raw.externalPayments || []],
    ["alarms", raw.alarms || []],
    ["audit_logs", raw.auditLogs || []]
  ];

  console.log(`\n=== Coastal View JSON -> PostgreSQL Migration (${isDryRun ? "DRY RUN" : "APPLY"}) ===`);
  console.log(`Source: ${sourcePath}\n`);

  try {
    await client.query("BEGIN");

    for (const r of raw.roles || []) {
      await client.query(
        `INSERT INTO roles (id, name, description, created_at)
         VALUES ($1,$2,$3,COALESCE($4::timestamptz, NOW()))
         ON CONFLICT (id) DO NOTHING`,
        [r.id, r.name, r.description || null, r.created_at || null]
      );
    }

    for (const p of raw.permissions || []) {
      await client.query(
        `INSERT INTO permissions (id, code, description)
         VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING`,
        [p.id, p.code, p.description || null]
      );
    }

    for (const rp of raw.rolePermissions || []) {
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [rp.role_id, rp.permission_id]
      );
    }

    for (const u of raw.users || []) {
      await client.query(
        `INSERT INTO users (
           id, username, email, mobile, full_name, role_id, password_hash, pin_hash,
           totp_secret, totp_enabled, is_demo, is_active, failed_login_count, locked_until, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15::timestamptz,NOW()),COALESCE($16::timestamptz,NOW()))
         ON CONFLICT (id) DO NOTHING`,
        [
          u.id,
          u.username || (u.email ? u.email.split("@")[0] : u.id),
          u.email,
          u.mobile || null,
          u.full_name,
          u.role_id,
          u.password_hash,
          u.pin_hash || null,
          u.totp_secret || null,
          Boolean(u.totp_enabled),
          Boolean(u.is_demo),
          u.is_active !== false,
          Number(u.failed_login_count || 0),
          u.locked_until || null,
          u.created_at || null,
          u.updated_at || null
        ]
      );
    }

    for (const rt of raw.roomTypes || []) {
      await client.query(
        `INSERT INTO room_types (id, name, base_rate_paise, base_occupancy, max_occupancy, extra_bed_rate_paise)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [rt.id, rt.name, rt.base_rate_paise, rt.base_occupancy || 2, rt.max_occupancy || 3, rt.extra_bed_rate_paise || 50000]
      );
    }

    for (const rm of raw.rooms || []) {
      await client.query(
        `INSERT INTO rooms (id, room_number, floor, room_type_id, status, base_rate_paise, notes, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz,NOW())) ON CONFLICT (id) DO NOTHING`,
        [rm.id, rm.room_number, rm.floor, rm.room_type_id, rm.status, rm.base_rate_paise || null, rm.notes || null, rm.updated_at || null]
      );
    }

    for (const g of raw.guests || []) {
      await client.query(
        `INSERT INTO guests (id, full_name, mobile, email, nationality, id_type, id_number, address, visits_count, do_not_message, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11::timestamptz,NOW())) ON CONFLICT (id) DO NOTHING`,
        [g.id, g.full_name, g.mobile, g.email || null, g.nationality || "India", g.id_type || null, g.id_number || null, g.address || null, g.visits_count || 1, Boolean(g.do_not_message), g.created_at || null]
      );
    }

    for (const inv of raw.invoices || []) {
      await client.query(
        `INSERT INTO invoices (
           id, invoice_number, financial_year, sequence_number, stay_id, group_booking_id,
           customer_name, customer_mobile, customer_gstin, no_of_pax, total_rooms,
           invoice_date, check_in_date, check_out_date, nights, items,
           subtotal_paise, cgst_paise, sgst_paise, igst_paise, advance_paise,
           guest_charges_paise, cancellation_charges_paise, total_receipt_paise,
           total_in_words, payment_mode, payment_reference, settled_by, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,COALESCE($29::timestamptz,NOW()))
         ON CONFLICT (id) DO NOTHING`,
        [
          inv.id, inv.invoice_number, inv.financial_year, inv.sequence_number, inv.stay_id, inv.group_booking_id || null,
          inv.customer_name, inv.customer_mobile, inv.customer_gstin || null, String(inv.no_of_pax || "1"), String(inv.total_rooms || "1"),
          inv.invoice_date, inv.check_in_date, inv.check_out_date, inv.nights, JSON.stringify(inv.items || []),
          inv.subtotal_paise, inv.cgst_paise, inv.sgst_paise, inv.igst_paise, inv.advance_paise || 0,
          inv.guest_charges_paise || 0, inv.cancellation_charges_paise || 0, inv.total_receipt_paise,
          inv.total_in_words || "", inv.payment_mode, inv.payment_reference || null, inv.settled_by || null, inv.created_at || null
        ]
      );
    }

    for (const ep of raw.externalPayments || []) {
      await client.query(
        `INSERT INTO external_payments (id, reservation_id, gateway_reference, amount_paise, payment_mode, verified, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,NOW())) ON CONFLICT (id) DO NOTHING`,
        [ep.id, ep.reservation_id || null, ep.gateway_reference, ep.amount_paise, ep.payment_mode, Boolean(ep.verified), ep.created_at || null]
      );
    }

    for (const al of raw.auditLogs || []) {
      await client.query(
        `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, old_value, new_value, reason, ip_address, created_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,COALESCE($10::timestamptz,NOW())) ON CONFLICT (id) DO NOTHING`,
        [al.id, al.user_id || null, al.action, al.entity_type, al.entity_id || null, JSON.stringify(al.old_value ?? null), JSON.stringify(al.new_value ?? null), al.reason || null, al.ip_address || null, al.created_at || null]
      );
    }

    console.log("Table Verification (Source JSON vs PostgreSQL):");
    for (const [table, rows] of summary) {
      const pgRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${table}`);
      const srcCount = rows.length;
      const pgCount = pgRes.rows[0].cnt;
      console.log(`  - ${table.padEnd(20)} JSON=${srcCount} | PG=${pgCount} | sha256=${sha256Ids(rows)}`);
    }

    const invSumJson = sumPaise(raw.invoices, "total_receipt_paise");
    const invSumPg = (await client.query("SELECT COALESCE(SUM(total_receipt_paise),0)::bigint AS s FROM invoices")).rows[0].s;
    console.log(`\nFinancial Checksum: invoices.total_receipt_paise JSON=${invSumJson} | PG=${invSumPg}`);

    if (isDryRun) {
      await client.query("ROLLBACK");
      console.log("\n[DRY RUN COMPLETE] Rolled back cleanly. Zero changes written to PostgreSQL.");
    } else {
      await client.query("COMMIT");
      console.log("\n[MIGRATION APPLIED] Committed successfully.");
    }
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("\n[MIGRATION ABORTED]:", err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
