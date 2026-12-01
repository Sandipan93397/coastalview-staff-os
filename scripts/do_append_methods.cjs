const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// Methods to append
const toAppend = [];

// 1. c610_90_0
const c610_0 = fs.readFileSync('scripts/c610_90_0.txt', 'utf8');
if (!clientCode.includes('getStayGuestsOrdered(')) {
  toAppend.push(c610_0);
}

// 2. 006: GST Engine
const e006 = JSON.parse(fs.readFileSync('scripts/all_edits/006_line_185.json', 'utf8')).replacement;
const gstStart = e006.indexOf('  // GST & Tax Engine Settings Helpers');
if (gstStart !== -1 && !clientCode.includes('getGstEngineConfig(')) {
  toAppend.push(e006.slice(gstStart));
}

// 3. 7102: Tables, KOT, Housekeeping, Shifts
const s7102 = fs.readFileSync('scripts/7102_196_0.txt', 'utf8');
const createOrderIdx = s7102.indexOf('  createOrder(');
const s7102Clean = createOrderIdx !== -1 ? s7102.slice(0, createOrderIdx) : s7102;
if (!clientCode.includes('ensureTables(')) {
  toAppend.push(s7102Clean);
}

// 4. 015: Reservations & Calendar
const e015 = JSON.parse(fs.readFileSync('scripts/all_edits/015_line_838.json', 'utf8')).replacement;
const getResIdx = e015.indexOf('  getReservations(): ReservationRecord[]');
const e015Clean = getResIdx !== -1 ? e015.slice(0, getResIdx) : e015;
if (!clientCode.includes('getReservationCalendar(')) {
  toAppend.push(e015Clean);
}

// 5. 017: Housekeeping inspection & summary
const e017 = JSON.parse(fs.readFileSync('scripts/all_edits/017_line_1123.json', 'utf8')).replacement;
const hkStart = e017.indexOf('  assignHousekeepingTask(');
if (hkStart !== -1 && !clientCode.includes('inspectHousekeepingTask(')) {
  toAppend.push(e017.slice(hkStart));
}

// 6. 019: Restaurant Tile 4 methods
const e019 = JSON.parse(fs.readFileSync('scripts/all_edits/019_line_1302.json', 'utf8')).replacement;
const restStart = e019.indexOf('  updateMenuItem(');
if (restStart !== -1 && !clientCode.includes('getDailySalesSummary(')) {
  toAppend.push(e019.slice(restStart));
}

// 7. c610_2: Guest portal sessions
const c610_2 = fs.readFileSync('scripts/c610_90_2.txt', 'utf8');
const portalStart = c610_2.indexOf('  createGuestPortalSession(');
if (portalStart !== -1 && !clientCode.includes('createGuestPortalSession(')) {
  toAppend.push(c610_2.slice(portalStart));
}

// 8. 5521: Email logs
const s5521 = fs.readFileSync('scripts/5521_254_0.txt', 'utf8');
const emailStart = s5521.indexOf('  insertEmailLog(');
if (emailStart !== -1 && !clientCode.includes('insertEmailLog(')) {
  toAppend.push(s5521.slice(emailStart));
}

// Find export const db
const lastDb = clientCode.lastIndexOf('export const db = new MemoryDbClient(');
// Find the closing } before export const db
const closingBraceIdx = clientCode.lastIndexOf('}', lastDb);

const before = clientCode.slice(0, closingBraceIdx);
const after = clientCode.slice(closingBraceIdx);

const newContent = before + '\n\n' + toAppend.join('\n\n') + '\n' + after;

fs.writeFileSync('apps/api/src/db/client.ts', newContent, 'utf8');
console.log('Appended all 8 blocks cleanly before closing brace!');
