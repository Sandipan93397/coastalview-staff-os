import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const API_DIR = path.join(ROOT_DIR, "apps", "api");

const apiRequire = createRequire(path.join(API_DIR, "package.json"));
const dotenv = apiRequire("dotenv");
const { hash: argon2Hash, verify: argon2Verify } = apiRequire("@node-rs/argon2");
const bcrypt = apiRequire("bcryptjs");
const { Client: PgClient } = apiRequire("pg");

dotenv.config({ path: path.join(ROOT_DIR, ".env") });

const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

// Alphabet without look-alikes
const UNAMBIGUOUS_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const UNAMBIGUOUS_LOWER = "abcdefghijkmnpqrstuvwxyz";
const UNAMBIGUOUS_DIGITS = "23456789";
const UNAMBIGUOUS_SYMBOLS = "!@#$%^&*-_=+?";
const UNAMBIGUOUS_ALL =
  UNAMBIGUOUS_UPPER + UNAMBIGUOUS_LOWER + UNAMBIGUOUS_DIGITS + UNAMBIGUOUS_SYMBOLS;

function generateTempPassword16(username, fullName) {
  const uname = String(username || "").toLowerCase();
  const tokens = String(fullName || "")
    .toLowerCase()
    .split(/[\s._-]+/)
    .filter(t => t.length >= 3);

  for (let i = 0; i < 30; i++) {
    const chars = [
      UNAMBIGUOUS_UPPER[crypto.randomInt(0, UNAMBIGUOUS_UPPER.length)],
      UNAMBIGUOUS_UPPER[crypto.randomInt(0, UNAMBIGUOUS_UPPER.length)],
      UNAMBIGUOUS_LOWER[crypto.randomInt(0, UNAMBIGUOUS_LOWER.length)],
      UNAMBIGUOUS_LOWER[crypto.randomInt(0, UNAMBIGUOUS_LOWER.length)],
      UNAMBIGUOUS_DIGITS[crypto.randomInt(0, UNAMBIGUOUS_DIGITS.length)],
      UNAMBIGUOUS_DIGITS[crypto.randomInt(0, UNAMBIGUOUS_DIGITS.length)],
      UNAMBIGUOUS_SYMBOLS[crypto.randomInt(0, UNAMBIGUOUS_SYMBOLS.length)],
      UNAMBIGUOUS_SYMBOLS[crypto.randomInt(0, UNAMBIGUOUS_SYMBOLS.length)]
    ];
    while (chars.length < 16) {
      chars.push(UNAMBIGUOUS_ALL[crypto.randomInt(0, UNAMBIGUOUS_ALL.length)]);
    }
    for (let k = chars.length - 1; k > 0; k--) {
      const j = crypto.randomInt(0, k + 1);
      [chars[k], chars[j]] = [chars[j], chars[k]];
    }
    const candidate = chars.join("");
    const lower = candidate.toLowerCase();
    if (lower.includes("coastal") || lower.includes("hotel")) continue;
    if (uname && lower.includes(uname)) continue;
    if (tokens.some(t => lower.includes(t))) continue;
    return candidate;
  }
  throw new Error("Failed to generate temporary password");
}

