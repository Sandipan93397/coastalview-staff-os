const fs = require('fs');

let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. UserSessionRecord
code = code.replace(/export interface UserSessionRecord \{[\s\S]*?\n\}/, `export interface UserSessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent?: string | null;
  device_id?: string | null;
  login_type?: string | null;
  ip_address?: string | null;
  is_revoked?: boolean;
  expires_at: string;
  idle_expires_at?: string;
  absolute_expires_at?: string;
  created_at: string;
  last_active_at: string;
}`);

// 2. StayRecord
code = code.replace(/export interface StayRecord \{[\s\S]*?\n\}/, `export interface StayRecord {
  id: string;
  group_booking_id?: string | null;
  room_id: string;
  room_number: string;
  rate_paise: number;
  rent_per_night_paise?: number;
  bed_charge_paise?: number;
  bed_charge_mode?: string;
  other_charge_paise?: number;
  other_charge_mode?: string;
  discount_type?: "none" | "flat" | "percent" | "manager_courtesy" | null;
  discount_value?: number;
  status: "active" | "checked_out";
  check_in_date: string;
  check_out_date: string;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}`);

// 3. InvoiceRecord
code = code.replace(/export interface InvoiceRecord \{[\s\S]*?\n\}/, `export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  financial_year: string;
  sequence_number: number;
  stay_id: string;
  group_booking_id?: string | null;
  customer_name: string;
  customer_mobile: string;
  customer_gstin?: string | null;
  customer_email?: string | null;
  company_name?: string | null;
  hotel_name?: string;
  hotel_address?: string;
  hotel_phones?: string;
  hotel_email?: string;
  hotel_gstin?: string;
  checkout_time?: string;
  document_title?: string;
  registration_type?: string;
  reprint_count?: number;
  pdf_hash?: string | null;
  pdf_path?: string | null;
  disclaimer?: string;
  no_of_pax: string;
  total_rooms: string;
  invoice_date: string;
  check_in_date: string;
  check_out_date: string;
  nights: number;
  items: InvoiceItemDTO[];
  subtotal_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  advance_paise?: number;
  guest_charges_paise?: number;
  cancellation_charges_paise?: number;
  total_receipt_paise?: number;
  total_in_words?: string;
  discount_paise?: number;
  tax_paise?: number;
  total_paise?: number;
  round_off_paise?: number;
  amount_in_words?: string;
  payment_mode: string;
  payment_reference?: string | null;
  settled_by?: string | null;
  payment_status: "paid" | "partially_paid" | "pending";
  paid_amount_paise: number;
  qr_code_data: string;
  hsn_summary?: any;
  created_by: string;
  created_at?: string;
  updated_at: string;
}`);

// 4. GuestRecord
code = code.replace(/export interface GuestRecord \{[\s\S]*?\n\}/, `export interface GuestRecord {
  id: string;
  full_name: string;
  name?: string;
  mobile: string;
  email?: string | null;
  id_type?: string | null;
  id_number?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  nationality?: string | null;
  date_of_birth?: string | null;
  visits_count: number;
  created_at: string;
  updated_at: string;
}`);

// 5. ReservationRoomRecord
code = code.replace(/export interface ReservationRoomRecord \{[\s\S]*?\n\}/, `export interface ReservationRoomRecord {
  id: string;
  reservation_id: string;
  room_id: string;
  check_in_date: string;
  check_out_date: string;
  rate_per_night_paise: number;
  rate_paise?: number;
  gst_rate_percent: number;
  status: "confirmed" | "checked_in" | "cancelled";
  created_at: string;
}`);

// 6. UserRecord
code = code.replace(/export interface UserRecord \{[\s\S]*?\n\}/, `export interface UserRecord {
  id: string;
  email: string;
  username?: string;
  full_name: string;
  role_id: string;
  additional_roles?: string[];
  password_hash: string;
  pin_hash?: string | null;
  must_change_password?: boolean;
  failed_login_count: number;
  failed_pin_count?: number;
  pin_locked_until?: string | null;
  totp_secret?: string | null;
  totp_enabled: boolean;
  is_active: boolean;
  locked_until?: string | null;
  last_login_at?: string | null;
  created_at: string;
  updated_at: string;
}`);

