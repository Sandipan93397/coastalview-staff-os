import crypto from "crypto";
import { hash, verify } from "@node-rs/argon2";
import bcrypt from "bcryptjs";
import { config } from "../config/env.js";

// Argon2id options (OWASP recommendations: t=3, m=64MB, p=1, but for Node memory efficiency t=2, m=19MB, p=1)
const ARGON2_OPTIONS = {
  memoryCost: 19456, // 19 MB
  timeCost: 2,
  parallelism: 1
};

// Alphabet without look-alike characters (excludes 0, O, o, 1, l, I, |, quotes, slashes)
const UNAMBIGUOUS_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const UNAMBIGUOUS_LOWER = "abcdefghijkmnpqrstuvwxyz";
const UNAMBIGUOUS_DIGITS = "23456789";
const UNAMBIGUOUS_SYMBOLS = "!@#$%^&*-_=+?";
const UNAMBIGUOUS_ALL =
  UNAMBIGUOUS_UPPER + UNAMBIGUOUS_LOWER + UNAMBIGUOUS_DIGITS + UNAMBIGUOUS_SYMBOLS;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const COMMON_PASSWORDS = new Set([
  "password",
  "password123",
  "password1234",
  "password@123",
  "passw0rd",
  "qwerty",
  "qwerty123",
  "qwerty1234",
  "qwertyuiop",
  "1234567890",
  "12345678901",
  "abc123456",
  "admin1234",
  "admin@123",
  "admin@1234",
  "welcome123",
  "welcome@123",
  "letmein123",
  "iloveyou12",
  "changeme123",
  "changeme@1",
  "staff@1234",
  "staff@123456",
  "owner@1234",
  "owner@123456",
  "manager@123",
  "manager@1234",
  "manager@123456",
  "reception@1",
  "kitchen@123",
  "default@123",
  "p@ssword12",
  "p@ssw0rd12",
  "test@12345"
]);

export interface PasswordValidationContext {
  username?: string | null;
  fullName?: string | null;
  previousHashes?: string[];
}

export async function hashPassword(password: string): Promise<string> {
  return await hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(hashOrBcrypt: string, candidate: string): Promise<boolean> {
  if (!hashOrBcrypt || !candidate) return false;
  if (hashOrBcrypt.startsWith("$argon2")) {
    try {
      return await verify(hashOrBcrypt, candidate);
    } catch {
      return false;
    }
  }
  try {
    return await bcrypt.compare(candidate, hashOrBcrypt);
  } catch {
    return false;
  }
}

export async function hashPin(pin: string): Promise<string> {
  return await hash(pin, ARGON2_OPTIONS);
}

export async function verifyPin(pinHash: string, candidate: string): Promise<boolean> {
  if (!pinHash || !candidate) return false;
  try {
    return await verify(pinHash, candidate);
  } catch {
    return false;
  }
}

/**
 * Validates password complexity and rejects username, name tokens, "coastal", "hotel", and common passwords.
 */
export function validateStrongPassword(
  password: string,
  context?: PasswordValidationContext
): { valid: boolean; reason?: string } {
  if (!password || password.length < 10) {
    return { valid: false, reason: "Password must be at least 10 characters long" };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one uppercase letter (A-Z)" };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one lowercase letter (a-z)" };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one numeric digit (0-9)" };
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return { valid: false, reason: "Password must contain at least one special symbol" };
  }

  const lower = password.toLowerCase();

  if (lower.includes("coastal")) {
    return { valid: false, reason: "Password must not contain 'coastal'" };
  }
  if (lower.includes("hotel")) {
    return { valid: false, reason: "Password must not contain 'hotel'" };
  }

  const cleanUsername = (context?.username || "").trim().toLowerCase();
  if (cleanUsername.length >= 2 && lower.includes(cleanUsername)) {
    return { valid: false, reason: "Password must not contain your username" };
  }

  const fullNameRaw = (context?.fullName || "").trim().toLowerCase();
  if (fullNameRaw) {
    const collapsed = fullNameRaw.replace(/\s+/g, "");
    if (collapsed.length >= 3 && lower.includes(collapsed)) {
      return { valid: false, reason: "Password must not contain your name" };
    }
    const tokens = fullNameRaw.split(/[\s._-]+/).filter(t => t.length >= 3);
    for (const token of tokens) {
      if (lower.includes(token)) {
        return { valid: false, reason: "Password must not contain your name" };
      }
    }
  }

  const alphaDigitsOnly = lower.replace(/[^a-z0-9]/g, "");
  const alphaBase = lower.replace(/[^a-z]/g, "");
  if (COMMON_PASSWORDS.has(lower) || COMMON_PASSWORDS.has(alphaDigitsOnly) || COMMON_PASSWORDS.has(alphaBase)) {
    return { valid: false, reason: "Password is too common. Choose a more unique password." };
  }

  return { valid: true };
}

