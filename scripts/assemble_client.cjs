const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Update imports from @coastal-view/shared
const oldImport = `import {
  RoomStatus,
  CheckinRoomAllocation,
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
  formatPaiseToINR
} from "@coastal-view/shared";`;

const newImport = `import {
  RoomStatus,
  CheckinRoomAllocation,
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

clientCode = clientCode.replace(oldImport, newImport);

// 2. Add missing fields to UserRecord
clientCode = clientCode.replace(
`export interface UserRecord {
  id: string;
  email: string;
  full_name: string;`,
`export interface UserRecord {
  id: string;
  email: string;
  username?: string;
  mobile?: string | null;
  full_name: string;`
);

clientCode = clientCode.replace(
`  failed_login_count: number;
  created_at: string;`,
`  failed_login_count: number;
  failed_pin_count?: number;
  pin_hash?: string | null;
  must_change_password?: boolean;
  last_login_at?: string | null;
  created_at: string;`
);

// 3. UserSessionRecord
clientCode = clientCode.replace(
`export interface UserSessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent?: string | null;
  ip_address?: string | null;
  is_revoked: boolean;
  expires_at: string;
  created_at: string;
  last_active_at: string;
}`,
`export interface UserSessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  device_id?: string | null;
  login_type?: string | null;
  user_agent?: string | null;
  ip_address?: string | null;
  is_revoked: boolean;
  expires_at: string;
  absolute_expires_at?: string;
  idle_expires_at?: string;
  created_at: string;
  last_active_at: string;
}`
);

// 4. GuestRecord
clientCode = clientCode.replace(
`export interface GuestRecord {
  id: string;
  full_name: string;
  mobile: string;
  email?: string | null;
  age?: number | string | null;`,
`export interface GuestRecord {
  id: string;
  full_name: string;
  mobile: string;
  email?: string | null;
  age?: number | string | null;
  dob?: string | null;
  id_photo_original_url?: string | null;
  id_photo_cropped_url?: string | null;`
);

// 5. StayOccupantRecord
clientCode = clientCode.replace(
`export interface StayOccupantRecord {
  id: string;
  stay_id: string;
  guest_id: string;
  role: string;
}`,
`export interface StayOccupantRecord {
  id: string;
  stay_id: string;
  guest_id: string;
  role: string;
  dob?: string | null;
  is_under_18?: boolean;
}`
);

// 6. OrderItemRecord
clientCode = clientCode.replace(
`export interface OrderItemRecord {
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  quantity: number;
  unit_price_paise: number;
  tax_percent: number;
  total_paise: number;
  created_at: string;
}`,
`export interface OrderItemRecord {
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  quantity: number;
  unit_price_paise: number;
  tax_percent: number;
  total_paise: number;
  is_cancelled?: boolean;
  cancelled_reason?: string | null;
  notes?: string | null;
  modifiers?: any[];
  created_at: string;
}`
);

// 7. OrderRecord
clientCode = clientCode.replace(
`export interface OrderRecord {
  id: string;
  order_number: string;
  source: "waiter" | "reception" | "guest_portal";
  target_type: "room" | "takeaway" | "table";
  room_id?: string | null;
  stay_id?: string | null;
  room_number?: string | null;
  table_id?: string | null;
  table_number?: string | null;
  guest_name?: string | null;
  status: "pending_approval" | "placed" | "preparing" | "ready" | "delivered" | "cancelled";
  approval_status?: "pending" | "approved" | "declined" | null;
  approved_by?: string | null;
  approved_at?: string | null;
  subtotal_paise: number;
  tax_paise: number;
  total_paise: number;
  payment_status: "charged_to_room" | "paid_cash" | "paid_upi" | "pending";
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}`,
`export interface OrderRecord {
  id: string;
  order_number: string;
  source: "waiter" | "reception" | "guest_portal";
  target_type: "room" | "takeaway" | "table";
  room_id?: string | null;
  stay_id?: string | null;
  room_number?: string | null;
  table_id?: string | null;
  table_number?: string | null;
  guest_name?: string | null;
  placed_by?: string | null;
  placed_by_name?: string | null;
  status: "pending_approval" | "placed" | "preparing" | "ready" | "delivered" | "cancelled";
  approval_status?: "pending" | "approved" | "declined" | null;
  approved_by?: string | null;
  approved_at?: string | null;
  ready_at?: string | null;
  delivered_at?: string | null;
  rejection_reason?: string | null;
  call_confirmed_at?: string | null;
  call_confirmed_by?: string | null;
  expires_at?: string | null;
  fraud_flags?: any[];
  guest_session_id?: string | null;
  high_value_flag?: boolean;
  is_unoccupied_room_request?: boolean;
  payment_choice?: string | null;
  tracking_id?: string | null;
  typed_name?: string | null;
  verification_status?: string | null;
  subtotal_paise: number;
  tax_paise: number;
  total_paise: number;
  payment_status: "charged_to_room" | "paid_cash" | "paid_upi" | "pending";
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}`
);

// 8. InvoiceRecord
clientCode = clientCode.replace(
`export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  financial_year: string;
  sequence_number: number;
  stay_id: string;
  group_booking_id?: string | null;
  customer_name: string;
  customer_mobile: string;
  customer_gstin?: string | null;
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
  advance_paise: number;
  guest_charges_paise: number;
  cancellation_charges_paise: number;
  total_receipt_paise: number;
  total_in_words: string;
  payment_mode: string;
  payment_reference?: string | null;
  settled_by?: string | null;
  created_at: string;
}`,
`export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  financial_year: string;
  sequence_number: number;
  stay_id: string;
  group_booking_id?: string | null;
  customer_name: string;
  customer_mobile: string;
  customer_gstin?: string | null;
  company_name?: string | null;
  document_title?: string | null;
  registration_type?: string | null;
  hotel_name?: string | null;
  hotel_address?: string | null;
  hotel_phones?: string | null;
  hotel_email?: string | null;
  hotel_gstin?: string | null;
  checkout_time?: string | null;
  disclaimer?: string | null;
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
  advance_paise: number;
  guest_charges_paise: number;
  cancellation_charges_paise: number;
  round_off_paise?: number;
  total_receipt_paise: number;
  total_in_words: string;
  payment_mode: string;
  payment_reference?: string | null;
  settled_by?: string | null;
  reprint_count?: number;
  created_at: string;
}`
);

// 9. Fix hold_pending_requests check around line 1023
clientCode = clientCode.replace(
`    const holdSetting = this.getSetting("hold_pending_requests");
    const isHoldEnabled = holdSetting === "true" || holdSetting === true;
    if (isHoldEnabled) {
      const holdHours = Number(this.getSetting("pending_hold_hours")) || 2;`,
`    const holdSetting = this.getSetting("hold_pending_requests");
    const isHoldEnabled = holdSetting?.value === "true";
    if (isHoldEnabled) {
      const holdHours = Number(this.getSetting("pending_hold_hours")?.value) || 2;`
);

// 10. Update reset() method to avoid TS2740
clientCode = clientCode.replace(
`  reset() {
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
      idempotencyRecords: {}
    };
    this.orderSequence = 0;
    this.invoiceSequence = 0;
  }`,
`  reset() {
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
      calendarAlerts: []
    };
    this.orderSequence = 0;
    this.invoiceSequence = 0;
  }`
);

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Applied initial record & import patches.');