// 7. GuestPortalTokenRecord
code = code.replace(/export interface GuestPortalTokenRecord \{[\s\S]*?\n\}/, `export interface GuestPortalTokenRecord {
  id: string;
  stay_id: string;
  token_hash: string;
  room_number?: string;
  expires_at: string;
  created_at: string;
  used_at?: string | null;
}`);

// 8. OrderItemRecord
code = code.replace(/export interface OrderItemRecord \{[\s\S]*?\n\}/, `export interface OrderItemRecord {
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  quantity: number;
  unit_price_paise: number;
  total_paise: number;
  tax_percent: number;
  modifiers?: any[];
  notes?: string | null;
  is_cancelled?: boolean;
  cancelled_reason?: string | null;
  created_at?: string;
}`);

// 9. AlarmRecord
code = code.replace(/export interface AlarmRecord \{[\s\S]*?\n\}/, `export interface AlarmRecord {
  id: string;
  title: string;
  description: string;
  category: "order" | "housekeeping" | "front_desk" | "emergency";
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
  status: "active" | "claimed" | "resolved" | "cancelled";
  claimed_by_id?: string | null;
  claimed_by_name?: string | null;
  claimed_at?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  escalation_level?: number;
  last_escalated_at?: string | null;
  created_at: string;
}`);

// 10. BookingStatusHistoryRecord
code = code.replace(/export interface BookingStatusHistoryRecord \{[\s\S]*?\n\}/, `export interface BookingStatusHistoryRecord {
  id: string;
  booking_request_id: string;
  booking_id?: string;
  from_status: OnlineBookingStatus;
  to_status: OnlineBookingStatus;
  changed_by: string;
  reason?: string | null;
  created_at: string;
}`);

// 11. Replace duplicate insertRoomItemCatalogue at line 5267 with updateRoomItemCatalogue
const dup = `  insertRoomItemCatalogue(item: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    this.data.roomItemCatalogue.push(item);
    this.persist();
    return item;
  }`;

const repl = `  updateRoomItemCatalogue(id: string, updates: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const item = this.data.roomItemCatalogue.find(i => i.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.save();
    return item;
  }`;

code = code.replace(dup, repl);

// 12. Add pauseRoomUnverified inside MemoryDbClient class before the last closing brace
if (!code.includes('pauseRoomUnverified(')) {
  const pauseMethod = `  pauseRoomUnverified(roomNumber: string, reason?: string): any {
    if (!this.data.roomUnverifiedLocks) this.data.roomUnverifiedLocks = [];
    const existing = this.isRoomUnverifiedPaused(roomNumber);
    if (existing) return existing;
    const rec = {
      room_number: roomNumber.trim().toUpperCase(),
      paused_at: new Date().toISOString(),
      reason: reason || "Unverified lock",
      unlocked_by: null,
      unlocked_at: null
    };
    this.data.roomUnverifiedLocks.push(rec as any);
    this.save();
    return rec;
  }`;

  const lastDb = code.lastIndexOf('export const db = new MemoryDbClient(');
  const lastBrace = code.lastIndexOf('}', lastDb);
  code = code.slice(0, lastBrace) + '\n' + pauseMethod + '\n' + code.slice(lastBrace);
}

// 13. Update resolveAlarmsForOnlineBooking signature
code = code.replace(
  'resolveAlarmsForOnlineBooking(bookingId: string): void {',
  'resolveAlarmsForOnlineBooking(bookingId: string, resolvedBy: string = "usr_system"): void {'
);
code = code.replace(
  'resolveAlarmsForOnlineBooking(bookingRef: string): void {',
  'resolveAlarmsForOnlineBooking(bookingRef: string, resolvedBy: string = "usr_system"): void {'
);

// 14. Update markOrderDeliveredAndPostFolio signature
code = code.replace(
  'markOrderDeliveredAndPostFolio(orderId: string, deliveredBy: string): { order: OrderRecord; folioChargeId?: string } | null {',
  'markOrderDeliveredAndPostFolio(orderId: string, deliveredBy?: string, staffName?: string, staffRole?: string): { success: boolean; order?: OrderRecord; folioChargeId?: string; error?: string } {'
);

code = code.replace(
  'return { order };',
  'return { success: true, order };'
);

