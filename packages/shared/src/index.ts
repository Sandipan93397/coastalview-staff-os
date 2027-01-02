import { z } from "zod";
export * from "./tax/gst-engine.js";
export * from "./printing/amount-to-words.js";
export * from "./printing/invoice-types.js";
export * from "./printing/template-a4.js";
export * from "./printing/template-a5.js";
export * from "./printing/template-80mm.js";
export * from "./printing/escpos.js";
export * from "./ocr/types.js";
export * from "./ocr/mrz-parser.js";
export * from "./ocr/id-parsers.js";
export * from "./inventory.js";
export * from "./whatsapp-links.js";
import type { GstRegistrationType } from "./tax/gst-engine.js";
import type { GstRateMode } from "./tax/gst-rules.js";
import type { SplitPaymentBreakdown } from "./printing/invoice-types.js";

// Role definitions
export const RoleNameEnum = z.enum([
  "owner",
  "manager",
  "reception",
  "waiter",
  "cook",
  "housekeeping"
]);
export type RoleName = z.infer<typeof RoleNameEnum>;

// Permission codes
export const PermissionCode = {
  // Staff & Administration
  USERS_VIEW: "users:view",
  USERS_MANAGE: "users:manage",
  ROLES_MANAGE: "roles:manage",
  SETTINGS_VIEW: "settings:view",
  SETTINGS_MANAGE: "settings:manage",
  AUDIT_VIEW: "audit:view",

  // Front Desk & Rooms
  DASHBOARD_VIEW: "dashboard:view",
  ROOMS_VIEW: "rooms:view",
  ROOMS_STATUS_MANAGE: "rooms:status:manage",
  RESERVATIONS_MANAGE: "reservations:manage",
  GUESTS_MANAGE: "guests:manage",
  CHECKIN_PERFORM: "checkin:perform",
  CHECKOUT_PERFORM: "checkout:perform",
  BILLING_SETTLE: "billing:settle",
  INVOICE_GENERATE: "invoice:generate",

  // Restaurant & POS
  POS_ORDER_CREATE: "pos:order:create",
  POS_ORDER_VIEW: "pos:order:view",
  POS_ORDER_CANCEL: "pos:order:cancel",
  MENU_MANAGE: "menu:manage",
  KITCHEN_DISPLAY_VIEW: "kitchen:view",
  KITCHEN_TICKET_UPDATE: "kitchen:ticket:update",

  // Housekeeping
  HOUSEKEEPING_VIEW: "housekeeping:view",
  HOUSEKEEPING_UPDATE: "housekeeping:update",

  // Alarms
  ALARM_VIEW: "alarm:view",
  ALARM_CLAIM: "alarm:claim",
  ALARM_CREATE: "alarm:create",
  ALARM_RESOLVE: "alarm:resolve",

  // Approvals & Guest Portal
  ORDER_APPROVE: "order:approve",

  // Stage 9: Reports & Analytics
  REPORTS_VIEW: "reports:view",

  // Online Bookings
  ONLINE_BOOKINGS_VIEW: "online_bookings:view",
  ONLINE_BOOKINGS_MANAGE: "online_bookings:manage",

  // Tables & Shifts
  TABLES_VIEW: "tables:view",
  TABLES_MANAGE: "tables:manage",
  SHIFT_MANAGE: "shift:manage",

  // Availability Calendar & Blocks
  CALENDAR_VIEW: "calendar:view",
  CALENDAR_MANAGE: "calendar:manage",

  // Inventory Management
  INVENTORY_VIEW: "inventory:view",
  INVENTORY_STOCK_WRITE: "inventory:stock:write",
  INVENTORY_MANAGE: "inventory:manage"
} as const;

export type PermissionCodeType = typeof PermissionCode[keyof typeof PermissionCode];

export const RoleDefaultPermissions: Record<RoleName, PermissionCodeType[]> = {
  owner: Object.values(PermissionCode),
  manager: Object.values(PermissionCode),
  reception: [
    PermissionCode.DASHBOARD_VIEW,
    PermissionCode.ROOMS_VIEW,
    PermissionCode.ROOMS_STATUS_MANAGE,
    PermissionCode.RESERVATIONS_MANAGE,
    PermissionCode.GUESTS_MANAGE,
    PermissionCode.CHECKIN_PERFORM,
    PermissionCode.CHECKOUT_PERFORM,
    PermissionCode.BILLING_SETTLE,
    PermissionCode.INVOICE_GENERATE,
    PermissionCode.POS_ORDER_CREATE,
    PermissionCode.POS_ORDER_VIEW,
    PermissionCode.HOUSEKEEPING_VIEW,
    PermissionCode.ALARM_VIEW,
    PermissionCode.ALARM_CLAIM,
    PermissionCode.ALARM_CREATE,
    PermissionCode.ALARM_RESOLVE,
    PermissionCode.ORDER_APPROVE,
    PermissionCode.REPORTS_VIEW,
    PermissionCode.ONLINE_BOOKINGS_VIEW,
    PermissionCode.ONLINE_BOOKINGS_MANAGE,
    PermissionCode.CALENDAR_VIEW,
    PermissionCode.CALENDAR_MANAGE
  ],
  waiter: [
    PermissionCode.POS_ORDER_CREATE,
    PermissionCode.POS_ORDER_VIEW,
    PermissionCode.POS_ORDER_CANCEL,
    PermissionCode.TABLES_VIEW,
    PermissionCode.TABLES_MANAGE,
    PermissionCode.SHIFT_MANAGE,
    PermissionCode.ROOMS_VIEW,
    PermissionCode.ALARM_VIEW,
    PermissionCode.ALARM_CLAIM,
    PermissionCode.ALARM_CREATE,
    PermissionCode.ALARM_RESOLVE
  ],
  cook: [
    PermissionCode.KITCHEN_DISPLAY_VIEW,
    PermissionCode.KITCHEN_TICKET_UPDATE,
    PermissionCode.MENU_MANAGE,
    PermissionCode.INVENTORY_VIEW,
    PermissionCode.INVENTORY_STOCK_WRITE,
    PermissionCode.SHIFT_MANAGE,
    PermissionCode.ALARM_VIEW,
    PermissionCode.ALARM_CLAIM,
    PermissionCode.ALARM_CREATE,
    PermissionCode.ALARM_RESOLVE
  ],
  housekeeping: [
    PermissionCode.HOUSEKEEPING_VIEW,
    PermissionCode.HOUSEKEEPING_UPDATE,
    PermissionCode.ROOMS_VIEW,
    PermissionCode.ROOMS_STATUS_MANAGE,
    PermissionCode.SHIFT_MANAGE,
    PermissionCode.ALARM_VIEW,
    PermissionCode.ALARM_CLAIM,
    PermissionCode.ALARM_CREATE,
    PermissionCode.ALARM_RESOLVE
  ]
};

// Room Status
export const RoomStatusEnum = z.enum([
  "available",
  "occupied",
  "dirty",
  "maintenance",
  "blocked"
]);
export type RoomStatus = z.infer<typeof RoomStatusEnum>;

export interface RoomDTO {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  roomTypeName: string;
  status: RoomStatus;
  baseRatePaise: number;
  onlineRatePaise?: number;
  currentStay?: {
    stayId?: string;
    id?: string;
    guestName: string;
    mobile: string;
    checkInDate: string;
    checkOutDate: string;
    checkOutTime?: string;
    lateCheckOutTime?: string | null;
    stayType?: string;
    nights?: number;
    folioBalancePaise?: number;
  };
}

export interface QuoteRequest {
  checkInDate: string;
  checkOutDate: string;
  roomType: string;
  roomCount: number;
}

export interface QuoteResponse {
  nights: number;
  baseRatePaisePerNight: number;
  subtotalPaise: number;
  gstPercent: number;
  gstPaise: number;
  totalPaise: number;
}

// Stage 2: Guest & Checkin Schemas
export interface GuestOccupantInput {
  role: "Lead" | "Adult" | "Child";
  name: string;
  mobile: string;
  dob?: string; // dd/mm/yyyy
  age?: number | string;
  sex: "Male" | "Female" | "Other";
  nationality: "Indian" | "Foreign";
  idType?: string;
  idNumber?: string;
  idPhotoUrl?: string;
  idPhotoOriginalUrl?: string;
  idPhotoCroppedUrl?: string;
  passportNumber?: string;
  visaDetails?: string;
  linkedAdultGuestName?: string;
  isUnder18?: boolean;
  fromIdFields?: string[];
  lowConfidenceFields?: string[];
  address?: string;
}