function normalizeRecoveryCode(code) {
  return String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function verifyHash(stored, candidate) {
  if (!stored || !candidate) return false;
  if (stored.startsWith("$argon2")) {
    try {
      return await argon2Verify(stored, candidate);
    } catch {
      return false;
    }
  }
  try {
    return await bcrypt.compare(candidate, stored);
  } catch {
    return false;
  }
}

function resolveDevJsonPath() {
  const dataFileEnv = process.env.DATA_FILE || "./coastal_view.dev.json";
  const resolved = path.isAbsolute(dataFileEnv)
    ? path.resolve(dataFileEnv)
    : path.resolve(API_DIR, dataFileEnv);
  if (path.basename(resolved).toLowerCase() === "coastal_view.json") {
    throw new Error(`Safety block: refusing to read or modify git-tracked coastal_view.json (${resolved}).`);
  }
  return resolved;
}

function parseArgs(argv) {
  const opts = {
    username: "anirban",
    recoveryCode: "",
    secondRecoveryCode: "",
    reset2fa: false,
    pg: process.env.DATABASE_DIALECT === "postgres"
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--username" && argv[i + 1]) opts.username = argv[++i].toLowerCase().trim();
    else if (a === "--code" && argv[i + 1]) opts.recoveryCode = argv[++i];
    else if (a === "--second-code" && argv[i + 1]) opts.secondRecoveryCode = argv[++i];
    else if (a === "--reset-2fa") opts.reset2fa = true;
    else if (a === "--pg") opts.pg = true;
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.recoveryCode) {
    throw new Error("Usage: npm run owner:recover -- --username anirban --code XXXX-XXXX [--reset-2fa --second-code YYYY-YYYY] [--pg]");
  }

  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

  if (opts.pg) {
    const client = new PgClient({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const { rows } = await client.query(
        `SELECT u.*, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id
         WHERE LOWER(u.username) = $1 LIMIT 1`,
        [opts.username]
      );
      const user = rows[0];
      if (!user || user.role_name !== "owner") {
        throw new Error("Owner recovery applies strictly to the Owner account.");
      }
      const codes = Array.isArray(user.totp_recovery_codes) ? user.totp_recovery_codes : [];
      const norm1 = normalizeRecoveryCode(opts.recoveryCode);
      let matched1 = null;
      for (const rc of codes) {
        if (!rc.used_at && (await verifyHash(rc.code_hash, norm1))) {
          matched1 = rc;
          break;
        }
      }
      if (!matched1) throw new Error("Recovery code #1 is invalid or already used.");

      const usedIds = new Set([matched1.id]);
      if (opts.reset2fa && user.totp_enabled) {
        if (!opts.secondRecoveryCode) throw new Error("--second-code is required with --reset-2fa.");
        const norm2 = normalizeRecoveryCode(opts.secondRecoveryCode);
        let matched2 = null;
        for (const rc of codes) {
          if (!rc.used_at && !usedIds.has(rc.id) && (await verifyHash(rc.code_hash, norm2))) {
            matched2 = rc;
            break;
          }
        }
        if (!matched2) throw new Error("Recovery code #2 is invalid or already used.");
        usedIds.add(matched2.id);
      }

      const tempPassword = generateTempPassword16(user.username, user.full_name);
      const passwordHash = await argon2Hash(tempPassword, ARGON2_OPTIONS);
      const updatedCodes = codes.map(rc => (usedIds.has(rc.id) ? { ...rc, used_at: nowIso } : rc));

      await client.query("BEGIN");
      await client.query(
        `UPDATE users SET password_hash = $2, must_change_password = TRUE, temp_password_expires_at = $3,
         failed_login_count = 0, locked_until = NULL, totp_recovery_codes = $4::jsonb,
         totp_enabled = CASE WHEN $5 THEN FALSE ELSE totp_enabled END,
         totp_secret = CASE WHEN $5 THEN NULL ELSE totp_secret END,
         require_2fa_setup = CASE WHEN $5 THEN TRUE ELSE require_2fa_setup END,
         updated_at = $6 WHERE id = $1`,
        [user.id, passwordHash, expiresIso, JSON.stringify(updatedCodes), opts.reset2fa, nowIso]
      );
      await client.query(`UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1`, [user.id]);
      await client.query(
        `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, reason, ip_address, created_at)
         VALUES ($1, $2, 'owner:recovery_completed', 'user', $2, 'Offline CLI owner recovery', 'cli', $3)`,
        ["aud_" + crypto.randomUUID(), user.id, nowIso]
      );
      await client.query("COMMIT");

      console.log(`\nOwner recovery completed for @${user.username}.`);
      console.log(`New temporary password (SHOWN ONCE, valid 48h): ${tempPassword}`);
    } finally {
      await client.end();
    }
    return;
  }

  const dbPath = resolveDevJsonPath();
  const data = JSON.parse(fs.readFileSync(dbPath, "utf8"));
  const user = (data.users || []).find(u => (u.username || "").toLowerCase() === opts.username);
  const role = (data.roles || []).find(r => r.id === user?.role_id);
  if (!user || role?.name !== "owner") {
    throw new Error("Owner recovery applies strictly to the Owner account.");
  }
  const codes = Array.isArray(user.totp_recovery_codes) ? user.totp_recovery_codes : [];
  const norm1 = normalizeRecoveryCode(opts.recoveryCode);
  let matched1 = null;
  for (const rc of codes) {
    if (!rc.used_at && (await verifyHash(rc.code_hash, norm1))) {
      matched1 = rc;
      break;
    }
  }
  if (!matched1) throw new Error("Recovery code #1 is invalid or already used.");

  const usedIds = new Set([matched1.id]);
  if (opts.reset2fa && user.totp_enabled) {
    if (!opts.secondRecoveryCode) throw new Error("--second-code is required with --reset-2fa.");
    const norm2 = normalizeRecoveryCode(opts.secondRecoveryCode);
    let matched2 = null;
    for (const rc of codes) {
      if (!rc.used_at && !usedIds.has(rc.id) && (await verifyHash(rc.code_hash, norm2))) {
        matched2 = rc;
        break;
      }
    }
    if (!matched2) throw new Error("Recovery code #2 is invalid or already used.");
    usedIds.add(matched2.id);
  }

  const tempPassword = generateTempPassword16(user.username, user.full_name);
  const passwordHash = await argon2Hash(tempPassword, ARGON2_OPTIONS);
  user.password_history = [user.password_hash, ...(user.password_history || [])].filter(Boolean).slice(0, 5);
  user.password_hash = passwordHash;
  user.must_change_password = true;
  user.temp_password_expires_at = expiresIso;
  user.failed_login_count = 0;
  user.locked_until = null;
  user.totp_recovery_codes = codes.map(rc => (usedIds.has(rc.id) ? { ...rc, used_at: nowIso } : rc));
  if (opts.reset2fa) {
    user.totp_enabled = false;
    user.totp_secret = null;
    user.require_2fa_setup = true;
  }
  user.updated_at = nowIso;

  for (const s of data.userSessions || []) {
    if (s.user_id === user.id) s.is_revoked = true;
  }
  data.auditLogs = data.auditLogs || [];
  data.auditLogs.push({
    id: "aud_" + crypto.randomUUID(),
    user_id: user.id,
    action: "owner:recovery_completed",
    entity_type: "user",
    entity_id: user.id,
    reason: "Offline CLI owner recovery completed",
    ip_address: "cli",
    created_at: nowIso
  });

  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), "utf8");
  console.log(`\nOwner recovery completed for @${user.username}.`);
  console.log(`New temporary password (SHOWN ONCE, valid 48h): ${tempPassword}`);
}

main().catch(err => {
  console.error(`\n[owner:recover] ERROR: ${err.message}`);
  process.exit(1);
});