// 15. In completeCheckin options, ensure reservationId is allowed
code = code.replace(
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      minorOverrideReason?: string;
      minorGuardianContact?: string;
    }`,
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      reservationId?: string;
      minorOverrideReason?: string;
      minorGuardianContact?: string;
      [key: string]: any;
    }`
);

// 16. Fix getAvailabilityCalendarData return
const oldReturn = `    const openAlerts = this.getCalendarAlerts("open");

    return {
      startDate,
      endDate,
      totalRooms: rooms.length,
      rooms: tapeChartRooms,
      monthSummaries,
      alerts: openAlerts
    };`;

const newReturn = `    const openAlerts = this.getCalendarAlerts("open");
    const monthSummaryMap: Record<string, any> = {};
    for (const ms of monthSummaries) monthSummaryMap[ms.date] = ms;

    return {
      success: true,
      startDate,
      endDate,
      dates: Array.from(dates),
      totalRooms: rooms.length,
      rooms: tapeChartRooms,
      monthSummary: monthSummaryMap,
      monthSummaries,
      alerts: openAlerts,
      holdPendingEnabled: Boolean(this.getSettingValue("hold_pending_requests", false)),
      holdPendingHours: Number(this.getSettingValue("hold_pending_hours", 2))
    } as any;`;

code = code.replace(oldReturn, newReturn);

// 17. Fix discount_type in client.ts
code = code.replace(
  'discount_type: roomDiscountType || "none",',
  'discount_type: (roomDiscountType === "%" ? "percent" : roomDiscountType === "₹" ? "flat" : (roomDiscountType || "none")) as any,'
);

// 18. Fix nullish fallbacks in client.ts
code = code.replace(/inv\.total_receipt_paise/g, '((inv as any).total_receipt_paise ?? inv.total_paise)');
code = code.replace(/inv\.advance_paise/g, '((inv as any).advance_paise ?? 0)');
code = code.replace(/inv\.guest_charges_paise/g, '((inv as any).guest_charges_paise ?? 0)');
code = code.replace(/inv\.cancellation_charges_paise/g, '((inv as any).cancellation_charges_paise ?? 0)');
code = code.replace(/inv\.total_in_words/g, '((inv as any).total_in_words ?? (inv as any).amount_in_words)');
code = code.replace(/settlementMode:\s*inv\.payment_mode/g, 'settlementMode: inv.payment_mode || "CASH"');
code = code.replace(/stay\.rent_per_night_paise/g, '((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0)');
code = code.replace(/stay\.bed_charge_paise/g, '((stay as any).bed_charge_paise ?? 0)');
code = code.replace(/stay\.other_charge_paise/g, '((stay as any).other_charge_paise ?? 0)');
code = code.replace(/stay\.group_booking_id/g, '((stay as any).group_booking_id ?? null)');
code = code.replace(/roomRatePaise\s*\*/g, '(roomRatePaise || 0) *');

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');

// 19. Fix seed.ts
let seedCode = fs.readFileSync('apps/api/src/db/seed.ts', 'utf8');
seedCode = seedCode.replace(/rent_per_night_paise: 250000,\s*discount_value: 0,/g, 'rent_per_night_paise: 250000,\n        rate_paise: 250000,\n        updated_at: now,\n        discount_value: 0,');
fs.writeFileSync('apps/api/src/db/seed.ts', seedCode, 'utf8');

// 20. Fix guest.router.ts
let guestRouter = fs.readFileSync('apps/api/src/modules/guest/guest.router.ts', 'utf8');
guestRouter = guestRouter.replace(/db\.getStayGuestsOrdered\(stay\.id\)/g, '(db.getStayGuestsOrdered(stay.id) as any)');
guestRouter = guestRouter.replace(/const lastUnlockMs = db\.getLastRoomUnlockTime\(normalizedRoom\);/g, 'const lastUnlockMs = Number(db.getLastRoomUnlockTime(normalizedRoom)) || 0;');
guestRouter = guestRouter.replace(/const lastUnlockMs = Number\(db\.getLastRoomUnlockTime\(normalizedRoom\);/g, 'const lastUnlockMs = Number(db.getLastRoomUnlockTime(normalizedRoom)) || 0;');
fs.writeFileSync('apps/api/src/modules/guest/guest.router.ts', guestRouter, 'utf8');

console.log('Applied patch_clean_interfaces successfully');