/**
 * Full password policy check including async Argon2id check against current and previous password hashes.
 */
export async function validatePasswordWithHistory(
  password: string,
  context?: PasswordValidationContext
): Promise<{ valid: boolean; reason?: string }> {
  const syncCheck = validateStrongPassword(password, context);
  if (!syncCheck.valid) return syncCheck;

  const hashes = (context?.previousHashes || []).filter(Boolean);
  for (const prevHash of hashes) {
    if (await verifyPassword(prevHash, password)) {
      return { valid: false, reason: "New password must not be the same as your previous password" };
    }
  }

  return { valid: true };
}

function pickRandomChar(alphabet: string): string {
  return alphabet[crypto.randomInt(0, alphabet.length)];
}

/**
 * Generates a 16-character random temporary password from an unambiguous alphabet without look-alike characters.
 */
export function generateRandomTemporaryPassword(
  length = 16,
  context?: PasswordValidationContext
): string {
  const targetLen = Math.max(16, length);
  for (let attempt = 0; attempt < 25; attempt++) {
    const chars: string[] = [
      pickRandomChar(UNAMBIGUOUS_UPPER),
      pickRandomChar(UNAMBIGUOUS_UPPER),
      pickRandomChar(UNAMBIGUOUS_LOWER),
      pickRandomChar(UNAMBIGUOUS_LOWER),
      pickRandomChar(UNAMBIGUOUS_DIGITS),
      pickRandomChar(UNAMBIGUOUS_DIGITS),
      pickRandomChar(UNAMBIGUOUS_SYMBOLS),
      pickRandomChar(UNAMBIGUOUS_SYMBOLS)
    ];
    while (chars.length < targetLen) {
      chars.push(pickRandomChar(UNAMBIGUOUS_ALL));
    }
    // Fisher-Yates shuffle using CSPRNG
    for (let i = chars.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    const candidate = chars.join("");
    if (validateStrongPassword(candidate, context).valid) {
      return candidate;
    }
  }
  throw new Error("Failed to generate compliant temporary password");
}

/**
 * Generates single-use recovery codes formatted as XXXX-XXXX using an unambiguous alphabet.
 */
export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let raw = "";
    for (let j = 0; j < 8; j++) {
      raw += pickRandomChar(RECOVERY_ALPHABET);
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return String(code || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function getTotpEncryptionKey(): Buffer {
  const source = process.env.TOTP_ENCRYPTION_KEY || config.SESSION_SECRET;
  return crypto.createHash("sha256").update(`${source}:coastal-view-totp`).digest();
}

export function encryptTotpSecret(secret: string): string {
  const key = getTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptTotpSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (!stored.startsWith("enc:v1:")) {
    return stored; // Plaintext Base32 compatibility
  }
  const parts = stored.split(":");
  if (parts.length !== 5) return null;
  try {
    const iv = Buffer.from(parts[2], "hex");
    const tag = Buffer.from(parts[3], "hex");
    const data = Buffer.from(parts[4], "hex");
    const key = getTotpEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
