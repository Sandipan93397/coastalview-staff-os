const fs = require('fs');

// Step 1: Update packages/shared/src/index.ts
let sharedCode = fs.readFileSync('packages/shared/src/index.ts', 'utf8');

// TapeChartBookingBarDTO
if (!sharedCode.includes('isConflict?: boolean;')) {
  sharedCode = sharedCode.replace(
    'export interface TapeChartBookingBarDTO {',
    'export interface TapeChartBookingBarDTO {\n  isConflict?: boolean;\n  conflictDetails?: any;'
  );
}

// TapeChartRoomDTO
if (!sharedCode.includes('roomId?: string;')) {
  sharedCode = sharedCode.replace(
    'export interface TapeChartRoomDTO {',
    'export interface TapeChartRoomDTO {\n  roomId?: string;'
  );
}

// MonthDaySummaryDTO
if (!sharedCode.includes('availableRooms?: number;')) {
  sharedCode = sharedCode.replace(
    'export interface MonthDaySummaryDTO {',
    'export interface MonthDaySummaryDTO {\n  availableRooms?: number;'
  );
}

// CalendarDataResponseDTO
if (!sharedCode.includes('totalRooms?: number;')) {
  sharedCode = sharedCode.replace(
    'export interface CalendarDataResponseDTO {',
    'export interface CalendarDataResponseDTO {\n  totalRooms?: number;'
  );
}

// ConfirmWebsiteBookingPayload
if (!sharedCode.includes('finalPricePaise?: number;')) {
  sharedCode = sharedCode.replace(
    'export interface ConfirmWebsiteBookingPayload {',
    'export interface ConfirmWebsiteBookingPayload {\n  finalPricePaise?: number;\n  roomChangeReason?: string;'
  );
}

// CancelWebsiteBookingPayload
if (!sharedCode.includes('flagForRefund?: boolean;')) {
  sharedCode = sharedCode.replace(
    'export interface CancelWebsiteBookingPayload {',
    'export interface CancelWebsiteBookingPayload {\n  flagForRefund?: boolean;'
  );
}

// MoveBookingPayload
if (!sharedCode.includes('targetRoomId?: string;')) {
  sharedCode = sharedCode.replace(
    'export interface MoveBookingPayload {',
    'export interface MoveBookingPayload {\n  targetRoomId?: string;\n  targetCheckInDate?: string;\n  targetCheckOutDate?: string;\n  newPricePaise?: number;'
  );
}

// RoomBlockDTO
if (!sharedCode.includes('floor?: number;')) {
  sharedCode = sharedCode.replace(
    'export interface RoomBlockDTO {',
    'export interface RoomBlockDTO {\n  floor?: number;\n  roomTypeId?: string;\n  roomTypeName?: string;'
  );
}

// CalendarAlertType
if (!sharedCode.includes('"occupancy_high"')) {
  sharedCode = sharedCode.replace(
    'export type CalendarAlertType =',
    'export type CalendarAlertType = "occupancy_high" | "pending_waiting_too_long" | "pending_competing" | "duplicate_guest_bookings" | "arrival_today_room_unready" |'
  );
}

fs.writeFileSync('packages/shared/src/index.ts', sharedCode, 'utf8');
console.log('Step 1: Updated shared index.ts');

// Step 2: Update apps/api/src/db/client.ts interfaces and methods
let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// UserRecord
clientCode = clientCode.replace(
  'export interface UserRecord {',
  'export interface UserRecord {\n  failed_login_count?: number;\n  failed_pin_count?: number;\n  pin_locked_until?: string | null;'
);

// UserSessionRecord
clientCode = clientCode.replace(
  'export interface UserSessionRecord {',
  'export interface UserSessionRecord {\n  user_agent?: string | null;\n  device_id?: string | null;\n  is_revoked?: boolean;\n  last_active_at?: string;'
);

// GuestRecord
clientCode = clientCode.replace(
  'export interface GuestRecord {',
  'export interface GuestRecord {\n  name?: string;'
);

// ReservationRoomRecord
clientCode = clientCode.replace(
  'export interface ReservationRoomRecord {',
  'export interface ReservationRoomRecord {\n  rate_paise?: number;'
);

// RoomTypeRecord
clientCode = clientCode.replace(
  'export interface RoomTypeRecord {',
  'export interface RoomTypeRecord {\n  base_price_paise?: number;'
);

// StayRecord
clientCode = clientCode.replace(
  'export interface StayRecord {',
  'export interface StayRecord {\n  discount_value?: number;\n  group_booking_id?: string | null;\n  rent_per_night_paise?: number;\n  bed_charge_paise?: number;\n  bed_charge_mode?: string;\n  other_charge_paise?: number;\n  other_charge_mode?: string;'
);

