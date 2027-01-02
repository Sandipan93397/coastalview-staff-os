
export type ReminderScheduleCallback = (stayId: string) => void;
export type ReminderCancelCallback = (stayId: string, reason: string) => void;
export type RoomDirtyDispatchCallback = (task: any, room: any, dbInstance: any) => void;

let reminderScheduleHook: ReminderScheduleCallback | null = null;
let reminderCancelHook: ReminderCancelCallback | null = null;
let roomDirtyDispatchHook: RoomDirtyDispatchCallback | null = null;

export function setReminderScheduleHook(cb: ReminderScheduleCallback) {
  reminderScheduleHook = cb;
}
export function setReminderCancelHook(cb: ReminderCancelCallback) {
  reminderCancelHook = cb;
}
export function setRoomDirtyDispatchHook(cb: RoomDirtyDispatchCallback) {
  roomDirtyDispatchHook = cb;
}


import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { config } from "../config/env.js";
import { signInvoiceShareToken } from "../modules/printing/invoice-share-token.js";
import { formatIstDateCompact, formatIstDateIso } from "../utils/ist.js";
import {
  RoleName,
  RoomStatus,
  CheckinRoomAllocation,
  calculateAgeFromDob,
  TaxTreatment,
  TaxTreatmentRuleSettings,
  DEFAULT_TAX_TREATMENT_SETTINGS,
  formatGapFreeDocNumber,
  getIndianFyShort,
  OrderDTO,
  CreateOrderPayload,
  CreateAlarmPayload,
  AlarmCategory,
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
  MoveBookingPayload,
  RoomAvailabilityCheckResult,
  HourlyStaySettingsDTO,
  HourlyStayReportDTO,
  GstRateMode,
  isWithoutGstInvoice,
  isWithoutGstMode,
  normalizeGstRateMode,
  parseGstOverridePercent,
  splitGstAmount,
  SplitPaymentBreakdown,
  validateSplitPayment,
  formatPaymentModeDisplay,
  hasSplitPaymentAmounts,
  formatTableLabel,
  DEFAULT_GOOGLE_REVIEW_URL
} from "@coastal-view/shared";
import type {
  InventoryCategoryRecord,
  InventoryItemRecord,
  UnitConversionRecord,
  RecipeRecord,
  RecipeVersionRecord,
  RecipeLineRecord,
  StockBatchRecord,
  StockLedgerRecord,
  StockReservationRecord,
  SupplierRecord,
  PurchaseReceiptRecord,
  PurchaseLineRecord,
  SupplierPaymentRecord,
  StockCountRecord,
  StockCountLineRecord,
  WastageRecord,
  InventoryAlertRecord,
  IngredientPriceHistoryRecord,
  InventorySettingsRecord
} from "../modules/inventory/inventory.types.js";

export interface InvoiceRecord {
  [key: string]: any;
  id?: string;
  invoice_number: string;
  financial_year: string;
  sequence_number: number;
  stay_id: string;
  group_booking_id?: string | null;
  customer_name: string;
  customer_mobile: string;
  customer_gstin?: string | null;
  customer_email?: string | null;
  no_of_pax: string;
  total_rooms: string;
  invoice_date: string;
  check_in_date: string;
  check_out_date: string;
  nights: number;
  items?: InvoiceItemDTO[];
  subtotal_paise?: number;
  discount_paise?: number;
  cgst_paise?: number;
  sgst_paise?: number;
  igst_paise?: number;
  tax_paise?: number;
  total_paise?: number;
  round_off_paise?: number;
  amount_in_words?: string;
  payment_mode?: string;
  payment_status?: "paid" | "partially_paid" | "pending";
  paid_amount_paise?: number;
  qr_code_data?: string;
  hsn_summary?: any;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface SettlementBillRecord {
  id: string;
  bill_number: string;
  order_id: string;
  order_number: string;
  kot_numbers: string[];
  target_type: "table" | "room" | "takeaway" | string;
  table_number?: string | null;
  room_number?: string | null;
  guest_name?: string | null;
  items: Array<{
    itemName: string;
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
    taxPercent?: number;
  }>;
  subtotal_paise: number;
  tax_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  discount_paise: number;
  discount_reason?: string | null;
  total_paise: number;
  payment_mode: string;
  payment_status: string;
  split_payment?: SplitPaymentBreakdown | null;
  settled_by?: string | null;
  settled_by_name?: string | null;
  settled_at: string;
  created_at: string;
}

export interface ReportsOtpChallengeRecord {
  id: string;
  session_id: string;
  requested_by_user_id: string;
  channel: string;
  destination_masked: string;
  code_hash: string;
  salt: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  resend_available_at: string;
  consumed_at?: string | null;
  invalidated_at?: string | null;
  created_at: string;
}

export interface ReportsUnlockSessionRecord {
  id: string;
  session_id: string;
  user_id: string;
  unlocked_by_challenge_id: string;
  unlocked_until: string;
  created_at: string;
}

export interface CheckoutInvoiceRecord {
  id: string;
  invoice_id: string;
  invoice_number: string;
  invoice_date: string;
  iso_date: string;
  stay_id?: string | null;
  group_booking_id?: string | null;
  checkout_type: "individual" | "group" | string;
  stay_type: string;
  room_number: string;
  total_rooms: string;
  guest_name: string;
  customer_mobile: string;
  customer_gstin?: string | null;
  check_in_date: string;
  check_out_date: string;
  nights: number;
  subtotal_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_tax_paise: number;
  advance_paise: number;
  total_receipt_paise: number;
  payment_mode: string;
  payment_status: string;
  split_payment?: SplitPaymentBreakdown | null;
  settled_by?: string | null;
  settled_by_name?: string | null;
  created_at: string;
}

export interface RoleRecord {
  [key: string]: any;
  id: string;
  name: string;
  description?: string | null;
  created_at: string;
}

export interface PermissionRecord {
  [key: string]: any;
  id: string;
  code: string;
  description?: string | null;
}

export interface RolePermissionRecord {
  [key: string]: any;
  role_id: string;
  permission_id: string;
}

export interface UserRecoveryCodeRecord {
  id: string;
  code_hash: string;
  used_at?: string | null;
}

export interface UserRecord {
  [key: string]: any;
  id: string;
  username: string; // unique lowercase
  email: string;
  mobile?: string | null;
  full_name: string;
  role_id: string;
  additional_roles?: string[];
  lead_cook?: boolean;
  password_hash: string;
  password_history?: string[];
  pin_hash?: string | null;
  must_change_password?: boolean;
  temp_password_expires_at?: string | null;
  require_2fa_setup?: boolean;
  totp_secret?: string | null;
  totp_enabled: boolean;
  totp_recovery_codes?: UserRecoveryCodeRecord[];
  is_demo?: boolean;
  is_active: boolean;
  locked_until?: string | null;
  last_login_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeviceRecord {
  [key: string]: any;
  id: string; // dev_xxxx
  name: string; // e.g. "Kitchen Tablet 1"
  device_token_hash: string;
  registered_by: string;
  allowed_roles: RoleName[];
  is_revoked: boolean;
  last_seen_at: string;
  created_at: string;
}

export interface UserSessionRecord {
  [key: string]: any;
  id: string;
  user_id: string;
  token_hash: string;
  device_id?: string | null;
  device_key?: string | null;
  login_type?: "password" | "pin";
  user_agent?: string | null;
  ip_address?: string | null;
  is_revoked?: boolean;
  expires_at: string;
  idle_expires_at?: string;
  absolute_expires_at?: string;
  created_at: string;
  last_active_at?: string;
  last_activity_at?: string;
}

export interface LoginAttemptRecord {
  [key: string]: any;
  id: string;
  email: string;
  ip_address?: string | null;
  success: boolean;
  failure_reason?: string | null;
  attempted_at: string;
}

export interface AuditLogRecord {
  [key: string]: any;
  id: string;
  user_id?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  before_state?: string | null;
  after_state?: string | null;
  reason?: string | null;
  ip_address?: string | null;
  created_at: string;
}

export interface SystemSettingRecord {
  [key: string]: any;
  key: string;
  value: string;
  category?: string;
  description?: string | null;
  updated_by?: string | null;
  updated_by_name?: string | null;
  updated_at: string;
}

export interface RoomTypeRecord {
  [key: string]: any;
  id: string;
  name: string;
  base_rate_paise: number;
  base_occupancy: number;
  max_occupancy: number;
  extra_bed_rate_paise: number;
}

export interface RoomRecord {
  [key: string]: any;
  id: string;
  room_number: string;
  floor: number;
  room_type_id: string;
  status: RoomStatus;
  custom_rate_paise?: number | null;
  created_at: string;
  updated_at: string;
}

export interface RoomStatusHistoryRecord {
  [key: string]: any;
  id: string;
  room_id: string;
  from_status: RoomStatus;
  to_status: RoomStatus;
  changed_by?: string | null;
  reason?: string | null;
  created_at: string;
}

export interface TaxRateRecord {
  [key: string]: any;
  id: string;
  category: string;
  slab_min_paise: number;
  slab_max_paise: number;
  rate_percent: number;
  effective_from: string;
  effective_to?: string | null;
  notes: string;
}

export interface GuestRecord {
  [key: string]: any;
  id: string;
  full_name: string;
  mobile: string;
  email?: string | null;
  dob?: string | null;
  age?: number | string | null;
  gender?: string | null;
  nationality?: string | null;
  id_type?: string | null;
  id_number_encrypted?: string | null;
  id_number_masked?: string | null;
  id_photo_cropped_url?: string | null;
  id_photo_original_url?: string | null;
  is_under_18?: boolean;
  linked_adult_guest_name?: string | null;
  visits_count: number;
  created_at: string;
}

export interface GroupBookingRecord {
  [key: string]: any;
  id: string;
  lead_guest_id: string;
  advance_paid_paise: number;
  payment_mode: string;
  created_at: string;
}

export interface StayRecord {
  [key: string]: any;
  id: string;
  room_id: string;
  room_number: string;
  stay_type?: "overnight" | "hourly";
  billing_unit?: "night" | "hour";
  hours_booked?: number | null;
  expected_check_in_at?: string;
  expected_check_out_at?: string;
  actual_check_out_at?: string | null;
  price_mode?: "rate_plan" | "manual";
  price_set_by?: string | null;
  price_reason?: string | null;
  gst_mode?: "inclusive" | "exclusive";
  rate_paise?: number;
  discount_type?: "none" | "flat" | "percent" | "manager_courtesy" | null;
  discount_value?: number;
  status: "active" | "checked_out";
  check_in_date: string;
  check_out_date: string;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface StayPriceHistoryRecord {
  id: string;
  stay_id: string;
  old_amount_paise: number;
  new_amount_paise: number;
  changed_by: string;
  reason: string;
  created_at: string;
}

export interface HourlyExtensionRecord {
  id: string;
  stay_id: string;
  extra_hours: number;
  extra_minutes: number;
  price_paise: number;
  gst_mode: "inclusive" | "exclusive";
  previous_check_out_at: string;
  new_check_out_at: string;
  created_by: string;
  reason?: string | null;
  created_at: string;
}

export interface StayOccupantRecord {
  [key: string]: any;
  id: string;
  stay_id: string;
  guest_id: string;
  role: string;
  dob?: string | null;
  is_under_18?: boolean;
  linked_adult_guest_name?: string | null;
}

export interface ComplianceTaskRecord {
  [key: string]: any;
  id: string;
  type: string;
  stay_id: string;
  guest_id: string;
  guest_name: string;
  status: "pending" | "completed";
  notes?: string | null;
  created_at: string;
}

export interface ReservationRecord {
  [key: string]: any;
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
}

export interface ExternalPaymentRecord {
  [key: string]: any;
  id: string;
  reservation_id?: string | null;
  booking_reference?: string | null;
  gateway_reference: string;
  amount_paise: number;
  payment_mode: string;
  verified: boolean;
  raw_payload?: string | null;
  created_at: string;
}

export interface ReservationRoomRecord {
  [key: string]: any;
  id: string;
  reservation_id: string;
  room_id: string;
  check_in_date: string;
  check_out_date: string;
  rate_per_night_paise: number;
  gst_rate_percent: number;
  gst_rate_mode?: GstRateMode;
  gst_override_percent?: number | null;
  status: "held" | "confirmed" | "checked_in" | "checked_out" | "cancelled";
  created_at: string;
}

// Stage 3 Models
export interface MenuCategoryRecord {
  [key: string]: any;
  id: string;
  name: string;
  display_order: number;
}

export interface OrderStatusHistoryRecord {
  id: string;
  order_id: string;
  from_status: string;
  to_status: string;
  changed_by?: string;
  reason?: string;
  created_at: string;
  [key: string]: any;
}

export interface KotRecord {
  id: string;
  order_id: string;
  kot_number: string;
  status: string;
  target_type?: string;
  room_number?: string | null;
  table_number?: string | null;
  items?: any[];
  created_at: string;
  updated_at?: string;
  [key: string]: any;
}

export interface MenuItemRecord {
  [key: string]: any;
  id: string;
  code?: string;
  category_id: string;
  name: string;
  name_hi?: string;
  diet?: "V" | "E" | "N";
  is_veg: boolean;
  price_paise: number;
  tax_percent: number;
  tax_category_id?: string;
  tax_treatment?: TaxTreatment | null;
  mrp_paise?: number | null;
  exempt_reason?: string | null;
  is_sold_out: boolean;
  prep_time_minutes: number;
  station?: "kitchen" | "bar";
  note?: string;
  photo_key?: string;
  photo_url?: string;
  sort_order?: number;
  is_active?: boolean;
  show_in_pos?: boolean;
  show_in_portal?: boolean;
  by_weight?: boolean;
  needs_confirm?: boolean;
  confirm_reason?: string;
  spice_level?: number;
  allergens?: string[];
  available_days?: string[];
  available_times?: { start: string; end: string } | null;
  is_deleted?: boolean;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface MenuVariantRecord {
  id: string;
  item_id: string;
  code: string;
  name: string;
  price_paise: number;
  diet?: "V" | "E" | "N";
  is_active: boolean;
  sort_order: number;
  updated_at?: string;
  [key: string]: any;
}

export interface MenuItemOptionRecord {
  id: string;
  item_id: string;
  code: string;
  name: string;
  extra_price_paise: number;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface MenuModifierRecord {
  id: string;
  item_id?: string;
  name: string;
  price_paise: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface MenuPriceHistoryRecord {
  id: string;
  batch_id: string;
  item_id: string;
  variant_id?: string | null;
  item_name: string;
  variant_name?: string | null;
  old_price_paise: number;
  new_price_paise: number;
  changed_by_user_id: string;
  changed_by_name: string;
  reason?: string;
  created_at: string;
  [key: string]: any;
}

export interface ScheduledPriceChangeRecord {
  id: string;
  batch_id: string;
  item_id: string;
  variant_id?: string | null;
  item_name: string;
  variant_name?: string | null;
  old_price_paise: number;
  new_price_paise: number;
  reason: string;
  effective_at: string;
  status: "pending" | "applied" | "cancelled";
  created_by_user_id: string;
  created_by_name: string;
  created_at: string;
  [key: string]: any;
}

export interface MenuNoticeRecord {
  id: string;
  key: string;
  title: string;
  text: string;
  enabled: boolean;
  sort_order: number;
  notes?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export interface OrderItemRecord {
  [key: string]: any;
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  quantity: number;
  unit_price_paise: number;
  total_paise: number;
  tax_percent?: number;
  modifiers?: any[];
  notes?: string;
  is_cancelled?: boolean;
  cancelled_reason?: string | null;
  created_at: string;
}

export interface OrderRecord {
  [key: string]: any;
  id: string;
  order_number: string;
  stay_id?: string | null;
  room_id?: string | null;
  room_number?: string | null;
  table_number?: string | null;
  target_type: "room" | "takeaway" | "table";
  status: any;
  payment_status: "pending" | "paid" | "charged_to_room" | "waived" | "paid_cash" | "paid_upi";
  payment_mode?: string | null;
  special_instructions?: string | null;
  total_paise: number;
  subtotal_paise?: number;
  tax_paise?: number;
  source?: "waiter" | "reception" | "guest_portal" | string;
  guest_name?: string;
  approval_status?: "pending" | "approved" | "declined";
  approved_by?: string | null;
  approved_at?: string | null;
  ready_at?: string | null;
  delivered_at?: string | null;
  notes?: string | null;
  verification_status?: string | null;
  guest_session_id?: string | null;
  tracking_id?: string | null;
  payment_choice?: any;
  high_value_flag?: boolean;
  fraud_flags?: string[];
  rejection_reason?: string | null;
  is_unoccupied_room_request?: boolean;
  typed_name?: string | null;
  expires_at?: string | null;
  destination_type?: string;
  placed_by?: string | null;
  placed_by_role?: string | null;
  placed_by_name?: string | null;
  call_confirmed_by?: string | null;
  call_confirmed_at?: string | null;
  created_by?: string;
  created_at: string;
  updated_at: string;
}

// Stage 5 Models
export interface GuestPortalTokenRecord {
  [key: string]: any;
  id: string;
  stay_id: string;
  token: string;
  token_hash?: string;
  status?: string;
  verification_status?: string;
  id_verified_at?: string;
  revoked_at?: string;
  expires_at: string;
  created_at: string;
  last_accessed_at?: string | null;
}

export interface PortalServiceRequestRecord {
  [key: string]: any;
  id: string;
  stay_id: string;
  room_number: string;
  request_type: "water" | "cleaning" | "linen" | "luggage" | "other";
  notes?: string | null;
  status: "pending" | "acknowledged" | "completed";
  created_at: string;
}

export interface FolioChargeRecord {
  [key: string]: any;
  id: string;
  stay_id: string;
  order_id?: string | null;
  description: string;
  category: "Food" | "Beverage" | "Service";
  quantity: number;
  unit_rate_paise: number;
  tax_percent: number;
  total_paise: number;
  created_at: string;
}

// Stage 4 Models
export interface AlarmRecord {
  [key: string]: any;
  id: string;
  title: string;
  description: string;
  category: AlarmCategory;
  urgency: "low" | "medium" | "high" | "critical";
  target_roles: string[];
  room_number?: string | null;
  table_number?: string | null;
  target_type?: string | null;
  placed_by?: string | null;
  triggered_by?: string | null;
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
  offered_to_user_id?: string | null;
  offer_id?: string | null;
  expires_at?: string | null;
  idempotency_key?: string | null;
  seen_by?: string[];
  seen_at?: string | null;
  snooze_until?: string | null;
  snooze_until_by_user?: Record<string, string>;
  decision_reason?: string | null;
  job_state_at_trigger?: string | null;
  also_alerted_names?: string[];
  is_own_order?: boolean;
  silent_only?: boolean;
  is_test?: boolean;
  created_at: string;
  updated_at: string;
}

export interface StaffStatusRecord {
  user_id: string;
  on_duty: boolean;
  status: "OFF_DUTY" | "AVAILABLE" | "BUSY" | "ON_BREAK";
  manual_flag: boolean;
  since: string;
  set_by: string;
  break_expires_at?: string | null;
  last_heartbeat_at?: string | null;
  android_ready: boolean;
  readiness_issues: string[];
  last_job_finished_at?: string | null;
  last_assigned_at?: string | null;
  updated_at: string;
}

export interface StaffLoadRecord {
  user_id: string;
  role: string;
  current_load: number;
  capacity: number;
  is_carrying_order: boolean;
  active_job_count: number;
  updated_at: string;
}

export interface WorkQueueRecord {
  id: string;
  job_type: string;
  target_role: string;
  subject_type: string;
  subject_id: string;
  weight: number;
  priority: "emergency" | "priority" | "high" | "normal";
  priority_rank: number;
  preferred_user_id?: string | null;
  status: "queued" | "offered" | "assigned" | "completed" | "cancelled";
  escalation_level: number;
  current_step: number;
  ring_all_triggered?: boolean;
  voice_fallback_triggered?: boolean;
  metadata?: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface JobOfferRecord {
  id: string;
  job_id: string;
  step: number;
  user_id: string;
  alarm_id: string;
  status: "offered" | "accepted" | "rejected" | "expired" | "cancelled";
  reason?: string | null;
  offered_at: string;
  expires_at: string;
  responded_at?: string | null;
  taken_by_user_id?: string | null;
  taken_by_name?: string | null;
  taken_at?: string | null;
  cancel_reason?: string | null;
  time_to_accept_ms?: number | null;
  also_alerted_names?: string[];
  is_own_order?: boolean;
  silent_only?: boolean;
}

export interface JobAssignmentRecord {
  id: string;
  job_id: string;
  job_type: string;
  subject_type: string;
  subject_id: string;
  user_id: string;
  weight: number;
  status: "active" | "finished" | "reassigned" | "released";
  accepted_at: string;
  finished_at?: string | null;
  reassigned_reason?: string | null;
  title?: string | null;
  room_number?: string | null;
  table_number?: string | null;
}

export interface AlarmDeliveryRecord {
  id: string;
  alarm_id: string;
  offer_id: string;
  user_id: string;
  device_id?: string | null;
  channel: "fcm" | "sse";
  delivered_at: string;
  cancelled_at?: string | null;
}

export interface AlarmEventRecord {
  [key: string]: any;
  id: string;
  alarm_id: string;
  event_type: "triggered" | "claimed" | "escalated" | "resolved" | "silenced" | "seen";
  actor_id?: string | null;
  payload: Record<string, any>;
  created_at: string;
}

// Online Bookings Records
export interface OnlineBookingRequestRecord {
  [key: string]: any;
  id: string;
  reference: string;
  external_reference?: string | null;
  source: OnlineBookingSource;
  status: OnlineBookingStatus;
  guest_name: string;
  guest_mobile: string;
  guest_email?: string | null;
  check_in_date: string;
  check_out_date: string;
  requested_room_type_id: string;
  room_type_id?: string;
  assigned_room_id?: string | null;
  suggested_room_id?: string | null;
  assigned_reservation_id?: string | null;
  adults: number;
  children: number;
  special_requests?: string | null;
  quoted_base_rate_paise: number;
  quoted_gst_percent: number;
  quoted_total_paise: number;
  advance_paid_paise: number;
  payment_status: OnlineBookingPaymentStatus;
  payment_reference?: string | null;
  cancellation_policy_snapshot?: string | null;
  rejection_reason?: string | null;
  handled_by_user_id?: string | null;
  handled_by?: string | null;
  is_test?: boolean;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface BookingStatusHistoryRecord {
  [key: string]: any;
  id: string;
  booking_request_id: string;
  from_status: OnlineBookingStatus;
  to_status: OnlineBookingStatus;
  changed_by: string;
  reason?: string | null;
  created_at: string;
}

export interface BookingGuestRecord {
  [key: string]: any;
  id: string;
  booking_request_id: string;
  role: BookingGuestRole;
  name: string;
  date_of_birth?: string | null;
  age?: number | null;
  gender?: string | null;
  nationality: string;
  passport_number?: string | null;
  visa_number?: string | null;
  visa_expiry_date?: string | null;
  id_status: BookingGuestIdStatus;
  created_at: string;
}

export interface BookingIdDocumentRecord {
  [key: string]: any;
  id: string;
  booking_guest_id: string;
  id_type: string;
  id_number_masked: string;
  id_number_encrypted: string;
  vault_original_key: string;
  vault_cropped_key: string;
  ocr_confidence?: number | null;
  ocr_raw_data?: Record<string, any> | null;
  verified_by?: string | null;
  verified_at?: string | null;
  rejection_reason?: string | null;
  created_at: string;
}

export interface PreArrivalLinkRecord {
  [key: string]: any;
  id: string;
  booking_request_id: string;
  token_hash: string;
  raw_token?: string;
  consent_obtained: boolean;
  consent_timestamp?: string | null;
  expires_at: string;
  used_at?: string | null;
  created_at: string;
}

export interface BookingMessageRecord {
  [key: string]: any;
  id: string;
  booking_request_id: string;
  channel: "email" | "whatsapp" | "sms";
  template_name: string;
  recipient: string;
  payload: Record<string, any>;
  status: "pending" | "sent" | "failed";
  sent_at?: string | null;
  error_message?: string | null;
  created_at: string;
}


export type GuestPortalSessionRecord = GuestPortalTokenRecord;

export interface SettingHistoryRecord {
  [key: string]: any;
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
  [key: string]: any;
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

export interface RoomItemCatalogueRecord {
  [key: string]: any;
  id: string;
  name: string;
  name_hi?: string;
  photo_url?: string;
  limit_per_request?: number;
  is_free: boolean;
  rate_paise: number;
  tax_category_id?: string;
  sac_code?: string;
  gst_percent?: number;
  active: boolean;
  sort_order?: number;
  created_at: string;
  updated_at: string;
}

export interface CheckoutReminderRecord {
  id: string;
  stay_id: string;
  step: number;
  status: string;
  due_at: string;
  channel?: string;
  skip_reason?: string;
  sent_at?: string;
  [key: string]: any;
}

export interface RoomBlockRecord {
  [key: string]: any;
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
  [key: string]: any;
  id: string;
  alert_type?: CalendarAlertType;
  severity?: CalendarAlertSeverity;
  start_date?: string;
  end_date?: string;
  room_id?: string | null;
  room_number?: string | null;
  booking_reference?: string | null;
  reservation_id?: string | null;
  online_booking_id?: string | null;
  title?: string;
  message?: string;
  action_label?: string | null;
  action_url?: string | null;
  status?: CalendarAlertStatus;
  snoozed_until?: string | null;
  acknowledged_by?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RestaurantTableRecord {
  [key: string]: any;
  id: string;
  table_number: string;
  capacity: number;
  status: "free" | "busy" | "bill_requested";
  current_order_id?: string | null;
  current_guest_name?: string | null;
  occupied_at?: string | null;
  updated_at: string;
}

export interface StaffShiftRecord {
  [key: string]: any;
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
  [key: string]: any;
  id: string;
  room_id: string;
  room_number: string;
  type: "daily_clean" | "checkout_clean" | "deep_clean" | "maintenance_prep";
  priority: "low" | "medium" | "high" | "urgent" | "priority";
  status: "pending" | "in_progress" | "completed" | "delayed" | "to_do" | "done";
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
  accepted_by?: string | null;
  accepted_by_name?: string | null;
  inspected_by?: string | null;
  finished_at?: string | null;
}

export interface EmailLogRecord {
  [key: string]: any;
  id: string;
  related_id?: string | null;
  type: string;
  recipient_email?: string;
  recipient_name?: string;
  subject?: string;
  status: "queued" | "sent" | "delivered" | "failed" | "skipped";
  attempts?: number;
  sent_at?: string;
  error?: string | null;
  error_summary?: string;
  provider_message_id?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface DatabaseState {
  [key: string]: any;
  roles: RoleRecord[];
  permissions: PermissionRecord[];
  rolePermissions: RolePermissionRecord[];
  users: UserRecord[];
  userSessions: UserSessionRecord[];
  loginAttempts: LoginAttemptRecord[];
  auditLogs: AuditLogRecord[];
  systemSettings: SystemSettingRecord[];
  roomTypes: RoomTypeRecord[];
  rooms: RoomRecord[];
  roomStatusHistory: RoomStatusHistoryRecord[];
  taxRates: TaxRateRecord[];
  guests: GuestRecord[];
  reservations: ReservationRecord[];
  reservationRooms: ReservationRoomRecord[];
  groupBookings: GroupBookingRecord[];
  companies?: any[];
  groupRooms?: any[];
  groupGuests?: any[];
  groupPaymentSchedule?: any[];
  groupFolioRules?: any[];
  groupStatusHistory?: any[];
  groupDocuments?: any[];
  setMenus?: any[];
  setMenuItems?: any[];
  serviceCatalogue?: any[];
  groupMeals?: any[];
  groupMealItems?: any[];
  groupServices?: any[];
  groupTasks?: any[];
  groupMembers?: any[];
  memberDocuments?: any[];
  memberUploadLinks?: any[];
  invoiceSections?: any[];
  stays: StayRecord[];
  stayOccupants: StayOccupantRecord[];
  complianceTasks: ComplianceTaskRecord[];
  menuCategories: MenuCategoryRecord[];
  menuItems: MenuItemRecord[];
  menuVariants: any[];
  menuItemOptions: any[];
  menuModifiers: any[];
  menuPriceHistory: any[];
  scheduledPriceChanges: any[];
  menuNotices: any[];
  orders: OrderRecord[];
  orderItems: OrderItemRecord[];
  folioCharges: FolioChargeRecord[];
  alarms: AlarmRecord[];
  alarmEvents: AlarmEventRecord[];
  guestPortalTokens: GuestPortalTokenRecord[];
  portalServiceRequests: PortalServiceRequestRecord[];
  invoices: InvoiceRecord[];
  externalPayments: ExternalPaymentRecord[];
  idempotencyRecords: Record<string, any>;
  devices: DeviceRecord[];
  onlineBookingRequests: OnlineBookingRequestRecord[];
  bookingStatusHistory: BookingStatusHistoryRecord[];
  bookingGuests: BookingGuestRecord[];
  bookingIdDocuments: BookingIdDocumentRecord[];
  preArrivalLinks: PreArrivalLinkRecord[];
  bookingMessages: BookingMessageRecord[];
  restaurantTables: RestaurantTableRecord[];
  housekeepingTasks: HousekeepingTaskRecord[];
  staffShifts: StaffShiftRecord[];
  settingHistory: SettingHistoryRecord[];
  taxCategories: GstTaxCategory[];
  accommodationSlabs: AccommodationSlabRule[];
  servicesCatalogue: ServiceExtraItemRecord[];
  roomItemCatalogue: RoomItemCatalogueRecord[];
  roomBlocks: RoomBlockRecord[];
  calendarAlerts: CalendarAlertRecord[];
  emailLogs: EmailLogRecord[];
  reportsOtpChallenges?: ReportsOtpChallengeRecord[];
  reportsUnlockSessions?: ReportsUnlockSessionRecord[];
  kots: any[];
  orderStatusHistory: any[];
  whatsappTemplates?: WhatsAppTemplateRecord[];
  whatsappLogs?: WhatsAppMessageLogRecord[];
  whatsappConsents?: WhatsAppConsentRecord[];
  floors?: FloorRecord[];
  staffAttendance?: StaffAttendanceRecord[];
  stayPriceHistory?: StayPriceHistoryRecord[];
  hourlyExtensions?: HourlyExtensionRecord[];
  staffStatuses?: StaffStatusRecord[];
  staffLoads?: StaffLoadRecord[];
  workQueue?: WorkQueueRecord[];
  jobOffers?: JobOfferRecord[];
  jobAssignments?: JobAssignmentRecord[];
  alarmDeliveries?: AlarmDeliveryRecord[];
  staffPushDevices?: any[];
  expenseCategories?: ExpenseCategoryRecord[];
  expenseVendors?: ExpenseVendorRecord[];
  expenses?: ExpenseRecord[];
  tableAssignments?: any[];
  tableReservations?: any[];
  orderEdits?: any[];
  orderIssues?: any[];
  quickMessages?: any[];
  shiftHandoverNotes?: any[];
  tips?: any[];
  waiterFavouriteItems?: any[];
  orderDraftKeys?: any[];
  waiterCashCollections?: any[];
  lostAndFoundItems?: any[];
  linenRequests?: any[];
  inventoryCategories?: InventoryCategoryRecord[];
  inventoryItems?: InventoryItemRecord[];
  unitConversions?: UnitConversionRecord[];
  recipes?: RecipeRecord[];
  recipeVersions?: RecipeVersionRecord[];
  recipeLines?: RecipeLineRecord[];
  stockBatches?: StockBatchRecord[];
  stockLedger?: StockLedgerRecord[];
  stockReservations?: StockReservationRecord[];
  suppliers?: SupplierRecord[];
  purchaseReceipts?: PurchaseReceiptRecord[];
  purchaseLines?: PurchaseLineRecord[];
  supplierPayments?: SupplierPaymentRecord[];
  stockCounts?: StockCountRecord[];
  stockCountLines?: StockCountLineRecord[];
  wastageRecords?: WastageRecord[];
  inventoryAlerts?: InventoryAlertRecord[];
  ingredientPriceHistory?: IngredientPriceHistoryRecord[];
  inventorySettings?: InventorySettingsRecord;
  stayExtensions?: any[];
  scheduledRoomMoves?: any[];
  settlementBills?: SettlementBillRecord[];
  checkoutInvoices?: CheckoutInvoiceRecord[];
  reportExclusions?: ReportExclusionRecord[];
}

export interface ReportExclusionRecord {
  id: string;
  target_kind: "group_booking" | "reservation" | "invoice" | "stay";
  target_id: string;
  booking_reference?: string | null;
  party_name: string;
  invoice_ids: string[];
  stay_ids: string[];
  group_booking_id?: string | null;
  reservation_id?: string | null;
  excluded_amount_paise: number;
  reason: string;
  active: boolean;
  excluded_by_user_id?: string;
  excluded_by_name?: string;
  excluded_at: string;
  restored_by_user_id?: string;
  restored_by_name?: string;
  restored_at?: string;
}

export interface ExpenseCategoryRecord {
  id: string;
  name: string;
  description?: string;
  is_active: boolean;
  created_at: string;
}

export interface ExpenseVendorRecord {
  id: string;
  name: string;
  mobile?: string;
  gstin?: string;
  category?: string;
  created_at: string;
}

export interface ExpenseRecord {
  id: string;
  date: string;
  category_id: string;
  category_name: string;
  vendor_id?: string | null;
  vendor_name: string;
  amount_paise: number;
  gst_paise: number;
  payment_mode: "cash" | "upi" | "card" | "bank_transfer";
  receipt_photo?: string | null;
  description?: string;
  created_by?: string;
  created_at: string;
}

export interface StaffAttendanceRecord {
  id: string;
  staff_id: string;
  staff_name: string;
  role: string;
  date: string;
  punch_in_at: string;
  punch_out_at?: string | null;
  duration_minutes?: number | null;
  source: "self" | "manager";
}

export interface FloorRecord {
  id: string;
  floor_number: number;
  name: string;
  description?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppTemplateRecord {
  id: string;
  key: string;
  name: string;
  category: "welcome" | "booking_confirmation" | "invoice" | "checkout_thanks" | "custom";
  body_en: string;
  body_hi: string;
  variables: string[];
  is_active: boolean;
  updated_at: string;
}

export interface WhatsAppMessageLogRecord {
  id: string;
  recipient_mobile: string;
  recipient_name?: string;
  guest_id?: string;
  template_key: string;
  message_text: string;
  language: "en" | "hi";
  status: "sent" | "delivered" | "read" | "failed" | "blocked_no_consent";
  provider_message_id?: string;
  click_to_chat_url?: string;
  sent_by?: string;
  sent_by_name?: string;
  error?: string;
  created_at: string;
}

export interface WhatsAppConsentRecord {
  id: string;
  mobile: string;
  guest_name: string;
  guest_id?: string;
  opted_in: boolean;
  source: "checkin" | "manual" | "guest_portal" | "opt_out_reply";
  updated_by?: string;
  updated_at: string;
}

export class MemoryDbClient {
  public data: DatabaseState = {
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
    companies: [],
    groupRooms: [],
    groupGuests: [],
    groupPaymentSchedule: [],
    groupFolioRules: [],
    groupStatusHistory: [],
    groupDocuments: [],
    setMenus: [],
    setMenuItems: [],
    serviceCatalogue: [],
    groupMeals: [],
    groupMealItems: [],
    groupServices: [],
    groupTasks: [],
    groupMembers: [],
    memberDocuments: [],
    memberUploadLinks: [],
    invoiceSections: [],
    stays: [],
    stayOccupants: [],
    complianceTasks: [],
    menuCategories: [],
    menuItems: [],
    menuVariants: [],
    menuItemOptions: [],
    menuModifiers: [],
    menuPriceHistory: [],
    scheduledPriceChanges: [],
    menuNotices: [],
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
    housekeepingTasks: [],
    staffShifts: [],
    settingHistory: [],
    taxCategories: [],
    accommodationSlabs: [],
    servicesCatalogue: [],
    roomItemCatalogue: [],
    roomBlocks: [],
    calendarAlerts: [],
    emailLogs: [],
    reportsOtpChallenges: [],
    reportsUnlockSessions: [],
    kots: [],
    orderStatusHistory: [],
    guestPortalSessions: [],
    verificationAttempts: [],
    roomUnverifiedLocks: [],
    stayPriceHistory: [],
    hourlyExtensions: [],
    staffStatuses: [],
    staffLoads: [],
    workQueue: [],
    jobOffers: [],
    jobAssignments: [],
    alarmDeliveries: [],
    staffPushDevices: [],
    tableAssignments: [],
    tableReservations: [],
    orderEdits: [],
    orderIssues: [],
    quickMessages: [],
    shiftHandoverNotes: [],
    tips: [],
    waiterFavouriteItems: [],
    orderDraftKeys: [],
    waiterCashCollections: [],
    lostAndFoundItems: [],
    linenRequests: [],
    inventoryCategories: [],
    inventoryItems: [],
    unitConversions: [],
    recipes: [],
    recipeVersions: [],
    recipeLines: [],
    stockBatches: [],
    stockLedger: [],
    stockReservations: [],
    suppliers: [],
    purchaseReceipts: [],
    purchaseLines: [],
    supplierPayments: [],
    stockCounts: [],
    stockCountLines: [],
    wastageRecords: [],
    inventoryAlerts: [],
    ingredientPriceHistory: [],
    stayExtensions: [],
    scheduledRoomMoves: [],
    settlementBills: [],
    checkoutInvoices: [],
    reportExclusions: []
  };

  public filePath: string | null = null;
  private orderSequence = 0;
  private invoiceSequence = 0;
  private invoiceSequenceByFy = new Map<string, number>();
  private saveHook: (() => void) | null = null;

  public setSaveHook(hook: (() => void) | null) {
    this.saveHook = hook;
  }

  constructor(filePath?: string) {
    if (filePath && filePath !== ":memory:") {
      this.filePath = path.resolve(filePath);
      this.load();
    }
  }

  public load() {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, "utf-8");
        const parsed = JSON.parse(raw);
        this.data = {
          ...this.data,
          ...parsed
        };
      } catch (err) {
        console.warn("Could not load DB state, starting fresh", err);
      }
    }
    this.migrateStaysToTimeWindows();
    this.migrateTaxSlabsTo7000();
    this.reconcileReservationStatuses();
  }

  /**
   * Reconciles group_bookings and group_rooms against stays, reservations, and invoices.
   * Returns true if any record was modified so read paths only save on actual repairs.
   */
  public reconcileGroupBookingStatuses(): boolean {
    const now = new Date().toISOString();
    const resRooms = this.data.reservationRooms || [];
    const reservations = this.data.reservations || [];
    const stays = this.data.stays || [];
    const stayOccupants = this.data.stayOccupants || [];
    const groupBookings = this.data.groupBookings || [];
    const groupRooms = (this.data as any).groupRooms || [];
    const groupMembers = (this.data as any).groupMembers || [];
    const invoices = this.data.invoices || [];
    let changed = false;

    for (const gb of groupBookings as any[]) {
      if (!gb.group_code || ["cancelled", "quotation", "checked_out"].includes(gb.status)) continue;

      const gbRooms = groupRooms.filter((gr: any) => gr.group_booking_id === gb.id && gr.status !== "cancelled");
      if (gbRooms.length === 0) continue;

      const linkedRes = gb.reservation_id
        ? reservations.find(r => r.id === gb.reservation_id)
        : reservations.find(r => r.booking_reference === gb.group_code);
      const hasGroupInvoice = invoices.some(
        (inv: any) => inv.group_booking_id === gb.id && inv.checkout_type === "group"
      );

      const gbStayIds = new Set(gbRooms.map((gr: any) => gr.stay_id).filter(Boolean));
      const matchingGroupStays = (stays as any[]).filter(s => {
        if (gbStayIds.has(s.id) || s.group_booking_id === gb.id) return true;
        if (gb.reservation_id && s.reservation_id === gb.reservation_id) return true;
        if (linkedRes && s.reservation_id === linkedRes.id) return true;
        if (!gb.lead_guest_id) return false;
        const occ = stayOccupants.find(o => o.stay_id === s.id && (o.role === "Lead" || o.role === "lead"))
          || stayOccupants.find(o => o.stay_id === s.id);
        return Boolean(
          occ?.guest_id === gb.lead_guest_id &&
          gbRooms.some((gr: any) => gr.room_id === s.room_id && String(gr.check_in_at || "").slice(0, 10) === s.check_in_date)
        );
      });

      const hasGroupCheckoutEvidence =
        hasGroupInvoice ||
        (linkedRes && linkedRes.status === "checked_out");

      for (const gr of gbRooms as any[]) {
        if (gr.status === "checked_out") continue;

        const roomStays = matchingGroupStays.filter(
          (s: any) => (gr.stay_id && s.id === gr.stay_id) || s.room_id === gr.room_id
        );
        const hasActiveRoomStay = roomStays.some((s: any) => s.status === "active");
        if (hasActiveRoomStay && !hasGroupInvoice) continue;

        const roomStayCheckedOut = roomStays.some((s: any) => s.status === "checked_out");
        const rrCheckedOut = Boolean(
          linkedRes &&
          resRooms.some(rr => rr.reservation_id === linkedRes.id && rr.room_id === gr.room_id && rr.status === "checked_out")
        );
        const roomInvoiceIssued = invoices.some(
          (inv: any) => inv.group_booking_id === gb.id && inv.room_number && String(inv.room_number) === String(gr.room_number)
        );
        // Also catch historical room stays checked out without stay.group_booking_id/reservation_id link
        const unlinkedCheckedOutStay = (stays as any[]).some(
          s =>
            s.room_id === gr.room_id &&
            s.status === "checked_out" &&
            s.check_in_date === String(gr.check_in_at || gb.check_in_at || "").slice(0, 10) &&
            !(stays as any[]).some(act => act.room_id === gr.room_id && act.status === "active" && act.check_in_date === s.check_in_date)
        );

        if (
          hasGroupCheckoutEvidence ||
          roomStayCheckedOut ||
          rrCheckedOut ||
          roomInvoiceIssued ||
          ((gb.status === "checked_in" || gb.status === "partly_checked_in") && unlinkedCheckedOutStay)
        ) {
          gr.status = "checked_out";
          changed = true;
          for (const m of groupMembers as any[]) {
            if (
              m.group_booking_id === gb.id &&
              (m.room_id === gr.room_id || String(m.room_number) === String(gr.room_number)) &&
              m.arrival_status !== "checked_out"
            ) {
              m.arrival_status = "checked_out";
              if (!m.checked_out_at) m.checked_out_at = now;
            }
          }
        }
      }

      if (hasGroupInvoice) {
        for (const s of matchingGroupStays) {
          if (s.status === "active") {
            s.status = "checked_out";
            s.actual_check_out_at = s.actual_check_out_at || now;
            changed = true;
          }
        }
      }

      if (hasGroupInvoice || gbRooms.every((gr: any) => gr.status === "checked_out")) {
        const prevStatus = gb.status;
        gb.status = "checked_out";
        gb.updated_at = now;
        if (linkedRes && linkedRes.status !== "cancelled") {
          linkedRes.status = "checked_out";
          linkedRes.updated_at = now;
        }
        if (!this.data.groupStatusHistory) this.data.groupStatusHistory = [];
        this.data.groupStatusHistory.push({
          id: "gsh_" + crypto.randomUUID(),
          group_booking_id: gb.id,
          from_status: prevStatus,
          to_status: "checked_out",
          changed_by: "system:reconcile",
          reason: "Synchronized group status to checked_out after all rooms completed check-out",
          created_at: now
        });
        changed = true;
      }
    }

    return changed;
  }

  /**
   * Syncs group_rooms, group_members, and parent group_bookings when an individual stay checks out.
   */
  public syncGroupCheckoutForStay(
    stay: StayRecord,
    nowIso: string,
    staffUserId?: string,
    linkedReservationIds?: Set<string>
  ): void {
    const groupBookings = this.data.groupBookings || [];
    const groupRooms = (this.data as any).groupRooms || [];
    const groupMembers = (this.data as any).groupMembers || [];
    const affectedGroupIds = new Set<string>();

    for (const gr of groupRooms as any[]) {
      if (gr.status === "cancelled") continue;
      const parentGb = groupBookings.find((g: any) => g.id === gr.group_booking_id) as any;
      const matchesStay =
        gr.stay_id === stay.id ||
        ((stay as any).group_booking_id && gr.group_booking_id === (stay as any).group_booking_id && gr.room_id === stay.room_id) ||
        (parentGb?.reservation_id &&
          ((stay as any).reservation_id === parentGb.reservation_id ||
            linkedReservationIds?.has(parentGb.reservation_id)) &&
          gr.room_id === stay.room_id);

      if (!matchesStay) continue;

      if (!gr.stay_id) gr.stay_id = stay.id;
      if (gr.status !== "checked_out") {
        gr.status = "checked_out";
      }
      for (const m of groupMembers as any[]) {
        if (
          m.group_booking_id === gr.group_booking_id &&
          (m.room_id === stay.room_id || String(m.room_number) === String(stay.room_number))
        ) {
          m.arrival_status = "checked_out";
          m.checked_out_at = m.checked_out_at || nowIso;
        }
      }
      affectedGroupIds.add(gr.group_booking_id);
    }

    for (const gbId of affectedGroupIds) {
      const gb = groupBookings.find((g: any) => g.id === gbId) as any;
      if (!gb || !gb.group_code || ["cancelled", "checked_out"].includes(gb.status)) continue;

      const gbRooms = groupRooms.filter((gr: any) => gr.group_booking_id === gbId && gr.status !== "cancelled");
      if (gbRooms.length === 0) continue;

      const allCheckedOut = gbRooms.every((gr: any) => gr.status === "checked_out");
      if (!allCheckedOut) continue;

      const hasOtherActiveStay = (this.data.stays || []).some(
        (s: any) =>
          s.status === "active" &&
          s.id !== stay.id &&
          (gbRooms.some((gr: any) => gr.stay_id === s.id) ||
            s.group_booking_id === gbId ||
            (gb.reservation_id && s.reservation_id === gb.reservation_id))
      );
      if (hasOtherActiveStay) continue;

      const prevStatus = gb.status;
      gb.status = "checked_out";
      gb.updated_at = nowIso;

      if (gb.reservation_id) {
        const linkedRes = (this.data.reservations || []).find(r => r.id === gb.reservation_id);
        if (linkedRes && linkedRes.status !== "cancelled") {
          linkedRes.status = "checked_out";
          linkedRes.updated_at = nowIso;
        }
      }

      if (!this.data.groupStatusHistory) this.data.groupStatusHistory = [];
      this.data.groupStatusHistory.push({
        id: "gsh_" + crypto.randomUUID(),
        group_booking_id: gbId,
        from_status: prevStatus,
        to_status: "checked_out",
        changed_by: staffUserId || "system",
        reason: `All ${gbRooms.length} room(s) checked out (final room ${stay.room_number})`,
        created_at: nowIso
      });
    }
  }

  /**
   * Reconciles stale reservation / reservation_room statuses against active or
   * checked-out stays, group bookings, and online booking requests.
   */
  public reconcileReservationStatuses(): void {
    this.reconcileGroupBookingStatuses();
    const now = new Date().toISOString();
    const resRooms = this.data.reservationRooms || [];
    const reservations = this.data.reservations || [];
    const stays = this.data.stays || [];
    const stayOccupants = this.data.stayOccupants || [];
    const groupBookings = this.data.groupBookings || [];
    const groupRooms = (this.data as any).groupRooms || [];
    const onlineBookings = this.data.onlineBookingRequests || [];

    // 1. Sync from groupBookings
    for (const gb of groupBookings as any[]) {
      const linkedRes = gb.reservation_id
        ? reservations.find(r => r.id === gb.reservation_id)
        : gb.group_code
          ? reservations.find(r => r.booking_reference === gb.group_code)
          : undefined;
      if (!linkedRes || linkedRes.status === "cancelled") continue;

      const rrs = resRooms.filter(rr => rr.reservation_id === linkedRes.id);
      const gbRoomLines = groupRooms.filter((gr: any) => gr.group_booking_id === gb.id);
      for (const rr of rrs) {
        if (rr.status === "cancelled") continue;
        const grMatch = gbRoomLines.find((gr: any) => gr.reservation_room_id === rr.id || gr.room_id === rr.room_id);
        if (gb.status === "checked_out" || grMatch?.status === "checked_out") {
          rr.status = "checked_out";
        } else if (gb.status === "cancelled" || grMatch?.status === "cancelled") {
          rr.status = "cancelled";
        } else if (gb.status === "checked_in" || grMatch?.status === "checked_in") {
          rr.status = "checked_in";
        }
      }

      const activeRRs = rrs.filter(rr => rr.status !== "cancelled");
      if (gb.status === "checked_out" || (activeRRs.length > 0 && activeRRs.every(rr => rr.status === "checked_out"))) {
        linkedRes.status = "checked_out";
        linkedRes.updated_at = now;
      } else if (gb.status === "cancelled") {
        linkedRes.status = "cancelled";
        linkedRes.updated_at = now;
      } else if (gb.status === "checked_in" || (activeRRs.length > 0 && activeRRs.every(rr => rr.status === "checked_in"))) {
        linkedRes.status = "checked_in";
        linkedRes.updated_at = now;
      }
    }

    // 2. Sync from onlineBookingRequests
    for (const ob of onlineBookings as any[]) {
      if (!ob.assigned_reservation_id) continue;
      const resObj = reservations.find(r => r.id === ob.assigned_reservation_id);
      if (!resObj || resObj.status === "cancelled") continue;
      const targetStatus =
        ob.status === "checked_out" ? "checked_out" :
          ob.status === "checked_in" ? "checked_in" :
            ob.status === "cancelled" ? "cancelled" :
              null;
      if (!targetStatus) continue;
      for (const rr of resRooms) {
        if (rr.reservation_id === resObj.id && rr.status !== "cancelled") {
          rr.status = targetStatus as any;
        }
      }
      resObj.status = targetStatus as any;
      resObj.updated_at = now;
    }

    // 3. Sync from stays (explicitly linked or matching seeded/same-guest unlinked stays)
    for (const stay of stays as any[]) {
      let targetRes = stay.reservation_id
        ? reservations.find(r => r.id === stay.reservation_id)
        : undefined;

      if (!targetRes) {
        const gb = stay.group_booking_id
          ? groupBookings.find(g => g.id === stay.group_booking_id)
          : undefined;
        const leadOcc = stayOccupants.find(o => o.stay_id === stay.id && (o.role === "Lead" || o.role === "lead"))
          || stayOccupants.find(o => o.stay_id === stay.id);
        const stayGuestId = gb?.lead_guest_id || leadOcc?.guest_id;

        const matchingRR = resRooms.find(rr => {
          if (rr.room_id !== stay.room_id) return false;
          if (!["confirmed", "held", "checked_in"].includes(rr.status)) return false;
          if (rr.check_in_date !== stay.check_in_date || rr.check_out_date !== stay.check_out_date) return false;
          const parentRes = reservations.find(r => r.id === rr.reservation_id);
          if (!parentRes || parentRes.status === "cancelled") return false;
          return Boolean(stayGuestId && parentRes.guest_id === stayGuestId);
        });
        if (matchingRR) {
          targetRes = reservations.find(r => r.id === matchingRR.reservation_id);
          if (targetRes) {
            stay.reservation_id = targetRes.id;
          }
        }
      }

      if (!targetRes || targetRes.status === "cancelled") continue;
      const targetRoomStatus = stay.status === "checked_out" ? "checked_out" : "checked_in";
      for (const rr of resRooms) {
        if (rr.reservation_id === targetRes.id && rr.room_id === stay.room_id && rr.status !== "cancelled") {
          rr.status = targetRoomStatus as any;
        }
      }
      const nonCancelled = resRooms.filter(rr => rr.reservation_id === targetRes.id && rr.status !== "cancelled");
      if (nonCancelled.length > 0 && nonCancelled.every(rr => rr.status === "checked_out")) {
        targetRes.status = "checked_out";
        targetRes.updated_at = now;
      } else if (nonCancelled.length > 0 && nonCancelled.every(rr => rr.status === "checked_in" || rr.status === "checked_out")) {
        if (targetRes.status === "confirmed" || targetRes.status === "held" || targetRes.status === "pending") {
          targetRes.status = "checked_in";
          targetRes.updated_at = now;
        }
      }
    }
  }

  public migrateTaxSlabsTo7000(): void {
    const rates = this.data.taxRates || [];
    const t1 = rates.find(r => r.id === "tax_room_slab1");
    if (t1 && t1.slab_max_paise === 750000) {
      t1.slab_max_paise = 700000;
      t1.notes = "5% GST for room tariffs <= ₹7,000 [CONFIRM WITH CA]";
    }
    if (rates.length > 0 && !rates.some(r => r.id === "tax_room_slab2")) {
      rates.push({
        id: "tax_room_slab2",
        category: "room_accommodation",
        slab_min_paise: 700001,
        slab_max_paise: 0,
        rate_percent: 18,
        effective_from: "2024-01-01T00:00:00.000Z",
        effective_to: null,
        notes: "18% GST for room tariffs > ₹7,000 [CONFIRM WITH CA]"
      });
    }
    const slabs = (this.data as any).accommodationSlabs || [];
    const s5 = slabs.find((s: any) => s.id === "slab_standard_5");
    if (s5 && s5.to_amount_paise === 750000) {
      s5.to_amount_paise = 700000;
      s5.notes = "5% GST hospitality slab for tariffs <= ₹7,000/night [CONFIRM WITH CA]";
    }
    const s18 = slabs.find((s: any) => s.id === "slab_higher_18");
    if (s18 && s18.from_amount_paise === 750001) {
      s18.from_amount_paise = 700001;
      s18.notes = "18% GST slab for tariffs > ₹7,000/night [CONFIRM WITH CA]";
    }
  }

  public migrateStaysToTimeWindows(): void {
    const stdIn = this.getSettingValue("standard_checkin_time", "12:00");
    const stdOut = this.getSettingValue("standard_checkout_time", "09:30");
    for (const stay of this.data.stays || []) {
      if (!stay.stay_type) stay.stay_type = "overnight";
      if (!stay.billing_unit) stay.billing_unit = stay.stay_type === "hourly" ? "hour" : "night";
      if (!stay.price_mode) stay.price_mode = stay.stay_type === "hourly" ? "manual" : "rate_plan";
      if (!stay.expected_check_in_at && stay.check_in_date) {
        const isoIn = `${stay.check_in_date}T${stdIn}:00+05:30`;
        const dIn = new Date(isoIn);
        stay.expected_check_in_at = isNaN(dIn.getTime()) ? new Date().toISOString() : dIn.toISOString();
      }
      if (!stay.expected_check_out_at && stay.check_out_date) {
        const outTime = stay.late_checkout_time || stdOut;
        const isoOut = `${stay.check_out_date}T${outTime}:00+05:30`;
        const dOut = new Date(isoOut);
        stay.expected_check_out_at = isNaN(dOut.getTime()) ? new Date().toISOString() : dOut.toISOString();
      }
    }
  }

  public getDefaultHourlyStaySettings(): HourlyStaySettingsDTO {
    return {
      enabled: false,
      quickDurationsHours: [3, 6, 9, 12],
      minHours: 1,
      maxHours: 12,
      allowMinutes: false,
      suggestedPrices: [
        { hours: 3, pricePaise: 80000 },
        { hours: 6, pricePaise: 140000 },
        { hours: 9, pricePaise: 190000 },
        { hours: 12, pricePaise: 240000 }
      ],
      minPricePaise: 40000,
      maxPricePaise: 1000000,
      freeStayRequiresManager: true,
      cleaningBufferMinutes: 30,
      overtimeGraceMinutes: 10,
      overtimeHintPerHourPaise: 30000,
      autoConvertOvertimeBlock: false,
      earlyCheckoutPolicy: "no_refund",
      staffReminderBeforeMinutes: 15,
      staffEscalateOverdueMinutes: 30,
      guestReminderEnabled: false,
      guestReminderBeforeMinutes: 15,
      guestReminderTemplateEn: "Namaste {{guest_name}}, your hourly stay in Room {{room_number}} ends at {{checkout_time}} ({{minutes_left}} mins left). Request more time: {{extension_link}}",
      guestReminderTemplateHi: "नमस्ते {{guest_name}}, कमरा {{room_number}} में आपका आवरली स्टे {{checkout_time}} बजे समाप्त होगा ({{minutes_left}} मिनट शेष)। समय बढ़ाने का अनुरोध करें: {{extension_link}}",
      taxCategoryId: "hourly_stay",
      sacCode: "996311", // TODO: CONFIRM WITH CA
      complianceNote: "TODO: CONFIRM WITH LAWYER / local police rules for hourly or day-use stays. Same guest ID, consent, and Form C rules apply."
    };
  }

  public getHourlyStaySettings(): HourlyStaySettingsDTO {
    const raw = this.getSettingValue("hourly_stay_settings", "");
    const defaults = this.getDefaultHourlyStaySettings();
    if (!raw) return defaults;
    try {
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed === "object") {
        return { ...defaults, ...parsed };
      }
    } catch {
      // ignore invalid JSON
    }
    return defaults;
  }

  public updateHourlyStaySettings(patch: Partial<HourlyStaySettingsDTO>, staffUserId: string): HourlyStaySettingsDTO {
    const current = this.getHourlyStaySettings();
    const next: HourlyStaySettingsDTO = { ...current, ...patch };
    this.upsertSetting("hourly_stay_settings", JSON.stringify(next), "hourly", staffUserId);
    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "settings:hourly_stay_updated",
      entity_type: "settings",
      entity_id: "hourly_stay_settings",
      before_state: JSON.stringify(current),
      after_state: JSON.stringify(next),
      reason: "Updated Hourly Stay settings",
      created_at: new Date().toISOString()
    });
    this.save();
    return next;
  }

  public checkRoomTimeWindowAvailability(
    roomId: string,
    startUtcIso: string,
    endUtcIso: string,
    excludeStayId?: string | null,
    options?: {
      isHourly?: boolean;
      cleaningBufferMinutes?: number;
      excludeReservationId?: string | null;
    }
  ): {
    available: boolean;
    reason?: string;
    conflicts: { type: "stay" | "reservation" | "block" | "room_status"; id: string; description: string; startAt: string; endAt: string }[];
    latestPossibleCheckOutAt?: string;
  } {
    const startMs = new Date(startUtcIso).getTime();
    const endMs = new Date(endUtcIso).getTime();
    if (isNaN(startMs) || isNaN(endMs) || endMs <= startMs) {
      return { available: false, reason: "Invalid time window", conflicts: [] };
    }

    const room = this.findRoomById(roomId);
    if (!room) {
      return { available: false, reason: "Room not found", conflicts: [] };
    }

    const conflicts: { type: "stay" | "reservation" | "block" | "room_status"; id: string; description: string; startAt: string; endAt: string }[] = [];
    const hourlySettings = this.getHourlyStaySettings();
    const bufferMinutes = options?.cleaningBufferMinutes ?? hourlySettings.cleaningBufferMinutes ?? 30;
    const bufferMs = bufferMinutes * 60 * 1000;
    const effectiveEndMs = endMs + bufferMs;

    if (options?.isHourly) {
      // Hourly stays require the room to be free and clean (not occupied, dirty, maintenance, or out_of_order)
      // When extending an existing active stay (excludeStayId matches the room's active stay), occupied is allowed.
      const ownActiveStay = excludeStayId
        ? (this.data.stays || []).find(s => s.id === excludeStayId && s.room_id === roomId && s.status === "active")
        : undefined;

      if (!ownActiveStay && room.status !== "available") {
        conflicts.push({
          type: "room_status",
          id: room.id,
          description: `Room ${room.room_number} is currently ${room.status}`,
          startAt: startUtcIso,
          endAt: endUtcIso
        });
      }
    } else if (room.status === "maintenance" || (room.status as string) === "out_of_order") {
      conflicts.push({
        type: "room_status",
        id: room.id,
        description: `Room ${room.room_number} is ${room.status}`,
        startAt: startUtcIso,
        endAt: endUtcIso
      });
    }

    const stdIn = this.getSettingValue("standard_checkin_time", "12:00");
    const stdOut = this.getSettingValue("standard_checkout_time", "09:30");

    let earliestFutureStartMs: number | null = null;

    // 1. Check active stays
    const activeStays = (this.data.stays || []).filter(
      s => s.room_id === roomId && s.status === "active" && s.id !== excludeStayId
    );
    for (const s of activeStays) {
      const sInMs = new Date(s.expected_check_in_at || `${s.check_in_date}T${stdIn}:00+05:30`).getTime();
      const sOutMs = new Date(s.expected_check_out_at || `${s.check_out_date}T${s.late_checkout_time || stdOut}:00+05:30`).getTime();
      const sEffectiveOutMs = sOutMs + bufferMs;
      if (startMs < sEffectiveOutMs && effectiveEndMs > sInMs) {
        conflicts.push({
          type: "stay",
          id: s.id,
          description: `Active ${s.stay_type || "overnight"} stay (${s.id})`,
          startAt: new Date(sInMs).toISOString(),
          endAt: new Date(sOutMs).toISOString()
        });
      }
      if (sInMs > startMs && (earliestFutureStartMs === null || sInMs < earliestFutureStartMs)) {
        earliestFutureStartMs = sInMs;
      }
    }

    // 2. Check confirmed/held reservations
    const resRooms = (this.data.reservationRooms || []).filter(
      rr => rr.room_id === roomId &&
        (rr.status === "confirmed" || rr.status === "held" || rr.status === "checked_in") &&
        rr.reservation_id !== options?.excludeReservationId
    );
    for (const rr of resRooms) {
      const rInMs = new Date(`${rr.check_in_date}T${stdIn}:00+05:30`).getTime();
      const rOutMs = new Date(`${rr.check_out_date}T${stdOut}:00+05:30`).getTime();
      if (startMs < rOutMs + bufferMs && effectiveEndMs > rInMs) {
        conflicts.push({
          type: "reservation",
          id: rr.reservation_id,
          description: `Confirmed booking arriving ${rr.check_in_date} at ${stdIn} IST`,
          startAt: new Date(rInMs).toISOString(),
          endAt: new Date(rOutMs).toISOString()
        });
      }
      if (rInMs > startMs && (earliestFutureStartMs === null || rInMs < earliestFutureStartMs)) {
        earliestFutureStartMs = rInMs;
      }
    }

    // 3. Check room blocks
    const blocks = (this.data.roomBlocks || []).filter(b => b.room_id === roomId);
    for (const b of blocks) {
      const bInMs = new Date(`${b.check_in_date}T00:00:00+05:30`).getTime();
      const bOutMs = new Date(`${b.check_out_date}T23:59:59+05:30`).getTime();
      if (startMs < bOutMs && effectiveEndMs > bInMs) {
        conflicts.push({
          type: "block",
          id: b.id,
          description: `Room blocked (${b.reason || "Maintenance"})`,
          startAt: new Date(bInMs).toISOString(),
          endAt: new Date(bOutMs).toISOString()
        });
      }
      if (bInMs > startMs && (earliestFutureStartMs === null || bInMs < earliestFutureStartMs)) {
        earliestFutureStartMs = bInMs;
      }
    }

    let latestPossibleCheckOutAt: string | undefined;
    if (earliestFutureStartMs !== null && earliestFutureStartMs - bufferMs > startMs) {
      latestPossibleCheckOutAt = new Date(earliestFutureStartMs - bufferMs).toISOString();
    }

    return {
      available: conflicts.length === 0,
      reason: conflicts.length > 0 ? conflicts.map(c => c.description).join("; ") : undefined,
      conflicts,
      latestPossibleCheckOutAt
    };
  }

  private saveTimer: NodeJS.Timeout | null = null;
  private isWriting = false;
  private pendingWrite = false;

  public flushSync() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.data), "utf-8");
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      console.error("Could not persist DB state", err);
    }
  }

  private async flushAsync() {
    if (!this.filePath) return;
    if (this.isWriting) {
      this.pendingWrite = true;
      return;
    }
    this.isWriting = true;
    try {
      await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      await fs.promises.writeFile(tmpPath, JSON.stringify(this.data), "utf-8");
      await fs.promises.rename(tmpPath, this.filePath);
    } catch (err) {
      console.error("Could not persist DB state", err);
    } finally {
      this.isWriting = false;
      if (this.pendingWrite) {
        this.pendingWrite = false;
        void this.flushAsync();
      }
    }
  }

  public save() {
    if (this.filePath) {
      // Tests expect synchronous persistence; runtime coalesces writes atomically off the hot path
      if (process.env.NODE_ENV === "test") {
        this.flushSync();
      } else if (!this.saveTimer) {
        this.saveTimer = setTimeout(() => {
          this.saveTimer = null;
          void this.flushAsync();
        }, 150);
        if (this.saveTimer.unref) this.saveTimer.unref();
      }
    }
    if (this.saveHook) {
      try {
        this.saveHook();
      } catch (err) {
        console.error("Error in saveHook:", err);
      }
    }
  }

  // Roles & Permissions
  getRoles(): RoleRecord[] { return [...this.data.roles]; }
  findRoleByName(name: string): RoleRecord | undefined { return this.data.roles.find(r => r.name === name); }
  findRoleById(id: string): RoleRecord | undefined { return this.data.roles.find(r => r.id === id); }
  insertRole(role: RoleRecord) {
    if (!this.data.roles.some(r => r.id === role.id || r.name === role.name)) {
      this.data.roles.push(role);
      this.save();
    }
  }

  getPermissions(): PermissionRecord[] { return [...this.data.permissions]; }
  insertPermission(perm: PermissionRecord) {
    if (!this.data.permissions.some(p => p.id === perm.id || p.code === perm.code)) {
      this.data.permissions.push(perm);
      this.save();
    }
  }

  insertRolePermission(rp: RolePermissionRecord) {
    if (!this.data.rolePermissions.some(x => x.role_id === rp.role_id && x.permission_id === rp.permission_id)) {
      this.data.rolePermissions.push(rp);
      this.save();
    }
  }
  getPermissionsForRole(roleId: string): string[] {
    const permIds = this.data.rolePermissions
      .filter(rp => rp.role_id === roleId)
      .map(rp => rp.permission_id);

    return this.data.permissions
      .filter(p => permIds.includes(p.id))
      .map(p => p.code);
  }

  // Users & Sessions
  getUsers(): UserRecord[] { return [...this.data.users]; }
  findUserByEmail(email: string): UserRecord | undefined {
    const clean = email.trim().toLowerCase();
    return this.data.users.find(u => u.email.trim().toLowerCase() === clean);
  }
  findUserByUsername(username: string): UserRecord | undefined {
    const clean = username.trim().toLowerCase();
    return this.data.users.find(u => u.username && u.username.trim().toLowerCase() === clean);
  }
  findUserByUsernameOrEmail(identifier: string): UserRecord | undefined {
    const clean = identifier.trim().toLowerCase();
    if (!clean) return undefined;
    return this.data.users.find(u =>
      (u.username && u.username.trim().toLowerCase() === clean) ||
      (u.email && u.email.trim().toLowerCase() === clean) ||
      (u.mobile && u.mobile.trim() !== "" && u.mobile.trim().toLowerCase() === clean)
    );
  }
  findUserById(id: string): UserRecord | undefined { return this.data.users.find(u => u.id === id); }
  insertUser(user: UserRecord) {
    const cleanUsername = (user.username || "").trim().toLowerCase();
    const cleanEmail = (user.email || "").trim().toLowerCase();
    const normalized: UserRecord = {
      ...user,
      username: cleanUsername,
      email: cleanEmail,
      mobile: user.mobile && String(user.mobile).trim() ? String(user.mobile).trim() : null,
      additional_roles: undefined
    };
    const duplicate = this.data.users.some(u =>
      u.id === normalized.id ||
      u.email.trim().toLowerCase() === cleanEmail ||
      (u.username && cleanUsername !== "" && u.username.trim().toLowerCase() === cleanUsername)
    );
    if (!duplicate) {
      this.data.users.push(normalized);
      this.save();
    }
  }
  updateUser(id: string, updates: Partial<UserRecord>) {
    const user = this.data.users.find(u => u.id === id);
    if (user) {
      const nextUpdates: Partial<UserRecord> = { ...updates };
      if (typeof nextUpdates.username === "string") {
        nextUpdates.username = nextUpdates.username.trim().toLowerCase();
      }
      if (typeof nextUpdates.email === "string") {
        nextUpdates.email = nextUpdates.email.trim().toLowerCase();
      }
      if (nextUpdates.mobile !== undefined) {
        nextUpdates.mobile = nextUpdates.mobile && String(nextUpdates.mobile).trim() ? String(nextUpdates.mobile).trim() : null;
      }
      Object.assign(user, nextUpdates, { updated_at: new Date().toISOString() });
      this.save();
    }
  }

  getActiveUserSessions(userId: string, nowIso = new Date().toISOString()): UserSessionRecord[] {
    return this.data.userSessions.filter(
      s =>
        s.user_id === userId &&
        !s.is_revoked &&
        (!s.expires_at || s.expires_at >= nowIso) &&
        (!s.absolute_expires_at || s.absolute_expires_at >= nowIso) &&
        (s.user_agent?.includes("CoastalViewStaffApp") || !s.idle_expires_at || s.idle_expires_at >= nowIso)
    );
  }

  revokeUserSessionsForDevice(userId: string, deviceKey: string): number {
    let count = 0;
    const rawId = deviceKey.startsWith("dev:") ? deviceKey.slice(4) : deviceKey;
    const revokedIds = new Set<string>();
    for (const s of this.data.userSessions) {
      if (
        s.user_id === userId &&
        !s.is_revoked &&
        (s.device_key === deviceKey || s.device_id === rawId || s.device_id === deviceKey)
      ) {
        s.is_revoked = true;
        revokedIds.add(s.id);
        count += 1;
      }
    }
    if (revokedIds.size > 0) {
      this.clearReportsUnlockForSessions(revokedIds);
      this.save();
    }
    return count;
  }

  private clearReportsUnlockForSessions(sessionIds: Set<string>): void {
    if (this.data.reportsUnlockSessions) {
      this.data.reportsUnlockSessions = this.data.reportsUnlockSessions.filter(r => !sessionIds.has(r.session_id));
    }
    if (this.data.reportsOtpChallenges) {
      this.data.reportsOtpChallenges = this.data.reportsOtpChallenges.filter(c => !sessionIds.has(c.session_id));
    }
  }
  getStaffPushDevices(): any[] {
    if (!(this.data as any).staffPushDevices) {
      (this.data as any).staffPushDevices = [];
    }
    return (this.data as any).staffPushDevices;
  }
  setStaffPushDevices(list: any[]) {
    (this.data as any).staffPushDevices = list;
    this.save();
  }

  insertSession(session: UserSessionRecord) {
    this.data.userSessions.push(session);
    this.save();
  }
  findSessionByTokenHash(tokenHash: string): UserSessionRecord | undefined {
    return this.data.userSessions.find(s => s.token_hash === tokenHash && !s.is_revoked);
  }
  revokeSession(sessionId: string) {
    const session = this.data.userSessions.find(s => s.id === sessionId);
    if (session) {
      session.is_revoked = true;
      this.clearReportsUnlockForSessions(new Set([sessionId]));
      this.save();
    }
  }
  revokeUserSessions(userId: string) {
    const revokedIds = new Set<string>();
    this.data.userSessions.forEach(s => {
      if (s.user_id === userId) {
        s.is_revoked = true;
        revokedIds.add(s.id);
      }
    });
    if (revokedIds.size > 0) {
      this.clearReportsUnlockForSessions(revokedIds);
    }
    this.save();
  }

  // Devices for Shared PIN Login
  getDevices(): DeviceRecord[] {
    return (this.data as any).devices || [];
  }
  findDeviceById(id: string): DeviceRecord | undefined {
    return this.getDevices().find(d => d.id === id && !d.is_revoked);
  }
  findDeviceByTokenHash(tokenHash: string): DeviceRecord | undefined {
    return this.getDevices().find(d => d.device_token_hash === tokenHash && !d.is_revoked);
  }
  insertDevice(device: DeviceRecord) {
    if (!(this.data as any).devices) {
      (this.data as any).devices = [];
    }
    (this.data as any).devices.push(device);
    this.save();
  }
  revokeDevice(deviceId: string) {
    const dev = this.getDevices().find(d => d.id === deviceId);
    if (dev) {
      dev.is_revoked = true;
      this.save();
    }
  }

  insertLoginAttempt(attempt: LoginAttemptRecord) {
    this.data.loginAttempts.push(attempt);
    this.save();
  }

  insertAuditLog(log: AuditLogRecord) {
    this.data.auditLogs.push(log);
    this.save();
  }
  getAuditLogs(limit = 100): AuditLogRecord[] {
    return [...this.data.auditLogs].reverse().slice(0, limit);
  }

  insertSetting(setting: SystemSettingRecord) {
    const existing = this.data.systemSettings.find(s => s.key === setting.key);
    if (existing) {
      existing.value = setting.value;
      existing.updated_at = setting.updated_at;
    } else {
      this.data.systemSettings.push(setting);
    }
    this.save();
  }
  getSettings(): SystemSettingRecord[] { return [...this.data.systemSettings]; }
  getSetting(key: string): SystemSettingRecord | undefined { return this.data.systemSettings.find(s => s.key === key); }

  // Rooms
  getRoomTypes(): RoomTypeRecord[] { return [...this.data.roomTypes]; }
  findRoomTypeById(id: string): RoomTypeRecord | undefined { return this.data.roomTypes.find(rt => rt.id === id); }
  insertRoomType(rt: RoomTypeRecord) {
    if (!this.data.roomTypes.some(x => x.id === rt.id)) {
      this.data.roomTypes.push(rt);
      this.save();
    }
  }

  getRooms(): RoomRecord[] { return [...this.data.rooms]; }
  findRoomById(id: string): RoomRecord | undefined { return this.data.rooms.find(r => r.id === id); }
  findRoomByNumber(num: string): RoomRecord | undefined { return this.data.rooms.find(r => r.room_number === num); }
  insertRoom(room: RoomRecord) {
    if (!this.data.rooms.some(r => r.id === room.id || r.room_number === room.room_number)) {
      this.data.rooms.push(room);
      this.save();
    }
  }

  /**
   * Central atomic rule: whenever a room becomes DIRTY by ANY path,
   * transition status, record history, ensure exactly ONE open cleaning task exists,
   * tag PRIORITY if arrival is due soon, and dispatch through routing.
   */
  transitionRoomToDirty(
    roomId: string,
    opts: {
      changedBy?: string;
      reason?: string;
      source?: "checkout" | "manual" | "system" | "guest_request" | "inspection";
      taskType?: "checkout" | "cleaning" | "service" | "inspection";
      priority?: "normal" | "priority" | "emergency";
    } = {}
  ): { room: RoomRecord; task: HousekeepingTaskRecord; createdNewTask: boolean } {
    const room = this.findRoomById(roomId);
    if (!room) throw new Error("Room not found.");

    const now = new Date().toISOString();
    const fromStatus = room.status;
    room.status = "dirty";
    room.updated_at = now;

    if (fromStatus !== "dirty") {
      this.data.roomStatusHistory.push({
        id: "rsh_" + crypto.randomUUID(),
        room_id: roomId,
        from_status: fromStatus,
        to_status: "dirty",
        changed_by: opts.changedBy || null,
        reason: opts.reason || "Marked dirty",
        created_at: now
      });
    }

    // Check if an arrival is due soon for this room -> PRIORITY
    const stdIn = this.getSettingValue("standard_checkin_time", "12:00");
    const soonThresholdMs = Date.now() + 4 * 3600 * 1000;
    const upcomingRes = (this.data.reservationRooms || []).some(rr => {
      if (rr.room_id !== room.id || (rr.status !== "confirmed" && rr.status !== "held")) return false;
      const arrivalMs = new Date(`${rr.check_in_date}T${stdIn}:00+05:30`).getTime();
      return arrivalMs <= soonThresholdMs && arrivalMs >= Date.now() - 2 * 3600 * 1000;
    });

    if (!this.data.housekeepingTasks) this.data.housekeepingTasks = [];
    const existingTask = this.data.housekeepingTasks.find(
      (t: any) =>
        t.room_number === room.room_number &&
        ["to_do", "pending", "accepted", "in_progress"].includes(t.status) &&
        t.type !== "maintenance"
    );

    let createdNewTask = false;
    const resolvedPriority: "medium" | "priority" | "urgent" =
      opts.priority === "emergency" ? "urgent" : opts.priority === "priority" ? "priority" : upcomingRes ? "priority" : "medium";

    let task: HousekeepingTaskRecord;
    if (!existingTask) {
      createdNewTask = true;
      task = {
        id: "hk_" + crypto.randomUUID(),
        room_id: room.id,
        room_number: room.room_number,
        type: (opts.taskType || "checkout") as any,
        priority: resolvedPriority,
        needed_by: null,
        note: upcomingRes
          ? `PRIORITY: Next guest arriving soon for Room ${room.room_number}`
          : opts.reason || `Cleaning required for Room ${room.room_number}`,
        status: "to_do",
        inspection_status: "pending" as any,
        checklist: [],
        source: (opts.source || "system") as any,
        created_at: now,
        updated_at: now
      };
      this.data.housekeepingTasks.push(task);
    } else {
      task = existingTask;
      if (resolvedPriority === "priority" && task.priority !== "priority" && task.priority !== "urgent") {
        task.priority = "priority";
        task.updated_at = now;
      }
    }

    this.save();

    if (roomDirtyDispatchHook) {
      try {
        roomDirtyDispatchHook(task, room, this);
      } catch (e) {
        console.error("[RoomDirtyDispatch] Failed to dispatch housekeeping job:", e);
      }
    }

    return { room, task, createdNewTask };
  }

  updateRoomStatus(roomId: string, newStatus: RoomStatus, changedBy?: string, reason?: string): boolean {
    const room = this.findRoomById(roomId);
    if (!room) return false;

    const fromStatus = room.status;
    if (fromStatus === "occupied" && newStatus !== "occupied") {
      throw new Error("Occupied room is LOCKED. You must complete checkout & billing to vacate this room.");
    }

    if (newStatus === "dirty") {
      this.transitionRoomToDirty(roomId, {
        changedBy,
        reason: reason || "Manual status change to dirty",
        source: "manual",
        taskType: "cleaning"
      });
      return true;
    }

    room.status = newStatus;
    room.updated_at = new Date().toISOString();

    const historyId = "rsh_" + crypto.randomUUID();
    this.data.roomStatusHistory.push({
      id: historyId,
      room_id: roomId,
      from_status: fromStatus,
      to_status: newStatus,
      changed_by: changedBy || null,
      reason: reason || null,
      created_at: new Date().toISOString()
    });

    this.save();
    return true;
  }

  updateRoomRate(roomId: string, ratePaise: number): boolean {
    const room = this.findRoomById(roomId);
    if (!room) return false;
    room.custom_rate_paise = ratePaise;
    room.updated_at = new Date().toISOString();
    this.save();
    return true;
  }

  updateRoomTypeBaseRate(roomTypeId: string, baseRatePaise: number): boolean {
    const rt = this.data.roomTypes.find(t => t.id === roomTypeId);
    if (!rt) return false;
    rt.base_rate_paise = baseRatePaise;
    this.save();
    return true;
  }

  createRoomType(input: {
    name: string;
    base_rate_paise: number;
    base_occupancy?: number;
    max_occupancy?: number;
    extra_bed_rate_paise?: number;
    description?: string;
    amenities?: string[];
    photos?: string[];
  }): RoomTypeRecord {
    const rt: RoomTypeRecord = {
      id: "rt_" + crypto.randomUUID(),
      name: input.name.trim(),
      base_rate_paise: Math.round(input.base_rate_paise),
      base_occupancy: input.base_occupancy ?? 2,
      max_occupancy: input.max_occupancy ?? 3,
      extra_bed_rate_paise: Math.round(input.extra_bed_rate_paise ?? 50000),
      description: input.description || "",
      amenities: Array.isArray(input.amenities) ? input.amenities : [],
      photos: Array.isArray(input.photos) ? input.photos : [],
      is_active: true
    };
    this.data.roomTypes.push(rt);
    this.save();
    return rt;
  }

  updateRoomType(
    roomTypeId: string,
    updates: Partial<{
      name: string;
      base_rate_paise: number;
      base_occupancy: number;
      max_occupancy: number;
      extra_bed_rate_paise: number;
      description: string;
      amenities: string[];
      photos: string[];
      is_active: boolean;
    }>
  ): RoomTypeRecord | null {
    const rt = this.findRoomTypeById(roomTypeId);
    if (!rt) return null;
    if (updates.name !== undefined) rt.name = updates.name.trim();
    if (updates.base_rate_paise !== undefined) rt.base_rate_paise = Math.round(updates.base_rate_paise);
    if (updates.base_occupancy !== undefined) rt.base_occupancy = updates.base_occupancy;
    if (updates.max_occupancy !== undefined) rt.max_occupancy = updates.max_occupancy;
    if (updates.extra_bed_rate_paise !== undefined) rt.extra_bed_rate_paise = Math.round(updates.extra_bed_rate_paise);
    if (updates.description !== undefined) rt.description = updates.description;
    if (updates.amenities !== undefined) rt.amenities = updates.amenities;
    if (updates.photos !== undefined) rt.photos = updates.photos;
    if (updates.is_active !== undefined) rt.is_active = updates.is_active;
    this.save();
    return rt;
  }

  createRoom(input: {
    room_number: string;
    floor: number;
    room_type_id: string;
    custom_rate_paise?: number | null;
    amenities?: string[];
    photos?: string[];
  }): RoomRecord {
    const cleanNum = input.room_number.trim();
    if (this.findRoomByNumber(cleanNum)) {
      throw new Error(`Room ${cleanNum} already exists.`);
    }
    const now = new Date().toISOString();
    const room: RoomRecord = {
      id: "room_" + crypto.randomUUID(),
      room_number: cleanNum,
      floor: Number(input.floor) || 1,
      room_type_id: input.room_type_id,
      status: "available",
      custom_rate_paise: input.custom_rate_paise != null ? Math.round(input.custom_rate_paise) : null,
      amenities: Array.isArray(input.amenities) ? input.amenities : [],
      photos: Array.isArray(input.photos) ? input.photos : [],
      is_active: true,
      is_blocked: false,
      block_reason: null,
      created_at: now,
      updated_at: now
    };
    this.data.rooms.push(room);
    this.save();
    return room;
  }

  updateRoomDetails(
    roomId: string,
    updates: Partial<{
      room_number: string;
      floor: number;
      room_type_id: string;
      custom_rate_paise: number | null;
      amenities: string[];
      photos: string[];
    }>
  ): RoomRecord | null {
    const room = this.findRoomById(roomId);
    if (!room) return null;
    if (updates.room_number !== undefined) {
      const cleanNum = updates.room_number.trim();
      const dup = this.findRoomByNumber(cleanNum);
      if (dup && dup.id !== roomId) {
        throw new Error(`Room ${cleanNum} already exists.`);
      }
      room.room_number = cleanNum;
    }
    if (updates.floor !== undefined) room.floor = Number(updates.floor);
    if (updates.room_type_id !== undefined) room.room_type_id = updates.room_type_id;
    if (updates.custom_rate_paise !== undefined) {
      room.custom_rate_paise = updates.custom_rate_paise !== null ? Math.round(updates.custom_rate_paise) : null;
    }
    if (updates.amenities !== undefined) room.amenities = updates.amenities;
    if (updates.photos !== undefined) room.photos = updates.photos;
    room.updated_at = new Date().toISOString();
    this.save();
    return room;
  }

  blockRoom(roomId: string, reason: string, changedBy?: string): RoomRecord {
    const room = this.findRoomById(roomId);
    if (!room) throw new Error("Room not found.");
    if (room.status === "occupied") {
      throw new Error("Cannot block an occupied room. Check out or move guest first.");
    }
    const fromStatus = room.status;
    room.status = "maintenance";
    room.is_blocked = true;
    room.block_reason = reason;
    room.updated_at = new Date().toISOString();
    this.data.roomStatusHistory.push({
      id: "rsh_" + crypto.randomUUID(),
      room_id: roomId,
      from_status: fromStatus,
      to_status: "maintenance",
      changed_by: changedBy || null,
      reason,
      created_at: room.updated_at
    });
    this.save();
    return room;
  }

  unblockRoom(roomId: string, targetStatus: "available" | "dirty" = "available", changedBy?: string): RoomRecord {
    const room = this.findRoomById(roomId);
    if (!room) throw new Error("Room not found.");
    const fromStatus = room.status;
    room.is_blocked = false;
    room.block_reason = null;
    if (targetStatus === "dirty") {
      this.transitionRoomToDirty(roomId, {
        changedBy,
        reason: "Maintenance block cleared (needs cleaning)",
        source: "manual",
        taskType: "cleaning"
      });
      return room;
    }
    room.status = targetStatus;
    room.updated_at = new Date().toISOString();
    this.data.roomStatusHistory.push({
      id: "rsh_" + crypto.randomUUID(),
      room_id: roomId,
      from_status: fromStatus,
      to_status: targetStatus,
      changed_by: changedBy || null,
      reason: "Maintenance block cleared",
      created_at: room.updated_at
    });
    this.save();
    return room;
  }

  setRoomActive(roomId: string, isActive: boolean): RoomRecord {
    const room = this.findRoomById(roomId);
    if (!room) throw new Error("Room not found.");
    if (!isActive && room.status === "occupied") {
      throw new Error("Cannot deactivate an occupied room.");
    }
    room.is_active = isActive;
    room.updated_at = new Date().toISOString();
    this.save();
    return room;
  }

  getRoomStatusHistory(roomId?: string): RoomStatusHistoryRecord[] {
    if (roomId) return this.data.roomStatusHistory.filter(h => h.room_id === roomId);
    return [...this.data.roomStatusHistory];
  }

  // Tax Rates
  getTaxRates(): TaxRateRecord[] { return [...this.data.taxRates]; }
  insertTaxRate(rate: TaxRateRecord) {
    if (!this.data.taxRates.some(r => r.id === rate.id)) {
      this.data.taxRates.push(rate);
      this.save();
    }
  }
  getEffectiveTaxRate(category: string, amountPaise: number): number {
    if (["room_accommodation", "accommodation", "driver_room", "hourly_stay"].includes(category)) {
      const slabs = this.getAccommodationSlabs().filter(
        s => !s.effective_to && !(s.from_amount_paise === 0 && s.to_amount_paise === 0)
      );
      const slabMatch = slabs.find(
        s => amountPaise >= s.from_amount_paise && (s.to_amount_paise === null || amountPaise <= s.to_amount_paise)
      );
      if (slabMatch) {
        return slabMatch.rate_percent;
      }
    }
    const rate = this.data.taxRates.find(r =>
      r.category === category &&
      amountPaise >= r.slab_min_paise &&
      (r.slab_max_paise === 0 || amountPaise <= r.slab_max_paise)
    );
    if (rate) return rate.rate_percent;
    if (["room_accommodation", "accommodation", "driver_room", "hourly_stay"].includes(category)) {
      return amountPaise > 700000 ? 18 : 5;
    }
    return 5;
  }

  // Guests
  getGuests(): GuestRecord[] { return [...this.data.guests]; }
  findGuestById(id: string): GuestRecord | undefined { return this.data.guests.find(g => g.id === id); }
  private isMaskedIdPlaceholder(raw: string): boolean {
    return /^(?:[•*]+|X{3,})[A-Za-z0-9-]{0,4}$/.test(raw.trim());
  }

  private syncGuestIdentityFromInput(guest: GuestRecord, input: any, computedAge: number | null) {
    if (input.dob) guest.dob = input.dob;
    if (computedAge !== null && computedAge !== undefined) {
      guest.age = computedAge;
      guest.is_under_18 = computedAge < 18;
    }
    if (input.sex) guest.gender = input.sex;
    if (input.nationality) guest.nationality = input.nationality;
    if (input.linkedAdultGuestName) guest.linked_adult_guest_name = input.linkedAdultGuestName;

    const rawId = typeof input.idNumber === "string" ? input.idNumber.trim() : "";
    if (rawId && !this.isMaskedIdPlaceholder(rawId)) {
      guest.id_type = input.idType || guest.id_type || "ID Document";
      guest.id_number_encrypted = `enc_${rawId}`;
      guest.id_number_masked = rawId.slice(-4).padStart(rawId.length, "•");
    } else {
      if (rawId && !guest.id_number_masked) {
        guest.id_number_masked = rawId;
      }
      if (input.idType && (!guest.id_type || guest.id_type === "ID Document")) {
        guest.id_type = input.idType;
      }
    }

    const croppedUrl = input.idPhotoCroppedUrl || input.idPhotoUrl || null;
    const originalUrl = input.idPhotoOriginalUrl || null;
    if (croppedUrl) guest.id_photo_cropped_url = croppedUrl;
    if (originalUrl) guest.id_photo_original_url = originalUrl;
  }

  findGuestByMobile(mobile: string): GuestRecord | undefined { return this.data.guests.find(g => g.mobile === mobile); }
  findGuestByMobileAndName(mobile: string, name: string): GuestRecord | undefined {
    const cleanMobile = mobile.trim();
    const cleanName = name.trim().toLowerCase();
    return this.data.guests.find(g => g.mobile === cleanMobile && g.full_name.trim().toLowerCase() === cleanName);
  }
  isGuestReferencedElsewhere(
    guestId: string,
    exclude?: { reservationId?: string; groupBookingId?: string }
  ): boolean {
    const inOtherReservation = (this.data.reservations || []).some(
      r =>
        r.guest_id === guestId &&
        (!exclude?.reservationId || r.id !== exclude.reservationId) &&
        (!exclude?.groupBookingId || r.group_booking_id !== exclude.groupBookingId)
    );
    if (inOtherReservation) return true;
    const inOtherGroup = (this.data.groupBookings || []).some(
      (g: any) =>
        g.lead_guest_id === guestId &&
        (!exclude?.groupBookingId || g.id !== exclude.groupBookingId) &&
        (!exclude?.reservationId || g.reservation_id !== exclude.reservationId)
    );
    if (inOtherGroup) return true;
    return (this.data.stays || []).some((s: any) => {
      if (s.status === "cancelled") return false;
      if (exclude?.reservationId && s.reservation_id === exclude.reservationId) return false;
      if (exclude?.groupBookingId && s.group_booking_id === exclude.groupBookingId) return false;
      return s.lead_guest_id === guestId || (this.data.stayOccupants || []).some(o => o.stay_id === s.id && o.guest_id === guestId);
    });
  }
  /**
   * Resolves a guest by explicit id (when not shared elsewhere) or by (mobile, full_name)
   * so shared/reception phone numbers never overwrite another guest's name.
   */
  resolveOrCreateGuest(input: {
    id?: string;
    fullName: string;
    mobile: string;
    email?: string | null;
    address?: string | null;
    age?: number | null;
    dob?: string | null;
    nationality?: string;
    idType?: string | null;
    idNumberMasked?: string | null;
    idNumberEncrypted?: string | null;
    countVisit?: boolean;
    updateExisting?: boolean;
    excludeReservationId?: string;
    excludeGroupBookingId?: string;
  }): GuestRecord {
    const cleanMobile = String(input.mobile || "").trim();
    const cleanName = String(input.fullName || "").trim();
    const lowerName = cleanName.toLowerCase();

    let guest: GuestRecord | undefined;
    if (input.id) {
      const byId = this.findGuestById(input.id);
      if (byId) {
        const sameIdentity =
          byId.mobile.trim() === cleanMobile &&
          byId.full_name.trim().toLowerCase() === lowerName;
        const shared = this.isGuestReferencedElsewhere(byId.id, {
          reservationId: input.excludeReservationId,
          groupBookingId: input.excludeGroupBookingId
        });
        if (sameIdentity || !shared) {
          guest = byId;
        }
      }
    }

    if (!guest && cleanMobile && cleanName) {
      guest = this.findGuestByMobileAndName(cleanMobile, cleanName);
    }

    const now = new Date().toISOString();
    if (!guest) {
      guest = {
        id: "gst_" + crypto.randomUUID(),
        full_name: cleanName || "Guest",
        mobile: cleanMobile,
        email: input.email ?? null,
        address: input.address ?? null,
        age: input.age ?? null,
        dob: input.dob ?? null,
        nationality: input.nationality || "India",
        id_type: input.idType ?? null,
        id_number_masked: input.idNumberMasked ?? null,
        id_number_encrypted: input.idNumberEncrypted ?? null,
        visits_count: 1,
        created_at: now
      } as any;
      this.data.guests.push(guest!);
      this.save();
      return guest!;
    }

    if (input.updateExisting !== false) {
      if (cleanName) guest.full_name = cleanName;
      if (cleanMobile) guest.mobile = cleanMobile;
      if (input.email !== undefined) guest.email = input.email || null;
      if (input.address !== undefined) (guest as any).address = input.address || null;
      if (input.age !== undefined && input.age !== null) guest.age = input.age;
      if (input.dob) guest.dob = input.dob;
      if (input.idNumberEncrypted) {
        guest.id_type = input.idType || guest.id_type || "ID Document";
        guest.id_number_masked = input.idNumberMasked ?? guest.id_number_masked;
        guest.id_number_encrypted = input.idNumberEncrypted;
      } else if (input.idType && !guest.id_type && guest.id_number_masked) {
        guest.id_type = input.idType;
      }
    }
    if (input.countVisit) {
      guest.visits_count = Number(guest.visits_count || 0) + 1;
    }
    this.save();
    return guest;
  }
  insertGuest(guest: GuestRecord) {
    if (!this.data.guests.some(g => g.id === guest.id)) {
      if (guest) this.data.guests.push(guest);
      this.save();
    }
  }

  getReservationRooms(): ReservationRoomRecord[] { return [...this.data.reservationRooms]; }

  isRoomAvailableForStay(
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    excludeReservationId?: string | null,
    excludeBlockId?: string | null,
    options?: {
      checkInTime?: string;
      checkOutTime?: string;
      excludeGroupBookingId?: string | null;
      excludeStayId?: string | null;
    }
  ): boolean {
    return this.checkRoomAvailabilityDetailed(
      roomId,
      checkInDate,
      checkOutDate,
      options?.excludeStayId || undefined,
      excludeReservationId || undefined,
      {
        checkInTime: options?.checkInTime,
        checkOutTime: options?.checkOutTime,
        excludeGroupBookingId: options?.excludeGroupBookingId || undefined,
        excludeBlockId: excludeBlockId || undefined
      }
    ).available;
  }

  createReservation(
    guestId: string,
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    ratePerNightPaise: number,
    bookedBy?: string,
    timeOpts?: {
      checkInTime?: string;
      checkOutTime?: string;
      gstRateMode?: GstRateMode;
      gstOverridePercent?: number | null;
    }
  ) {
    if (!this.isRoomAvailableForStay(roomId, checkInDate, checkOutDate, null, null, timeOpts)) {
      const detail = this.checkRoomAvailabilityDetailed(roomId, checkInDate, checkOutDate, undefined, undefined, timeOpts);
      throw new Error(
        `Room is already booked or occupied for the requested dates (${checkInDate} to ${checkOutDate}).${detail.reason ? ` (${detail.reason})` : ""}`
      );
    }

    const resId = "res_" + crypto.randomUUID();
    const rrId = "rr_" + crypto.randomUUID();
    const now = new Date().toISOString();

    const gstRateMode = normalizeGstRateMode(timeOpts?.gstRateMode, timeOpts?.gstOverridePercent);
    const explicitGst = gstRateMode !== "auto"
      ? parseGstOverridePercent(gstRateMode, timeOpts?.gstOverridePercent)
      : null;
    const gstRate = explicitGst !== null
      ? explicitGst
      : this.getEffectiveTaxRate("room_accommodation", ratePerNightPaise);

    const reservation: ReservationRecord = {
      id: resId,
      guest_id: guestId,
      status: "confirmed",
      booked_by: bookedBy || null,
      created_at: now,
      updated_at: now
    };
    (reservation as any).gst_rate_mode = gstRateMode;
    (reservation as any).gst_override_percent = explicitGst;

    const reservationRoom: ReservationRoomRecord = {
      id: rrId,
      reservation_id: resId,
      room_id: roomId,
      check_in_date: checkInDate,
      check_out_date: checkOutDate,
      ...(timeOpts?.checkInTime ? { check_in_time: timeOpts.checkInTime } : {}),
      ...(timeOpts?.checkOutTime ? { check_out_time: timeOpts.checkOutTime } : {}),
      rate_per_night_paise: ratePerNightPaise,
      gst_rate_percent: gstRate,
      gst_rate_mode: gstRateMode,
      gst_override_percent: explicitGst,
      status: "confirmed",
      created_at: now
    } as any;

    this.data.reservations.push(reservation);
    this.data.reservationRooms.push(reservationRoom);
    this.save();

    return { reservation, reservationRoom };
  }

  getReservations(): ReservationRecord[] { return [...this.data.reservations]; }
  getExternalPayments(): ExternalPaymentRecord[] { return [...(this.data.externalPayments || [])]; }
  getStays(): StayRecord[] { return [...this.data.stays]; }
  findActiveStayByRoomNumber(roomNumber: string): StayRecord | undefined {
    return this.data.stays.find(s => s.room_number === roomNumber && s.status === "active");
  }
  findActiveStayByRoomId(roomId: string): StayRecord | undefined {
    return this.data.stays.find(s => s.room_id === roomId && s.status === "active");
  }

  getGroupBookings(): GroupBookingRecord[] { return [...this.data.groupBookings]; }
  getComplianceTasks(): ComplianceTaskRecord[] { return [...this.data.complianceTasks]; }

  completeCheckin(
    allocations: CheckinRoomAllocation[],
    advancePaidPaise: number,
    paymentMode: string,
    staffUserId?: string,
    options?: {
      stayType?: "overnight" | "hourly";
      saveMode?: "save_later" | "bill_now";
      reservationId?: string;
      splitPayment?: SplitPaymentBreakdown;
      minorOverrideReason?: string;
      minorGuardianContact?: string;
    }
  ): { groupBookingId: string; stayIds: string[]; totalPaise: number } {
    // 1. Batch Deduplication Check
    const roomIds = allocations.map(a => a.roomId);
    if (new Set(roomIds).size !== roomIds.length) {
      throw new Error("Duplicate room in check-in request: each room can only be allocated once.");
    }

    let totalGuestsInBooking = 0;
    let totalMinorsInBooking = 0;
    const minorOverride = options?.minorOverrideReason?.trim();
    const guardianContact = options?.minorGuardianContact?.trim();

    const explicitRes = options?.reservationId
      ? (this.data.reservations || []).find(
        r => r.id === options.reservationId || r.booking_reference === options.reservationId
      )
      : undefined;
    const matchedResIdByRoom = new Map<string, string>();

    for (const alloc of allocations) {
      const room = this.findRoomById(alloc.roomId);
      if (!room) throw new Error(`Room ID ${alloc.roomId} does not exist.`);
      if (room.status !== "available") {
        throw new Error(`Room ${room.room_number} is not available for check-in (current status: ${room.status}). Only clean, available rooms can be checked in.`);
      }
      const isHourly = (alloc.stayType || options?.stayType) === "hourly";
      const leadAllocGuest = (alloc.guests || []).find(g => g.role === "Lead") || alloc.guests?.[0];
      let allocResId: string | null = explicitRes ? explicitRes.id : null;
      if (!allocResId && !isHourly && leadAllocGuest?.mobile) {
        const autoGuest = this.findGuestByMobileAndName(leadAllocGuest.mobile, leadAllocGuest.name);
        const overlappingOwnRR = (this.data.reservationRooms || []).find(rr => {
          if (rr.room_id !== room.id || !["confirmed", "held"].includes(rr.status)) return false;
          if (!(alloc.checkInDate < rr.check_out_date && alloc.checkOutDate > rr.check_in_date)) return false;
          const parentRes = (this.data.reservations || []).find(r => r.id === rr.reservation_id);
          if (!parentRes || !["confirmed", "held"].includes(parentRes.status)) return false;
          if (autoGuest && parentRes.guest_id === autoGuest.id) return true;
          const resGuest = this.findGuestById(parentRes.guest_id);
          return Boolean(resGuest && resGuest.mobile === leadAllocGuest.mobile);
        });
        if (overlappingOwnRR) {
          allocResId = overlappingOwnRR.reservation_id;
        }
      }
      if (allocResId) {
        matchedResIdByRoom.set(alloc.roomId, allocResId);
      }
      if (isHourly) {
        const startIso = alloc.expectedCheckInAt || new Date(`${alloc.checkInDate}T${alloc.checkInTime || "12:00"}:00+05:30`).toISOString();
        const hours = alloc.hoursBooked || 3;
        const endIso = alloc.expectedCheckOutAt || new Date(new Date(startIso).getTime() + hours * 3600 * 1000).toISOString();
        const avail = this.checkRoomTimeWindowAvailability(room.id, startIso, endIso, null, {
          isHourly: true,
          excludeReservationId: allocResId
        });
        if (!avail.available) {
          const onlyFutureBookingConflict = avail.conflicts.every(c => c.type === "reservation");
          if (onlyFutureBookingConflict && alloc.overrideConflictReason?.trim()) {
            this.insertAuditLog({
              id: "aud_" + crypto.randomUUID(),
              user_id: staffUserId || null,
              action: "hourly:conflict_override",
              entity_type: "room",
              entity_id: room.id,
              reason: alloc.overrideConflictReason.trim(),
              after_state: JSON.stringify({ roomNumber: room.room_number, startIso, endIso, conflicts: avail.conflicts }),
              created_at: new Date().toISOString()
            });
            this.data.calendarAlerts.push({
              id: "cal_" + crypto.randomUUID(),
              type: "overlap_override" as any,
              severity: "high",
              status: "open",
              room_id: room.id,
              room_number: room.room_number,
              message: `Manager overrode upcoming booking clash for hourly stay in Room ${room.room_number}: ${alloc.overrideConflictReason.trim()}`,
              created_at: new Date().toISOString()
            } as any);
          } else {
            throw new Error(`Room ${room.room_number} is not available for this time window (${avail.reason || "overlapping window"}).`);
          }
        }
      } else if (!this.isRoomAvailableForStay(room.id, alloc.checkInDate, alloc.checkOutDate, allocResId)) {
        throw new Error(`Room ${room.room_number} is already occupied or reserved for overlapping dates (${alloc.checkInDate} to ${alloc.checkOutDate}).`);
      }
      if (!alloc.guests || alloc.guests.length === 0) throw new Error(`Room ${room.room_number} requires at least one guest.`);

      let roomAdultWithIdCount = 0;

      for (let gIdx = 0; gIdx < alloc.guests.length; gIdx++) {
        const g = alloc.guests[gIdx];
        totalGuestsInBooking++;

        const computedAge = g.dob
          ? calculateAgeFromDob(g.dob, alloc.checkInDate)
          : (g.age !== undefined && g.age !== "" ? Number(g.age) : undefined);

        const isMinor = computedAge !== undefined && computedAge < 18;
        if (isMinor) {
          totalMinorsInBooking++;
        }

        // Rule: A minor can never be the lead guest
        if ((g.role === "Lead" || gIdx === 0) && isMinor) {
          throw new Error(`Guest '${g.name || "Lead"}' is under 18 (age ${computedAge}). A minor can never be the lead guest.`);
        }

        if (!isMinor) {
          if (g.idNumber || g.idPhotoUrl || (g as any).idPhotoCroppedUrl) {
            roomAdultWithIdCount++;
          }
        }
      }

      // Rule: Every room with a minor must contain at least one adult with a scanned ID (unless overridden)
      // TODO: CONFIRM WITH LAWYER / local police rules
      const hasMinorInRoom = alloc.guests.some(g => {
        const age = g.dob
          ? calculateAgeFromDob(g.dob, alloc.checkInDate)
          : (g.age !== undefined && g.age !== "" ? Number(g.age) : undefined);
        return age !== undefined && age < 18;
      });

      if (hasMinorInRoom && roomAdultWithIdCount === 0 && !minorOverride) {
        throw new Error(`Room ${room.room_number} contains a minor and must have at least one adult with a scanned ID.`);
      }

      const leadGuest = alloc.guests.find(g => g.role === "Lead") || alloc.guests[0];
      if (!leadGuest.name || !leadGuest.mobile) throw new Error(`Room ${room.room_number} requires guest name and mobile.`);
    }

    // Rule: A booking where ALL guests are under 18 is strictly blocked without manager override
    // TODO: CONFIRM WITH LAWYER / local police rules
    if (totalGuestsInBooking > 0 && totalMinorsInBooking === totalGuestsInBooking) {
      if (!minorOverride || !guardianContact) {
        throw new Error("All guests in this booking are under 18. An unaccompanied minor booking is blocked without manager override and verified guardian contact.");
      }
    }

    const isSplitCheckinMode = String(paymentMode || "").toLowerCase() === "split";
    let validatedCheckinSplit: { cashPaise: number; upiPaise: number; cardPaise: number } | null = null;
    if (isSplitCheckinMode) {
      if ((advancePaidPaise || 0) <= 0) {
        throw new Error("Enter an advance or settlement amount before choosing Split payment.");
      }
      validatedCheckinSplit = validateSplitPayment(advancePaidPaise, options?.splitPayment);
    }
    const resolvedCheckinPayMode = isSplitCheckinMode ? "split" : paymentMode;

    const now = new Date().toISOString();
    const todayStr = now.split("T")[0].replace(/-/g, "");
    const groupBookingId = `GRP-${todayStr}-${Math.floor(1000 + Math.random() * 9000)}`;

    const firstAlloc = allocations[0];
    const firstLead = firstAlloc.guests.find(g => g.role === "Lead") || firstAlloc.guests[0];
    const firstLeadAge = firstLead.dob
      ? calculateAgeFromDob(firstLead.dob, firstAlloc.checkInDate)
      : (firstLead.age ? Number(firstLead.age) : null);

    let primaryGuest = firstLead.mobile?.trim() ? this.findGuestByMobileAndName(firstLead.mobile, firstLead.name) : undefined;
    if (!primaryGuest) {
      primaryGuest = {
        id: "gst_" + crypto.randomUUID(),
        full_name: firstLead.name,
        mobile: firstLead.mobile,
        dob: firstLead.dob || null,
        age: firstLeadAge,
        gender: firstLead.sex,
        nationality: firstLead.nationality,
        id_type: firstLead.idNumber ? (firstLead.idType || "ID Document") : (firstLead.idType || null),
        id_number_encrypted: null,
        id_number_masked: null,
        id_photo_cropped_url: null,
        id_photo_original_url: null,
        is_under_18: firstLeadAge !== null ? firstLeadAge < 18 : false,
        linked_adult_guest_name: firstLead.linkedAdultGuestName || null,
        visits_count: 1,
        created_at: now
      };
      this.syncGuestIdentityFromInput(primaryGuest, firstLead, firstLeadAge);
      this.insertGuest(primaryGuest);
    } else {
      primaryGuest.visits_count += 1;
      this.syncGuestIdentityFromInput(primaryGuest, firstLead, firstLeadAge);
      this.save();
    }

    // Audit log if manager minor override was applied
    if (totalMinorsInBooking === totalGuestsInBooking && minorOverride) {
      this.insertAuditLog({
        id: "aud_" + crypto.randomUUID(),
        user_id: staffUserId || null,
        action: "checkin:minor_unaccompanied_override",
        entity_type: "group_booking",
        entity_id: groupBookingId,
        reason: `Guardian: ${guardianContact}. Reason: ${minorOverride}`,
        created_at: now
      });
    }

    this.data.groupBookings.push({
      id: groupBookingId,
      lead_guest_id: primaryGuest.id,
      advance_paid_paise: advancePaidPaise,
      payment_mode: resolvedCheckinPayMode,
      split_payment: validatedCheckinSplit,
      created_at: now
    });

    const stayIds: string[] = [];
    let grandTotalPaise = 0;

    for (const alloc of allocations) {
      const stayId = `STY-${todayStr}-${alloc.roomNumber}-${Math.floor(100 + Math.random() * 900)}`;
      stayIds.push(stayId);

      const isHourly = (alloc.stayType || options?.stayType) === "hourly";
      const inTime = new Date(alloc.checkInDate).getTime();
      const outTime = new Date(alloc.checkOutDate).getTime();
      const nights = isHourly ? 0 : Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));
      const hoursBooked = isHourly
        ? (alloc.hoursBooked || (alloc.minutesBooked ? Math.round((alloc.minutesBooked / 60) * 100) / 100 : 3))
        : null;

      const baseTariff = isHourly
        ? (alloc.manualAmountPaise !== undefined
          ? alloc.manualAmountPaise
          : alloc.perHourRatePaise !== undefined && hoursBooked
            ? Math.round(alloc.perHourRatePaise * hoursBooked)
            : alloc.rentPerNightPaise)
        : alloc.rentPerNightPaise * nights;

      const discountPaise = alloc.discountType === "%"
        ? Math.round((baseTariff * (alloc.discount || 0)) / 100)
        : (alloc.discount || 0) * 100;
      const netTariff = Math.max(0, baseTariff - discountPaise);
      const extraCharges = (alloc.bedChargeMode === "daily" ? Math.max(1, nights) : 1) * (alloc.bedChargePaise || 0) +
        (alloc.otherChargeMode === "daily" ? Math.max(1, nights) : 1) * (alloc.otherChargePaise || 0);

      const linkedReservationId = matchedResIdByRoom.get(alloc.roomId) || null;
      const linkedRes = linkedReservationId ? this.findReservationById(linkedReservationId) : undefined;
      const linkedRR = linkedReservationId
        ? (this.data.reservationRooms || []).find(rr => rr.reservation_id === linkedReservationId && rr.room_id === alloc.roomId)
        : undefined;
      const rawAllocGstMode =
        (alloc as any).gstRateMode ??
        (alloc as any).gst_rate_mode ??
        (alloc.gstPercent === 0 ? "0" : (linkedRR as any)?.gst_rate_mode || (linkedRes as any)?.gst_rate_mode || "auto");
      const rawAllocOverride =
        (alloc as any).gstOverridePercent ??
        (alloc as any).gst_override_percent ??
        (alloc.gstPercent === 0 ? 0 : (linkedRR as any)?.gst_override_percent ?? (linkedRes as any)?.gst_override_percent ?? null);
      const effectiveAllocGstMode = normalizeGstRateMode(rawAllocGstMode, rawAllocOverride);
      const allocWithoutGst = isWithoutGstMode(effectiveAllocGstMode, rawAllocOverride);
      const effectiveAllocOverride =
        effectiveAllocGstMode !== "auto" ? parseGstOverridePercent(effectiveAllocGstMode, rawAllocOverride) : null;

      let effectiveGstPercent = allocWithoutGst
        ? 0
        : (effectiveAllocOverride !== null ? effectiveAllocOverride : alloc.gstPercent);
      if (isHourly) {
        const taxResult = computeGstTaxes(
          [{
            description: `Hourly Stay - Room ${alloc.roomNumber}`,
            categoryId: "hourly_stay",
            unitPricePaise: netTariff,
            quantity: 1,
            isInclusive: alloc.gstInclusive,
            itemOverridePercent: allocWithoutGst ? 0 : (effectiveAllocOverride ?? undefined),
            declaredTariffPerRoomPerNightPaise: netTariff
          }],
          this.getGstEngineConfig(),
          this.getTaxCategories(),
          this.getAccommodationSlabs()
        );
        effectiveGstPercent = allocWithoutGst ? 0 : (taxResult.lines[0]?.ratePercent ?? effectiveGstPercent);
      }

      const gstPaise = alloc.gstInclusive
        ? Math.round((netTariff * effectiveGstPercent) / (100 + effectiveGstPercent))
        : Math.round((netTariff * effectiveGstPercent) / 100);

      const roomTotal = (alloc.gstInclusive ? netTariff : netTariff + gstPaise) + extraCharges;
      grandTotalPaise += roomTotal;

      const standardCheckoutTime = this.getSettingValue("standard_checkout_time", "09:30");
      const checkoutTime = alloc.checkOutTime || standardCheckoutTime;
      const checkInTime = alloc.checkInTime || "12:00";
      const expectedCheckInIso = isHourly
        ? (alloc.expectedCheckInAt || new Date(`${alloc.checkInDate}T${checkInTime}:00+05:30`).toISOString())
        : new Date(`${alloc.checkInDate}T${checkInTime}:00+05:30`).toISOString();
      const expectedCheckoutIso = isHourly
        ? (alloc.expectedCheckOutAt || new Date(new Date(expectedCheckInIso).getTime() + (hoursBooked || 3) * 3600 * 1000).toISOString())
        : new Date(`${alloc.checkOutDate}T${checkoutTime}:00+05:30`).toISOString();

      this.data.stays.push({
        id: stayId,
        group_booking_id: groupBookingId,
        reservation_id: linkedReservationId,
        room_id: alloc.roomId,
        room_number: alloc.roomNumber,
        stay_type: isHourly ? "hourly" : "overnight",
        billing_unit: isHourly ? "hour" : "night",
        hours_booked: hoursBooked,
        expected_check_in_at: expectedCheckInIso,
        expected_check_out_at: expectedCheckoutIso,
        price_mode: isHourly ? "manual" : "rate_plan",
        price_set_by: staffUserId || "usr_staff",
        price_reason: alloc.priceReason || null,
        gst_mode: alloc.gstInclusive ? "inclusive" : "exclusive",
        rent_per_night_paise: isHourly ? baseTariff : alloc.rentPerNightPaise,
        rate_paise: isHourly ? baseTariff : alloc.rentPerNightPaise,
        updated_at: now,
        discount_value: alloc.discount,
        discount_type: alloc.discountType as any,
        gst_inclusive: alloc.gstInclusive,
        gst_percent: effectiveGstPercent,
        gst_rate_mode: effectiveAllocGstMode,
        gst_override_percent: effectiveAllocGstMode === "auto" ? null : effectiveAllocOverride,
        check_in_date: alloc.checkInDate,
        check_out_date: alloc.checkOutDate,
        check_in_at: expectedCheckInIso,
        nights: isHourly ? 0 : (alloc.nights || nights),
        late_checkout_time: alloc.lateCheckOutTime || null,
        late_checkout_fee_paise: alloc.lateCheckOutFeePaise || 0,
        late_checkout_reason: alloc.lateCheckOutReason || null,
        bed_charge_paise: alloc.bedChargePaise,
        bed_charge_mode: alloc.bedChargeMode,
        other_charge_paise: alloc.otherChargePaise,
        other_charge_mode: alloc.otherChargeMode,
        remarks: alloc.remarks || null,
        status: "active",
        created_at: now
      });

      if (isHourly) {
        if (!this.data.stayPriceHistory) this.data.stayPriceHistory = [];
        this.data.stayPriceHistory.push({
          id: "sph_" + crypto.randomUUID(),
          stay_id: stayId,
          old_amount_paise: 0,
          new_amount_paise: baseTariff,
          changed_by: staffUserId || "usr_staff",
          reason: alloc.priceReason || "Initial hourly check-in price",
          created_at: now
        });
      }

      for (const occupant of alloc.guests) {
        const occAge = occupant.dob
          ? calculateAgeFromDob(occupant.dob, alloc.checkInDate)
          : (occupant.age ? Number(occupant.age) : null);
        const isMinor = occAge !== null ? occAge < 18 : false;

        let occGuest = occupant.mobile?.trim()
          ? this.findGuestByMobileAndName(occupant.mobile, occupant.name)
          : undefined;
        if (!occGuest) {
          occGuest = {
            id: "gst_" + crypto.randomUUID(),
            full_name: occupant.name,
            mobile: occupant.mobile,
            dob: occupant.dob || null,
            age: occAge,
            gender: occupant.sex,
            nationality: occupant.nationality,
            id_type: occupant.idNumber ? (occupant.idType || "ID Document") : (occupant.idType || null),
            id_number_encrypted: null,
            id_number_masked: null,
            id_photo_cropped_url: null,
            id_photo_original_url: null,
            is_under_18: isMinor,
            linked_adult_guest_name: occupant.linkedAdultGuestName || null,
            visits_count: 1,
            created_at: now
          };
          this.syncGuestIdentityFromInput(occGuest, occupant, occAge);
          this.insertGuest(occGuest);
        } else {
          this.syncGuestIdentityFromInput(occGuest, occupant, occAge);
          this.save();
        }

        this.data.stayOccupants.push({
          id: "occ_" + crypto.randomUUID(),
          stay_id: stayId,
          guest_id: occGuest.id,
          role: occupant.role,
          dob: occupant.dob || null,
          is_under_18: isMinor,
          linked_adult_guest_name: occupant.linkedAdultGuestName || null
        });

        if (occupant.nationality === "Foreign") {
          this.data.complianceTasks.push({
            id: "tsk_" + crypto.randomUUID(),
            type: "form_c",
            stay_id: stayId,
            guest_id: occGuest.id,
            guest_name: occupant.name,
            status: "pending",
            notes: `Form C foreign registration required for passport: ${occupant.passportNumber || occupant.idNumber || "Pending"}`,
            created_at: now
          });
        }
      }

      const room = this.findRoomById(alloc.roomId);
      if (room) {
        room.status = "occupied";
        room.updated_at = now;
        this.data.roomStatusHistory.push({
          id: "rsh_" + crypto.randomUUID(),
          room_id: room.id,
          from_status: "available",
          to_status: "occupied",
          changed_by: staffUserId || null,
          reason: `Guest check-in (Stay ID: ${stayId})`,
          created_at: now
        });
      }

      const linkedResIdForRoom = matchedResIdByRoom.get(alloc.roomId);
      if (linkedResIdForRoom) {
        const resRoomsForBooking = (this.data.reservationRooms || []).filter(
          rr => rr.reservation_id === linkedResIdForRoom
        );
        let matchedRR = resRoomsForBooking.find(
          rr => rr.room_id === alloc.roomId && rr.status !== "cancelled"
        );
        if (!matchedRR && resRoomsForBooking.length === 1 && resRoomsForBooking[0].status !== "cancelled") {
          matchedRR = resRoomsForBooking[0];
          matchedRR.room_id = alloc.roomId;
        }
        if (matchedRR) {
          matchedRR.status = "checked_in";
          matchedRR.check_in_date = alloc.checkInDate;
          matchedRR.check_out_date = alloc.checkOutDate;
        } else {
          this.data.reservationRooms.push({
            id: "rr_" + crypto.randomUUID(),
            reservation_id: linkedResIdForRoom,
            room_id: alloc.roomId,
            check_in_date: alloc.checkInDate,
            check_out_date: alloc.checkOutDate,
            rate_per_night_paise: alloc.rentPerNightPaise,
            gst_rate_percent: alloc.gstPercent,
            status: "checked_in",
            created_at: now
          });
        }
        const parentRes = (this.data.reservations || []).find(r => r.id === linkedResIdForRoom);
        if (parentRes) {
          const allActiveRRs = (this.data.reservationRooms || []).filter(
            rr => rr.reservation_id === linkedResIdForRoom && rr.status !== "cancelled"
          );
          if (allActiveRRs.length === 0 || allActiveRRs.every(rr => rr.status === "checked_in" || rr.status === "checked_out")) {
            parentRes.status = "checked_in";
          }
          parentRes.updated_at = now;
        }
      } else {
        this.data.reservationRooms.push({
          id: "rr_" + crypto.randomUUID(),
          reservation_id: groupBookingId,
          room_id: alloc.roomId,
          check_in_date: alloc.checkInDate,
          check_out_date: alloc.checkOutDate,
          rate_per_night_paise: alloc.rentPerNightPaise,
          gst_rate_percent: alloc.gstPercent,
          status: "checked_in",
          created_at: now
        });
      }
    }

    this.save();
    for (const sid of stayIds) {
      if (reminderScheduleHook) {
        try {
          reminderScheduleHook(sid);
        } catch (e) {
          console.error("Failed to trigger reminder schedule for stay:", sid, e);
        }
      }
    }
    return { groupBookingId, stayIds, totalPaise: grandTotalPaise };
  }

  // --- STAGE 3: Restaurant Menu & KOT POS Operations ---
  getMenuCategories(includeInactive = true): MenuCategoryRecord[] {
    if (!this.data.menuCategories) this.data.menuCategories = [];
    let cats = [...this.data.menuCategories];
    if (!includeInactive) {
      cats = cats.filter(c => c.is_active !== false);
    }
    return cats.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
  }

  findMenuCategoryById(id: string): MenuCategoryRecord | undefined {
    if (!this.data.menuCategories) this.data.menuCategories = [];
    return this.data.menuCategories.find(c => c.id === id);
  }

  findMenuCategoryByCode(code: string): MenuCategoryRecord | undefined {
    if (!this.data.menuCategories) this.data.menuCategories = [];
    const clean = code.trim().toLowerCase();
    return this.data.menuCategories.find(c => (c.code && c.code.toLowerCase() === clean) || c.id === code);
  }

  insertMenuCategory(cat: MenuCategoryRecord) {
    if (!this.data.menuCategories) this.data.menuCategories = [];
    if (!this.data.menuCategories.some(c => c.id === cat.id || (c.code && c.code === cat.code))) {
      this.data.menuCategories.push(cat);
      this.save();
    }
  }

  updateMenuCategory(id: string, updates: Partial<MenuCategoryRecord>): boolean {
    if (!this.data.menuCategories) this.data.menuCategories = [];
    const cat = this.data.menuCategories.find(c => c.id === id);
    if (!cat) return false;
    Object.assign(cat, updates, { updated_at: new Date().toISOString() });
    this.save();
    return true;
  }

  deleteMenuCategory(id: string): { success: boolean; error?: string } {
    if (!this.data.menuCategories) this.data.menuCategories = [];
    const idx = this.data.menuCategories.findIndex(c => c.id === id);
    if (idx === -1) return { success: false, error: "Category not found" };

    const hasItems = (this.data.menuItems || []).some(
      m => m.category_id === id && !m.is_deleted
    );
    if (hasItems) {
      return { success: false, error: "Category cannot be deleted while it contains items. Deactivate it instead." };
    }

    this.data.menuCategories.splice(idx, 1);
    this.save();
    return { success: true };
  }

  getMenuItems(includeInactive = false, includeDeleted = false): MenuItemRecord[] {
    if (!this.data.menuItems) this.data.menuItems = [];
    return this.data.menuItems
      .filter(m => (includeDeleted || !m.is_deleted) && (includeInactive || m.is_active !== false))
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }

  findMenuItemById(id: string): MenuItemRecord | undefined {
    if (!this.data.menuItems) this.data.menuItems = [];
    return this.data.menuItems.find(m => m.id === id);
  }

  getMenuItem(id: string): MenuItemRecord | undefined {
    return this.findMenuItemById(id);
  }

  findMenuItemByCode(code: string): MenuItemRecord | undefined {
    if (!this.data.menuItems) this.data.menuItems = [];
    const clean = code.trim().toLowerCase();
    return this.data.menuItems.find(m => (m.code && m.code.toLowerCase() === clean) || m.id === code);
  }

  getMenuItemByCode(code: string): MenuItemRecord | undefined {
    return this.findMenuItemByCode(code);
  }

  insertMenuItem(item: MenuItemRecord) {
    if (!this.data.menuItems) this.data.menuItems = [];
    if (!this.data.menuItems.some(m => m.id === item.id || (m.code && m.code === item.code))) {
      this.data.menuItems.push(item);
      this.save();
    }
  }

  updateMenuItem(id: string, updates: Partial<MenuItemRecord>): MenuItemRecord | null {
    if (!this.data.menuItems) this.data.menuItems = [];
    const item = this.data.menuItems.find(m => m.id === id);
    if (!item) return null;
    Object.assign(item, updates, { updated_at: new Date().toISOString() });
    this.save();
    return item;
  }

  deleteMenuItem(id: string): { success: boolean; softDeleted?: boolean; error?: string } {
    if (!this.data.menuItems) this.data.menuItems = [];
    const item = this.findMenuItemById(id);
    if (!item) return { success: false, error: "Menu item not found" };

    const hasOrderHistory = (this.data.orderItems || []).some(oi => oi.menu_item_id === id);
    if (hasOrderHistory) {
      item.is_deleted = true;
      item.is_active = false;
      item.is_sold_out = true;
      item.show_in_pos = false;
      item.show_in_portal = false;
      item.deleted_at = new Date().toISOString();
      this.save();
      return { success: true, softDeleted: true };
    }

    const idx = this.data.menuItems.findIndex(m => m.id === id);
    this.data.menuItems.splice(idx, 1);
    this.save();
    return { success: true, softDeleted: false };
  }

  toggleMenuItemSoldOut(id: string): boolean {
    const item = this.findMenuItemById(id);
    if (!item) return false;
    item.is_sold_out = !item.is_sold_out;
    item.updated_at = new Date().toISOString();
    this.save();
    return true;
  }

  getMenuVariants(itemId?: string): MenuVariantRecord[] {
    if (!this.data.menuVariants) this.data.menuVariants = [];
    let variants = [...this.data.menuVariants];
    if (itemId) variants = variants.filter(v => v.item_id === itemId);
    return variants.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }

  getMenuItemVariants(itemId?: string): MenuVariantRecord[] {
    return this.getMenuVariants(itemId);
  }

  findMenuVariantById(id: string): MenuVariantRecord | undefined {
    if (!this.data.menuVariants) this.data.menuVariants = [];
    return this.data.menuVariants.find(v => v.id === id);
  }

  insertMenuVariant(variant: MenuVariantRecord) {
    if (!this.data.menuVariants) this.data.menuVariants = [];
    if (!this.data.menuVariants.some(v => v.id === variant.id || (v.item_id === variant.item_id && v.code === variant.code))) {
      this.data.menuVariants.push(variant);
      this.save();
    }
  }

  updateMenuVariant(id: string, updates: Partial<MenuVariantRecord>): boolean {
    if (!this.data.menuVariants) this.data.menuVariants = [];
    const v = this.data.menuVariants.find(x => x.id === id);
    if (!v) return false;
    Object.assign(v, updates, { updated_at: new Date().toISOString() });
    this.save();
    return true;
  }

  deleteMenuVariant(id: string): boolean {
    if (!this.data.menuVariants) this.data.menuVariants = [];
    const idx = this.data.menuVariants.findIndex(v => v.id === id);
    if (idx === -1) return false;
    this.data.menuVariants.splice(idx, 1);
    this.save();
    return true;
  }

  getMenuItemOptions(itemId?: string): MenuItemOptionRecord[] {
    if (!this.data.menuItemOptions) this.data.menuItemOptions = [];
    let options = [...this.data.menuItemOptions];
    if (itemId) options = options.filter(o => o.item_id === itemId);
    return options.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }

  findMenuItemOptionById(id: string): MenuItemOptionRecord | undefined {
    if (!this.data.menuItemOptions) this.data.menuItemOptions = [];
    return this.data.menuItemOptions.find(o => o.id === id);
  }

  insertMenuItemOption(option: MenuItemOptionRecord) {
    if (!this.data.menuItemOptions) this.data.menuItemOptions = [];
    if (!this.data.menuItemOptions.some(o => o.id === option.id)) {
      this.data.menuItemOptions.push(option);
      this.save();
    }
  }

  updateMenuItemOption(id: string, updates: Partial<MenuItemOptionRecord>): boolean {
    if (!this.data.menuItemOptions) this.data.menuItemOptions = [];
    const o = this.data.menuItemOptions.find(x => x.id === id);
    if (!o) return false;
    Object.assign(o, updates, { updated_at: new Date().toISOString() });
    this.save();
    return true;
  }

  deleteMenuItemOption(id: string): boolean {
    if (!this.data.menuItemOptions) this.data.menuItemOptions = [];
    const idx = this.data.menuItemOptions.findIndex(o => o.id === id);
    if (idx === -1) return false;
    this.data.menuItemOptions.splice(idx, 1);
    this.save();
    return true;
  }

  getMenuModifiers(itemId?: string): MenuModifierRecord[] {
    if (!this.data.menuModifiers) this.data.menuModifiers = [];
    let mods = [...this.data.menuModifiers];
    if (itemId) mods = mods.filter(m => m.item_id === itemId || !m.item_id);
    return mods;
  }

  insertMenuModifier(mod: MenuModifierRecord) {
    if (!this.data.menuModifiers) this.data.menuModifiers = [];
    this.data.menuModifiers.push(mod);
    this.save();
  }

  getMenuPriceHistory(itemId?: string): MenuPriceHistoryRecord[] {
    if (!this.data.menuPriceHistory) this.data.menuPriceHistory = [];
    let history = [...this.data.menuPriceHistory];
    if (itemId) history = history.filter(h => h.item_id === itemId);
    return history.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  insertMenuPriceHistory(record: MenuPriceHistoryRecord) {
    if (!this.data.menuPriceHistory) this.data.menuPriceHistory = [];
    this.data.menuPriceHistory.push(record);
    this.save();
  }

  getScheduledPriceChanges(status?: "pending" | "applied" | "cancelled"): ScheduledPriceChangeRecord[] {
    if (!this.data.scheduledPriceChanges) this.data.scheduledPriceChanges = [];
    let spc = [...this.data.scheduledPriceChanges];
    if (status) spc = spc.filter(s => s.status === status);
    return spc.sort((a, b) => new Date(a.effective_at).getTime() - new Date(b.effective_at).getTime());
  }

  findScheduledPriceChangeById(id: string): ScheduledPriceChangeRecord | undefined {
    if (!this.data.scheduledPriceChanges) this.data.scheduledPriceChanges = [];
    return this.data.scheduledPriceChanges.find(s => s.id === id);
  }

  insertScheduledPriceChange(record: ScheduledPriceChangeRecord) {
    if (!this.data.scheduledPriceChanges) this.data.scheduledPriceChanges = [];
    this.data.scheduledPriceChanges.push(record);
    this.save();
  }

  updateScheduledPriceChange(id: string, updates: Partial<ScheduledPriceChangeRecord>): boolean {
    if (!this.data.scheduledPriceChanges) this.data.scheduledPriceChanges = [];
    const item = this.data.scheduledPriceChanges.find(s => s.id === id);
    if (!item) return false;
    Object.assign(item, updates);
    this.save();
    return true;
  }

  getMenuNotices(): MenuNoticeRecord[] {
    if (!this.data.menuNotices) this.data.menuNotices = [];
    return [...this.data.menuNotices].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }

  findMenuNoticeByKey(key: string): MenuNoticeRecord | undefined {
    if (!this.data.menuNotices) this.data.menuNotices = [];
    return this.data.menuNotices.find(n => n.key === key);
  }

  insertMenuNotice(notice: MenuNoticeRecord) {
    if (!this.data.menuNotices) this.data.menuNotices = [];
    const idx = this.data.menuNotices.findIndex(n => n.key === notice.key);
    if (idx >= 0) {
      this.data.menuNotices[idx] = notice;
    } else {
      this.data.menuNotices.push(notice);
    }
    this.save();
  }

  updateMenuNotice(id: string, updates: Partial<MenuNoticeRecord>): boolean {
    if (!this.data.menuNotices) this.data.menuNotices = [];
    const n = this.data.menuNotices.find(x => x.id === id || x.key === id);
    if (!n) return false;
    Object.assign(n, updates, { updated_at: new Date().toISOString() });
    this.save();
    return true;
  }

  getMenuItemEffectiveTaxRate(item: MenuItemRecord, amountPaise?: number): number {
    if (item.tax_treatment === "exempt_nil" || item.tax_treatment === "non_gst_pass_through") {
      return 0;
    }
    const taxCatId = item.tax_category_id || (item.category_id ? this.findMenuCategoryById(item.category_id)?.default_tax_category_id : undefined) || "restaurant_food";
    const amount = amountPaise ?? item.price_paise ?? 0;

    const taxCat = (this.data.taxCategories || []).find(tc => tc.id === taxCatId && !tc.effective_to)
      || (this.data.taxCategories || []).find(tc => tc.id === taxCatId);
    if (taxCat && taxCat.default_rate_percent !== undefined) {
      return taxCat.is_exempt ? 0 : taxCat.default_rate_percent;
    }

    const effective = this.getEffectiveTaxRate(taxCatId, amount);
    if (effective !== undefined) return effective;

    return 5;
  }

  getOrders(): OrderRecord[] { return [...this.data.orders]; }
  getOrderItems(orderId: string): OrderItemRecord[] {
    return this.data.orderItems.filter(oi => oi.order_id === orderId);
  }
  getFolioChargesForStay(stayId: string): FolioChargeRecord[] {
    return this.data.folioCharges.filter(fc => fc.stay_id === stayId);
  }

  createOrder(
    payload: CreateOrderPayload,
    staffUserId?: string,
    source: "waiter" | "reception" | "guest_portal" = "waiter"
  ): { order: OrderRecord; items: OrderItemRecord[]; kot?: KotRecord; isAppended?: boolean } {
    let stay: StayRecord | undefined;
    let room: RoomRecord | undefined;

    if (payload.targetType === "room") {
      if (!payload.roomNumber) {
        throw new Error("Room number is required for room-bill orders.");
      }
      room = this.findRoomByNumber(payload.roomNumber);
      if (!room || room.status !== "occupied") {
        throw new Error(`Room ${payload.roomNumber} is not currently occupied.`);
      }
      stay = this.findActiveStayByRoomNumber(payload.roomNumber);
      if (!stay) {
        throw new Error(`No active stay found for Room ${payload.roomNumber}.`);
      }
    }

    if (!payload.items || payload.items.length === 0) {
      throw new Error("Order must contain at least one item.");
    }

    const now = new Date().toISOString();
    const todayStr = formatIstDateCompact(now);
    const orderNumber = this.nextOrderNumber(todayStr);
    const orderId = "ord_" + crypto.randomUUID();
    const actorUser = staffUserId ? this.findUserById(staffUserId) : undefined;

    let subtotalPaise = 0;
    let taxPaise = 0;
    const orderItemsToInsert: OrderItemRecord[] = [];
    let primaryStation: "kitchen" | "bar" = "kitchen";

    // Calculate items with strict price snapshotting and per-item tax treatment
    for (const itemInput of payload.items) {
      const menuItem = this.findMenuItemById(itemInput.menuItemId);
      if (!menuItem) {
        throw new Error(`Menu item ${itemInput.menuItemId} does not exist.`);
      }
      if (menuItem.is_sold_out) {
        throw new Error(`Item "${menuItem.name}" is currently sold out.`);
      }

      if (menuItem.station === "bar") {
        primaryStation = "bar";
      }

      const totalItemPaise = menuItem.price_paise * itemInput.quantity;
      const treatment = (menuItem as any).tax_treatment || "restaurant_service";
      const effectiveRate = this.getMenuItemEffectiveTaxRate(menuItem, menuItem.price_paise);

      const lineCalc = this.computeOrderLineTax(totalItemPaise, treatment, effectiveRate);
      subtotalPaise += lineCalc.subtotalPaise;
      taxPaise += lineCalc.taxPaise;

      orderItemsToInsert.push({
        id: "oi_" + crypto.randomUUID(),
        order_id: orderId,
        menu_item_id: menuItem.id,
        item_name: menuItem.name,
        variant_name: (itemInput as any).variantName || undefined,
        option_name: (itemInput as any).optionName || undefined,
        modifiers: itemInput.modifiers || undefined,
        notes: itemInput.notes || undefined,
        unit_price_paise: menuItem.price_paise,
        tax_percent: effectiveRate,
        tax_treatment: treatment,
        quantity: itemInput.quantity,
        total_paise: totalItemPaise,
        created_at: now
      } as any);
    }

    const totalPaise = subtotalPaise + taxPaise;

    let paymentStatus: OrderRecord["payment_status"] = "pending";
    if (payload.paymentMethod === "room_bill") paymentStatus = "charged_to_room";
    else if (payload.paymentMethod === "cash") paymentStatus = "paid_cash";
    else if (payload.paymentMethod === "upi") paymentStatus = "paid_upi";

    const isPendingApproval = source === "guest_portal" && payload.paymentMethod === "room_bill";

    // Check if this is an active occupied table with an unpaid order -> append items & new KOT to it
    const isTableOrder =
      (payload.targetType === "table" || String(payload.targetType) === "dine_in") &&
      Boolean(payload.tableNumber) &&
      !isPendingApproval;

    let existingTableOrder: OrderRecord | undefined;
    if (isTableOrder && payload.tableNumber) {
      const tbl = this.getRestaurantTables().find((t: any) => t.table_number === payload.tableNumber);
      // Only append when the table is currently occupied/busy and has an active current_order_id.
      // If the table is "free" (e.g. after settlement), ALWAYS start a fresh order/bill.
      if (tbl && tbl.status !== "free" && tbl.current_order_id) {
        const candidate = this.findOrderById(tbl.current_order_id);
        if (
          candidate &&
          !["cancelled", "rejected", "settled"].includes(candidate.status) &&
          candidate.payment_status === "pending"
        ) {
          existingTableOrder = candidate;
        }
      }
    }

    const targetOrderId = existingTableOrder ? existingTableOrder.id : orderId;
    if (existingTableOrder) {
      for (const oi of orderItemsToInsert) {
        oi.order_id = existingTableOrder.id;
      }
      existingTableOrder.subtotal_paise = (existingTableOrder.subtotal_paise || 0) + subtotalPaise;
      existingTableOrder.tax_paise = (existingTableOrder.tax_paise || 0) + taxPaise;
      existingTableOrder.total_paise = existingTableOrder.subtotal_paise + existingTableOrder.tax_paise;
      existingTableOrder.updated_at = now;
      this.data.orderItems.push(...orderItemsToInsert);
    }

    const orderRecord: OrderRecord = existingTableOrder || {
      id: orderId,
      order_number: orderNumber,
      source,
      target_type: payload.targetType,
      room_id: room?.id || null,
      stay_id: stay?.id || null,
      room_number: payload.roomNumber || null,
      table_number: payload.tableNumber || null,
      guest_name: stay ? "Checked-in Guest" : ((payload.targetType === "table" || String(payload.targetType) === "dine_in") && payload.tableNumber ? `Table ${payload.tableNumber}` : "Takeaway"),
      status: isPendingApproval ? "pending_approval" : "placed",
      approval_status: isPendingApproval ? "pending" : "approved",
      approved_by: isPendingApproval ? null : (staffUserId || "System"),
      approved_at: isPendingApproval ? null : now,
      subtotal_paise: subtotalPaise ?? 0,
      tax_paise: taxPaise ?? 0,
      total_paise: totalPaise ?? 0,
      payment_status: paymentStatus,
      notes: payload.notes || null,
      placed_by: staffUserId || payload.placedBy || null,
      placed_by_name: actorUser?.full_name || null,
      created_by: (staffUserId || undefined) as any,
      created_at: now,
      updated_at: now
    };

    if (!existingTableOrder) {
      this.data.orders.push(orderRecord);
      this.data.orderItems.push(...orderItemsToInsert);
    }

    // If charged to room and already approved, post to stay folio immediately
    if (payload.targetType === "room" && stay && !isPendingApproval) {
      for (const oi of orderItemsToInsert) {
        this.data.folioCharges.push({
          id: "fc_" + crypto.randomUUID(),
          stay_id: stay.id,
          order_id: targetOrderId,
          description: `${oi.item_name} (${orderNumber})`,
          category: "Food",
          quantity: oi.quantity,
          unit_rate_paise: oi.unit_price_paise,
          tax_percent: oi.tax_percent ?? 0,
          total_paise: oi.total_paise,
          created_at: now
        });
      }
    }

    // Create a Kitchen Order Ticket (KOT) immediately for every approved/staff-placed order
    let kot: KotRecord | undefined;
    if (!isPendingApproval) {
      if (!this.data.kots) this.data.kots = [];
      const seq = this.data.kots.length + 1;
      kot = {
        id: "kot_" + crypto.randomUUID(),
        order_id: targetOrderId,
        kot_number: orderNumber,
        sequence: seq,
        target_type: payload.targetType,
        room_number: payload.roomNumber || null,
        table_number: payload.tableNumber || null,
        source,
        station: primaryStation,
        placed_by: staffUserId || payload.placedBy || null,
        placed_by_name: actorUser?.full_name || null,
        notes: payload.notes || null,
        items: orderItemsToInsert.map((oi: any) => ({
          menu_item_id: oi.menu_item_id,
          item_name: oi.item_name,
          variant_name: oi.variant_name,
          option_name: oi.option_name,
          quantity: oi.quantity,
          modifiers: oi.modifiers,
          notes: oi.notes,
          is_sold_out: false
        })),
        item_checks: {},
        status: "new",
        created_at: now,
        updated_at: now
      };
      this.data.kots.push(kot);
    }

    // Mark restaurant table as occupied ("busy") when a dine-in / table order is placed
    if (isTableOrder && payload.tableNumber) {
      this.updateTableStatus(payload.tableNumber, "busy", targetOrderId);
    }

    this.save();
    return { order: orderRecord, items: orderItemsToInsert, kot, isAppended: Boolean(existingTableOrder) };
  }

  findOrderById(id: string): OrderRecord | undefined {
    return this.data.orders.find(o => o.id === id);
  }

  updateOrderStatus(orderId: string, newStatus: OrderRecord["status"]): boolean {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return false;
    order.status = newStatus;
    order.updated_at = new Date().toISOString();
    this.save();
    return true;
  }

  getAlarms(): AlarmRecord[] {
    return this.data.alarms;
  }

  findAlarmById(id: string): AlarmRecord | undefined {
    return this.data.alarms.find(a => a.id === id);
  }

  createAlarm(payload: CreateAlarmPayload): AlarmRecord {
    const now = new Date().toISOString();
    const id = "alm_" + crypto.randomUUID();
    let targetRoles = payload.targetRoles && payload.targetRoles.length > 0 ? payload.targetRoles : [];
    targetRoles = targetRoles.filter(r => r !== "owner");
    if (targetRoles.length === 0) {
      if (payload.category === "order") targetRoles = ["waiter", "cook"];
      else if (payload.category === "housekeeping") targetRoles = ["housekeeping"];
      else targetRoles = ["reception", "manager"];
    }

    const alarm: AlarmRecord = {
      id,
      title: payload.title,
      description: payload.description,
      category: payload.category,
      urgency: payload.urgency || "medium",
      target_roles: targetRoles,
      room_number: payload.roomNumber || null,
      table_number: payload.tableNumber || null,
      target_type: payload.targetType || null,
      placed_by: payload.placedBy || null,
      triggered_by: (payload as any).triggeredBy || null,
      order_id: (payload as any).orderId || (payload as any).order_id || null,
      alarm_type: (payload as any).alarmType || (payload as any).alarm_type || null,
      items_summary: (payload as any).itemsSummary || (payload as any).items_summary || null,
      kot_id: (payload as any).kotId || (payload as any).kot_id || null,
      status: "active",
      claimed_by: null,
      claimed_by_name: null,
      claimed_at: null,
      resolved_by: null,
      resolved_at: null,
      escalation_level: 1,
      offered_to_user_id: payload.offeredToUserId || null,
      offer_id: payload.offerId || null,
      expires_at: payload.expiresAt || null,
      idempotency_key: (payload as any).idempotencyKey || null,
      seen_by: [],
      seen_at: null,
      snooze_until: null,
      snooze_until_by_user: {},
      decision_reason: (payload as any).decisionReason || null,
      job_state_at_trigger: (payload as any).jobStateAtTrigger || null,
      also_alerted_names: Array.isArray((payload as any).alsoAlertedNames) ? (payload as any).alsoAlertedNames : undefined,
      is_own_order: Boolean((payload as any).isOwnOrder),
      is_test: Boolean((payload as any).isTest),
      one_time: Boolean((payload as any).oneTime),
      created_at: now,
      updated_at: now
    };

    this.data.alarms.push(alarm);
    this.data.alarmEvents.push({
      id: "aev_" + crypto.randomUUID(),
      alarm_id: id,
      event_type: "triggered",
      payload: { title: alarm.title, urgency: alarm.urgency },
      created_at: now
    });
    this.save();
    return alarm;
  }

  claimAlarm(alarmId: string, userId: string, userName: string): { success: boolean; alarm?: AlarmRecord; alreadyClaimedBy?: string; error?: string } {
    const alarm = this.data.alarms.find(a => a.id === alarmId);
    if (!alarm) {
      return { success: false, error: "Alarm not found" };
    }
    // Atomic check: only "active" can be claimed
    if (alarm.status !== "active") {
      return {
        success: false,
        alreadyClaimedBy: alarm.claimed_by_name || "Another staff member",
        error: `Alarm was already claimed by ${alarm.claimed_by_name || "another staff member"}.`
      };
    }

    const now = new Date().toISOString();
    alarm.status = "claimed";
    alarm.claimed_by = userId;
    alarm.claimed_by_name = userName;
    alarm.claimed_at = now;
    alarm.updated_at = now;

    this.data.alarmEvents.push({
      id: "aev_" + crypto.randomUUID(),
      alarm_id: alarm.id,
      event_type: "claimed",
      actor_id: userId,
      payload: { claimedByName: userName },
      created_at: now
    });
    this.save();
    return { success: true, alarm };
  }

  resolveAlarm(alarmId: string, userId: string): { success: boolean; alarm?: AlarmRecord; error?: string } {
    const alarm = this.data.alarms.find(a => a.id === alarmId);
    if (!alarm) {
      return { success: false, error: "Alarm not found" };
    }
    const now = new Date().toISOString();
    alarm.status = "resolved";
    alarm.resolved_by = userId;
    alarm.resolved_at = now;
    alarm.updated_at = now;

    this.data.alarmEvents.push({
      id: "aev_" + crypto.randomUUID(),
      alarm_id: alarm.id,
      event_type: "resolved",
      actor_id: userId,
      payload: {},
      created_at: now
    });
    this.save();
    return { success: true, alarm };
  }

  escalateAlarms(): AlarmRecord[] {
    const now = Date.now();
    const escalated: AlarmRecord[] = [];

    for (const alarm of this.data.alarms) {
      if (alarm.status !== "active" || alarm.is_test) continue;
      // One-time call alarms ring once and never escalate/repeat
      if ((alarm as any).one_time) continue;
      // Do not escalate targeted routing-offer alarms directly (smart routing handles offer fallback & escalation)
      if (alarm.offer_id) continue;
      // Do not escalate alarms whose linked order or KOT is closed/cancelled/on hold
      if (alarm.kot_id) {
        const kot = this.findKotById(alarm.kot_id);
        if (!kot || !["new", "preparing", "ready"].includes(kot.status)) continue;
      }
      if (alarm.order_id) {
        const ord = this.findOrderById(alarm.order_id);
        if (!ord || ["cancelled", "rejected", "delivered", "settled", "on_hold"].includes(ord.status)) continue;
      }

      const elapsedSeconds = (now - new Date(alarm.created_at).getTime()) / 1000;

      // Tier 3: >= 300s (5 mins) -> Escalate to Manager & Reception (never Owner)
      if (elapsedSeconds >= 300 && alarm.escalation_level < 3) {
        alarm.escalation_level = 3;
        alarm.urgency = "critical";
        for (const role of ["manager", "reception"]) {
          if (!alarm.target_roles.includes(role)) alarm.target_roles.push(role);
        }
        alarm.updated_at = new Date().toISOString();
        this.data.alarmEvents.push({
          id: "aev_" + crypto.randomUUID(),
          alarm_id: alarm.id,
          event_type: "escalated",
          payload: { level: 3, reason: "Unclaimed after 5 minutes" },
          created_at: alarm.updated_at
        });
        escalated.push(alarm);
      }
      // Tier 2: >= 180s (3 mins) -> Escalation to Reception
      else if (elapsedSeconds >= 180 && alarm.escalation_level < 2) {
        alarm.escalation_level = 2;
        if (alarm.urgency === "low") alarm.urgency = "medium";
        if (!alarm.target_roles.includes("reception")) alarm.target_roles.push("reception");
        alarm.updated_at = new Date().toISOString();
        this.data.alarmEvents.push({
          id: "aev_" + crypto.randomUUID(),
          alarm_id: alarm.id,
          event_type: "escalated",
          payload: { level: 2, reason: "Unclaimed after 3 minutes" },
          created_at: alarm.updated_at
        });
        escalated.push(alarm);
      }
    }

    if (escalated.length > 0) {
      this.save();
    }
    return escalated;
  }

  // Stage 5 Guest Portal & Approvals
  approveOrder(orderId: string, managerId: string, managerName: string): { success: boolean; order?: OrderRecord; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };
    if (order.status !== "pending_approval") {
      return { success: false, error: "Order is not awaiting approval" };
    }

    const now = new Date().toISOString();
    order.status = "placed";
    order.approval_status = "approved";
    order.approved_by = managerName;
    order.approved_at = now;
    order.updated_at = now;

    // Post to folio now that it's approved
    if (order.target_type === "room" && order.stay_id) {
      const orderItems = this.data.orderItems.filter(oi => oi.order_id === order.id);
      for (const oi of orderItems) {
        this.data.folioCharges.push({
          id: "fc_" + crypto.randomUUID(),
          stay_id: order.stay_id,
          order_id: order.id,
          description: `${oi.item_name} (${order.order_number})`,
          category: "Food",
          quantity: oi.quantity,
          unit_rate_paise: oi.unit_price_paise,
          tax_percent: oi.tax_percent ?? 0,
          total_paise: oi.total_paise,
          created_at: now
        });
      }
    }

    this.save();
    return { success: true, order };
  }

  declineOrder(orderId: string, managerId: string, reason?: string): { success: boolean; order?: OrderRecord; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };
    const now = new Date().toISOString();
    order.status = "cancelled";
    order.approval_status = "declined";
    order.notes = reason ? `${order.notes || ""} [Declined: ${reason}]` : order.notes;
    order.updated_at = now;
    this.save();
    return { success: true, order };
  }

  createGuestPortalToken(stayId: string, roomNumber: string, guestName: string, mobile: string): GuestPortalTokenRecord {
    const existing = this.data.guestPortalTokens.find(t => t.stay_id === stayId);
    if (existing) return existing;

    const token = "stk_" + roomNumber + "_" + crypto.randomUUID().substring(0, 8);
    const rec: GuestPortalTokenRecord = {
      id: "gpt_" + crypto.randomUUID(),
      stay_id: stayId,
      room_number: roomNumber,
      token,
      guest_name: guestName,
      mobile,
      expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      created_at: new Date().toISOString()
    };
    this.data.guestPortalTokens.push(rec);
    this.save();
    return rec;
  }

  findGuestPortalToken(token: string): GuestPortalTokenRecord | undefined {
    return this.data.guestPortalTokens.find(t => t.token === token);
  }

  findGuestPortalTokenByRoom(roomNumber: string): GuestPortalTokenRecord | undefined {
    return this.data.guestPortalTokens.find(t => t.room_number === roomNumber);
  }

  createServiceRequest(
    stayId: string,
    roomNumber: string,
    requestType: "water" | "cleaning" | "linen" | "luggage" | "other",
    notes?: string
  ): PortalServiceRequestRecord {
    const rec: PortalServiceRequestRecord = {
      id: "psr_" + crypto.randomUUID(),
      stay_id: stayId,
      room_number: roomNumber,
      request_type: requestType,
      notes: notes || null,
      status: "pending",
      created_at: new Date().toISOString()
    };
    this.data.portalServiceRequests.push(rec);
    this.save();
    return rec;
  }

  getServiceRequests(): PortalServiceRequestRecord[] {
    return this.data.portalServiceRequests;
  }

  reset() {
    this.data = {
      ...this.data,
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
      companies: [],
      groupRooms: [],
      groupGuests: [],
      groupPaymentSchedule: [],
      groupFolioRules: [],
      groupStatusHistory: [],
      groupDocuments: [],
      setMenus: [],
      setMenuItems: [],
      serviceCatalogue: [],
      groupMeals: [],
      groupMealItems: [],
      groupServices: [],
      groupTasks: [],
      groupMembers: [],
      memberDocuments: [],
      memberUploadLinks: [],
      invoiceSections: [],
      stays: [],
      stayOccupants: [],
      complianceTasks: [],
      menuCategories: [],
      menuItems: [],
      menuVariants: [],
      menuItemOptions: [],
      menuModifiers: [],
      menuPriceHistory: [],
      scheduledPriceChanges: [],
      menuNotices: [],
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
      housekeepingTasks: [],
      staffShifts: [],
      settingHistory: [],
      taxCategories: [],
      accommodationSlabs: [],
      servicesCatalogue: [],
      roomItemCatalogue: [],
      roomBlocks: [],
      calendarAlerts: [],
      emailLogs: [],
      reportsOtpChallenges: [],
      reportsUnlockSessions: [],
      kots: [],
      orderStatusHistory: [],
      guestPortalSessions: [],
      verificationAttempts: [],
      roomUnverifiedLocks: [],
      staffStatuses: [],
      staffLoads: [],
      workQueue: [],
      jobOffers: [],
      jobAssignments: [],
      alarmDeliveries: [],
      staffPushDevices: [],
      tableAssignments: [],
      tableReservations: [],
      inventoryCategories: [],
      inventoryItems: [],
      unitConversions: [],
      recipes: [],
      recipeVersions: [],
      recipeLines: [],
      stockBatches: [],
      stockLedger: [],
      stockReservations: [],
      suppliers: [],
      purchaseReceipts: [],
      purchaseLines: [],
      supplierPayments: [],
      stockCounts: [],
      stockCountLines: [],
      wastageRecords: [],
      inventoryAlerts: [],
      ingredientPriceHistory: [],
      inventorySettings: undefined,
      stayExtensions: [],
      scheduledRoomMoves: [],
      orderEdits: [],
      orderIssues: [],
      quickMessages: [],
      shiftHandoverNotes: [],
      tips: [],
      waiterFavouriteItems: [],
      orderDraftKeys: [],
      waiterCashCollections: [],
      lostAndFoundItems: [],
      linenRequests: [],
      settlementBills: [],
      checkoutInvoices: [],
      reportExclusions: []
    };
    this.orderSequence = 0;
    this.invoiceSequence = 0;
    this.invoiceSequenceByFy.clear();
    this.save();
  }

  // Helper to format ISO date to DD.MM.YYYY
  formatDateDMY(isoDateString?: string | null): string {
    if (!isoDateString) return "";
    const date = new Date(isoDateString);
    if (isNaN(date.getTime())) return isoDateString;
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const year = date.getFullYear();
    return `${day}.${month}.${year}`;
  }

  private nextOrderNumber(todayStr: string): string {
    const prefix = `KOT-${todayStr}-`;
    let maxSeq = this.orderSequence;
    for (const o of this.data.orders || []) {
      const num = String(o.order_number || "");
      if (num.startsWith(prefix)) {
        const seq = parseInt(num.slice(prefix.length), 10);
        if (Number.isFinite(seq) && seq > maxSeq) {
          maxSeq = seq;
        }
      }
    }
    this.orderSequence = maxSeq + 1;
    return `${prefix}${String(this.orderSequence).padStart(3, "0")}`;
  }

  // Calculate Indian Financial Year in IST (e.g. "2026-27")
  getFinancialYear(date: Date = new Date()): string {
    const istIso = formatIstDateIso(date);
    const year = Number(istIso.slice(0, 4));
    const month = Number(istIso.slice(5, 7)) - 1; // 0 is January, 3 is April
    if (month >= 3) {
      const nextYearShort = (year + 1).toString().slice(-2);
      return `${year}-${nextYearShort}`;
    } else {
      const curYearShort = year.toString().slice(-2);
      return `${year - 1}-${curYearShort}`;
    }
  }

  // Sequential gap-free invoice number generator for Indian FY (e.g. CV/2026-27/000001)
  getNextInvoiceSequence(financialYear: string): { invoiceNumber: string; sequenceNumber: number } {
    const existingForFY = this.data.invoices.filter(i => i.financial_year === financialYear);
    let maxSeq = 0;
    for (const inv of existingForFY) {
      if (inv.sequence_number > maxSeq) {
        maxSeq = inv.sequence_number;
      }
    }
    const prevInFy = this.invoiceSequenceByFy.get(financialYear) || 0;
    const nextSeq = Math.max(maxSeq, prevInFy) + 1;
    this.invoiceSequence = nextSeq;
    this.invoiceSequenceByFy.set(financialYear, nextSeq);
    const formattedSeq = String(nextSeq).padStart(6, "0");
    const invoiceNumber = `CV/${financialYear}/${formattedSeq}`;
    return { invoiceNumber, sequenceNumber: nextSeq };
  }

  public formatIstClockTime(isoOrDate?: string | null): string {
    if (!isoOrDate) return "";
    const d = new Date(isoOrDate);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(d);
  }

  // Get Folio summary for a room
  getFolioForRoom(roomNumber: string) {
    const stay = this.findActiveStayByRoomNumber(roomNumber);
    if (!stay) {
      return null;
    }
    const room = this.findRoomByNumber(roomNumber);
    const roomType = room ? this.findRoomTypeById(room.room_type_id) : undefined;
    const groupBooking = this.data.groupBookings.find(g => g.id === ((stay as any).group_booking_id ?? null));
    const leadGuest = groupBooking ? this.findGuestById(groupBooking.lead_guest_id) : undefined;
    const occupants = this.data.stayOccupants
      .filter(o => o.stay_id === stay.id)
      .map(o => {
        const g = this.findGuestById(o.guest_id);
        return { ...o, guest: g };
      });

    const isHourly = stay.stay_type === "hourly";
    // Calculate nights (0 for hourly)
    const checkInTime = new Date(stay.check_in_date).getTime();
    const checkOutTime = new Date(stay.check_out_date).getTime();
    const diffDays = Math.round((checkOutTime - checkInTime) / (1000 * 60 * 60 * 24));
    const nights = isHourly ? 0 : Math.max(1, isNaN(diffDays) ? 1 : diffDays);

    // Accommodation charge
    const roomRatePaise = ((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0);
    const roomChargesPaise = isHourly ? (roomRatePaise || 0) : (roomRatePaise || 0) * nights;

    // Extra bed charge
    const bedChargesPaise = ((stay as any).bed_charge_paise ?? 0) * (stay.bed_charge_mode === "daily" ? Math.max(1, nights) : 1);

    // Other charge
    const otherChargesPaise = ((stay as any).other_charge_paise ?? 0) * (stay.other_charge_mode === "daily" ? Math.max(1, nights) : 1);

    // F&B orders charged to room
    const foodOrders = this.data.orders.filter(
      o =>
        (o.stay_id === stay.id || (!o.stay_id && o.room_number === roomNumber)) &&
        o.payment_status === "charged_to_room" &&
        o.status !== "cancelled" &&
        o.status !== "rejected" &&
        !(o as any).settled_in_invoice_id
    );
    const foodOrderIds = new Set(foodOrders.map(o => o.id));
    const foodTotalPaise = foodOrders.reduce((sum, o) => sum + o.total_paise, 0);

    // Additional folio charges (includes hourly extensions, late checkout, room upgrades; excludes duplicate food charges & date extensions already in nights)
    const extraFolio = this.data.folioCharges.filter(f => {
      if (f.stay_id !== stay.id) return false;
      if (f.order_id && (foodOrderIds.has(f.order_id) || (f as any).charge_type === "food" || f.category === "Food")) {
        return false;
      }
      if (String(f.description || "").startsWith("Stay Extension (") && (f as any).tax_category === "accommodation") {
        return false;
      }
      return true;
    });
    const extraFolioPaise = extraFolio.reduce((sum, f) => sum + (f.total_paise ?? (f as any).amount_paise ?? 0), 0);

    const subtotalPaise = roomChargesPaise + bedChargesPaise + otherChargesPaise + foodTotalPaise + extraFolioPaise;
    const perNightRatePaise = isHourly
      ? (roomRatePaise || 0)
      : ((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0);
    const stayGstRateMode: GstRateMode = ((stay as any).gst_rate_mode as GstRateMode) || "auto";
    const explicitStayGst = stayGstRateMode !== "auto"
      ? parseGstOverridePercent(stayGstRateMode, (stay as any).gst_override_percent)
      : null;
    const isWithoutGst = isWithoutGstMode(stayGstRateMode, explicitStayGst);
    const roomGstPercent = isWithoutGst
      ? 0
      : explicitStayGst !== null
        ? explicitStayGst
        : this.getEffectiveTaxRate(isHourly ? "hourly_stay" : "room_accommodation", perNightRatePaise);
    const foodGstPercent = isWithoutGst ? 0 : this.getEffectiveTaxRate("restaurant_food", foodTotalPaise || 100);
    const accommodationTaxablePaise = roomChargesPaise + bedChargesPaise + otherChargesPaise + extraFolioPaise;
    const roomTaxSplit = splitGstAmount(accommodationTaxablePaise, roomGstPercent);
    const foodTaxSplit = splitGstAmount(foodTotalPaise, foodGstPercent);

    let cgstPaise = roomTaxSplit.cgstPaise + foodTaxSplit.cgstPaise;
    let sgstPaise = roomTaxSplit.sgstPaise + foodTaxSplit.sgstPaise;
    if (isHourly) {
      const taxRes = computeGstTaxes(
        [{
          description: `Hourly Stay - Room ${roomNumber}`,
          categoryId: "hourly_stay",
          unitPricePaise: subtotalPaise,
          quantity: 1,
          isInclusive: stay.gst_mode === "inclusive",
          itemOverridePercent: isWithoutGst ? 0 : (explicitStayGst ?? undefined),
          declaredTariffPerRoomPerNightPaise: subtotalPaise
        }],
        this.getGstEngineConfig(),
        this.getTaxCategories(),
        this.getAccommodationSlabs()
      );
      cgstPaise = taxRes.cgstTotalPaise;
      sgstPaise = taxRes.sgstTotalPaise;
    }
    const totalGstPaise = cgstPaise + sgstPaise;

    const extPaidPaise = (this.data.externalPayments || [])
      .filter(
        (p: any) =>
          p.stay_id === stay.id &&
          p.status === "captured" &&
          String(p.notes || "").startsWith("Extension payment")
      )
      .reduce((sum: number, p: any) => sum + Number(p.amount_paise || 0), 0);
    const advancePaidPaise = (groupBooking?.advance_paid_paise || 0) + extPaidPaise;
    const balanceDuePaise = Math.max(0, subtotalPaise + totalGstPaise - advancePaidPaise);
    const extensions = (this.data.hourlyExtensions || []).filter(e => e.stay_id === stay.id);
    const priceHistory = (this.data.stayPriceHistory || []).filter(p => p.stay_id === stay.id);

    return {
      stay,
      room,
      roomType,
      leadGuest,
      occupants,
      nights,
      isHourly,
      hoursBooked: stay.hours_booked || 0,
      checkInTimeIst: this.formatIstClockTime(stay.expected_check_in_at),
      checkOutTimeIst: this.formatIstClockTime(stay.expected_check_out_at),
      extensions,
      priceHistory,
      roomChargesPaise,
      bedChargesPaise,
      otherChargesPaise,
      foodOrders,
      foodTotalPaise,
      extraFolio,
      perNightRatePaise,
      roomGstPercent,
      foodGstPercent,
      accommodationTaxablePaise,
      gstMode: stayGstRateMode,
      gstOverridePercent: explicitStayGst,
      subtotalPaise,
      cgstPaise,
      sgstPaise,
      totalGstPaise,
      advancePaidPaise,
      balanceDuePaise
    };
  }

  // Settle bill and generate sequential GST tax invoice
  settleFolio(payload: SettleBillPayload, staffUserId: string): InvoiceDTO {
    const stay = this.data.stays.find(s => s.id === payload.stayId);
    if (!stay) {
      throw new Error(`Active stay with id ${payload.stayId} not found`);
    }
    const room = this.findRoomByNumber(stay.room_number);
    const roomType = room ? this.findRoomTypeById(room.room_type_id) : undefined;
    const groupBooking = this.data.groupBookings.find(g => g.id === ((stay as any).group_booking_id ?? null));
    const leadGuest = groupBooking ? this.findGuestById(groupBooking.lead_guest_id) : undefined;
    const occupants = this.data.stayOccupants.filter(o => o.stay_id === stay.id);

    const isHourly = stay.stay_type === "hourly";
    // Calculate nights
    const checkInTime = new Date(stay.check_in_date).getTime();
    const checkOutTime = new Date(stay.check_out_date).getTime();
    const diffDays = Math.round((checkOutTime - checkInTime) / (1000 * 60 * 60 * 24));
    const nights = isHourly ? 0 : Math.max(1, isNaN(diffDays) ? 1 : diffDays);

    const roomTypeName = roomType?.name || (room?.floor === 1 ? "Deluxe Room" : "Executive Suite");
    const checkInFormatted = this.formatDateDMY(stay.check_in_date);
    const checkOutFormatted = this.formatDateDMY(stay.check_out_date);
    const checkInClock = this.formatIstClockTime(stay.expected_check_in_at) || "12:00";
    const checkOutClock = this.formatIstClockTime(stay.expected_check_out_at) || "15:00";

    const payloadOverride = parseGstOverridePercent(payload.gstMode, payload.gstOverridePercent);
    const stayGstModeStored: GstRateMode = ((stay as any).gst_rate_mode as GstRateMode) || "auto";
    const stayOverride =
      payload.gstMode !== "auto" &&
        payloadOverride === null &&
        stayGstModeStored !== "auto"
        ? parseGstOverridePercent(stayGstModeStored, (stay as any).gst_override_percent)
        : null;
    const effectiveOverrideRate = payload.gstMode === "auto" ? null : (payloadOverride ?? stayOverride);
    const effectiveGstMode = normalizeGstRateMode(
      payload.gstMode ?? stayGstModeStored,
      effectiveOverrideRate
    );
    const isWithoutGst = isWithoutGstMode(effectiveGstMode, effectiveOverrideRate);

    (stay as any).gst_rate_mode = effectiveGstMode;
    (stay as any).gst_override_percent = effectiveGstMode === "auto" ? null : effectiveOverrideRate;

    // Build Line Items
    const items: InvoiceItemDTO[] = [];

    if (isHourly) {
      const hoursVal = stay.hours_booked || 3;
      const hoursLabel = `${hoursVal} hour${hoursVal === 1 ? "" : "s"}`;
      const hourlyBasePaise = ((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0);
      const hourlyTax = computeGstTaxes(
        [{
          description: `Hourly Stay – Room ${stay.room_number} – ${hoursLabel} (${checkInClock} to ${checkOutClock}, ${checkInFormatted})`,
          categoryId: "hourly_stay",
          unitPricePaise: hourlyBasePaise,
          quantity: 1,
          isInclusive: stay.gst_mode === "inclusive",
          itemOverridePercent: isWithoutGst ? 0 : (effectiveOverrideRate ?? undefined),
          declaredTariffPerRoomPerNightPaise: hourlyBasePaise
        }],
        this.getGstEngineConfig(),
        this.getTaxCategories(),
        this.getAccommodationSlabs()
      );
      const line = hourlyTax.lines[0];
      items.push({
        description: `Hourly Stay – Room ${stay.room_number} – ${hoursLabel} (${checkInClock} to ${checkOutClock}, ${checkInFormatted})`,
        subtext: `${roomTypeName} • Day-Use (${checkInClock} – ${checkOutClock})`,
        ratePaise: line ? line.taxableAmountPaise : hourlyBasePaise,
        quantity: 1,
        amountPaise: line ? line.taxableAmountPaise : hourlyBasePaise,
        taxRatePercent: isWithoutGst ? 0 : (line ? line.ratePercent : (stay.gst_percent ?? 5)),
        sacCode: line?.sacCode || "996311",
        cgstPaise: isWithoutGst ? 0 : (line?.cgstPaise || 0),
        sgstPaise: isWithoutGst ? 0 : (line?.sgstPaise || 0)
      } as any);

      // Include any folioCharges (e.g. hourly extensions or manual overtime; exclude duplicate food charges & date extensions)
      const extraFolio = this.data.folioCharges.filter(f => {
        if (f.stay_id !== stay.id) return false;
        if (f.order_id && ((f as any).charge_type === "food" || f.category === "Food")) return false;
        if (String(f.description || "").startsWith("Stay Extension (") && (f as any).tax_category === "accommodation") return false;
        return true;
      });
      for (const fc of extraFolio) {
        const amt = fc.total_paise ?? (fc as any).amount_paise ?? 0;
        items.push({
          description: fc.description,
          subtext: "Hourly extension / overtime",
          ratePaise: fc.unit_price_paise || amt,
          quantity: fc.quantity || 1,
          amountPaise: amt
        });
      }
    } else {
      // Accommodation item matching authentic invoice format
      const extraBedNote = ((stay as any).bed_charge_paise ?? 0) > 0 ? " (with 01 Extra Bed)" : "";
      items.push({
        description: `Accommodation Charges — ${roomTypeName}`,
        subtext: `01 ${roomTypeName}${extraBedNote} × ${nights} Night (${checkInFormatted} to ${checkOutFormatted})`,
        ratePaise: ((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0),
        quantity: nights,
        amountPaise: ((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0) * nights,
        sacCode: "996311"
      });

      // Include non-food, non-date-extension folioCharges (e.g. Late Check-out Fee, Room Move difference)
      const extraOvernightFolio = this.data.folioCharges.filter(f => {
        if (f.stay_id !== stay.id) return false;
        if (f.order_id || (f as any).charge_type === "food" || f.category === "Food") return false;
        if (String(f.description || "").startsWith("Stay Extension (") && (f as any).tax_category === "accommodation") return false;
        return true;
      });
      for (const fc of extraOvernightFolio) {
        const qty = fc.quantity || 1;
        const amt = fc.total_paise ?? (fc as any).amount_paise ?? 0;
        items.push({
          description: fc.description,
          subtext: fc.category || "Additional stay charge",
          ratePaise: (fc as any).unit_rate_paise ?? fc.unit_price_paise ?? amt,
          quantity: qty,
          amountPaise: amt,
          taxRatePercent: typeof (fc as any).tax_percent === "number" ? (fc as any).tax_percent : undefined
        } as any);
      }
    }

    if (((stay as any).bed_charge_paise ?? 0) > 0) {
      const bedQty = stay.bed_charge_mode === "daily" ? nights : 1;
      items.push({
        description: `Extra Bed Charges`,
        subtext: `01 Extra Bed × ${bedQty} ${bedQty > 1 ? "Nights" : "Night"} (${checkInFormatted} to ${checkOutFormatted})`,
        ratePaise: ((stay as any).bed_charge_paise ?? 0),
        quantity: bedQty,
        amountPaise: ((stay as any).bed_charge_paise ?? 0) * bedQty
      });
    }

    if (((stay as any).other_charge_paise ?? 0) > 0) {
      const otherQty = stay.other_charge_mode === "daily" ? nights : 1;
      items.push({
        description: `Additional Amenities / Charges`,
        subtext: `Room Amenities (${checkInFormatted} to ${checkOutFormatted})`,
        ratePaise: ((stay as any).other_charge_paise ?? 0),
        quantity: otherQty,
        amountPaise: ((stay as any).other_charge_paise ?? 0) * otherQty
      });
    }

    // Extra manual charges from settlement modal (e.g. Driver Room, Laundry, Banquet)
    if (payload.extraCharges && payload.extraCharges.length > 0) {
      for (const ec of payload.extraCharges) {
        items.push({
          description: ec.description,
          subtext: (ec as any).subtext || undefined,
          ratePaise: ec.ratePaise,
          quantity: ec.quantity,
          amountPaise: ec.ratePaise * ec.quantity
        });
      }
    }

    // F&B orders charged to room
    const foodOrders = this.data.orders.filter(
      o =>
        (o.stay_id === stay.id || (!o.stay_id && o.room_number === stay.room_number)) &&
        o.payment_status === "charged_to_room" &&
        o.status !== "cancelled" &&
        o.status !== "rejected" &&
        !(o as any).settled_in_invoice_id
    );
    for (const fo of foodOrders) {
      const orderItems = this.data.orderItems.filter(oi => oi.order_id === fo.id);
      items.push({
        description: `Restaurant Dining (Order #${fo.order_number})`,
        subtext: `${orderItems.length} items billed to Room ${stay.room_number}`,
        ratePaise: fo.subtotal_paise || fo.total_paise || 0,
        quantity: 1,
        amountPaise: fo.subtotal_paise || fo.total_paise || 0
      });
    }

    // Subtotal
    const subtotalPaise = items.reduce((sum, item) => sum + item.amountPaise, 0);

    // Dynamic GST: <= ₹7,000/night -> 5% (2.5% + 2.5%), > ₹7,000/night -> 18% (9% + 9%), or manual override / Without GST (0%)
    const perNightTariffPaise = stay.stay_type === "hourly"
      ? ((stay as any).manual_total_paise ?? stay.rate_paise ?? (items[0]?.amountPaise || 0))
      : ((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0);
    const autoRoomGstRate = this.getEffectiveTaxRate(
      stay.stay_type === "hourly" ? "hourly_stay" : "room_accommodation",
      perNightTariffPaise
    );
    const roomGstRate = isWithoutGst ? 0 : (effectiveOverrideRate !== null ? effectiveOverrideRate : autoRoomGstRate);
    const foodGstRate = isWithoutGst ? 0 : this.getEffectiveTaxRate("restaurant_food", 100);

    const rateBuckets = new Map<number, number>();
    for (const it of items) {
      const isFood = typeof it.description === "string" && it.description.startsWith("Restaurant Dining (Order #");
      const matchedExtra = (payload.extraCharges || []).find(
        ec => ec.description === it.description && ec.ratePaise === it.ratePaise && ec.quantity === it.quantity
      );
      let itemRate: number;
      if (isWithoutGst) {
        itemRate = 0;
      } else if (matchedExtra && typeof matchedExtra.taxRatePercent === "number") {
        itemRate = matchedExtra.taxRatePercent;
      } else if (isFood) {
        itemRate = typeof (it as any).taxRatePercent === "number" ? (it as any).taxRatePercent : foodGstRate;
      } else if (effectiveOverrideRate !== null) {
        itemRate = effectiveOverrideRate;
      } else if (typeof (it as any).taxRatePercent === "number") {
        itemRate = (it as any).taxRatePercent;
      } else {
        itemRate = roomGstRate;
      }
      (it as any).sacCode = (it as any).sacCode || (isFood ? "996331" : "996311");
      (it as any).taxRatePercent = itemRate;
      const lineSplit = splitGstAmount(it.amountPaise, itemRate);
      (it as any).cgstPaise = lineSplit.cgstPaise;
      (it as any).sgstPaise = lineSplit.sgstPaise;
      (it as any).igstPaise = lineSplit.igstPaise;
      rateBuckets.set(itemRate, (rateBuckets.get(itemRate) || 0) + it.amountPaise);
    }

    let cgstPaise = 0;
    let sgstPaise = 0;
    for (const [ratePct, taxableAmt] of rateBuckets.entries()) {
      const bucketSplit = splitGstAmount(taxableAmt, ratePct);
      cgstPaise += bucketSplit.cgstPaise;
      sgstPaise += bucketSplit.sgstPaise;
    }
    const igstPaise = 0;

    const guestChargesPaise = 0;
    const cancellationChargesPaise = 0;
    const extPaidPaise = (this.data.externalPayments || [])
      .filter(
        (p: any) =>
          p.stay_id === stay.id &&
          p.status === "captured" &&
          String(p.notes || "").startsWith("Extension payment")
      )
      .reduce((sum: number, p: any) => sum + Number(p.amount_paise || 0), 0);
    const advancePaise = payload.advanceDeductedPaise !== undefined
      ? payload.advanceDeductedPaise
      : (groupBooking?.advance_paid_paise || 0) + extPaidPaise;

    const totalBeforeAdvance = subtotalPaise + cgstPaise + sgstPaise + guestChargesPaise;
    const totalReceiptPaise = Math.max(0, totalBeforeAdvance - advancePaise - cancellationChargesPaise);
    const totalInWords = convertPaiseToWords(totalReceiptPaise);

    const isSplitMode = String(payload.paymentMode || "").toLowerCase() === "split";
    const rawSplit = payload.splitPayment ?? (
      (payload as any).cashPaise !== undefined ||
        (payload as any).upiPaise !== undefined ||
        (payload as any).cardPaise !== undefined
        ? {
          cashPaise: (payload as any).cashPaise,
          upiPaise: (payload as any).upiPaise,
          cardPaise: (payload as any).cardPaise
        }
        : null
    );
    const validatedSplit = isSplitMode ? validateSplitPayment(totalReceiptPaise, rawSplit) : null;
    const resolvedPaymentMode = isSplitMode ? "split" : payload.paymentMode;

    // Financial year and sequential gap-free invoice number
    const today = new Date();
    const financialYear = this.getFinancialYear(today);
    const { invoiceNumber, sequenceNumber } = this.getNextInvoiceSequence(financialYear);

    // Retrieve authentic hotel branding from system settings
    const settings = this.getSettings();
    const getVal = (key: string, fallback: string) => {
      const match = settings.find(s => s.key === key);
      if (!match) return fallback;
      try { return JSON.parse(match.value); } catch { return match.value; }
    };

    const hotelName = getVal("hotel_name", "Hotel Coastal View Manage by Ani's");
    const hotelAddress = getVal("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
    const hotelPhones = getVal("contact_phone", "78120 27551, +91 96205 36361");
    const hotelEmail = getVal("contact_email", "coastalviewbyanis@gmail.com");
    const hotelGstin = getVal("gstin", "19BDJPD6308M1Z9");
    const checkoutTime = getVal("checkout_time", "9:30 A.M.");

    // Under-18 guests are never the bill customer
    const matchingMinor = occupants.find(o => {
      const g = this.findGuestById(o.guest_id);
      return g && (g.is_under_18 || (g.age !== null && Number(g.age) < 18)) && g.full_name.toLowerCase() === (payload.customerName || "").trim().toLowerCase();
    });
    if (matchingMinor) {
      throw new Error("Under-18 guests are never the bill customer. Billing must be in the name of the lead adult guest.");
    }

    const customerName = payload.customerName || leadGuest?.full_name || "Valued Guest";
    const customerMobile = payload.customerMobile || leadGuest?.mobile || "";
    const customerGstin = isWithoutGst ? "" : (payload.customerGstin || (leadGuest as any)?.gstin || "");

    if (payload.customerGstin || (payload.customerName && payload.customerName !== leadGuest?.full_name)) {
      this.insertAuditLog({
        id: "aud_" + crypto.randomUUID(),
        user_id: staffUserId || null,
        action: "invoice:bill_to_updated",
        entity_type: "invoice",
        entity_id: invoiceNumber,
        reason: `Bill-to set to '${customerName}' (GSTIN: ${customerGstin || "N/A"})`,
        created_at: today.toISOString()
      });
    }
    const paxCount = Math.max(1, occupants.length);
    const noOfPax = (payload as any).noOfPax || `${paxCount} ${paxCount > 1 ? "Persons" : "Person"}`;
    const totalRooms = `01 Room (${roomTypeName})`;

    const invoiceDateFormatted = this.formatDateDMY(today.toISOString());

    const invoiceRecord: any = {
      id: "inv_" + crypto.randomUUID(),
      invoice_number: invoiceNumber,
      financial_year: financialYear,
      sequence_number: sequenceNumber,
      stay_id: stay.id,
      group_booking_id: ((stay as any).group_booking_id ?? null),
      room_number: stay.room_number,
      checkout_type: "individual",
      customer_name: customerName,
      customer_mobile: customerMobile,
      customer_gstin: customerGstin || null,
      no_of_pax: noOfPax,
      total_rooms: totalRooms,
      invoice_date: invoiceDateFormatted,
      check_in_date: checkInFormatted,
      check_out_date: checkOutFormatted,
      stay_type: stay.stay_type || "overnight",
      check_in_time: checkInClock,
      check_out_time: checkOutClock,
      hours_booked: stay.hours_booked || undefined,
      nights,
      items,
      subtotal_paise: subtotalPaise,
      cgst_paise: cgstPaise,
      sgst_paise: sgstPaise,
      igst_paise: igstPaise,
      advance_paise: advancePaise,
      guest_charges_paise: guestChargesPaise,
      cancellation_charges_paise: cancellationChargesPaise,
      total_receipt_paise: totalReceiptPaise,
      total_in_words: totalInWords,
      payment_mode: resolvedPaymentMode,
      split_payment: validatedSplit,
      payment_reference: payload.paymentReference || null,
      payment_status: "PAID",
      hotel_name: hotelName,
      hotel_address: hotelAddress,
      hotel_phones: hotelPhones,
      hotel_email: hotelEmail,
      hotel_gstin: isWithoutGst ? "" : hotelGstin,
      gst_rate_mode: effectiveGstMode,
      is_without_gst: isWithoutGst,
      document_title: isWithoutGst ? "INVOICE" : "GST INVOICE",
      checkout_time: checkoutTime,
      settled_by: staffUserId,
      created_at: today.toISOString()
    };

    this.data.invoices.push(invoiceRecord);
    for (const fo of foodOrders) {
      (fo as any).settled_in_invoice_id = invoiceRecord.id;
    }
    this.recordCheckoutInvoice(invoiceRecord, {
      roomNumber: stay.room_number,
      checkoutType: "individual",
      settledBy: staffUserId
    });

    // Update Stay status to checked_out
    stay.status = "checked_out";
    stay.actual_check_out_at = today.toISOString();

    // Sync linked reservation & reservationRooms to checked_out
    const linkedReservationIds = new Set<string>();
    if ((stay as any).reservation_id) {
      linkedReservationIds.add((stay as any).reservation_id);
    }
    const matchedRRs = (this.data.reservationRooms || []).filter(rr => {
      if (rr.reservation_id && linkedReservationIds.has(rr.reservation_id) && rr.room_id === stay.room_id) {
        return true;
      }
      if (
        !(stay as any).reservation_id &&
        rr.room_id === stay.room_id &&
        (rr.status === "checked_in" || rr.status === "confirmed") &&
        rr.check_in_date === stay.check_in_date
      ) {
        return true;
      }
      return false;
    });
    for (const rr of matchedRRs) {
      if (rr.status !== "cancelled") {
        rr.status = "checked_out";
        linkedReservationIds.add(rr.reservation_id);
      }
    }
    for (const resId of linkedReservationIds) {
      const resObj = (this.data.reservations || []).find(r => r.id === resId);
      if (!resObj || resObj.status === "cancelled") continue;
      const nonCancelled = (this.data.reservationRooms || []).filter(
        rr => rr.reservation_id === resId && rr.status !== "cancelled"
      );
      if (nonCancelled.length === 0 || nonCancelled.every(rr => rr.status === "checked_out")) {
        resObj.status = "checked_out";
        resObj.updated_at = today.toISOString();
      }
    }
    for (const ob of (this.data.onlineBookingRequests || []) as any[]) {
      if (
        ((ob.assigned_reservation_id && linkedReservationIds.has(ob.assigned_reservation_id)) ||
          (room && ob.assigned_room_id === room.id && ob.check_in_date === stay.check_in_date)) &&
        ob.status === "checked_in"
      ) {
        ob.status = "checked_out";
        ob.updated_at = today.toISOString();
      }
    }
    this.syncGroupCheckoutForStay(stay, today.toISOString(), staffUserId, linkedReservationIds);
    if (reminderCancelHook) {
      try {
        reminderCancelHook(stay.id, "guest_checked_out");
      } catch (e) {
        console.error("Failed to cancel reminders on checkout:", e);
      }
    }

    // Transition room to dirty status via central rule (creates 1 task + dispatches routing/alarm)
    if (room) {
      this.transitionRoomToDirty(room.id, {
        changedBy: staffUserId,
        reason: `Guest checked out, folio settled (Invoice: ${invoiceNumber})`,
        source: "checkout",
        taskType: "checkout"
      });
    }

    // Expire active portal tokens
    const tokens = this.data.guestPortalTokens.filter(t => t.stay_id === stay.id);
    for (const t of tokens) {
      t.expires_at = today.toISOString();
    }

    // Audit log
    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "checkout_folio_settled",
      entity_type: "invoice",
      entity_id: invoiceRecord.id,
      after_state: JSON.stringify({
        invoiceNumber,
        roomNumber: stay.room_number,
        totalReceiptPaise,
        paymentMode: resolvedPaymentMode,
        splitPayment: validatedSplit
      }),
      reason: `Folio settled for Room ${stay.room_number}`,
      created_at: today.toISOString()
    });

    this.save();

    return {
      id: invoiceRecord.id,
      invoiceNumber: invoiceRecord.invoice_number,
      invoiceDate: invoiceRecord.invoice_date,
      customerName: invoiceRecord.customer_name,
      customerMobile: invoiceRecord.customer_mobile,
      noOfPax: invoiceRecord.no_of_pax,
      totalRooms: invoiceRecord.total_rooms,
      gstin: isWithoutGst ? "" : (invoiceRecord.customer_gstin || hotelGstin),
      customerGstin: isWithoutGst ? undefined : (invoiceRecord.customer_gstin || undefined),
      checkInDate: invoiceRecord.check_in_date,
      checkOutDate: invoiceRecord.check_out_date,
      nights: invoiceRecord.nights,
      items: invoiceRecord.items,
      subtotalPaise: invoiceRecord.subtotal_paise,
      cgstPaise: invoiceRecord.cgst_paise,
      sgstPaise: invoiceRecord.sgst_paise,
      igstPaise: invoiceRecord.igst_paise,
      advancePaise: invoiceRecord.advance_paise,
      guestChargesPaise: invoiceRecord.guest_charges_paise,
      cancellationChargesPaise: invoiceRecord.cancellation_charges_paise,
      totalReceiptPaise: invoiceRecord.total_receipt_paise,
      totalInWords: invoiceRecord.total_in_words,
      paymentMode: invoiceRecord.payment_mode,
      splitPayment: invoiceRecord.split_payment || null,
      hotelName,
      hotelAddress,
      hotelPhones,
      hotelEmail,
      hotelGstin: isWithoutGst ? "" : hotelGstin,
      gstRateMode: effectiveGstMode,
      isWithoutGst,
      documentTitle: invoiceRecord.document_title,
      checkoutTime,
      logoUrl: "/coastal-view-logo.jpg"
    };
  }

  // Stage 8: Dynamic availability and quote for external website integration
  getWebsiteAvailability(checkInDate: string, checkOutDate: string, guests?: number, roomTypeId?: string) {
    const checkInTime = new Date(checkInDate).getTime();
    const checkOutTime = new Date(checkOutDate).getTime();
    const diffDays = Math.round((checkOutTime - checkInTime) / (1000 * 60 * 60 * 24));
    const nights = Math.max(1, isNaN(diffDays) ? 1 : diffDays);

    const roomTypes = this.getRoomTypes();
    const allRooms = this.getRooms();

    const results = [];

    for (const rt of roomTypes) {
      if (roomTypeId && rt.id !== roomTypeId) continue;

      // Find all physical rooms for this type that are not blocked or under maintenance
      const roomsOfType = allRooms.filter(r => r.room_type_id === rt.id && r.status !== "blocked" && r.status !== "maintenance");

      // Check date availability against exclusion guard
      const availableRooms = roomsOfType.filter(room => this.isRoomAvailableForStay(room.id, checkInDate, checkOutDate));

      const baseRatePaise = rt.base_rate_paise;
      const totalRoomRentPaise = baseRatePaise * nights;
      const gstPercent = this.getEffectiveTaxRate("room_accommodation", baseRatePaise);
      const gstAmountPaise = Math.round(totalRoomRentPaise * (gstPercent / 100));
      const grandTotalPaise = totalRoomRentPaise + gstAmountPaise;
      const requiredAdvancePaise = Math.round(grandTotalPaise * 0.2); // 20% advance matching Mandarmani website policy

      results.push({
        id: rt.id,
        roomTypeId: rt.id,
        roomTypeName: rt.name,
        availableRoomsCount: availableRooms.length,
        availableRoomNumbers: availableRooms.map(r => r.room_number),
        baseRatePaise,
        baseRatePaisePerNight: baseRatePaise,
        ratePerNightRupees: Math.floor(baseRatePaise / 100),
        gstPercent,
        totalNights: nights,
        totalRoomRentPaise,
        gstAmountPaise,
        grandTotalPaise,
        totalWithGstPaise: grandTotalPaise,
        grandTotalRupees: Math.floor(grandTotalPaise / 100),
        requiredAdvancePaise,
        requiredAdvanceRupees: Math.floor(requiredAdvancePaise / 100)
      });
    }

    return {
      checkInDate,
      checkOutDate,
      nights,
      roomTypes: results
    };
  }

  // Stage 8: Create reservation intake from website with idempotency and exclusion guard
  createWebsiteReservation(payload: {
    externalReference: string;
    roomTypeId: string;
    checkInDate: string;
    checkOutDate: string;
    guestName: string;
    guestPhone: string;
    guestEmail?: string;
    adults?: number;
    children?: number;
    roomsCount?: number;
    specialRequests?: string;
    payment?: {
      gatewayReference: string;
      amountPaise: number;
      paymentMode: string;
      verified: boolean;
    } | null;
  }, idempotencyKey?: string) {
    // 1. Idempotency Check: if key was already processed, return existing response without duplicate write
    if (idempotencyKey && this.data.idempotencyRecords[idempotencyKey]) {
      return {
        ...this.data.idempotencyRecords[idempotencyKey],
        isIdempotentReplay: true
      };
    }

    // 2. Find available room using the EXACT exclusion check used by reception
    const roomTypes = this.getRoomTypes();
    const rt = roomTypes.find(r => r.id === payload.roomTypeId || r.name.toLowerCase().includes(payload.roomTypeId.toLowerCase()));
    const targetRoomTypeId = rt ? rt.id : payload.roomTypeId;

    const allRooms = this.getRooms();
    const roomsOfType = allRooms.filter(r => r.room_type_id === targetRoomTypeId && r.status !== "blocked" && r.status !== "maintenance");

    const availableRooms = roomsOfType.filter(room => this.isRoomAvailableForStay(room.id, payload.checkInDate, payload.checkOutDate));

    if (availableRooms.length === 0) {
      // Return alternatives
      const otherTypes = roomTypes.filter(t => t.id !== targetRoomTypeId);
      const alternatives = otherTypes.map(t => {
        const free = allRooms.filter(r => r.room_type_id === t.id && this.isRoomAvailableForStay(r.id, payload.checkInDate, payload.checkOutDate));
        return {
          roomTypeId: t.id,
          roomTypeName: t.name,
          availableRoomsCount: free.length,
          ratePerNightRupees: Math.floor(t.base_rate_paise / 100)
        };
      }).filter(a => a.availableRoomsCount > 0);

      const err: any = new Error("Selected room type is no longer available for the requested dates.");
      err.code = "ROOM_UNAVAILABLE";
      err.status = 409;
      err.alternatives = alternatives;
      throw err;
    }

    // Allocate first free room
    const allocatedRoom = availableRooms[0];
    const now = new Date().toISOString();
    const todayStr = now.split("T")[0].replace(/-/g, "");

    // Find or create Guest (matched by mobile + name to prevent same-mobile overwrites)
    const guest = this.resolveOrCreateGuest({
      fullName: payload.guestName,
      mobile: payload.guestPhone,
      email: payload.guestEmail || null,
      countVisit: true
    });

    // Sequential booking reference: BK-YYYYMMDD-XXXX
    const bookingSequence = this.data.reservations.length + 1;
    const bookingReference = `BK-${todayStr}-${String(bookingSequence).padStart(4, "0")}`;

    // Calculate rates
    const checkInTime = new Date(payload.checkInDate).getTime();
    const checkOutTime = new Date(payload.checkOutDate).getTime();
    const diffDays = Math.round((checkOutTime - checkInTime) / (1000 * 60 * 60 * 24));
    const nights = Math.max(1, isNaN(diffDays) ? 1 : diffDays);

    const baseRatePaise = rt?.base_rate_paise || (allocatedRoom.floor === 1 ? 250000 : 300000);
    const gstRate = this.getEffectiveTaxRate("room_accommodation", baseRatePaise);
    const totalRentPaise = baseRatePaise * nights;
    const gstPaise = Math.round(totalRentPaise * (gstRate / 100));
    const grandTotalPaise = totalRentPaise + gstPaise;

    // Create Reservation
    const resId = "res_" + crypto.randomUUID();
    const reservation: ReservationRecord = {
      id: resId,
      guest_id: guest!.id,
      status: "pending_confirmation",
      booked_by: "Hotel Website",
      source: "website",
      external_reference: payload.externalReference,
      booking_reference: bookingReference,
      special_requests: payload.specialRequests || null,
      idempotency_key: idempotencyKey || null,
      created_at: now,
      updated_at: now
    };

    const rrId = "rr_" + crypto.randomUUID();
    const reservationRoom: ReservationRoomRecord = {
      id: rrId,
      reservation_id: resId,
      room_id: allocatedRoom.id,
      check_in_date: payload.checkInDate,
      check_out_date: payload.checkOutDate,
      rate_per_night_paise: baseRatePaise,
      gst_rate_percent: gstRate,
      status: "confirmed",
      created_at: now
    };

    this.data.reservations.push(reservation);
    this.data.reservationRooms.push(reservationRoom);

    // Record payment if provided
    let advancePaidPaise = 0;
    if (payload.payment && payload.payment.verified) {
      advancePaidPaise = payload.payment.amountPaise;
      this.data.externalPayments.push({
        id: "exp_" + crypto.randomUUID(),
        reservation_id: resId,
        gateway_reference: payload.payment.gatewayReference,
        amount_paise: payload.payment.amountPaise,
        payment_mode: payload.payment.paymentMode,
        verified: true,
        created_at: now
      });
    }

    const balanceDuePaise = Math.max(0, grandTotalPaise - advancePaidPaise);

    // Notify Reception on Front-Desk Dashboard
    this.createAlarm({
      title: `Website Reservation: ${payload.guestName} (${bookingReference})`,
      description: `New online booking from hotel website for Room ${allocatedRoom.room_number} (${rt?.name || 'Room'}). Dates: ${payload.checkInDate} to ${payload.checkOutDate}. Ref: ${payload.externalReference}.`,
      category: "front_desk",
      urgency: "medium",
      targetRoles: ["reception", "manager"],
      roomNumber: allocatedRoom.room_number
    });

    const response = {
      success: true,
      bookingReference,
      externalReference: payload.externalReference,
      status: "pending_confirmation",
      source: "website",
      allocatedRoomNumber: allocatedRoom.room_number,
      roomTypeName: rt?.name || "Room",
      checkInDate: payload.checkInDate,
      checkOutDate: payload.checkOutDate,
      nights,
      grandTotalPaise,
      grandTotalRupees: Math.floor(grandTotalPaise / 100),
      advancePaidPaise,
      advancePaidRupees: Math.floor(advancePaidPaise / 100),
      balanceDuePaise,
      balanceDueRupees: Math.floor(balanceDuePaise / 100)
    };

    if (idempotencyKey) {
      this.data.idempotencyRecords[idempotencyKey] = response;
    }

    this.save();
    return response;
  }

  // Stage 8: Record external verified payment callback
  recordExternalPayment(params: {
    reservationId?: string;
    bookingReference?: string;
    gatewayReference: string;
    amountPaise: number;
    paymentMode: string;
    verified: boolean;
    rawPayload?: string;
  }) {
    // Check if gateway reference already recorded
    const existing = this.data.externalPayments.find(p => p.gateway_reference === params.gatewayReference);
    if (existing) {
      return { success: true, message: "Payment already recorded", payment: existing, duplicate: true, alreadyRecorded: true };
    }

    // Find reservation
    let res = params.reservationId ? this.data.reservations.find(r => r.id === params.reservationId) : undefined;
    if (!res && params.bookingReference) {
      res = this.data.reservations.find(r => r.booking_reference === params.bookingReference || r.external_reference === params.bookingReference);
    }

    const now = new Date().toISOString();
    const paymentRecord: ExternalPaymentRecord = {
      id: "exp_" + crypto.randomUUID(),
      reservation_id: res?.id || "unknown",
      gateway_reference: params.gatewayReference,
      amount_paise: params.amountPaise,
      payment_mode: params.paymentMode,
      verified: params.verified,
      raw_payload: params.rawPayload || null,
      created_at: now
    };

    this.data.externalPayments.push(paymentRecord);

    if (res && params.verified) {
      res.status = "confirmed";
      res.updated_at = now;
    }

    this.save();
    return { success: true, payment: paymentRecord, duplicate: false, alreadyRecorded: false };
  }

  getInvoiceById(id: string): InvoiceDTO | null {
    const inv = this.data.invoices.find(i => i.id === id);
    if (!inv) return null;
    return this.mapInvoiceRecordToDTO(inv);
  }

  getInvoiceByNumber(invoiceNumber: string): InvoiceDTO | null {
    const inv = this.data.invoices.find(i => i.invoice_number === invoiceNumber);
    if (!inv) return null;
    return this.mapInvoiceRecordToDTO(inv);
  }

  getInvoices(): InvoiceRecord[] {
    return [...this.data.invoices];
  }

  private mapInvoiceRecordToDTO(inv: InvoiceRecord): InvoiceDTO {
    const settings = this.getSettings();
    const getVal = (key: string, fallback: string) => {
      const match = settings.find(s => s.key === key);
      if (!match) return fallback;
      try { return JSON.parse(match.value); } catch { return match.value; }
    };
    const linkedStay = inv.stay_id ? this.data.stays.find(s => s.id === inv.stay_id) : undefined;
    const linkedRes = linkedStay && (linkedStay as any).reservation_id
      ? this.findReservationById((linkedStay as any).reservation_id)
      : undefined;
    const linkedGroup = (inv.group_booking_id || (linkedStay as any)?.group_booking_id)
      ? this.data.groupBookings.find(g => g.id === (inv.group_booking_id || (linkedStay as any)?.group_booking_id))
      : undefined;
    const totalTax = Number(inv.cgst_paise || 0) + Number(inv.sgst_paise || 0) + Number(inv.igst_paise || 0);
    const linkedWithoutGst =
      totalTax === 0 &&
      (isWithoutGstInvoice(linkedStay as any) ||
        isWithoutGstInvoice(linkedRes as any) ||
        isWithoutGstInvoice(linkedGroup as any));
    const invWithoutGst = isWithoutGstInvoice(inv) || linkedWithoutGst;
    const invGstMode = ((inv as any).gst_rate_mode as GstRateMode) || (invWithoutGst ? "0" : "auto");

    return {
      id: inv.id || "",
      invoiceNumber: inv.invoice_number,
      invoiceDate: inv.invoice_date,
      customerName: inv.customer_name,
      customerMobile: inv.customer_mobile,
      noOfPax: inv.no_of_pax,
      totalRooms: inv.total_rooms,
      gstin: invWithoutGst ? "" : (inv.customer_gstin || getVal("gstin", "19BDJPD6308M1Z9")),
      customerGstin: invWithoutGst ? undefined : (inv.customer_gstin || undefined),
      checkInDate: inv.check_in_date,
      checkOutDate: inv.check_out_date,
      nights: Number(inv.nights || 0),
      items: inv.items || [],
      subtotalPaise: Number(inv.subtotal_paise || 0),
      cgstPaise: Number(inv.cgst_paise || 0),
      sgstPaise: Number(inv.sgst_paise || 0),
      igstPaise: Number(inv.igst_paise || 0),
      advancePaise: Number((inv as any).advance_paise ?? 0),
      guestChargesPaise: Number((inv as any).guest_charges_paise ?? 0),
      cancellationChargesPaise: Number((inv as any).cancellation_charges_paise ?? 0),
      roundOffPaise: Number((inv as any).round_off_paise ?? 0),
      totalReceiptPaise: Number((inv as any).total_receipt_paise ?? inv.total_paise ?? 0),
      totalInWords: ((inv as any).total_in_words ?? (inv as any).amount_in_words),
      paymentMode: inv.payment_mode || "Cash",
      splitPayment: (inv as any).split_payment || null,
      hotelName: getVal("hotel_name", "Hotel Coastal View Manage by Ani's"),
      hotelAddress: getVal("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"),
      hotelPhones: getVal("contact_phone", "78120 27551, +91 96205 36361"),
      hotelEmail: getVal("contact_email", "coastalviewbyanis@gmail.com"),
      hotelGstin: invWithoutGst ? "" : (typeof inv.hotel_gstin === "string" ? inv.hotel_gstin : getVal("gstin", "19BDJPD6308M1Z9")),
      gstRateMode: invGstMode,
      isWithoutGst: invWithoutGst,
      documentTitle: invWithoutGst ? "INVOICE" : ((inv as any).document_title || "GST INVOICE"),
      checkoutTime: getVal("checkout_time", "9:30 A.M."),
      logoUrl: "/coastal-view-logo.jpg",
      verifyToken: signInvoiceShareToken(inv.invoice_number)
    };
  }

  // Stage 9: Daily Manager Flash Report
  getDailyFlashReport(targetDate?: string): DailyFlashReportDTO {
    const dateStr = targetDate || formatIstDateIso(Date.now());
    const normalizeFlashDate = (raw: string | null | undefined): string => {
      if (!raw) return "";
      const trimmed = String(raw).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
      if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(trimmed)) {
        const [dd, mm, yyyy] = trimmed.split(".");
        return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
      }
      const ms = new Date(trimmed).getTime();
      if (Number.isNaN(ms)) return "";
      return formatIstDateIso(ms);
    };
    const isOnIstDate = (raw: string | null | undefined): boolean => normalizeFlashDate(raw) === dateStr;

    const allRooms = this.getRooms();
    const totalRooms = allRooms.length; // 16

    const occupiedRooms = allRooms.filter(r => r.status === "occupied").length;
    const availableRooms = allRooms.filter(r => r.status === "available").length;
    const dirtyRooms = allRooms.filter(r => r.status === "dirty").length;
    const maintenanceRooms = allRooms.filter(r => r.status === "maintenance" || r.status === "blocked").length;

    const occupancyPercent = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

    // Room revenue from active stays today
    const stays = this.getStays();
    const activeStays = stays.filter(s => s.status === "active");

    let roomAccommodationPaise = 0;
    for (const stay of activeStays) {
      const room = allRooms.find(r => r.id === stay.room_id);
      const rt = room ? this.findRoomTypeById(room.room_type_id) : undefined;
      const rate =
        (stay as any).rent_per_night_paise ||
        stay.rate_paise ||
        room?.custom_rate_paise ||
        rt?.base_rate_paise ||
        (room?.floor === 1 ? 250000 : 300000);
      roomAccommodationPaise += rate;
    }

    const adrPaise = occupiedRooms > 0 ? Math.round(roomAccommodationPaise / occupiedRooms) : 0;
    const revparPaise = totalRooms > 0 ? Math.round(roomAccommodationPaise / totalRooms) : 0;

    // F&B Food revenue today (valid non-cancelled, non-rejected, non-merged orders in IST)
    const orders = this.getOrders();
    const todaysOrders = orders.filter(
      o =>
        !["cancelled", "rejected"].includes(o.status) &&
        !(o as any).is_merged &&
        !(o as any).is_unoccupied_room_request &&
        !this.isOrderExcludedFromReports(o) &&
        isOnIstDate(o.created_at)
    );
    const restaurantFoodPaise = todaysOrders.reduce((sum, o) => sum + (Number(o.total_paise) || 0), 0);

    // Non-food extra charges from folioCharges posted on targetDate (excluding food duplicates & date extensions)
    const extraChargesPaise = (this.data.folioCharges || [])
      .filter(
        fc =>
          isOnIstDate(fc.created_at) &&
          !this.isStayExcludedFromReports(fc.stay_id) &&
          ((fc.total_paise ?? fc.amount_paise ?? 0) > 0) &&
          !(fc.order_id && (fc.charge_type === "food" || fc.category === "Food")) &&
          !(String(fc.description || "").startsWith("Stay Extension (") && (fc as any).tax_category === "accommodation")
      )
      .reduce((sum, fc) => sum + Number(fc.total_paise ?? fc.amount_paise ?? 0), 0);
    const totalRevenuePaise = roomAccommodationPaise + restaurantFoodPaise + extraChargesPaise;

    // Realized collections today across invoices, external payments, and direct paid F&B orders
    let cashPaise = 0;
    let upiPaise = 0;
    let cardPaise = 0;
    const collectionEntries: NonNullable<DailyFlashReportDTO["collectionEntries"]> = [];
    const addCollection = (rawMode: string | null | undefined, amount: number, split?: any) => {
      const amt = Number(amount) || 0;
      if (amt <= 0) return;
      if (split && (Number(split.cashPaise || 0) > 0 || Number(split.upiPaise || 0) > 0 || Number(split.cardPaise || 0) > 0)) {
        cashPaise += Number(split.cashPaise || 0);
        upiPaise += Number(split.upiPaise || 0);
        cardPaise += Number(split.cardPaise || 0);
        return;
      }
      const mode = String(rawMode || "cash").toLowerCase();
      if (mode.includes("upi") || mode.includes("qr")) upiPaise += amt;
      else if (mode.includes("card")) cardPaise += amt;
      else cashPaise += amt;
    };

    const invoices = this.getInvoices().filter(
      i =>
        i.status !== "cancelled" &&
        i.status !== "voided" &&
        String((i as any).payment_status || "").toUpperCase() !== "UNPAID" &&
        !this.isInvoiceExcludedFromReports(i) &&
        isOnIstDate(i.invoice_date || i.created_at)
    );
    const invoicedGroupIdsToday = new Set(
      invoices.map((i: any) => i.group_booking_id).filter(Boolean)
    );
    for (const inv of invoices) {
      const amt = Number((inv as any).total_receipt_paise ?? inv.total_paise ?? 0);
      if (amt <= 0) continue;
      addCollection(inv.payment_mode, amt, (inv as any).split_payment);
      const roomLabel = (inv as any).room_number
        ? `Room ${(inv as any).room_number}`
        : inv.total_rooms || "";
      collectionEntries.push({
        id: String(inv.id || inv.invoice_number),
        source: "invoice",
        sourceLabel: (inv as any).group_booking_id ? "Group Checkout Invoice" : "Checkout Invoice",
        reference: inv.invoice_number,
        party: [inv.customer_name, roomLabel].filter(Boolean).join(" · "),
        paymentMode: formatPaymentModeDisplay(inv.payment_mode, (inv as any).split_payment),
        amountPaise: amt,
        recordedAt: inv.created_at || `${dateStr}T00:00:00.000+05:30`
      });
    }

    // Paid direct F&B orders (not already settled on a guest invoice)
    const invoicedStayIds = new Set(invoices.map(i => i.stay_id).filter(Boolean));
    for (const ord of todaysOrders) {
      const pStatus = String(ord.payment_status || "").toLowerCase();
      if (!pStatus.startsWith("paid")) continue;
      if (ord.stay_id && invoicedStayIds.has(ord.stay_id) && ord.payment_choice === "room_bill") continue;
      const inferredMode =
        ord.payment_mode ||
        (pStatus.includes("upi") ? "UPI" : pStatus.includes("card") ? "Card" : "Cash");
      const amt = Number(ord.total_paise || 0);
      if (amt <= 0) continue;
      addCollection(inferredMode, amt, (ord as any).split_payment);
      collectionEntries.push({
        id: ord.id,
        source: "pos_order",
        sourceLabel: "POS / Restaurant Bill",
        reference: String((ord as any).settlement_bill_number || ord.order_number || ord.id),
        party: ord.table_number
          ? formatTableLabel(ord.table_number)
          : ord.room_number
            ? `Room ${ord.room_number}`
            : String(ord.target_type || "Takeaway"),
        paymentMode: formatPaymentModeDisplay(inferredMode, (ord as any).split_payment),
        amountPaise: amt,
        recordedAt: String((ord as any).settled_at || ord.updated_at || ord.created_at || "")
      });
    }

    // Include external payments (website & group advances) only for non-cancelled, non-deleted bookings
    const existingGroupIds = new Set((this.data.groupBookings || []).map((g: any) => g.id));
    const cancelledGroupIds = new Set(
      (this.data.groupBookings || []).filter((g: any) => g.status === "cancelled").map((g: any) => g.id)
    );
    const existingReservationIds = new Set((this.data.reservations || []).map(r => r.id));
    const cancelledReservationIds = new Set(
      (this.data.reservations || []).filter(r => r.status === "cancelled").map(r => r.id)
    );
    const extPayments = (this.data.externalPayments || []).filter(p => {
      if (!isOnIstDate(p.created_at)) return false;
      const ep = p as any;
      if (ep.is_deleted) return false;
      if (ep.group_booking_id && (!existingGroupIds.has(ep.group_booking_id) || cancelledGroupIds.has(ep.group_booking_id))) {
        return false;
      }
      if (ep.reservation_id && ep.reservation_id !== "unknown" && (!existingReservationIds.has(ep.reservation_id) || cancelledReservationIds.has(ep.reservation_id))) {
        return false;
      }
      if (this.isExternalPaymentExcludedFromReports(ep)) {
        return false;
      }
      // Group checkout invoices are already counted from db.data.invoices above
      if (ep.type === "group_settlement" && ep.group_booking_id && invoicedGroupIdsToday.has(ep.group_booking_id)) {
        return false;
      }
      return true;
    });
    for (const ep of extPayments as any[]) {
      const amt = Number(ep.amount_paise || 0);
      if (amt <= 0) continue;
      addCollection(ep.payment_mode, amt, ep.split_payment);
      const gb = ep.group_booking_id
        ? (this.data.groupBookings || []).find((g: any) => g.id === ep.group_booking_id)
        : undefined;
      const resObj = ep.reservation_id
        ? (this.data.reservations || []).find(r => r.id === ep.reservation_id)
        : undefined;
      const guestId = (gb as any)?.lead_guest_id || resObj?.guest_id;
      const guest = guestId ? this.findGuestById(guestId) : undefined;
      const sourceKind: NonNullable<DailyFlashReportDTO["collectionEntries"]>[number]["source"] =
        ep.type === "group_advance"
          ? "advance"
          : ep.type === "group_payment" || ep.type === "group_settlement"
            ? "group_payment"
            : "external_payment";
      const sourceLabel =
        ep.type === "group_advance"
          ? "Group Advance"
          : ep.type === "group_payment"
            ? "Group Payment"
            : ep.type === "group_settlement"
              ? "Group Settlement"
              : "Booking Advance / External";
      collectionEntries.push({
        id: ep.id,
        source: sourceKind,
        sourceLabel,
        reference: String(ep.booking_reference || (gb as any)?.group_code || resObj?.booking_reference || ep.gateway_reference || ep.id),
        party: [guest?.full_name || (gb as any)?.group_name || ep.reference || "Guest", (gb as any)?.group_code].filter(Boolean).join(" · "),
        paymentMode: formatPaymentModeDisplay(ep.payment_mode, ep.split_payment),
        amountPaise: amt,
        recordedAt: String(ep.created_at || "")
      });
    }

    collectionEntries.sort(
      (a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()
    );

    const totalCollectionsPaise = cashPaise + upiPaise + cardPaise;

    const checkinsToday = stays.filter(s => s.check_in_date === dateStr).length;
    const checkoutsToday = stays.filter(s => s.check_out_date === dateStr).length;

    return {
      date: dateStr,
      totalRooms,
      occupiedRooms,
      availableRooms,
      dirtyRooms,
      maintenanceRooms,
      occupancyPercent,
      adrPaise,
      revparPaise,
      revenue: {
        roomAccommodationPaise,
        restaurantFoodPaise,
        extraChargesPaise,
        totalRevenuePaise
      },
      collections: {
        cashPaise,
        upiPaise,
        cardPaise,
        totalCollectionsPaise
      },
      collectionEntries,
      staysCount: {
        activeStays: activeStays.length,
        checkinsToday,
        checkoutsToday
      }
    };
  }

  // Stage 9: GST & Tax Compliance Report (GSTR-1 & GSTR-3B Ready)
  getGstComplianceReport(startDate?: string, endDate?: string): GstComplianceReportDTO {
    const sDate = startDate || "2026-01-01";
    const eDate = endDate || "2026-12-31";

    const settings = this.getSettings();
    const getVal = (key: string, fallback: string) => {
      const match = settings.find(s => s.key === key);
      if (!match) return fallback;
      try { return JSON.parse(match.value); } catch { return match.value; }
    };

    const hotelGstin = getVal("gstin", "19BDJPD6308M1Z9");
    const legalEntityName = getVal("hotel_name", "Hotel Coastal View Manage by Ani's");

    const normalizeDate = (rawDate: string): string => {
      if (!rawDate) return "";
      if (rawDate.includes(".")) {
        const parts = rawDate.split(".");
        if (parts.length === 3) {
          const day = parts[0].padStart(2, "0");
          const month = parts[1].padStart(2, "0");
          const year = parts[2];
          return `${year}-${month}-${day}`;
        }
      }
      if (rawDate.includes("T")) {
        const ms = new Date(rawDate).getTime();
        return Number.isNaN(ms) ? rawDate.split("T")[0] : formatIstDateIso(ms);
      }
      return rawDate;
    };

    const invoices = this.getInvoices().filter(i => {
      if (i.status === "cancelled" || i.status === "voided") return false;
      if (this.isInvoiceExcludedFromReports(i)) return false;
      const d = normalizeDate(i.invoice_date) || normalizeDate(i.created_at || "");
      return !sDate || !eDate || (d >= sDate && d <= eDate);
    });

    const summaryItems: GstInvoiceSummaryItem[] = invoices.map(inv => {
      let roomTaxable = 0;
      let foodTaxable = 0;
      let foodTaxRecorded = 0;
      let hasExplicitFoodTax = false;
      const itemsList = typeof inv.items === "string"
        ? (() => { try { return JSON.parse(inv.items); } catch { return []; } })()
        : (inv.items || []);

      if (itemsList.length > 0) {
        for (const it of itemsList) {
          const desc = String(it.description || "").toLowerCase();
          const amt = Number(it.amountPaise ?? (it as any).amount_paise ?? (it.ratePaise ? Number(it.ratePaise) * Number(it.quantity || 1) : 0)) || 0;
          const isFood =
            it.sacCode === "996331" ||
            desc.includes("restaurant") ||
            desc.includes("dining") ||
            desc.includes("meal plan") ||
            desc.includes("food");
          if (!isFood) {
            roomTaxable += amt;
          } else {
            foodTaxable += amt;
            if (typeof it.cgstPaise === "number" || typeof it.sgstPaise === "number") {
              hasExplicitFoodTax = true;
              foodTaxRecorded += Number(it.cgstPaise || 0) + Number(it.sgstPaise || 0) + Number(it.igstPaise || 0);
            }
          }
        }
      }
      if (roomTaxable === 0 && foodTaxable === 0) {
        roomTaxable = Number(inv.subtotal_paise || 0);
      }

      const foodGst = hasExplicitFoodTax ? foodTaxRecorded : Math.round((foodTaxable * 5) / 100);
      const recordedTaxTotal =
        Number(inv.cgst_paise || 0) +
        Number(inv.sgst_paise || 0) +
        Number(inv.igst_paise || 0);
      const nonFoodItems = itemsList.filter(
        (it: any) => it.sacCode !== "996331" && !String(it.description || "").toLowerCase().includes("restaurant") && !String(it.description || "").toLowerCase().includes("dining") && !String(it.description || "").toLowerCase().includes("meal plan")
      );
      const rawRate = nonFoodItems.find((it: any) => it.taxRatePercent !== undefined && it.taxRatePercent !== null)?.taxRatePercent;
      const itemRateSample = rawRate !== undefined ? Number(rawRate) : undefined;
      const roomGst = recordedTaxTotal > 0
        ? Math.max(0, recordedTaxTotal - foodGst)
        : Math.round((roomTaxable * (itemRateSample ?? (roomTaxable > 700000 ? 18 : 5))) / 100);
      const accommodationGstPercent = itemRateSample !== undefined && !Number.isNaN(itemRateSample)
        ? itemRateSample
        : (roomTaxable > 0 ? Math.round((roomGst / roomTaxable) * 100) : 5);
      const totalTaxable = roomTaxable + foodTaxable;
      const totalGst = recordedTaxTotal > 0 ? recordedTaxTotal : (roomGst + foodGst);
      const cgst = Number(inv.cgst_paise || 0) > 0 || Number(inv.sgst_paise || 0) > 0
        ? Number(inv.cgst_paise || 0)
        : Math.round(totalGst / 2);
      const sgst = Number(inv.cgst_paise || 0) > 0 || Number(inv.sgst_paise || 0) > 0
        ? Number(inv.sgst_paise || 0)
        : (totalGst - cgst);

      return {
        invoiceId: inv.id || "",
        invoiceNumber: inv.invoice_number,
        invoiceDate: inv.invoice_date,
        guestName: inv.customer_name,
        customerGstin: inv.customer_gstin || null,
        roomNumber: inv.total_rooms || "101",
        accommodationTaxablePaise: roomTaxable,
        accommodationGstPercent,
        accommodationGstPaise: roomGst,
        foodTaxablePaise: foodTaxable,
        foodGstPercent: 5,
        foodGstPaise: foodGst,
        totalTaxablePaise: totalTaxable,
        cgstPaise: cgst,
        sgstPaise: sgst,
        totalGstPaise: totalGst,
        totalInvoicePaise: Math.max(0, totalTaxable + totalGst + Number((inv as any).round_off_paise || 0)),
        settlementMode: inv.payment_mode || "CASH"
      };
    });

    const totals = summaryItems.reduce((acc, it) => {
      acc.accommodationTaxablePaise += it.accommodationTaxablePaise;
      acc.accommodationGstPaise += it.accommodationGstPaise;
      acc.foodTaxablePaise += it.foodTaxablePaise;
      acc.foodGstPaise += it.foodGstPaise;
      acc.totalTaxablePaise += it.totalTaxablePaise;
      acc.cgstPaise += it.cgstPaise;
      acc.sgstPaise += it.sgstPaise;
      acc.totalGstPaise += it.totalGstPaise;
      acc.grandTotalPaise += it.totalInvoicePaise;
      return acc;
    }, {
      accommodationTaxablePaise: 0,
      accommodationGstPaise: 0,
      foodTaxablePaise: 0,
      foodGstPaise: 0,
      totalTaxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      totalGstPaise: 0,
      grandTotalPaise: 0
    });

    return {
      startDate: sDate,
      endDate: eDate,
      hotelGstin,
      legalEntityName,
      invoicesCount: summaryItems.length,
      totals,
      invoices: summaryItems
    };
  }

  getOutstandingFoliosReport() {
    const activeStays = (this.data.stays || []).filter(s => s.status === "active" || (s.status as string) === "checked_in" || (s.status as string) === "overdue");
    const today = formatIstDateIso();

    const folios = activeStays.map(stay => {
      const room = this.findRoomById(stay.room_id);
      const primaryOcc = !stay.lead_guest_id && !stay.guest_id
        ? (this.data.stayOccupants || []).find(o => o.stay_id === stay.id)
        : undefined;
      const guest = this.data.guests.find(
        g => g.id === (stay.lead_guest_id || stay.guest_id || primaryOcc?.guest_id)
      );
      const startMs = new Date(stay.check_in_date || stay.check_in_at || today).getTime();
      const nowMs = new Date(today).getTime();
      const nightsElapsed = Math.max(1, Math.round((nowMs - startMs) / 86400000) || 1);

      const ratePaise =
        (stay as any).rent_per_night_paise ||
        stay.rate_paise ||
        stay.rate_per_night_paise ||
        room?.custom_rate_paise ||
        250000;
      const roomChargesPaise = nightsElapsed * ratePaise;

      const roomOrders = (this.data.orders || []).filter(
        o =>
          o.stay_id === stay.id &&
          o.status !== "cancelled" &&
          o.status !== "rejected" &&
          !(o as any).is_merged &&
          !(o as any).settled_in_invoice_id &&
          !String(o.payment_status || "").startsWith("paid")
      );
      const restaurantChargesPaise = roomOrders.reduce((s, o) => s + (o.total_paise || 0), 0);

      const folioCharges = (this.data.folioCharges || []).filter(
        fc =>
          fc.stay_id === stay.id &&
          !(fc.order_id && ((fc as any).charge_type === "food" || fc.category === "Food")) &&
          !(String(fc.description || "").startsWith("Stay Extension (") && (fc as any).tax_category === "accommodation")
      );
      const extraChargesPaise = folioCharges.reduce((s, fc) => s + (fc.total_paise ?? fc.amount_paise ?? 0), 0);

      const advancePaidPaise = stay.advance_paid_paise || 0;
      const grossTotalPaise = roomChargesPaise + restaurantChargesPaise + extraChargesPaise;
      const netOutstandingPaise = Math.max(0, grossTotalPaise - advancePaidPaise);

      return {
        stayId: stay.id,
        roomNumber: room?.room_number || stay.room_id,
        guestName: guest?.full_name || "Guest",
        mobile: guest?.mobile || "",
        checkInDate: (stay.check_in_date || stay.check_in_at || "").slice(0, 10),
        checkOutDate: (stay.check_out_date || "").slice(0, 10),
        nightsElapsed,
        roomRatePaise: ratePaise,
        roomChargesPaise,
        restaurantChargesPaise,
        extraChargesPaise,
        advancePaidPaise,
        grossTotalPaise,
        netOutstandingPaise,
        status: stay.status
      };
    });

    const totalGrossPaise = folios.reduce((s, f) => s + f.grossTotalPaise, 0);
    const totalAdvancePaise = folios.reduce((s, f) => s + f.advancePaidPaise, 0);
    const totalOutstandingPaise = folios.reduce((s, f) => s + f.netOutstandingPaise, 0);

    return {
      count: folios.length,
      totalGrossPaise,
      totalAdvancePaise,
      totalOutstandingPaise,
      folios
    };
  }

  getVoidsAndDiscountsReport(startDate?: string, endDate?: string) {
    const sDate = startDate || "2020-01-01";
    const eDate = endDate || "2099-12-31";
    const usersMap = new Map(this.data.users.map(u => [u.id, u.full_name]));
    const normalizeIso = (raw?: string | null): string => {
      if (!raw) return "";
      const s = String(raw).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(s)) {
        const [dd, mm, yyyy] = s.split(".");
        return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
      }
      const ms = new Date(s).getTime();
      return Number.isNaN(ms) ? s.slice(0, 10) : formatIstDateIso(ms);
    };

    const voids = (this.data.orders || [])
      .filter(o => {
        if ((o as any).is_merged) return false;
        const d = normalizeIso(o.created_at);
        return o.status === "cancelled" && d >= sDate && d <= eDate;
      })
      .map(o => ({
        id: o.id,
        orderNumber: o.order_number,
        target: o.room_number ? `Room ${o.room_number}` : o.table_number ? formatTableLabel(o.table_number) : "Takeaway",
        amountPaise: o.total_paise || 0,
        reason: (o as any).cancel_reason || "Order voided",
        authorizedBy: usersMap.get((o as any).cancelled_by || "") || "Staff",
        createdAt: o.created_at
      }));

    const discounts = (this.data.invoices || [])
      .filter(inv => {
        if (inv.status === "cancelled" || inv.status === "voided") return false;
        const d = normalizeIso(inv.invoice_date || inv.created_at);
        return ((inv as any).discount_paise || 0) > 0 && d >= sDate && d <= eDate;
      })
      .map(inv => ({
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        guestName: inv.customer_name,
        discountPaise: (inv as any).discount_paise || 0,
        reason: (inv as any).discount_reason || "Folio discount",
        authorizedBy: usersMap.get((inv as any).issued_by || "") || "Manager",
        createdAt: inv.created_at
      }));

    const totalVoidedPaise = voids.reduce((s, v) => s + v.amountPaise, 0);
    const totalDiscountedPaise = discounts.reduce((s, d) => s + d.discountPaise, 0);

    return {
      startDate: sDate,
      endDate: eDate,
      voidCount: voids.length,
      discountCount: discounts.length,
      totalVoidedPaise,
      totalDiscountedPaise,
      voids,
      discounts
    };
  }

  getDailyClosingReport(targetDate?: string) {
    const dateStr = targetDate || new Date().toISOString().slice(0, 10);
    const flash = this.getDailyFlashReport(dateStr);
    const gst = this.getGstComplianceReport(dateStr, dateStr);
    const outstanding = this.getOutstandingFoliosReport();
    const voidsDiscounts = this.getVoidsAndDiscountsReport(dateStr, dateStr);
    const restaurant = this.getDailySalesSummary(dateStr);

    const accRatePercent = gst.totals.accommodationTaxablePaise > 0
      ? Math.round((gst.totals.accommodationGstPaise / gst.totals.accommodationTaxablePaise) * 100)
      : 5;
    const gstByRate = [
      {
        label: `Accommodation (${accRatePercent}% GST)`,
        ratePercent: accRatePercent,
        taxablePaise: gst.totals.accommodationTaxablePaise,
        cgstPaise: Math.round(gst.totals.accommodationGstPaise / 2),
        sgstPaise: Math.round(gst.totals.accommodationGstPaise / 2),
        totalTaxPaise: gst.totals.accommodationGstPaise
      },
      {
        label: "Restaurant Food (5% GST)",
        ratePercent: 5,
        taxablePaise: gst.totals.foodTaxablePaise,
        cgstPaise: Math.round(gst.totals.foodGstPaise / 2),
        sgstPaise: Math.round(gst.totals.foodGstPaise / 2),
        totalTaxPaise: gst.totals.foodGstPaise
      }
    ];

    return {
      date: dateStr,
      hotelGstin: gst.hotelGstin,
      legalEntityName: gst.legalEntityName,
      flash,
      gstByRate,
      gstTotals: gst.totals,
      invoicesCount: gst.invoicesCount,
      restaurant,
      outstandingSummary: {
        activeFoliosCount: outstanding.count,
        totalOutstandingPaise: outstanding.totalOutstandingPaise
      },
      voidsAndDiscounts: {
        voidCount: voidsDiscounts.voidCount,
        totalVoidedPaise: voidsDiscounts.totalVoidedPaise,
        discountCount: voidsDiscounts.discountCount,
        totalDiscountedPaise: voidsDiscounts.totalDiscountedPaise
      }
    };
  }

  private isValidReportOrder(o: OrderRecord): boolean {
    if (!o) return false;
    if (["cancelled", "rejected"].includes(String(o.status || "").toLowerCase())) return false;
    if ((o as any).is_unoccupied_room_request) return false;
    if (String(o.payment_status || "").toLowerCase() === "waived") return false;
    return true;
  }

  private isSettledDirectPosOrder(o: OrderRecord): boolean {
    if (!this.isValidReportOrder(o)) return false;
    if (o.target_type === "room") return false;
    const status = String(o.status || "").toLowerCase();
    const pStatus = String(o.payment_status || "").toLowerCase();
    return status === "settled" || pStatus.startsWith("paid");
  }

  private getOrderIstDate(o: OrderRecord): string {
    const raw = o.created_at || "";
    const ms = new Date(raw).getTime();
    if (!Number.isNaN(ms)) return formatIstDateIso(ms);
    return raw.split("T")[0];
  }

  // Stage 9: Kitchen & POS Analytics
  getPosAnalytics(startDate?: string, endDate?: string): PosAnalyticsDTO {
    const sDate = startDate || "2026-01-01";
    const eDate = endDate || "2026-12-31";

    const orders = this.getOrders().filter(o => {
      if (!this.isValidReportOrder(o)) return false;
      if (this.isOrderExcludedFromReports(o)) return false;
      const d = this.getOrderIstDate(o);
      return d >= sDate && d <= eDate;
    });

    let roomServiceCount = 0;
    let roomServiceRevenuePaise = 0;
    let directDineInCount = 0;
    let directDineInRevenuePaise = 0;
    let openTableOrdersCount = 0;
    let openTableOrdersPaise = 0;
    const openTableOrders: Array<{
      id: string;
      orderNumber: string;
      targetType: string;
      tableNumber?: string | null;
      status: string;
      paymentStatus: string;
      totalPaise: number;
      createdAt: string;
      itemsSummary: string;
    }> = [];
    let realizedOrdersCount = 0;
    let posOrdersTaxablePaise = 0;
    let posOrdersGstPaise = 0;

    const itemMap = new Map<string, { name: string; categoryName: string; quantitySold: number; revenuePaise: number }>();

    for (const ord of orders) {
      const isRoom = ord.target_type === "room";
      const isSettledDirect = this.isSettledDirectPosOrder(ord);

      if (isRoom) {
        roomServiceCount++;
        roomServiceRevenuePaise += ord.total_paise;
        realizedOrdersCount++;
        posOrdersTaxablePaise += Number(ord.subtotal_paise || 0);
        posOrdersGstPaise += Number(ord.tax_paise || 0);
      } else if (isSettledDirect) {
        directDineInCount++;
        directDineInRevenuePaise += ord.total_paise;
        realizedOrdersCount++;
        posOrdersTaxablePaise += Number(ord.subtotal_paise || 0);
        posOrdersGstPaise += Number(ord.tax_paise || 0);
      } else {
        openTableOrdersCount++;
        openTableOrdersPaise += Number(ord.total_paise || 0);
        const ordItems = this.getOrderItems(ord.id).filter(it => !it.is_cancelled);
        openTableOrders.push({
          id: ord.id,
          orderNumber: ord.order_number,
          targetType: ord.target_type,
          tableNumber: ord.table_number || null,
          status: ord.status,
          paymentStatus: ord.payment_status,
          totalPaise: Number(ord.total_paise || 0),
          createdAt: ord.created_at,
          itemsSummary: ordItems.map(it => `${it.quantity}x ${it.item_name}`).join(", ") || "No items"
        });
        continue;
      }

      const items = this.getOrderItems(ord.id).filter(it => !it.is_cancelled);
      for (const it of items) {
        const existing = itemMap.get(it.menu_item_id);
        const revenue = it.total_paise;
        if (existing) {
          existing.quantitySold += it.quantity;
          existing.revenuePaise += revenue;
        } else {
          const menuItem = this.getMenuItems().find(m => m.id === it.menu_item_id);
          itemMap.set(it.menu_item_id, {
            name: menuItem?.name || it.item_name || "Special Dish",
            categoryName: menuItem ? this.getMenuCategories().find(c => c.id === menuItem.category_id)?.name || "Food" : "Food",
            quantitySold: it.quantity,
            revenuePaise: revenue
          });
        }
      }
    }

    const topSellingItems = Array.from(itemMap.values()).sort((a, b) => b.quantitySold - a.quantitySold);

    // Include Billed Room / Group Meal Plan & Folio Food from Check-Out GST Invoices
    // without double-counting Room Service orders already included in those invoices.
    const gstReport = this.getGstComplianceReport(sDate, eDate);
    const validInvoices = this.getInvoices().filter(i => i.status !== "cancelled" && i.status !== "voided");
    const invoicedStayIds = new Set(
      validInvoices
        .map(i => i.stay_id)
        .filter((sid): sid is string => Boolean(sid))
    );
    const invoicedGroupIds = new Set(
      validInvoices.map((i: any) => i.group_booking_id).filter((gid: any): gid is string => Boolean(gid))
    );
    for (const st of this.data.stays || []) {
      if ((st as any).group_booking_id && invoicedGroupIds.has((st as any).group_booking_id)) {
        invoicedStayIds.add(st.id);
      }
    }
    const invoicedRoomServiceOrders = orders.filter(
      o => o.target_type === "room" && o.stay_id && invoicedStayIds.has(o.stay_id)
    );
    const invoicedRoomServiceGrossPaise = invoicedRoomServiceOrders.reduce(
      (s, o) => s + Number(o.total_paise || 0),
      0
    );
    const invoicedRoomServiceTaxablePaise = invoicedRoomServiceOrders.reduce(
      (s, o) => s + Number(o.subtotal_paise || 0),
      0
    );
    const invoicedRoomServiceGstPaise = invoicedRoomServiceOrders.reduce(
      (s, o) => s + Number(o.tax_paise || 0),
      0
    );

    const billedInvoiceFoodTaxablePaise = gstReport.totals.foodTaxablePaise || 0;
    const billedInvoiceFoodGstPaise = gstReport.totals.foodGstPaise || 0;
    const billedInvoiceFoodGrossPaise = billedInvoiceFoodTaxablePaise + billedInvoiceFoodGstPaise;

    const additionalInvoiceFoodGrossPaise = Math.max(0, billedInvoiceFoodGrossPaise - invoicedRoomServiceGrossPaise);
    const additionalInvoiceFoodTaxablePaise = Math.max(0, billedInvoiceFoodTaxablePaise - invoicedRoomServiceTaxablePaise);
    const additionalInvoiceFoodGstPaise = Math.max(0, billedInvoiceFoodGstPaise - invoicedRoomServiceGstPaise);

    return {
      startDate: sDate,
      endDate: eDate,
      totalOrdersCount: realizedOrdersCount,
      totalRevenuePaise: roomServiceRevenuePaise + directDineInRevenuePaise + additionalInvoiceFoodGrossPaise,
      totalTaxableRevenuePaise: posOrdersTaxablePaise + additionalInvoiceFoodTaxablePaise,
      totalGstPaise: posOrdersGstPaise + additionalInvoiceFoodGstPaise,
      roomServiceCount,
      roomServiceRevenuePaise,
      directDineInCount,
      directDineInRevenuePaise,
      openTableOrdersCount,
      openTableOrdersPaise,
      openTableOrders: openTableOrders.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
      billedInvoiceFoodTaxablePaise,
      billedInvoiceFoodGstPaise,
      billedInvoiceFoodGrossPaise,
      additionalInvoiceFoodGrossPaise,
      topSellingItems
    };
  }

  // ==========================================
  // ONLINE BOOKINGS MODULE METHODS
  // ==========================================

  getOnlineBookingRequests(): OnlineBookingRequestDTO[] {
    const roomTypes = this.getRoomTypes();
    const rooms = this.getRooms();
    const users = this.getUsers();

    return (this.data.onlineBookingRequests || []).map(req => {
      const rt = roomTypes.find(r => r.id === req.requested_room_type_id);
      const room = req.assigned_room_id ? rooms.find(r => r.id === req.assigned_room_id) : undefined;
      const handler = req.handled_by_user_id ? users.find(u => u.id === req.handled_by_user_id) : undefined;
      const guests = (this.data.bookingGuests || []).filter(g => g.booking_request_id === req.id);
      const history = (this.data.bookingStatusHistory || []).filter(h => h.booking_request_id === req.id);
      const link = (this.data.preArrivalLinks || []).find(l => l.booking_request_id === req.id);

      const inTime = new Date(req.check_in_date).getTime();
      const outTime = new Date(req.check_out_date).getTime();
      const nights = Math.max(1, Math.round((outTime - inTime) / 86400000));
      const balanceDuePaise = Math.max(0, req.quoted_total_paise - req.advance_paid_paise);

      return {
        id: req.id,
        reference: req.reference,
        externalReference: req.external_reference,
        source: req.source,
        status: req.status,
        guestName: req.guest_name,
        guestMobile: req.guest_mobile,
        guestEmail: req.guest_email,
        checkInDate: req.check_in_date,
        checkOutDate: req.check_out_date,
        nights,
        requestedRoomTypeId: req.requested_room_type_id,
        requestedRoomTypeName: rt?.name || "Room",
        assignedRoomId: req.assigned_room_id,
        assignedRoomNumber: room?.room_number,
        assignedReservationId: req.assigned_reservation_id,
        adults: req.adults,
        children: req.children,
        specialRequests: req.special_requests,
        quotedBaseRatePaise: req.quoted_base_rate_paise,
        quotedGstPercent: req.quoted_gst_percent,
        quotedTotalPaise: req.quoted_total_paise,
        advancePaidPaise: req.advance_paid_paise,
        balanceDuePaise,
        paymentStatus: req.payment_status,
        paymentReference: req.payment_reference,
        cancellationPolicySnapshot: req.cancellation_policy_snapshot,
        rejectionReason: req.rejection_reason,
        handledByUserId: req.handled_by_user_id,
        handledByUserName: handler?.full_name,
        expiresAt: req.expires_at,
        createdAt: req.created_at,
        updatedAt: req.updated_at,
        preArrivalToken: link?.raw_token,
        guests: guests.map(g => {
          const doc = (this.data.bookingIdDocuments || []).find(d => d.booking_guest_id === g.id);
          return {
            id: g.id,
            bookingRequestId: g.booking_request_id,
            role: g.role,
            name: g.name,
            dateOfBirth: g.date_of_birth,
            age: g.age,
            gender: g.gender,
            nationality: g.nationality,
            passportNumber: g.passport_number,
            visaNumber: g.visa_number,
            visaExpiryDate: g.visa_expiry_date,
            idStatus: g.id_status,
            idDocument: doc ? {
              id: doc.id,
              bookingGuestId: doc.booking_guest_id,
              idType: doc.id_type,
              idNumberMasked: doc.id_number_masked,
              vaultOriginalKey: doc.vault_original_key,
              vaultCroppedKey: doc.vault_cropped_key,
              ocrConfidence: doc.ocr_confidence,
              ocrRawData: doc.ocr_raw_data,
              verifiedBy: doc.verified_by,
              verifiedAt: doc.verified_at,
              rejectionReason: doc.rejection_reason,
              previewUrl: `/api/v1/online-bookings/documents/${doc.id}/preview`
            } : null
          };
        }),
        statusHistory: history.map(h => {
          const u = users.find(usr => usr.id === h.changed_by);
          return {
            id: h.id,
            fromStatus: h.from_status,
            toStatus: h.to_status,
            changedBy: h.changed_by,
            changedByName: u?.full_name || (h.changed_by === "system" ? "System Engine" : h.changed_by),
            reason: h.reason,
            createdAt: h.created_at
          };
        })
      };
    });
  }

  findOnlineBookingRequestById(idOrRef: string): OnlineBookingRequestDTO | undefined {
    const all = this.getOnlineBookingRequests();
    return all.find(r => r.id === idOrRef || r.reference === idOrRef || r.externalReference === idOrRef);
  }

  createOnlineBookingRequest(payload: {
    externalReference?: string;
    source?: OnlineBookingSource;
    roomTypeId: string;
    checkInDate: string;
    checkOutDate: string;
    guestName: string;
    guestPhone: string;
    guestEmail?: string;
    adults?: number;
    children?: number;
    roomsCount?: number;
    specialRequests?: string;
    payment?: {
      gatewayReference: string;
      amountPaise: number;
      paymentMode: string;
      verified: boolean;
    } | null;
  }, idempotencyKey?: string) {
    if (idempotencyKey && this.data.idempotencyRecords && this.data.idempotencyRecords[idempotencyKey]) {
      return {
        ...this.data.idempotencyRecords[idempotencyKey],
        isIdempotentReplay: true
      };
    }

    const now = new Date().toISOString();
    const todayStr = now.split("T")[0].replace(/-/g, "");

    const roomTypes = this.getRoomTypes();
    const rt = roomTypes.find(r => r.id === payload.roomTypeId || r.name.toLowerCase().includes(payload.roomTypeId.toLowerCase()));
    const targetRoomTypeId = rt ? rt.id : payload.roomTypeId;

    const inTime = new Date(payload.checkInDate).getTime();
    const outTime = new Date(payload.checkOutDate).getTime();
    const diffDays = Math.round((outTime - inTime) / 86400000);
    const nights = Math.max(1, isNaN(diffDays) ? 1 : diffDays);

    const baseRatePaise = rt?.base_rate_paise || 250000;
    const gstRate = this.getEffectiveTaxRate("room_accommodation", baseRatePaise);
    const totalRentPaise = baseRatePaise * nights * (payload.roomsCount || 1);
    const gstPaise = Math.round(totalRentPaise * (gstRate / 100));
    const grandTotalPaise = totalRentPaise + gstPaise;

    let advancePaidPaise = 0;
    let paymentStatus: OnlineBookingPaymentStatus = "pay_at_hotel";
    let paymentRef: string | null = null;

    if (payload.payment && payload.payment.verified) {
      advancePaidPaise = payload.payment.amountPaise;
      paymentStatus = advancePaidPaise >= grandTotalPaise ? "fully_paid" : "advance_paid";
      paymentRef = payload.payment.gatewayReference;
    }

    const hexSuffix = crypto.randomBytes(2).toString("hex").toUpperCase();
    const reference = `BK-${todayStr}-${hexSuffix}`;
    const reqId = "req_" + crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const cancellationPolicy = "Free cancellation up to 48 hours before arrival. Within 48 hours, 1 night room charge applies.";

    const bookingRequest: OnlineBookingRequestRecord = {
      id: reqId,
      reference,
      external_reference: payload.externalReference || null,
      source: payload.source || "website",
      status: "new",
      guest_name: payload.guestName,
      guest_mobile: payload.guestPhone,
      guest_email: payload.guestEmail || null,
      check_in_date: payload.checkInDate,
      check_out_date: payload.checkOutDate,
      requested_room_type_id: targetRoomTypeId,
      assigned_room_id: null,
      assigned_reservation_id: null,
      adults: Math.max(1, payload.adults || 1),
      children: Math.max(0, payload.children || 0),
      special_requests: payload.specialRequests || null,
      quoted_base_rate_paise: baseRatePaise,
      quoted_gst_percent: gstRate,
      quoted_total_paise: grandTotalPaise,
      advance_paid_paise: advancePaidPaise,
      payment_status: paymentStatus,
      payment_reference: paymentRef,
      cancellation_policy_snapshot: cancellationPolicy,
      rejection_reason: null,
      handled_by_user_id: null,
      is_test: Boolean(
        (payload.externalReference && /^(PW-DESK-|PW-MOBI-)/i.test(payload.externalReference)) ||
        (payload.guestEmail && payload.guestEmail.toLowerCase().endsWith("@example.com"))
      ),
      expires_at: expiresAt,
      created_at: now,
      updated_at: now
    };

    if (!this.data.onlineBookingRequests) this.data.onlineBookingRequests = [];
    if (!this.data.bookingGuests) this.data.bookingGuests = [];
    if (!this.data.bookingStatusHistory) this.data.bookingStatusHistory = [];

    this.data.onlineBookingRequests.push(bookingRequest);

    // Lead guest
    this.data.bookingGuests.push({
      id: "bg_" + crypto.randomUUID(),
      booking_request_id: reqId,
      role: "Lead",
      name: payload.guestName,
      nationality: "Indian",
      id_status: "missing",
      created_at: now
    });

    // Additional adults
    const totalAdults = Math.max(1, payload.adults || 1);
    for (let i = 2; i <= totalAdults; i++) {
      this.data.bookingGuests.push({
        id: "bg_" + crypto.randomUUID(),
        booking_request_id: reqId,
        role: "Adult",
        name: `Guest ${i} (Adult)`,
        nationality: "Indian",
        id_status: "missing",
        created_at: now
      });
    }

    // Children
    const totalChildren = Math.max(0, payload.children || 0);
    for (let j = 1; j <= totalChildren; j++) {
      this.data.bookingGuests.push({
        id: "bg_" + crypto.randomUUID(),
        booking_request_id: reqId,
        role: "Child",
        name: `Child ${j}`,
        nationality: "Indian",
        id_status: "missing",
        created_at: now
      });
    }

    this.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_request_id: reqId,
      from_status: "new",
      to_status: "new",
      changed_by: "system",
      reason: `Booking request received via ${payload.source || "website"}`,
      created_at: now
    });

    if (payload.payment && payload.payment.verified) {
      if (!this.data.externalPayments) this.data.externalPayments = [];
      this.data.externalPayments.push({
        id: "exp_" + crypto.randomUUID(),
        booking_reference: reference,
        gateway_reference: payload.payment.gatewayReference,
        amount_paise: payload.payment.amountPaise,
        payment_mode: payload.payment.paymentMode,
        verified: true,
        created_at: now
      });
    }

    // Emit notification for Reception
    this.createAlarm({
      title: `New Online Booking: ${payload.guestName} (${reference})`,
      description: `New online booking request for ${rt?.name || 'Room'}. Dates: ${payload.checkInDate} to ${payload.checkOutDate}. Pax: ${bookingRequest.adults} Adults, ${bookingRequest.children} Children. Quoted: ₹${Math.floor(grandTotalPaise / 100)}.`,
      category: "front_desk",
      urgency: "low",
      targetRoles: ["reception", "manager"],
      roomNumber: undefined
    });

    const response = {
      success: true,
      id: reqId,
      bookingId: reqId,
      bookingReference: reference,
      externalReference: payload.externalReference,
      status: "new",
      source: payload.source || "website",
      roomTypeName: rt?.name || "Room",
      checkInDate: payload.checkInDate,
      checkOutDate: payload.checkOutDate,
      nights,
      grandTotalPaise,
      grandTotalRupees: Math.floor(grandTotalPaise / 100),
      advancePaidPaise,
      advancePaidRupees: Math.floor(advancePaidPaise / 100),
      balanceDuePaise: Math.max(0, grandTotalPaise - advancePaidPaise),
      balanceDueRupees: Math.floor(Math.max(0, grandTotalPaise - advancePaidPaise) / 100),
      expiresAt
    };

    if (idempotencyKey) {
      if (!this.data.idempotencyRecords) this.data.idempotencyRecords = {};
      if (!this.data.roomBlocks) this.data.roomBlocks = [];
      if (!this.data.calendarAlerts) this.data.calendarAlerts = [];
      if (!this.data.restaurantTables) this.data.restaurantTables = [];
      if (!this.data.staffShifts) this.data.staffShifts = [];
      if (!this.data.housekeepingTasks) this.data.housekeepingTasks = [];
      if (!this.data.servicesCatalogue) this.data.servicesCatalogue = [];
      if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
      if (!this.data.settingHistory) this.data.settingHistory = [];
      if (!this.data.emailLogs) this.data.emailLogs = [];
      if (!this.data.taxCategories) this.data.taxCategories = [];
      if (!this.data.accommodationSlabs) this.data.accommodationSlabs = [];
      this.data.idempotencyRecords[idempotencyKey] = response;
    }

    this.save();
    return response;
  }

  acceptOnlineBookingRequest(id: string, assignedRoomId: string, staffUserId: string, upgradeDowngradeReason?: string) {
    const req = (this.data.onlineBookingRequests || []).find(r => r.id === id || r.reference === id);
    if (!req) {
      throw new Error("Online booking request not found.");
    }

    // Concurrency guard: If already handled, throw informative message
    if (req.status !== "new" && req.status !== "under_review") {
      const handler = this.getUsers().find(u => u.id === req.handled_by_user_id);
      throw new Error(`Already handled by ${handler?.full_name || "another staff member"} (${req.status})`);
    }

    const room = this.findRoomById(assignedRoomId);
    if (!room) {
      throw new Error("Assigned room does not exist.");
    }
    if (room.status === "blocked" || room.status === "maintenance") {
      throw new Error(`Room ${room.room_number} is currently ${room.status} and cannot be assigned.`);
    }

    // Exclusion check: atomic collision guard
    if (!this.isRoomAvailableForStay(assignedRoomId, req.check_in_date, req.check_out_date)) {
      throw new Error(`Room ${room.room_number} is already booked or occupied for the requested dates (${req.check_in_date} to ${req.check_out_date}).`);
    }

    if (room.room_type_id !== req.requested_room_type_id && !upgradeDowngradeReason) {
      throw new Error("Changing room type requires a documented reason and manager approval.");
    }

    const now = new Date().toISOString();

    const guest = this.resolveOrCreateGuest({
      fullName: req.guest_name,
      mobile: req.guest_mobile,
      email: req.guest_email || null,
      countVisit: true
    });

    const resId = "res_" + crypto.randomUUID();
    const reservation: ReservationRecord = {
      id: resId,
      guest_id: guest!.id,
      status: "confirmed",
      booked_by: "Reception Staff",
      source: "website",
      external_reference: req.external_reference,
      booking_reference: req.reference,
      special_requests: req.special_requests,
      created_at: now,
      updated_at: now
    };

    const rrId = "rr_" + crypto.randomUUID();
    const reservationRoom: ReservationRoomRecord = {
      id: rrId,
      reservation_id: resId,
      room_id: assignedRoomId,
      check_in_date: req.check_in_date,
      check_out_date: req.check_out_date,
      rate_per_night_paise: req.quoted_base_rate_paise,
      gst_rate_percent: req.quoted_gst_percent,
      status: "confirmed",
      created_at: now
    };

    this.data.reservations.push(reservation);
    this.data.reservationRooms.push(reservationRoom);

    req.assigned_room_id = assignedRoomId;
    req.assigned_reservation_id = resId;
    req.handled_by_user_id = staffUserId;
    req.updated_at = now;

    const guests = (this.data.bookingGuests || []).filter(g => g.booking_request_id === req.id);
    const allVerified = guests.length > 0 && guests.every(g => g.id_status === "verified" || g.role === "Child");
    const nextStatus: OnlineBookingStatus = allVerified ? "ready_for_arrival" : "id_pending";

    const oldStatus = req.status;
    req.status = nextStatus;

    this.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_request_id: req.id,
      from_status: oldStatus,
      to_status: "accepted",
      changed_by: staffUserId,
      reason: upgradeDowngradeReason || `Accepted and assigned Room ${room.room_number}`,
      created_at: now
    });

    this.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_request_id: req.id,
      from_status: "accepted",
      to_status: nextStatus,
      changed_by: staffUserId,
      reason: allVerified ? "All guest IDs verified" : "Awaiting guest ID upload",
      created_at: now
    });

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const linkExpiresAt = new Date(new Date(req.check_out_date).getTime() + 86400000).toISOString();

    if (!this.data.preArrivalLinks) this.data.preArrivalLinks = [];
    this.data.preArrivalLinks.push({
      id: "pal_" + crypto.randomUUID(),
      booking_request_id: req.id,
      token_hash: tokenHash,
      raw_token: rawToken,
      consent_obtained: false,
      expires_at: linkExpiresAt,
      created_at: now
    });

    if (!this.data.bookingMessages) this.data.bookingMessages = [];
    this.data.bookingMessages.push({
      id: "msg_" + crypto.randomUUID(),
      booking_request_id: req.id,
      channel: "email",
      template_name: "booking_confirmation_voucher",
      recipient: req.guest_email || req.guest_mobile,
      payload: {
        reference: req.reference,
        roomNumber: room.room_number,
        preArrivalUrl: `/pre-arrival/${rawToken}`
      },
      status: "sent",
      sent_at: now,
      created_at: now
    });

    this.data.bookingMessages.push({
      id: "msg_" + crypto.randomUUID(),
      booking_request_id: req.id,
      channel: "whatsapp",
      template_name: "booking_confirmation_voucher",
      recipient: req.guest_mobile,
      payload: {
        reference: req.reference,
        roomNumber: room.room_number,
        preArrivalUrl: `/pre-arrival/${rawToken}`
      },
      status: "sent",
      sent_at: now,
      created_at: now
    });

    this.save();
    return {
      success: true,
      booking: this.findOnlineBookingRequestById(req.id),
      preArrivalToken: rawToken,
      preArrivalUrl: `/pre-arrival/${rawToken}`
    };
  }

  rejectOnlineBookingRequest(id: string, staffUserId: string, reason: string) {
    if (!reason || !reason.trim()) {
      throw new Error("A rejection reason is mandatory.");
    }

    const req = (this.data.onlineBookingRequests || []).find(r => r.id === id || r.reference === id);
    if (!req) {
      throw new Error("Online booking request not found.");
    }

    if (req.status !== "new" && req.status !== "under_review") {
      const handler = this.getUsers().find(u => u.id === req.handled_by_user_id);
      throw new Error(`Already handled by ${handler?.full_name || "another staff member"} (${req.status})`);
    }

    const now = new Date().toISOString();
    const oldStatus = req.status;
    req.status = "rejected";
    req.rejection_reason = reason.trim();
    req.handled_by_user_id = staffUserId;
    req.updated_at = now;

    if (req.advance_paid_paise > 0) {
      req.payment_status = "refund_pending";
    }

    this.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_request_id: req.id,
      from_status: oldStatus,
      to_status: "rejected",
      changed_by: staffUserId,
      reason: reason.trim(),
      created_at: now
    });

    if (!this.data.bookingMessages) this.data.bookingMessages = [];
    this.data.bookingMessages.push({
      id: "msg_" + crypto.randomUUID(),
      booking_request_id: req.id,
      channel: "email",
      template_name: "booking_rejected",
      recipient: req.guest_email || req.guest_mobile,
      payload: {
        reference: req.reference,
        reason: reason.trim(),
        refundStatus: req.payment_status === "refund_pending" ? "Advance payment flagged for manager refund approval" : "No payment collected"
      },
      status: "sent",
      sent_at: now,
      created_at: now
    });

    this.save();
    return { success: true, booking: this.findOnlineBookingRequestById(req.id) };
  }

  expireStaleOnlineBookingRequests(currentTime = new Date()): OnlineBookingRequestRecord[] {
    const nowIso = currentTime.toISOString();
    const expiredList: OnlineBookingRequestRecord[] = [];

    for (const req of (this.data.onlineBookingRequests || [])) {
      if ((req.status === "new" || req.status === "under_review") && new Date(req.expires_at) <= currentTime) {
        const oldStatus = req.status;
        req.status = "expired";
        req.rejection_reason = "Request expired due to lack of staff confirmation within 24 hours";
        req.updated_at = nowIso;

        this.data.bookingStatusHistory.push({
          id: "bsh_" + crypto.randomUUID(),
          booking_request_id: req.id,
          from_status: oldStatus,
          to_status: "expired",
          changed_by: "system",
          reason: "Expired automatically on SLA schedule",
          created_at: nowIso
        });

        if (!this.data.bookingMessages) this.data.bookingMessages = [];
        this.data.bookingMessages.push({
          id: "msg_" + crypto.randomUUID(),
          booking_request_id: req.id,
          channel: "email",
          template_name: "booking_expired",
          recipient: req.guest_email || req.guest_mobile,
          payload: { reference: req.reference, reason: "Expired automatically after 24 hours without confirmation." },
          status: "sent",
          sent_at: nowIso,
          created_at: nowIso
        });

        expiredList.push(req);
      }
    }

    if (expiredList.length > 0) {
      this.save();
    }
    return expiredList;
  }

  findPreArrivalLink(token: string) {
    if (!token) return null;
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const link = (this.data.preArrivalLinks || []).find(l => l.token_hash === tokenHash || l.raw_token === token);
    if (!link) return null;

    if (new Date() > new Date(link.expires_at)) {
      return null;
    }

    const booking = (this.data.onlineBookingRequests || []).find(r => r.id === link.booking_request_id);
    if (!booking) return null;

    if (["checked_in", "rejected", "expired", "cancelled", "no_show"].includes(booking.status)) {
      return null;
    }

    const bookingDTO = this.findOnlineBookingRequestById(booking.id);
    return { link, booking: bookingDTO };
  }

  submitPreArrivalGuestData(rawToken: string, payload: PreArrivalSubmitPayload) {
    const found = this.findPreArrivalLink(rawToken);
    if (!found) {
      throw new Error("Invalid or expired pre-arrival link.");
    }

    if (!payload.consentObtained) {
      throw new Error("You must review and consent to the identity verification and data privacy notice.");
    }

    const { link, booking } = found;
    const now = new Date().toISOString();
    link.consent_obtained = true;
    link.consent_timestamp = now;

    if (!this.data.bookingIdDocuments) this.data.bookingIdDocuments = [];

    for (const gInput of payload.guests) {
      let guestRecord: BookingGuestRecord | undefined = this.data.bookingGuests.find(g =>
        g.booking_request_id === booking!.id &&
        (g.id === gInput.guestId || (g.role === gInput.role && g.name === gInput.name))
      );

      if (!guestRecord) {
        guestRecord = {
          id: "bg_" + crypto.randomUUID(),
          booking_request_id: booking!.id,
          role: gInput.role,
          name: gInput.name,
          date_of_birth: gInput.dateOfBirth || null,
          gender: gInput.gender || null,
          nationality: gInput.nationality || "Indian",
          passport_number: gInput.passportNumber ? `enc_${gInput.passportNumber}` : null,
          visa_number: gInput.visaNumber ? `enc_${gInput.visaNumber}` : null,
          visa_expiry_date: gInput.visaExpiryDate || null,
          id_status: "missing",
          created_at: now
        };
        this.data.bookingGuests.push(guestRecord);
      } else {
        guestRecord.name = gInput.name;
        if (gInput.dateOfBirth) guestRecord.date_of_birth = gInput.dateOfBirth;
        if (gInput.gender) guestRecord.gender = gInput.gender;
        if (gInput.nationality) guestRecord.nationality = gInput.nationality;
        if (gInput.passportNumber) guestRecord.passport_number = `enc_${gInput.passportNumber}`;
        if (gInput.visaNumber) guestRecord.visa_number = `enc_${gInput.visaNumber}`;
        if (gInput.visaExpiryDate) guestRecord.visa_expiry_date = gInput.visaExpiryDate;
      }

      if (guestRecord.date_of_birth) {
        const arrivalDate = new Date(booking!.checkInDate);
        const dob = new Date(guestRecord.date_of_birth);
        let age = arrivalDate.getFullYear() - dob.getFullYear();
        const m = arrivalDate.getMonth() - dob.getMonth();
        if (m < 0 || (m === 0 && arrivalDate.getDate() < dob.getDate())) {
          age--;
        }
        guestRecord.age = Math.max(0, age);
      }

      if (guestRecord.nationality && guestRecord.nationality !== "Indian") {
        if (!this.data.complianceTasks) this.data.complianceTasks = [];
        this.data.complianceTasks.push({
          id: "task_form_c_" + crypto.randomUUID(),
          stay_id: booking!.assignedReservationId || "online_booking",
          guest_id: guestRecord.id,
          type: "form_c",
          guest_name: guestRecord.name,
          status: "pending",
          notes: `Passport: ${gInput.passportNumber || "N/A"}, Visa: ${gInput.visaNumber || "N/A"}, Country: ${guestRecord.nationality}`,
          created_at: now
        });
      }

      if (gInput.imageBase64 || gInput.idNumber) {
        const idType = gInput.idType || "Voter ID";
        const rawId = gInput.idNumber || "WB" + Math.floor(100000 + Math.random() * 900000);
        const masked = rawId.slice(-4).padStart(rawId.length, "•");
        const docId = "doc_" + crypto.randomUUID();

        const vaultOriginal = `vault/${booking!.reference}/${guestRecord.id}_original.jpg`;
        const vaultCropped = `vault/${booking!.reference}/${guestRecord.id}_cropped.jpg`;

        const existingDoc = this.data.bookingIdDocuments.find(d => d.booking_guest_id === guestRecord!.id);
        if (existingDoc) {
          existingDoc.id_type = idType;
          existingDoc.id_number_masked = masked;
          existingDoc.id_number_encrypted = `enc_${rawId}`;
          existingDoc.vault_original_key = vaultOriginal;
          existingDoc.vault_cropped_key = vaultCropped;
          existingDoc.ocr_confidence = 0.95;
          existingDoc.ocr_raw_data = { name: guestRecord.name, dob: guestRecord.date_of_birth, idType, idNumber: rawId };
        } else {
          this.data.bookingIdDocuments.push({
            id: docId,
            booking_guest_id: guestRecord.id,
            id_type: idType,
            id_number_masked: masked,
            id_number_encrypted: `enc_${rawId}`,
            vault_original_key: vaultOriginal,
            vault_cropped_key: vaultCropped,
            ocr_confidence: 0.95,
            ocr_raw_data: { name: guestRecord.name, dob: guestRecord.date_of_birth, idType, idNumber: rawId },
            created_at: now
          });
        }

        guestRecord.id_status = "uploaded";
      }
    }

    this.save();
    return { success: true, booking: this.findOnlineBookingRequestById(booking!.id) };
  }

  verifyBookingGuestId(guestId: string, staffUserId: string) {
    const guest = (this.data.bookingGuests || []).find(g => g.id === guestId);
    if (!guest) throw new Error("Booking guest not found.");

    const doc = (this.data.bookingIdDocuments || []).find(d => d.booking_guest_id === guest.id);
    const now = new Date().toISOString();

    if (doc) {
      doc.verified_by = staffUserId;
      doc.verified_at = now;
      doc.rejection_reason = null;
    }

    guest.id_status = "verified";

    const booking = (this.data.onlineBookingRequests || []).find(r => r.id === guest.booking_request_id);
    if (booking) {
      const allGuests = (this.data.bookingGuests || []).filter(g => g.booking_request_id === booking.id);
      const allRequiredVerified = allGuests.every(g => g.id_status === "verified" || g.role === "Child");

      if (allRequiredVerified && booking.assigned_room_id && booking.status === "id_pending") {
        const oldStatus = booking.status;
        booking.status = "ready_for_arrival";
        booking.updated_at = now;

        this.data.bookingStatusHistory.push({
          id: "bsh_" + crypto.randomUUID(),
          booking_request_id: booking.id,
          from_status: oldStatus,
          to_status: "ready_for_arrival",
          changed_by: staffUserId,
          reason: "All required guest IDs verified by staff",
          created_at: now
        });
      }
    }

    this.save();
    return { success: true, guest, booking: booking ? this.findOnlineBookingRequestById(booking.id) : undefined };
  }

  requestBookingGuestIdReupload(guestId: string, staffUserId: string, reason: string) {
    if (!reason || !reason.trim()) {
      throw new Error("Re-upload request reason is mandatory.");
    }
    const guest = (this.data.bookingGuests || []).find(g => g.id === guestId);
    if (!guest) throw new Error("Booking guest not found.");

    const doc = (this.data.bookingIdDocuments || []).find(d => d.booking_guest_id === guest.id);
    const now = new Date().toISOString();

    guest.id_status = "rejected";
    if (doc) {
      doc.rejection_reason = reason.trim();
    }

    const booking = (this.data.onlineBookingRequests || []).find(r => r.id === guest.booking_request_id);
    if (booking) {
      const link = (this.data.preArrivalLinks || []).find(l => l.booking_request_id === booking.id);
      if (!this.data.bookingMessages) this.data.bookingMessages = [];
      this.data.bookingMessages.push({
        id: "msg_" + crypto.randomUUID(),
        booking_request_id: booking.id,
        channel: "email",
        template_name: "id_reupload_requested",
        recipient: booking.guest_email || booking.guest_mobile,
        payload: {
          reference: booking.reference,
          guestName: guest.name,
          reason: reason.trim(),
          preArrivalUrl: link ? `/pre-arrival/${link.raw_token}` : ""
        },
        status: "sent",
        sent_at: now,
        created_at: now
      });
    }

    this.save();
    return { success: true, guest };
  }

  checkInOnlineBooking(bookingId: string, payload: { allocations: CheckinRoomAllocation[]; advancePaidPaise?: number; paymentMode?: string }, staffUserId: string) {
    const booking = (this.data.onlineBookingRequests || []).find(r => r.id === bookingId || r.reference === bookingId);
    if (!booking) {
      throw new Error("Online booking request not found.");
    }

    const checkinResult = this.completeCheckin(
      payload.allocations,
      payload.advancePaidPaise || booking.advance_paid_paise || 0,
      payload.paymentMode || "Cash",
      staffUserId,
      { reservationId: booking.assigned_reservation_id || undefined }
    );

    const now = new Date().toISOString();
    const oldStatus = booking.status;
    booking.status = "checked_in";
    booking.updated_at = now;

    const link = (this.data.preArrivalLinks || []).find(l => l.booking_request_id === booking.id);
    if (link) {
      link.used_at = now;
    }

    this.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_request_id: booking.id,
      from_status: oldStatus,
      to_status: "checked_in",
      changed_by: staffUserId,
      reason: `Checked-in via Front Desk Check-in Service (Group Booking ${checkinResult.groupBookingId})`,
      created_at: now
    });

    this.save();
    return {
      success: true,
      checkinResult,
      booking: this.findOnlineBookingRequestById(booking.id)
    };
  }

  // ==========================================
  // GST ENGINE & TAX SETTINGS
  // ==========================================
  getSettingValue<T>(key: string, fallback: T): T {
    const rec = this.getSetting(key);
    if (!rec) return fallback;
    try {
      return JSON.parse(rec.value) as T;
    } catch {
      return (rec.value as unknown) as T;
    }
  }

  setSettingValue(key: string, value: unknown): void {
    const serialized = typeof value === "string" ? value : JSON.stringify(value);
    const now = new Date().toISOString();
    const existing = this.getSetting(key);
    if (existing) {
      existing.value = serialized;
      existing.updated_at = now;
    } else {
      if (!this.data.systemSettings) this.data.systemSettings = [];
      this.data.systemSettings.push({
        key,
        value: serialized,
        updated_at: now
      } as any);
    }
    this.save();
  }

  // GST & Tax Engine Settings Helpers
  getGstEngineConfig(): GstEngineConfig {
    return {
      registrationType: this.getSettingValue<GstRegistrationType>("gst_registration_type", "regular"),
      propertyGstin: this.getSettingValue<string>("gstin", "19BDJPD6308M1Z9"),
      restaurantGstin: this.getSettingValue<string>("gstin_restaurant", "19BDJPD6308M1Z9"),
      stateCode: this.getSettingValue<string>("property_state_code", "19"),
      igstEnabled: this.getSettingValue<boolean>("gst_igst_enabled", false),
      defaultPricingMode: this.getSettingValue<PricingMode>("gst_pricing_mode", "exclusive"),
      roundingPolicy: this.getSettingValue<RoundingPolicy>("gst_rounding_policy", "invoice"),
      invoicePrefix: this.getSettingValue<string>("invoice_prefix", "CV/"),
      compositionDisclaimer: this.getSettingValue<string>("gst_composition_disclaimer", "Composition taxable person, not eligible to collect tax on supplies.")
    };
  }

  getTaxCategories(): GstTaxCategory[] {
    if (!this.data.taxCategories) this.data.taxCategories = [];
    return [...this.data.taxCategories];
  }

  getActiveTaxCategories(): GstTaxCategory[] {
    return this.getTaxCategories().filter(c => !c.effective_to);
  }

  getEffectiveTaxCategoryById(id: string): GstTaxCategory | undefined {
    const active = this.getActiveTaxCategories();
    return active.find(c => c.id === id) || this.getTaxCategories().find(c => c.id === id);
  }

  insertTaxCategory(cat: GstTaxCategory) {
    if (!this.data.taxCategories) this.data.taxCategories = [];
    const idx = this.data.taxCategories.findIndex(c => c.id === cat.id && !c.effective_to);
    if (idx >= 0) {
      this.data.taxCategories[idx] = cat;
    } else {
      this.data.taxCategories.push(cat);
    }
    this.save();
  }

  /**
   * Closes the currently active row with effective_to and inserts a new effective-dated row
   * so historical bills never change.
   */
  updateTaxCategoryEffectiveDated(cat: GstTaxCategory) {
    if (!this.data.taxCategories) this.data.taxCategories = [];
    const now = cat.effective_from || new Date().toISOString();
    const activeIdx = this.data.taxCategories.findIndex(c => c.id === cat.id && !c.effective_to);
    if (activeIdx >= 0) {
      const prev = this.data.taxCategories[activeIdx];
      this.data.taxCategories[activeIdx] = {
        ...prev,
        id: `${prev.id}_hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        effective_to: now
      };
    }
    this.data.taxCategories.push({
      ...cat,
      effective_from: now,
      effective_to: null
    });
    this.save();
  }

  getTaxTreatmentRuleSettings(): TaxTreatmentRuleSettings {
    const raw = this.getSettingValue<any>("tax_treatment_rules", null);
    if (!raw) return { ...DEFAULT_TAX_TREATMENT_SETTINGS };
    const parsed = typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return {}; } })() : raw;
    return {
      ...DEFAULT_TAX_TREATMENT_SETTINGS,
      ...(parsed || {})
    };
  }

  getNextSeparateBillNumber(prefix?: string): string {
    const fy = getIndianFyShort();
    const key = `separate_bill_seq_${fy}`;
    const current = Number(this.getSettingValue<number>(key, 0)) || 0;
    const next = current + 1;
    this.setSettingValue(key, next);
    const rules = this.getTaxTreatmentRuleSettings();
    return formatGapFreeDocNumber(prefix || rules.separateBillSeriesPrefix || "CVG", fy, next);
  }

  getUnclassifiedTaxItems() {
    const items = (this.data.menuItems || [])
      .filter((m: any) => !m.tax_treatment)
      .map((m: any) => ({ kind: "menu_item" as const, id: m.id, name: m.name, categoryId: m.category_id, pricePaise: m.price_paise }));
    const variants = (this.data.menuItemVariants || [])
      .filter((v: any) => !v.tax_treatment)
      .map((v: any) => ({ kind: "menu_variant" as const, id: v.id, name: v.name, itemId: v.item_id, pricePaise: v.price_paise }));
    const options = (this.data.menuItemOptions || [])
      .filter((o: any) => !o.tax_treatment)
      .map((o: any) => ({ kind: "menu_option" as const, id: o.id, name: o.name, itemId: o.item_id, pricePaise: o.extra_price_paise }));
    const roomItems = (this.data.roomItems || [])
      .filter((r: any) => !r.tax_treatment && r.is_chargeable !== false)
      .map((r: any) => ({ kind: "room_item" as const, id: r.id, name: r.name, pricePaise: r.price_paise }));
    const services = (this.data.servicesCatalogue || [])
      .filter((s: any) => !s.tax_treatment)
      .map((s: any) => ({ kind: "service" as const, id: s.id, name: s.name, pricePaise: s.price_paise }));
    return {
      items,
      variants,
      options,
      roomItems,
      services,
      totalUnclassified: items.length + variants.length + options.length + roomItems.length + services.length
    };
  }

  updateTaxCategory(id: string, updates: Partial<GstTaxCategory>) {
    if (!this.data.taxCategories) this.data.taxCategories = [];
    const cat = this.data.taxCategories.find(c => c.id === id);
    if (cat) {
      Object.assign(cat, updates);
      this.save();
    }
    return cat;
  }

  getAccommodationSlabs(): AccommodationSlabRule[] {
    if (!this.data.accommodationSlabs) this.data.accommodationSlabs = [];
    return [...this.data.accommodationSlabs];
  }

  insertAccommodationSlab(slab: AccommodationSlabRule) {
    if (!this.data.accommodationSlabs) this.data.accommodationSlabs = [];
    const idx = this.data.accommodationSlabs.findIndex(s => s.id === slab.id);
    if (idx >= 0) {
      this.data.accommodationSlabs[idx] = slab;
    } else {
      this.data.accommodationSlabs.push(slab);
    }
    this.save();
  }

  updateAccommodationSlab(id: string, updates: Partial<AccommodationSlabRule>) {
    if (!this.data.accommodationSlabs) this.data.accommodationSlabs = [];
    const slab = this.data.accommodationSlabs.find(s => s.id === id);
    if (slab) {
      Object.assign(slab, updates);
      this.save();
    }
    return slab;
  }

  getSettingHistory(category?: string): SettingHistoryRecord[] {
    if (!this.data.settingHistory) this.data.settingHistory = [];
    const list = category
      ? this.data.settingHistory.filter(h => h.category === category)
      : this.data.settingHistory;
    return [...list].reverse();
  }

  insertSettingHistory(record: SettingHistoryRecord) {
    if (!this.data.settingHistory) this.data.settingHistory = [];
    this.data.settingHistory.push(record);
    this.save();
  }

  revertSetting(historyId: string, revertedBy: string, revertedByName: string): { success: boolean; revertedKey: string; revertedValue: string } {
    if (!this.data.settingHistory) this.data.settingHistory = [];
    const item = this.data.settingHistory.find(h => h.id === historyId);
    if (!item) {
      throw new Error(`Setting history record ${historyId} not found`);
    }
    if (!item.is_revertible) {
      throw new Error("Financial and tax settings cannot be automatically reverted. Please update manually with 2FA authorization.");
    }

    const currentSetting = this.getSetting(item.key);
    const currentValue = currentSetting ? currentSetting.value : "";

    this.insertSetting({
      key: item.key,
      value: item.old_value,
      category: item.category,
      updated_by: revertedBy,
      updated_by_name: revertedByName,
      updated_at: new Date().toISOString()
    });

    this.insertSettingHistory({
      id: "sh_" + crypto.randomUUID(),
      key: item.key,
      old_value: currentValue,
      new_value: item.old_value,
      category: item.category,
      changed_by: revertedBy,
      changed_by_name: revertedByName,
      reason: `Reverted to previous state from history record ${historyId}`,
      is_revertible: true,
      created_at: new Date().toISOString()
    });

    return { success: true, revertedKey: item.key, revertedValue: item.old_value };
  }

  getServicesCatalogue(): ServiceExtraItemRecord[] {
    if (!this.data.servicesCatalogue) this.data.servicesCatalogue = [];
    return [...this.data.servicesCatalogue];
  }

  insertServiceExtraItem(item: ServiceExtraItemRecord) {
    if (!this.data.servicesCatalogue) this.data.servicesCatalogue = [];
    const idx = this.data.servicesCatalogue.findIndex(s => s.id === item.id);
    if (idx >= 0) {
      this.data.servicesCatalogue[idx] = item;
    } else {
      this.data.servicesCatalogue.push(item);
    }
    this.save();
  }

  updateServiceExtraItem(id: string, updates: Partial<ServiceExtraItemRecord>) {
    if (!this.data.servicesCatalogue) this.data.servicesCatalogue = [];
    const item = this.data.servicesCatalogue.find(s => s.id === id);
    if (item) {
      Object.assign(item, updates, { updated_at: new Date().toISOString() });
      this.save();
    }
    return item;
  }

  // ==========================================
  // RESERVATION MANAGEMENT
  // ==========================================
  findReservationById(id: string): ReservationRecord | undefined {
    return this.data.reservations.find(r => r.id === id);
  }

  updateReservation(id: string, updates: Partial<ReservationRecord>): ReservationRecord | null {
    const res = this.data.reservations.find(r => r.id === id);
    if (!res) return null;
    Object.assign(res, updates, { updated_at: new Date().toISOString() });
    this.save();
    return res;
  }

  findReservationRoomByReservationId(resId: string): ReservationRoomRecord | undefined {
    return this.data.reservationRooms.find(rr => rr.reservation_id === resId);
  }

  updateReservationRoom(id: string, updates: Partial<ReservationRoomRecord>): ReservationRoomRecord | null {
    const rr = this.data.reservationRooms.find(r => r.id === id);
    if (!rr) return null;
    Object.assign(rr, updates);
    this.save();
    return rr;
  }

  cancelReservation(resId: string, reason: string): { success: boolean; cancellationFeePaise: number } {
    const res = this.data.reservations.find(r => r.id === resId);
    if (!res) throw new Error("Reservation not found");
    const isLinkedGroup = (this.data.groupBookings || []).some(
      (g: any) => g.reservation_id === resId || (res.booking_reference && g.group_code === res.booking_reference)
    );
    if (isLinkedGroup) {
      throw new Error("Group booking reservations must be cancelled from Group Reservations.");
    }
    if (res.status === "cancelled") throw new Error("Reservation is already cancelled");
    if (res.status === "checked_in") throw new Error("Checked-in reservation cannot be cancelled directly; please check out instead");

    const now = new Date();
    const resRooms = this.data.reservationRooms.filter(r => r.reservation_id === resId);
    let feePaise = 0;
    const policy = this.getSettingValue<string>("cancellation_policy", "24h_full_refund");
    for (const rr of resRooms) {
      if (feePaise === 0) {
        const checkInDate = new Date(rr.check_in_date);
        const hoursUntilCheckIn = (checkInDate.getTime() - now.getTime()) / (1000 * 60 * 60);

        if (policy === "non_refundable" || policy === "first_night_fee") {
          feePaise = rr.rate_per_night_paise;
        } else if (hoursUntilCheckIn < 24) {
          feePaise = rr.rate_per_night_paise;
        }
      }
      rr.status = "cancelled";
    }
    res.status = "cancelled";
    (res as any).cancel_reason = reason;
    (res as any).cancellation_fee_paise = feePaise;
    res.updated_at = now.toISOString();
    this.save();
    return { success: true, cancellationFeePaise: feePaise };
  }

  deleteReservation(resId: string): {
    success: boolean;
    deletedReservationId: string;
    bookingReference: string | null;
    removedAdvancePaise: number;
    removedPaymentsCount: number;
  } {
    const idx = this.data.reservations.findIndex(r => r.id === resId);
    if (idx === -1) throw new Error("Reservation not found");
    const res = this.data.reservations[idx] as any;

    const isLinkedGroup = (this.data.groupBookings || []).some((g: any) => g.reservation_id === resId);
    if (isLinkedGroup) {
      throw new Error("Group booking reservations must be deleted from Group Reservations.");
    }

    const activeStay = (this.data.stays || []).find(
      s => s.reservation_id === resId && s.status === "active"
    );
    if (res.status === "checked_in" || activeStay) {
      throw new Error("Checked-in reservation cannot be deleted; please check out first.");
    }

    const linkedInvoice = (this.data.invoices || []).find(i => {
      if ((i as any).reservation_id === resId) return true;
      const stay = (this.data.stays || []).find(s => s.id === i.stay_id);
      return Boolean(stay && stay.reservation_id === resId);
    });
    if (res.status === "checked_out" || linkedInvoice) {
      throw new Error("Checked-out reservation with an issued invoice cannot be deleted.");
    }

    const removedAdvancePaise = Math.max(
      0,
      Number(res.advancePaidPaise ?? res.advance_paid_paise ?? 0)
    );
    const bookingReference = res.booking_reference || null;

    this.data.reservations.splice(idx, 1);
    this.data.reservationRooms = (this.data.reservationRooms || []).filter(
      rr => rr.reservation_id !== resId
    );

    const beforePayCount = (this.data.externalPayments || []).length;
    this.data.externalPayments = (this.data.externalPayments || []).filter((p: any) => {
      if (p.reservation_id === resId) return false;
      if (bookingReference && p.booking_reference === bookingReference) return false;
      if (res.external_reference && p.booking_reference === res.external_reference) return false;
      return true;
    });
    const removedPaymentsCount = beforePayCount - (this.data.externalPayments || []).length;

    for (const ob of (this.data.onlineBookingRequests || []) as any[]) {
      if (ob.assigned_reservation_id === resId) {
        ob.assigned_reservation_id = null;
      }
    }

    this.save();
    return {
      success: true,
      deletedReservationId: resId,
      bookingReference,
      removedAdvancePaise,
      removedPaymentsCount
    };
  }

  extendReservation(resId: string, newCheckOutDate: string): { success: boolean; newCheckOutDate: string; additionalNights: number; additionalPaise: number } {
    const res = this.data.reservations.find(r => r.id === resId);
    if (!res) throw new Error("Reservation not found");
    const rr = this.data.reservationRooms.find(r => r.reservation_id === resId);
    if (!rr) throw new Error("Reservation room not found");

    const oldOut = new Date(rr.check_out_date);
    const newOut = new Date(newCheckOutDate);
    if (newOut.getTime() <= oldOut.getTime()) {
      throw new Error("New check-out date must be after current check-out date.");
    }

    if (!this.isRoomAvailableForStay(rr.room_id, rr.check_out_date, newCheckOutDate, resId)) {
      throw new Error("Cannot extend: Room is booked or occupied by another guest for the requested extension period.");
    }

    const additionalNights = Math.max(1, Math.round((newOut.getTime() - oldOut.getTime()) / (1000 * 60 * 60 * 24)));
    const additionalPaise = additionalNights * rr.rate_per_night_paise;

    rr.check_out_date = newCheckOutDate;
    res.updated_at = new Date().toISOString();
    this.save();
    return { success: true, newCheckOutDate, additionalNights, additionalPaise };
  }

  changeReservationRoom(resId: string, newRoomId: string, reason?: string): { success: boolean; newRoomNumber: string } {
    const res = this.data.reservations.find(r => r.id === resId);
    if (!res) throw new Error("Reservation not found");
    const rr = this.data.reservationRooms.find(r => r.reservation_id === resId);
    if (!rr) throw new Error("Reservation room not found");

    const targetRoom = this.findRoomById(newRoomId);
    if (!targetRoom) throw new Error("Target room not found");

    if (!this.isRoomAvailableForStay(newRoomId, rr.check_in_date, rr.check_out_date, resId)) {
      throw new Error(`Room ${targetRoom.room_number} is not available for ${rr.check_in_date} to ${rr.check_out_date}.`);
    }

    const oldRoom = this.findRoomById(rr.room_id);
    rr.room_id = newRoomId;
    (res as any).room_change_log = (res as any).room_change_log || [];
    (res as any).room_change_log.push({
      fromRoomNumber: oldRoom?.room_number || "Unknown",
      toRoomNumber: targetRoom.room_number,
      reason: reason || "Room change requested by guest/staff",
      timestamp: new Date().toISOString()
    });
    res.updated_at = new Date().toISOString();
    this.save();
    return { success: true, newRoomNumber: targetRoom.room_number };
  }

  getReservationCalendar(startDate: string, endDate: string) {
    const rooms = this.getRooms();
    const reservationRooms = this.getReservationRooms();
    const reservations = this.getReservations();
    const guests = this.getGuests();
    const stays = this.getStays();

    const start = new Date(startDate);
    const end = new Date(endDate);
    const dates: string[] = [];
    const cur = new Date(start);
    while (cur <= end) {
      dates.push(cur.toISOString().split("T")[0]);
      cur.setDate(cur.getDate() + 1);
    }

    const roomRows = rooms.map(room => {
      const dayStatuses: Record<string, {
        status: "available" | "occupied" | "reserved" | "blocked";
        kind?: "checkin" | "reservation" | "blocked";
        guestName?: string;
        guestMobile?: string;
        bookingReference?: string;
        checkInDate?: string;
        checkOutDate?: string;
        checkInTime?: string;
        checkOutTime?: string;
        ratePerNightPaise?: number;
        advancePaidPaise?: number;
        gstRateMode?: string;
        gstRatePercent?: number;
        reservationId?: string;
        stayId?: string;
        groupBookingId?: string;
        groupCode?: string;
      }> = {};

      for (const d of dates) {
        if (room.status === "blocked" || room.status === "maintenance") {
          dayStatuses[d] = { status: "blocked", kind: "blocked" };
          continue;
        }

        // Check active stays (Checked-In, including same-day/hourly)
        const activeStay = stays.find(s => {
          if ((s.room_id !== room.id && s.room_number !== room.room_number) || s.status !== "active") return false;
          if (s.check_in_date === s.check_out_date) return d === s.check_in_date;
          return d >= s.check_in_date && d < s.check_out_date;
        });

        if (activeStay) {
          const gb = this.data.groupBookings.find(g => g.id === activeStay.group_booking_id) as any;
          const company = gb?.company_id
            ? (this.data.companies || []).find((c: any) => c.id === gb.company_id)
            : undefined;
          const occ = this.data.stayOccupants.find(o => o.stay_id === activeStay.id && o.role === "lead")
            || this.data.stayOccupants.find(o => o.stay_id === activeStay.id);
          const leadGuest =
            (gb ? guests.find(g => g.id === gb.lead_guest_id) : undefined) ||
            (occ ? guests.find(g => g.id === occ.guest_id) : undefined);
          dayStatuses[d] = {
            status: "occupied",
            kind: "checkin",
            stayId: activeStay.id,
            groupBookingId: gb?.id || undefined,
            guestName: company?.name || leadGuest?.full_name || gb?.group_name || "Checked-In Guest",
            guestMobile: leadGuest?.mobile || "",
            bookingReference: gb?.group_code || activeStay.id.slice(-8),
            checkInDate: activeStay.check_in_date,
            checkOutDate: activeStay.check_out_date,
            ratePerNightPaise: Number((activeStay as any).rent_per_night_paise ?? activeStay.rate_paise ?? 0),
            advancePaidPaise: Number(gb?.advance_paid_paise ?? (activeStay as any).advance_paid_paise ?? 0),
            groupCode: gb?.group_code || undefined
          };
          continue;
        }

        // Check active reservations (must also ensure parent reservation is not cancelled/checked_out)
        const activeResRoom = reservationRooms.find(rr => {
          if (rr.room_id !== room.id || !["confirmed", "held"].includes(rr.status)) return false;
          const resObj = reservations.find(r => r.id === rr.reservation_id);
          if (!resObj || resObj.status === "cancelled" || resObj.status === "checked_out") return false;
          if (rr.check_in_date === rr.check_out_date) return d === rr.check_in_date;
          return d >= rr.check_in_date && d < rr.check_out_date;
        });

        if (activeResRoom) {
          const resObj = reservations.find(r => r.id === activeResRoom.reservation_id);
          const guest = resObj ? guests.find(g => g.id === resObj.guest_id) : undefined;
          const gb = (this.data.groupBookings || []).find(
            (g: any) =>
              g.reservation_id === resObj?.id ||
              (resObj?.booking_reference && g.group_code === resObj.booking_reference) ||
              (resObj as any)?.group_booking_id === g.id
          ) as any;
          const company = gb?.company_id
            ? (this.data.companies || []).find((c: any) => c.id === gb.company_id)
            : undefined;
          dayStatuses[d] = {
            status: "reserved",
            kind: "reservation",
            reservationId: activeResRoom.reservation_id,
            groupBookingId: gb?.id || undefined,
            guestName: company?.name || guest?.full_name || gb?.group_name || "Reserved",
            guestMobile: guest?.mobile || "",
            bookingReference: gb?.group_code || resObj?.booking_reference || resObj?.id.slice(-8),
            checkInDate: activeResRoom.check_in_date,
            checkOutDate: activeResRoom.check_out_date,
            checkInTime: (activeResRoom as any).check_in_time || undefined,
            checkOutTime: (activeResRoom as any).check_out_time || undefined,
            ratePerNightPaise: Number(activeResRoom.rate_per_night_paise || 0),
            advancePaidPaise: Number(gb?.advance_paid_paise ?? (resObj as any)?.advancePaidPaise ?? 0),
            gstRateMode: (activeResRoom as any).gst_rate_mode || (resObj as any)?.gst_rate_mode || "auto",
            gstRatePercent: activeResRoom.gst_rate_percent,
            groupCode: gb?.group_code || ((resObj?.booking_reference || "").startsWith("GRP-") ? resObj?.booking_reference || undefined : undefined)
          };
          continue;
        }

        // Fallback: Check active Group Booking room lines directly (e.g. tentative/confirmed/quotation/added group rooms)
        const activeGroupRoom = (this.data.groupRooms || []).find(gr => {
          if (gr.room_id !== room.id || ["cancelled", "checked_out"].includes(gr.status)) return false;
          const gb = (this.data.groupBookings || []).find((g: any) => g.id === gr.group_booking_id) as any;
          if (!gb || ["cancelled", "checked_out"].includes(gb.status)) return false;
          const inD = String(gr.check_in_at || gb.check_in_at || "").slice(0, 10);
          const outD = String(gr.check_out_at || gb.check_out_at || "").slice(0, 10);
          return Boolean(inD && outD && d >= inD && d < outD);
        });

        if (activeGroupRoom) {
          const gb = (this.data.groupBookings || []).find((g: any) => g.id === activeGroupRoom.group_booking_id) as any;
          const leadGuest = gb?.lead_guest_id ? guests.find(g => g.id === gb.lead_guest_id) : undefined;
          const company = gb?.company_id
            ? (this.data.companies || []).find((c: any) => c.id === gb.company_id)
            : undefined;
          const inD = String(activeGroupRoom.check_in_at || gb.check_in_at).slice(0, 10);
          const outD = String(activeGroupRoom.check_out_at || gb.check_out_at).slice(0, 10);
          const isCheckedIn = activeGroupRoom.status === "checked_in" || gb?.status === "checked_in";
          dayStatuses[d] = {
            status: isCheckedIn ? "occupied" : "reserved",
            kind: isCheckedIn ? "checkin" : "reservation",
            reservationId: gb?.reservation_id || undefined,
            stayId: activeGroupRoom.stay_id || undefined,
            groupBookingId: gb?.id,
            groupCode: gb?.group_code,
            guestName: company?.name || leadGuest?.full_name || gb?.group_name || "Group Guest",
            guestMobile: leadGuest?.mobile || "",
            bookingReference: gb?.group_code,
            checkInDate: inD,
            checkOutDate: outD,
            ratePerNightPaise: Number(activeGroupRoom.applied_rate_paise || 0),
            advancePaidPaise: Number(gb?.advance_paid_paise || 0)
          };
          continue;
        }

        dayStatuses[d] = { status: "available" };
      }

      return {
        id: room.id,
        roomNumber: room.room_number,
        floor: room.floor,
        roomTypeId: room.room_type_id,
        status: room.status,
        dayStatuses
      };
    });

    return { dates, rooms: roomRows };
  }

  // ==========================================
  // INVOICE & ORDER HELPERS
  // ==========================================
  findInvoiceById(id: string): InvoiceRecord | undefined {
    return (this.data.invoices || []).find(i => i.id === id);
  }

  updateInvoice(id: string, updates: Partial<InvoiceRecord>): InvoiceRecord | null {
    const inv = this.findInvoiceById(id);
    if (!inv) return null;
    Object.assign(inv, updates);
    this.save();
    return inv;
  }

  confirmOrderByPhone(orderId: string, staffUserId: string, staffName: string): { success: boolean; order?: OrderRecord; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };
    const now = new Date().toISOString();
    order.call_confirmed_by = staffUserId;
    order.call_confirmed_at = now;
    order.updated_at = now;
    this.save();
    return { success: true, order };
  }

  resendInvoiceEmail(invoiceId: string, recipient?: string, staffUserId?: string) {
    const inv = this.data.invoices.find(i => i.id === invoiceId || i.invoice_number === invoiceId);
    if (!inv) throw new Error("Invoice not found");
    return { success: true, message: "Invoice sent to " + (recipient || inv.customer_email || inv.customer_mobile) };
  }

  insertRoomItemCatalogue(item: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const normalized = {
      ...item,
      is_active: item.is_active !== undefined ? item.is_active : (item.active !== undefined ? item.active : true),
      price_paise: item.price_paise !== undefined ? item.price_paise : (item.rate_paise !== undefined ? item.rate_paise : 0)
    };
    const existingIdx = this.data.roomItemCatalogue.findIndex(i => i.id === item.id);
    if (existingIdx !== -1) {
      this.data.roomItemCatalogue[existingIdx] = normalized;
    } else {
      this.data.roomItemCatalogue.push(normalized);
    }
    this.save();
    return normalized;
  }

  getRoomItemCatalogue(): RoomItemCatalogueRecord[] {
    return (this.data.roomItemCatalogue || []).map(i => ({
      ...i,
      is_active: i.is_active !== undefined ? i.is_active : (i.active !== undefined ? i.active : true),
      price_paise: i.price_paise !== undefined ? i.price_paise : (i.rate_paise !== undefined ? i.rate_paise : 0)
    }));
  }

  // ==========================================
  // TABLES & SHIFTS
  // ==========================================
  ensureTables() {
    if (!this.data.restaurantTables || this.data.restaurantTables.length === 0) {
      const now = new Date().toISOString();
      const restaurantTables: RestaurantTableRecord[] = Array.from({ length: 8 }, (_, i) => ({
        id: "tbl_" + (i + 1),
        table_number: String(i + 1),
        section: "Restaurant",
        capacity: i < 4 ? 2 : 4,
        status: "free",
        updated_at: now
      }));
      const mocktailCounters: RestaurantTableRecord[] = [1, 2].map(n => ({
        id: `tbl_mc_${n}`,
        table_number: `MC-${n}`,
        section: "Mocktail Counter",
        capacity: 2,
        status: "free",
        updated_at: now
      }));
      this.data.restaurantTables = [...restaurantTables, ...mocktailCounters];
      this.save();
    } else if (
      this.data.restaurantTables.length === 12 &&
      this.data.restaurantTables.every((t, idx) => t.id === `tbl_${idx + 1}`) &&
      ["9", "10", "11", "12"].every(num => {
        const tbl = this.data.restaurantTables.find(t => t.table_number === num);
        return tbl && tbl.status === "free" && !tbl.current_order_id;
      })
    ) {
      // Auto-migrate legacy default 12-table seed to 8 Restaurant + 2 Mocktail Counter
      const now = new Date().toISOString();
      const kept = this.data.restaurantTables
        .filter(t => Number(t.table_number) <= 8)
        .map(t => ({ ...t, section: "Restaurant" }));
      const mocktailCounters: RestaurantTableRecord[] = [1, 2].map(n => ({
        id: `tbl_mc_${n}`,
        table_number: `MC-${n}`,
        section: "Mocktail Counter",
        capacity: 2,
        status: "free",
        updated_at: now
      }));
      this.data.restaurantTables = [...kept, ...mocktailCounters];
      this.save();
    }
  }

  getRestaurantTables(): RestaurantTableRecord[] {
    this.ensureTables();
    return [...(this.data.restaurantTables || [])];
  }

  updateTableStatus(tableNumber: string, status: "free" | "busy" | "bill_requested", currentOrderId?: string | null): RestaurantTableRecord | null {
    this.ensureTables();
    const table = this.data.restaurantTables.find(
      t => t.table_number === tableNumber || t.table_number === "T-" + tableNumber || t.id === "tbl_" + tableNumber
    );
    if (!table) return null;
    table.status = status;
    if (status === "free") {
      table.current_order_id = null;
      table.current_guest_name = null;
      table.occupied_at = null;
    } else if (currentOrderId) {
      table.current_order_id = currentOrderId;
      if (!table.occupied_at) table.occupied_at = new Date().toISOString();
    }
    table.updated_at = new Date().toISOString();
    this.save();
    return table;
  }

  getStaffShift(staffId: string): StaffShiftRecord | undefined {
    return (this.data.staffShifts || []).find(s => s.staff_id === staffId);
  }

  toggleStaffShift(staffId: string, onDuty?: boolean, source: "self" | "manager" = "self"): StaffShiftRecord {
    if (!this.data.staffShifts) this.data.staffShifts = [];
    if (!this.data.staffAttendance) this.data.staffAttendance = [];
    let shift = this.data.staffShifts.find(s => s.staff_id === staffId);
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const user = this.data.users.find(u => u.id === staffId);
    const staffName = user ? user.full_name : "Staff";
    const role = user ? (this.data.roles.find(r => r.id === user.role_id)?.name || "staff") : "staff";

    const wasOnDuty = shift ? shift.on_duty : false;
    const nextOnDuty = onDuty !== undefined ? onDuty : !wasOnDuty;

    if (!shift) {
      shift = {
        id: "shf_" + crypto.randomUUID(),
        staff_id: staffId,
        staff_name: staffName,
        role,
        on_duty: nextOnDuty,
        shift_start: nextOnDuty ? now : null,
        shift_end: nextOnDuty ? null : now,
        updated_at: now
      };
      this.data.staffShifts.push(shift);
    } else {
      shift.on_duty = nextOnDuty;
      if (shift.on_duty) {
        shift.shift_start = now;
        shift.shift_end = null;
      } else {
        shift.shift_end = now;
      }
      shift.updated_at = now;
    }

    // Record attendance punch-in / punch-out
    if (nextOnDuty && !wasOnDuty) {
      this.data.staffAttendance.push({
        id: "att_" + crypto.randomUUID(),
        staff_id: staffId,
        staff_name: staffName,
        role,
        date: today,
        punch_in_at: now,
        punch_out_at: null,
        duration_minutes: null,
        source
      });
    } else if (!nextOnDuty && wasOnDuty) {
      const openRecord = [...this.data.staffAttendance]
        .reverse()
        .find(a => a.staff_id === staffId && !a.punch_out_at);
      if (openRecord) {
        openRecord.punch_out_at = now;
        const diffMs = new Date(now).getTime() - new Date(openRecord.punch_in_at).getTime();
        openRecord.duration_minutes = Math.max(0, Math.round(diffMs / 60000));
      }
    }

    this.save();
    return shift;
  }

  getStaffAttendance(filters?: { date?: string; staffId?: string }): StaffAttendanceRecord[] {
    let list = [...(this.data.staffAttendance || [])].reverse();
    if (filters?.date) {
      list = list.filter(a => a.date === filters.date);
    }
    if (filters?.staffId) {
      list = list.filter(a => a.staff_id === filters.staffId);
    }
    return list;
  }

  // ==========================================
  // ROOM BLOCKS & CALENDAR
  // ==========================================
  createRoomBlock(payload: CreateRoomBlockPayload, staffUserId: string): RoomBlockDTO {
    const isFree = this.isRoomAvailableForStay(payload.roomId, payload.checkInDate, payload.checkOutDate);
    if (!isFree) {
      throw new Error("Room is not available for blocking between " + payload.checkInDate + " and " + payload.checkOutDate);
    }

    const room = this.findRoomById(payload.roomId);
    if (!room) throw new Error("Room not found");
    const user = this.findUserById(staffUserId);

    const block: RoomBlockRecord = {
      id: "blk_" + crypto.randomUUID(),
      room_id: payload.roomId,
      check_in_date: payload.checkInDate,
      check_out_date: payload.checkOutDate,
      reason: payload.reason,
      note: payload.note || null,
      created_by: staffUserId,
      created_by_name: user ? user.full_name : staffUserId,
      created_at: new Date().toISOString()
    };

    if (!this.data.roomBlocks) this.data.roomBlocks = [];
    this.data.roomBlocks.push(block);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "room_block:create",
      entity_type: "room_block",
      entity_id: block.id,
      after_state: JSON.stringify(block),
      reason: "Room " + room.room_number + " blocked for " + payload.reason,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts(payload.checkInDate, payload.checkOutDate);

    return {
      id: block.id,
      roomId: block.room_id,
      roomNumber: room.room_number,
      checkInDate: block.check_in_date,
      checkOutDate: block.check_out_date,
      reason: block.reason,
      note: block.note || undefined,
      createdBy: block.created_by,
      createdByName: block.created_by_name || undefined,
      createdAt: block.created_at
    };
  }

  deleteRoomBlock(blockId: string, staffUserId: string): boolean {
    if (!this.data.roomBlocks) return false;
    const idx = this.data.roomBlocks.findIndex(b => b.id === blockId);
    if (idx === -1) return false;
    const [deleted] = this.data.roomBlocks.splice(idx, 1);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "room_block:delete",
      entity_type: "room_block",
      entity_id: blockId,
      before_state: JSON.stringify(deleted),
      reason: "Room block deleted",
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts(deleted.check_in_date, deleted.check_out_date);
    return true;
  }

  getRoomBlocks(startDate?: string, endDate?: string): RoomBlockDTO[] {
    const list = this.data.roomBlocks || [];
    return list
      .filter(b => {
        if (!startDate && !endDate) return true;
        if (startDate && b.check_out_date <= startDate) return false;
        if (endDate && b.check_in_date >= endDate) return false;
        return true;
      })
      .map(b => {
        const room = this.findRoomById(b.room_id);
        return {
          id: b.id,
          roomId: b.room_id,
          roomNumber: room?.room_number || "Unknown",
          checkInDate: b.check_in_date,
          checkOutDate: b.check_out_date,
          reason: b.reason,
          note: b.note || undefined,
          createdBy: b.created_by,
          createdByName: b.created_by_name || undefined,
          createdAt: b.created_at
        };
      });
  }

  // ==========================================
  // DATE ALERTS ENGINE
  // ==========================================
  getCalendarAlerts(status?: CalendarAlertStatus): CalendarAlertDTO[] {
    const alerts = this.data.calendarAlerts || [];
    return alerts
      .filter(a => !status || a.status === status)
      .map(a => ({
        id: a.id,
        alertType: (a.alert_type || "conflict") as any,
        severity: (a.severity || "warning") as any,
        startDate: a.start_date || "",
        endDate: a.end_date || "",
        roomId: a.room_id || undefined,
        roomNumber: a.room_number || undefined,
        bookingReference: a.booking_reference || undefined,
        reservationId: a.reservation_id || undefined,
        onlineBookingId: a.online_booking_id || undefined,
        title: a.title || "Alert",
        message: a.message || "",
        actionLabel: a.action_label || undefined,
        actionUrl: a.action_url || undefined,
        status: (a.status || "open") as any,
        snoozedUntil: a.snoozed_until || undefined,
        acknowledgedBy: a.acknowledged_by || undefined,
        resolvedBy: a.resolved_by || undefined,
        resolvedAt: a.resolved_at || undefined,
        createdAt: a.created_at,
        updatedAt: a.updated_at
      }));
  }

  acknowledgeCalendarAlert(alertId: string, staffUserId: string): boolean {
    const alert = (this.data.calendarAlerts || []).find(a => a.id === alertId);
    if (!alert) return false;
    alert.status = "acknowledged";
    alert.acknowledged_by = staffUserId;
    alert.updated_at = new Date().toISOString();
    this.save();
    return true;
  }

  snoozeCalendarAlert(alertId: string, durationMinutes: number = 60): boolean {
    const alert = (this.data.calendarAlerts || []).find(a => a.id === alertId);
    if (!alert) return false;
    alert.status = "snoozed";
    alert.snoozed_until = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();
    alert.updated_at = new Date().toISOString();
    this.save();
    return true;
  }

  resolveCalendarAlert(alertId: string, staffUserId: string): boolean {
    const alert = (this.data.calendarAlerts || []).find(a => a.id === alertId);
    if (!alert) return false;
    alert.status = "resolved";
    alert.resolved_by = staffUserId;
    alert.resolved_at = new Date().toISOString();
    alert.updated_at = new Date().toISOString();
    this.save();
    return true;
  }

  evaluateDateAlerts(checkStart?: string, checkEnd?: string): CalendarAlertDTO[] {
    if (!this.data.calendarAlerts) this.data.calendarAlerts = [];
    const now = new Date();
    const todayStr = formatIstDateIso(now);
    const newAlerts: CalendarAlertRecord[] = [];

    // Helper to add or keep alert
    const addAlert = (item: Omit<CalendarAlertRecord, "id" | "status" | "created_at" | "updated_at">) => {
      const existing = this.data.calendarAlerts.find(
        a => a.alert_type === item.alert_type &&
          (a.start_date || "") === item.start_date &&
          a.room_id === item.room_id &&
          a.booking_reference === item.booking_reference &&
          a.status !== "resolved"
      );
      if (!existing) {
        const full: any = {
          ...item,
          id: "alt_" + crypto.randomUUID(),
          status: "open",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        this.data.calendarAlerts.push(full);
        newAlerts.push(full);
      }
    };

    // 1. High Occupancy / Fully Booked (>= 80% or 100%)
    const thresholdSetting = this.getSetting("occupancy_alert_threshold");
    const thresholdPercent = thresholdSetting ? parseInt(thresholdSetting.value, 10) || 80 : 80;
    const totalRoomsCount = this.data.rooms.length || 16;

    for (let d = 0; d < 30; d++) {
      const targetDate = formatIstDateIso(now.getTime() + d * 86400000);
      const nextDate = formatIstDateIso(now.getTime() + (d + 1) * 86400000);

      const occupiedRooms = new Set<string>();
      (this.data.stays || []).forEach(s => {
        if (s.status === "active" && s.check_in_date <= targetDate && s.check_out_date >= nextDate) {
          occupiedRooms.add(s.room_id);
        }
      });
      (this.data.reservationRooms || []).forEach(rr => {
        if ((rr.status === "confirmed" || rr.status === "checked_in") && rr.check_in_date <= targetDate && rr.check_out_date >= nextDate) {
          occupiedRooms.add(rr.room_id);
        }
      });
      (this.data.roomBlocks || []).forEach(b => {
        if (b.check_in_date <= targetDate && b.check_out_date >= nextDate) {
          occupiedRooms.add(b.room_id);
        }
      });

      const occCount = occupiedRooms.size;
      const occPercent = Math.round((occCount / totalRoomsCount) * 100);

      if (occCount >= totalRoomsCount) {
        addAlert({
          alert_type: "fully_booked",
          severity: "critical",
          start_date: targetDate,
          end_date: targetDate,
          title: "Hotel Fully Booked (" + targetDate + ")",
          message: "All " + totalRoomsCount + " rooms are occupied or blocked on " + targetDate + ".",
          action_label: "View Calendar",
          action_url: "/calendar?date=" + targetDate
        });
      } else if (occPercent >= thresholdPercent) {
        addAlert({
          alert_type: "occupancy_high",
          severity: "warning",
          start_date: targetDate,
          end_date: targetDate,
          title: "High Occupancy (" + occPercent + "% on " + targetDate + ")",
          message: occCount + "/" + totalRoomsCount + " rooms booked for " + targetDate + ".",
          action_label: "View Calendar",
          action_url: "/calendar?date=" + targetDate
        });
      }
    }

    // 2. Pending Requests SLA & Competing Requests
    const pendingRequests = (this.data.onlineBookingRequests || []).filter(
      r => (r.status === "new" || (r.status as string) === "pending") && !r.is_test
    );

    const roomPendingMap = new Map<string, OnlineBookingRequestRecord[]>();
    for (const pr of pendingRequests) {
      const waitMinutes = (now.getTime() - new Date(pr.created_at).getTime()) / (60 * 1000);
      if (waitMinutes > 15) {
        addAlert({
          alert_type: "pending_waiting_too_long",
          severity: waitMinutes > 60 ? "critical" : "warning",
          start_date: pr.check_in_date,
          end_date: pr.check_out_date,
          online_booking_id: pr.id,
          booking_reference: pr.reference,
          title: "Pending Booking Waiting (" + pr.reference + ")",
          message: "Website booking " + pr.reference + " for " + pr.guest_name + " has been waiting for " + Math.round(waitMinutes) + " minutes without decision.",
          action_label: "Decide Booking",
          action_url: "/online-bookings"
        });
      }

      if (pr.assigned_room_id || pr.suggested_room_id) {
        const rid = (pr.assigned_room_id || pr.suggested_room_id)!;
        if (!roomPendingMap.has(rid)) roomPendingMap.set(rid, []);
        roomPendingMap.get(rid)!.push(pr);
      }
    }

    // Competing pending requests for the same room & dates
    for (const [rid, reqs] of roomPendingMap.entries()) {
      if (reqs.length > 1) {
        const room = this.findRoomById(rid);
        addAlert({
          alert_type: "pending_competing",
          severity: "critical",
          start_date: reqs[0].check_in_date,
          end_date: reqs[0].check_out_date,
          room_id: rid,
          room_number: room?.room_number,
          title: "Competing Pending Requests (Room " + (room?.room_number || rid) + ")",
          message: reqs.length + " pending bookings (" + reqs.map(x => x.reference).join(", ") + ") are competing for Room " + (room?.room_number || "") + ".",
          action_label: "Resolve Competing",
          action_url: "/online-bookings"
        });
      }
    }

    // 3. Duplicate Stays / Potential Test Data
    const guestResMap = new Map<string, ReservationRecord[]>();
    (this.data.reservations || []).forEach(res => {
      if (res.status === "confirmed" || res.status === "checked_in") {
        if (!guestResMap.has(res.guest_id)) guestResMap.set(res.guest_id, []);
        guestResMap.get(res.guest_id)!.push(res);
      }
    });
    for (const [gid, rlist] of guestResMap.entries()) {
      if (rlist.length > 1) {
        const guest = this.findGuestById(gid);
        addAlert({
          alert_type: "duplicate_guest_bookings",
          severity: "info",
          start_date: todayStr,
          end_date: todayStr,
          title: "Multiple Bookings for " + (guest?.name || gid),
          message: (guest?.name || "Guest") + " has " + rlist.length + " active or upcoming reservations.",
          action_label: "View Guest",
          action_url: "/reservations"
        });
      }
    }

    // 4. Unusual Dates (>12 months ahead, >14 nights stay, past dates)
    (this.data.onlineBookingRequests || []).forEach(obr => {
      if (["cancelled", "rejected", "expired", "checked_out"].includes(obr.status)) return;
      const checkIn = new Date(obr.check_in_date).getTime();
      const checkOut = new Date(obr.check_out_date).getTime();
      const nights = Math.round((checkOut - checkIn) / 86400000);
      const monthsAhead = (checkIn - now.getTime()) / (30 * 86400000);
      if (monthsAhead > 12 || nights > 14) {
        addAlert({
          alert_type: "unusual_dates",
          severity: "warning",
          start_date: obr.check_in_date,
          end_date: obr.check_out_date,
          online_booking_id: obr.id,
          booking_reference: obr.reference,
          title: monthsAhead > 12 ? `Far Future Request (${obr.reference})` : `Extended Stay Request (${nights} nights - ${obr.reference})`,
          message: `Pending booking ${obr.reference} for ${obr.check_in_date} (${nights} nights) needs review.`,
          action_label: "Review Booking",
          action_url: "/online-bookings"
        });
      }
    });

    (this.data.reservationRooms || []).forEach(rr => {
      const res = this.data.reservations.find(r => r.id === rr.reservation_id);
      if (!res || res.status === "cancelled") return;
      const checkIn = new Date(rr.check_in_date).getTime();
      const checkOut = new Date(rr.check_out_date).getTime();
      const nights = Math.round((checkOut - checkIn) / 86400000);
      const monthsAhead = (checkIn - now.getTime()) / (30 * 86400000);

      if (monthsAhead > 12) {
        addAlert({
          alert_type: "unusual_dates",
          severity: "warning",
          start_date: rr.check_in_date,
          end_date: rr.check_out_date,
          reservation_id: res.id,
          booking_reference: res.booking_reference,
          room_id: rr.room_id,
          title: "Far Future Booking (" + res.booking_reference + ")",
          message: "Booking " + res.booking_reference + " is booked for " + rr.check_in_date + " (>12 months in advance). Please review.",
          action_label: "Review Booking",
          action_url: "/reservations"
        });
      }
      if (nights > 14) {
        addAlert({
          alert_type: "unusual_dates",
          severity: "info",
          start_date: rr.check_in_date,
          end_date: rr.check_out_date,
          reservation_id: res.id,
          booking_reference: res.booking_reference,
          room_id: rr.room_id,
          title: "Extended Stay (" + nights + " nights - " + res.booking_reference + ")",
          message: "Booking " + res.booking_reference + " spans " + nights + " nights. Verify long stay policy.",
          action_label: "Review Booking",
          action_url: "/reservations"
        });
      }
    });

    // 5. Arrival Today with Room Dirty / Unready
    (this.data.reservationRooms || []).forEach(rr => {
      if (rr.check_in_date === todayStr && (rr.status === "confirmed" || rr.status === "held")) {
        const room = this.findRoomById(rr.room_id);
        if (room && (room.status as any) !== "available_clean" && room.status !== "available") {
          addAlert({
            alert_type: "arrival_today_room_unready",
            severity: "critical",
            start_date: todayStr,
            end_date: todayStr,
            room_id: room.id,
            room_number: room.room_number,
            title: "Arrival Today: Room " + room.room_number + " Not Ready",
            message: "Guest arriving today for Room " + room.room_number + ", but room status is '" + room.status + "'. Priority housekeeping needed.",
            action_label: "View Room",
            action_url: "/housekeeping"
          });
        }
      }
    });

    this.save();
    return this.getCalendarAlerts();
  }

  // ==========================================
  // AVAILABILITY CALENDAR DATA
  // ==========================================
  getAvailabilityCalendarData(
    startDate: string,
    endDate: string,
    filters?: {
      showPending?: boolean;
      roomType?: string;
      floor?: number;
      status?: string;
      hideTestData?: boolean;
    }
  ): CalendarDataResponseDTO {
    this.evaluateDateAlerts(startDate, endDate);
    const dates = new Set<string>();

    const hideTest = filters?.hideTestData !== false; // Default true
    const showPending = filters?.showPending ?? false;
    const reqRoomType = filters?.roomType;
    const reqFloor = filters?.floor;

    let rooms = [...this.data.rooms];
    if (reqFloor !== undefined) {
      rooms = rooms.filter(r => r.floor === reqFloor);
    }
    if (reqRoomType) {
      rooms = rooms.filter(r => r.room_type_id === reqRoomType);
    }
    rooms.sort((a, b) => a.room_number.localeCompare(b.room_number));

    const tapeChartRooms: TapeChartRoomDTO[] = [];
    const now = new Date();
    const todayStr = formatIstDateIso(now);

    for (const room of rooms) {
      const roomType = this.findRoomTypeById(room.room_type_id);
      const bars: TapeChartBookingBarDTO[] = [];

      // 1. Confirmed / Checked In Reservations
      const resRooms = (this.data.reservationRooms || []).filter(
        rr => rr.room_id === room.id && (
          rr.check_in_date === rr.check_out_date
            ? (rr.check_in_date >= startDate && rr.check_in_date < endDate)
            : (rr.check_out_date > startDate && rr.check_in_date < endDate)
        )
      );

      for (const rr of resRooms) {
        const res = this.data.reservations.find(r => r.id === rr.reservation_id);
        if (!res || res.status === "cancelled" || res.status === "rejected" || res.status === "checked_out") continue;
        if (hideTest && res.is_test) continue;

        const stayMatch = this.data.stays.find(
          s => s.room_id === room.id && s.status === "active" && s.check_in_date <= rr.check_out_date && s.check_out_date >= rr.check_in_date
        );
        const gb = (
          this.data.groupBookings.find(g => g.reservation_id === res.id) ||
          ((res.booking_reference || "").startsWith("GRP-")
            ? this.data.groupBookings.find(g => (g as any).group_code === res.booking_reference)
            : undefined) ||
          ((res as any).group_booking_id
            ? this.data.groupBookings.find(g => g.id === (res as any).group_booking_id)
            : undefined) ||
          (stayMatch?.group_booking_id
            ? this.data.groupBookings.find(g => g.id === stayMatch.group_booking_id)
            : undefined)
        ) as any;

        const guest = this.findGuestById(res.guest_id);
        const company = gb?.company_id
          ? (this.data.companies || []).find((c: any) => c.id === gb.company_id)
          : undefined;
        let barStatus: CalendarBarStatus = "confirmed";
        if (res.status === "checked_in" || rr.status === "checked_in") {
          barStatus = "checked_in";
        } else if (res.status === "pending" || res.status === "pending_confirmation") {
          if (!gb && !showPending) continue;
          barStatus = "pending";
        }

        bars.push({
          id: "bar_res_" + rr.id,
          reservationId: res.id,
          stayId: stayMatch?.id || null,
          groupBookingId: gb?.id || null,
          groupCode: gb?.group_code || null,
          guestName: (gb && company?.name) ? company.name : (guest?.full_name || guest?.name || gb?.group_name || "Guest"),
          guestMobile: guest?.mobile || "",
          source: gb ? "group" : ((res.source as any) || "direct"),
          bookingReference: gb?.group_code || res.booking_reference || res.id,
          checkInDate: rr.check_in_date,
          checkOutDate: rr.check_out_date,
          checkInTime: (rr as any).check_in_time || undefined,
          checkOutTime: (rr as any).check_out_time || undefined,
          nights: rr.check_in_date === rr.check_out_date
            ? 0
            : Math.max(1, Math.round((new Date(rr.check_out_date).getTime() - new Date(rr.check_in_date).getTime()) / 86400000)),
          status: barStatus,
          isConflict: false,
          roomId: room.id,
          roomNumber: room.room_number,
          ratePerNightPaise: rr.rate_per_night_paise || rr.rate_paise || roomType?.base_rate_paise || 250000,
          advancePaidPaise: Number(gb?.advance_paid_paise ?? (res as any).advancePaidPaise ?? 0),
          totalPricePaise: rr.rate_paise || rr.rate_per_night_paise || 0
        } as any);
      }

      // 1b. Group Bookings (ensures tentative, quotation when showPending, and any room lines without reservationRooms render)
      const roomGroupLines = (this.data.groupRooms || []).filter(
        gr => gr.room_id === room.id && !["cancelled", "checked_out"].includes(gr.status)
      );
      for (const gr of roomGroupLines) {
        const gb = (this.data.groupBookings || []).find((g: any) => g.id === gr.group_booking_id) as any;
        if (!gb || ["cancelled", "checked_out"].includes(gb.status)) continue;
        if (hideTest && gb.is_test) continue;
        if (gb.status === "quotation" && !showPending) continue;

        const checkInDate = String(gr.check_in_at || gb.check_in_at || "").slice(0, 10);
        const checkOutDate = String(gr.check_out_at || gb.check_out_at || "").slice(0, 10);
        if (!checkInDate || !checkOutDate || checkOutDate <= startDate || checkInDate >= endDate) continue;

        const alreadyListed = bars.some(
          b =>
            ((b as any).groupBookingId === gb.id || (gb.reservation_id && b.reservationId === gb.reservation_id)) &&
            b.checkOutDate > checkInDate &&
            b.checkInDate < checkOutDate
        );
        if (alreadyListed) continue;

        const guest = gb.lead_guest_id ? this.findGuestById(gb.lead_guest_id) : undefined;
        const company = gb.company_id
          ? (this.data.companies || []).find((c: any) => c.id === gb.company_id)
          : undefined;
        const gStatus: CalendarBarStatus =
          gr.status === "checked_in" || gb.status === "checked_in"
            ? "checked_in"
            : ["tentative", "quotation"].includes(gb.status)
              ? "pending"
              : "confirmed";

        bars.push({
          id: "bar_grp_" + gr.id,
          reservationId: gb.reservation_id || undefined,
          stayId: gr.stay_id || undefined,
          groupBookingId: gb.id,
          groupCode: gb.group_code,
          guestName: company?.name || guest?.full_name || guest?.name || gb.group_name || "Group Booking",
          guestMobile: guest?.mobile || "",
          source: "group" as any,
          bookingReference: gb.group_code,
          checkInDate,
          checkOutDate,
          nights: Math.max(1, Math.round((new Date(checkOutDate).getTime() - new Date(checkInDate).getTime()) / 86400000)),
          status: gStatus,
          isConflict: false,
          roomId: room.id,
          roomNumber: room.room_number,
          ratePerNightPaise: gr.applied_rate_paise || roomType?.base_rate_paise || 250000,
          advancePaidPaise: Number(gb.advance_paid_paise || 0),
          totalPricePaise: Number(gr.applied_rate_paise || 0)
        } as any);
      }

      // 2. Room Blocks (Maintenance, Manager, Owner)
      const blocks = (this.data.roomBlocks || []).filter(
        b => b.room_id === room.id &&
          b.check_out_date > startDate &&
          b.check_in_date < endDate
      );

      for (const b of blocks) {
        bars.push({
          id: "bar_blk_" + b.id,
          blockId: b.id,
          guestName: b.reason.toUpperCase().replace("_", " ") + (b.note ? " (" + b.note + ")" : ""),
          guestMobile: "",
          source: "direct",
          bookingReference: b.id,
          checkInDate: b.check_in_date,
          checkOutDate: b.check_out_date,
          nights: Math.round((new Date(b.check_out_date).getTime() - new Date(b.check_in_date).getTime()) / 86400000),
          status: b.reason === "maintenance" ? "maintenance" : "blocked",
          isConflict: false,
          roomId: room.id,
          roomNumber: room.room_number,
          totalPricePaise: 0
        });
      }

      // 3. Pending Online Booking Requests (if showPending enabled)
      if (showPending) {
        const pendingOnline = (this.data.onlineBookingRequests || []).filter(
          obr => {
            if (obr.status !== "new" && (obr.status as string) !== "pending") return false;
            if (obr.check_out_date <= startDate || obr.check_in_date >= endDate) return false;
            if (obr.assigned_room_id === room.id) return true;
            if (!obr.assigned_room_id && obr.suggested_room_id === room.id) return true;
            if (!obr.assigned_room_id && !obr.suggested_room_id) {
              const firstRoomOfType = rooms.find(r => r.room_type_id === obr.requested_room_type_id) || rooms[0];
              return firstRoomOfType?.id === room.id;
            }
            return false;
          }
        );

        for (const obr of pendingOnline) {
          if (hideTest && obr.is_test) continue;
          bars.push({
            id: "bar_obr_" + obr.id,
            onlineBookingId: obr.id,
            guestName: obr.guest_name + " (Pending)",
            guestMobile: obr.guest_mobile,
            source: (obr.source as any) || "website",
            bookingReference: obr.reference,
            checkInDate: obr.check_in_date,
            checkOutDate: obr.check_out_date,
            nights: Math.round((new Date(obr.check_out_date).getTime() - new Date(obr.check_in_date).getTime()) / 86400000),
            status: "pending",
            isConflict: false,
            roomId: room.id,
            roomNumber: room.room_number,
            totalPricePaise: obr.quoted_total_paise
          });
        }
      }

      // 4. Hourly Stays (Day-Use)
      const hourlyStays = (this.data.stays || []).filter(
        s => s.room_id === room.id &&
          s.stay_type === "hourly" &&
          s.check_out_date >= startDate &&
          s.check_in_date <= endDate
      );
      for (const hs of hourlyStays) {
        const gb = this.data.groupBookings.find(g => g.id === hs.group_booking_id);
        const lg = gb ? this.findGuestById(gb.lead_guest_id) : undefined;
        const inClock = this.formatIstClockTime(hs.expected_check_in_at) || "12:00";
        const outClock = this.formatIstClockTime(hs.expected_check_out_at) || "15:00";
        bars.push({
          id: "bar_hr_" + hs.id,
          stayId: hs.id,
          stayType: "hourly",
          checkInTime: inClock,
          checkOutTime: outClock,
          hoursBooked: hs.hours_booked || 3,
          guestName: `${lg?.full_name || "Hourly Guest"} (${inClock}–${outClock})`,
          guestMobile: lg?.mobile || "",
          source: "direct",
          bookingReference: hs.id,
          checkInDate: hs.check_in_date,
          checkOutDate: hs.check_out_date,
          nights: 0,
          status: hs.status === "active" ? "checked_in" : "checked_out",
          isConflict: false,
          roomId: room.id,
          roomNumber: room.room_number,
          totalPricePaise: hs.rate_paise || 0
        } as any);
      }

      // 5. Overnight Active Check-In Stays (Walk-ins or stays not backed by reservation_rooms)
      const overnightStays = (this.data.stays || []).filter(
        s => s.room_id === room.id &&
          s.stay_type !== "hourly" &&
          s.status === "active" &&
          s.check_out_date > startDate &&
          s.check_in_date < endDate
      );
      for (const st of overnightStays) {
        const alreadyCovered = bars.some(
          b => b.stayId === st.id || (b.checkInDate === st.check_in_date && b.checkOutDate === st.check_out_date)
        );
        if (alreadyCovered) continue;
        const gb = this.data.groupBookings.find(g => g.id === st.group_booking_id) as any;
        const occ = this.data.stayOccupants.find(o => o.stay_id === st.id && o.role === "lead")
          || this.data.stayOccupants.find(o => o.stay_id === st.id);
        const lg = (gb ? this.findGuestById(gb.lead_guest_id) : undefined)
          || (occ ? this.findGuestById(occ.guest_id) : undefined);
        const nights = Math.max(1, Math.round((new Date(st.check_out_date).getTime() - new Date(st.check_in_date).getTime()) / 86400000));
        const rateNight = Number((st as any).rent_per_night_paise ?? st.rate_paise ?? roomType?.base_rate_paise ?? 250000);
        bars.push({
          id: "bar_stay_" + st.id,
          stayId: st.id,
          stayType: "overnight",
          groupBookingId: gb?.id || null,
          groupCode: gb?.group_code || null,
          guestName: lg?.full_name || "Checked-In Guest",
          guestMobile: lg?.mobile || "",
          source: gb ? "group" : "walk_in",
          bookingReference: gb?.group_code || st.id.slice(-8),
          checkInDate: st.check_in_date,
          checkOutDate: st.check_out_date,
          nights,
          status: "checked_in",
          isConflict: false,
          roomId: room.id,
          roomNumber: room.room_number,
          ratePerNightPaise: rateNight,
          advancePaidPaise: Number(gb?.advance_paid_paise || 0),
          totalPricePaise: rateNight * nights
        } as any);
      }

      // Check for overlap conflicts between bars
      bars.sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
      for (let i = 0; i < bars.length; i++) {
        for (let j = i + 1; j < bars.length; j++) {
          if (bars[i].checkOutDate > bars[j].checkInDate && bars[i].checkInDate < bars[j].checkOutDate) {
            bars[i].isConflict = true;
            bars[j].isConflict = true;
            bars[i].conflictDetails = "Overlaps with " + bars[j].bookingReference;
            bars[j].conflictDetails = "Overlaps with " + bars[i].bookingReference;
          }
        }
      }

      tapeChartRooms.push({
        id: room.id,
        baseRatePaise: (roomType as any)?.base_price_paise || 250000,

        roomId: room.id,
        roomNumber: room.room_number,
        floor: room.floor,
        roomTypeId: room.room_type_id,
        roomTypeName: roomType?.name || "Standard",
        currentStatus: room.status,
        basePricePaise: roomType?.base_price_paise || 250000,
        bars
      });
    }

    // Month Day Summaries
    const monthSummaries: MonthDaySummaryDTO[] = [];
    const startMs = new Date(startDate).getTime();
    const endMs = new Date(endDate).getTime();
    const dayMs = 86400000;
    const totalRooms = rooms.length;

    for (let cur = startMs; cur < endMs; cur += dayMs) {
      const dayDate = new Date(cur).toISOString().slice(0, 10);
      dates.add(dayDate);
      const nextDayDate = new Date(cur + dayMs).toISOString().slice(0, 10);

      let arrivals = 0;
      let departures = 0;
      let occupiedCount = 0;
      let blockedCount = 0;
      let maintenanceCount = 0;

      for (const tr of tapeChartRooms) {
        for (const bar of tr.bars) {
          if (bar.checkInDate === dayDate) arrivals++;
          if (bar.checkOutDate === dayDate) departures++;
          if (
            (bar.checkInDate <= dayDate && bar.checkOutDate >= nextDayDate) ||
            ((bar as any).stayType === "hourly" && bar.checkInDate === dayDate)
          ) {
            if (bar.status === "confirmed" || bar.status === "checked_in" || (bar as any).stayType === "hourly") occupiedCount++;
            else if (bar.status === "blocked") blockedCount++;
            else if (bar.status === "maintenance") maintenanceCount++;
          }
        }
      }

      const availableCount = Math.max(0, totalRooms - (occupiedCount + blockedCount + maintenanceCount));
      const alertsCount = (this.data.calendarAlerts || []).filter(
        a => a.status === "open" && (a.start_date || "") <= dayDate && (a.end_date || "") >= dayDate
      ).length;

      monthSummaries.push({
        stayOverCount: occupiedCount,
        freeRoomsByType: {},

        date: dayDate,
        totalRooms,
        occupiedRooms: occupiedCount,
        availableRooms: availableCount,
        blockedRooms: blockedCount,
        maintenanceRooms: maintenanceCount,
        arrivalsCount: arrivals,
        departuresCount: departures,
        occupancyPercent: totalRooms > 0 ? Math.round((occupiedCount / totalRooms) * 100) : 0,
        hasAlert: alertsCount > 0,
        alertsCount
      });
    }

    const openAlerts = this.getCalendarAlerts("open");
    const monthSummaryMap: Record<string, any> = {};
    const dateList: string[] = [];
    for (let cur = startMs; cur < endMs; cur += dayMs) {
      dateList.push(new Date(cur).toISOString().slice(0, 10));
    }
    for (const ms of monthSummaries) monthSummaryMap[ms.date] = ms;

    return {
      success: true,
      startDate,
      endDate,
      dates: dateList,
      totalRooms: rooms.length,
      rooms: tapeChartRooms as any,
      monthSummaries: monthSummaries as any,
      monthSummary: monthSummaryMap,
      holdPendingEnabled: this.getSettingValue("hold_dates_for_pending_enabled", false),
      holdPendingHours: this.getSettingValue("hold_dates_for_pending_hours", 2),
      alerts: openAlerts
    };
  }

  // ==========================================
  // CONFIRM & CANCEL WEBSITE BOOKING
  // ==========================================
  confirmWebsiteBooking(bookingId: string, payload: ConfirmWebsiteBookingPayload, staffUserId: string) {
    const obr = (this.data.onlineBookingRequests || []).find(r => r.id === bookingId || r.reference === bookingId);
    if (!obr) throw new Error("Booking request not found.");

    if (obr.status === "confirmed" || obr.status === "accepted") {
      const handledName = obr.handled_by || "another staff member";
      throw new Error("Already handled by " + handledName + ".");
    }

    const roomId = payload.roomId;
    const isFree = this.isRoomAvailableForStay(roomId, obr.check_in_date, obr.check_out_date);
    if (!isFree) {
      throw new Error("Room is not available for stay dates " + obr.check_in_date + " to " + obr.check_out_date + ". Please select another room.");
    }

    const room = this.findRoomById(roomId);
    if (!room) throw new Error("Selected room not found.");

    const staffUser = this.findUserById(staffUserId);
    const staffName = staffUser ? staffUser.full_name : "Staff";
    const now = new Date().toISOString();

    // Find or create guest by mobile + name to prevent shared-phone collisions
    const guest = this.resolveOrCreateGuest({
      fullName: obr.guest_name,
      mobile: obr.guest_mobile,
      email: obr.guest_email || null
    });
    const guestId = guest.id;

    const confirmGstMode = normalizeGstRateMode(payload.gstRateMode, payload.gstOverridePercent);
    const confirmExplicitGst = confirmGstMode !== "auto"
      ? parseGstOverridePercent(confirmGstMode, payload.gstOverridePercent)
      : null;
    const confirmGstRate = confirmExplicitGst !== null ? confirmExplicitGst : obr.quoted_gst_percent;

    // Create reservation in atomic manner
    const resId = "res_" + crypto.randomUUID();
    const resRecord: ReservationRecord = {
      id: resId,
      guest_id: guestId,
      status: "confirmed",
      booked_by: staffUserId,
      source: "website",
      external_reference: obr.reference,
      booking_reference: obr.reference,
      special_requests: obr.special_requests || null,
      is_test: obr.is_test,
      created_at: now,
      updated_at: now
    };
    (resRecord as any).gst_rate_mode = confirmGstMode;
    (resRecord as any).gst_override_percent = confirmExplicitGst;
    this.data.reservations.push(resRecord);

    const resRoomRecord: any = {
      id: "rr_" + crypto.randomUUID(),
      reservation_id: resId,
      room_id: room.id,
      check_in_date: obr.check_in_date,
      check_out_date: obr.check_out_date,
      rate_paise: payload.finalPricePaise || obr.quoted_total_paise,
      rate_per_night_paise: obr.quoted_base_rate_paise || undefined,
      gst_rate_percent: confirmGstRate,
      gst_rate_mode: confirmGstMode,
      gst_override_percent: confirmExplicitGst,
      status: "confirmed",
      created_at: now
    };
    this.data.reservationRooms.push(resRoomRecord);

    obr.status = "confirmed";
    obr.assigned_room_id = room.id;
    obr.assigned_reservation_id = resId;
    obr.handled_by_user_id = staffUserId;
    obr.handled_by = staffName;
    obr.updated_at = now;

    this.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_id: obr.id,
      booking_request_id: obr.id,
      from_status: "pending",
      to_status: "confirmed",
      changed_by: staffUserId,
      changed_by_user_id: staffUserId,
      changed_by_name: staffName,
      reason: payload.roomChangeReason || "Website booking confirmed by " + staffName,
      created_at: now
    });

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "website_booking:confirm",
      entity_type: "online_booking_request",
      entity_id: obr.id,
      after_state: JSON.stringify({ reservationId: resId, roomId: room.id, roomNumber: room.room_number }),
      reason: "Confirmed room " + room.room_number + " for " + obr.reference,
      created_at: now
    });

    // Notify guest (Email & WhatsApp mock queue)
    if (!this.data.emailLogs) this.data.emailLogs = [];
    this.data.emailLogs.push({
      id: "eml_" + crypto.randomUUID(),
      related_id: resId,
      type: "booking_confirmation_voucher",
      recipient_email: obr.guest_email || undefined,
      recipient_name: obr.guest_name,
      subject: "Your Booking Confirmation & Voucher - " + obr.reference,
      status: "sent",
      created_at: now
    });

    // Create Housekeeping & Reception arrival notification
    if (!this.data.alarms) this.data.alarms = [];
    this.data.alarms.push({
      id: "alm_" + crypto.randomUUID(),
      title: "Arrival Scheduled: Room " + room.room_number,
      description: "Guest " + obr.guest_name + " arriving on " + obr.check_in_date + " for Room " + room.room_number + ".",
      category: "front_desk",
      urgency: "medium",
      target_roles: ["reception", "housekeeping"],
      room_number: room.room_number,
      status: "active",
      escalation_level: 1,
      created_at: now,
      updated_at: now
    });

    this.save();
    this.evaluateDateAlerts(obr.check_in_date, obr.check_out_date);

    return {
      success: true,
      reservationId: resId,
      roomNumber: room.room_number,
      summary: "Room " + room.room_number + " confirmed for " + obr.guest_name + " (" + obr.check_in_date + " to " + obr.check_out_date + ")"
    };
  }

  cancelWebsiteBooking(bookingId: string, payload: CancelWebsiteBookingPayload, staffUserId: string) {
    const obr = (this.data.onlineBookingRequests || []).find(r => r.id === bookingId || r.reference === bookingId);
    if (!obr) throw new Error("Booking request not found.");

    if (!payload.reason || !payload.reason.trim()) {
      throw new Error("Cancellation reason is required.");
    }

    const staffUser = this.findUserById(staffUserId);
    const staffName = staffUser ? staffUser.full_name : "Staff";
    const staffRole = staffUser ? ((this.data.roles || []).find(r => r.id === staffUser.role_id)?.name || (staffUser as any).role || "") : "";
    if ((obr.status === "confirmed" || obr.assigned_reservation_id) && staffUser && !["manager", "owner"].includes(staffRole)) {
      throw new Error("Cancelling a confirmed booking requires Manager or Owner authorization.");
    }
    const now = new Date().toISOString();
    const oldStatus = obr.status;
    const refundFlagged = Boolean(payload.flagForRefund || (obr.advance_paid_paise && obr.advance_paid_paise > 0));

    obr.status = "cancelled";
    obr.rejection_reason = payload.reason + (payload.note ? " - " + payload.note : "");
    obr.handled_by_user_id = staffUserId;
    obr.handled_by = staffName;
    obr.updated_at = now;

    if (obr.assigned_reservation_id) {
      const res = this.data.reservations.find(r => r.id === obr.assigned_reservation_id);
      if (res) {
        res.status = "cancelled";
        res.cancel_reason = payload.reason;
        if (refundFlagged) res.refund_status = "pending_approval";
        res.updated_at = now;
      }
      const resRooms = (this.data.reservationRooms || []).filter(rr => rr.reservation_id === obr.assigned_reservation_id);
      for (const rr of resRooms) {
        rr.status = "cancelled";
      }
    }

    this.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_id: obr.id,
      booking_request_id: obr.id,
      from_status: oldStatus,
      to_status: "cancelled",
      changed_by: staffUserId,
      changed_by_user_id: staffUserId,
      changed_by_name: staffName,
      reason: payload.reason + (payload.note ? ": " + payload.note : ""),
      created_at: now
    });

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "website_booking:cancel",
      entity_type: "online_booking_request",
      entity_id: obr.id,
      after_state: JSON.stringify({ reason: payload.reason, refundFlagged: !!payload.flagForRefund }),
      reason: "Cancelled booking " + obr.reference + ": " + payload.reason,
      created_at: now
    });

    // Notify guest
    if (!this.data.emailLogs) this.data.emailLogs = [];
    this.data.emailLogs.push({
      id: "eml_" + crypto.randomUUID(),
      related_id: obr.id,
      type: "booking_cancellation",
      recipient_email: obr.guest_email || undefined,
      recipient_name: obr.guest_name,
      subject: "Booking Cancellation Notice - " + obr.reference,
      status: "sent",
      created_at: now
    });

    this.save();
    this.evaluateDateAlerts(obr.check_in_date, obr.check_out_date);

    return {
      success: true,
      refundFlagged,
      summary: "Booking " + obr.reference + " cancelled. Dates freed."
    };
  }

  // ==========================================
  // MOVE, EXTEND, SHORTEN
  // ==========================================
  moveBooking(reservationId: string, payload: MoveBookingPayload, staffUserId: string) {
    const res = this.data.reservations.find(r => r.id === reservationId);
    if (!res) throw new Error("Reservation not found.");

    const rr = this.data.reservationRooms.find(r => r.reservation_id === reservationId);
    if (!rr) throw new Error("Reservation room not found.");

    const targetRoomId = payload.targetRoomId || rr.room_id;
    const targetCheckIn = payload.targetCheckInDate || rr.check_in_date;
    const targetCheckOut = payload.targetCheckOutDate || rr.check_out_date;

    const isFree = this.isRoomAvailableForStay(targetRoomId, targetCheckIn, targetCheckOut, res.id);
    if (!isFree) {
      throw new Error("Target room is not available for " + targetCheckIn + " to " + targetCheckOut);
    }

    const oldRoom = this.findRoomById(rr.room_id);
    const newRoom = this.findRoomById(targetRoomId);

    const oldRoomNumber = oldRoom?.room_number || "Unknown";
    const newRoomNumber = newRoom?.room_number || oldRoomNumber;

    rr.room_id = targetRoomId;
    rr.check_in_date = targetCheckIn;
    rr.check_out_date = targetCheckOut;
    if (payload.newPricePaise !== undefined) {
      rr.rate_paise = payload.newPricePaise;
    }
    res.updated_at = new Date().toISOString();

    if (!res.room_change_log) res.room_change_log = [];
    res.room_change_log.push({
      from_room: oldRoomNumber,
      to_room: newRoomNumber,
      from_check_in: rr.check_in_date,
      to_check_in: targetCheckIn,
      reason: payload.reason || "Moved by staff",
      changed_by: staffUserId,
      changed_at: new Date().toISOString()
    });

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:booking_moved",
      entity_type: "reservation",
      entity_id: res.id,
      after_state: JSON.stringify({ oldRoomNumber, newRoomNumber, targetCheckIn, targetCheckOut }),
      reason: payload.reason || "Room/date move",
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts(targetCheckIn, targetCheckOut);

    return {
      success: true,
      summary: "Moved booking to Room " + newRoomNumber + " (" + targetCheckIn + " to " + targetCheckOut + ")"
    };
  }

  extendBooking(reservationId: string, newCheckOutDate: string, staffUserId: string) {
    const res = this.data.reservations.find(r => r.id === reservationId);
    if (!res) throw new Error("Reservation not found.");
    const rr = this.data.reservationRooms.find(r => r.reservation_id === reservationId);
    if (!rr) throw new Error("Reservation room not found.");

    if (newCheckOutDate <= rr.check_out_date) {
      throw new Error("New check-out date must be after current check-out date.");
    }

    const isFree = this.isRoomAvailableForStay(rr.room_id, rr.check_out_date, newCheckOutDate, res.id);
    if (!isFree) {
      throw new Error("Room is not available for extension until " + newCheckOutDate + ".");
    }

    rr.check_out_date = newCheckOutDate;
    res.updated_at = new Date().toISOString();

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:booking_extended",
      entity_type: "reservation",
      entity_id: res.id,
      after_state: JSON.stringify({ check_out_date: newCheckOutDate }),
      reason: "Stay extended to " + newCheckOutDate,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts(rr.check_in_date, newCheckOutDate);

    return { success: true, summary: "Stay extended until " + newCheckOutDate };
  }

  shortenBooking(reservationId: string, newCheckOutDate: string, staffUserId: string) {
    const res = this.data.reservations.find(r => r.id === reservationId);
    if (!res) throw new Error("Reservation not found.");
    const rr = this.data.reservationRooms.find(r => r.reservation_id === reservationId);
    if (!rr) throw new Error("Reservation room not found.");

    if (newCheckOutDate >= rr.check_out_date || newCheckOutDate <= rr.check_in_date) {
      throw new Error("New check-out date must be before current check-out date and after check-in date.");
    }

    rr.check_out_date = newCheckOutDate;
    res.updated_at = new Date().toISOString();

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:booking_shortened",
      entity_type: "reservation",
      entity_id: res.id,
      after_state: JSON.stringify({ check_out_date: newCheckOutDate }),
      reason: "Stay shortened to " + newCheckOutDate,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts();

    return { success: true, summary: "Stay shortened to " + newCheckOutDate };
  }







  // ==========================================
  // GUEST STAY OCCUPANTS
  // ==========================================
  getStayGuestsOrdered(stayId: string): any {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    let leadGuest = null;
    const allGuests = [];
    const otherGuests = [];

    const sorted = [...occupants].sort((a, b) => {
      const aLead = a.role === "Lead" || a.role === "lead" || a.is_lead;
      const bLead = b.role === "Lead" || b.role === "lead" || b.is_lead;
      if (aLead && !bLead) return -1;
      if (!aLead && bLead) return 1;
      return 0;
    });

    for (const occ of sorted) {
      const g = (this.data.guests || []).find(guest => guest.id === occ.guest_id);
      if (g) {
        allGuests.push(g);
        if ((occ.role === "Lead" || occ.role === "lead" || occ.is_lead) && !leadGuest) {
          leadGuest = g;
        } else {
          otherGuests.push(g);
        }
      }
    }
    const result: any = [...allGuests];
    result.leadGuest = leadGuest;
    result.otherGuests = otherGuests;
    result.allGuests = allGuests;
    return result;
  }

  // ==========================================
  // HOUSEKEEPING OPERATIONS
  // ==========================================
  getHousekeepingTasks(): HousekeepingTaskRecord[] {
    return this.data.housekeepingTasks || [];
  }

  findHousekeepingTaskById(id: string): HousekeepingTaskRecord | undefined {
    return (this.data.housekeepingTasks || []).find(t => t.id === id);
  }

  createHousekeepingTask(task: Partial<HousekeepingTaskRecord>): HousekeepingTaskRecord {
    const now = new Date().toISOString();
    const newTask: HousekeepingTaskRecord = {
      id: "hkt_" + crypto.randomUUID(),
      room_id: task.room_id || "",
      room_number: task.room_number || "",
      type: (task.type as any) || "guest_request",
      priority: (task.priority as any) || "normal",
      needed_by: task.needed_by || null,
      note: task.note || null,
      photo_url: task.photo_url || null,
      checklist: (task.checklist as any) || [],
      status: (task.status as any) || "to_do",
      accepted_by: null,
      accepted_by_name: null,
      started_at: null,
      finished_at: null,
      inspection_status: (task.inspection_status as any) || "pending",
      inspection_notes: null,
      inspected_by: null,
      inspected_by_name: null,
      inspected_at: null,
      created_at: now,
      updated_at: now
    };
    if (!this.data.housekeepingTasks) this.data.housekeepingTasks = [];
    this.data.housekeepingTasks.push(newTask);
    this.save();
    return newTask;
  }

  acceptHousekeepingTask(taskId: string, staffId: string, staffName: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    if (task.accepted_by || task.status !== "to_do") return { success: false, error: "Task was already claimed by another staff member" };
    const now = new Date().toISOString();
    task.accepted_by = staffId;
    task.accepted_by_name = staffName;
    task.status = "in_progress";
    task.started_at = now;
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }

  startHousekeepingTask(taskId: string, staffId: string, staffName: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const now = new Date().toISOString();
    task.status = "in_progress";
    if (!task.accepted_by) {
      task.accepted_by = staffId;
      task.accepted_by_name = staffName;
      task.accepted_at = now;
    }
    task.started_at = task.started_at || now;
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }

  completeHousekeepingTask(taskId: string, staffId: string, photoUrl?: string, checklist?: any): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const now = new Date().toISOString();
    task.status = "done";
    task.finished_at = now;
    if (photoUrl) task.photo_url = photoUrl;
    if (checklist) task.checklist = checklist;
    task.updated_at = now;

    let roomAvailable = false;
    const room = this.findRoomByNumber(task.room_number);
    if (room && room.status === "dirty") {
      room.status = "available";
      room.updated_at = now;
      roomAvailable = true;
    }

    this.save();
    return { success: true, task, roomAvailable } as any;
  }

  assignHousekeepingTask(taskId: string, staffId: string, staffName: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const now = new Date().toISOString();
    task.accepted_by = staffId;
    task.accepted_by_name = staffName;
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }

  inspectHousekeepingTask(taskId: string, inspectorId: string, inspectorName: string, passed: boolean | string, notes?: string): { success: boolean; task?: HousekeepingTaskRecord; roomAvailable?: boolean; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const isApproved = passed === true || passed === "approved";
    const now = new Date().toISOString();
    task.inspection_status = isApproved ? "approved" : "reclean_needed";
    task.inspection_notes = notes || null;
    task.inspected_by = inspectorId;
    task.inspected_by_name = inspectorName;
    task.inspected_at = now;
    task.updated_at = now;

    let roomAvailable = false;
    if (!isApproved) {
      task.status = "to_do";
      task.priority = "priority";
      const room = this.findRoomByNumber(task.room_number);
      if (room) {
        this.transitionRoomToDirty(room.id, {
          changedBy: inspectorId,
          reason: notes || "Inspection failed: re-clean required",
          source: "inspection",
          taskType: "cleaning",
          priority: "priority"
        });
      }
    } else {
      const room = this.findRoomByNumber(task.room_number);
      if (room) {
        room.status = "available";
        room.updated_at = now;
        roomAvailable = true;
      }
    }
    this.save();
    return { success: true, task, roomAvailable } as any;
  }

  getHousekeepingSummary() {
    const tasks = this.getHousekeepingTasks();
    const rooms = this.getRooms();
    const todo = tasks.filter(t => t.status === "to_do" || t.status === "pending").length;
    const inProgress = tasks.filter(t => t.status === "in_progress").length;
    const completed = tasks.filter(t => t.status === "completed" || t.status === "done").length;
    const dirtyRooms = rooms.filter(r => r.status === "dirty").length;
    const priorityCheckoutCount = tasks.filter(t => t.status !== "done" && t.status !== "completed" && t.type === "checkout_clean" && (t.priority === "priority" || (t.priority as string) === "emergency" || t.priority === "urgent")).length;

    return {
      todo,
      inProgress,
      completed,
      dirtyRooms,
      dirtyRoomsCount: dirtyRooms,
      pendingTasksCount: todo,
      inProgressCount: inProgress,
      completedTodayCount: completed,
      priorityCheckoutCount
    };
  }

  // ==========================================
  // STAFF SHIFTS & ON-DUTY
  // ==========================================
  getStaffShifts(): StaffShiftRecord[] {
    return this.data.staffShifts || [];
  }



  // ==========================================
  // RESTAURANT MANAGEMENT & DAILY SALES
  // ==========================================
  addRestaurantTable(tableNumber: string, capacity = 4): RestaurantTableRecord {
    this.ensureTables();
    const cleanNum = String(tableNumber).trim();
    const existing = (this.data.restaurantTables || []).find(
      t => t.table_number.toLowerCase() === cleanNum.toLowerCase()
    );
    if (existing) return existing;
    const safeSlug = cleanNum.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "table";
    const newTbl: RestaurantTableRecord = {
      id: `tbl_${Date.now()}_${safeSlug}`,
      table_number: cleanNum,
      capacity,
      status: "free",
      current_order_id: null,
      updated_at: new Date().toISOString()
    };
    this.data.restaurantTables.push(newTbl);
    this.save();
    return newTbl;
  }

  updateRestaurantTable(
    tableIdOrNumber: string,
    updates: { tableNumber?: string; capacity?: number; section?: string }
  ): { table: RestaurantTableRecord; oldTableNumber: string } | { error: "not_found" | "empty_name" | "duplicate" } {
    this.ensureTables();
    const table = (this.data.restaurantTables || []).find(
      t => t.id === tableIdOrNumber || t.table_number === tableIdOrNumber
    );
    if (!table) return { error: "not_found" };

    const oldTableNumber = table.table_number;
    const now = new Date().toISOString();

    if (updates.tableNumber !== undefined) {
      const cleanNum = String(updates.tableNumber).trim();
      if (!cleanNum) return { error: "empty_name" };
      const duplicate = this.data.restaurantTables.find(
        t => t.id !== table.id && String(t.table_number).toLowerCase() === cleanNum.toLowerCase()
      );
      if (duplicate) return { error: "duplicate" };

      if (cleanNum !== oldTableNumber) {
        table.table_number = cleanNum;
        const openOrderIds = new Set<string>();
        for (const o of this.data.orders || []) {
          const isOpen = !["settled", "cancelled", "rejected"].includes(o.status) || o.id === table.current_order_id;
          if (o.table_number === oldTableNumber && isOpen) {
            o.table_number = cleanNum;
            o.updated_at = now;
            openOrderIds.add(o.id);
          }
        }
        for (const k of this.data.kots || []) {
          if (
            k.table_number === oldTableNumber &&
            (openOrderIds.has(k.order_id) || ["new", "preparing", "ready"].includes(k.status))
          ) {
            k.table_number = cleanNum;
          }
        }
        for (const a of (this.data as any).tableAssignments || []) {
          if (a.table_number === oldTableNumber) {
            a.table_number = cleanNum;
          }
        }
        for (const r of (this.data as any).tableReservations || []) {
          if (r.table_number === oldTableNumber) {
            r.table_number = cleanNum;
          }
        }
      }
    }

    if (updates.capacity !== undefined && Number.isFinite(Number(updates.capacity))) {
      table.capacity = Math.min(50, Math.max(1, Math.round(Number(updates.capacity))));
    }
    if (updates.section !== undefined) {
      const cleanSection = String(updates.section).trim();
      if (cleanSection) {
        table.section = cleanSection;
      }
    }

    table.updated_at = now;
    this.save();
    return { table, oldTableNumber };
  }

  getDailySalesSummary(targetDate?: string) {
    const dateStr = targetDate || formatIstDateIso();
    const orders = this.getOrders().filter(
      o =>
        formatIstDateIso(o.created_at) === dateStr &&
        o.status !== "rejected" &&
        !(o as any).is_merged &&
        !(o as any).is_unoccupied_room_request
    );
    const items = this.getMenuItems();
    const categories = this.getMenuCategories();
    const catMap = new Map(categories.map(c => [c.id, c.name]));
    const itemMap = new Map(items.map(i => [i.id, i]));

    let totalRevenuePaise = 0;
    let netFoodPaise = 0;
    let taxPaise = 0;
    let tableRevenuePaise = 0;
    let roomRevenuePaise = 0;
    let takeawayRevenuePaise = 0;
    let tableOrdersCount = 0;
    let roomOrdersCount = 0;
    let takeawayOrdersCount = 0;
    let voidsCount = 0;
    let voidsPaise = 0;

    const categoryBreakdown: Record<string, { count: number; revenuePaise: number }> = {};
    const itemSales: Record<string, { name: string; quantity: number; revenuePaise: number }> = {};

    for (const order of orders) {
      if (order.status === "cancelled") {
        voidsCount++;
        voidsPaise += (order.total_paise || 0);
        continue;
      }

      totalRevenuePaise += (order.total_paise || 0);
      taxPaise += (order.tax_paise || 0);
      netFoodPaise += (order.subtotal_paise || (order.total_paise - (order.tax_paise || 0)));

      if (order.target_type === "table") {
        tableRevenuePaise += order.total_paise;
        tableOrdersCount++;
      } else if (order.target_type === "room") {
        roomRevenuePaise += order.total_paise;
        roomOrdersCount++;
      } else {
        takeawayRevenuePaise += order.total_paise;
        takeawayOrdersCount++;
      }

      const orderItems = this.getOrderItems(order.id);
      for (const oi of orderItems) {
        if (oi.is_cancelled) continue;
        const mi = itemMap.get(oi.menu_item_id);
        const catName = (mi && catMap.get(mi.category_id)) || "Other";

        if (!categoryBreakdown[catName]) categoryBreakdown[catName] = { count: 0, revenuePaise: 0 };
        categoryBreakdown[catName].count += oi.quantity;
        categoryBreakdown[catName].revenuePaise += oi.total_paise;

        if (!itemSales[oi.menu_item_id]) {
          itemSales[oi.menu_item_id] = { name: oi.item_name, quantity: 0, revenuePaise: 0 };
        }
        itemSales[oi.menu_item_id].quantity += oi.quantity;
        itemSales[oi.menu_item_id].revenuePaise += oi.total_paise;
      }
    }

    const topSellingItems = Object.values(itemSales)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10);

    return {
      date: dateStr,
      totalOrders: orders.length,
      completedOrders: orders.filter(o => o.status === "delivered" || o.status === "settled").length,
      activeOrders: orders.filter(o => !["delivered", "settled", "cancelled"].includes(o.status)).length,
      cancelledOrders: voidsCount,
      totalRevenuePaise,
      netFoodPaise,
      taxPaise,
      tableRevenuePaise,
      roomRevenuePaise,
      takeawayRevenuePaise,
      tableOrdersCount,
      roomOrdersCount,
      takeawayOrdersCount,
      voidsCount,
      voidsPaise,
      categoryBreakdown,
      topSellingItems,
      destinationBreakdown: {
        table: { count: tableOrdersCount, revenuePaise: tableRevenuePaise },
        room: { count: roomOrdersCount, revenuePaise: roomRevenuePaise },
        takeaway: { count: takeawayOrdersCount, revenuePaise: takeawayRevenuePaise }
      },
      voidsAndCancellations: {
        count: voidsCount,
        totalPaise: voidsPaise
      }
    };
  }

  getKotHistory(limit = 50) {
    const kots = this.getKots();
    const sorted = [...kots].reverse().slice(0, limit);
    return sorted.map(k => {
      const items = Array.isArray(k.items) ? k.items : [];
      return {
        id: k.id,
        kotNumber: k.kot_number,
        orderId: k.order_id,
        targetType: k.target_type,
        roomNumber: k.room_number,
        tableNumber: k.table_number,
        status: k.status,
        acceptedByName: k.accepted_by_name,
        estimatedPrepMinutes: k.estimated_prep_minutes,
        createdAt: k.created_at,
        acceptedAt: k.accepted_at,
        readyAt: k.ready_at,
        items: items.map(oi => ({
          name: oi.item_name,
          quantity: oi.quantity,
          isCancelled: oi.is_cancelled
        }))
      };
    });
  }

  private normalizeAnyDateToIso(rawDate?: string | null): string {
    const raw = String(rawDate || "").trim();
    if (!raw) return "";
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(raw)) {
      const [dd, mm, yyyy] = raw.split(".");
      return `${yyyy}-${mm}-${dd}`;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
      return raw.slice(0, 10);
    }
    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime())) {
      return formatIstDateIso(parsed.getTime());
    }
    return "";
  }

  recordSettlementBill(
    order: OrderRecord,
    opts?: {
      settledBy?: string | null;
      settledByName?: string | null;
      paymentMode?: string;
      paymentStatus?: string;
      discountPaise?: number;
      discountReason?: string | null;
      splitPayment?: SplitPaymentBreakdown | null;
      settledAt?: string;
    }
  ): SettlementBillRecord {
    if (!this.data.settlementBills) this.data.settlementBills = [];
    const settledAt = opts?.settledAt || order.updated_at || new Date().toISOString();
    const settledBy = opts?.settledBy ?? (order as any).settled_by ?? order.placed_by ?? null;
    const actor = settledBy ? this.findUserById(settledBy) : undefined;
    const settledByName = opts?.settledByName ?? actor?.full_name ?? order.placed_by_name ?? null;

    const orderItems = this.getOrderItems(order.id).filter(oi => !oi.is_cancelled);
    const kots = (this.data.kots || []).filter((k: any) => k.order_id === order.id);
    const kotNumbers = Array.from(new Set(kots.map((k: any) => k.kot_number).filter(Boolean))) as string[];

    const subtotalPaise =
      order.subtotal_paise !== undefined
        ? Number(order.subtotal_paise)
        : orderItems.reduce((sum, oi) => sum + Number(oi.total_paise || 0), 0);
    const taxPaise = Number(order.tax_paise ?? 0);
    const cgstPaise = Math.floor(taxPaise / 2);
    const sgstPaise = taxPaise - cgstPaise;
    const discountPaise = Number(opts?.discountPaise ?? (order as any).discount_paise ?? 0);
    const discountReason = opts?.discountReason ?? (order as any).discount_reason ?? null;
    const paymentMode = String(opts?.paymentMode || order.payment_mode || (order.payment_status === "paid_upi" ? "upi" : "cash"));
    const paymentStatus = String(opts?.paymentStatus || order.payment_status || "paid");
    const splitPayment = opts?.splitPayment ?? (order as any).split_payment ?? null;
    const totalPaise = Number(order.total_paise ?? Math.max(0, subtotalPaise + taxPaise - discountPaise));

    const itemsSnapshot = orderItems.map(oi => ({
      itemName: oi.item_name,
      quantity: oi.quantity,
      unitPricePaise: oi.unit_price_paise,
      totalPaise: oi.total_paise,
      taxPercent: oi.tax_percent ?? 5
    }));

    const existing = this.data.settlementBills.find(b => b.order_id === order.id);
    if (existing) {
      existing.kot_numbers = kotNumbers.length > 0 ? kotNumbers : existing.kot_numbers;
      existing.table_number = order.table_number || existing.table_number || null;
      existing.room_number = order.room_number || existing.room_number || null;
      existing.guest_name = order.guest_name || existing.guest_name || null;
      existing.items = itemsSnapshot;
      existing.subtotal_paise = subtotalPaise;
      existing.tax_paise = taxPaise;
      existing.cgst_paise = cgstPaise;
      existing.sgst_paise = sgstPaise;
      existing.discount_paise = discountPaise;
      existing.discount_reason = discountReason;
      existing.total_paise = totalPaise;
      existing.payment_mode = paymentMode;
      existing.payment_status = paymentStatus;
      existing.split_payment = splitPayment;
      existing.settled_by = settledBy;
      existing.settled_by_name = settledByName;
      existing.settled_at = settledAt;
      return existing;
    }

    const compactDate = formatIstDateCompact(settledAt);
    const sameDayCount = this.data.settlementBills.filter(
      b => formatIstDateCompact(b.settled_at) === compactDate
    ).length;
    const billNumber = `BILL-${compactDate}-${String(sameDayCount + 1).padStart(3, "0")}`;

    const record: SettlementBillRecord = {
      id: "sb_" + crypto.randomUUID(),
      bill_number: billNumber,
      order_id: order.id,
      order_number: order.order_number,
      kot_numbers: kotNumbers,
      target_type: order.target_type,
      table_number: order.table_number || null,
      room_number: order.room_number || null,
      guest_name: order.guest_name || null,
      items: itemsSnapshot,
      subtotal_paise: subtotalPaise,
      tax_paise: taxPaise,
      cgst_paise: cgstPaise,
      sgst_paise: sgstPaise,
      discount_paise: discountPaise,
      discount_reason: discountReason,
      total_paise: totalPaise,
      payment_mode: paymentMode,
      payment_status: paymentStatus,
      split_payment: splitPayment,
      settled_by: settledBy,
      settled_by_name: settledByName,
      settled_at: settledAt,
      created_at: order.created_at || settledAt
    };

    this.data.settlementBills.push(record);
    return record;
  }

  getSettlementBills(opts?: { limit?: number; date?: string; search?: string }) {
    if (!this.data.settlementBills) this.data.settlementBills = [];

    // Backfill any previously settled or direct-paid non-room orders that do not yet have a settlement bill
    const existingOrderIds = new Set(this.data.settlementBills.map(b => b.order_id));
    let backfilled = false;
    for (const ord of this.data.orders || []) {
      if (existingOrderIds.has(ord.id) || !this.isValidReportOrder(ord)) continue;
      if (this.isSettledDirectPosOrder(ord) || ord.status === "settled") {
        this.recordSettlementBill(ord);
        existingOrderIds.add(ord.id);
        backfilled = true;
      }
    }
    if (backfilled) {
      this.save();
    }

    const dateFilter = (opts?.date || "").trim();
    const search = (opts?.search || "").trim().toLowerCase();
    const limit = opts?.limit ?? 500;

    let list = [...this.data.settlementBills].sort(
      (a, b) => new Date(b.settled_at).getTime() - new Date(a.settled_at).getTime()
    );

    if (dateFilter) {
      list = list.filter(b => this.normalizeAnyDateToIso(b.settled_at) === dateFilter);
    }

    if (search) {
      list = list.filter(b => {
        const hay = [
          b.bill_number,
          b.order_number,
          b.table_number ? `table ${b.table_number}` : "",
          b.room_number ? `room ${b.room_number}` : "",
          b.guest_name || "",
          b.payment_mode,
          b.settled_by_name || "",
          ...(b.kot_numbers || []),
          ...(b.items || []).map(i => i.itemName)
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(search);
      });
    }

    return list.slice(0, limit).map(b => ({
      id: b.id,
      billNumber: b.bill_number,
      orderId: b.order_id,
      orderNumber: b.order_number,
      kotNumbers: b.kot_numbers || [],
      targetType: b.target_type,
      tableNumber: b.table_number || undefined,
      roomNumber: b.room_number || undefined,
      guestName: b.guest_name || undefined,
      items: b.items || [],
      subtotalPaise: b.subtotal_paise,
      taxPaise: b.tax_paise,
      cgstPaise: b.cgst_paise,
      sgstPaise: b.sgst_paise,
      discountPaise: b.discount_paise,
      discountReason: b.discount_reason || undefined,
      totalPaise: b.total_paise,
      paymentMode: b.payment_mode,
      paymentStatus: b.payment_status,
      splitPayment: b.split_payment || undefined,
      settledBy: b.settled_by || undefined,
      settledByName: b.settled_by_name || undefined,
      settledAt: b.settled_at,
      createdAt: b.created_at
    }));
  }

  recordCheckoutInvoice(
    inv: InvoiceRecord,
    meta?: { roomNumber?: string; checkoutType?: "individual" | "group"; settledBy?: string | null }
  ): CheckoutInvoiceRecord {
    if (!this.data.checkoutInvoices) this.data.checkoutInvoices = [];
    const invoiceId = inv.id || inv.invoice_number;
    const stay = inv.stay_id ? this.data.stays.find(s => s.id === inv.stay_id) : undefined;
    const isSingleRoomBill = /^0?1\s+Room/i.test(String(inv.total_rooms || ""));
    const groupRoomNumbers =
      inv.group_booking_id && !isSingleRoomBill
        ? (this.data.groupRooms || [])
          .filter((gr: any) => gr.group_booking_id === inv.group_booking_id && gr.status !== "cancelled")
          .map((gr: any) => gr.room_number)
          .filter(Boolean)
          .join(", ")
        : "";
    const roomNumber =
      meta?.roomNumber ||
      groupRoomNumbers ||
      (inv as any).room_number ||
      stay?.room_number ||
      inv.total_rooms ||
      "";
    const settledBy = meta?.settledBy ?? (inv as any).settled_by ?? inv.created_by ?? null;
    const actor = settledBy ? this.findUserById(settledBy) : undefined;
    const isoDate =
      this.normalizeAnyDateToIso(inv.invoice_date) ||
      this.normalizeAnyDateToIso(inv.created_at) ||
      formatIstDateIso(Date.now());
    const cgstPaise = Number(inv.cgst_paise || 0);
    const sgstPaise = Number(inv.sgst_paise || 0);
    const igstPaise = Number(inv.igst_paise || 0);
    const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
    const subtotalPaise = Number(inv.subtotal_paise || 0);
    const advancePaise = Number((inv as any).advance_paise ?? 0);
    const totalReceiptPaise = Number((inv as any).total_receipt_paise ?? inv.total_paise ?? subtotalPaise + totalTaxPaise);
    const checkoutType =
      meta?.checkoutType ||
      (inv as any).checkout_type ||
      (inv.group_booking_id && !isSingleRoomBill ? "group" : "individual");
    const paymentMode = String(inv.payment_mode || "Cash");
    const paymentStatus = String((inv as any).payment_status || (paymentMode.toLowerCase().includes("credit") ? "UNPAID" : "PAID"));

    const existing = this.data.checkoutInvoices.find(
      c => c.invoice_id === invoiceId || c.invoice_number === inv.invoice_number
    );
    if (existing) {
      existing.invoice_date = inv.invoice_date;
      existing.iso_date = isoDate;
      existing.checkout_type = checkoutType;
      existing.room_number = roomNumber;
      existing.total_rooms = inv.total_rooms;
      existing.guest_name = inv.customer_name;
      existing.customer_mobile = inv.customer_mobile || "";
      existing.customer_gstin = inv.customer_gstin || null;
      existing.subtotal_paise = subtotalPaise;
      existing.cgst_paise = cgstPaise;
      existing.sgst_paise = sgstPaise;
      existing.igst_paise = igstPaise;
      existing.total_tax_paise = totalTaxPaise;
      existing.advance_paise = advancePaise;
      existing.total_receipt_paise = totalReceiptPaise;
      existing.payment_mode = paymentMode;
      existing.payment_status = paymentStatus;
      existing.split_payment = (inv as any).split_payment || null;
      return existing;
    }

    const record: CheckoutInvoiceRecord = {
      id: "cinv_" + crypto.randomUUID(),
      invoice_id: invoiceId,
      invoice_number: inv.invoice_number,
      invoice_date: inv.invoice_date,
      iso_date: isoDate,
      stay_id: inv.stay_id || null,
      group_booking_id: inv.group_booking_id || null,
      checkout_type: checkoutType,
      stay_type: String((inv as any).stay_type || stay?.stay_type || "overnight"),
      room_number: roomNumber,
      total_rooms: inv.total_rooms || "1 Room",
      guest_name: inv.customer_name || "Guest",
      customer_mobile: inv.customer_mobile || "",
      customer_gstin: inv.customer_gstin || null,
      check_in_date: inv.check_in_date || "",
      check_out_date: inv.check_out_date || "",
      nights: Number(inv.nights || 0),
      subtotal_paise: subtotalPaise,
      cgst_paise: cgstPaise,
      sgst_paise: sgstPaise,
      igst_paise: igstPaise,
      total_tax_paise: totalTaxPaise,
      advance_paise: advancePaise,
      total_receipt_paise: totalReceiptPaise,
      payment_mode: paymentMode,
      payment_status: paymentStatus,
      split_payment: (inv as any).split_payment || null,
      settled_by: settledBy,
      settled_by_name: actor?.full_name || null,
      created_at: inv.created_at || new Date().toISOString()
    };

    this.data.checkoutInvoices.push(record);
    return record;
  }

  getCheckoutInvoicesReport(startDate?: string, endDate?: string, search?: string) {
    if (!this.data.checkoutInvoices) this.data.checkoutInvoices = [];

    // Backfill & keep existing checkoutInvoices synced with latest invoice metadata
    const existingByInvId = new Map(this.data.checkoutInvoices.map(c => [c.invoice_id, c]));
    let synced = false;
    for (const inv of this.getInvoices()) {
      const invId = inv.id || inv.invoice_number;
      if (!invId) continue;
      if (inv.status === "cancelled" || inv.status === "voided") continue;
      const existing = existingByInvId.get(invId);
      if (!existing) {
        this.recordCheckoutInvoice(inv);
        synced = true;
      } else {
        const prevRoom = existing.room_number;
        const prevType = existing.checkout_type;
        this.recordCheckoutInvoice(inv);
        if (existing.room_number !== prevRoom || existing.checkout_type !== prevType) {
          synced = true;
        }
      }
    }
    if (synced) {
      this.save();
    }

    const sDate = (startDate || "").trim();
    const eDate = (endDate || "").trim();
    const q = (search || "").trim().toLowerCase();

    let rows = [...this.data.checkoutInvoices].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    if (sDate) {
      rows = rows.filter(r => !r.iso_date || r.iso_date >= sDate);
    }
    if (eDate) {
      rows = rows.filter(r => !r.iso_date || r.iso_date <= eDate);
    }
    if (q) {
      rows = rows.filter(r => {
        const hay = [
          r.invoice_number,
          r.guest_name,
          r.customer_mobile,
          r.customer_gstin || "",
          r.room_number,
          r.total_rooms,
          r.payment_mode,
          formatPaymentModeDisplay(r.payment_mode, r.split_payment),
          r.checkout_type
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }

    let grossInvoiceTotalPaise = 0;
    let totalAdvancePaise = 0;
    let totalAmountPaise = 0;
    let totalTaxPaise = 0;
    let cashPaise = 0;
    let upiPaise = 0;
    let cardPaise = 0;
    let creditPaise = 0;
    let includedCount = 0;
    let excludedCount = 0;
    let excludedTotalPaise = 0;

    const annotatedRows = rows.map(r => {
      const excl = this.findActiveExclusionForInvoice({
        id: r.invoice_id,
        invoice_number: r.invoice_number,
        stay_id: r.stay_id,
        group_booking_id: r.group_booking_id
      });
      const gross = Number(r.subtotal_paise || 0) + Number(r.total_tax_paise || 0);
      const adv = Number(r.advance_paise || 0);
      const amt = Number(r.total_receipt_paise || 0);
      if (excl) {
        excludedCount += 1;
        excludedTotalPaise += gross;
      } else {
        includedCount += 1;
        grossInvoiceTotalPaise += gross;
        totalAdvancePaise += adv;
        totalAmountPaise += amt;
        totalTaxPaise += Number(r.total_tax_paise || 0);
        const mode = String(r.payment_mode || "").toLowerCase();
        const split = r.split_payment;
        if (r.payment_status === "UNPAID" || mode.includes("credit")) {
          creditPaise += amt;
        } else if (split && hasSplitPaymentAmounts(split)) {
          cashPaise += Number(split.cashPaise || 0);
          upiPaise += Number(split.upiPaise || 0);
          cardPaise += Number(split.cardPaise || 0);
        } else if (mode.includes("upi") || mode.includes("qr")) {
          upiPaise += amt;
        } else if (mode.includes("card")) {
          cardPaise += amt;
        } else {
          cashPaise += amt;
        }
      }
      return { r, excl };
    });

    return {
      startDate: sDate || "all",
      endDate: eDate || "all",
      totalCount: includedCount,
      totalSavedCount: rows.length,
      excludedCount,
      excludedTotalPaise,
      grossInvoiceTotalPaise,
      totalAdvancePaise,
      totalAmountPaise,
      totalTaxPaise,
      cashPaise,
      upiPaise,
      cardPaise,
      creditPaise,
      invoices: annotatedRows.map(({ r, excl }) => ({
        id: r.id,
        invoiceId: r.invoice_id,
        invoiceNumber: r.invoice_number,
        invoiceDate: r.invoice_date,
        isoDate: r.iso_date,
        stayId: r.stay_id || undefined,
        groupBookingId: r.group_booking_id || undefined,
        checkoutType: r.checkout_type,
        stayType: r.stay_type,
        roomNumber: r.room_number,
        totalRooms: r.total_rooms,
        guestName: r.guest_name,
        customerMobile: r.customer_mobile,
        customerGstin: r.customer_gstin || undefined,
        checkInDate: r.check_in_date,
        checkOutDate: r.check_out_date,
        nights: r.nights,
        subtotalPaise: r.subtotal_paise,
        cgstPaise: r.cgst_paise,
        sgstPaise: r.sgst_paise,
        igstPaise: r.igst_paise,
        totalTaxPaise: r.total_tax_paise,
        grossTotalPaise: Number(r.subtotal_paise || 0) + Number(r.total_tax_paise || 0),
        advancePaise: r.advance_paise,
        totalReceiptPaise: r.total_receipt_paise,
        paymentMode: formatPaymentModeDisplay(r.payment_mode, r.split_payment),
        paymentStatus: r.payment_status,
        splitPayment: r.split_payment || undefined,
        settledByName: r.settled_by_name || undefined,
        excludedFromReport: Boolean(excl),
        excludeReportReason: excl?.reason || null,
        excludedAt: excl?.excluded_at || null,
        excludedByName: excl?.excluded_by_name || null,
        createdAt: r.created_at
      }))
    };
  }

  deleteCheckoutInvoice(
    invoiceIdOrNumber: string,
    options: { mode?: "delete_booking" | "revert_booking"; reason?: string } = {}
  ): {
    success: boolean;
    deletedInvoiceId: string;
    invoiceNumber: string;
    mode: "delete_booking" | "revert_booking";
    removedReceiptPaise: number;
    removedPaymentsCount: number;
    revertedGroupId: string | null;
    revertedReservationIds: string[];
  } {
    const mode: "delete_booking" | "revert_booking" =
      options.mode === "revert_booking" ? "revert_booking" : "delete_booking";

    const invIdx = this.data.invoices.findIndex(
      i => i.id === invoiceIdOrNumber || i.invoice_number === invoiceIdOrNumber
    );
    if (invIdx === -1) {
      throw new Error("Checkout invoice not found.");
    }

    const inv = this.data.invoices[invIdx] as any;
    const invoiceId = String(inv.id || "");
    const invoiceNumber = String(inv.invoice_number || "");
    const fy = String(inv.financial_year || "");
    const groupId: string | null = inv.group_booking_id || null;
    const stayId: string | null = inv.stay_id || null;
    const removedReceiptPaise = Math.max(
      0,
      Number(inv.total_receipt_paise ?? inv.total_paise ?? 0)
    );

    // 1. Remove invoice & checkout archive record
    this.data.invoices.splice(invIdx, 1);
    if (this.data.checkoutInvoices) {
      this.data.checkoutInvoices = this.data.checkoutInvoices.filter(
        c => c.invoice_id !== invoiceId && c.invoice_number !== invoiceNumber
      );
    }

    // 2. Recalculate per-FY sequence counter from remaining invoices so sequence stays gap-free
    if (fy) {
      let maxInFy = 0;
      for (const rem of this.data.invoices) {
        if (rem.financial_year === fy && Number(rem.sequence_number || 0) > maxInFy) {
          maxInFy = Number(rem.sequence_number || 0);
        }
      }
      this.invoiceSequenceByFy.set(fy, maxInFy);
      this.invoiceSequence = maxInFy;
    }

    // 3. Gather linked stays, group booking, reservations & room IDs
    const isSingleRoomOfGroup = Boolean(groupId && inv.checkout_type === "individual" && stayId);
    const groupRoomsForId = groupId
      ? (this.data.groupRooms || []).filter(gr => gr.group_booking_id === groupId)
      : [];
    const scopeWholeGroup = Boolean(groupId && (!isSingleRoomOfGroup || groupRoomsForId.length <= 1));

    const linkedStays = (this.data.stays || []).filter(
      s => (stayId && s.id === stayId) || (scopeWholeGroup && groupId && (s as any).group_booking_id === groupId)
    );
    const stayIds = new Set(linkedStays.map(s => s.id));
    const affectedRoomIds = new Set(linkedStays.map(s => s.room_id));

    const linkedGroup = groupId
      ? ((this.data.groupBookings || []).find(g => g.id === groupId) as any)
      : undefined;
    const groupCode: string | null = linkedGroup?.group_code || null;

    const resIdSet = new Set<string>();
    if (scopeWholeGroup) {
      if (linkedGroup?.reservation_id) resIdSet.add(linkedGroup.reservation_id);
      if ((inv as any).reservation_id) resIdSet.add((inv as any).reservation_id);
    }
    for (const s of linkedStays) {
      if (s.reservation_id) resIdSet.add(s.reservation_id);
    }

    // 4. Clean up externalPayments
    const beforePayCount = (this.data.externalPayments || []).length;
    this.data.externalPayments = (this.data.externalPayments || []).filter((p: any) => {
      if (p.reference === `Invoice ${invoiceNumber}`) return false;
      if (scopeWholeGroup && groupId && p.group_booking_id === groupId && p.type === "group_settlement") return false;
      if (mode === "delete_booking" && scopeWholeGroup) {
        if (groupId && p.group_booking_id === groupId) return false;
        if (p.reservation_id && resIdSet.has(p.reservation_id)) return false;
        if (groupCode && p.booking_reference === groupCode) return false;
      }
      return true;
    });
    const removedPaymentsCount = beforePayCount - (this.data.externalPayments || []).length;

    // 5. Remove mistaken stays created for this checkout
    if (stayIds.size > 0) {
      this.data.stays = (this.data.stays || []).filter(s => !stayIds.has(s.id));
      this.data.stayOccupants = (this.data.stayOccupants || []).filter(o => !stayIds.has(o.stay_id));
      if (mode === "delete_booking") {
        this.data.folioCharges = (this.data.folioCharges || []).filter(fc => !stayIds.has(fc.stay_id));
      }
    }

    // 6. Revert or completely delete linked group booking & reservations
    if (mode === "revert_booking") {
      if (linkedGroup && scopeWholeGroup) {
        linkedGroup.status = "confirmed";
        linkedGroup.is_credit_sale = false;
        linkedGroup.updated_at = new Date().toISOString();
        for (const gr of this.data.groupRooms || []) {
          if (gr.group_booking_id === groupId) {
            affectedRoomIds.add(gr.room_id);
            if (gr.status === "checked_out" || gr.status === "checked_in") {
              gr.status = "confirmed";
              gr.stay_id = null;
            }
          }
        }
        for (const gm of (this.data.groupMembers || []) as any[]) {
          if (gm.group_booking_id === groupId && gm.arrival_status === "checked_out") {
            gm.arrival_status = "pending";
            gm.checked_in_at = null;
            gm.checked_out_at = null;
          }
        }
      } else if (linkedGroup && groupId && !scopeWholeGroup) {
        const revertedRoomIds = new Set<string>();
        for (const gr of this.data.groupRooms || []) {
          if (gr.group_booking_id === groupId && stayId && gr.stay_id === stayId) {
            affectedRoomIds.add(gr.room_id);
            revertedRoomIds.add(gr.room_id);
            gr.status = "confirmed";
            gr.stay_id = null;
          }
        }
        for (const gm of (this.data.groupMembers || []) as any[]) {
          if (gm.group_booking_id === groupId && gm.room_id && revertedRoomIds.has(gm.room_id) && gm.arrival_status === "checked_out") {
            gm.arrival_status = "pending";
            gm.checked_out_at = null;
          }
        }
        if (linkedGroup.status === "checked_out") {
          const anyOtherCheckedIn = (this.data.groupRooms || []).some(
            gr => gr.group_booking_id === groupId && gr.status === "checked_in"
          );
          linkedGroup.status = anyOtherCheckedIn ? "partly_checked_in" : "confirmed";
          linkedGroup.updated_at = new Date().toISOString();
        }
      }
      if (scopeWholeGroup) {
        for (const r of this.data.reservations || []) {
          if (resIdSet.has(r.id) && (r.status === "checked_out" || r.status === "checked_in")) {
            r.status = "confirmed";
            r.updated_at = new Date().toISOString();
          }
        }
        for (const rr of this.data.reservationRooms || []) {
          if (resIdSet.has(rr.reservation_id)) {
            affectedRoomIds.add(rr.room_id);
            if (rr.status === "checked_out" || rr.status === "checked_in") {
              rr.status = "confirmed";
            }
          }
        }
      } else if (resIdSet.size > 0 && linkedStays.length > 0) {
        const revertRoomIds = new Set(linkedStays.map(s => s.room_id));
        for (const rr of this.data.reservationRooms || []) {
          if (resIdSet.has(rr.reservation_id) && revertRoomIds.has(rr.room_id) && (rr.status === "checked_out" || rr.status === "checked_in")) {
            rr.status = "confirmed";
          }
        }
      }
    } else {
      if (groupId && scopeWholeGroup) {
        const removedGroupRoomIds = new Set(
          (this.data.groupRooms || []).filter(r => r.group_booking_id === groupId).map(r => r.id)
        );
        const removedResRoomIds = new Set(
          (this.data.groupRooms || [])
            .filter(r => r.group_booking_id === groupId && r.reservation_room_id)
            .map(r => r.reservation_room_id!)
        );
        for (const gr of this.data.groupRooms || []) {
          if (gr.group_booking_id === groupId) affectedRoomIds.add(gr.room_id);
        }
        this.data.groupBookings = (this.data.groupBookings || []).filter(g => g.id !== groupId);
        this.data.groupRooms = (this.data.groupRooms || []).filter(r => r.group_booking_id !== groupId);
        this.data.groupGuests = (this.data.groupGuests || []).filter(gg => gg.group_booking_id !== groupId);

        const removedMemberIds = new Set(
          (this.data.groupMembers || []).filter(m => m.group_booking_id === groupId).map(m => m.id)
        );
        this.data.groupMembers = (this.data.groupMembers || []).filter(m => m.group_booking_id !== groupId);
        this.data.memberDocuments = (this.data.memberDocuments || []).filter(
          (d: any) => !removedMemberIds.has(d.member_id) && d.group_booking_id !== groupId
        );
        this.data.memberUploadLinks = (this.data.memberUploadLinks || []).filter(
          (l: any) => l.group_booking_id !== groupId
        );
        this.data.groupPaymentSchedule = (this.data.groupPaymentSchedule || []).filter(
          p => p.group_booking_id !== groupId
        );
        this.data.groupFolioRules = (this.data.groupFolioRules || []).filter(
          fr => fr.group_booking_id !== groupId
        );
        this.data.groupStatusHistory = (this.data.groupStatusHistory || []).filter(
          h => h.group_booking_id !== groupId
        );
        this.data.groupDocuments = (this.data.groupDocuments || []).filter(
          d => d.group_booking_id !== groupId
        );
        const removedMealIds = new Set(
          (this.data.groupMeals || []).filter((m: any) => m.group_booking_id === groupId).map((m: any) => m.id)
        );
        this.data.groupMeals = (this.data.groupMeals || []).filter((m: any) => m.group_booking_id !== groupId);
        this.data.groupMealItems = (this.data.groupMealItems || []).filter(
          (mi: any) => !removedMealIds.has(mi.group_meal_id)
        );
        this.data.groupServices = (this.data.groupServices || []).filter(
          (s: any) => s.group_booking_id !== groupId
        );
        this.data.groupTasks = (this.data.groupTasks || []).filter(
          (t: any) => t.group_booking_id !== groupId
        );
        this.data.reservationRooms = (this.data.reservationRooms || []).filter(
          rr => !removedResRoomIds.has(rr.id) && !removedGroupRoomIds.has(rr.id)
        );
      }
      if (resIdSet.size > 0 && scopeWholeGroup) {
        this.data.reservations = (this.data.reservations || []).filter(r => !resIdSet.has(r.id));
        this.data.reservationRooms = (this.data.reservationRooms || []).filter(rr => {
          if (resIdSet.has(rr.reservation_id)) {
            affectedRoomIds.add(rr.room_id);
            return false;
          }
          return true;
        });
        for (const ob of (this.data.onlineBookingRequests || []) as any[]) {
          if (ob.assigned_reservation_id && resIdSet.has(ob.assigned_reservation_id)) {
            ob.assigned_reservation_id = null;
          }
        }
      }
    }

    // 7. Reset any room cleanly if it has no other active stay
    for (const rid of affectedRoomIds) {
      const hasOtherActiveStay = (this.data.stays || []).some(
        s => s.room_id === rid && s.status === "active"
      );
      if (!hasOtherActiveStay) {
        const room = this.findRoomById(rid);
        if (room) {
          room.status = "available";
          room.housekeeping_status = "clean";
        }
      }
    }

    this.save();
    return {
      success: true,
      deletedInvoiceId: invoiceId,
      invoiceNumber,
      mode,
      removedReceiptPaise,
      removedPaymentsCount,
      revertedGroupId: groupId,
      revertedReservationIds: Array.from(resIdSet)
    };
  }

  // ==========================================
  // FULL ORDER STATE MACHINE
  // ==========================================
  confirmGuestOrder(orderId: string, staffId: string, staffName: string, staffRole: string): { success: boolean; order?: OrderRecord; alreadyHandledBy?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    const openStatuses = ["new", "pending_approval", "on_hold", "placed"];
    if (!openStatuses.includes(order.status)) {
      return {
        success: false,
        alreadyHandledBy: order.approved_by || order.confirmed_by || "another staff member",
        error: "Order has already been handled (current status: " + order.status + ")."
      };
    }

    const isRoomBill = order.payment_choice === "room_bill" || order.payment_status === "charged_to_room";
    if (isRoomBill && order.verification_status === "mismatch" && !order.call_confirmed_by) {
      return {
        success: false,
        error: "NAME MISMATCH: A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."
      };
    }
    if (isRoomBill && order.high_value_flag && !order.call_confirmed_by) {
      return {
        success: false,
        error: "High-value order: A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."
      };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    const targetStatus = "confirmed";

    order.status = targetStatus as any;
    order.approval_status = "approved";
    order.approved_by = staffName;
    order.approved_at = now;
    order.confirmed_by = staffName;
    order.confirmed_at = now;
    order.updated_at = now;

    this.addOrderStatusHistory(order.id, oldStatus, targetStatus, "confirm", staffName, staffRole);
    this.save();
    return { success: true, order };
  }

  holdGuestOrder(orderId: string, staffId: string, staffName: string, staffRole: string, reason: string, holdUntil: string, tellGuest?: boolean): { success: boolean; order?: OrderRecord; alreadyHandledBy?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    const openStatuses = ["new", "pending_approval", "placed", "on_hold"];
    if (!openStatuses.includes(order.status)) {
      return {
        success: false,
        alreadyHandledBy: order.approved_by || order.confirmed_by || "another staff member",
        error: "Order has already been handled (current status: " + order.status + ")."
      };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    (order as any).status = "on_hold";
    order.hold_reason = reason;
    order.hold_until = holdUntil;
    order.hold_tell_guest = tellGuest !== false;
    order.updated_at = now;

    this.addOrderStatusHistory(order.id, oldStatus, "on_hold", "hold", staffName, staffRole, reason);
    this.save();
    return { success: true, order };
  }

  cancelGuestOrder(orderId: string, staffId: string, staffName: string, staffRole: string, reason: string, tellGuest?: boolean): { success: boolean; order?: OrderRecord; alreadyHandledBy?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    if (order.status === "delivered" || order.status === "cancelled" || order.status === "settled") {
      return {
        success: false,
        alreadyHandledBy: order.approved_by || "another staff member",
        error: "Order is already " + order.status + "."
      };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    order.status = "cancelled";
    order.cancel_reason = reason;
    order.cancel_tell_guest = tellGuest !== false;
    order.updated_at = now;

    if (order.table_number) {
      const tbl = this.getRestaurantTables().find(t => t.table_number === order.table_number);
      if (tbl && tbl.current_order_id === order.id) {
        this.updateTableStatus(order.table_number, "free", null);
      }
    }
    if (this.data.settlementBills) {
      this.data.settlementBills = this.data.settlementBills.filter((b: any) => b.order_id !== order.id);
    }
    if (this.data.folioCharges) {
      this.data.folioCharges = this.data.folioCharges.filter((fc: any) => fc.order_id !== order.id);
    }

    if (order.payment_status === "paid" || order.payment_status === "paid_upi") {
      (order as any).refund_required = true;
    }

    this.addOrderStatusHistory(order.id, oldStatus, "cancelled", "cancel", staffName, staffRole, reason);
    this.save();
    return { success: true, order };
  }

  waiterAcceptOrder(orderId: string, waiterId: string, waiterName: string): { success: boolean; order?: OrderRecord; kot?: KotRecord; alreadyAcceptedBy?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    if (order.status !== "confirmed") {
      return {
        success: false,
        alreadyAcceptedBy: order.assigned_waiter_name || "another waiter",
        error: order.assigned_waiter_name ? "Accepted by " + order.assigned_waiter_name : "Order is not in confirmed status."
      };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    order.status = "waiter_assigned" as any;
    order.assigned_waiter_id = waiterId;
    order.assigned_waiter_name = waiterName;
    order.waiter_assigned_at = now;
    order.updated_at = now;

    if (!this.data.kots) this.data.kots = [];
    const todayStr = formatIstDateCompact(now);
    const seq = (this.data.kots.length + 1);
    const kotNumber = "KOT-" + todayStr + "-" + String(seq).padStart(3, "0");

    const orderItems = this.getOrderItems(order.id);
    const kot: KotRecord = {
      id: "kot_" + crypto.randomUUID(),
      order_id: order.id,
      kot_number: kotNumber,
      sequence: seq,
      target_type: order.target_type || "room",
      room_number: order.room_number || null,
      table_number: order.table_number || null,
      source: "guest_portal",
      station: "kitchen",
      placed_by: waiterId,
      placed_by_name: waiterName,
      notes: order.notes || null,
      items: orderItems.map(oi => ({
        menu_item_id: oi.menu_item_id,
        item_name: oi.item_name,
        quantity: oi.quantity,
        modifiers: (oi as any).modifiers,
        notes: (oi as any).notes,
        is_sold_out: false
      })),
      item_checks: {},
      status: "new",
      created_at: now,
      updated_at: now
    };
    this.data.kots.push(kot);

    this.addOrderStatusHistory(order.id, oldStatus, "waiter_assigned", "waiter_accept", waiterName, "waiter");
    this.save();
    return { success: true, order, kot };
  }

  markOrderPickup(orderId: string, waiterId: string, waiterName?: string): { success: boolean; order?: OrderRecord; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    const now = new Date().toISOString();
    const oldStatus = order.status;
    order.status = "on_the_way" as any;
    order.picked_up_at = now;
    order.updated_at = now;

    this.addOrderStatusHistory(order.id, oldStatus, "on_the_way", "waiter_pickup", waiterName || order.assigned_waiter_name || "Waiter", "waiter");
    this.save();
    return { success: true, order };
  }

  markOrderDeliveredAndPostFolio(orderId: string, staffId: string, staffName?: string, staffRole?: string): { success: boolean; order?: OrderRecord; folioChargeId?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    if (order.status === "delivered") {
      return { success: true, order, error: "Already marked delivered." };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    order.status = "delivered";
    order.delivered_at = now;
    order.updated_at = now;

    const isRoomBill = order.payment_choice === "room_bill" || order.payment_status === "charged_to_room";
    let folioChargeId: string | undefined;

    if (isRoomBill && order.room_number) {
      const stay = order.stay_id
        ? this.data.stays.find(s => s.id === order.stay_id && s.status === "active")
        : this.findActiveStayByRoomNumber(order.room_number);

      if (stay) {
        if (!this.data.folioCharges) this.data.folioCharges = [];
        const existing = this.data.folioCharges.filter(fc => fc.order_id === order.id);
        if (existing.length === 0) {
          const items = this.getOrderItems(order.id);
          for (const oi of items) {
            const chargeId = "fc_" + crypto.randomUUID();
            if (!folioChargeId) folioChargeId = chargeId;
            this.data.folioCharges.push({
              id: chargeId,
              stay_id: stay.id,
              order_id: order.id,
              description: oi.item_name + " (" + order.order_number + ")",
              category: order.type === "room_items" ? "Service" : "Food",
              quantity: oi.quantity,
              unit_rate_paise: oi.unit_price_paise,
              tax_percent: oi.tax_percent ?? 5,
              total_paise: oi.total_paise,
              created_at: now
            });
          }
        }
      }
    }

    this.addOrderStatusHistory(order.id, oldStatus, "delivered", "delivered", staffName || "Staff", staffRole || "waiter");
    this.save();
    return { success: true, order, folioChargeId };
  }

  // KOT Operations
  getKots(): KotRecord[] {
    if (!this.data.kots) this.data.kots = [];
    return [...this.data.kots];
  }

  findKotById(id: string): KotRecord | undefined {
    if (!this.data.kots) this.data.kots = [];
    return this.data.kots.find(k => k.id === id);
  }

  acceptKot(kotId: string, cookId: string, cookName: string): { success: boolean; kot?: KotRecord; error?: string; alreadyAcceptedBy?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT ticket not found." };
    if (kot.status !== "new") {
      return { success: false, error: "KOT already accepted.", alreadyAcceptedBy: kot.accepted_by_name || "another cook" };
    }
    const now = new Date().toISOString();
    kot.status = "preparing";
    kot.accepted_by = cookId;
    kot.accepted_by_name = cookName;
    kot.accepted_at = now;
    kot.updated_at = now;

    const order = this.data.orders.find(o => o.id === kot.order_id);
    if (order && ((order as any).status === "waiter_assigned" || (order as any).status === "confirmed")) {
      this.addOrderStatusHistory(order.id, order.status, "preparing", "cook_start", cookName, "cook");
      order.status = "preparing";
      order.updated_at = now;
    }

    this.save();
    return { success: true, kot };
  }

  markKotReady(kotId: string): { success: boolean; kot?: KotRecord; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT ticket not found." };
    const now = new Date().toISOString();
    kot.status = "ready";
    kot.ready_at = now;
    kot.updated_at = now;

    const order = this.data.orders.find(o => o.id === kot.order_id);
    if (order && (order.status === "preparing" || (order as any).status === "waiter_assigned")) {
      this.addOrderStatusHistory(order.id, order.status, "ready", "cook_ready", kot.accepted_by_name || "Kitchen", "cook");
      order.status = "ready";
      order.ready_at = now;
      order.updated_at = now;
    }

    this.save();
    return { success: true, kot };
  }

  delayKot(kotId: string, minutes: number): { success: boolean; kot?: KotRecord; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT ticket not found." };
    kot.estimated_prep_minutes = (kot.estimated_prep_minutes || 15) + minutes;
    kot.updated_at = new Date().toISOString();
    this.save();
    return { success: true, kot };
  }

  rejectKotItem(kotId: string, menuItemId: string, reason: string, staffId: string, staffName: string): { success: boolean; kot?: KotRecord; menuItem?: MenuItemRecord; menuItemName?: string; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT ticket not found." };
    const item = kot.items?.find((i: any) => i.menu_item_id === menuItemId || i.item_name === menuItemId);
    if (item) {
      item.is_sold_out = true;
    }
    const menuItem = this.findMenuItemById(item?.menu_item_id || menuItemId);
    if (menuItem) {
      menuItem.is_sold_out = true;
    }
    kot.updated_at = new Date().toISOString();
    this.save();
    return { success: true, kot, menuItem: menuItem || undefined, menuItemName: menuItem?.name || item?.item_name || "Item" };
  }

  addOrderStatusHistory(orderId: string, fromStatus: string, toStatus: string, action: string, changedBy?: string, changedByRole?: string, reason?: string | null) {
    if (!this.data.orderStatusHistory) this.data.orderStatusHistory = [];
    this.data.orderStatusHistory.push({
      id: "osh_" + crypto.randomUUID(),
      order_id: orderId,
      from_status: fromStatus,
      to_status: toStatus,
      action,
      changed_by: changedBy || null,
      changed_by_role: changedByRole || null,
      reason: reason || null,
      created_at: new Date().toISOString()
    });
  }

  getOrderStatusHistory(orderId?: string): OrderStatusHistoryRecord[] {
    if (!this.data.orderStatusHistory) this.data.orderStatusHistory = [];
    if (orderId) return this.data.orderStatusHistory.filter(h => h.order_id === orderId);
    return [...this.data.orderStatusHistory];
  }

  updateRoomItemCatalogue(id: string, updates: Partial<RoomItemCatalogueRecord>): RoomItemCatalogueRecord | null {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const item = this.data.roomItemCatalogue.find(i => i.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.save();
    return item;
  }

  // ==========================================
  // GUEST PORTAL & UNVERIFIED REQUESTS
  // ==========================================
  findGuestPortalSessionByTokenHash(tokenHash: string): any {
    return this.data.guestPortalTokens.find(t =>
      t.session_token_hash === tokenHash ||
      t.token_hash === tokenHash ||
      (t as any).tokenHash === tokenHash
    ) || null;
  }

  findGuestPortalSessionById(id: string): any {
    return this.data.guestPortalTokens.find(t => t.id === id) || null;
  }

  createGuestPortalSession(session: any): any {
    const fullSession = {
      id: session.id || ("gps_" + crypto.randomUUID()),
      token_hash: session.session_token_hash || session.token_hash,
      session_token_hash: session.session_token_hash || session.token_hash,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...session
    };
    if (!this.data.guestPortalTokens) this.data.guestPortalTokens = [];
    this.data.guestPortalTokens.push(fullSession);
    this.save();
    return fullSession;
  }

  touchGuestPortalSession(tokenHash: string): void {
    const session = this.data.guestPortalTokens.find(t => t.token_hash === tokenHash || (t as any).tokenHash === tokenHash);
    if (session) {
      session.updated_at = new Date().toISOString();
      this.save();
    }
  }

  revokeGuestPortalSession(id: string): void {
    const s = this.data.guestPortalTokens.find(t => t.id === id);
    if (s) {
      s.revoked_at = new Date().toISOString();
      (s as any).status = "revoked";
      this.save();
    }
  }

  revokeGuestPortalSessionsForStay(stayId: string): void {
    this.data.guestPortalTokens.forEach(t => {
      if (t.stay_id === stayId) {
        t.revoked_at = new Date().toISOString();
        (t as any).status = "revoked";
      }
    });
    this.save();
  }

  recordVerificationAttempt(attempt: { room_number: string; session_id?: string; device_hash: string; result: string }): void {
    if (!this.data.verificationAttempts) this.data.verificationAttempts = [];
    this.data.verificationAttempts.push({
      id: "va_" + crypto.randomUUID(),
      room_number: attempt.room_number,
      session_id: attempt.session_id || null,
      device_hash: attempt.device_hash,
      result: attempt.result,
      attempted_at: new Date().toISOString()
    });
    this.save();
  }

  getRecentVerificationAttempts(minutes: number = 15): any[] {
    const cutoffMs = Date.now() - minutes * 60 * 1000;
    return (this.data.verificationAttempts || []).filter(
      (a: any) => new Date(a.attempted_at).getTime() >= cutoffMs
    );
  }

  isRoomUnverifiedPaused(roomNumber: string): any | undefined {
    return (this.data.roomUnverifiedLocks || []).find(
      (l: any) => l.room_number === roomNumber && l.is_paused
    );
  }

  getLastRoomUnlockTime(roomNumber: string): string | null {
    const lock = (this.data.roomUnverifiedLocks || []).find((l: any) => l.room_number === roomNumber);
    return lock?.unlocked_at || null;
  }

  pauseRoomUnverified(roomNumber: string, reason?: string): void {
    if (!this.data.roomUnverifiedLocks) this.data.roomUnverifiedLocks = [];
    const existing = this.data.roomUnverifiedLocks.find((l: any) => l.room_number === roomNumber);
    const now = new Date().toISOString();
    if (existing) {
      existing.is_paused = true;
      existing.paused_at = now;
      existing.reason = reason || existing.reason;
    } else {
      this.data.roomUnverifiedLocks.push({
        id: "rul_" + crypto.randomUUID(),
        room_number: roomNumber,
        is_paused: true,
        paused_at: now,
        unlocked_at: null,
        reason: reason || "Paused after failed verification attempts"
      });
    }
    this.save();
  }

  unlockRoomUnverified(roomNumber: string, _reason?: string): boolean {
    if (!this.data.roomUnverifiedLocks) return false;
    const existing = this.data.roomUnverifiedLocks.find((l: any) => l.room_number === roomNumber);
    const now = new Date().toISOString();
    if (existing) {
      existing.is_paused = false;
      existing.unlocked_at = now;
    } else {
      this.data.roomUnverifiedLocks.push({
        id: "rul_" + crypto.randomUUID(),
        room_number: roomNumber,
        is_paused: false,
        paused_at: null,
        unlocked_at: now,
        reason: "Unlocked by staff"
      });
    }
    this.save();
    return true;
  }

  getActivePausedRooms(): any[] {
    return (this.data.roomUnverifiedLocks || []).filter((l: any) => l.is_paused);
  }

  purgeExpiredUnverifiedRequests(): void {
    const nowMs = Date.now();
    const expiredIds = new Set(
      (this.data.orders || [])
        .filter((o: any) => o.is_unoccupied_room_request && o.expires_at && new Date(o.expires_at).getTime() <= nowMs)
        .map((o: any) => o.id)
    );
    if (expiredIds.size === 0) return;
    this.data.orders = (this.data.orders || []).filter((o: any) => !expiredIds.has(o.id));
    this.data.orderItems = (this.data.orderItems || []).filter((oi: any) => !expiredIds.has(oi.order_id));
    this.save();
  }
  deleteUnverifiedRequest(id: string): boolean {
    const idx = (this.data.orders || []).findIndex(o => o.id === id);
    if (idx === -1) return false;
    this.data.orders.splice(idx, 1);
    this.save();
    return true;
  }
  purgeExpiredOrderIps(): void { }

  private computeOrderLineTax(
    totalItemPaise: number,
    treatment: string,
    effectiveRate: number
  ): { subtotalPaise: number; taxPaise: number } {
    if (treatment === "exempt_nil" || treatment === "non_gst_pass_through" || effectiveRate === 0) {
      return { subtotalPaise: totalItemPaise, taxPaise: 0 };
    }
    if (treatment === "goods_mrp") {
      const taxable = Math.round((totalItemPaise * 100) / (100 + effectiveRate));
      return { subtotalPaise: taxable, taxPaise: Math.max(0, totalItemPaise - taxable) };
    }
    return {
      subtotalPaise: totalItemPaise,
      taxPaise: Math.round((totalItemPaise * effectiveRate) / 100)
    };
  }

  recalculateOrderTotals(orderId: string): { subtotalPaise: number; taxPaise: number; totalPaise: number } | null {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return null;
    const activeItems = this.getOrderItems(orderId).filter(oi => !oi.is_cancelled);
    let subtotalPaise = 0;
    let taxPaise = 0;
    for (const oi of activeItems as any[]) {
      const mi = this.findMenuItemById(oi.menu_item_id);
      const treatment = oi.tax_treatment || (mi as any)?.tax_treatment || "restaurant_service";
      const rate = Number(
        oi.tax_percent ?? (mi ? this.getMenuItemEffectiveTaxRate(mi, oi.unit_price_paise) : 5)
      );
      const calc = this.computeOrderLineTax(Number(oi.total_paise || 0), treatment, rate);
      subtotalPaise += calc.subtotalPaise;
      taxPaise += calc.taxPaise;
    }
    const discountPaise = Number((order as any).discount_paise || 0);
    const totalPaise = Math.max(0, subtotalPaise + taxPaise - discountPaise);
    order.subtotal_paise = subtotalPaise;
    order.tax_paise = taxPaise;
    order.total_paise = totalPaise;
    return { subtotalPaise, taxPaise, totalPaise };
  }

  updateOrderItemQuantities(
    orderId: string,
    itemUpdates: Array<{ orderItemId: string; quantity: number }>,
    reason?: string
  ): {
    success: boolean;
    order?: OrderRecord;
    items?: OrderItemRecord[];
    removedItems?: OrderItemRecord[];
    previousSnapshot?: Array<{ id: string; quantity: number; total_paise: number; is_cancelled?: boolean; cancelled_reason?: string }>;
    error?: string;
  } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found." };
    if (["settled", "cancelled", "rejected"].includes(order.status) || order.payment_status !== "pending") {
      return { success: false, error: "Only open, unsettled orders can be edited." };
    }
    if (!Array.isArray(itemUpdates) || itemUpdates.length === 0) {
      return { success: false, error: "No item updates provided." };
    }

    const orderItems = this.getOrderItems(orderId);
    const previousSnapshot = orderItems.map(oi => ({
      id: oi.id,
      quantity: oi.quantity,
      total_paise: oi.total_paise,
      is_cancelled: oi.is_cancelled,
      cancelled_reason: (oi as any).cancelled_reason
    }));

    const updateById = new Map<string, number>();
    for (const upd of itemUpdates) {
      if (!upd?.orderItemId) continue;
      const rawQty = Number(upd.quantity);
      if (!Number.isFinite(rawQty) || rawQty < 0) {
        return { success: false, error: "Item quantity cannot be negative." };
      }
      const qty = Math.min(999, Math.floor(rawQty));
      updateById.set(String(upd.orderItemId), qty);
    }

    const removedItems: OrderItemRecord[] = [];
    for (const oi of orderItems) {
      if (oi.is_cancelled) continue;
      if (!updateById.has(oi.id)) continue;
      const nextQty = updateById.get(oi.id)!;
      if (nextQty === 0) {
        oi.is_cancelled = true;
        (oi as any).cancelled_reason = reason?.trim() || "Removed via bill edit";
        removedItems.push(oi);
      } else {
        oi.quantity = nextQty;
        oi.total_paise = oi.unit_price_paise * nextQty;
      }
    }

    const activeItems = this.getOrderItems(orderId).filter(oi => !oi.is_cancelled);
    if (activeItems.length === 0) {
      // Roll back so an active table never silently ends up with 0 items
      for (const prev of previousSnapshot) {
        const oi = orderItems.find(x => x.id === prev.id);
        if (oi) {
          oi.quantity = prev.quantity;
          oi.total_paise = prev.total_paise;
          oi.is_cancelled = prev.is_cancelled;
          (oi as any).cancelled_reason = prev.cancelled_reason;
        }
      }
      return { success: false, error: "Order must keep at least 1 item. Use Cancel/Void if removing all items." };
    }

    this.recalculateOrderTotals(orderId);
    order.updated_at = new Date().toISOString();
    this.save();
    return { success: true, order, items: activeItems, removedItems, previousSnapshot };
  }

  editPendingOrder(orderId: string, itemsInput: { menuItemId: string; quantity: number }[], notes?: string): { success: boolean; order?: OrderRecord; items?: OrderItemRecord[]; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };
    if (["settled", "delivered", "cancelled", "rejected"].includes(order.status)) {
      return { success: false, error: `Cannot edit ${order.status} order` };
    }
    const now = new Date().toISOString();
    if (Array.isArray(itemsInput) && itemsInput.length > 0) {
      this.data.orderItems = this.data.orderItems.filter(oi => oi.order_id !== orderId);
      for (const inp of itemsInput) {
        const mi = this.findMenuItemById(inp.menuItemId);
        if (!mi) continue;
        const qty = Math.max(1, Math.floor(Number(inp.quantity) || 1));
        const totalItem = mi.price_paise * qty;
        this.data.orderItems.push({
          id: "oi_" + crypto.randomUUID(),
          order_id: orderId,
          menu_item_id: mi.id,
          item_name: mi.name,
          unit_price_paise: mi.price_paise,
          tax_percent: this.getMenuItemEffectiveTaxRate(mi, mi.price_paise),
          quantity: qty,
          total_paise: totalItem,
          created_at: now
        });
      }
      this.recalculateOrderTotals(orderId);
    }
    order.notes = notes !== undefined ? notes : order.notes;
    order.updated_at = now;
    this.save();
    return { success: true, order, items: this.getOrderItems(orderId) };
  }

  // ==========================================
  // EMAIL LOGS & ALARMS
  // ==========================================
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



  createGuestPortalOrder(params: {
    session: any;
    items: { menuItemId: string; quantity: number }[];
    paymentChoice: "room_bill" | "pay_now";
    type?: "food" | "room_items";
    notes?: string;
    activeStay?: any;
    room?: any;
    fraudFlags?: string[];
    publicIp?: string | null;
  }): { order: any; items: any[] } {
    if (!params.items || params.items.length === 0) {
      throw new Error("Order must contain at least one item.");
    }

    const orderType: "food" | "room_items" = params.type === "room_items" ? "room_items" : "food";
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const todayStr = formatIstDateCompact(nowMs);
    const orderNumber = this.nextOrderNumber(todayStr);
    const orderId = "ord_" + crypto.randomUUID();
    const trackingId = "trk_" + crypto.randomUUID();

    let subtotalPaise = 0;
    const orderItemsToInsert: any[] = [];

    if (orderType === "room_items") {
      const catalogue = this.getRoomItemCatalogue();
      for (const itemInput of params.items) {
        const qty = Math.floor(Number(itemInput.quantity));
        if (!qty || qty <= 0) {
          throw new Error("Item quantity must be a positive integer.");
        }
        const roomItem = catalogue.find(i => i.id === itemInput.menuItemId);
        if (!roomItem) {
          throw new Error(`Room item ${itemInput.menuItemId} does not exist.`);
        }
        const unitPrice = roomItem.is_free ? 0 : (roomItem.price_paise || 0);
        const totalItemPaise = unitPrice * qty;
        subtotalPaise += totalItemPaise;
        orderItemsToInsert.push({
          id: "oi_" + crypto.randomUUID(),
          order_id: orderId,
          menu_item_id: roomItem.id,
          item_name: roomItem.name,
          unit_price_paise: unitPrice,
          tax_percent: roomItem.is_free ? 0 : 18,
          quantity: qty,
          total_paise: totalItemPaise,
          created_at: now
        });
      }
    } else {
      for (const itemInput of params.items) {
        const qty = Math.floor(Number(itemInput.quantity));
        if (!qty || qty <= 0) {
          throw new Error("Item quantity must be a positive integer.");
        }
        const menuItem = this.findMenuItemById(itemInput.menuItemId);
        if (!menuItem) {
          throw new Error(`Menu item ${itemInput.menuItemId} does not exist.`);
        }
        if (menuItem.is_sold_out) {
          throw new Error(`Item "${menuItem.name}" is currently sold out.`);
        }
        let unitPrice = menuItem.price_paise;
        let itemName = menuItem.name;
        if ((itemInput as any).variantId) {
          const variant = this.findMenuVariantById((itemInput as any).variantId);
          if (variant && variant.item_id === menuItem.id) {
            unitPrice = variant.price_paise;
            itemName = `${menuItem.name} (${variant.name})`;
          }
        }
        const totalItemPaise = unitPrice * qty;
        subtotalPaise += totalItemPaise;
        orderItemsToInsert.push({
          id: "oi_" + crypto.randomUUID(),
          order_id: orderId,
          menu_item_id: menuItem.id,
          item_name: itemName,
          unit_price_paise: unitPrice,
          tax_percent: menuItem.tax_percent,
          quantity: qty,
          total_paise: totalItemPaise,
          created_at: now
        });
      }
    }

    const taxPaise = orderType === "room_items" ? Math.round(subtotalPaise * 0.18) : Math.round(subtotalPaise * 0.05);
    const totalPaise = subtotalPaise + taxPaise;

    const highValueThreshold = this.getSettingValue("guest_portal_high_value_paise", 300000);
    const retentionHours = this.getSettingValue("guest_portal_unverified_retention_hours", 24);
    const isUnoccupied = !params.activeStay || !params.room || params.room.status !== "occupied";
    const expiresAt = isUnoccupied ? new Date(nowMs + retentionHours * 3600 * 1000).toISOString() : null;

    const paymentStatus = params.paymentChoice === "room_bill" ? "charged_to_room" : "pending";

    const orderRecord: any = {
      id: orderId,
      order_number: orderNumber,
      source: "guest_portal",
      target_type: "room",
      type: orderType,
      room_id: params.room?.id || null,
      stay_id: isUnoccupied ? null : (params.activeStay?.id || null),
      room_number: params.session.room_number_entered,
      guest_name: params.session.entered_name,
      status: "pending_approval",
      approval_status: "pending",
      approved_by: null,
      approved_at: null,
      subtotal_paise: subtotalPaise,
      tax_paise: taxPaise,
      total_paise: totalPaise,
      payment_status: paymentStatus,
      notes: params.notes || null,
      created_by: null,
      created_at: now,
      updated_at: now,
      verification_status: params.session.verification_status,
      typed_name: params.session.entered_name,
      call_confirmed_by: null,
      call_confirmed_by_id: null,
      call_confirmed_at: null,
      guest_session_id: params.session.id,
      tracking_id: trackingId,
      device_hash: params.session.device_hash,
      user_agent: params.session.user_agent,
      payment_choice: params.paymentChoice,
      high_value_flag: totalPaise > highValueThreshold,
      fraud_flags: params.fraudFlags && params.fraudFlags.length > 0 ? params.fraudFlags : [],
      is_unoccupied_room_request: isUnoccupied,
      expires_at: expiresAt,
      public_ip: params.publicIp || null,
      rejection_reason: null
    };

    this.data.orders.push(orderRecord);
    this.data.orderItems.push(...orderItemsToInsert);
    this.addOrderStatusHistory(orderRecord.id, "none", "pending_approval", "guest_create", params.session.entered_name, "guest");
    this.save();
    return { order: orderRecord, items: orderItemsToInsert };
  }

  upsertSetting(key: string, value: string, category: string = "General", userId: string = "usr_system", reason: string = "Updated setting"): SystemSettingRecord {
    const existing = this.data.systemSettings.find(s => s.key === key);
    const now = new Date().toISOString();
    if (existing) {
      const oldVal = existing.value;
      existing.value = value;
      existing.updated_at = now;
      if (!this.data.settingHistory) this.data.settingHistory = [];
      this.data.settingHistory.push({
        id: "sh_" + crypto.randomUUID(),
        key,
        old_value: oldVal,
        new_value: value,
        changed_by: userId, category, changed_by_name: userId, is_revertible: true,
        reason,
        created_at: now
      });
      this.save();
      return existing;
    }
    const created: SystemSettingRecord = {
      id: "set_" + crypto.randomUUID(),
      key,
      value,
      category,
      updated_at: now
    };
    this.data.systemSettings.push(created);
    this.save();
    return created;
  }

  checkRoomAvailabilityDetailed(
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    excludeStayId?: string,
    excludeReservationId?: string,
    options?: {
      checkInTime?: string;
      checkOutTime?: string;
      excludeGroupBookingId?: string;
      excludeBlockId?: string;
    }
  ): { available: boolean; conflicts: any[]; maxAvailableCheckOutDate?: string; reason?: string } {
    const normalizeTime = (t?: string | null): string | undefined => {
      if (!t) return undefined;
      const m = String(t).trim().match(/^(\d{1,2}):(\d{2})/);
      if (!m) return undefined;
      return `${m[1].padStart(2, "0")}:${m[2]}`;
    };
    const extractDatePart = (v?: string | null): string => String(v || "").trim().slice(0, 10);
    const extractTimePart = (v?: string | null): string | undefined => {
      const s = String(v || "").trim();
      const idx = s.indexOf("T");
      if (idx === -1) return undefined;
      return normalizeTime(s.slice(idx + 1, idx + 6));
    };
    const parseIstMs = (dateStr: string, timeStr: string): number =>
      new Date(`${dateStr}T${timeStr}:00+05:30`).getTime();

    const inDate = extractDatePart(checkInDate);
    const outDate = extractDatePart(checkOutDate);
    const reqInTimeExplicit = normalizeTime(options?.checkInTime) || extractTimePart(checkInDate);
    const reqOutTimeExplicit = normalizeTime(options?.checkOutTime) || extractTimePart(checkOutDate);

    if (!inDate || !outDate || outDate < inDate) {
      return { available: false, conflicts: [], reason: "Check-out date must be after check-in date" };
    }
    if (inDate === outDate) {
      if (!reqInTimeExplicit || !reqOutTimeExplicit || reqOutTimeExplicit <= reqInTimeExplicit) {
        return { available: false, conflicts: [], reason: "For same-day booking, check-out time must be after check-in time" };
      }
    }

    const room = this.findRoomById(roomId);
    if (!room) {
      return { available: false, conflicts: [], reason: "Room not found" };
    }

    const stdIn = normalizeTime(this.getSettingValue("standard_checkin_time", "12:00")) || "12:00";
    const stdOut = normalizeTime(this.getSettingValue("standard_checkout_time", "09:30")) || "09:30";
    const hourlySettings = this.getHourlyStaySettings();
    const cleaningBufferMs = (hourlySettings.cleaningBufferMinutes ?? 30) * 60 * 1000;

    const reqInTime = reqInTimeExplicit || (inDate === outDate ? "00:00" : stdIn);
    const reqOutTime = reqOutTimeExplicit || (inDate === outDate ? "23:59" : stdOut);
    const reqStartMs = parseIstMs(inDate, reqInTime);
    const reqEndMs = parseIstMs(outDate, reqOutTime);
    if (isNaN(reqStartMs) || isNaN(reqEndMs) || reqEndMs <= reqStartMs) {
      return { available: false, conflicts: [], reason: "Invalid check-in or check-out date/time" };
    }

    const isCustomReqTime =
      inDate === outDate ||
      (Boolean(reqInTimeExplicit) && reqInTimeExplicit !== stdIn) ||
      (Boolean(reqOutTimeExplicit) && reqOutTimeExplicit !== stdOut);

    const overlaps = (
      oInDate: string,
      oOutDate: string,
      oInTime?: string,
      oOutTime?: string,
      oCustomOrHourly?: boolean,
      oStartIso?: string | null,
      oEndIso?: string | null
    ): boolean => {
      if (!oInDate || !oOutDate || oOutDate < oInDate) return false;
      if (!isCustomReqTime && !oCustomOrHourly && inDate < outDate && oInDate < oOutDate) {
        return inDate < oOutDate && outDate > oInDate;
      }
      const oStartMs = oStartIso ? new Date(oStartIso).getTime() : parseIstMs(oInDate, oInTime || stdIn);
      const baseEndMs = oEndIso ? new Date(oEndIso).getTime() : parseIstMs(oOutDate, oOutTime || stdOut);
      const oEndMs = baseEndMs + (oCustomOrHourly ? cleaningBufferMs : 0);
      if (isNaN(oStartMs) || isNaN(oEndMs)) {
        return inDate <= oOutDate && outDate >= oInDate;
      }
      return reqStartMs < oEndMs && reqEndMs > oStartMs;
    };

    const conflicts: any[] = [];

    // 0. Room Status (maintenance / out_of_order / out_of_service)
    if (["maintenance", "out_of_order", "out_of_service", "blocked"].includes(String(room.status))) {
      conflicts.push({
        type: "room_status",
        id: room.id,
        reason: `Room ${room.room_number} is currently ${String(room.status).replace(/_/g, " ")}`,
        checkInDate: inDate,
        checkOutDate: outDate
      });
    }

    // 1. Reservation Rooms (confirmed, held, checked_in, pending)
    const activeGroupBookingIds = new Set<string>();
    for (const rr of this.data.reservationRooms || []) {
      if (excludeReservationId && rr.reservation_id === excludeReservationId) continue;
      if (rr.room_id !== roomId) continue;
      if (["cancelled", "rejected", "expired", "checked_out", "no_show"].includes(rr.status)) continue;
      const res = this.data.reservations.find(r => r.id === rr.reservation_id);
      if (res && ["cancelled", "rejected", "expired", "checked_out", "no_show"].includes(res.status)) continue;
      const gb = (this.data.groupBookings || []).find(
        (g: any) =>
          g.id === rr.reservation_id ||
          g.reservation_id === rr.reservation_id ||
          (res?.booking_reference && g.group_code === res.booking_reference) ||
          (res as any)?.group_booking_id === g.id
      ) as any;
      if (options?.excludeGroupBookingId && gb && (gb.id === options.excludeGroupBookingId || gb.group_code === options.excludeGroupBookingId)) {
        continue;
      }
      if (gb && ["cancelled", "checked_out"].includes(gb.status)) continue;

      const rrInDate = extractDatePart(rr.check_in_date);
      const rrOutDate = extractDatePart(rr.check_out_date);
      const rrInTime = normalizeTime((rr as any).check_in_time) || extractTimePart(rr.check_in_date);
      const rrOutTime = normalizeTime((rr as any).check_out_time) || extractTimePart(rr.check_out_date);
      const rrIsCustom =
        rrInDate === rrOutDate ||
        (Boolean(rrInTime) && rrInTime !== stdIn) ||
        (Boolean(rrOutTime) && rrOutTime !== stdOut);

      if (overlaps(rrInDate, rrOutDate, rrInTime, rrOutTime, rrIsCustom)) {
        const guest = res ? this.findGuestById(res.guest_id) : undefined;
        const company = gb?.company_id ? (this.data.companies || []).find((c: any) => c.id === gb.company_id) : undefined;
        const holder = company?.name || guest?.full_name || gb?.group_name || "Guest";
        const ref = gb?.group_code || res?.booking_reference || rr.reservation_id.slice(-8);
        if (gb?.id) activeGroupBookingIds.add(gb.id);
        conflicts.push({
          type: gb ? "group" : "reservation",
          id: res?.id || rr.reservation_id,
          groupBookingId: gb?.id,
          ref,
          guestName: holder,
          checkInDate: rrInDate,
          checkOutDate: rrOutDate,
          checkInTime: rrInTime || stdIn,
          checkOutTime: rrOutTime || stdOut,
          reason: `${gb ? "Group" : rr.status === "held" ? "Held" : "Reserved"}: ${holder} (${ref}, ${rrInDate} → ${rrOutDate})`
        });
      }
    }

    // 2. Group Booking Room Lines directly (catches tentative / confirmed / checked_in group lines even without reservationRooms)
    for (const gr of this.data.groupRooms || []) {
      if (gr.room_id !== roomId || ["cancelled", "checked_out"].includes(gr.status)) continue;
      const gb = (this.data.groupBookings || []).find((g: any) => g.id === gr.group_booking_id) as any;
      if (!gb || !["tentative", "confirmed", "partly_checked_in", "checked_in"].includes(gb.status)) continue;
      if (options?.excludeGroupBookingId && (gb.id === options.excludeGroupBookingId || gb.group_code === options.excludeGroupBookingId)) {
        continue;
      }
      if (excludeReservationId && gb.reservation_id === excludeReservationId) continue;
      if (activeGroupBookingIds.has(gb.id)) continue;

      const gIn = extractDatePart(gr.check_in_at || gb.check_in_at);
      const gOut = extractDatePart(gr.check_out_at || gb.check_out_at);
      const gInTime = extractTimePart(gr.check_in_at || gb.check_in_at);
      const gOutTime = extractTimePart(gr.check_out_at || gb.check_out_at);
      const gIsCustom =
        gIn === gOut ||
        (Boolean(gInTime) && gInTime !== stdIn) ||
        (Boolean(gOutTime) && gOutTime !== stdOut);

      if (overlaps(gIn, gOut, gInTime, gOutTime, gIsCustom)) {
        const guest = gb.lead_guest_id ? this.findGuestById(gb.lead_guest_id) : undefined;
        const company = gb.company_id ? (this.data.companies || []).find((c: any) => c.id === gb.company_id) : undefined;
        const holder = company?.name || guest?.full_name || gb.group_name || "Group";
        conflicts.push({
          type: "group",
          id: gb.id,
          groupBookingId: gb.id,
          ref: gb.group_code,
          guestName: holder,
          checkInDate: gIn,
          checkOutDate: gOut,
          checkInTime: gInTime || stdIn,
          checkOutTime: gOutTime || stdOut,
          reason: `Group (${gb.group_code}): ${holder} (${gIn} → ${gOut})`
        });
      }
    }

    // 3. Active Stays (overnight & hourly)
    for (const s of this.data.stays || []) {
      if (excludeStayId && s.id === excludeStayId) continue;
      if (options?.excludeGroupBookingId && (s as any).group_booking_id === options.excludeGroupBookingId) continue;
      if (s.status !== "active") continue;
      if (s.room_id !== roomId && s.room_number !== room.room_number) continue;
      const isHourly = s.stay_type === "hourly";
      const sIn = extractDatePart(s.check_in_date);
      const sOut = extractDatePart(s.check_out_date);
      const sInTime = isHourly ? (this.formatIstClockTime(s.expected_check_in_at) || undefined) : extractTimePart(s.expected_check_in_at);
      const sOutTime = isHourly
        ? (this.formatIstClockTime(s.expected_check_out_at) || undefined)
        : (normalizeTime(s.late_checkout_time) || undefined);
      const sIsCustom = isHourly || sIn === sOut || Boolean(s.late_checkout_time);

      if (overlaps(sIn, sOut, sInTime, sOutTime, sIsCustom, isHourly ? s.expected_check_in_at : null, isHourly ? s.expected_check_out_at : null)) {
        const occ = this.data.stayOccupants.find(o => o.stay_id === s.id && o.role === "lead") || this.data.stayOccupants.find(o => o.stay_id === s.id);
        const guest = occ ? this.findGuestById(occ.guest_id) : undefined;
        const holder = guest?.full_name || "In-house Guest";
        conflicts.push({
          type: "stay",
          id: s.id,
          guestName: holder,
          checkInDate: sIn,
          checkOutDate: sOut,
          reason: isHourly
            ? `Occupied (Hourly ${sInTime || ""}–${sOutTime || ""} on ${sIn})`
            : `Occupied (${holder}, ${sIn} → ${sOut})`
        });
      }
    }

    // 4. Manager & Maintenance Room Blocks
    for (const b of this.data.roomBlocks || []) {
      if (b.room_id !== roomId) continue;
      if (options?.excludeBlockId && b.id === options.excludeBlockId) continue;
      const bIn = extractDatePart((b as any).check_in_date || (b as any).start_date);
      const bOut = extractDatePart((b as any).check_out_date || (b as any).end_date);
      if (!bIn || !bOut) continue;
      const blockOverlaps = bIn === bOut
        ? (bIn >= inDate && (inDate === outDate ? bIn === inDate : bIn < outDate))
        : (bIn < outDate && (inDate === outDate ? bOut > inDate : bOut > inDate));
      if (blockOverlaps) {
        conflicts.push({
          type: "block",
          id: b.id,
          checkInDate: bIn,
          checkOutDate: bOut,
          reason: `Blocked (${b.reason || "Manager block"}, ${bIn} → ${bOut})`
        });
      }
    }

    // 5. Pending online requests when hold setting enabled
    const holdSetting = this.getSetting("hold_pending_requests");
    const holdEnabled = holdSetting && (holdSetting.value === "true" || holdSetting.value === "1");
    if (holdEnabled) {
      const holdHoursSetting = this.getSetting("hold_pending_hours");
      const holdHours = holdHoursSetting ? parseInt(holdHoursSetting.value, 10) || 2 : 2;
      const now = Date.now();
      for (const obr of this.data.onlineBookingRequests || []) {
        if ((obr.status !== "new" && (obr.status as string) !== "pending") || obr.assigned_room_id !== roomId) continue;
        if (excludeReservationId && obr.id === excludeReservationId) continue;
        const createdAt = new Date(obr.created_at).getTime();
        if (now - createdAt >= holdHours * 3600 * 1000) continue;
        const oIn = extractDatePart(obr.check_in_date);
        const oOut = extractDatePart(obr.check_out_date);
        if (overlaps(oIn, oOut)) {
          conflicts.push({
            type: "reservation",
            id: obr.id,
            ref: obr.reference,
            guestName: obr.guest_name,
            checkInDate: oIn,
            checkOutDate: oOut,
            reason: `Held Online Request (${obr.reference}, ${oIn} → ${oOut})`
          });
        }
      }
    }

    let maxAvailableCheckOutDate: string | undefined = undefined;
    if (conflicts.length > 0) {
      const upcoming = conflicts
        .filter(c => c.checkInDate > inDate)
        .sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
      if (upcoming.length > 0) {
        maxAvailableCheckOutDate = upcoming[0].checkInDate;
      }
    }

    return {
      available: conflicts.length === 0,
      conflicts,
      maxAvailableCheckOutDate,
      reason: conflicts[0]?.reason || undefined
    };
  }

  extendStay(stayId: string, newCheckOutDate: string, staffUserId: string, reason?: string, _allowRoomChange?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    if (newCheckOutDate <= stay.check_out_date) throw new Error("New checkout date must be after current checkout date");
    const avail = this.checkRoomAvailabilityDetailed(stay.room_id, stay.check_out_date, newCheckOutDate, stay.id);
    if (!avail.available) throw new Error("Room is not available for the extended dates");
    const oldOut = stay.check_out_date;
    const oldNights = Math.max(1, Math.round((new Date(oldOut).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const newNights = Math.max(1, Math.round((new Date(newCheckOutDate).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const extraNights = Math.max(1, newNights - oldNights);
    const additionalFeePaise = extraNights * (stay.rent_per_night_paise || 0);
    const checkoutTime = stay.late_checkout_time || this.getSettingValue("standard_checkout_time", "09:30");

    stay.check_out_date = newCheckOutDate;
    stay.expected_check_out_at = `${newCheckOutDate}T${checkoutTime}:00+05:30`;
    stay.nights = newNights;
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange: any = {
      id: "stc_" + crypto.randomUUID(),
      stay_id: stayId,
      change_type: "extension",
      type: "extend",
      old_value: oldOut,
      new_value: newCheckOutDate,
      old_check_out_at: oldOut,
      new_check_out_at: stay.expected_check_out_at,
      nights_delta: extraNights,
      fee_paise: additionalFeePaise,
      reason: reason || "Extended stay",
      changed_by: staffUserId,
      created_at: stay.updated_at
    };
    this.data.stayChanges.push(stayChange);
    this.save();
    if (reminderScheduleHook) {
      try { reminderScheduleHook(stayId); } catch (e) { console.error(e); }
    }
    return { stay, additionalFeePaise, stayChange };
  }

  setLateCheckout(stayId: string, newCheckOutTime: string, staffUserId: string, reason?: string, customFeePaise?: number, _managerApproved?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const feePaise = typeof customFeePaise === "number" ? customFeePaise : 0;
    const thresholdPaise = parseInt(this.getSettingValue("late_checkout_manager_threshold_paise", "50000"), 10) || 50000;
    if (feePaise > thresholdPaise && !_managerApproved) {
      throw new Error(`Late check-out fee (₹${feePaise / 100}) exceeds approval threshold (₹${thresholdPaise / 100}). Manager approval required.`);
    }
    const prevExpected = stay.expected_check_out_at;
    const newExpected = `${stay.check_out_date}T${newCheckOutTime}:00+05:30`;
    stay.late_checkout_time = newCheckOutTime;
    stay.late_checkout_fee_paise = feePaise;
    stay.late_checkout_reason = reason || "Late checkout";
    stay.expected_check_out_at = newExpected;
    stay.updated_at = new Date().toISOString();

    if (feePaise > 0) {
      if (!this.data.folioCharges) this.data.folioCharges = [];
      this.data.folioCharges.push({
        id: "fc_" + crypto.randomUUID(),
        stay_id: stay.id,
        description: `Late Check-out Fee (${newCheckOutTime})`,
        category: "Service",
        tax_category: "late_checkout",
        quantity: 1,
        unit_rate_paise: feePaise,
        tax_percent: stay.gst_percent ?? this.getEffectiveTaxRate("room_accommodation", feePaise),
        amount_paise: feePaise,
        total_paise: feePaise,
        created_at: new Date().toISOString()
      });
    }

    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange: any = {
      id: "stc_" + crypto.randomUUID(),
      stay_id: stayId,
      change_type: "late_checkout",
      type: "late_checkout",
      new_value: newCheckOutTime,
      old_check_out_at: prevExpected,
      new_check_out_at: newExpected,
      nights_delta: 0,
      fee_paise: feePaise,
      reason: reason || "Late checkout",
      changed_by: staffUserId,
      manager_override: Boolean(_managerApproved),
      created_at: stay.updated_at
    };
    this.data.stayChanges.push(stayChange);
    this.save();
    if (reminderScheduleHook) {
      try { reminderScheduleHook(stayId); } catch (e) { console.error(e); }
    }
    return { stay, feePaise, stayChange };
  }

  performEarlyCheckout(stayId: string, staffUserId: string, reason?: string, _overridePolicy?: boolean, _managerOverrideReason?: string) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const today = formatIstDateIso();
    const nowIso = new Date().toISOString();
    const oldOut = stay.check_out_date;
    stay.check_out_date = today;
    stay.status = "checked_out";
    stay.actual_check_out_at = nowIso;
    stay.updated_at = nowIso;
    const room = this.findRoomByNumber(stay.room_number);
    if (room && room.status === "occupied") {
      this.transitionRoomToDirty(room.id, {
        changedBy: staffUserId,
        reason: reason || "Early checkout",
        source: "checkout",
        taskType: "checkout"
      });
    }
    const linkedReservationIds = new Set<string>();
    if ((stay as any).reservation_id) linkedReservationIds.add((stay as any).reservation_id);
    for (const rr of this.data.reservationRooms || []) {
      if (rr.room_id === stay.room_id && (!stay.reservation_id || rr.reservation_id === stay.reservation_id) && rr.status === "checked_in") {
        rr.status = "checked_out";
        linkedReservationIds.add(rr.reservation_id);
      }
    }
    for (const resId of linkedReservationIds) {
      const resObj = (this.data.reservations || []).find(r => r.id === resId);
      if (!resObj || resObj.status === "cancelled") continue;
      const nonCancelled = (this.data.reservationRooms || []).filter(rr => rr.reservation_id === resId && rr.status !== "cancelled");
      if (nonCancelled.length === 0 || nonCancelled.every(rr => rr.status === "checked_out")) {
        resObj.status = "checked_out";
        resObj.updated_at = nowIso;
      }
    }
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange: any = {
      id: "stc_" + crypto.randomUUID(),
      stay_id: stayId,
      change_type: "early_checkout",
      type: "early_checkout",
      old_value: oldOut,
      new_value: today,
      old_check_out_at: oldOut,
      new_check_out_at: today,
      nights_delta: -1,
      reason: reason || "Early checkout",
      changed_by: staffUserId,
      created_at: stay.updated_at
    };
    this.data.stayChanges.push(stayChange);
    this.save();
    if (reminderCancelHook) {
      try { reminderCancelHook(stayId, "early_checkout"); } catch (e) { console.error(e); }
    }
    return { stay, refundOrAdjustmentPaise: 0, stayChange };
  }

  getStayChanges(stayId: string) {
    return (this.data.stayChanges || []).filter((c: any) => c.stay_id === stayId);
  }

  getCheckoutReminders(stayId: string) {
    return (this.data.checkoutReminders || []).filter((r: any) => r.stay_id === stayId);
  }


  getExtensionRequestByToken(token: string): { request: any; stay: StayRecord; leadGuestName: string } | null {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    const req = this.data.extensionRequests.find((r: any) => r.token === token);
    if (!req) return null;
    const stay = this.data.stays.find(s => s.id === req.stay_id);
    if (!stay) return null;
    const occ = (this.data.stayOccupants || []).find(o => o.stay_id === stay.id && o.role === "Lead") || (this.data.stayOccupants || []).find(o => o.stay_id === stay.id);
    const guest = occ ? this.data.guests.find(g => g.id === occ.guest_id) : null;
    return { request: req, stay, leadGuestName: guest?.full_name || "Guest" };
  }

  getExtensionRequests(stayId?: string): any[] {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    if (stayId) return this.data.extensionRequests.filter((r: any) => r.stay_id === stayId);
    return [...this.data.extensionRequests];
  }

  decideExtensionRequest(id: string, status: "approved" | "declined", staffUserId: string, reason?: string): any {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    const req = this.data.extensionRequests.find((r: any) => r.id === id);
    if (!req) throw new Error("Extension request not found");
    req.status = status;
    req.decision_reason = reason || null;
    req.decided_by = staffUserId;
    req.decided_at = new Date().toISOString();
    req.updated_at = req.decided_at;
    if (status === "approved") {
      if (req.requested_check_out_date) {
        this.extendStay(req.stay_id, req.requested_check_out_date, staffUserId, reason || "Guest extension approved");
      } else if (req.requested_check_out_time) {
        this.setLateCheckout(req.stay_id, req.requested_check_out_time, staffUserId, reason || "Guest late checkout approved");
      }
    }
    this.save();
    return req;
  }

  // ==========================================
  // WHATSAPP TEMPLATES, LOGS & CONSENT
  // ==========================================
  private normalizeMobile(mobile: string): string {
    const digits = (mobile || "").replace(/\D/g, "");
    return digits.length > 10 && digits.startsWith("91") ? digits.slice(2) : digits;
  }

  ensureWhatsAppDefaults() {
    const now = new Date().toISOString();
    const MODERN_TEMPLATES: WhatsAppTemplateRecord[] = [
      {
        id: "wa_tpl_welcome",
        key: "welcome",
        name: "Welcome Greeting",
        category: "welcome",
        body_en:
          "🙏 Namaste *{{guest_name}}*!\nWelcome to *{{hotel_name}}* 🏨✨\n\n🚪 *Room Number:* {{room_number}}\nYour room is clean and ready for your comfortable stay.\n\nNeed room service or any assistance? Message us here anytime! 😊",
        body_hi:
          "🙏 नमस्ते *{{guest_name}}*!\n*{{hotel_name}}* में आपका हार्दिक स्वागत है 🏨✨\n\n🚪 *कमरा नंबर:* {{room_number}}\nआपका कमरा पूरी तरह तैयार है।\n\nरूम सर्विस या किसी भी सहायता के लिए कृपया यहाँ मैसेज करें! 😊",
        variables: ["guest_name", "hotel_name", "room_number"],
        is_active: true,
        updated_at: now
      },
      {
        id: "wa_tpl_booking",
        key: "booking_confirmation",
        name: "Booking Confirmation",
        category: "booking_confirmation",
        body_en:
          "✅ *Booking Confirmed!*\nHello *{{guest_name}}*, thank you for choosing *{{hotel_name}}* 🌴\n\n📋 *Booking Ref:* {{booking_ref}}\n📅 *Check-in:* {{check_in_date}}\n📅 *Check-out:* {{check_out_date}}\n🏨 *Room:* {{room_type}}\n\nWe look forward to hosting you! ✨",
        body_hi:
          "✅ *बुकिंग कन्फर्म हो गई है!*\nनमस्ते *{{guest_name}}*, *{{hotel_name}}* को चुनने के लिए धन्यवाद 🌴\n\n📋 *बुकिंग नंबर:* {{booking_ref}}\n📅 *चेक-इन:* {{check_in_date}}\n📅 *चेक-आउट:* {{check_out_date}}\n🏨 *कमरा:* {{room_type}}\n\nहम आपकी मेज़बानी के लिए उत्सुक हैं! ✨",
        variables: ["guest_name", "hotel_name", "booking_ref", "check_in_date", "check_out_date", "room_type"],
        is_active: true,
        updated_at: now
      },
      {
        id: "wa_tpl_invoice",
        key: "invoice",
        name: "GST Invoice Delivery",
        category: "invoice",
        body_en:
          "🧾 *Official Invoice — {{hotel_name}}*\nThank you for staying with us, *{{guest_name}}*! 🙏\n\n📄 *Invoice No:* {{invoice_number}}\n💰 *Total Amount:* ₹{{amount}}\n🔗 *View / Verify Invoice:*\n{{invoice_link}}\n\nWe hope to welcome you again soon! ✨",
        body_hi:
          "🧾 *आधिकारिक इनवॉइस — {{hotel_name}}*\nहमारे साथ ठहरने के लिए धन्यवाद, *{{guest_name}}*! 🙏\n\n📄 *इनवॉइस नंबर:* {{invoice_number}}\n💰 *कुल राशि:* ₹{{amount}}\n🔗 *इनवॉइस देखें:*\n{{invoice_link}}\n\nफिर से आपकी सेवा का अवसर अवश्य दें! ✨",
        variables: ["hotel_name", "guest_name", "invoice_number", "amount", "invoice_link"],
        is_active: true,
        updated_at: now
      },
      {
        id: "wa_tpl_checkout",
        key: "checkout_thanks",
        name: "Checkout Thanks & Feedback",
        category: "checkout_thanks",
        body_en:
          "🌊 *Thank You for Staying With Us!*\nSafe travels, *{{guest_name}}*! 🙏✨\n\nWe loved hosting you in *Room {{room_number}}* at *{{hotel_name}}*.\n\n⭐ Enjoyed your stay? Please share a quick review on Google:\n{{review_link}}\n\nHope to see you again soon! 💙",
        body_hi:
          "🌊 *हमारे साथ ठहरने के लिए धन्यवाद!*\nशुभ यात्रा, *{{guest_name}}*! 🙏✨\n\n*{{hotel_name}}* के *कमरा {{room_number}}* में आपकी मेज़बानी करना हमारे लिए खुशी की बात थी।\n\n⭐ यदि आपको हमारी सेवा पसंद आई, तो कृपया Google पर अपना अनुभव साझा करें:\n{{review_link}}\n\nजल्द फिर मिलने की उम्मीद है! 💙",
        variables: ["guest_name", "hotel_name", "room_number", "review_link"],
        is_active: true,
        updated_at: now
      }
    ];

    if (!this.data.whatsappTemplates || this.data.whatsappTemplates.length === 0) {
      this.data.whatsappTemplates = MODERN_TEMPLATES;
    } else {
      let upgraded = false;
      const legacySignatures: Record<string, string[]> = {
        welcome: ["Need anything during your stay? Just reply here or call reception."],
        booking_confirmation: ["Ref: {{booking_ref}} | Check-in: {{check_in_date}}"],
        invoice: ["Your GST Tax Invoice #{{invoice_number}} for Rs. {{amount}} is ready."],
        checkout_thanks: ["Please share your feedback!", "Please share your Google review: {{review_link}}"]
      };
      const modernMarkers: Record<string, string> = {
        welcome: "🏨",
        booking_confirmation: "✅",
        invoice: "🧾",
        checkout_thanks: "🌊"
      };
      for (const def of MODERN_TEMPLATES) {
        const existing = this.data.whatsappTemplates.find(t => t.key === def.key);
        const sigs = legacySignatures[def.key] || [];
        const marker = modernMarkers[def.key];
        if (existing && marker && !existing.body_en.includes(marker) && sigs.some(s => existing.body_en.includes(s))) {
          existing.body_en = def.body_en;
          existing.body_hi = def.body_hi;
          existing.variables = [...def.variables];
          existing.updated_at = now;
          upgraded = true;
        }
      }
      if (upgraded) this.save();
    }
    if (!this.data.whatsappLogs) {
      this.data.whatsappLogs = [];
    }
    if (!this.data.whatsappConsents) {
      this.data.whatsappConsents = [];
    }
    // Sync any existing guests with mobile numbers that aren't yet in whatsappConsents
    const existingMobiles = new Set(this.data.whatsappConsents.map(c => this.normalizeMobile(c.mobile)));
    let added = false;
    for (const g of this.data.guests || []) {
      const mobile = g.mobile || (g as any).phone;
      if (mobile) {
        const norm = this.normalizeMobile(mobile);
        if (norm && !existingMobiles.has(norm)) {
          existingMobiles.add(norm);
          this.data.whatsappConsents.push({
            id: "wa_con_" + crypto.randomUUID(),
            mobile,
            guest_name: g.full_name || "Guest",
            guest_id: g.id,
            opted_in: true,
            source: "checkin",
            updated_at: now
          });
          added = true;
        }
      }
    }
    if (added) this.save();
    // Also sync online booking guests that aren't yet in whatsappConsents
    let addedOnline = false;
    for (const obr of this.data.onlineBookingRequests || []) {
      if (obr.guest_mobile) {
        const norm = this.normalizeMobile(obr.guest_mobile);
        if (norm && !existingMobiles.has(norm)) {
          existingMobiles.add(norm);
          this.data.whatsappConsents.push({
            id: "wa_con_" + crypto.randomUUID(),
            mobile: obr.guest_mobile,
            guest_name: obr.guest_name || "Guest",
            opted_in: true,
            source: "manual",
            updated_at: now
          });
          addedOnline = true;
        }
      }
    }
    if (addedOnline) this.save();
  }

  getWhatsAppTemplates(): WhatsAppTemplateRecord[] {
    this.ensureWhatsAppDefaults();
    return [...(this.data.whatsappTemplates || [])];
  }

  getWhatsAppTemplateByIdOrKey(idOrKey: string): WhatsAppTemplateRecord | undefined {
    this.ensureWhatsAppDefaults();
    return (this.data.whatsappTemplates || []).find(t => t.id === idOrKey || t.key === idOrKey);
  }

  updateWhatsAppTemplate(
    idOrKey: string,
    updates: Partial<Pick<WhatsAppTemplateRecord, "name" | "body_en" | "body_hi" | "is_active">>
  ): WhatsAppTemplateRecord | null {
    this.ensureWhatsAppDefaults();
    const tpl = (this.data.whatsappTemplates || []).find(t => t.id === idOrKey || t.key === idOrKey);
    if (!tpl) return null;
    if (updates.name !== undefined) tpl.name = updates.name;
    if (updates.body_en !== undefined) tpl.body_en = updates.body_en;
    if (updates.body_hi !== undefined) tpl.body_hi = updates.body_hi;
    if (updates.is_active !== undefined) tpl.is_active = updates.is_active;
    tpl.updated_at = new Date().toISOString();
    this.save();
    return tpl;
  }

  getWhatsAppLogs(limit = 100): WhatsAppMessageLogRecord[] {
    this.ensureWhatsAppDefaults();
    return [...(this.data.whatsappLogs || [])].reverse().slice(0, limit);
  }

  insertWhatsAppLog(record: Omit<WhatsAppMessageLogRecord, "id" | "created_at">): WhatsAppMessageLogRecord {
    this.ensureWhatsAppDefaults();
    const entry: WhatsAppMessageLogRecord = {
      id: "wa_log_" + crypto.randomUUID(),
      ...record,
      created_at: new Date().toISOString()
    };
    this.data.whatsappLogs!.push(entry);
    this.save();
    return entry;
  }

  getWhatsAppConsents(): WhatsAppConsentRecord[] {
    this.ensureWhatsAppDefaults();
    return [...(this.data.whatsappConsents || [])];
  }

  getWhatsAppConsentByMobile(mobile: string): WhatsAppConsentRecord | undefined {
    this.ensureWhatsAppDefaults();
    const norm = this.normalizeMobile(mobile);
    return (this.data.whatsappConsents || []).find(c => this.normalizeMobile(c.mobile) === norm);
  }

  upsertWhatsAppConsent(
    mobile: string,
    guestName: string,
    optedIn: boolean,
    source: WhatsAppConsentRecord["source"],
    updatedBy?: string,
    guestId?: string
  ): WhatsAppConsentRecord {
    this.ensureWhatsAppDefaults();
    const norm = this.normalizeMobile(mobile);
    const now = new Date().toISOString();
    let rec = (this.data.whatsappConsents || []).find(c => this.normalizeMobile(c.mobile) === norm);
    if (rec) {
      rec.opted_in = optedIn;
      rec.source = source;
      if (guestName) rec.guest_name = guestName;
      if (guestId) rec.guest_id = guestId;
      if (updatedBy) rec.updated_by = updatedBy;
      rec.updated_at = now;
    } else {
      rec = {
        id: "wa_con_" + crypto.randomUUID(),
        mobile,
        guest_name: guestName || "Guest",
        guest_id: guestId,
        opted_in: optedIn,
        source,
        updated_by: updatedBy,
        updated_at: now
      };
      this.data.whatsappConsents!.push(rec);
    }
    this.save();
    return rec;
  }

  getWhatsAppUpcomingAndRecentBookings(limit = 60) {
    this.ensureWhatsAppDefaults();
    const rooms = this.getRooms();
    const roomTypes = this.getRoomTypes();
    const guests = this.getGuests();
    const reservationRooms = this.getReservationRooms();
    const groupResIds = new Set(
      (this.data.groupBookings || []).map((g: any) => g.reservation_id).filter(Boolean)
    );

    const results: Array<{
      id: string;
      kind: "reservation" | "online" | "group";
      label: string;
      guestName: string;
      guestMobile: string;
      status: string;
      bookingRef: string;
      checkInDate: string;
      checkOutDate: string;
      roomNumber: string;
      roomType: string;
      sortKey: string;
    }> = [];

    for (const r of this.getReservations()) {
      if (["cancelled", "rejected", "expired"].includes(String(r.status || ""))) continue;
      if (groupResIds.has(r.id) || (r as any).group_booking_id || String(r.booking_reference || "").startsWith("GRP-")) continue;
      const guest = guests.find(g => g.id === r.guest_id);
      const rRooms = reservationRooms.filter(rr => rr.reservation_id === r.id && rr.status !== "cancelled");
      const firstRR = rRooms[0];
      const roomNums = rRooms
        .map(rr => rooms.find(rm => rm.id === rr.room_id)?.room_number)
        .filter(Boolean) as string[];
      const roomTypeNames = [
        ...new Set(
          rRooms
            .map(rr => {
              const rm = rooms.find(x => x.id === rr.room_id);
              return rm ? roomTypes.find(rt => rt.id === rm.room_type_id)?.name : undefined;
            })
            .filter(Boolean)
        )
      ] as string[];
      const roomNumber = roomNums.join(", ");
      const typeLabel = roomTypeNames.join(", ") || "Room";
      const roomType = roomNumber ? `Room ${roomNumber} (${typeLabel})` : typeLabel;
      const bookingRef = r.booking_reference || r.id.slice(-8);
      const checkInDate = firstRR?.check_in_date || "";
      const checkOutDate = firstRR?.check_out_date || "";
      const guestName = guest?.full_name || "Guest";
      results.push({
        id: r.id,
        kind: "reservation",
        label: `${guestName} · ${roomNumber ? `Rm ${roomNumber}` : typeLabel} · ${checkInDate || bookingRef} [${String(r.status).replace(/_/g, " ")}]`,
        guestName,
        guestMobile: guest?.mobile || "",
        status: r.status,
        bookingRef,
        checkInDate,
        checkOutDate,
        roomNumber,
        roomType,
        sortKey: String(r.updated_at || r.created_at || "")
      });
    }

    for (const obr of this.data.onlineBookingRequests || []) {
      if (["cancelled", "rejected", "expired"].includes(String(obr.status || "")) || obr.assigned_reservation_id) continue;
      const rm = obr.assigned_room_id ? rooms.find(r => r.id === obr.assigned_room_id) : undefined;
      const rt = roomTypes.find(t => t.id === obr.requested_room_type_id);
      const roomNumber = rm?.room_number || "";
      const typeLabel = rt?.name || "Room";
      const roomType = roomNumber ? `Room ${roomNumber} (${typeLabel})` : typeLabel;
      results.push({
        id: obr.id,
        kind: "online",
        label: `${obr.guest_name} · ${obr.reference} · ${obr.check_in_date} [online ${String(obr.status).replace(/_/g, " ")}]`,
        guestName: obr.guest_name,
        guestMobile: obr.guest_mobile || "",
        status: obr.status,
        bookingRef: obr.reference,
        checkInDate: obr.check_in_date,
        checkOutDate: obr.check_out_date,
        roomNumber,
        roomType,
        sortKey: String(obr.updated_at || obr.created_at || "")
      });
    }

    for (const g of (this.data.groupBookings || []) as any[]) {
      if (String(g.status || "") === "cancelled") continue;
      const lead = guests.find(x => x.id === g.lead_guest_id);
      const gRooms = (this.data.groupRooms || [])
        .filter((gr: any) => gr.group_booking_id === g.id && gr.status !== "cancelled")
        .map((gr: any) => String(gr.room_number || "").trim())
        .filter(Boolean);
      const roomNumber = gRooms.join(", ");
      const roomType = roomNumber ? `Rooms ${roomNumber} (${gRooms.length} Room(s))` : `Group ${g.group_code}`;
      const checkInDate = g.check_in_at ? String(g.check_in_at).slice(0, 10) : "";
      const checkOutDate = g.check_out_at ? String(g.check_out_at).slice(0, 10) : "";
      const guestName = lead?.full_name || g.group_name || "Group";
      results.push({
        id: g.id,
        kind: "group",
        label: `${guestName} · ${g.group_code} · ${checkInDate} [${String(g.status).replace(/_/g, " ")}]`,
        guestName,
        guestMobile: lead?.mobile || "",
        status: g.status,
        bookingRef: g.group_code,
        checkInDate,
        checkOutDate,
        roomNumber,
        roomType,
        sortKey: String(g.updated_at || g.created_at || "")
      });
    }

    const statusPriority = (s: string) => {
      if (["confirmed", "pending", "pending_confirmation", "held", "tentative"].includes(s)) return 0;
      if (["checked_in", "partly_checked_in", "active"].includes(s)) return 1;
      return 2;
    };

    return results
      .sort((a, b) => statusPriority(a.status) - statusPriority(b.status) || b.sortKey.localeCompare(a.sortKey))
      .slice(0, limit);
  }

  getWhatsAppGuestAutofill(
    mobile: string,
    baseOrigin = "",
    opts?: { templateKey?: string; reservationId?: string }
  ) {
    this.ensureWhatsAppDefaults();
    const rawDigits = String(mobile || "").replace(/\D/g, "");
    const targetLast10 = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;
    const hotelName = String(this.getSettingValue("hotel_name", "Coastal View Hotel") || "Coastal View Hotel");
    const reviewLink = String(this.getSettingValue("google_review_url", DEFAULT_GOOGLE_REVIEW_URL) || DEFAULT_GOOGLE_REVIEW_URL);

    if (targetLast10.length < 10 && !opts?.reservationId) {
      return {
        found: false,
        guestName: "",
        guestId: undefined as string | undefined,
        suggestedTemplate: "welcome" as const,
        summary: "",
        placeholders: {
          hotel_name: hotelName,
          room_number: "",
          booking_ref: "",
          check_in_date: "",
          check_out_date: "",
          room_type: "",
          invoice_number: "",
          amount: "",
          invoice_link: "",
          review_link: reviewLink
        }
      };
    }

    const matchesMobile = (val?: string | null) => {
      if (targetLast10.length < 10) return false;
      const d = String(val || "").replace(/\D/g, "");
      return d.length >= 10 && d.slice(-10) === targetLast10;
    };

    const rooms = this.getRooms();
    const roomTypes = this.getRoomTypes();
    let matchingGuests = (this.data.guests || []).filter(g => matchesMobile(g.mobile || (g as any).phone));
    const explicitId = opts?.reservationId ? String(opts.reservationId).trim() : "";

    const explicitRes = explicitId
      ? (this.data.reservations || []).find(r => r.id === explicitId || r.booking_reference === explicitId)
      : undefined;
    const explicitOnline = explicitId
      ? (this.data.onlineBookingRequests || []).find(o => o.id === explicitId || o.reference === explicitId)
      : undefined;
    const explicitGroup: any = explicitId
      ? (this.data.groupBookings || []).find((g: any) => g.id === explicitId || g.group_code === explicitId)
      : undefined;

    if (explicitRes) {
      const eg = this.findGuestById(explicitRes.guest_id);
      if (eg && !matchingGuests.some(x => x.id === eg.id)) matchingGuests = [...matchingGuests, eg];
    }
    if (explicitGroup?.lead_guest_id) {
      const eg = this.findGuestById(explicitGroup.lead_guest_id);
      if (eg && !matchingGuests.some(x => x.id === eg.id)) matchingGuests = [...matchingGuests, eg];
    }

    const guestIds = new Set(matchingGuests.map(g => g.id));

    const resStatusRank = (s: string) =>
      ["confirmed", "pending", "pending_confirmation", "held"].includes(s)
        ? 0
        : s === "checked_in"
          ? 1
          : 2;

    const matchingReservations = explicitRes
      ? [explicitRes]
      : (this.data.reservations || [])
        .filter(r => guestIds.has(r.guest_id) && !["cancelled", "rejected", "expired"].includes(String(r.status || "")))
        .sort(
          (a, b) =>
            resStatusRank(String(a.status || "")) - resStatusRank(String(b.status || "")) ||
            String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || ""))
        );
    const resIds = new Set(matchingReservations.map(r => r.id));

    const matchingOnlineBookings = explicitOnline
      ? [explicitOnline]
      : (this.data.onlineBookingRequests || [])
        .filter(o => matchesMobile(o.guest_mobile) && !["cancelled", "rejected", "expired"].includes(String(o.status || "")))
        .sort((a, b) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")));

    const matchingGroups = explicitGroup
      ? [explicitGroup]
      : (this.data.groupBookings || [])
        .filter((g: any) => guestIds.has(g.lead_guest_id) && String(g.status || "") !== "cancelled")
        .sort((a: any, b: any) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")));
    const groupIds = new Set(matchingGroups.map((g: any) => g.id));

    const occupantStayIds = new Set(
      (this.data.stayOccupants || []).filter(o => guestIds.has(o.guest_id)).map(o => o.stay_id)
    );
    const matchingStays = (this.data.stays || [])
      .filter(
        s =>
          occupantStayIds.has(s.id) ||
          ((s as any).reservation_id && resIds.has((s as any).reservation_id)) ||
          ((s as any).group_booking_id && groupIds.has((s as any).group_booking_id))
      )
      .sort((a, b) =>
        String(b.actual_check_out_at || b.updated_at || b.created_at || "").localeCompare(
          String(a.actual_check_out_at || a.updated_at || a.created_at || "")
        )
      );

    const stayIds = new Set(matchingStays.map(s => s.id));
    const matchingInvoices = (this.data.invoices || [])
      .filter(
        inv =>
          !["voided", "cancelled"].includes(String((inv as any).status || "")) &&
          (matchesMobile(inv.customer_mobile) ||
            stayIds.has(inv.stay_id) ||
            (inv.group_booking_id && groupIds.has(inv.group_booking_id)))
      )
      .sort((a, b) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")));

    const bestGuest = matchingGuests[matchingGuests.length - 1];
    const bestStay = matchingStays[0];
    const bestRes = matchingReservations[0];
    const bestOnline = matchingOnlineBookings[0];
    const bestGroup: any = matchingGroups[0];
    const bestInvRaw: any =
      matchingInvoices[0] ||
      (this.data.checkoutInvoices || [])
        .filter(
          c =>
            matchesMobile(c.customer_mobile) ||
            (c.stay_id && stayIds.has(c.stay_id)) ||
            (c.group_booking_id && groupIds.has(c.group_booking_id))
        )
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0];
    const consent = targetLast10.length >= 10 ? this.getWhatsAppConsentByMobile(targetLast10) : undefined;

    const resRooms = bestRes
      ? (this.data.reservationRooms || []).filter(rr => rr.reservation_id === bestRes.id && rr.status !== "cancelled")
      : [];
    const firstResRoom = resRooms[0];
    const resRoomNums = resRooms
      .map(rr => rooms.find(r => r.id === rr.room_id)?.room_number)
      .filter(Boolean) as string[];
    const resRoomTypeNames = [
      ...new Set(
        resRooms
          .map(rr => {
            const rm = rooms.find(r => r.id === rr.room_id);
            return rm ? roomTypes.find(rt => rt.id === rm.room_type_id)?.name : undefined;
          })
          .filter(Boolean)
      )
    ] as string[];

    const onlineAssignedRoom = bestOnline?.assigned_room_id
      ? rooms.find(r => r.id === bestOnline.assigned_room_id)
      : undefined;
    const onlineReqType = bestOnline?.requested_room_type_id
      ? roomTypes.find(rt => rt.id === bestOnline.requested_room_type_id)
      : undefined;

    const groupRoomLines = bestGroup
      ? (this.data.groupRooms || []).filter((gr: any) => gr.group_booking_id === bestGroup.id && gr.status !== "cancelled")
      : [];
    const groupRoomNumbers = groupRoomLines
      .map((gr: any) => String(gr.room_number || "").trim())
      .filter(Boolean);

    const stayRoomObj = bestStay
      ? rooms.find(r => r.id === bestStay.room_id || r.room_number === bestStay.room_number)
      : undefined;
    const stayRoomTypeObj = stayRoomObj ? roomTypes.find(rt => rt.id === stayRoomObj.room_type_id) : undefined;

    // Resolve Reservation/Booking fields vs Stay fields cleanly according to template context
    const resRoomNumber =
      (resRoomNums.length > 0 ? resRoomNums.join(", ") : "") ||
      onlineAssignedRoom?.room_number ||
      (groupRoomNumbers.length > 0 ? groupRoomNumbers.join(", ") : "");
    const resRoomTypeOnly =
      resRoomTypeNames.join(", ") ||
      onlineReqType?.name ||
      (groupRoomNumbers.length > 0 ? `${groupRoomNumbers.length} Room(s)` : "");
    const resRoomType = resRoomNumber
      ? resRoomTypeOnly
        ? `Room ${resRoomNumber} (${resRoomTypeOnly})`
        : `Room ${resRoomNumber}`
      : resRoomTypeOnly;
    const resCheckInDate =
      firstResRoom?.check_in_date ||
      bestOnline?.check_in_date ||
      (bestGroup?.check_in_at ? String(bestGroup.check_in_at).slice(0, 10) : "") ||
      "";
    const resCheckOutDate =
      firstResRoom?.check_out_date ||
      bestOnline?.check_out_date ||
      (bestGroup?.check_out_at ? String(bestGroup.check_out_at).slice(0, 10) : "") ||
      "";
    const bookingRef =
      bestGroup?.group_code ||
      bestRes?.booking_reference ||
      bestOnline?.reference ||
      (bestRes ? bestRes.id.slice(-8) : "");

    const stayRoomNumber = bestStay?.room_number || "";
    const stayRoomType = stayRoomNumber
      ? stayRoomTypeObj?.name
        ? `Room ${stayRoomNumber} (${stayRoomTypeObj.name})`
        : `Room ${stayRoomNumber}`
      : stayRoomTypeObj?.name || "";

    const preferReservation = opts?.templateKey === "booking_confirmation" || !bestStay;

    const roomNumber = preferReservation
      ? resRoomNumber || stayRoomNumber || ""
      : stayRoomNumber || resRoomNumber || "";
    const roomType = preferReservation
      ? resRoomType || stayRoomType || ""
      : stayRoomType || resRoomType || "";
    const checkInDate = preferReservation
      ? resCheckInDate || bestStay?.check_in_date || bestInvRaw?.check_in_date || ""
      : bestStay?.check_in_date || resCheckInDate || bestInvRaw?.check_in_date || "";
    const checkOutDate = preferReservation
      ? resCheckOutDate || bestStay?.check_out_date || bestInvRaw?.check_out_date || ""
      : bestStay?.check_out_date || resCheckOutDate || bestInvRaw?.check_out_date || "";

    const cleanOrigin = baseOrigin ? baseOrigin.replace(/\/$/, "") : "";
    const hasIssuedInvoice = Boolean(bestInvRaw?.invoice_number);
    let invoiceNumber = bestInvRaw?.invoice_number || "";
    let totalPaise = 0;

    if (bestInvRaw) {
      const invSub = Number(bestInvRaw.subtotal_paise ?? bestInvRaw.subtotalPaise ?? 0);
      const invTax =
        Number(bestInvRaw.cgst_paise ?? bestInvRaw.cgstPaise ?? 0) +
        Number(bestInvRaw.sgst_paise ?? bestInvRaw.sgstPaise ?? 0) +
        Number(bestInvRaw.igst_paise ?? bestInvRaw.igstPaise ?? 0);
      const invGrand =
        invSub +
        invTax +
        Number(bestInvRaw.guest_charges_paise ?? bestInvRaw.guestChargesPaise ?? 0) +
        Number(bestInvRaw.cancellation_charges_paise ?? bestInvRaw.cancellationChargesPaise ?? 0) +
        Number(bestInvRaw.round_off_paise ?? bestInvRaw.roundOffPaise ?? 0);
      const invReceipt = Number(bestInvRaw.total_receipt_paise ?? bestInvRaw.total_paise ?? 0);
      totalPaise = invReceipt > 0 ? invReceipt : invGrand;
    } else if (bestStay?.status === "active") {
      const folio = this.getFolioForRoom(bestStay.room_number);
      if (folio) {
        totalPaise = Number(folio.subtotalPaise || 0) + Number(folio.totalGstPaise || 0);
      }
      if (bookingRef || bestStay.room_number) {
        invoiceNumber = `PROFORMA-${bookingRef || bestStay.room_number}`;
      }
    } else if (bestGroup) {
      let groupEstPaise = 0;
      const gIsNoGst = isWithoutGstInvoice(bestGroup);
      for (const gr of groupRoomLines) {
        const gIn = String(gr.check_in_at || bestGroup.check_in_at || "").slice(0, 10);
        const gOut = String(gr.check_out_at || bestGroup.check_out_at || "").slice(0, 10);
        const gNights =
          Number(gr.nights) ||
          (gIn && gOut ? Math.max(1, Math.round((new Date(gOut).getTime() - new Date(gIn).getTime()) / 86400000)) : 1);
        const rate = Number(gr.negotiated_rate_paise ?? gr.standard_rate_paise ?? 0);
        const lineBase = rate * gNights;
        const gstPct = gIsNoGst ? 0 : this.getEffectiveTaxRate("room_accommodation", rate);
        groupEstPaise += lineBase + Math.round((lineBase * gstPct) / 100);
      }
      totalPaise = groupEstPaise;
      invoiceNumber = `PROFORMA-${bestGroup.group_code}`;
    } else if (bestOnline) {
      totalPaise = Number(bestOnline.quoted_total_paise || 0);
      invoiceNumber = `PROFORMA-${bestOnline.reference}`;
    } else if (bestRes && resRooms.length > 0) {
      let resEstPaise = 0;
      for (const rr of resRooms) {
        const n = rr.check_in_date && rr.check_out_date
          ? Math.max(1, Math.round((new Date(rr.check_out_date).getTime() - new Date(rr.check_in_date).getTime()) / 86400000))
          : 1;
        const base = Number(rr.rate_per_night_paise || 0) * n;
        const pct = Number(rr.gst_rate_percent ?? 0);
        resEstPaise += base + Math.round((base * pct) / 100);
      }
      totalPaise = resEstPaise;
      invoiceNumber = `PROFORMA-${bookingRef}`;
    }

    const amount = invoiceNumber
      ? (totalPaise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : "";
    const shareToken = invoiceNumber ? signInvoiceShareToken(invoiceNumber) : "";
    const invoiceLink = invoiceNumber
      ? `${cleanOrigin}/verify-invoice/${encodeURIComponent(invoiceNumber)}?t=${encodeURIComponent(shareToken)}`
      : "";

    const guestName =
      bestGuest?.full_name ||
      bestOnline?.guest_name ||
      bestInvRaw?.customer_name ||
      bestInvRaw?.guest_name ||
      consent?.guest_name ||
      "";
    const suggestedTemplate: "welcome" | "booking_confirmation" | "invoice" | "checkout_thanks" =
      bestStay?.status === "checked_out" || (hasIssuedInvoice && !bestStay && !bestRes && !bestOnline)
        ? "checkout_thanks"
        : bestStay?.status === "active"
          ? "welcome"
          : bestRes || bestOnline || bestGroup
            ? "booking_confirmation"
            : "welcome";

    const summaryParts: string[] = [];
    if (opts?.templateKey === "invoice") {
      summaryParts.push(hasIssuedInvoice ? `Issued Invoice ${invoiceNumber}` : `Proforma Estimate ${invoiceNumber}`);
    } else if (preferReservation && (bestRes || bestOnline || bestGroup)) {
      if (bestGroup) summaryParts.push(`Group ${bestGroup.group_code} (${String(bestGroup.status || "").replace(/_/g, " ")})`);
      else if (bestRes) summaryParts.push(`Reservation (${String(bestRes.status).replace(/_/g, " ")})`);
      else if (bestOnline) summaryParts.push(`Online Booking (${String(bestOnline.status).replace(/_/g, " ")})`);
    } else if (bestStay?.status === "checked_out") {
      summaryParts.push("Checked Out");
    } else if (bestStay?.status === "active") {
      summaryParts.push("Currently Checked In");
    } else if (bestGroup) {
      summaryParts.push(`Group ${bestGroup.group_code}`);
    } else if (bestRes) {
      summaryParts.push(`Reservation (${String(bestRes.status).replace(/_/g, " ")})`);
    } else if (bestOnline) {
      summaryParts.push(`Online Booking (${String(bestOnline.status).replace(/_/g, " ")})`);
    }

    if (bookingRef && preferReservation && !bestGroup) summaryParts.push(`Ref ${bookingRef}`);
    if (roomNumber) summaryParts.push(`Room ${roomNumber}`);
    if (opts?.templateKey === "invoice" && amount) summaryParts.push(`₹${amount}`);
    else if (!preferReservation && hasIssuedInvoice) summaryParts.push(`Inv ${invoiceNumber}`);
    else if (checkInDate && checkOutDate) summaryParts.push(`${checkInDate} → ${checkOutDate}`);

    return {
      found: Boolean(bestGuest || bestStay || bestRes || bestOnline || bestGroup || bestInvRaw),
      hasIssuedInvoice,
      matchedGroupId: !hasIssuedInvoice && bestGroup ? String(bestGroup.id) : undefined,
      guestName,
      guestMobile: bestGuest?.mobile || bestOnline?.guest_mobile || bestInvRaw?.customer_mobile || "",
      guestId: bestGuest?.id,
      suggestedTemplate,
      summary: summaryParts.join(" · "),
      placeholders: {
        hotel_name: hotelName,
        room_number: roomNumber,
        booking_ref: bookingRef,
        check_in_date: checkInDate,
        check_out_date: checkOutDate,
        room_type: roomType,
        invoice_number: invoiceNumber,
        amount,
        invoice_link: invoiceLink,
        review_link: reviewLink
      }
    };
  }

  // ==========================================
  // FLOORS MANAGEMENT
  // ==========================================
  ensureFloorsDefaults() {
    if (!this.data.floors) this.data.floors = [];
    const now = new Date().toISOString();
    let changed = false;

    const defaults = [
      { floor_number: 1, name: "First Floor", description: "Rooms 101 to 107" },
      { floor_number: 2, name: "Second Floor", description: "Rooms 201 to 209" }
    ];

    for (const def of defaults) {
      if (!this.data.floors.some(f => f.floor_number === def.floor_number)) {
        this.data.floors.push({
          id: `floor_${def.floor_number}`,
          floor_number: def.floor_number,
          name: def.name,
          description: def.description,
          is_active: true,
          created_at: now,
          updated_at: now
        });
        changed = true;
      }
    }

    // Ensure any floor numbers present on rooms also have a FloorRecord
    for (const r of this.data.rooms || []) {
      if (!this.data.floors.some(f => f.floor_number === r.floor)) {
        this.data.floors.push({
          id: `floor_${r.floor}`,
          floor_number: r.floor,
          name: `Floor ${r.floor}`,
          description: "",
          is_active: true,
          created_at: now,
          updated_at: now
        });
        changed = true;
      }
    }

    if (changed) this.save();
  }

  getFloors(): FloorRecord[] {
    this.ensureFloorsDefaults();
    return [...(this.data.floors || [])].sort((a, b) => a.floor_number - b.floor_number);
  }

  findFloorByIdOrNumber(idOrNumber: string | number): FloorRecord | undefined {
    this.ensureFloorsDefaults();
    const num = Number(idOrNumber);
    return (this.data.floors || []).find(
      f => f.id === String(idOrNumber) || (!Number.isNaN(num) && f.floor_number === num)
    );
  }

  createFloor(input: { floor_number: number; name: string; description?: string }): FloorRecord {
    this.ensureFloorsDefaults();
    const floorNum = Math.round(Number(input.floor_number));
    if (this.data.floors!.some(f => f.floor_number === floorNum)) {
      throw new Error(`Floor ${floorNum} already exists.`);
    }
    const now = new Date().toISOString();
    const floor: FloorRecord = {
      id: "floor_" + crypto.randomUUID(),
      floor_number: floorNum,
      name: input.name.trim(),
      description: input.description?.trim() || "",
      is_active: true,
      created_at: now,
      updated_at: now
    };
    this.data.floors!.push(floor);
    this.save();
    return floor;
  }

  updateFloor(
    idOrNumber: string,
    updates: Partial<{ name: string; description: string; is_active: boolean }>
  ): FloorRecord | null {
    const floor = this.findFloorByIdOrNumber(idOrNumber);
    if (!floor) return null;
    if (updates.name !== undefined) floor.name = updates.name.trim();
    if (updates.description !== undefined) floor.description = updates.description.trim();
    if (updates.is_active !== undefined) floor.is_active = updates.is_active;
    floor.updated_at = new Date().toISOString();
    this.save();
    return floor;
  }

  assignRoomsToFloor(targetFloorNumber: number, roomIds: string[]): RoomRecord[] {
    const floor = this.findFloorByIdOrNumber(targetFloorNumber);
    if (!floor) {
      throw new Error(`Floor ${targetFloorNumber} not found.`);
    }
    const now = new Date().toISOString();
    const updated: RoomRecord[] = [];
    for (const rid of roomIds) {
      const room = this.findRoomById(rid);
      if (room) {
        room.floor = floor.floor_number;
        room.updated_at = now;
        updated.push(room);
      }
    }
    this.save();
    return updated;
  }

  public extendHourlyStay(
    stayId: string,
    params: {
      extraHours: number;
      extraMinutes?: number;
      pricePaise: number;
      gstMode?: "inclusive" | "exclusive";
      reason?: string;
      overrideConflictReason?: string;
    },
    staffUserId: string
  ) {
    const stay = this.data.stays.find(s => s.id === stayId && s.status === "active");
    if (!stay) throw new Error(`Active stay ${stayId} not found.`);
    if (stay.stay_type !== "hourly") throw new Error("Only hourly stays can use hourly extension.");

    const extraTotalHours = (params.extraHours || 0) + ((params.extraMinutes || 0) / 60);
    if (extraTotalHours <= 0) throw new Error("Extra hours must be greater than zero.");

    const prevEndIso = stay.expected_check_out_at || new Date().toISOString();
    const newEndMs = new Date(prevEndIso).getTime() + extraTotalHours * 3600 * 1000;
    const newEndIso = new Date(newEndMs).toISOString();
    const startIso = stay.expected_check_in_at || stay.created_at;

    const avail = this.checkRoomTimeWindowAvailability(stay.room_id, startIso, newEndIso, stay.id, { isHourly: true });
    if (!avail.available && !params.overrideConflictReason?.trim()) {
      const err: any = new Error(`Room ${stay.room_number} is not available until ${this.formatIstClockTime(newEndIso)}: ${avail.reason}`);
      err.statusCode = 409;
      err.latestPossibleCheckOutAt = avail.latestPossibleCheckOutAt;
      err.conflicts = avail.conflicts;
      throw err;
    }

    const now = new Date().toISOString();
    stay.expected_check_out_at = newEndIso;
    stay.hours_booked = Math.round(((stay.hours_booked || 0) + extraTotalHours) * 100) / 100;
    stay.updated_at = now;

    if (!this.data.hourlyExtensions) this.data.hourlyExtensions = [];
    const extRecord: HourlyExtensionRecord = {
      id: "hext_" + crypto.randomUUID(),
      stay_id: stay.id,
      extra_hours: params.extraHours,
      extra_minutes: params.extraMinutes || 0,
      price_paise: params.pricePaise,
      gst_mode: params.gstMode || "exclusive",
      previous_check_out_at: prevEndIso,
      new_check_out_at: newEndIso,
      created_by: staffUserId,
      reason: params.reason || null,
      created_at: now
    };
    this.data.hourlyExtensions.push(extRecord);

    if (params.pricePaise > 0) {
      this.data.folioCharges.push({
        id: "fc_" + crypto.randomUUID(),
        stay_id: stay.id,
        description: `Hourly Extension (+${extraTotalHours}h until ${this.formatIstClockTime(newEndIso)})`,
        category: "hourly_extension",
        unit_price_paise: params.pricePaise,
        quantity: 1,
        total_paise: params.pricePaise,
        created_by: staffUserId,
        created_at: now
      } as any);
    }

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "hourly:extended",
      entity_type: "stay",
      entity_id: stay.id,
      before_state: JSON.stringify({ expected_check_out_at: prevEndIso }),
      after_state: JSON.stringify({ expected_check_out_at: newEndIso, extraHours: extraTotalHours, pricePaise: params.pricePaise }),
      reason: params.reason || params.overrideConflictReason || "Hourly stay extended",
      created_at: now
    });

    if (reminderScheduleHook) {
      try { reminderScheduleHook(stay.id); } catch (e) { console.error("Failed to reschedule hourly reminders:", e); }
    }

    this.save();
    return { stay, extension: extRecord };
  }

  public convertHourlyToOvernight(
    stayId: string,
    params: {
      checkOutDate: string;
      priceMode: "manual" | "rate_plan";
      manualRatePerNightPaise?: number;
      reason?: string;
    },
    staffUserId: string
  ) {
    const stay = this.data.stays.find(s => s.id === stayId && s.status === "active");
    if (!stay) throw new Error(`Active stay ${stayId} not found.`);
    if (stay.stay_type !== "hourly") throw new Error("Only hourly stays can be converted to overnight.");

    const room = this.findRoomById(stay.room_id);
    const rt = room ? this.findRoomTypeById(room.room_type_id) : undefined;
    const stdOut = this.getSettingValue("standard_checkout_time", "09:30");
    const newOutIso = new Date(`${params.checkOutDate}T${stdOut}:00+05:30`).toISOString();
    const startIso = stay.expected_check_in_at || stay.created_at;

    const avail = this.checkRoomTimeWindowAvailability(stay.room_id, startIso, newOutIso, stay.id, { isHourly: false });
    if (!avail.available) {
      const err: any = new Error(`Room ${stay.room_number} is not available until ${params.checkOutDate}: ${avail.reason}`);
      err.statusCode = 409;
      throw err;
    }

    const now = new Date().toISOString();
    const prevRate = stay.rate_paise || 0;
    const overnightRate = params.priceMode === "manual"
      ? (params.manualRatePerNightPaise ?? prevRate)
      : (rt?.base_rate_paise || prevRate);

    const inTime = new Date(stay.check_in_date).getTime();
    const outTime = new Date(params.checkOutDate).getTime();
    const nights = Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));

    stay.stay_type = "overnight";
    stay.billing_unit = "night";
    stay.check_out_date = params.checkOutDate;
    stay.expected_check_out_at = newOutIso;
    stay.nights = nights;
    stay.price_mode = params.priceMode;
    stay.rate_paise = overnightRate;
    stay.rent_per_night_paise = overnightRate;
    stay.updated_at = now;

    if (!this.data.stayPriceHistory) this.data.stayPriceHistory = [];
    this.data.stayPriceHistory.push({
      id: "sph_" + crypto.randomUUID(),
      stay_id: stay.id,
      old_amount_paise: prevRate,
      new_amount_paise: overnightRate,
      changed_by: staffUserId,
      reason: params.reason || `Converted hourly stay to overnight (${nights} night(s))`,
      created_at: now
    });

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "hourly:converted_to_overnight",
      entity_type: "stay",
      entity_id: stay.id,
      before_state: JSON.stringify({ stay_type: "hourly", rate_paise: prevRate }),
      after_state: JSON.stringify({ stay_type: "overnight", check_out_date: params.checkOutDate, nights, rate_paise: overnightRate }),
      reason: params.reason || "Converted hourly stay to overnight",
      created_at: now
    });

    if (reminderScheduleHook) {
      try { reminderScheduleHook(stay.id); } catch (e) { console.error("Failed to reschedule overnight reminders:", e); }
    }

    this.save();
    return { stay };
  }

  public updateStayPrice(stayId: string, newAmountPaise: number, reason: string, staffUserId: string) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error(`Stay ${stayId} not found.`);
    if (!reason || !reason.trim()) throw new Error("A reason is required to change stay price.");

    const now = new Date().toISOString();
    const oldAmountPaise = stay.rate_paise ?? stay.rent_per_night_paise ?? 0;
    stay.rate_paise = newAmountPaise;
    stay.rent_per_night_paise = newAmountPaise;
    stay.price_set_by = staffUserId;
    stay.price_reason = reason.trim();
    stay.updated_at = now;

    if (!this.data.stayPriceHistory) this.data.stayPriceHistory = [];
    const hist: StayPriceHistoryRecord = {
      id: "sph_" + crypto.randomUUID(),
      stay_id: stay.id,
      old_amount_paise: oldAmountPaise,
      new_amount_paise: newAmountPaise,
      changed_by: staffUserId,
      reason: reason.trim(),
      created_at: now
    };
    this.data.stayPriceHistory.push(hist);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "stay:price_changed",
      entity_type: "stay",
      entity_id: stay.id,
      before_state: JSON.stringify({ amountPaise: oldAmountPaise }),
      after_state: JSON.stringify({ amountPaise: newAmountPaise }),
      reason: reason.trim(),
      created_at: now
    });

    this.save();
    return { stay, history: hist };
  }

  public getHourlyStayReport(fromDate: string, toDate: string): HourlyStayReportDTO {
    const hourlyStays = (this.data.stays || []).filter(s =>
      (s.stay_type === "hourly" || (this.data.auditLogs || []).some(a => a.entity_id === s.id && a.action === "hourly:converted_to_overnight")) &&
      !this.isStayExcludedFromReports(s.id) &&
      s.check_in_date >= fromDate &&
      s.check_in_date <= toDate
    );

    const stayIds = new Set(hourlyStays.map(s => s.id));
    const extensions = (this.data.hourlyExtensions || []).filter(e => stayIds.has(e.stay_id));
    const conversions = (this.data.auditLogs || []).filter(a => a.action === "hourly:converted_to_overnight" && stayIds.has(a.entity_id || ""));

    const nowMs = Date.now();
    const overdueCount = hourlyStays.filter(s => {
      const endMs = new Date(s.expected_check_out_at || 0).getTime();
      const actualMs = s.actual_check_out_at ? new Date(s.actual_check_out_at).getTime() : nowMs;
      return endMs > 0 && actualMs > endMs + (this.getHourlyStaySettings().overtimeGraceMinutes * 60 * 1000);
    }).length;

    let totalHoursSold = 0;
    let totalRevenuePaise = 0;
    const byDayMap = new Map<string, { stays: number; hoursSold: number; revenuePaise: number }>();
    const byRoomMap = new Map<string, { stays: number; hoursSold: number; revenuePaise: number }>();

    for (const s of hourlyStays) {
      const hrs = s.hours_booked || 0;
      const extRev = extensions.filter(e => e.stay_id === s.id).reduce((sum, e) => sum + e.price_paise, 0);
      const stayRev = (s.rate_paise || 0) + extRev;
      totalHoursSold += hrs;
      totalRevenuePaise += stayRev;

      const dEntry = byDayMap.get(s.check_in_date) || { stays: 0, hoursSold: 0, revenuePaise: 0 };
      dEntry.stays += 1;
      dEntry.hoursSold += hrs;
      dEntry.revenuePaise += stayRev;
      byDayMap.set(s.check_in_date, dEntry);

      const rEntry = byRoomMap.get(s.room_number) || { stays: 0, hoursSold: 0, revenuePaise: 0 };
      rEntry.stays += 1;
      rEntry.hoursSold += hrs;
      rEntry.revenuePaise += stayRev;
      byRoomMap.set(s.room_number, rEntry);
    }

    const reconciledInvoices = (this.data.invoices || []).filter(inv => stayIds.has(inv.stay_id));
    const reconciledInvoiceTotalPaise = reconciledInvoices.reduce((sum, inv) => sum + ((inv as any).total_receipt_paise ?? inv.total_paise ?? 0), 0);
    const reconciledPaymentTotalPaise = reconciledInvoices.reduce((sum, inv) => sum + ((inv as any).paid_amount_paise ?? (inv as any).total_receipt_paise ?? 0), 0);

    return {
      fromDate,
      toDate,
      totalHourlyStays: hourlyStays.length,
      totalHoursSold: Math.round(totalHoursSold * 100) / 100,
      totalRevenuePaise,
      averagePricePerHourPaise: totalHoursSold > 0 ? Math.round(totalRevenuePaise / totalHoursSold) : 0,
      extensionsCount: extensions.length,
      overdueCount,
      conversionsToOvernightCount: conversions.length,
      byDay: Array.from(byDayMap.entries()).map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date)),
      byRoom: Array.from(byRoomMap.entries()).map(([roomNumber, v]) => ({ roomNumber, ...v })).sort((a, b) => a.roomNumber.localeCompare(b.roomNumber)),
      reconciledInvoiceTotalPaise,
      reconciledPaymentTotalPaise
    };
  }

  // ==========================================
  // EXPENSES, VENDORS & MONTHLY P&L
  // ==========================================
  ensureExpenseDefaults() {
    const now = new Date().toISOString();
    let changed = false;
    if (!this.data.expenseCategories || this.data.expenseCategories.length === 0) {
      this.data.expenseCategories = [
        { id: "exp_cat_kitchen", name: "Groceries & Kitchen", description: "Vegetables, dairy, meat, beverages", is_active: true, created_at: now },
        { id: "exp_cat_utilities", name: "Electricity & Utilities", description: "Power, water, LPG gas, internet", is_active: true, created_at: now },
        { id: "exp_cat_salaries", name: "Staff Salaries & Wages", description: "Monthly payroll and advances", is_active: true, created_at: now },
        { id: "exp_cat_housekeeping", name: "Housekeeping Supplies", description: "Toiletries, detergents, consumables", is_active: true, created_at: now },
        { id: "exp_cat_maintenance", name: "Maintenance & Repairs", description: "AC, plumbing, electrical repairs", is_active: true, created_at: now },
        { id: "exp_cat_laundry", name: "Laundry & Linen", description: "External laundry and linen replacement", is_active: true, created_at: now }
      ];
      changed = true;
    }
    if (!this.data.expenseVendors || this.data.expenseVendors.length === 0) {
      this.data.expenseVendors = [
        { id: "exp_vnd_1", name: "Mandarmani Fresh Mart", mobile: "9830011223", gstin: "19AABCM1234A1Z5", category: "Groceries & Kitchen", created_at: now },
        { id: "exp_vnd_2", name: "WBSEDCL Power", mobile: "19121", gstin: "19AAACW5678B1Z2", category: "Electricity & Utilities", created_at: now },
        { id: "exp_vnd_3", name: "Coastal Linen Care", mobile: "9831122334", gstin: "", category: "Laundry & Linen", created_at: now }
      ];
      changed = true;
    }
    if (!this.data.expenses) {
      this.data.expenses = [];
      changed = true;
    }
    if (changed) this.save();
  }

  getExpenseCategories(): ExpenseCategoryRecord[] {
    this.ensureExpenseDefaults();
    return [...(this.data.expenseCategories || [])];
  }

  createExpenseCategory(name: string, description?: string): ExpenseCategoryRecord {
    this.ensureExpenseDefaults();
    const clean = name.trim();
    if (this.data.expenseCategories!.some(c => c.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`Category "${clean}" already exists.`);
    }
    const cat: ExpenseCategoryRecord = {
      id: "exp_cat_" + crypto.randomUUID(),
      name: clean,
      description: description?.trim() || "",
      is_active: true,
      created_at: new Date().toISOString()
    };
    this.data.expenseCategories!.push(cat);
    this.save();
    return cat;
  }

  getExpenseVendors(): ExpenseVendorRecord[] {
    this.ensureExpenseDefaults();
    return [...(this.data.expenseVendors || [])];
  }

  createExpenseVendor(input: { name: string; mobile?: string; gstin?: string; category?: string }): ExpenseVendorRecord {
    this.ensureExpenseDefaults();
    const clean = input.name.trim();
    const vendor: ExpenseVendorRecord = {
      id: "exp_vnd_" + crypto.randomUUID(),
      name: clean,
      mobile: input.mobile?.trim() || "",
      gstin: input.gstin?.trim().toUpperCase() || "",
      category: input.category?.trim() || "",
      created_at: new Date().toISOString()
    };
    this.data.expenseVendors!.push(vendor);
    this.save();
    return vendor;
  }

  getExpenses(filters?: { startDate?: string; endDate?: string; categoryId?: string }): ExpenseRecord[] {
    this.ensureExpenseDefaults();
    let list = [...(this.data.expenses || [])].reverse();
    if (filters?.startDate) {
      list = list.filter(e => e.date >= filters.startDate!);
    }
    if (filters?.endDate) {
      list = list.filter(e => e.date <= filters.endDate!);
    }
    if (filters?.categoryId && filters.categoryId !== "all") {
      list = list.filter(e => e.category_id === filters.categoryId);
    }
    return list;
  }

  createExpense(input: {
    date: string;
    categoryId: string;
    vendorId?: string;
    vendorName?: string;
    amountPaise: number;
    gstPaise?: number;
    paymentMode: ExpenseRecord["payment_mode"];
    receiptPhoto?: string | null;
    description?: string;
    createdBy?: string;
  }): ExpenseRecord {
    this.ensureExpenseDefaults();
    const cat = this.data.expenseCategories!.find(c => c.id === input.categoryId);
    if (!cat) {
      throw new Error("Expense category not found.");
    }
    const vendor = input.vendorId ? this.data.expenseVendors!.find(v => v.id === input.vendorId) : undefined;
    const entry: ExpenseRecord = {
      id: "exp_" + crypto.randomUUID(),
      date: input.date,
      category_id: cat.id,
      category_name: cat.name,
      vendor_id: vendor?.id || null,
      vendor_name: vendor?.name || input.vendorName?.trim() || "Walk-in / Cash Vendor",
      amount_paise: Math.round(input.amountPaise),
      gst_paise: Math.round(input.gstPaise || 0),
      payment_mode: input.paymentMode || "cash",
      receipt_photo: input.receiptPhoto || null,
      description: input.description?.trim() || "",
      created_by: input.createdBy,
      created_at: new Date().toISOString()
    };
    this.data.expenses!.push(entry);
    this.save();
    return entry;
  }

  deleteExpense(id: string): ExpenseRecord | null {
    this.ensureExpenseDefaults();
    const idx = this.data.expenses!.findIndex(e => e.id === id);
    if (idx === -1) return null;
    const [removed] = this.data.expenses!.splice(idx, 1);
    this.save();
    return removed;
  }

  getMonthlyPnl(monthStr?: string) {
    this.ensureExpenseDefaults();
    const month = monthStr || formatIstDateIso().slice(0, 7); // YYYY-MM
    const startDate = `${month}-01`;
    const endDate = `${month}-31`;

    // 1. Revenue from invoices in that month by category + Direct Dine-In/Takeaway POS orders
    const gstReport = this.getGstComplianceReport(startDate, endDate);
    const accommodationRevenuePaise = gstReport.totals.accommodationTaxablePaise;
    const billedFoodTaxablePaise = gstReport.totals.foodTaxablePaise;
    const extrasRevenuePaise = Math.max(
      0,
      gstReport.totals.totalTaxablePaise - accommodationRevenuePaise - billedFoodTaxablePaise
    );

    const directPosOrders = this.getOrders().filter(o => {
      if (!this.isSettledDirectPosOrder(o)) return false;
      if (this.isOrderExcludedFromReports(o)) return false;
      const d = this.getOrderIstDate(o);
      return d >= startDate && d <= endDate;
    });
    const directPosTaxablePaise = directPosOrders.reduce(
      (sum, o) => sum + Number(o.subtotal_paise || 0),
      0
    );
    const directPosGstPaise = directPosOrders.reduce(
      (sum, o) => sum + Number(o.tax_paise || 0),
      0
    );

    const restaurantRevenuePaise = billedFoodTaxablePaise + directPosTaxablePaise;
    const totalRevenuePaise = gstReport.totals.totalTaxablePaise + directPosTaxablePaise;
    const outputGstPaise = gstReport.totals.totalGstPaise + directPosGstPaise;

    // 2. Expenses in that month by category
    const monthExpenses = (this.data.expenses || []).filter(e => e.date.startsWith(month));
    const catTotals = new Map<string, { categoryId: string; categoryName: string; amountPaise: number; gstPaise: number; count: number }>();
    let totalExpensesPaise = 0;
    let inputGstPaise = 0;

    for (const exp of monthExpenses) {
      totalExpensesPaise += exp.amount_paise;
      inputGstPaise += exp.gst_paise || 0;
      const prev = catTotals.get(exp.category_id) || {
        categoryId: exp.category_id,
        categoryName: exp.category_name,
        amountPaise: 0,
        gstPaise: 0,
        count: 0
      };
      prev.amountPaise += exp.amount_paise;
      prev.gstPaise += exp.gst_paise || 0;
      prev.count += 1;
      catTotals.set(exp.category_id, prev);
    }

    const netProfitPaise = totalRevenuePaise - totalExpensesPaise;
    const netGstPayablePaise = outputGstPaise - inputGstPaise;

    return {
      month,
      revenue: {
        accommodationPaise: accommodationRevenuePaise,
        restaurantPaise: restaurantRevenuePaise,
        billedFoodTaxablePaise,
        directPosTaxablePaise,
        directPosOrdersCount: directPosOrders.length,
        extrasPaise: extrasRevenuePaise,
        totalRevenuePaise,
        invoicesCount: gstReport.invoicesCount
      },
      expenses: {
        totalExpensesPaise,
        count: monthExpenses.length,
        byCategory: Array.from(catTotals.values()).sort((a, b) => b.amountPaise - a.amountPaise)
      },
      netProfitPaise,
      gstSummary: {
        outputGstPaise,
        inputGstPaise,
        netGstPayablePaise
      }
    };
  }

  // ==========================================
  // REPORT EXCLUSIONS (NON-DESTRUCTIVE HIDE FROM SALES/REPORTS)
  // ==========================================

  getReportExclusions(): ReportExclusionRecord[] {
    if (!Array.isArray(this.data.reportExclusions)) {
      this.data.reportExclusions = [];
    }
    return this.data.reportExclusions;
  }

  getActiveReportExclusions(): ReportExclusionRecord[] {
    return this.getReportExclusions().filter(e => e.active !== false);
  }

  private getExclusionLookupSets(): {
    activeExclusions: ReportExclusionRecord[];
    groupIds: Set<string>;
    reservationIds: Set<string>;
    stayIds: Set<string>;
    invoiceIds: Set<string>;
  } {
    const activeExclusions = this.getActiveReportExclusions();
    const groupIds = new Set<string>();
    const reservationIds = new Set<string>();
    const stayIds = new Set<string>();
    const invoiceIds = new Set<string>();

    if (activeExclusions.length === 0) {
      return { activeExclusions, groupIds, reservationIds, stayIds, invoiceIds };
    }

    for (const excl of activeExclusions) {
      if (excl.group_booking_id) groupIds.add(excl.group_booking_id);
      if (excl.target_kind === "group_booking" && excl.target_id) groupIds.add(excl.target_id);
      if (excl.reservation_id) reservationIds.add(excl.reservation_id);
      if (excl.target_kind === "reservation" && excl.target_id) reservationIds.add(excl.target_id);
      for (const sid of excl.stay_ids || []) {
        if (sid) stayIds.add(sid);
      }
      if (excl.target_kind === "stay" && excl.target_id) stayIds.add(excl.target_id);
      for (const iid of excl.invoice_ids || []) {
        if (iid) invoiceIds.add(iid);
      }
      if (excl.target_kind === "invoice" && excl.target_id) invoiceIds.add(excl.target_id);
    }

    for (const s of this.data.stays || []) {
      const sgid = (s as any).group_booking_id;
      const srid = (s as any).reservation_id;
      if ((sgid && groupIds.has(sgid)) || (srid && reservationIds.has(srid))) {
        stayIds.add(s.id);
      }
    }

    for (const gr of this.data.groupRooms || []) {
      if (gr.group_booking_id && groupIds.has(gr.group_booking_id) && gr.stay_id) {
        stayIds.add(gr.stay_id);
      }
    }

    for (const inv of this.getInvoices()) {
      const igid = (inv as any).group_booking_id;
      if ((igid && groupIds.has(igid)) || (inv.stay_id && stayIds.has(inv.stay_id))) {
        if (inv.id) invoiceIds.add(inv.id);
        if (inv.invoice_number) invoiceIds.add(inv.invoice_number);
      }
    }

    return { activeExclusions, groupIds, reservationIds, stayIds, invoiceIds };
  }

  findActiveExclusionForInvoice(inv: {
    id?: string;
    invoice_id?: string;
    invoice_number?: string;
    stay_id?: string | null;
    group_booking_id?: string | null;
  } | null | undefined): ReportExclusionRecord | undefined {
    if (!inv) return undefined;
    const activeExclusions = this.getActiveReportExclusions();
    if (activeExclusions.length === 0) return undefined;

    const invId = String(inv.id || inv.invoice_id || "");
    const invNum = String(inv.invoice_number || "");
    const gid = inv.group_booking_id ? String(inv.group_booking_id) : "";
    const sid = inv.stay_id ? String(inv.stay_id) : "";
    const { stayIds } = this.getExclusionLookupSets();

    return activeExclusions.find(e => {
      if (invId && (e.invoice_ids.includes(invId) || (e.target_kind === "invoice" && e.target_id === invId))) {
        return true;
      }
      if (invNum && (e.invoice_ids.includes(invNum) || (e.target_kind === "invoice" && e.target_id === invNum))) {
        return true;
      }
      if (gid && (e.group_booking_id === gid || (e.target_kind === "group_booking" && e.target_id === gid))) {
        return true;
      }
      if (sid && (e.stay_ids.includes(sid) || stayIds.has(sid))) {
        return true;
      }
      return false;
    });
  }

  findActiveExclusionForGroup(groupId: string): ReportExclusionRecord | undefined {
    if (!groupId) return undefined;
    const activeExclusions = this.getActiveReportExclusions();
    if (activeExclusions.length === 0) return undefined;

    const direct = activeExclusions.find(
      e => e.group_booking_id === groupId || (e.target_kind === "group_booking" && e.target_id === groupId)
    );
    if (direct) return direct;

    const groupInvoices = this.getInvoices().filter(
      i => (i as any).group_booking_id === groupId && i.status !== "cancelled" && i.status !== "voided"
    );
    if (groupInvoices.length > 0 && groupInvoices.every(i => Boolean(this.findActiveExclusionForInvoice(i)))) {
      return this.findActiveExclusionForInvoice(groupInvoices[0]);
    }
    return undefined;
  }

  findActiveExclusionForReservation(reservationId: string): ReportExclusionRecord | undefined {
    if (!reservationId) return undefined;
    const activeExclusions = this.getActiveReportExclusions();
    if (activeExclusions.length === 0) return undefined;

    const direct = activeExclusions.find(
      e => e.reservation_id === reservationId || (e.target_kind === "reservation" && e.target_id === reservationId)
    );
    if (direct) return direct;

    const matchedStays = this.getStays().filter(s => (s as any).reservation_id === reservationId);
    for (const s of matchedStays) {
      const byStay = activeExclusions.find(e => e.stay_ids.includes(s.id));
      if (byStay) return byStay;
    }
    const resInvoices = this.getInvoices().filter(
      i => i.status !== "cancelled" && i.status !== "voided" && i.stay_id && matchedStays.some(s => s.id === i.stay_id)
    );
    for (const inv of resInvoices) {
      const byInv = this.findActiveExclusionForInvoice(inv);
      if (byInv) return byInv;
    }
    return undefined;
  }

  findActiveExclusionForStay(stayId: string): ReportExclusionRecord | undefined {
    if (!stayId) return undefined;
    const activeExclusions = this.getActiveReportExclusions();
    if (activeExclusions.length === 0) return undefined;

    const direct = activeExclusions.find(
      e => e.stay_ids.includes(stayId) || (e.target_kind === "stay" && e.target_id === stayId)
    );
    if (direct) return direct;

    const stay = this.getStays().find(s => s.id === stayId);
    if (stay && (stay as any).reservation_id) {
      const byRes = this.findActiveExclusionForReservation((stay as any).reservation_id);
      if (byRes) return byRes;
    }
    if (stay && (stay as any).group_booking_id) {
      const gid = String((stay as any).group_booking_id);
      const gb = (this.data.groupBookings || []).find((g: any) => g.id === gid);
      if (gb && Boolean((gb as any).group_code)) {
        const byGroup = this.findActiveExclusionForGroup(gid);
        if (byGroup) return byGroup;
      }
    }
    const stayInvoices = this.getInvoices().filter(
      i => i.status !== "cancelled" && i.status !== "voided" && i.stay_id === stayId
    );
    for (const inv of stayInvoices) {
      const byInv = this.findActiveExclusionForInvoice(inv);
      if (byInv) return byInv;
    }
    return undefined;
  }

  isInvoiceExcludedFromReports(inv: any): boolean {
    return Boolean(this.findActiveExclusionForInvoice(inv));
  }

  isStayExcludedFromReports(stayId?: string | null): boolean {
    if (!stayId) return false;
    return this.getExclusionLookupSets().stayIds.has(stayId);
  }

  isOrderExcludedFromReports(ord: any): boolean {
    if (!ord) return false;
    const sets = this.getExclusionLookupSets();
    if (sets.activeExclusions.length === 0) return false;
    if (ord.stay_id && sets.stayIds.has(ord.stay_id)) return true;
    if ((ord as any).group_booking_id && sets.groupIds.has((ord as any).group_booking_id)) return true;
    return false;
  }

  isExternalPaymentExcludedFromReports(ep: any): boolean {
    if (!ep) return false;
    const sets = this.getExclusionLookupSets();
    if (sets.activeExclusions.length === 0) return false;
    if (ep.group_booking_id && sets.groupIds.has(ep.group_booking_id)) return true;
    if (ep.reservation_id && ep.reservation_id !== "unknown" && sets.reservationIds.has(ep.reservation_id)) return true;
    if (ep.stay_id && sets.stayIds.has(ep.stay_id)) return true;
    if (ep.invoice_id && sets.invoiceIds.has(ep.invoice_id)) return true;
    return false;
  }

  excludeFromReports(params: {
    targetKind: "group_booking" | "reservation" | "invoice" | "stay";
    targetId: string;
    reason: string;
    userId?: string;
    userName?: string;
  }): { exclusion: ReportExclusionRecord; updatedExisting: boolean } {
    const cleanReason = String(params.reason || "").trim();
    if (cleanReason.length < 2) {
      throw new Error("Please enter a reason explaining why this checkout bill is excluded from reports.");
    }

    const uniq = (arr: Array<string | null | undefined>): string[] =>
      Array.from(new Set(arr.filter((v): v is string => Boolean(v && String(v).trim()))));

    let bookingReference: string | null = null;
    let partyName = "Guest";
    let groupBookingId: string | null = null;
    let reservationId: string | null = null;
    let stayIds: string[] = [];
    let invoiceIds: string[] = [];
    let excludedAmountPaise = 0;
    let canonicalTargetId = params.targetId;

    const invoiceGrossPaise = (inv: any): number => {
      const tax =
        inv.total_tax_paise !== undefined && inv.total_tax_paise !== null
          ? Number(inv.total_tax_paise || 0)
          : Number(inv.cgst_paise || 0) + Number(inv.sgst_paise || 0) + Number(inv.igst_paise || 0);
      return Math.max(
        Number(inv.subtotal_paise || 0) + tax + Number(inv.round_off_paise || 0),
        Number(inv.total_receipt_paise ?? inv.total_paise ?? 0)
      );
    };

    if (params.targetKind === "group_booking") {
      const gb = (this.data.groupBookings || []).find(
        (g: any) => g.id === params.targetId || g.group_code === params.targetId
      ) as any;
      if (!gb) throw new Error("Group booking not found.");
      const groupInvoices = this.getInvoices().filter(
        i => (i as any).group_booking_id === gb.id && i.status !== "cancelled" && i.status !== "voided"
      );
      if (gb.status !== "checked_out" && groupInvoices.length === 0) {
        throw new Error("Only checked-out group bookings can be excluded from report totals.");
      }

      canonicalTargetId = gb.id;
      groupBookingId = gb.id;
      reservationId = gb.reservation_id || null;
      bookingReference = gb.group_code || gb.id;
      const lead = this.findGuestById(gb.lead_guest_id);
      const company = gb.company_id ? (this.data.companies || []).find((c: any) => c.id === gb.company_id) : undefined;
      partyName = company?.name || lead?.full_name || gb.group_name || "Group Booking";

      const groupRoomStays = (this.data.groupRooms || [])
        .filter((r: any) => r.group_booking_id === gb.id)
        .map((r: any) => r.stay_id);
      const matchingStays = this.getStays()
        .filter(s => (s as any).group_booking_id === gb.id)
        .map(s => s.id);
      stayIds = uniq([...groupRoomStays, ...matchingStays, ...groupInvoices.map(i => i.stay_id)]);
      invoiceIds = uniq(groupInvoices.flatMap(i => [i.id, i.invoice_number]));
      excludedAmountPaise =
        groupInvoices.length > 0
          ? groupInvoices.reduce((s, inv) => s + invoiceGrossPaise(inv), 0)
          : Number(gb.grand_total_paise || gb.total_paise || gb.advance_paid_paise || 0);
    } else if (params.targetKind === "reservation") {
      const resObj =
        this.findReservationById(params.targetId) ||
        (this.data.reservations || []).find(r => r.booking_reference === params.targetId);
      if (!resObj) throw new Error("Reservation not found.");

      const rRooms = this.getReservationRooms().filter(
        rr => rr.reservation_id === resObj.id && rr.status !== "cancelled"
      );
      const stays = this.getStays();
      const directStays = stays.filter(s => (s as any).reservation_id === resObj.id);
      const fallbackStays =
        directStays.length > 0
          ? []
          : stays.filter(s => rRooms.some(rr => s.room_id === rr.room_id && s.check_in_date === rr.check_in_date));
      const matchedStays = directStays.length > 0 ? directStays : fallbackStays;
      const stayIdSet = new Set(matchedStays.map(s => s.id));
      const resInvoices = this.getInvoices().filter(
        i => i.status !== "cancelled" && i.status !== "voided" && i.stay_id && stayIdSet.has(i.stay_id)
      );

      if (resObj.status !== "checked_out" && resInvoices.length === 0) {
        throw new Error("Only checked-out reservations can be excluded from report totals.");
      }

      canonicalTargetId = resObj.id;
      reservationId = resObj.id;
      bookingReference = resObj.booking_reference || resObj.id.slice(-8);
      const guest = this.findGuestById(resObj.guest_id);
      partyName = guest?.full_name || resInvoices[0]?.customer_name || "Guest";
      stayIds = uniq([...matchedStays.map(s => s.id), ...resInvoices.map(i => i.stay_id)]);
      invoiceIds = uniq(resInvoices.flatMap(i => [i.id, i.invoice_number]));
      excludedAmountPaise =
        resInvoices.length > 0
          ? resInvoices.reduce((s, inv) => s + invoiceGrossPaise(inv), 0)
          : Number((resObj as any).advance_paid_paise ?? (resObj as any).advancePaidPaise ?? 0);
    } else if (params.targetKind === "stay") {
      const stay = this.getStays().find(s => s.id === params.targetId);
      if (!stay) throw new Error("Stay record not found.");
      const stayInvoices = this.getInvoices().filter(
        i => i.status !== "cancelled" && i.status !== "voided" && i.stay_id === stay.id
      );
      if (stay.status !== "checked_out" && stayInvoices.length === 0) {
        throw new Error("Only checked-out stays can be excluded from report totals.");
      }

      canonicalTargetId = stay.id;
      reservationId = (stay as any).reservation_id || null;
      const syntheticOrRealGroupId = (stay as any).group_booking_id ? String((stay as any).group_booking_id) : null;
      if (syntheticOrRealGroupId) {
        const gb = (this.data.groupBookings || []).find((g: any) => g.id === syntheticOrRealGroupId) as any;
        const siblingStays = this.getStays().filter(s => (s as any).group_booking_id === syntheticOrRealGroupId);
        if (gb && Boolean(gb.group_code) && siblingStays.length <= 1) {
          groupBookingId = gb.id;
        }
      }
      bookingReference = stayInvoices[0]?.invoice_number || stay.id;
      const leadOcc = (this.data.stayOccupants || []).find(o => o.stay_id === stay.id && o.role === "Lead") ||
        (this.data.stayOccupants || []).find(o => o.stay_id === stay.id);
      const guest = leadOcc ? this.findGuestById(leadOcc.guest_id) : undefined;
      partyName = guest?.full_name || stayInvoices[0]?.customer_name || "Guest";
      stayIds = uniq([stay.id, ...stayInvoices.map(i => i.stay_id)]);
      invoiceIds = uniq(stayInvoices.flatMap(i => [i.id, i.invoice_number]));
      excludedAmountPaise =
        stayInvoices.length > 0
          ? stayInvoices.reduce((s, inv) => s + invoiceGrossPaise(inv), 0)
          : Number((stay as any).rent_per_night_paise || stay.rate_paise || 0);
    } else if (params.targetKind === "invoice") {
      const inv = this.getInvoices().find(
        i => (i.id === params.targetId || i.invoice_number === params.targetId) && i.status !== "cancelled" && i.status !== "voided"
      );
      if (!inv) throw new Error("Checkout invoice not found.");

      canonicalTargetId = inv.id || inv.invoice_number;
      bookingReference = inv.invoice_number;
      partyName = inv.customer_name || "Guest";
      invoiceIds = uniq([inv.id, inv.invoice_number]);

      const invGroupId = (inv as any).group_booking_id ? String((inv as any).group_booking_id) : null;
      if (invGroupId) {
        const siblingInvoices = this.getInvoices().filter(
          i => (i as any).group_booking_id === invGroupId && i.status !== "cancelled" && i.status !== "voided"
        );
        if (siblingInvoices.length <= 1) {
          groupBookingId = invGroupId;
          const gb = (this.data.groupBookings || []).find((g: any) => g.id === invGroupId) as any;
          reservationId = gb?.reservation_id || null;
          stayIds = uniq([
            inv.stay_id,
            ...this.getStays().filter(s => (s as any).group_booking_id === invGroupId).map(s => s.id)
          ]);
        } else {
          stayIds = uniq([inv.stay_id]);
        }
      } else {
        stayIds = uniq([inv.stay_id]);
        const stayObj = inv.stay_id ? this.getStays().find(s => s.id === inv.stay_id) : undefined;
        reservationId = (inv as any).reservation_id || (stayObj as any)?.reservation_id || null;
      }
      excludedAmountPaise = invoiceGrossPaise(inv);
    } else {
      throw new Error("Unsupported exclusion target kind.");
    }

    const list = this.getReportExclusions();
    const existingActive = list.find(
      e =>
        e.active !== false &&
        ((e.target_kind === params.targetKind && e.target_id === canonicalTargetId) ||
          (groupBookingId && e.group_booking_id === groupBookingId) ||
          (reservationId && e.reservation_id === reservationId))
    );

    const now = new Date().toISOString();
    if (existingActive) {
      existingActive.reason = cleanReason;
      existingActive.excluded_amount_paise = excludedAmountPaise || existingActive.excluded_amount_paise;
      existingActive.invoice_ids = uniq([...existingActive.invoice_ids, ...invoiceIds]);
      existingActive.stay_ids = uniq([...existingActive.stay_ids, ...stayIds]);
      existingActive.excluded_by_user_id = params.userId;
      existingActive.excluded_by_name = params.userName;
      existingActive.excluded_at = now;
      this.save();
      return { exclusion: existingActive, updatedExisting: true };
    }

    const record: ReportExclusionRecord = {
      id: "rexcl_" + crypto.randomUUID(),
      target_kind: params.targetKind,
      target_id: canonicalTargetId,
      booking_reference: bookingReference,
      party_name: partyName,
      invoice_ids: invoiceIds,
      stay_ids: stayIds,
      group_booking_id: groupBookingId,
      reservation_id: reservationId,
      excluded_amount_paise: excludedAmountPaise,
      reason: cleanReason,
      active: true,
      excluded_by_user_id: params.userId,
      excluded_by_name: params.userName,
      excluded_at: now
    };
    list.push(record);
    this.save();
    return { exclusion: record, updatedExisting: false };
  }

  restoreToReports(params: {
    targetKind: "group_booking" | "reservation" | "invoice" | "stay";
    targetId: string;
    userId?: string;
    userName?: string;
  }): { restored: ReportExclusionRecord[] } {
    const list = this.getReportExclusions();
    const now = new Date().toISOString();

    let matchSet: ReportExclusionRecord[] = [];
    if (params.targetKind === "group_booking") {
      const gb = (this.data.groupBookings || []).find(
        (g: any) => g.id === params.targetId || g.group_code === params.targetId
      ) as any;
      const gid = gb?.id || params.targetId;
      const groupInvoiceIds = new Set(
        this.getInvoices()
          .filter(i => (i as any).group_booking_id === gid)
          .flatMap(i => [i.id, i.invoice_number])
      );
      matchSet = list.filter(
        e =>
          e.active !== false &&
          (e.group_booking_id === gid ||
            (e.target_kind === "group_booking" && (e.target_id === gid || e.target_id === params.targetId)) ||
            e.invoice_ids.some(iid => groupInvoiceIds.has(iid)))
      );
    } else if (params.targetKind === "reservation") {
      const resObj =
        this.findReservationById(params.targetId) ||
        (this.data.reservations || []).find(r => r.booking_reference === params.targetId);
      const rid = resObj?.id || params.targetId;
      const matchedStays = new Set(this.getStays().filter(s => (s as any).reservation_id === rid).map(s => s.id));
      const resInvoiceIds = new Set(
        this.getInvoices()
          .filter(i => i.stay_id && matchedStays.has(i.stay_id))
          .flatMap(i => [i.id, i.invoice_number])
      );
      matchSet = list.filter(
        e =>
          e.active !== false &&
          (e.reservation_id === rid ||
            (e.target_kind === "reservation" && (e.target_id === rid || e.target_id === params.targetId)) ||
            e.stay_ids.some(sid => matchedStays.has(sid)) ||
            e.invoice_ids.some(iid => resInvoiceIds.has(iid)))
      );
    } else if (params.targetKind === "stay") {
      const stay = this.getStays().find(s => s.id === params.targetId);
      const sid = stay?.id || params.targetId;
      const rid = stay ? (stay as any).reservation_id : undefined;
      const stayInvIds = new Set(
        this.getInvoices()
          .filter(i => i.stay_id === sid)
          .flatMap(i => [i.id, i.invoice_number])
      );
      matchSet = list.filter(
        e =>
          e.active !== false &&
          (e.stay_ids.includes(sid) ||
            (e.target_kind === "stay" && e.target_id === sid) ||
            (rid && (e.reservation_id === rid || (e.target_kind === "reservation" && e.target_id === rid))) ||
            e.invoice_ids.some(iid => stayInvIds.has(iid)))
      );
    } else {
      const inv = this.getInvoices().find(
        i => i.id === params.targetId || i.invoice_number === params.targetId
      );
      const invId = inv?.id || params.targetId;
      const invNum = inv?.invoice_number || params.targetId;
      const gid = (inv as any)?.group_booking_id;
      const sid = inv?.stay_id;
      matchSet = list.filter(
        e =>
          e.active !== false &&
          (e.invoice_ids.includes(invId) ||
            e.invoice_ids.includes(invNum) ||
            (e.target_kind === "invoice" && (e.target_id === invId || e.target_id === invNum)) ||
            (gid && (e.group_booking_id === gid || (e.target_kind === "group_booking" && e.target_id === gid))) ||
            (sid && e.stay_ids.includes(sid)))
      );
    }

    if (matchSet.length === 0) {
      throw new Error("No active report exclusion found for this checkout record.");
    }

    for (const rec of matchSet) {
      rec.active = false;
      rec.restored_at = now;
      rec.restored_by_user_id = params.userId;
      rec.restored_by_name = params.userName;
    }
    this.save();
    return { restored: matchSet };
  }

}

export type LocalJsonDb = MemoryDbClient;
export const db = new MemoryDbClient((config.NODE_ENV === "test" || config.NODE_ENV === "production") ? ":memory:" : config.DATA_FILE);
