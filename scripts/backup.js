/**
 * Automated Database Backup CLI Script
 * Creates an AES-256-GCM encrypted database dump with timestamp and SHA-256 integrity hash.
 *
 * Usage:
 *   node scripts/backup.js
 *   npm run db:backup
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readEnvDataFile() {
  if (process.env.DATA_FILE) return process.env.DATA_FILE;
  const envPath = path.resolve(__dirname, "../.env");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*DATA_FILE\s*=\s*(.+?)\s*$/);
      if (m) return m[1].replace(/^["']|["']$/g, "");
    }
  }
  return "./coastal_view.dev.json";
}

const API_DIR = path.resolve(__dirname, "../apps/api");
const rawDataFile = readEnvDataFile();
const DB_PATH = path.isAbsolute(rawDataFile) ? rawDataFile : path.resolve(API_DIR, rawDataFile);
const TRACKED_PATHS = new Set([
  path.resolve(__dirname, "../apps/api/coastal_view.json").toLowerCase(),
  path.resolve(__dirname, "../coastal_view.json").toLowerCase()
]);
if (TRACKED_PATHS.has(DB_PATH.toLowerCase()) && !process.argv.includes("--allow-tracked")) {
  console.error(`[Backup Error] Refusing to read git-tracked ${DB_PATH}. Set DATA_FILE=./coastal_view.dev.json.`);
  process.exit(1);
}

const BACKUP_DIR = path.resolve(__dirname, "../backups");
const ENCRYPTION_KEY = process.env.BACKUP_ENCRYPTION_KEY || "coastal_view_production_backup_key_2026_super_secure!";

if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

if (!fs.existsSync(DB_PATH)) {
  console.error(`[Backup Error] Database file not found at ${DB_PATH}`);
  process.exit(1);
}

const now = new Date();
const timestampStr = now.toISOString().replace(/[:.]/g, "-");
const backupFilename = `coastal_view_backup_${timestampStr}.enc`;
const backupFilePath = path.join(BACKUP_DIR, backupFilename);

console.log(`[Backup] Reading live database snapshot from ${DB_PATH}...`);
const rawData = fs.readFileSync(DB_PATH);

// Key derivation (32 bytes)
const key = crypto.createHash("sha256").update(ENCRYPTION_KEY).digest();
const iv = crypto.randomBytes(12);

const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
const encrypted = Buffer.concat([cipher.update(rawData), cipher.final()]);
const authTag = cipher.getAuthTag();

// Package: IV (12B) + AuthTag (16B) + Encrypted Payload
const packaged = Buffer.concat([iv, authTag, encrypted]);
fs.writeFileSync(backupFilePath, packaged);

const sha256 = crypto.createHash("sha256").update(packaged).digest("hex");

console.log(`✅ [Backup Successful]`);
console.log(`   Source: ${DB_PATH}`);
console.log(`   File: ${backupFilename}`);
console.log(`   Size: ${(packaged.length / 1024).toFixed(2)} KB`);
console.log(`   Algorithm: AES-256-GCM`);
console.log(`   SHA-256: ${sha256}`);
console.log(`   Timestamp: ${now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`);
