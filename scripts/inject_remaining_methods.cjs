const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Add KotRecord interface if missing
if (!clientCode.includes('export interface KotRecord')) {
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
  clientCode = clientCode.replace('export interface OrderRecord {', kotInterface + '\nexport interface OrderRecord {');
}

// 2. Fix serviceCatalogue -> servicesCatalogue typo
clientCode = clientCode.replace(/this\.data\.serviceCatalogue/g, 'this.data.servicesCatalogue');

// 3. Fix reset() to include all fields
const resetTarget = `    this.orderSequence = 0;
    this.invoiceSequence = 0;
  }`;

// Find reset()
const resetIdx = clientCode.indexOf('  reset() {');
if (resetIdx !== -1) {
  const resetEndIdx = clientCode.indexOf('}', clientCode.indexOf('idempotencyRecords: {}', resetIdx)) + 1;
  const fullResetBlock = clientCode.slice(resetIdx, resetEndIdx);
  const correctResetBlock = `  reset() {
    this.data = {
      roles: [],
      permissions: [],
      rolePermissions: [],
      users: [],
      userSessions: [],
      loginAttempts: [],
      auditLogs: [],
      systemSettings: [],
      roomTypes: [],
      rooms: [],
      roomStatusHistory: [],
      taxRates: [],
      guests: [],
      reservations: [],
      reservationRooms: [],
      groupBookings: [],
      stays: [],
      stayOccupants: [],
      complianceTasks: [],
      menuCategories: [],
      menuItems: [],
      orders: [],
      orderItems: [],
      folioCharges: [],
      alarms: [],
      alarmEvents: [],
      guestPortalTokens: [],
      portalServiceRequests: [],
      invoices: [],
      externalPayments: [],
      idempotencyRecords: {},
      devices: [],
      onlineBookingRequests: [],
      bookingStatusHistory: [],
      bookingGuests: [],
      bookingIdDocuments: [],
      preArrivalLinks: [],
      bookingMessages: [],
      restaurantTables: [],
      kots: [],
      housekeepingTasks: [],
      staffShifts: [],
      settingHistory: [],
      taxCategories: [],
      accommodationSlabs: [],
      servicesCatalogue: [],
      roomBlocks: [],
      calendarAlerts: [],
      emailLogs: []
    };
    this.orderSequence = 0;
    this.invoiceSequence = 0;
  }`;
  clientCode = clientCode.replace(fullResetBlock, correctResetBlock);
}

// 4. Methods to append:
const toAppend = [];

// From s7102: getKots, findKotById, acceptKot, markKotReady, delayKot, rejectKotItem, getHousekeepingTasks, findHousekeepingTaskById, createHousekeepingTask, acceptHousekeepingTask, startHousekeepingTask, completeHousekeepingTask
const s7102 = fs.readFileSync('scripts/7102_196_0.txt', 'utf8');
const kotStart = s7102.indexOf('  getKots(): KotRecord[]');
const shiftsStart = s7102.indexOf('  getStaffShifts(): StaffShiftRecord[]');
if (kotStart !== -1 && shiftsStart !== -1) {
  toAppend.push(s7102.slice(kotStart, shiftsStart));
}

// From c610_2: confirmOrderByPhone, editPendingOrder
const c610_2 = fs.readFileSync('scripts/c610_90_2.txt', 'utf8');
const editPendingIdx = c610_2.indexOf('  editPendingOrder(');
const purgeExpiredIdx = c610_2.indexOf('  // Stage 5: Purge optional IP evidence');
if (editPendingIdx !== -1 && purgeExpiredIdx !== -1) {
  toAppend.push(c610_2.slice(editPendingIdx, purgeExpiredIdx));
}

// From e014: findInvoiceById, updateInvoice
const e014 = JSON.parse(fs.readFileSync('scripts/all_edits/014_line_691.json', 'utf8')).replacement;
const invoiceMethodsOnly = e014.slice(0, e014.indexOf('  getInvoiceById('));
toAppend.push(invoiceMethodsOnly);

// From s5521: getAllEmailLogs, updateEmailLog, resendInvoiceEmail
const s5521 = fs.readFileSync('scripts/5521_254_0.txt', 'utf8');
const allEmailLogsIdx = s5521.indexOf('  getAllEmailLogs(');
if (allEmailLogsIdx !== -1) {
  toAppend.push(s5521.slice(allEmailLogsIdx));
}

// Insert before the last closing brace before export const db
const lastDb = clientCode.lastIndexOf('export const db = new MemoryDbClient(');
const lastClosingBraceIdx = clientCode.lastIndexOf('}', lastDb);

const before = clientCode.slice(0, lastClosingBraceIdx);
const after = clientCode.slice(lastClosingBraceIdx);

clientCode = before + '\n\n' + toAppend.join('\n\n') + '\n' + after;

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Appended remaining 16 methods and KotRecord interface!');
