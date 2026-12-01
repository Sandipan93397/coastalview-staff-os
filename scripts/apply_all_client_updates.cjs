const fs = require('fs');

let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Ensure all shared imports
const sharedImportTarget = `import {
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
  OnlineBookingStatus,
  OnlineBookingSource,
  OnlineBookingPaymentStatus,
  BookingGuestRole,
  BookingGuestIdStatus,
  BookingGuestDTO,
  BookingIdDocumentDTO,
  OnlineBookingRequestDTO,
  PreArrivalSubmitPayload
} from "@coastal-view/shared";`;

const sharedImportReplacement = `import {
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
  OnlineBookingStatus,
  OnlineBookingSource,
  OnlineBookingPaymentStatus,
  BookingGuestRole,
  BookingGuestIdStatus,
  BookingGuestDTO,
  BookingIdDocumentDTO,
  OnlineBookingRequestDTO,
  PreArrivalSubmitPayload,
  GstRegistrationType,
  PricingMode,
  RoundingPolicy,
  GstTaxCategory,
  AccommodationSlabRule,
  GstEngineConfig,
  TaxLineInput,
  computeGstTaxes,
  getShortFinancialYear,
  RoomBlockDTO,
  CreateRoomBlockPayload,
  RoomBlockReason,
  CalendarAlertType,
  CalendarAlertSeverity,
  CalendarAlertStatus,
  CalendarAlertDTO,
  CalendarBarStatus,
  TapeChartBookingBarDTO,
  TapeChartRoomDTO,
  MonthDaySummaryDTO,
  CalendarDataResponseDTO,
  ConfirmWebsiteBookingPayload,
  CancelWebsiteBookingPayload,
  MoveBookingPayload
} from "@coastal-view/shared";`;

if (code.includes(sharedImportTarget)) {
  code = code.replace(sharedImportTarget, sharedImportReplacement);
  console.log("Updated shared imports");
} else {
  console.log("sharedImportTarget not found directly, checking partial");
  const idxStart = code.indexOf('import {');
  const idxEnd = code.indexOf('} from "@coastal-view/shared";');
  if (idxStart !== -1 && idxEnd !== -1) {
    code = code.slice(0, idxStart) + sharedImportReplacement + code.slice(idxEnd + '} from "@coastal-view/shared";'.length);
    console.log("Replaced shared imports via range");
  }
}

// 2. Add extra record interfaces if missing
const extraInterfaces = `
export interface SettingHistoryRecord {
  id: string;
  key: string;
  old_value: string;
  new_value: string;
  category: string;
  changed_by: string;
  changed_by_name: string;
  reason?: string | null;
  is_revertible: boolean;
  created_at: string;
}

export interface ServiceExtraItemRecord {
  id: string;
  name: string;
  category: string;
  price_paise: number;
  tax_category_id: string;
  is_active: boolean;
  sac_code?: string;
  created_at: string;
  updated_at: string;
}

export interface RoomBlockRecord {
  id: string;
  room_id: string;
  check_in_date: string;
  check_out_date: string;
  reason: RoomBlockReason;
  note?: string | null;
  created_by: string;
  created_by_name?: string | null;
  created_at: string;
}

export interface CalendarAlertRecord {
  id: string;
  alert_type: CalendarAlertType;
  severity: CalendarAlertSeverity;
  start_date: string;
  end_date: string;
  room_id?: string | null;
  room_number?: string | null;
  booking_reference?: string | null;
  reservation_id?: string | null;
  online_booking_id?: string | null;
  title: string;
  message: string;
  action_label?: string | null;
  action_url?: string | null;
  status: CalendarAlertStatus;
  snoozed_until?: string | null;
  acknowledged_by?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RestaurantTableRecord {
  id: string;
  table_number: string;
  capacity: number;
  status: "available" | "occupied" | "reserved" | "cleaning";
  current_order_id?: string | null;
  current_guest_name?: string | null;
  occupied_at?: string | null;
}

export interface StaffShiftRecord {
  id: string;
  staff_id: string;
  staff_name: string;
  role: string;
  on_duty: boolean;
  shift_start?: string | null;
  shift_end?: string | null;
  updated_at: string;
}

export interface HousekeepingTaskRecord {
  id: string;
  room_id: string;
  room_number: string;
  type: "daily_clean" | "checkout_clean" | "deep_clean" | "maintenance_prep";
  priority: "low" | "medium" | "high" | "urgent";
  status: "pending" | "in_progress" | "completed" | "delayed";
  assigned_staff_id?: string | null;
  assigned_staff_name?: string | null;
  inspection_status: "pending" | "approved" | "reclean_needed";
  inspection_notes?: string | null;
  inspected_by_id?: string | null;
  inspected_by_name?: string | null;
  inspected_at?: string | null;
  checklist: Array<{ task: string; completed: boolean }>;
  created_at: string;
  updated_at: string;
}

export interface EmailLogRecord {
  id: string;
  related_id: string;
  type: string;
  recipient_email: string;
  recipient_name: string;
  subject: string;
  status: "queued" | "sent" | "delivered" | "failed" | "skipped";
  error?: string | null;
  provider_message_id?: string | null;
  created_at: string;
}
`;

