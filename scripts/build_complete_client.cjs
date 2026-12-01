const fs = require('fs');

// Start from git commit 2880620 or current client.ts baseline
let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// Ensure correct imports at top
if (!code.includes('import { config }')) {
  code = 'import { config } from "../config/env.js";\n' + code;
}
if (!code.includes('import type { EmailLogRecord, EmailStatus, EmailType }')) {
  code = 'import type { EmailLogRecord, EmailStatus, EmailType } from "../modules/email/email.types.js";\n' + code;
}

// Ensure all shared imports
const sharedImportRegex = /import\s*\{[\s\S]*?\}\s*from\s*["']@coastal-view\/shared["'];/;
const fullSharedImport = `import {
  RoleName,
  RoomStatus,
  CheckinRoomAllocation,
  calculateAgeFromDob,
  OrderDTO,
  CreateOrderPayload,
  CreateAlarmPayload,
  AlarmDTO,
  InvoiceDTO,
  InvoiceItemDTO,
  SettleBillPayload,
  PublicAvailabilityQuery,
  PublicRoomAvailabilityDTO,
  CreateOnlineBookingPayload,
  BookingConfirmationDTO,
  DailyFlashReportDTO,
  GstComplianceReportDTO,
  GstInvoiceSummaryItem,
  PosAnalyticsDTO,
  convertPaiseToWords,
  formatPaiseToINR,
  OnlineBookingSource,
  OnlineBookingStatus,
  OnlineBookingPaymentStatus,
  BookingGuestRole,
  BookingGuestIdStatus,
  GstTaxCategory,
  AccommodationSlabRule,
  GstRegistrationType,
  PricingMode,
  RoundingPolicy,
  GstEngineConfig,
  OnlineBookingRequestDTO,
  PreArrivalSubmitPayload,
  TaxLineInput,
  computeGstTaxes,
  getShortFinancialYear
} from "@coastal-view/shared";`;

code = code.replace(sharedImportRegex, fullSharedImport);

// Ensure interfaces exist
if (!code.includes('export interface KotRecord')) {
  const kotInterface = `
export interface KotRecord {
  id: string;
  kot_number: string;
  order_id: string;
  target_type: "room" | "table" | "takeaway";
  room_number?: string | null;
  table_number?: string | null;
  status: "pending" | "accepted" | "preparing" | "ready" | "served" | "cancelled";
  accepted_by?: string | null;
  accepted_by_name?: string | null;
  estimated_prep_minutes?: number | null;
  created_at: string;
  accepted_at?: string | null;
  ready_at?: string | null;
}
`;
  code = code.replace('export interface OrderRecord {', kotInterface + '\nexport interface OrderRecord {');
}

if (!code.includes('export interface GuestPortalSessionRecord')) {
  const sessionInterface = `
export interface GuestPortalSessionRecord {
  id: string;
  stay_id: string;
  room_number: string;
  guest_name: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
  last_active_at: string;
}
`;
  code = code.replace('export interface GuestPortalTokenRecord {', sessionInterface + '\nexport interface GuestPortalTokenRecord {');
}

// Update DatabaseState
const dbStateTarget = /bookingMessages:\s*BookingMessageRecord\[\];[\s\S]*?\}/;
const dbStateReplacement = `bookingMessages: BookingMessageRecord[];
  restaurantTables: RestaurantTableRecord[];
  kots: KotRecord[];
  housekeepingTasks: HousekeepingTaskRecord[];
  staffShifts: StaffShiftRecord[];
  settingHistory: SettingHistoryRecord[];
  taxCategories: GstTaxCategory[];
  accommodationSlabs: AccommodationSlabRule[];
  servicesCatalogue: ServiceExtraItemRecord[];
  roomBlocks: RoomBlockRecord[];
  calendarAlerts: CalendarAlertRecord[];
  emailLogs: EmailLogRecord[];
}`;
code = code.replace(dbStateTarget, dbStateReplacement);

// Fix typos and options
code = code.replace(/this\.data\.serviceCatalogue/g, 'this.data.servicesCatalogue');
code = code.replace(
  'options?: { saveMode?: "save_later" | "bill_now"; minorOverrideReason?: string; minorGuardianContact?: string }',
  'options?: { saveMode?: "save_later" | "bill_now"; reservationId?: string; minorOverrideReason?: string; minorGuardianContact?: string }'
);
code = code.replace(
  'target_roles: targetRoles',
  'targetRoles: targetRoles'
);
code = code.replace(/a\.room_id === targetRoom\.id/g, '((a as any).room_id === targetRoom.id || a.roomId === targetRoom.id)');
code = code.replace(/a\.room_id === room\.id/g, '((a as any).room_id === room.id || a.roomId === room.id)');

// Methods to append
const toAppend = [];

// 1. c610_0: getSettingValue, getStayGuestsOrdered
const c610_0 = fs.readFileSync('scripts/c610_90_0.txt', 'utf8');
if (!code.includes('getStayGuestsOrdered(')) toAppend.push(c610_0);

// 2. e006: GST engine
const e006 = JSON.parse(fs.readFileSync('scripts/all_edits/006_line_185.json', 'utf8')).replacement;
const gstStart = e006.indexOf('  // GST & Tax Engine Settings Helpers');
if (gstStart !== -1 && !code.includes('getGstEngineConfig(')) toAppend.push(e006.slice(gstStart));

