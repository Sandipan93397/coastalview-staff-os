import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const API_DIR = path.join(ROOT_DIR, "apps", "api");

// Resolve dependencies installed under apps/api cleanly
const apiRequire = createRequire(path.join(API_DIR, "package.json"));
const dotenv = apiRequire("dotenv");
const { hash: argon2Hash } = apiRequire("@node-rs/argon2");
const { Client: PgClient } = apiRequire("pg");

dotenv.config({ path: path.join(ROOT_DIR, ".env") });

const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
const VALID_ROLES = new Set(["owner", "manager", "cook", "waiter", "housekeeping"]);

// Alphabet without look-alike characters (excludes 0, O, o, 1, l, I, |, quotes, slashes)
const UNAMBIGUOUS_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const UNAMBIGUOUS_LOWER = "abcdefghijkmnpqrstuvwxyz";
const UNAMBIGUOUS_DIGITS = "23456789";
const UNAMBIGUOUS_SYMBOLS = "!@#$%^&*-_=+?";
const UNAMBIGUOUS_ALL =
  UNAMBIGUOUS_UPPER + UNAMBIGUOUS_LOWER + UNAMBIGUOUS_DIGITS + UNAMBIGUOUS_SYMBOLS;

const DEMO_USER_IDS = new Set([
  "usr_owner",
  "usr_manager",
  "usr_reception",
  "usr_waiter",
  "usr_cook",
  "usr_housekeeping",
  "usr_waiter2",
  "usr_cook2",
  "usr_housekeeping2"
]);

function pickRandomChar(alphabet) {
  return alphabet[crypto.randomInt(0, alphabet.length)];
}