// InvoiceRecord
clientCode = clientCode.replace(
  'export interface InvoiceRecord {',
  'export interface InvoiceRecord {\n  advance_paise?: number;\n  guest_charges_paise?: number;\n  cancellation_charges_paise?: number;\n  total_receipt_paise?: number;\n  total_in_words?: string;'
);

// GuestPortalTokenRecord
clientCode = clientCode.replace(
  'export interface GuestPortalTokenRecord {',
  'export interface GuestPortalTokenRecord {\n  room_number?: string;\n  token_hash?: string;\n  status?: string;\n  revoked_at?: string | null;\n  verification_status?: string;\n  room_number_entered?: string;\n  updated_at?: string;'
);

// OrderItemRecord
clientCode = clientCode.replace(
  'export interface OrderItemRecord {',
  'export interface OrderItemRecord {\n  created_at?: string;\n  tax_percent?: number;\n  is_cancelled?: boolean;\n  cancelled_reason?: string | null;\n  notes?: string;\n  modifiers?: any[];'
);

// OrderRecord
clientCode = clientCode.replace(
  'export interface OrderRecord {',
  'export interface OrderRecord {\n  room_id?: string | null;\n  table_id?: string | null;\n  placed_by_name?: string | null;\n  ready_at?: string | null;\n  delivered_at?: string | null;\n  created_by?: string;'
);

// AlarmRecord
clientCode = clientCode.replace(
  'export interface AlarmRecord {',
  'export interface AlarmRecord {\n  alarm_type?: string | null;\n  table_number?: string | null;\n  target_type?: string | null;\n  placed_by?: string | null;\n  order_id?: string | null;\n  kot_id?: string | null;\n  items_summary?: string | null;'
);

// BookingStatusHistoryRecord
clientCode = clientCode.replace(
  'export interface BookingStatusHistoryRecord {',
  'export interface BookingStatusHistoryRecord {\n  booking_id?: string;'
);

// Add missing methods
const methodsToAdd = `
  persist(): void {
    this.save();
  }

  resolveAlarmsForOnlineBooking(bookingId: string): void {
    if (!this.data.alarms) return;
    this.data.alarms.forEach(a => {
      if (a.order_id === bookingId || (a as any).booking_id === bookingId) {
        a.status = "resolved";
        a.resolved_at = new Date().toISOString();
      }
    });
    this.save();
  }

  getStayGuestsOrdered(stayId: string): any[] {
    const occupants = this.data.stayOccupants.filter(o => o.stay_id === stayId);
    return occupants.map(o => {
      const g = this.data.guests.find(g => g.id === o.guest_id);
      return { ...o, guest: g };
    });
  }

  findGuestPortalSessionByTokenHash(tokenHash: string): any {
    return this.data.guestPortalTokens.find(t => t.token_hash === tokenHash || (t as any).tokenHash === tokenHash) || null;
  }

  findGuestPortalSessionById(id: string): any {
    return this.data.guestPortalTokens.find(t => t.id === id) || null;
  }

  createGuestPortalSession(session: any): any {
    this.data.guestPortalTokens.push(session);
    this.save();
    return session;
  }

  revokeGuestPortalSession(id: string): void {
    const s = this.data.guestPortalTokens.find(t => t.id === id);
    if (s) {
      s.revoked_at = new Date().toISOString();
      s.status = "revoked";
      this.save();
    }
  }

  recordVerificationAttempt(attempt: any): void {}

  getLastRoomUnlockTime(roomNumber: string): string | null {
    return null;
  }

  isRoomUnverifiedPaused(roomNumber: string): boolean {
    return false;
  }

  insertEmailLog(log: any): any {
    if (!this.data.emailLogs) this.data.emailLogs = [];
    this.data.emailLogs.push(log);
    this.save();
    return log;
  }

  updateEmailLog(id: string, updates: any): void {
    if (!this.data.emailLogs) this.data.emailLogs = [];
    const idx = this.data.emailLogs.findIndex(l => l.id === id);
    if (idx !== -1) {
      this.data.emailLogs[idx] = { ...this.data.emailLogs[idx], ...updates };
      this.save();
    }
  }

  getEmailLogsForRelatedId(relatedId: string): any[] {
    if (!this.data.emailLogs) return [];
    return this.data.emailLogs.filter(l => l.related_id === relatedId);
  }

  getAllEmailLogs(): any[] {
    return this.data.emailLogs || [];
  }
`;

if (!clientCode.includes('resolveAlarmsForOnlineBooking(')) {
  const lastBrace = clientCode.lastIndexOf('}');
  clientCode = clientCode.slice(0, lastBrace) + '\n' + methodsToAdd + '\n}\n';
}

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Step 2: Patched client.ts interfaces and methods');