// Replace AlarmRecord definition
const oldAlarmRecord = `export interface AlarmRecord {
  id: string;
  title: string;
  description: string;
  category: "order" | "housekeeping" | "front_desk" | "emergency";
  urgency: "low" | "medium" | "high" | "critical";
  target_roles: string[];
  room_number?: string | null;
  status: "active" | "claimed" | "resolved" | "cancelled";
  claimed_by?: string | null;
  claimed_by_name?: string | null;
  claimed_at?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  escalation_level: number;
  created_at: string;
  updated_at: string;
}`;

const newAlarmRecord = `export interface AlarmRecord {
  id: string;
  title: string;
  description: string;
  category: "order" | "housekeeping" | "front_desk" | "emergency" | "name_mismatch" | string;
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
  claimed_by?: string | null;
  claimed_by_name?: string | null;
  claimed_at?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  escalation_level: number;
  created_at: string;
  updated_at: string;
}`;

if (code.includes(oldAlarmRecord)) {
  code = code.replace(oldAlarmRecord, newAlarmRecord);
  console.log("Updated AlarmRecord");
}

// Replace SystemSettingRecord definition
const oldSettingRecord = `export interface SystemSettingRecord {
  key: string;
  value: string;
  description?: string | null;
  updated_by?: string | null;
  updated_at: string;
}`;

const newSettingRecord = `export interface SystemSettingRecord {
  key: string;
  value: string;
  category?: string;
  description?: string | null;
  updated_by?: string | null;
  updated_by_name?: string | null;
  updated_at: string;
}`;

if (code.includes(oldSettingRecord)) {
  code = code.replace(oldSettingRecord, newSettingRecord);
  console.log("Updated SystemSettingRecord");
}

// Replace ReservationRecord definition
const oldResRecord = `export interface ReservationRecord {
  id: string;
  guest_id: string;
  status: "held" | "confirmed" | "checked_in" | "checked_out" | "cancelled" | "pending_confirmation";
  booked_by?: string | null;
  source?: "reception" | "website" | "direct";
  external_reference?: string | null;
  booking_reference?: string | null;
  special_requests?: string | null;
  idempotency_key?: string | null;
  created_at: string;
  updated_at: string;
}`;

const newResRecord = `export interface ReservationRecord {
  id: string;
  guest_id: string;
  status: "held" | "confirmed" | "checked_in" | "checked_out" | "cancelled" | "pending" | "pending_confirmation" | "rejected" | "expired" | "no_show";
  booked_by?: string | null;
  source?: "reception" | "website" | "direct" | "phone" | "corporate";
  external_reference?: string | null;
  booking_reference?: string | null;
  special_requests?: string | null;
  idempotency_key?: string | null;
  cancel_reason?: string | null;
  cancellation_fee_paise?: number;
  refund_status?: "pending_approval" | "approved" | "rejected" | "none";
  is_test?: boolean;
  room_change_log?: any[];
  created_at: string;
  updated_at: string;
}`;

if (code.includes(oldResRecord)) {
  code = code.replace(oldResRecord, newResRecord);
  console.log("Updated ReservationRecord");
}

// Append extraInterfaces before DatabaseState
if (!code.includes("export interface RoomBlockRecord")) {
  const dbStateIdx = code.indexOf("export interface DatabaseState {");
  if (dbStateIdx !== -1) {
    code = code.slice(0, dbStateIdx) + extraInterfaces + "\n" + code.slice(dbStateIdx);
    console.log("Inserted extra interfaces before DatabaseState");
  }
}

// Update DatabaseState
const dbStateTarget = `  bookingStatusHistory: BookingStatusHistoryRecord[];
  bookingGuests: BookingGuestRecord[];
  bookingIdDocuments: BookingIdDocumentRecord[];
  preArrivalLinks: PreArrivalLinkRecord[];
  bookingMessages: BookingMessageRecord[];
  idempotencyRecords: Record<string, any>;
}`;

const dbStateRepl = `  bookingStatusHistory: BookingStatusHistoryRecord[];
  bookingGuests: BookingGuestRecord[];
  bookingIdDocuments: BookingIdDocumentRecord[];
  preArrivalLinks: PreArrivalLinkRecord[];
  bookingMessages: BookingMessageRecord[];
  idempotencyRecords: Record<string, any>;
  roomBlocks: RoomBlockRecord[];
  calendarAlerts: CalendarAlertRecord[];
  restaurantTables: RestaurantTableRecord[];
  staffShifts: StaffShiftRecord[];
  housekeepingTasks: HousekeepingTaskRecord[];
  serviceCatalogue: ServiceExtraItemRecord[];
  settingHistory: SettingHistoryRecord[];
  emailLogs: EmailLogRecord[];
  taxCategories: GstTaxCategory[];
  accommodationSlabs: AccommodationSlabRule[];
}`;

if (code.includes(dbStateTarget)) {
  code = code.replace(dbStateTarget, dbStateRepl);
  console.log("Updated DatabaseState");
}

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log("Saved updated client.ts step 1");