function generateTempPassword16(username, fullName) {
  const uname = String(username || "").toLowerCase();
  const tokens = String(fullName || "")
    .toLowerCase()
    .split(/[\s._-]+/)
    .filter(t => t.length >= 3);

  for (let attempt = 0; attempt < 30; attempt++) {
    const chars = [
      pickRandomChar(UNAMBIGUOUS_UPPER),
      pickRandomChar(UNAMBIGUOUS_UPPER),
      pickRandomChar(UNAMBIGUOUS_LOWER),
      pickRandomChar(UNAMBIGUOUS_LOWER),
      pickRandomChar(UNAMBIGUOUS_DIGITS),
      pickRandomChar(UNAMBIGUOUS_DIGITS),
      pickRandomChar(UNAMBIGUOUS_SYMBOLS),
      pickRandomChar(UNAMBIGUOUS_SYMBOLS)
    ];
    while (chars.length < 16) {
      chars.push(pickRandomChar(UNAMBIGUOUS_ALL));
    }
    for (let i = chars.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    const pwd = chars.join("");
    const lower = pwd.toLowerCase();
    if (lower.includes("coastal") || lower.includes("hotel")) continue;
    if (uname.length >= 2 && lower.includes(uname)) continue;
    if (tokens.some(t => lower.includes(t))) continue;
    return pwd;
  }
  throw new Error("Could not generate compliant 16-character temporary password.");
}

function resolveDevJsonPath() {
  const dataFileEnv = process.env.DATA_FILE || "./coastal_view.dev.json";
  const resolved = path.isAbsolute(dataFileEnv)
    ? path.resolve(dataFileEnv)
    : path.resolve(API_DIR, dataFileEnv);

  const trackedRoot = path.resolve(ROOT_DIR, "coastal_view.json");
  const trackedApi = path.resolve(API_DIR, "coastal_view.json");
  if (resolved === trackedRoot || resolved === trackedApi || path.basename(resolved).toLowerCase() === "coastal_view.json") {
    throw new Error(`Safety block: refusing to read or modify git-tracked coastal_view.json (${resolved}). Use coastal_view.dev.json.`);
  }
  return resolved;
}

function parseArgs(argv) {
  const flags = {
    dryRun: false,
    pg: process.env.DATABASE_DIALECT === "postgres",
    deactivateDemo: false,
    resetPending: false,
    seedPath: path.join(ROOT_DIR, "db", "seeds", "staff.local.json")
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") flags.dryRun = true;
    else if (arg === "--pg" || arg === "--postgres") flags.pg = true;
    else if (arg === "--deactivate-demo") flags.deactivateDemo = true;
    else if (arg === "--reset-pending") flags.resetPending = true;
    else if (arg === "--seed" && argv[i + 1]) {
      flags.seedPath = path.resolve(ROOT_DIR, argv[++i]);
    }
  }
  return flags;
}

function loadAndValidateSeed(seedPath) {
  if (!fs.existsSync(seedPath)) {
    throw new Error(`Seed file not found: ${seedPath}. Copy db/seeds/staff.example.json to db/seeds/staff.local.json first.`);
  }
  const raw = JSON.parse(fs.readFileSync(seedPath, "utf8"));
  if (!raw || !Array.isArray(raw.staff) || raw.staff.length === 0) {
    throw new Error("Seed file must contain a non-empty 'staff' array.");
  }

  const seenUsernames = new Set();
  const validated = raw.staff.map((entry, idx) => {
    const fullName = String(entry.fullName || "").trim();
    const username = String(entry.username || "").trim().toLowerCase();
    const role = String(entry.role || "").trim().toLowerCase();
    const leadCook = role === "cook" && Boolean(entry.leadCook);
    const mobile = entry.mobile ? String(entry.mobile).trim() : null;
    const portal = String(entry.portal || "").trim() || (role === "owner" || role === "manager" ? "/manager" : role === "cook" ? "/kitchen" : "/staff");

    if (!fullName || !username || !VALID_ROLES.has(role)) {
      throw new Error(`Invalid staff seed entry at index ${idx}: fullName, lowercase username, and valid single role are required.`);
    }
    if (!/^[a-z0-9._-]{2,40}$/.test(username)) {
      throw new Error(`Invalid username '${username}' at index ${idx}.`);
    }
    if (seenUsernames.has(username)) {
      throw new Error(`Duplicate username '${username}' in seed file.`);
    }
    seenUsernames.add(username);

    return { fullName, username, role, leadCook, mobile, portal };
  });

  return {
    settings: {
      managerHasReceptionPermissions: raw.settings?.managerHasReceptionPermissions !== false,
      preferLeadCookOnEqualLoad: raw.settings?.preferLeadCookOnEqualLoad !== false
    },
    staff: validated
  };
}

function renderTable(headers, rows) {
  const widths = headers.map((h, col) =>
    Math.max(h.length, ...rows.map(r => String(r[col] ?? "").length))
  );
  const sep = "+-" + widths.map(w => "-".repeat(w)).join("-+-") + "-+";
  const fmt = row =>
    "| " + row.map((c, i) => String(c ?? "").padEnd(widths[i], " ")).join(" | ") + " |";
  return [sep, fmt(headers), sep, ...rows.map(fmt), sep].join("\n");
}

function getExpectedPortal(role) {
  if (role === "owner" || role === "manager") return "/manager";
  if (role === "cook") return "/kitchen";
  return "/staff";
}

async function runJsonMode(flags, seed) {
  const dbPath = resolveDevJsonPath();
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Development JSON DB not found at ${dbPath}`);
  }
  const data = JSON.parse(fs.readFileSync(dbPath, "utf8"));
  data.roles = data.roles || [];
  data.users = data.users || [];
  data.userSessions = data.userSessions || [];
  data.auditLogs = data.auditLogs || [];
  data.systemSettings = data.systemSettings || [];
  data.staffShifts = data.staffShifts || [];
  data.staffStatuses = data.staffStatuses || [];

  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString();

  // Ensure standard roles exist
  const roleDefs = [
    { id: "role_owner", name: "owner", description: "Property Owner" },
    { id: "role_manager", name: "manager", description: "General Manager" },
    { id: "role_reception", name: "reception", description: "Front Desk" },
    { id: "role_waiter", name: "waiter", description: "Waiter" },
    { id: "role_cook", name: "cook", description: "Cook" },
    { id: "role_housekeeping", name: "housekeeping", description: "Housekeeping" }
  ];
  for (const r of roleDefs) {
    if (!data.roles.some(existing => existing.name === r.name)) {
      data.roles.push({ ...r, created_at: nowIso });
    }
  }
  const roleByName = new Map(data.roles.map(r => [r.name, r]));

  const seedUsernames = new Set(seed.staff.map(s => s.username));

  if (flags.deactivateDemo) {
    const demoRows = [];
    for (const u of data.users) {
      const uname = String(u.username || "").toLowerCase();
      const isSeedReal = seedUsernames.has(uname);
      const isDemo = !isSeedReal && (u.is_demo === true || DEMO_USER_IDS.has(u.id) || String(u.email || "").endsWith("@coastalview.local"));
      if (!isDemo) continue;

      const orderHistoryCount = (data.orders || []).filter(o => o.placed_by === u.id || o.approved_by === u.id || o.assigned_waiter_id === u.id).length;
      const auditHistoryCount = (data.auditLogs || []).filter(a => a.user_id === u.id).length;
      const wasActive = u.is_active !== false;

      if (!flags.dryRun && wasActive) {
        u.is_active = false;
        u.is_demo = true;
        u.updated_at = nowIso;
        for (const sess of data.userSessions) {
          if (sess.user_id === u.id && !sess.is_revoked) {
            sess.is_revoked = true;
          }
        }
        const sh = data.staffShifts.find(s => s.staff_id === u.id);
        if (sh) {
          sh.on_duty = false;
          sh.updated_at = nowIso;
        }
        const st = data.staffStatuses.find(s => s.user_id === u.id);
        if (st) {
          st.on_duty = false;
          st.status = "OFF_DUTY";
          st.updated_at = nowIso;
        }
        data.auditLogs.push({
          id: "aud_" + crypto.randomUUID(),
          user_id: "system:staff:create",
          action: "user:demo_deactivated",
          entity_type: "user",
          entity_id: u.id,
          before_state: JSON.stringify({ is_active: true }),
          after_state: JSON.stringify({ is_active: false, historyPreserved: { orders: orderHistoryCount, audits: auditHistoryCount } }),
          reason: "Soft-disabled development demo account after real staff account activation",
          ip_address: "cli",
          created_at: nowIso
        });
      }

      const rName = data.roles.find(r => r.id === u.role_id)?.name || "unknown";
      demoRows.push([
        u.id,
        uname,
        u.full_name,
        rName,
        `${orderHistoryCount} orders / ${auditHistoryCount} audits`,
        flags.dryRun ? (wasActive ? "WOULD DEACTIVATE" : "INACTIVE") : "INACTIVE (soft-disabled)"
      ]);
    }

    if (!flags.dryRun) {
      fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), "utf8");
    }

    console.log(`\nDemo Users in ${path.basename(dbPath)} (${flags.dryRun ? "DRY RUN" : "SOFT-DISABLED — HISTORY PRESERVED"}):`);
    console.log(renderTable(["ID", "Username", "Full Name", "Role", "History Preserved", "Status"], demoRows));
    return;
  }

  // Upsert / Create Real Staff Accounts & Settings
  const tableRows = [];
  let createdCount = 0;

  for (const person of seed.staff) {
    const roleObj = roleByName.get(person.role);
    const existing = data.users.find(u => (u.username || "").toLowerCase() === person.username);
    const requires2fa = person.role === "owner" || person.role === "manager";
    const expectedPortal = getExpectedPortal(person.role);

    if (existing && !flags.resetPending) {
      tableRows.push([
        person.username,
        person.fullName,
        person.role.toUpperCase(),
        expectedPortal,
        person.leadCook ? "lead_cook=true" : person.role === "manager" ? "reception=on" : "-",
        requires2fa ? (existing.totp_enabled ? "Enrolled" : "Mandatory") : "Optional",
        "[EXISTS — unchanged]"
      ]);
      continue;
    }

    if (existing && flags.resetPending && !existing.must_change_password) {
      tableRows.push([
        person.username,
        person.fullName,
        person.role.toUpperCase(),
        expectedPortal,
        person.leadCook ? "lead_cook=true" : person.role === "manager" ? "reception=on" : "-",
        requires2fa ? (existing.totp_enabled ? "Enrolled" : "Mandatory") : "Optional",
        "[ALREADY ACTIVATED — skipped]"
      ]);
      continue;
    }

    const tempPassword = flags.dryRun
      ? "[dry-run-16-char]"
      : generateTempPassword16(person.username, person.fullName);

    if (!flags.dryRun) {
      const passwordHash = await argon2Hash(tempPassword, ARGON2_OPTIONS);
      if (existing) {
        existing.password_hash = passwordHash;
        existing.password_history = [passwordHash];
        existing.must_change_password = true;
        existing.temp_password_expires_at = expiresIso;
        existing.failed_login_count = 0;
        existing.locked_until = null;
        existing.updated_at = nowIso;
        data.auditLogs.push({
          id: "aud_" + crypto.randomUUID(),
          user_id: "system:staff:create",
          action: "user:password_reset",
          entity_type: "user",
          entity_id: existing.id,
          reason: "Pending temporary password regenerated via staff:create --reset-pending",
          ip_address: "cli",
          created_at: nowIso
        });
      } else {
        const userId = `usr_staff_${person.username}`;
        const newUser = {
          id: userId,
          username: person.username,
          email: `${person.username}@coastalview.local`,
          mobile: person.mobile,
          full_name: person.fullName,
          role_id: roleObj.id,
          lead_cook: person.leadCook,
          password_hash: passwordHash,
          password_history: [passwordHash],
          pin_hash: null,
          must_change_password: true,
          temp_password_expires_at: expiresIso,
          require_2fa_setup: requires2fa,
          totp_secret: null,
          totp_enabled: false,
          totp_recovery_codes: [],
          is_demo: false,
          is_active: true,
          failed_login_count: 0,
          failed_pin_count: 0,
          last_login_at: null,
          created_at: nowIso,
          updated_at: nowIso
        };
        data.users.push(newUser);

        // Initialize shift & routing status so smart routing uses the 8 real people
        const isOnDuty = person.role !== "owner";
        if (!data.staffShifts.some(s => s.staff_id === userId)) {
          data.staffShifts.push({
            id: `shf_${person.username}`,
            staff_id: userId,
            staff_name: person.fullName,
            role: person.role,
            on_duty: isOnDuty,
            shift_start: isOnDuty ? nowIso : null,
            shift_end: null,
            updated_at: nowIso
          });
        }
        if (!data.staffStatuses.some(s => s.user_id === userId)) {
          data.staffStatuses.push({
            user_id: userId,
            on_duty: isOnDuty,
            status: isOnDuty ? "AVAILABLE" : "OFF_DUTY",
            manual_override: false,
            auto_off_duty: false,
            updated_at: nowIso
          });
        }

        data.auditLogs.push({
          id: "aud_" + crypto.randomUUID(),
          user_id: "system:staff:create",
          action: "user:create",
          entity_type: "user",
          entity_id: userId,
          after_state: JSON.stringify({
            username: person.username,
            role: person.role,
            leadCook: person.leadCook,
            require2faSetup: requires2fa,
            mustChangePassword: true
          }),
          reason: `Provisioned real staff account for ${person.fullName} (${person.role})`,
          ip_address: "cli",
          created_at: nowIso
        });
      }
    }

    createdCount++;
    tableRows.push([
      person.username,
      person.fullName,
      person.role.toUpperCase(),
      expectedPortal,
      person.leadCook ? "lead_cook=true" : person.role === "manager" ? "reception=on" : "-",
      requires2fa ? "Mandatory" : "Optional",
      tempPassword
    ]);
  }

  // Update systemSettings: manager_has_reception_permissions & routing_settings.preferLeadCookOnEqualLoad
  if (!flags.dryRun) {
    const upsertSetting = (key, value) => {
      const idx = data.systemSettings.findIndex(s => s.key === key);
      const rec = {
        key,
        value: String(value),
        category: "routing",
        updated_by: "system:staff:create",
        updated_by_name: "Staff Provisioning CLI",
        updated_at: nowIso
      };
      if (idx >= 0) data.systemSettings[idx] = { ...data.systemSettings[idx], ...rec };
      else data.systemSettings.push(rec);
    };

    upsertSetting("manager_has_reception_permissions", String(seed.settings.managerHasReceptionPermissions));

    const existingRouting = data.systemSettings.find(s => s.key === "routing_settings")?.value;
    let routingObj = {};
    if (existingRouting) {
      try {
        routingObj = JSON.parse(existingRouting);
      } catch {
        routingObj = {};
      }
    }
    routingObj.managerHasReceptionPermissions = seed.settings.managerHasReceptionPermissions;
    routingObj.preferLeadCookOnEqualLoad = seed.settings.preferLeadCookOnEqualLoad;
    upsertSetting("routing_settings", JSON.stringify(routingObj));

    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), "utf8");
  }

  console.log(
    `\nHotel Coastal View Staff Account Provisioning — Target: ${path.basename(dbPath)} ${flags.dryRun ? "(DRY RUN)" : ""}`
  );
  console.log(
    renderTable(
      ["Username", "Name", "Role", "Portal", "Flags", "2FA", "Temporary Password (SHOWN ONCE, 48h Expiry)"],
      tableRows
    )
  );
  if (!flags.dryRun && createdCount > 0) {
    console.log(
      `\nIMPORTANT: Hand each temporary password individually and privately to its owner. Passwords expire at ${expiresIso} and are NEVER saved in plaintext or logs.`
    );
    console.log(
      "NOTE (JSON mode): If the API server (dev:api) was running, restart it so it reloads the newly created accounts from disk."
    );
  }
}

async function runPostgresMode(flags, seed) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL must be set for PostgreSQL mode (--pg).");
  }

  const client = new PgClient({ connectionString: databaseUrl });
  await client.connect();

  try {
    const migrationSqlPath = path.join(ROOT_DIR, "infra", "migrations", "002_staff_accounts_auth.sql");
    if (!flags.dryRun && fs.existsSync(migrationSqlPath)) {
      const migrationSql = fs.readFileSync(migrationSqlPath, "utf8");
      await client.query(migrationSql);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const expiresIso = new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString();

    if (!flags.dryRun) {
      await client.query("BEGIN");
      const roleDefs = [
        ["role_owner", "owner", "Property Owner"],
        ["role_manager", "manager", "General Manager"],
        ["role_reception", "reception", "Front Desk"],
        ["role_waiter", "waiter", "Waiter"],
        ["role_cook", "cook", "Cook"],
        ["role_housekeeping", "housekeeping", "Housekeeping"]
      ];
      for (const [id, name, desc] of roleDefs) {
        await client.query(
          `INSERT INTO roles (id, name, description, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (name) DO NOTHING`,
          [id, name, desc, nowIso]
        );
      }
    }

    const seedUsernames = seed.staff.map(s => s.username);

    if (flags.deactivateDemo) {
      const { rows: existingUsers } = await client.query(
        `SELECT u.id, u.username, u.full_name, u.email, u.is_active, u.is_demo, r.name AS role_name
         FROM users u JOIN roles r ON r.id = u.role_id`
      );
      const demoRows = [];
      for (const u of existingUsers) {
        const uname = String(u.username || "").toLowerCase();
        const isSeedReal = seedUsernames.includes(uname);
        const isDemo =
          !isSeedReal &&
          (u.is_demo === true || DEMO_USER_IDS.has(u.id) || String(u.email || "").endsWith("@coastalview.local"));
        if (!isDemo) continue;

        if (!flags.dryRun && u.is_active) {
          await client.query(`UPDATE users SET is_active = FALSE, is_demo = TRUE, updated_at = $2 WHERE id = $1`, [u.id, nowIso]);
          await client.query(`UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1`, [u.id]);
          await client.query(`UPDATE staff_shifts SET on_duty = FALSE, updated_at = $2 WHERE staff_id = $1`, [u.id, nowIso]);
          await client.query(`UPDATE staff_statuses SET on_duty = FALSE, status = 'OFF_DUTY', updated_at = $2 WHERE user_id = $1`, [u.id, nowIso]);
          await client.query(
            `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, reason, ip_address, created_at)
             VALUES ($1, 'system:staff:create', 'user:demo_deactivated', 'user', $2, $3, 'cli', $4)`,
            [
              "aud_" + crypto.randomUUID(),
              u.id,
              "Soft-disabled demo account in PostgreSQL after real staff account provisioning",
              nowIso
            ]
          );
        }
        demoRows.push([
          u.id,
          uname,
          u.full_name,
          u.role_name,
          "Preserved",
          flags.dryRun ? (u.is_active ? "WOULD DEACTIVATE" : "INACTIVE") : "INACTIVE (soft-disabled)"
        ]);
      }
      if (!flags.dryRun) await client.query("COMMIT");
      console.log(renderTable(["ID", "Username", "Full Name", "Role", "History", "Status"], demoRows));
      return;
    }

    const { rows: roleRows } = await client.query(`SELECT id, name FROM roles`);
    const roleMap = new Map(roleRows.map(r => [r.name, r.id]));
    const tableRows = [];

    for (const person of seed.staff) {
      const roleId = roleMap.get(person.role) || `role_${person.role}`;
      const requires2fa = person.role === "owner" || person.role === "manager";
      const expectedPortal = getExpectedPortal(person.role);

      const { rows: existing } = await client.query(
        `SELECT id, must_change_password, totp_enabled FROM users WHERE LOWER(username) = $1 LIMIT 1`,
        [person.username]
      );

      if (existing.length > 0 && !flags.resetPending) {
        tableRows.push([
          person.username,
          person.fullName,
          person.role.toUpperCase(),
          expectedPortal,
          person.leadCook ? "lead_cook=true" : person.role === "manager" ? "reception=on" : "-",
          requires2fa ? (existing[0].totp_enabled ? "Enrolled" : "Mandatory") : "Optional",
          "[EXISTS — unchanged]"
        ]);
        continue;
      }

      if (existing.length > 0 && flags.resetPending && !existing[0].must_change_password) {
        tableRows.push([
          person.username,
          person.fullName,
          person.role.toUpperCase(),
          expectedPortal,
          person.leadCook ? "lead_cook=true" : person.role === "manager" ? "reception=on" : "-",
          requires2fa ? (existing[0].totp_enabled ? "Enrolled" : "Mandatory") : "Optional",
          "[ALREADY ACTIVATED — skipped]"
        ]);
        continue;
      }

      const tempPassword = flags.dryRun
        ? "[dry-run-16-char]"
        : generateTempPassword16(person.username, person.fullName);

      if (!flags.dryRun) {
        const passwordHash = await argon2Hash(tempPassword, ARGON2_OPTIONS);
        if (existing.length > 0) {
          await client.query(
            `UPDATE users
             SET password_hash = $2, password_history = $3::jsonb, must_change_password = TRUE,
                 temp_password_expires_at = $4, failed_login_count = 0, locked_until = NULL, updated_at = $5
             WHERE id = $1`,
            [existing[0].id, passwordHash, JSON.stringify([passwordHash]), expiresIso, nowIso]
          );
          await client.query(
            `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, reason, ip_address, created_at)
             VALUES ($1, 'system:staff:create', 'user:password_reset', 'user', $2, $3, 'cli', $4)`,
            ["aud_" + crypto.randomUUID(), existing[0].id, "Pending temp password reset via staff:create", nowIso]
          );
        } else {
          const userId = `usr_staff_${person.username}`;
          await client.query(
            `INSERT INTO users (
               id, username, email, mobile, full_name, role_id, lead_cook, password_hash, password_history,
               must_change_password, temp_password_expires_at, require_2fa_setup, totp_enabled, is_demo, is_active, created_at, updated_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,TRUE,$10,$11,FALSE,FALSE,TRUE,$12,$12)`,
            [
              userId,
              person.username,
              `${person.username}@coastalview.local`,
              person.mobile,
              person.fullName,
              roleId,
              person.leadCook,
              passwordHash,
              JSON.stringify([passwordHash]),
              expiresIso,
              requires2fa,
              nowIso
            ]
          );
          const isOnDuty = person.role !== "owner";
          await client.query(
            `INSERT INTO staff_shifts (id, staff_id, staff_name, role, on_duty, shift_start, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (staff_id) DO NOTHING`,
            [`shf_${person.username}`, userId, person.fullName, person.role, isOnDuty, isOnDuty ? nowIso : null, nowIso]
          );
          await client.query(
            `INSERT INTO staff_statuses (user_id, on_duty, status, updated_at)
             VALUES ($1,$2,$3,$4)
             ON CONFLICT (user_id) DO NOTHING`,
            [userId, isOnDuty, isOnDuty ? "AVAILABLE" : "OFF_DUTY", nowIso]
          );
          await client.query(
            `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, after_state, reason, ip_address, created_at)
             VALUES ($1, 'system:staff:create', 'user:create', 'user', $2, $3, $4, 'cli', $5)`,
            [
              "aud_" + crypto.randomUUID(),
              userId,
              JSON.stringify({ username: person.username, role: person.role, leadCook: person.leadCook }),
              `Provisioned real staff account for ${person.fullName} (${person.role})`,
              nowIso
            ]
          );
        }
      }

      tableRows.push([
        person.username,
        person.fullName,
        person.role.toUpperCase(),
        expectedPortal,
        person.leadCook ? "lead_cook=true" : person.role === "manager" ? "reception=on" : "-",
        requires2fa ? "Mandatory" : "Optional",
        tempPassword
      ]);
    }

    if (!flags.dryRun) {
      await client.query(
        `INSERT INTO system_settings (key, value, category, updated_by, updated_by_name, updated_at)
         VALUES ('manager_has_reception_permissions', $1, 'routing', 'system:staff:create', 'Staff Provisioning CLI', $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
        [String(seed.settings.managerHasReceptionPermissions), nowIso]
      );
      await client.query("COMMIT");
    }

    console.log(`\nHotel Coastal View Staff Account Provisioning — Target: PostgreSQL ${flags.dryRun ? "(DRY RUN)" : ""}`);
    console.log(
      renderTable(
        ["Username", "Name", "Role", "Portal", "Flags", "2FA", "Temporary Password (SHOWN ONCE, 48h Expiry)"],
        tableRows
      )
    );
  } catch (err) {
    if (!flags.dryRun) {
      await client.query("ROLLBACK").catch(() => {});
    }
    throw err;
  } finally {
    await client.end();
  }
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const seed = loadAndValidateSeed(flags.seedPath);

  if (flags.pg) {
    await runPostgresMode(flags, seed);
  } else {
    await runJsonMode(flags, seed);
  }
}

main().catch(err => {
  console.error(`\n[staff:create] ERROR: ${err.message}`);
  process.exit(1);
});