export interface CheckinRoomAllocation {
  roomId: string;
  roomNumber: string;
  stayType?: "overnight" | "hourly";
  billingUnit?: "night" | "hour";
  hoursBooked?: number;
  minutesBooked?: number;
  expectedCheckInAt?: string;
  expectedCheckOutAt?: string;
  priceMode?: "rate_plan" | "manual";
  priceEntryMode?: "total" | "per_hour";
  perHourRatePaise?: number;
  manualAmountPaise?: number;
  priceReason?: string;
  overrideConflictReason?: string;
  rentPerNightPaise: number;
  discount: number;
  discountType: "%" | "₹";
  gstInclusive: boolean;
  gstPercent: number;
  gstRateMode?: "auto" | "5" | "12" | "18" | "0";
  gstOverridePercent?: number | null;
  checkInDate: string;
  checkOutDate: string;
  checkInTime?: string;
  checkOutTime?: string;
  lateCheckOutTime?: string;
  nights?: number;
  lateCheckOutReason?: string;
  lateCheckOutFeePaise?: number;
  bedChargePaise: number;
  bedChargeMode: "fixed" | "daily";
  otherChargePaise: number;
  otherChargeMode: "fixed" | "daily";
  remarks?: string;
  guests: GuestOccupantInput[];
}

export interface CompleteCheckinPayload {
  allocations: CheckinRoomAllocation[];
  stayType?: "overnight" | "hourly";
  advancePaidPaise: number;
  paymentMode: "Cash" | "UPI" | "Card" | "Split" | "split";
  splitPayment?: SplitPaymentBreakdown;
  saveMode?: "save_later" | "bill_now";
  reservationId?: string | null;
  onlineBookingId?: string | null;
  minorOverrideReason?: string;
  minorGuardianContact?: string;
}

/**
 * Calculates exact age in Indian Standard Time (IST, UTC+5:30) as of checkInDate.
 * Expects dobStr in dd/mm/yyyy format (or yyyy-mm-dd ISO fallback).
 * Correctly accounts for same-day birthdays.
 */
export function calculateAgeFromDob(dobStr: string, checkInDateStr?: string): number {
  if (!dobStr) return 0;

  let birthDay = 0;
  let birthMonth = 0; // 1-12
  let birthYear = 0;

  if (dobStr.includes("/")) {
    const parts = dobStr.split("/").map(p => parseInt(p.trim(), 10));
    if (parts.length === 3) {
      birthDay = parts[0];
      birthMonth = parts[1];
      birthYear = parts[2];
    }
  } else if (dobStr.includes("-")) {
    const parts = dobStr.split("-").map(p => parseInt(p.trim(), 10));
    if (parts.length === 3) {
      if (parts[0] > 1000) {
        // yyyy-mm-dd
        birthYear = parts[0];
        birthMonth = parts[1];
        birthDay = parts[2];
      } else {
        // dd-mm-yyyy
        birthDay = parts[0];
        birthMonth = parts[1];
        birthYear = parts[2];
      }
    }
  }

  if (!birthYear || !birthMonth || !birthDay || isNaN(birthYear) || isNaN(birthMonth) || isNaN(birthDay)) {
    return 0;
  }

  // Determine reference check-in date in IST (UTC+5:30)
  let refYear: number;
  let refMonth: number;
  let refDay: number;

  if (checkInDateStr) {
    const parts = checkInDateStr.split(/[-/]/).map(p => parseInt(p.trim(), 10));
    if (parts[0] > 1000) {
      refYear = parts[0];
      refMonth = parts[1];
      refDay = parts[2];
    } else {
      refDay = parts[0];
      refMonth = parts[1];
      refYear = parts[2];
    }
  } else {
    // Current IST date
    const nowUtc = new Date().getTime();
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const istDate = new Date(nowUtc + istOffsetMs);
    refYear = istDate.getUTCFullYear();
    refMonth = istDate.getUTCMonth() + 1;
    refDay = istDate.getUTCDate();
  }

  let age = refYear - birthYear;
  if (refMonth < birthMonth || (refMonth === birthMonth && refDay < birthDay)) {
    age--;
  }

  return Math.max(0, age);
}

// Stage 3: F&B POS & Kitchen Schemas
export type DietTag = "V" | "E" | "N";
export type MenuStation = "kitchen" | "bar";

export interface MenuCategoryDTO {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  defaultTaxCategoryId?: string;
  defaultTaxCategory?: string;
  defaultStation?: string;
  station: MenuStation;
  timeWindow?: { start: string; end: string } | null;
  isActive: boolean;
  itemCount?: number;
  createdAt: string;
  changedAt?: string;
  changedBy?: string;
  updatedAt: string;
}

export interface MenuItemVariantDTO {
  id: string;
  itemId: string;
  code?: string;
  name: string;
  pricePaise: number;
  diet?: DietTag;
  isActive: boolean;
  sortOrder: number;
}

export interface MenuItemOptionDTO {
  id: string;
  itemId: string;
  code?: string;
  name: string;
  extraPricePaise: number;
  isActive: boolean;
  sortOrder: number;
}

export interface MenuItemModifierDTO {
  id: string;
  itemId?: string;
  name: string;
  pricePaise: number;
  isActive: boolean;
}

export interface MenuItemDTO {
  id: string;
  code: string;
  categoryId: string;
  categoryName: string;
  name: string;
  nameHi?: string;
  diet: DietTag;
  isVeg: boolean;
  pricePaise: number;
  taxPercent: number;
  taxCategoryId?: string;
  taxTreatment?: string | null;
  mrpPaise?: number | null;
  exemptReason?: string | null;
  isSoldOut: boolean;
  manualSoldOut?: boolean;
  autoSoldOut?: boolean;
  hasRecipe?: boolean;
  portionsAvailable?: number | null;
  limitingIngredientName?: string | null;
  guestAvailabilityBadge?: "Back soon" | "Only a few left" | null;
  prepTimeMinutes: number;
  station: MenuStation;
  note?: string;
  description?: string;
  isPricedByWeight?: boolean;
  photoKey?: string;
  photoUrl?: string;
  sortOrder: number;
  isActive: boolean;
  showInPos: boolean;
  showInPortal: boolean;
  byWeight: boolean;
  needsConfirm: boolean;
  confirmReason?: string;
  spiceLevel?: number;
  allergens?: string[];
  availableDays?: string[];
  availableTimes?: { start: string; end: string } | null;
  variants: MenuItemVariantDTO[];
  options: MenuItemOptionDTO[];
  modifiers: MenuItemModifierDTO[];
  finalPricePaise?: number;
  appliedGstPercent?: number;
  isPopular?: boolean;
  isChefsPick?: boolean;
}

export interface MenuPriceHistoryDTO {
  id: string;
  batchId: string;
  itemId: string;
  variantId?: string | null;
  itemName: string;
  variantName?: string | null;
  oldPricePaise: number;
  newPricePaise: number;
  changedByUserId: string;
  changedByName: string;
  reason?: string;
  createdAt: string;
}

export interface ScheduledPriceChangeDTO {
  id: string;
  batchId: string;
  itemId: string;
  variantId?: string | null;
  itemName: string;
  variantName?: string | null;
  oldPricePaise: number;
  newPricePaise: number;
  reason: string;
  effectiveAt: string;
  status: "pending" | "applied" | "cancelled";
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
}

