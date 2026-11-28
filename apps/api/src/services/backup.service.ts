import crypto from "crypto";
import fs from "fs";
import path from "path";
import { db } from "../db/client.js";

const BACKUP_DIR = path.resolve(process.cwd(), "backups");
const DEFAULT_KEY = process.env.BACKUP_ENCRYPTION_KEY || "coastal_view_production_backup_key_2026_super_secure!";

export interface BackupMetadata {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  encrypted: boolean;
  algorithm: string;
  sha256: string;
}

/**
 * Ensures backup directory exists
 */
function ensureBackupDir() {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
}

/**
 * Creates an AES-256-GCM encrypted database snapshot
 */
export function createEncryptedBackup(encryptionKey = DEFAULT_KEY): BackupMetadata {
  ensureBackupDir();

  const now = new Date();
  const timestampStr = now.toISOString().replace(/[:.]/g, "-");
  const filename = `coastal_view_backup_${timestampStr}.enc`;
  const filePath = path.join(BACKUP_DIR, filename);

  // Capture current database snapshot
  const rawData = JSON.stringify(db.data, null, 2);
  const dataBuffer = Buffer.from(rawData, "utf8");

  // Key derivation for 32 bytes AES-256
  const key = crypto.createHash("sha256").update(encryptionKey).digest();
  const iv = crypto.randomBytes(12); // 96-bit IV for GCM

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(dataBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag(); // 16 bytes auth tag

  // Packaging format: IV (12 bytes) + AuthTag (16 bytes) + Encrypted Data
  const packaged = Buffer.concat([iv, authTag, encrypted]);
  fs.writeFileSync(filePath, packaged);

  const sha256 = crypto.createHash("sha256").update(packaged).digest("hex");

  // Apply retention rotation
  rotateBackups();

  return {
    filename,
    sizeBytes: packaged.length,
    createdAt: now.toISOString(),
    encrypted: true,
    algorithm: "aes-256-gcm",
    sha256
  };
}

/**
 * Decrypts and restores database from an encrypted backup archive
 */
export function restoreEncryptedBackup(filename: string, encryptionKey = DEFAULT_KEY): { success: boolean; roomsCount: number; restoredAt: string } {
  ensureBackupDir();

  const filePath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Backup archive file not found: ${filename}`);
  }

  const packaged = fs.readFileSync(filePath);
  if (packaged.length < 28) {
    throw new Error("Invalid backup archive: file too short to contain AES-GCM headers.");
  }

  const iv = packaged.subarray(0, 12);
  const authTag = packaged.subarray(12, 28);
  const encrypted = packaged.subarray(28);

  const key = crypto.createHash("sha256").update(encryptionKey).digest();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  let decryptedBuffer: Buffer;
  try {
    decryptedBuffer = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  } catch (err: any) {
    throw new Error(`Decryption failed: corrupted archive or incorrect encryption key. (${err.message})`);
  }

  const restoredData = JSON.parse(decryptedBuffer.toString("utf8"));

  // Verify critical schema integrity
  if (!Array.isArray(restoredData.rooms) || restoredData.rooms.length !== 16) {
    throw new Error(`Integrity check failed: Expected 16 physical rooms, found ${restoredData.rooms?.length || 0}`);
  }

  // Restore into active database
  db.data = restoredData;
  db.save();

  return {
    success: true,
    roomsCount: restoredData.rooms.length,
    restoredAt: new Date().toISOString()
  };
}

/**
 * Lists available backup archives in backups/
 */
export function listBackups(): BackupMetadata[] {
  ensureBackupDir();

  const files = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith(".enc"));
  return files.map(file => {
    const fullPath = path.join(BACKUP_DIR, file);
    const stat = fs.statSync(fullPath);
    const content = fs.readFileSync(fullPath);
    const sha256 = crypto.createHash("sha256").update(content).digest("hex");

    return {
      filename: file,
      sizeBytes: stat.size,
      createdAt: stat.birthtime.toISOString(),
      encrypted: true,
      algorithm: "aes-256-gcm",
      sha256
    };
  }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Backup retention policy:
 * - Keeps backups within last 24 hours (hourly).
 * - For older backups, keeps 1 daily backup for up to 30 days.
 * - Deletes backups older than 30 days.
 */
export function rotateBackups(): { deletedCount: number } {
  ensureBackupDir();

  const files = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith(".enc"));
  const now = Date.now();
  const ONE_HOUR = 60 * 60 * 1000;
  const ONE_DAY = 24 * ONE_HOUR;
  const THIRTY_DAYS = 30 * ONE_DAY;

  let deletedCount = 0;
  const seenDays = new Set<string>();

  for (const file of files) {
    const fullPath = path.join(BACKUP_DIR, file);
    const stat = fs.statSync(fullPath);
    const age = now - stat.mtimeMs;

    if (age > THIRTY_DAYS) {
      // Older than 30 days -> remove
      fs.unlinkSync(fullPath);
      deletedCount++;
    } else if (age > ONE_DAY) {
      // Between 1 day and 30 days -> keep only 1 per day
      const dayKey = stat.mtime.toISOString().split("T")[0];
      if (seenDays.has(dayKey)) {
        fs.unlinkSync(fullPath);
        deletedCount++;
      } else {
        seenDays.add(dayKey);
      }
    }
  }

  return { deletedCount };
}