// 3. s7102: Tables, KOT, Housekeeping, Shifts
const s7102 = fs.readFileSync('scripts/7102_196_0.txt', 'utf8');
if (!code.includes('ensureTables(')) {
  const createOrderIdx = s7102.indexOf('  createOrder(');
  const s7102Clean = createOrderIdx !== -1 ? s7102.slice(0, createOrderIdx) : s7102;
  toAppend.push(s7102Clean);
} else if (!code.includes('getKots(')) {
  const kotStart = s7102.indexOf('  getKots(): KotRecord[]');
  const createOrderIdx = s7102.indexOf('  createOrder(');
  if (kotStart !== -1 && createOrderIdx !== -1) {
    toAppend.push(s7102.slice(kotStart, createOrderIdx));
  }
}

// 4. e015: Reservations & Calendar
const e015 = JSON.parse(fs.readFileSync('scripts/all_edits/015_line_838.json', 'utf8')).replacement;
if (!code.includes('getReservationCalendar(')) {
  const getResIdx = e015.indexOf('  getReservations(): ReservationRecord[]');
  const e015Clean = getResIdx !== -1 ? e015.slice(0, getResIdx) : e015;
  toAppend.push(e015Clean);
}

// 5. e017: Housekeeping inspection & summary
const e017 = JSON.parse(fs.readFileSync('scripts/all_edits/017_line_1123.json', 'utf8')).replacement;
if (!code.includes('inspectHousekeepingTask(')) {
  const hkStart = e017.indexOf('  assignHousekeepingTask(');
  if (hkStart !== -1) toAppend.push(e017.slice(hkStart));
}

// 6. e019: Restaurant Tile 4 methods
const e019 = JSON.parse(fs.readFileSync('scripts/all_edits/019_line_1302.json', 'utf8')).replacement;
if (!code.includes('getDailySalesSummary(')) {
  const restStart = e019.indexOf('  updateMenuItem(');
  if (restStart !== -1) toAppend.push(e019.slice(restStart));
}

// 7. c610_2: Guest portal sessions & order methods
const c610_2 = fs.readFileSync('scripts/c610_90_2.txt', 'utf8');
if (!code.includes('confirmOrderByPhone(')) {
  const phoneStart = c610_2.indexOf('  confirmOrderByPhone(');
  const purgeExpiredIdx = c610_2.indexOf('  // Stage 5: Purge optional IP evidence');
  if (phoneStart !== -1 && purgeExpiredIdx !== -1) {
    toAppend.push(c610_2.slice(phoneStart, purgeExpiredIdx));
  }
}

// 8. s5521: Email logs
const s5521 = fs.readFileSync('scripts/5521_254_0.txt', 'utf8');
if (!code.includes('insertEmailLog(')) {
  const emailStart = s5521.indexOf('  insertEmailLog(');
  if (emailStart !== -1) toAppend.push(s5521.slice(emailStart));
} else if (!code.includes('updateEmailLog(')) {
  const updateEmailStart = s5521.indexOf('  updateEmailLog(');
  if (updateEmailStart !== -1) toAppend.push(s5521.slice(updateEmailStart));
}

// 9. e014: Invoice methods
if (!code.includes('findInvoiceById(')) {
  const e014 = JSON.parse(fs.readFileSync('scripts/all_edits/014_line_691.json', 'utf8')).replacement;
  const invoiceMethodsOnly = e014.slice(0, e014.indexOf('  getInvoiceById('));
  toAppend.push(invoiceMethodsOnly);
}

// 10. resolveAlarmsForOnlineBooking
if (!code.includes('resolveAlarmsForOnlineBooking(')) {
  toAppend.push(`
  resolveAlarmsForOnlineBooking(bookingRef: string, resolvedBy: string = "usr_system"): number {
    let resolvedCount = 0;
    const now = new Date().toISOString();
    for (const alarm of this.data.alarms || []) {
      if ((alarm.description?.includes(bookingRef) || alarm.title?.includes(bookingRef)) && alarm.status !== "resolved") {
        alarm.status = "resolved";
        alarm.resolved_by = resolvedBy;
        alarm.resolved_at = now;
        resolvedCount++;
      }
    }
    if (resolvedCount > 0) this.save();
    return resolvedCount;
  }
`);
}

// Insert methods before the final closing brace of MemoryDbClient
const lastDb = code.lastIndexOf('export const db = new MemoryDbClient(');
const lastClosingBrace = code.lastIndexOf('}', lastDb);

code = code.slice(0, lastClosingBrace) + '\n\n' + toAppend.join('\n\n') + '\n' + code.slice(lastClosingBrace);

// Deduplicate functions if duplicated
function dedupeMethod(methodSig) {
  const parts = code.split(methodSig);
  if (parts.length > 2) {
    code = parts[0] + methodSig + parts.slice(1).join('');
    console.log('Deduplicated:', methodSig.trim());
  }
}

dedupeMethod('  getRoomTypes(): RoomTypeRecord[] { return [...this.data.roomTypes]; }');
dedupeMethod('  getReservations(): ReservationRecord[] { return [...this.data.reservations]; }');

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log('Complete client assembled successfully! Methods appended:', toAppend.length);