export interface MenuNoticeDTO {
  id: string;
  key: string;
  title: string;
  text: string;
  enabled: boolean;
  isEnabled?: boolean;
  sortOrder: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BulkPricePreviewItemDTO {
  itemId: string;
  variantId?: string | null;
  itemName: string;
  variantName?: string | null;
  categoryName: string;
  currentPricePaise: number;
  newPricePaise: number;
  diffPaise: number;
  appliedGstPercent: number;
  currentFinalPaise: number;
  newFinalPaise: number;
  oldPricePaise?: number;
  finalPriceWithTaxPaise?: number;
}

export interface OrderItemInput {
  menuItemId: string;
  variantId?: string;
  variantName?: string;
  optionId?: string;
  optionName?: string;
  quantity: number;
  modifiers?: string[];
  notes?: string;
}

export interface CreateOrderPayload {
  targetType: "room" | "table" | "takeaway";
  roomNumber?: string;
  tableNumber?: string;
  items: OrderItemInput[];
  paymentMethod: "room_bill" | "cash" | "upi";
  notes?: string;
  placedBy?: string;
}

export interface RestaurantTableDTO {
  id: string;
  tableNumber: string;
  capacity: number;
  status: "free" | "busy" | "bill_requested";
  currentOrderId?: string | null;
  currentOrderNumber?: string | null;
  activeItemsCount?: number;
  totalPaise?: number;
  updatedAt: string;
}

export interface KotItemDTO {
  menuItemId: string;
  itemName: string;
  variantName?: string;
  optionName?: string;
  quantity: number;
  modifiers?: string[];
  notes?: string;
  isSoldOut?: boolean;
  station?: MenuStation;
}

export interface KotDTO {
  id: string;
  orderId: string;
  kotNumber: string;
  sequence: number;
  targetType: "room" | "table" | "takeaway";
  roomNumber?: string;
  tableNumber?: string;
  source: "waiter" | "reception" | "guest_portal";
  station?: MenuStation;
  placedBy?: string;
  placedByName?: string;
  waiterName?: string;
  notes?: string | null;
  items: KotItemDTO[];
  itemChecks?: Record<string, boolean>;
  hasMissingItems?: boolean;
  status: "new" | "preparing" | "ready" | "cancelled";
  acceptedBy?: string | null;
  acceptedByName?: string | null;
  acceptedAt?: string | null;
  readyAt?: string | null;
  estimatedPrepMinutes?: number;
  offeredToUserId?: string | null;
  offerId?: string | null;
  offerExpiresAt?: string | null;
  offeredToMe?: boolean;
  assignedToMe?: boolean;
  canTakeOver?: boolean;
  createdAt: string;
}

export interface CookLoadEntryDTO {
  assignmentId?: string;
  kotId?: string;
  kotNumber?: string;
  orderId?: string;
  title: string;
  targetLabel: string;
  weight: number;
  acceptedAt?: string;
  isUnknownJob: boolean;
}

export interface CookBoardResponseDTO {
  cookId: string;
  cookName: string;
  serverTime: string;
  bundleVersion: string;
  status: StaffStatusDTO;
  load: StaffLoadDTO & {
    items: CookLoadEntryDTO[];
    unknownJobs: CookLoadEntryDTO[];
    hasMismatch: boolean;
  };
  incomingForYou: KotDTO[];
  preparingMine: KotDTO[];
  readyForPickup: KotDTO[];
  allKitchen: KotDTO[];
  timerThresholds: {
    amberMinutes: number;
    redMinutes: number;
  };
}

export interface OrderDTO {
  id: string;
  orderNumber: string;
  source?: "waiter" | "reception" | "guest_portal";
  type?: "food" | "room_items";
  targetType: "room" | "table" | "takeaway";
  roomNumber?: string;
  tableNumber?: string;
  guestName?: string;
  placedBy?: string;
  placedByName?: string;
  status: "pending_approval" | "placed" | "preparing" | "ready" | "delivered" | "cancelled" | "approved" | "in_kitchen" | "settled" | "new" | "on_hold" | "confirmed" | "waiter_assigned" | "on_the_way" | "rejected";
  approvalStatus?: "pending" | "approved" | "declined";
  approvedBy?: string;
  approvedAt?: string;
  holdReason?: string | null;
  holdUntil?: string | null;
  cancelReason?: string | null;
  cancelTellGuest?: string | null;
  confirmedBy?: string | null;
  confirmedAt?: string | null;
  assignedWaiterId?: string | null;
  assignedWaiterName?: string | null;
  waiterAssignedAt?: string | null;
  readyAt?: string | null;
  pickedUpAt?: string | null;
  deliveredAt?: string | null;
  kitchenNotes?: string;
  verificationStatus?: "verified" | "mismatch" | null;
  typedName?: string | null;
  realLeadGuestName?: string | null;
  inHouseMobile?: string | null;
  callConfirmedBy?: string | null;
  callConfirmedAt?: string | null;
  guestSessionId?: string | null;
  trackingId?: string | null;
  paymentChoice?: GuestPaymentChoice | null;
  highValueFlag?: boolean;
  fraudFlags?: string[];
  guestRating?: number | null;
  guestFeedback?: string | null;
  rejectionReason?: string | null;
  isUnoccupiedRoomRequest?: boolean;
  expiresAt?: string | null;
  items: {
    menuItemId?: string;
    name: string;
    quantity: number;
    modifiers?: string[];
    notes?: string;
    unitPricePaise: number;
    totalPaise: number;
  }[];
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  paymentStatus: string;
  createdAt: string;
}

// Formats currency paise into INR string, e.g. 250000 -> ₹2,500.00
export function formatPaiseToINR(paise: number | bigint): string {
  const numeric = typeof paise === "bigint" ? Number(paise) : paise;
  const rupees = numeric / 100;
  return "₹" + rupees.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

// Stage 6 Models: Check-out, Folio & Tax Invoicing
export interface InvoiceItemDTO {
  description: string;
  subtext?: string;
  ratePaise: number;
  quantity: number;
  amountPaise: number;
  taxRatePercent?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  sacCode?: string;
  appliedGstin?: string;
}

export interface InvoiceDTO {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerMobile: string;
  customerEmail?: string | null;
  customerGstin?: string | null;
  noOfPax: string;
  totalRooms: string;
  gstin: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  items: InvoiceItemDTO[];
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  advancePaise: number;
  guestChargesPaise: number;
  cancellationChargesPaise: number;
  roundOffPaise?: number;
  totalReceiptPaise: number;
  totalInWords: string;
  paymentMode: string;
  paymentReference?: string | null;
  splitPayment?: SplitPaymentBreakdown | null;
  hotelName: string;
  hotelAddress: string;
  hotelPhones: string;
  hotelEmail: string;
  hotelGstin: string;
  checkoutTime: string;
  logoUrl?: string;
  registrationType?: GstRegistrationType;
  gstRateMode?: GstRateMode;
  isWithoutGst?: boolean;
  documentTitle?: "GST INVOICE" | "TAX INVOICE" | "BILL OF SUPPLY" | "INVOICE" | string;
  disclaimer?: string;
  emailStatus?: string;
  verifyToken?: string;
}

export interface SettleBillPayload {
  stayId: string;
  customerName?: string;
  customerMobile?: string;
  customerEmail?: string;
  saveEmailToGuestProfile?: boolean;
  customerGstin?: string;
  noOfPax?: string;
  gstMode?: "auto" | "5" | "12" | "18" | "0";
  gstOverridePercent?: number | null;
  paymentMode: "cash" | "upi" | "card" | "multi" | "split";
  paymentReference?: string;
  splitPayment?: SplitPaymentBreakdown;
  advanceDeductedPaise?: number;
  extraCharges?: {
    description: string;
    ratePaise: number;
    quantity: number;
    taxRatePercent?: number;
  }[];
}

// Stage 4 Models: Alarms & Realtime Notifications
export type AlarmCategory = "order" | "housekeeping" | "front_desk" | "emergency" | "name_mismatch";
export type AlarmUrgency = "low" | "medium" | "high" | "critical";
export type AlarmStatus = "active" | "claimed" | "resolved" | "cancelled";

export type AlarmType =
  | "new_guest_order"
  | "order_held_reminder"
  | "order_for_waiter"
  | "order_for_kitchen"
  | "ready_for_pickup"
  | "housekeeping_checkout"
  | "housekeeping_request"
  | "housekeeping_emergency"
  | "order_out_of_stock"
  | "maintenance_issue"
  | "order"
  | "name_mismatch"
  | "emergency"
  | "front_desk";

export interface AlarmDTO {
  id: string;
  title: string;
  description: string;
  category: AlarmCategory;
  alarmType?: AlarmType;
  urgency: AlarmUrgency;
  targetRoles: string[];
  roomNumber?: string;
  tableNumber?: string;
  targetType?: "room" | "table" | "takeaway";
  placedBy?: string;
  triggeredBy?: string;
  orderId?: string;
  kotId?: string;
  itemsSummary?: string;
  status: AlarmStatus;
  claimedBy?: string;
  claimedByName?: string;
  claimedAt?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  escalationLevel: number;
  offeredToUserId?: string;
  offerId?: string;
  expiresAt?: string;
  idempotencyKey?: string;
  seenBy?: string[];
  seenAt?: string;
  snoozeUntil?: string;
  decisionReason?: string;
  jobStateAtTrigger?: string;
  deliveryMode?: "ring_critical" | "ring_urgent" | "chime_normal" | "silent";
  burstCount?: number;
  alsoAlertedNames?: string[];
  isOwnOrder?: boolean;
  isTest?: boolean;
  createdAt: string;
}

export interface CreateAlarmPayload {
  title: string;
  description: string;
  category: AlarmCategory;
  alarmType?: AlarmType;
  urgency?: AlarmUrgency;
  targetRoles?: string[];
  offeredToUserId?: string;
  offerId?: string;
  expiresAt?: string;
  roomNumber?: string;
  tableNumber?: string;
  targetType?: "room" | "table" | "takeaway";
  placedBy?: string;
  triggeredBy?: string;
  orderId?: string;
  kotId?: string;
  itemsSummary?: string;
  idempotencyKey?: string;
  decisionReason?: string;
  jobStateAtTrigger?: string;
  alsoAlertedNames?: string[];
  isOwnOrder?: boolean;
  isTest?: boolean;
}

export interface AlarmEventPayload {
  type: "alarm_created" | "alarm_claimed" | "alarm_silenced" | "alarm_taken" | "alarm_escalated" | "alarm_resolved" | "alarm_seen" | "kitchen_updated";
  alarm: AlarmDTO;
  targetUserIds?: string[];
  message?: string;
}

export interface AlarmLogEntryDTO {
  id: string;
  title: string;
  alarmType?: string | null;
  category: string;
  urgency: string;
  recipientLabel: string;
  recipientIds: string[];
  decisionReason: string;
  jobStateAtTrigger: string;
  createdAt: string;
  durationSec: number;
  outcome: "accepted" | "rejected" | "seen" | "cancelled" | "timed_out" | "resolved" | "active";
  unnecessaryFlags: string[];
  isUnnecessary: boolean;
}

export interface AlarmLogResponseDTO {
  entries: AlarmLogEntryDTO[];
  summary: {
    total: number;
    unnecessaryCount: number;
    countsPerDay: { date: string; total: number; unnecessary: number }[];
    countsPerType: { type: string; total: number; unnecessary: number }[];
    topCauses: { cause: string; count: number }[];
  };
}

// Housekeeping & Shifts
export interface HousekeepingTaskDTO {
  id: string;
  roomNumber: string;
  type: "checkout_clean" | "guest_request" | "maintenance_issue";
  priority: "normal" | "priority" | "emergency";
  neededBy?: string | null;
  note?: string | null;
  photoUrl?: string | null;
  checklist?: Record<string, boolean>;
  status: "to_do" | "in_progress" | "done";
  acceptedBy?: string | null;
  acceptedByName?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  source: "checkout" | "staff" | "housekeeper";
  inspectedBy?: string | null;
  inspectedByName?: string | null;
  inspectionStatus?: "approved" | "reclean_needed" | null;
  inspectedAt?: string | null;
  inspectionNotes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StaffShiftDTO {
  userId: string;
  onDuty: boolean;
  lastToggledAt: string;
}

export interface StaffServiceRequestDTO {
  id: string;
  roomNumber: string;
  requestedBy: string;
  requestedByName: string;
  type: "cleaning" | "towels" | "water" | "extra_bed" | "amenities" | "laundry" | "other" | "emergency";
  note?: string | null;
  status: "pending" | "claimed" | "completed";
  createdAt: string;
}

// Guest Food Ordering Portal Models (No QR Tokens, Room + Name Confirmation)
export type GuestVerificationStatus = "verified" | "mismatch";
export type GuestPaymentChoice = "room_bill" | "pay_now";

export interface GuestPortalConfigDTO {
  requireMobileLast4: boolean;
  receptionPhone: string;
  turnstileSiteKey: string | null;
  highValueThresholdPaise: number;
  maxItemsPerOrder: number;
  maxOrderValuePaise: number;
  portalEnabled?: boolean;
  onlinePaymentsEnabled?: boolean;
  orderingHours?: { start: string; end: string };
  hotelName?: string;
  hotelAddress?: string;
  logoUrl?: string | null;
  tagline?: string;
  gstPricingMode?: "inclusive" | "exclusive";
  hookahNoticeEnabled?: boolean;
}

export interface GuestSessionCreatePayload {
  roomNumber: string;
  guestName: string;
  mobileLast4?: string;
  deviceId?: string;
  turnstileToken?: string;
  companyFax?: string;
}

export interface GuestSessionDTO {
  sessionId: string;
  sessionFallbackToken?: string;
  roomNumberEntered: string;
  enteredName: string;
  verificationStatus: "verified" | "not_verified";
  message: string | null;
  turnstileRequired?: boolean;
  paused?: boolean;
}

export interface GuestOrderItemSummary {
  menuItemId?: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  totalPaise: number;
}

export interface GuestOrderDTO {
  id: string;
  trackingId: string;
  orderNumber: string;
  type?: "food" | "room_items";
  roomNumber: string;
  status: string;
  approvalStatus?: string | null;
  holdReason?: string | null;
  cancelTellGuest?: string | null;
  assignedWaiterName?: string | null;
  etaMinutes?: number | null;
  guestRating?: number | null;
  guestFeedback?: string | null;
  paymentChoice: GuestPaymentChoice;
  paymentStatus: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  rejectionReason?: string | null;
  items: GuestOrderItemSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface RoomItemCatalogueDTO {
  id: string;
  name: string;
  nameHi?: string;
  photoUrl?: string;
  limitPerRequest: number;
  isFree: boolean;
  ratePaise: number;
  taxCategoryId: string;
  sacCode: string;
  gstPercent: number;
  active: boolean;
  sortOrder: number;
}

export interface GuestCheckoutOrderPayload {
  roomNumber: string;
  guestName: string;
  mobileLast4?: string;
  paymentChoice: GuestPaymentChoice;
  type?: "food" | "room_items";
  items: Array<{
    menuItemId: string;
    quantity: number;
    modifiers?: string[];
    notes?: string;
  }>;
  kitchenNotes?: string;
  companyFax?: string;
  turnstileToken?: string;
  deviceId?: string;
}

export interface RazorpayOrderDTO {
  id: string;
  amountPaise: number;
  currency: string;
  receipt: string;
  status: string;
  keyId: string;
}

export interface RazorpayVerifyPayload {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  orderId?: string;
}

// Stage 8 Models: Public Online Booking & Reservations Engine
export interface PublicAvailabilityQuery {
  checkInDate: string;
  checkOutDate: string;
  roomTypeId?: string;
  adults?: number;
  children?: number;
}

export interface PublicRoomAvailabilityDTO {
  roomTypeId: string;
  roomTypeName: string;
  description: string;
  baseRatePaise: number;
  gstPercent: number;
  maxOccupancy: number;
  availableRoomsCount: number;
  availableRoomNumbers: string[];
  totalNights: number;
  totalRoomRentPaise: number;
  gstAmountPaise: number;
  grandTotalPaise: number;
  requiredAdvancePaise: number;
}

export interface CreateOnlineBookingPayload {
  checkInDate: string;
  checkOutDate: string;
  roomTypeId: string;
  guestName: string;
  mobile: string;
  email?: string;
  adults: number;
  children?: number;
  specialRequests?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
}

export interface BookingConfirmationDTO {
  bookingId: string;
  bookingReference: string;
  hotelName: string;
  hotelAddress: string;
  hotelPhones: string;
  hotelEmail: string;
  roomNumber: string;
  roomTypeName: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  guestName: string;
  mobile: string;
  email?: string;
  adults: number;
  children: number;
  grandTotalPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
  paymentMode: string;
  status: "confirmed";
  createdAt: string;
}

// User auth schemas
export const LoginInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  totpCode: z.string().length(6).optional()
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const AuthUserSchema = z.object({
  id: z.string(),
  username: z.string().optional(),
  email: z.string().email(),
  mobile: z.string().nullable().optional(),
  fullName: z.string(),
  role: RoleNameEnum,
  permissions: z.array(z.string()),
  leadCook: z.boolean().optional(),
  totpEnabled: z.boolean(),
  mustChangePassword: z.boolean().optional(),
  mustEnroll2FA: z.boolean().optional(),
  isActive: z.boolean()
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

// Stage 9: Reports & Analytics Schemas
export interface DailyCollectionEntryDTO {
  id: string;
  source: "invoice" | "pos_order" | "advance" | "group_payment" | "external_payment";
  sourceLabel: string;
  reference: string;
  party: string;
  paymentMode: string;
  amountPaise: number;
  recordedAt: string;
}

export interface DailyFlashReportDTO {
  date: string;
  totalRooms: number;
  occupiedRooms: number;
  availableRooms: number;
  maintenanceRooms: number;
  dirtyRooms: number;
  occupancyPercent: number;
  adrPaise: number;
  revparPaise: number;
  revenue: {
    roomAccommodationPaise: number;
    restaurantFoodPaise: number;
    extraChargesPaise: number;
    totalRevenuePaise: number;
  };
  collections: {
    cashPaise: number;
    upiPaise: number;
    cardPaise: number;
    totalCollectionsPaise: number;
  };
  collectionEntries?: DailyCollectionEntryDTO[];
  staysCount: {
    activeStays: number;
    checkinsToday: number;
    checkoutsToday: number;
  };
}

export interface GstInvoiceSummaryItem {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  guestName: string;
  customerGstin?: string | null;
  roomNumber: string;
  accommodationTaxablePaise: number;
  accommodationGstPercent: number;
  accommodationGstPaise: number;
  foodTaxablePaise: number;
  foodGstPercent: number;
  foodGstPaise: number;
  totalTaxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalGstPaise: number;
  totalInvoicePaise: number;
  settlementMode: string;
}

export interface GstComplianceReportDTO {
  startDate: string;
  endDate: string;
  hotelGstin: string;
  legalEntityName: string;
  invoicesCount: number;
  totals: {
    accommodationTaxablePaise: number;
    accommodationGstPaise: number;
    foodTaxablePaise: number;
    foodGstPaise: number;
    totalTaxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    totalGstPaise: number;
    grandTotalPaise: number;
  };
  invoices: GstInvoiceSummaryItem[];
}

export interface MenuItemAnalytics {
  name: string;
  categoryName: string;
  quantitySold: number;
  revenuePaise: number;
}

export interface PosAnalyticsDTO {
  startDate: string;
  endDate: string;
  totalOrdersCount: number;
  totalRevenuePaise: number;
  totalTaxableRevenuePaise?: number;
  totalGstPaise?: number;
  roomServiceCount: number;
  roomServiceRevenuePaise: number;
  directDineInCount: number;
  directDineInRevenuePaise: number;
  openTableOrdersCount?: number;
  openTableOrdersPaise?: number;
  openTableOrders?: Array<{
    id: string;
    orderNumber: string;
    targetType: string;
    tableNumber?: string | null;
    status: string;
    paymentStatus: string;
    totalPaise: number;
    createdAt: string;
    itemsSummary: string;
  }>;
  billedInvoiceFoodTaxablePaise?: number;
  billedInvoiceFoodGstPaise?: number;
  billedInvoiceFoodGrossPaise?: number;
  additionalInvoiceFoodGrossPaise?: number;
  topSellingItems: MenuItemAnalytics[];
}

// Online Bookings Types
export const OnlineBookingStatusEnum = z.enum([
  "new",
  "pending",
  "under_review",
  "accepted",
  "confirmed",
  "id_pending",
  "ready_for_arrival",
  "checked_in",
  "checked_out",
  "rejected",
  "expired",
  "cancelled",
  "no_show"
]);
export type OnlineBookingStatus = z.infer<typeof OnlineBookingStatusEnum>;

export type OnlineBookingSource = "website" | "phone" | "manual" | "goibibo" | "makemytrip" | "ota";
export type OnlineBookingPaymentStatus = "pay_at_hotel" | "advance_paid" | "fully_paid" | "refund_pending" | "refunded";
export type BookingGuestRole = "Lead" | "Adult" | "Child";
export type BookingGuestIdStatus = "missing" | "uploaded" | "verified" | "rejected";

export interface BookingStatusHistoryItem {
  id: string;
  fromStatus: OnlineBookingStatus;
  toStatus: OnlineBookingStatus;
  changedBy: string;
  changedByName?: string;
  reason?: string | null;
  createdAt: string;
}

export interface BookingGuestDTO {
  id: string;
  bookingRequestId: string;
  role: BookingGuestRole;
  name: string;
  dateOfBirth?: string | null;
  age?: number | null;
  gender?: string | null;
  nationality: string;
  passportNumber?: string | null;
  visaNumber?: string | null;
  visaExpiryDate?: string | null;
  idStatus: BookingGuestIdStatus;
  idDocument?: BookingIdDocumentDTO | null;
}

export interface BookingIdDocumentDTO {
  id: string;
  bookingGuestId: string;
  idType: string;
  idNumberMasked: string;
  vaultOriginalKey: string;
  vaultCroppedKey: string;
  ocrConfidence?: number | null;
  ocrRawData?: Record<string, any> | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  rejectionReason?: string | null;
  previewUrl?: string;
}

export interface OnlineBookingRequestDTO {
  id: string;
  reference: string; // BK-YYYYMMDD-XXXX
  externalReference?: string | null;
  source: OnlineBookingSource;
  status: OnlineBookingStatus;
  guestName: string;
  guestMobile: string;
  guestEmail?: string | null;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  requestedRoomTypeId: string;
  requestedRoomTypeName: string;
  assignedRoomId?: string | null;
  assignedRoomNumber?: string | null;
  assignedReservationId?: string | null;
  adults: number;
  children: number;
  specialRequests?: string | null;
  quotedBaseRatePaise: number;
  quotedGstPercent: number;
  quotedTotalPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
  paymentStatus: OnlineBookingPaymentStatus;
  paymentReference?: string | null;
  cancellationPolicySnapshot?: string | null;
  rejectionReason?: string | null;
  handledByUserId?: string | null;
  handledByUserName?: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  guests?: BookingGuestDTO[];
  statusHistory?: BookingStatusHistoryItem[];
  preArrivalToken?: string;
}

export interface AcceptBookingPayload {
  assignedRoomId: string;
  upgradeDowngradeReason?: string;
  managerPin?: string;
}

export interface RejectBookingPayload {
  reason: string;
}

export interface PreArrivalSubmitPayload {
  consentObtained: boolean;
  guests: {
    guestId?: string;
    role: BookingGuestRole;
    name: string;
    dateOfBirth?: string;
    gender?: string;
    nationality?: string;
    passportNumber?: string;
    visaNumber?: string;
    visaExpiryDate?: string;
    idType?: string;
    idNumber?: string;
    imageBase64?: string;
  }[];
}

// Export GST Engine
export * from "./tax/gst-engine.js";

// ==========================================
// AVAILABILITY CALENDAR & DATE ALERTS TYPES
// ==========================================

export type RoomBlockReason = "owner_use" | "maintenance" | "renovation" | "event" | "other";

export interface RoomBlockDTO {
  id: string;
  roomId: string;
  roomNumber: string;
  floor?: number;
  roomTypeId?: string;
  roomTypeName?: string;
  checkInDate: string;
  checkOutDate: string;
  reason: RoomBlockReason;
  note?: string | null;
  createdBy: string;
  createdByName?: string | null;
  createdAt: string;
}

export interface CreateRoomBlockPayload {
  roomId: string;
  checkInDate: string;
  checkOutDate: string;
  reason: RoomBlockReason;
  note?: string;
}

export type CalendarAlertType =
  | "occupancy_high"
  | "pending_waiting_too_long"
  | "pending_competing"
  | "duplicate_guest_bookings"
  | "arrival_today_room_unready"
  | "conflict"
  | "maintenance_overlap"
  | "nearly_full"
  | "fully_booked"
  | "sla_breach"
  | "competing_requests"
  | "duplicate_guest"
  | "arrival_room_dirty"
  | "arrival_id_pending"
  | "unusual_dates"
  | "overbooking_risk";

export type CalendarAlertSeverity = "critical" | "warning" | "info";
export type CalendarAlertStatus = "open" | "acknowledged" | "snoozed" | "resolved";

export interface CalendarAlertDTO {
  id: string;
  alertType: CalendarAlertType;
  severity: CalendarAlertSeverity;
  startDate: string;
  endDate: string;
  roomId?: string | null;
  roomNumber?: string | null;
  bookingReference?: string | null;
  reservationId?: string | null;
  onlineBookingId?: string | null;
  title: string;
  message: string;
  actionLabel?: string | null;
  actionUrl?: string | null;
  status: CalendarAlertStatus;
  snoozedUntil?: string | null;
  acknowledgedBy?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CalendarBarStatus =
  | "available"
  | "confirmed"
  | "pending"
  | "checked_in"
  | "blocked"
  | "maintenance"
  | "conflict";

export interface TapeChartBookingBarDTO {
  totalPricePaise?: number;
  isConflict?: boolean;
  conflictDetails?: any;
  id: string;
  reservationId?: string | null;
  onlineBookingId?: string | null;
  blockId?: string | null;
  guestName: string;
  guestMobile?: string | null;
  guestEmail?: string | null;
  bookingReference: string;
  source: string; // 'website' | 'reception' | 'phone' | 'corporate'
  status: CalendarBarStatus;
  statusCode?: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomId: string;
  roomNumber: string;
  hasConflict?: boolean;
  conflictReason?: string | null;
  alertSeverity?: CalendarAlertSeverity | null;
  isTest?: boolean;
  [key: string]: any;
}

export interface TapeChartRoomDTO {
  roomId?: string;
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  roomTypeName: string;
  baseRatePaise: number;
  basePricePaise?: number;
  currentStatus: string;
  bars: TapeChartBookingBarDTO[];
  [key: string]: any;
}

export interface MonthDaySummaryDTO {
  availableRooms?: number;
  blockedRooms?: number;
  date: string;
  totalRooms: number;
  occupiedRooms: number;
  occupancyPercent: number;
  arrivalsCount: number;
  departuresCount: number;
  stayOverCount: number;
  hasCriticalAlert?: boolean;
  hasWarningAlert?: boolean;
  freeRoomsByType: Record<string, number>;
  [key: string]: any;
}

export interface CalendarDataResponseDTO {
  totalRooms?: number;
  success: boolean;
  startDate: string;
  endDate: string;
  dates: string[];
  rooms: TapeChartRoomDTO[];
  monthSummary: Record<string, MonthDaySummaryDTO>;
  monthSummaries?: Record<string, MonthDaySummaryDTO>;
  alerts: CalendarAlertDTO[];
  holdPendingEnabled: boolean;
  holdPendingHours: number;
  [key: string]: any;
}

export interface ConfirmWebsiteBookingPayload {
  finalPricePaise?: number;
  roomChangeReason?: string;
  roomId: string;
  upgradeDowngradeReason?: string;
  note?: string;
  gstRateMode?: GstRateMode;
  gstOverridePercent?: number | null;
}

export interface CancelWebsiteBookingPayload {
  flagForRefund?: boolean;
  reason: string;
  note?: string;
  flagRefund?: boolean;
}

export interface MoveBookingPayload {
  targetRoomId?: string;
  targetCheckInDate?: string;
  targetCheckOutDate?: string;
  newPricePaise?: number;
  newRoomId: string;
  newCheckInDate?: string;
  newCheckOutDate?: string;
  reason?: string;
}

// --- Check-out Dates, Extensions & Reminder Engine Types ---

export interface LateCheckoutFeeBand {
  id: string;
  maxHour: string; // e.g. "12:00", "15:00", "23:59"
  chargeType: "flat" | "percent";
  value: number; // paise for flat, percentage (e.g. 50, 100) for percent
  label: string; // e.g. "Up to 12:00 PM (Half-day)", "After 15:00 (Full-day)"
  requiresManagerApprovalAbovePaise?: number;
}

export interface ReminderStepConfig {
  step: 1 | 2 | 3 | 4;
  name: string;
  enabled: boolean;
  timeOrOffset: string; // e.g. "18:00", "07:30", "-30m", "+15m"
  channels: ("whatsapp" | "email")[];
  templateEn: string;
  templateHi: string;
}

export interface CheckoutRemindersSettings {
  standardCheckoutTime: string; // default "09:30"
  standardCheckinTime: string;  // default "12:00"
  minimumStayNights: number;    // default 1
  maximumStayNights: number;    // default 30
  dayUseEnabled: boolean;       // default false
  openStayEnabled: boolean;      // default false
  earlyCheckoutPolicy: "charge_as_booked" | "refund_by_policy";
  lateCheckoutFeeBands: LateCheckoutFeeBand[];
  lateCheckoutManagerThresholdPaise: number;
  steps: ReminderStepConfig[];
  quietHoursStart: string; // default "21:30"
  quietHoursEnd: string;   // default "06:30"
  overdueGraceMinutes: number; // default 15
  staffAlertEveningTime: string; // default "17:00"
  staffAlertMorningTime: string; // default "06:30"
  housekeepingAdvanceHours: number; // default 2
  overdueEscalationMinutes: number; // default 60
  guestRequestLinkEnabled: boolean; // default true
}

export interface StayChangeDTO {
  id: string;
  stayId: string;
  changedBy: string;
  changedByName?: string;
  changeType: "extension" | "early_checkout" | "late_checkout" | "date_correction";
  oldCheckInAt?: string;
  newCheckInAt?: string;
  oldCheckOutAt: string;
  newCheckOutAt: string;
  nightsDelta: number;
  feePaise: number;
  taxPaise: number;
  reason: string;
  managerOverride: boolean;
  createdAt: string;
}

export interface CheckoutReminderDTO {
  id: string;
  stayId: string;
  step: 1 | 2 | 3 | 4;
  channel: "whatsapp" | "email";
  dueAt: string;
  sentAt?: string;
  status: "queued" | "sent" | "skipped" | "failed";
  skipReason?: "quiet_hours" | "do_not_message" | "no_contact" | "already_checked_out";
  errorSummary?: string;
  messageId?: string;
  leadGuestName?: string;
  roomNumber?: string;
  createdAt: string;
}

export interface ExtensionRequestDTO {
  id: string;
  stayId: string;
  roomNumber: string;
  guestName: string;
  token: string;
  requestType: "extension" | "late_checkout";
  currentCheckOutDate: string;
  currentCheckOutTime: string;
  requestedCheckOutDate?: string;
  requestedCheckOutTime?: string;
  guestNotes?: string;
  status: "pending" | "approved" | "declined" | "expired";
  decidedBy?: string;
  decidedByName?: string;
  decisionReason?: string;
  extraFeePaise?: number;
  createdAt: string;
  expiresAt: string;
}

export interface RoomAvailabilityCheckResult {
  available: boolean;
  conflicts: {
    type: "reservation" | "block" | "stay";
    id: string;
    description: string;
    startDate: string;
    endDate: string;
  }[];
  maxAvailableCheckOutDate?: string;
}

export interface ExtendStayPayload {
  newCheckOutDate: string;
  reason?: string;
  allowRoomChange?: boolean;
}

export interface LateCheckoutPayload {
  newCheckOutTime: string; // "14:00"
  reason: string;
  customFeePaise?: number;
  managerApproved?: boolean;
}

export * from "./printing/template-a4.js";
export * from "./tax/tax-treatment.js";

export interface EarlyCheckoutPayload {
  reason: string;
  overridePolicy?: "charge_as_booked" | "refund_by_policy";
  managerOverrideReason?: string;
}

export type StayType = "overnight" | "hourly";
export type BillingUnit = "night" | "hour";
export type PriceMode = "rate_plan" | "manual";

export interface HourlySuggestedPrice {
  hours: number;
  pricePaise: number;
}

export interface HourlyStaySettingsDTO {
  enabled: boolean;
  quickDurationsHours: number[];
  minHours: number;
  maxHours: number;
  allowMinutes: boolean;
  suggestedPrices: HourlySuggestedPrice[];
  minPricePaise: number;
  maxPricePaise: number;
  freeStayRequiresManager: boolean;
  cleaningBufferMinutes: number;
  overtimeGraceMinutes: number;
  overtimeHintPerHourPaise: number;
  autoConvertOvertimeBlock: boolean;
  earlyCheckoutPolicy: "no_refund" | "pro_rata_manager";
  staffReminderBeforeMinutes: number;
  staffEscalateOverdueMinutes: number;
  guestReminderEnabled: boolean;
  guestReminderBeforeMinutes: number;
  guestReminderTemplateEn: string;
  guestReminderTemplateHi: string;
  taxCategoryId: string;
  sacCode: string; // TODO: CONFIRM WITH CA
  complianceNote: string; // TODO: CONFIRM WITH LAWYER
}

export interface StayPriceHistoryDTO {
  id: string;
  stayId: string;
  oldAmountPaise: number;
  newAmountPaise: number;
  changedBy: string;
  reason: string;
  createdAt: string;
}

export interface HourlyExtensionDTO {
  id: string;
  stayId: string;
  extraHours: number;
  extraMinutes: number;
  pricePaise: number;
  gstMode: "inclusive" | "exclusive";
  previousCheckOutAt: string;
  newCheckOutAt: string;
  createdBy: string;
  reason?: string | null;
  createdAt: string;
}

export interface HourlyStayReportDTO {
  fromDate: string;
  toDate: string;
  totalHourlyStays: number;
  totalHoursSold: number;
  totalRevenuePaise: number;
  averagePricePerHourPaise: number;
  extensionsCount: number;
  overdueCount: number;
  conversionsToOvernightCount: number;
  byDay: {
    date: string;
    stays: number;
    hoursSold: number;
    revenuePaise: number;
  }[];
  byRoom: {
    roomNumber: string;
    stays: number;
    hoursSold: number;
    revenuePaise: number;
  }[];
  reconciledInvoiceTotalPaise: number;
  reconciledPaymentTotalPaise: number;
}

// Smart Job Routing (Busy / Free) Types
export type StaffAvailabilityStatus = "OFF_DUTY" | "AVAILABLE" | "BUSY" | "ON_BREAK";
export type StaffRejectReason = "out_of_stock" | "with_another_guest" | "other";

export type RoutingJobType =
  | "guest_order_waiter"
  | "kitchen_ticket"
  | "ready_for_pickup"
  | "housekeeping_clean"
  | "housekeeping_delivery"
  | "housekeeping_service"
  | "manager_approval"
  | "manager_alert"
  | "emergency";

export type WorkQueuePriority = "emergency" | "priority" | "high" | "normal";
export type WorkQueueStatus = "queued" | "offered" | "assigned" | "completed" | "cancelled";
export type JobOfferStatus = "offered" | "accepted" | "rejected" | "expired" | "cancelled";
export type JobAssignmentStatus = "active" | "finished" | "reassigned" | "released";

export interface RoutingSettingsDTO {
  managerHasReceptionPermissions: boolean;
  preferLeadCookOnEqualLoad: boolean;
  housekeepingDispatchMode?: "one_at_a_time" | "ring_both";
  dispatchModeByRole?: {
    housekeeping: "ring_together" | "one_at_a_time";
    waiter: "ring_together" | "one_at_a_time";
    cook: "ring_together" | "one_at_a_time";
  };
  dispatchModeByJobType?: Partial<Record<RoutingJobType, "ring_together" | "one_at_a_time">>;
  busyStaffBehavior?: "silent_notification" | "ring" | "nothing";
  pickupDispatchRule?: "everyone_at_once" | "owner_first";
  staggerFewerJobsSec?: number;
  capacities: {
    waiter: number;
    cook: number;
    housekeeping: number;
  };
  weights: {
    waiterInKitchen: number;
    waiterCarrying: number;
    cookTicket: number;
    housekeepingCleaning: number;
    housekeepingDelivery: number;
  };
  offerTimeoutsSec: {
    waiter: number;
    cook: number;
    housekeeping: number;
    manager: number;
    pickupOwner: number;
  };
  queueAlertManagerSec: number;
  queueEscalateOwnerSec: number;
  voiceCallFallbackSec: number;
  heartbeatStaleMinutes: number;
  breakAutoReleaseMinutes: number;
  housekeepingPriorityArrivalMinutes: number;
  ringAllIfAllBusyEnabled: boolean;
  ringAllAfterSec: number;
  ownerQuietHours: {
    enabled: boolean;
    start: string; // HH:mm
    end: string;   // HH:mm
  };
  ownerAlwaysNotify: boolean;
  kitchenTimers: {
    amberMinutes: number;
    redMinutes: number;
  };
  alarmRules: {
    maxCriticalRingSec: number;
    urgentRingSec: number;
    seenReminderSec: number;
    burstWindowSec: number;
    perPersonCooldownSec: number;
    orphanOfferMaxMinutes: number;
    orphanJobMaxMinutes: number;
    quietHoursOwnerOnly: boolean;
  };
}

export const DEFAULT_ROUTING_SETTINGS: RoutingSettingsDTO = {
  managerHasReceptionPermissions: true,
  preferLeadCookOnEqualLoad: true,
  housekeepingDispatchMode: "ring_both",
  dispatchModeByRole: {
    housekeeping: "ring_together",
    waiter: "ring_together",
    cook: "ring_together"
  },
  dispatchModeByJobType: {},
  busyStaffBehavior: "silent_notification",
  pickupDispatchRule: "everyone_at_once",
  staggerFewerJobsSec: 0,
  capacities: {
    waiter: 3,
    cook: 4,
    housekeeping: 1
  },
  weights: {
    waiterInKitchen: 0.3,
    waiterCarrying: 1.0,
    cookTicket: 1.0,
    housekeepingCleaning: 1.0,
    housekeepingDelivery: 0.3
  },
  offerTimeoutsSec: {
    waiter: 30,
    cook: 20,
    housekeeping: 30,
    manager: 60,
    pickupOwner: 20
  },
  queueAlertManagerSec: 60,
  queueEscalateOwnerSec: 180,
  voiceCallFallbackSec: 180,
  heartbeatStaleMinutes: 20,
  breakAutoReleaseMinutes: 15,
  housekeepingPriorityArrivalMinutes: 60,
  ringAllIfAllBusyEnabled: false,
  ringAllAfterSec: 60,
  ownerQuietHours: {
    enabled: true,
    start: "23:00",
    end: "07:00"
  },
  ownerAlwaysNotify: false,
  kitchenTimers: {
    amberMinutes: 10,
    redMinutes: 20
  },
  alarmRules: {
    maxCriticalRingSec: 120,
    urgentRingSec: 30,
    seenReminderSec: 60,
    burstWindowSec: 30,
    perPersonCooldownSec: 10,
    orphanOfferMaxMinutes: 5,
    orphanJobMaxMinutes: 120,
    quietHoursOwnerOnly: true
  }
};

export interface StaffStatusDTO {
  userId: string;
  onDuty: boolean;
  status: StaffAvailabilityStatus;
  manualFlag: boolean;
  since: string;
  setBy: string;
  setByName?: string | null;
  breakExpiresAt?: string | null;
  lastHeartbeatAt?: string | null;
  androidReady: boolean;
  readinessIssues: string[];
  unreachable: boolean;
  lastJobFinishedAt?: string | null;
  lastAssignedAt?: string | null;
}

export interface StaffLoadDTO {
  userId: string;
  role: RoleName;
  currentLoad: number;
  capacity: number;
  isCarryingOrder: boolean;
  activeJobCount: number;
  updatedAt: string;
}

export interface JobOfferDTO {
  id: string;
  jobId: string;
  step: number;
  userId: string;
  userName?: string;
  alarmId: string;
  status: JobOfferStatus;
  reason?: string | null;
  offeredAt: string;
  expiresAt: string;
  respondedAt?: string | null;
  takenByUserId?: string | null;
  takenByName?: string | null;
  takenAt?: string | null;
  isOwnOrder?: boolean;
  alsoAlertedNames?: string[];
  silentOnly?: boolean;
}

export interface JobAssignmentDTO {
  id: string;
  jobId: string;
  jobType: RoutingJobType;
  subjectType: string;
  subjectId: string;
  userId: string;
  userName?: string;
  weight: number;
  status: JobAssignmentStatus;
  acceptedAt: string;
  finishedAt?: string | null;
  reassignedReason?: string | null;
  title?: string;
  roomNumber?: string;
  tableNumber?: string;
}

export interface WorkQueueItemDTO {
  id: string;
  jobType: RoutingJobType;
  targetRole: RoleName;
  subjectType: string;
  subjectId: string;
  weight: number;
  priority: WorkQueuePriority;
  priorityRank: number;
  preferredUserId?: string | null;
  status: WorkQueueStatus;
  escalationLevel: number;
  currentStep: number;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface TeamBoardMemberDTO {
  userId: string;
  fullName: string;
  role: RoleName;
  status: StaffAvailabilityStatus;
  onDuty: boolean;
  manualFlag: boolean;
  since: string;
  setBy: string;
  setByName?: string | null;
  breakExpiresAt?: string | null;
  unreachable: boolean;
  androidReady: boolean;
  readinessIssues: string[];
  lastHeartbeatAt?: string | null;
  currentLoad: number;
  capacity: number;
  isCarryingOrder: boolean;
  activeJobs: JobAssignmentDTO[];
  jobsDoneToday: number;
  avgAcceptSeconds: number | null;
  rejectsToday: number;
  repeatedRejectsWarning: boolean;
}

export interface TeamBoardResponseDTO {
  members: TeamBoardMemberDTO[];
  queue: WorkQueueItemDTO[];
  activeOffers: JobOfferDTO[];
  settings: RoutingSettingsDTO;
  serverTime: string;
}

export * from "./group-bookings.js";
export * from "./group-bookings-v2.js";
export * from "./tax/gst-rules.js";
export * from "./calendar-2027.js";
export * from "./guest-menu-images.js";

export type ReportsOtpChannel = "gmail";

export interface ReportsLockSettingsDTO {
  enabled: boolean;
  channel: ReportsOtpChannel;
  ownerEmail: string;
  unlockDurationMinutes: number;
  requireOtpForOwnerToo: boolean;
}

export interface ReportsLockStatusDTO {
  enabled: boolean;
  locked: boolean;
  unlockedUntil: string | null;
  channel: ReportsOtpChannel;
  maskedDestination: string;
  hasActiveChallenge: boolean;
  challengeExpiresAt: string | null;
  resendAvailableAt: string | null;
}

/**
 * Formats a restaurant table identifier for display.
 * Numeric identifiers ("1", "1A") get "Table " and "MC-*" becomes "Mocktail Counter *",
 * while custom names ("Poolside 1", "VIP Lounge", "Table A") display cleanly as-is.
 */
export function formatTableLabel(tableNumber?: string | null): string {
  const raw = String(tableNumber ?? "").trim();
  if (!raw) return "";
  if (/^mc-/i.test(raw)) {
    return `Mocktail Counter ${raw.slice(3)}`;
  }
  if (/^\d+[a-z]?$/i.test(raw)) {
    return `Table ${raw}`;
  }
  return raw;
}

export interface CheckedInOccupantDTO {
  occupantId: string;
  guestId: string;
  role: string;
  fullName: string;
  mobile: string;
  email?: string | null;
  dob?: string | null;
  age?: number | null;
  gender?: string | null;
  nationality?: string | null;
  address?: string | null;
  idType?: string | null;
  idNumberMasked?: string | null;
  hasIdPhoto: boolean;
  isUnder18: boolean;
  linkedAdultGuestName?: string | null;
}

export interface CheckedInIndividualItemDTO {
  stayId: string;
  roomId: string;
  roomNumber: string;
  roomTypeName: string;
  floor: number;
  stayType: StayType;
  bookingSource: "walk_in" | "reservation" | "online";
  reservationId?: string | null;
  bookingReference?: string | null;
  groupBookingId?: string | null;
  siblingRoomNumbers?: string[];
  checkInDate: string;
  checkOutDate: string;
  checkInAt?: string | null;
  expectedCheckOutAt?: string | null;
  lateCheckoutTime?: string | null;
  nights: number;
  hoursBooked?: number | null;
  overdue: boolean;
  isTodayCheckIn: boolean;
  leadGuest: CheckedInOccupantDTO | null;
  occupants: CheckedInOccupantDTO[];
  paxCount: number;
  rentPerNightPaise: number;
  ratePaise: number;
  discountValue: number;
  discountType?: string | null;
  gstInclusive: boolean;
  gstRateMode: GstRateMode;
  gstOverridePercent: number | null;
  isWithoutGst: boolean;
  gstPercent: number;
  bedChargePaise: number;
  bedChargeMode: "one_time" | "daily";
  otherChargePaise: number;
  otherChargeMode: "one_time" | "daily";
  advancePaidPaise: number;
  paymentMode?: string | null;
  folioTotalPaise: number;
  folioPaidPaise: number;
  folioBalancePaise: number;
  remarks?: string | null;
}

export interface CheckedInGroupRoomDTO {
  roomLineId: string;
  roomId: string;
  roomNumber: string;
  roomTypeName: string;
  status: string;
  stayId?: string | null;
  checkInAt: string;
  checkOutAt: string;
  nights: number;
  appliedRatePaise: number;
  adultsCount: number;
  childrenCount: number;
  extraBed: boolean;
  extraBedChargePaise: number;
  isDriverRoom: boolean;
  roomNote?: string | null;
}

export interface CheckedInGroupGuestDTO {
  id: string;
  guestId?: string | null;
  groupRoomId?: string | null;
  roomNumber?: string | null;
  fullName: string;
  mobile?: string | null;
  email?: string | null;
  dob?: string | null;
  age?: number | null;
  guestCategory: "adult" | "child" | "driver";
  relation?: string | null;
  isLead: boolean;
  isForeignNational: boolean;
  idType?: string | null;
  idNumberMasked?: string | null;
  idVerificationStatus: string;
}

export interface CheckedInGroupItemDTO {
  groupBookingId: string;
  groupCode: string;
  groupName: string;
  purpose: string;
  source: string;
  status: string;
  billToType: "lead_guest" | "company";
  company?: {
    id: string;
    name: string;
    gstin?: string | null;
    billingAddress?: string | null;
  } | null;
  poNumber?: string | null;
  creditTermsDays?: number | null;
  checkInAt: string;
  checkOutAt: string;
  gstRateMode: GstRateMode;
  gstOverridePercent: number | null;
  isWithoutGst: boolean;
  notes?: string | null;
  leadGuest: {
    guestId?: string | null;
    fullName: string;
    mobile: string;
    email?: string | null;
    address?: string | null;
  };
  rooms: CheckedInGroupRoomDTO[];
  guests: CheckedInGroupGuestDTO[];
  checkedInRoomsCount: number;
  totalRoomLines: number;
  totalPax: number;
  isTodayCheckIn: boolean;
  grandTotalPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
}

export interface TodayArrivalItemDTO {
  id: string;
  kind: "individual" | "group" | "online";
  guestName: string;
  mobile: string;
  email?: string | null;
  bookingReference?: string | null;
  groupBookingId?: string | null;
  reservationId?: string | null;
  onlineBookingId?: string | null;
  assignedRoomId?: string | null;
  roomTypeId?: string | null;
  roomNumbers: string[];
  roomTypeNames: string[];
  checkInDate: string;
  checkOutDate: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  nights: number;
  paxCount: number;
  adultsCount: number;
  childrenCount: number;
  status: string;
  source: string;
  ratePerNightPaise: number;
  gstRateMode?: GstRateMode;
  gstRatePercent?: number;
  advancePaidPaise: number;
  estimatedTotalPaise: number;
  alreadyCheckedInRooms?: string[];
  pendingRoomNumbers?: string[];
}

export interface CheckedInListSummaryDTO {
  totalActiveStays: number;
  individualCount: number;
  groupCount: number;
  totalGroupRoomsCheckedIn: number;
  totalGuestsInHouse: number;
  overdueCount: number;
  withoutGstCount: number;
  todayIstDate: string;
  todayCheckedInCount: number;
  todayPendingArrivalsCount: number;
}

export interface CheckedInListResponseDTO {
  summary: CheckedInListSummaryDTO;
  individual: CheckedInIndividualItemDTO[];
  groups: CheckedInGroupItemDTO[];
  todayArrivals: TodayArrivalItemDTO[];
}

export interface UpdateCheckedInGuestInput {
  occupantId?: string;
  guestId?: string;
  role: string;
  fullName: string;
  mobile: string;
  email?: string | null;
  dob?: string | null;
  age?: number | string | null;
  gender?: string | null;
  nationality?: string | null;
  address?: string | null;
  idType?: string | null;
  idNumber?: string | null;
  linkedAdultGuestName?: string | null;
}

export interface UpdateCheckedInStayPayload {
  guests?: UpdateCheckedInGuestInput[];
  checkOutDate?: string;
  checkOutTime?: string;
  gstRateMode?: GstRateMode;
  gstOverridePercent?: number | null;
  gstInclusive?: boolean;
  bedChargePaise?: number;
  bedChargeMode?: "one_time" | "daily";
  otherChargePaise?: number;
  otherChargeMode?: "one_time" | "daily";
  discountValue?: number;
  discountType?: "Rs" | "%" | "none" | "flat" | "percent" | "manager_courtesy";
  remarks?: string | null;
  rentPerNightPaise?: number;
  priceReason?: string;
  minorOverrideReason?: string;
  minorGuardianContact?: string;
  editReason?: string;
}

export type ReportExclusionTargetKind = "group_booking" | "reservation" | "invoice" | "stay";

export interface ReportExclusionDTO {
  id: string;
  targetKind: ReportExclusionTargetKind;
  targetId: string;
  bookingReference?: string | null;
  partyName: string;
  invoiceIds: string[];
  stayIds: string[];
  groupBookingId?: string | null;
  reservationId?: string | null;
  excludedAmountPaise: number;
  reason: string;
  active: boolean;
  excludedByUserId?: string | null;
  excludedByName?: string | null;
  excludedAt: string;
  restoredByUserId?: string | null;
  restoredByName?: string | null;
  restoredAt?: string | null;
}

export interface ExcludeFromReportPayload {
  targetKind: ReportExclusionTargetKind;
  targetId: string;
  reason: string;
}







