const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. AlarmRecord update
clientCode = clientCode.replace(
`export interface AlarmRecord {
  id: string;
  title: string;
  description: string;
  category: "order" | "housekeeping" | "front_desk" | "emergency";
  urgency: "low" | "medium" | "high" | "critical";
  target_roles: string[];
  room_number?: string | null;
  status: "active" | "claimed" | "resolved" | "cancelled";`,
`export interface AlarmRecord {
  id: string;
  title: string;
  description: string;
  category: "order" | "housekeeping" | "front_desk" | "emergency" | "name_mismatch";
  urgency: "low" | "medium" | "high" | "critical";
  target_roles: string[];
  room_number?: string | null;
  table_number?: string | null;
  target_type?: string | null;
  placed_by?: string | null;
  order_id?: string | null;
  kot_id?: string | null;
  items_summary?: string | null;
  alarm_type?: string | null;
  status: "active" | "claimed" | "resolved" | "cancelled";`
);

// 2. SystemSettingRecord update
clientCode = clientCode.replace(
`export interface SystemSettingRecord {
  key: string;
  value: string;
  description?: string | null;
  updated_by?: string | null;
  updated_at: string;
}`,
`export interface SystemSettingRecord {
  key: string;
  value: string;
  category?: string;
  description?: string | null;
  updated_by?: string | null;
  updated_by_name?: string | null;
  updated_at: string;
}`
);

// 3. EmailLogRecord interface
if (!clientCode.includes('export interface EmailLogRecord')) {
  const emailLogInterface = `
export interface EmailLogRecord {
  id: string;
  recipient_email: string;
  subject: string;
  status: "queued" | "sent" | "delivered" | "failed" | "opened" | "bounced" | "complained";
  template: string;
  related_entity_type?: string | null;
  related_entity_id?: string | null;
  attempt_count: number;
  max_attempts: number;
  last_attempt_at?: string | null;
  next_retry_at?: string | null;
  error_message?: string | null;
  message_id?: string | null;
  opened_at?: string | null;
  created_at: string;
  updated_at: string;
}
`;
  clientCode = clientCode.replace('export interface InvoiceRecord {', emailLogInterface + '\nexport interface InvoiceRecord {');
}

// 4. Update findInvoiceById & updateInvoice
const invoiceReplacement = JSON.parse(fs.readFileSync('scripts/all_edits/014_line_691.json', 'utf8')).replacement;
if (!clientCode.includes('findInvoiceById(')) {
  clientCode = clientCode.replace('  getInvoiceById(id: string): InvoiceDTO | null {', invoiceReplacement);
}

// 5. Build methods block to insert before the last closing brace
const methodsToInsert = [];

// 5a. c610_90_0: getSettingValue & getStayGuestsOrdered
const c610_0 = fs.readFileSync('scripts/c610_90_0.txt', 'utf8');
if (!clientCode.includes('getStayGuestsOrdered(')) {
  methodsToInsert.push(c610_0);
}

// 5b. edit_006: GST engine & Settings
const edit006 = JSON.parse(fs.readFileSync('scripts/all_edits/006_line_185.json', 'utf8')).replacement;
// Only take GST helpers from edit006
if (!clientCode.includes('getGstEngineConfig(')) {
  const gstStart = edit006.indexOf('  // GST & Tax Engine Settings Helpers');
  if (gstStart !== -1) {
    methodsToInsert.push(edit006.slice(gstStart));
  }
}

// 5c. 7102_196_0: Tables, KOT, Housekeeping, Shifts, createOrder
const s7102 = fs.readFileSync('scripts/7102_196_0.txt', 'utf8');
if (!clientCode.includes('ensureTables(')) {
  methodsToInsert.push(s7102);
}

// 5d. edit_015: Reservations & Calendar
const edit015 = JSON.parse(fs.readFileSync('scripts/all_edits/015_line_838.json', 'utf8')).replacement;
if (!clientCode.includes('getReservationCalendar(')) {
  methodsToInsert.push(edit015);
}

// 5e. edit_017: Housekeeping assignments & inspection
const edit017 = JSON.parse(fs.readFileSync('scripts/all_edits/017_line_1123.json', 'utf8')).replacement;
if (!clientCode.includes('inspectHousekeepingTask(')) {
  const hkStart = edit017.indexOf('  assignHousekeepingTask(');
  if (hkStart !== -1) {
    methodsToInsert.push(edit017.slice(hkStart));
  }
}

// 5f. edit_019: Restaurant Tile 4 methods
const edit019 = JSON.parse(fs.readFileSync('scripts/all_edits/019_line_1302.json', 'utf8')).replacement;
if (!clientCode.includes('getDailySalesSummary(')) {
  const restStart = edit019.indexOf('  updateMenuItem(');
  if (restStart !== -1) {
    methodsToInsert.push(edit019.slice(restStart));
  }
}

// 5g. c610_90_2: Guest portal sessions & order approvals
const c610_2 = fs.readFileSync('scripts/c610_90_2.txt', 'utf8');
if (!clientCode.includes('createGuestPortalSession(')) {
  methodsToInsert.push(c610_2);
}

// 5h. 5521_254_0: Email log methods
const s5521 = fs.readFileSync('scripts/5521_254_0.txt', 'utf8');
if (!clientCode.includes('insertEmailLog(')) {
  const emailStart = s5521.indexOf('  insertEmailLog(');
  if (emailStart !== -1) {
    methodsToInsert.push(s5521.slice(emailStart));
  }
}

// Insert before the last closing brace of MemoryDbClient
const lastDb = clientCode.lastIndexOf('export const db = new MemoryDbClient(');
const lastBraceBeforeDb = clientCode.lastIndexOf('}', lastDb);

if (methodsToInsert.length > 0) {
  const combined = '\n\n' + methodsToInsert.join('\n\n') + '\n';
  clientCode = clientCode.slice(0, lastBraceBeforeDb) + combined + clientCode.slice(lastBraceBeforeDb);
}

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Successfully inserted all methods into client.ts!');
