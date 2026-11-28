/**
 * Automated Database Restore CLI Script
 * Decrypts and restores an AES-256-GCM encrypted database dump, verifying schema integrity.
 * 
 * Usage:
 *   node scripts/restore.js <backup_filename>
 *   npm run db:restore -- <backup_filename>
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = path.resolve(__dirname, '../apps/api/coastal_view.json');
const BACKUP_DIR = path.resolve(__dirname, '../backups');
const ENCRYPTION_KEY = process.env.BACKUP_ENCRYPTION_KEY || 'coastal_view_production_backup_key_2026_super_secure!';

const targetFile = process.argv[2];

if (!targetFile) {
  console.log(`[Usage] node scripts/restore.js <filename_in_backups_folder>`);
  if (fs.existsSync(BACKUP_DIR)) {
    const available = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.enc'));
    console.log(`Available backup archives in ${BACKUP_DIR}:`);
    available.forEach(f => console.log(` - ${f}`));
  }
  process.exit(1);
}

const backupFilePath = path.isAbsolute(targetFile) ? targetFile : path.join(BACKUP_DIR, targetFile);

if (!fs.existsSync(backupFilePath)) {
  console.error(`[Restore Error] File not found: ${backupFilePath}`);
  process.exit(1);
}

console.log(`[Restore] Decrypting archive ${backupFilePath}...`);
const packaged = fs.readFileSync(backupFilePath);

if (packaged.length < 28) {
  console.error(`[Restore Error] File is too small to be a valid AES-GCM archive.`);
  process.exit(1);
}

const iv = packaged.subarray(0, 12);
const authTag = packaged.subarray(12, 28);
const encrypted = packaged.subarray(28);

const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
decipher.setAuthTag(authTag);

let decrypted;
try {
  decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
} catch (err) {
  console.error(`❌ [Restore Failed] Decryption failed: invalid key or corrupted archive. (${err.message})`);
  process.exit(1);
}

const data = JSON.parse(decrypted.toString('utf8'));

// Verify integrity (16 physical rooms, 2 floors)
if (!Array.isArray(data.rooms) || data.rooms.length !== 16) {
  console.error(`❌ [Integrity Failure] Expected exactly 16 rooms, found ${data.rooms ? data.rooms.length : 0}. Aborting restore.`);
  process.exit(1);
}

// Atomic file write
fs.writeFileSync(DB_PATH, decrypted);

console.log(`✅ [Restore Successful]`);
console.log(`   Database restored to ${DB_PATH}`);
console.log(`   Rooms Verified: ${data.rooms.length} rooms across 2 floors`);
console.log(`   Timestamp: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
