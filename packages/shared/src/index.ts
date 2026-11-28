import { z } from "zod";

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
  REPORTS_VIEW: "reports:view"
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
    PermissionCode.REPORTS_VIEW
  ],
  waiter: [
    PermissionCode.POS_ORDER_CREATE,
    PermissionCode.POS_ORDER_VIEW,
    PermissionCode.ALARM_VIEW,
    PermissionCode.ALARM_CLAIM,
    PermissionCode.ALARM_CREATE,
    PermissionCode.ALARM_RESOLVE,
    PermissionCode.ORDER_APPROVE,
    PermissionCode.REPORTS_VIEW
  ],
  cook: [
    PermissionCode.KITCHEN_DISPLAY_VIEW,
    PermissionCode.KITCHEN_TICKET_UPDATE,
    PermissionCode.ALARM_VIEW,
    PermissionCode.ALARM_CLAIM,
    PermissionCode.ALARM_CREATE,
    PermissionCode.ALARM_RESOLVE,
    PermissionCode.ORDER_APPROVE,
    PermissionCode.REPORTS_VIEW
  ],
  housekeeping: [
    PermissionCode.HOUSEKEEPING_VIEW,
    PermissionCode.HOUSEKEEPING_UPDATE,
    PermissionCode.ROOMS_VIEW,
    PermissionCode.ROOMS_STATUS_MANAGE,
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
    guestName: string;
    mobile: string;
    checkInDate: string;
    checkOutDate: string;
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
  age?: number | string;
  sex: "Male" | "Female" | "Other";
  nationality: "Indian" | "Foreign";
  idType?: string;
  idNumber?: string;
  idPhotoUrl?: string;
  passportNumber?: string;
  visaDetails?: string;
}

export interface CheckinRoomAllocation {
  roomId: string;
  roomNumber: string;
  rentPerNightPaise: number;
  discount: number;
  discountType: "%" | "₹";
  gstInclusive: boolean;
  gstPercent: number;
  checkInDate: string;
  checkOutDate: string;
  bedChargePaise: number;
  bedChargeMode: "fixed" | "daily";
  otherChargePaise: number;
  otherChargeMode: "fixed" | "daily";
  remarks?: string;
  guests: GuestOccupantInput[];
}

export interface CompleteCheckinPayload {
  allocations: CheckinRoomAllocation[];
  advancePaidPaise: number;
  paymentMode: "Cash" | "UPI" | "Card";
}

// Stage 3: F&B POS & Kitchen Schemas
export interface MenuItemDTO {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  pricePaise: number;
  taxPercent: number;
  isVeg: boolean;
  isSoldOut: boolean;
  prepTimeMinutes: number;
}

export interface OrderItemInput {
  menuItemId: string;
  quantity: number;
}

export interface CreateOrderPayload {
  targetType: "room" | "takeaway";
  roomNumber?: string;
  items: OrderItemInput[];
  paymentMethod: "room_bill" | "cash" | "upi";
  notes?: string;
}

export interface OrderDTO {
  id: string;
  orderNumber: string;
  targetType: "room" | "takeaway";
  roomNumber?: string;
  guestName?: string;
  status: "pending_approval" | "placed" | "preparing" | "ready" | "delivered" | "cancelled";
  approvalStatus?: "pending" | "approved" | "declined";
  approvedBy?: string;
  approvedAt?: string;
  kitchenNotes?: string;
  items: {
    name: string;
    quantity: number;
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

// Converts paise to Indian currency words format (e.g. Rupees Thirteen Thousand Eight Hundred Sixty Only)
export function convertPaiseToWords(paise: number | bigint): string {
  const numeric = typeof paise === "bigint" ? Number(paise) : paise;
  const rupees = Math.floor(numeric / 100);
  const remainingPaise = numeric % 100;

  if (rupees === 0 && remainingPaise === 0) return "Rupees Zero Only";

  const a = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"
  ];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function inWords(num: number): string {
    if (num < 20) return a[num];
    if (num < 100) return b[Math.floor(num / 10)] + (num % 10 !== 0 ? " " + a[num % 10] : "");
    if (num < 1000) return a[Math.floor(num / 100)] + " Hundred" + (num % 100 !== 0 ? " " + inWords(num % 100) : "");
    if (num < 100000) return inWords(Math.floor(num / 1000)) + " Thousand" + (num % 1000 !== 0 ? " " + inWords(num % 1000) : "");
    if (num < 10000000) return inWords(Math.floor(num / 100000)) + " Lakh" + (num % 100000 !== 0 ? " " + inWords(num % 100000) : "");
    return inWords(Math.floor(num / 10000000)) + " Crore" + (num % 10000000 !== 0 ? " " + inWords(num % 10000000) : "");
  }

  let words = "Rupees " + inWords(rupees);
  if (remainingPaise > 0) {
    words += " and " + inWords(remainingPaise) + " Paise";
  }
  return words + " Only";
}

// Stage 6 Models: Check-out, Folio & Tax Invoicing
export interface InvoiceItemDTO {
  description: string;
  subtext?: string;
  ratePaise: number;
  quantity: number;
  amountPaise: number;
}

export interface InvoiceDTO {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerMobile: string;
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
  totalReceiptPaise: number;
  totalInWords: string;
  paymentMode: string;
  hotelName: string;
  hotelAddress: string;
  hotelPhones: string;
  hotelEmail: string;
  hotelGstin: string;
  checkoutTime: string;
  logoUrl?: string;
}

export interface SettleBillPayload {
  stayId: string;
  customerName?: string;
  customerMobile?: string;
  customerGstin?: string;
  paymentMode: "cash" | "upi" | "card" | "multi";
  paymentReference?: string;
  advanceDeductedPaise?: number;
  extraCharges?: {
    description: string;
    ratePaise: number;
    quantity: number;
  }[];
}

// Stage 4 Models: Alarms & Realtime Notifications
export type AlarmCategory = "order" | "housekeeping" | "front_desk" | "emergency";
export type AlarmUrgency = "low" | "medium" | "high" | "critical";
export type AlarmStatus = "active" | "claimed" | "resolved" | "cancelled";

export interface AlarmDTO {
  id: string;
  title: string;
  description: string;
  category: AlarmCategory;
  urgency: AlarmUrgency;
  targetRoles: string[];
  roomNumber?: string;
  status: AlarmStatus;
  claimedBy?: string;
  claimedByName?: string;
  claimedAt?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  escalationLevel: number;
  createdAt: string;
}

export interface CreateAlarmPayload {
  title: string;
  description: string;
  category: AlarmCategory;
  urgency?: AlarmUrgency;
  targetRoles?: string[];
  roomNumber?: string;
}

export interface AlarmEventPayload {
  type: "alarm_created" | "alarm_claimed" | "alarm_silenced" | "alarm_escalated" | "alarm_resolved";
  alarm: AlarmDTO;
  message?: string;
}

// Stage 5 Models: Guest Portal & Razorpay Test Mode
export interface GuestAccessPayload {
  token?: string;
  roomNumber?: string;
  verificationKey?: string;
}

export interface GuestStayInfoDTO {
  stayId: string;
  roomNumber: string;
  roomTypeName: string;
  guestName: string;
  checkInDate: string;
  checkOutDate: string;
  folioChargesPaise: number;
}

export interface GuestServiceRequestPayload {
  requestType: "water" | "cleaning" | "linen" | "luggage" | "other";
  notes?: string;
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
  email: z.string().email(),
  fullName: z.string(),
  role: RoleNameEnum,
  permissions: z.array(z.string()),
  totpEnabled: z.boolean(),
  isActive: z.boolean()
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

// Stage 9: Reports & Analytics Schemas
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
  roomServiceCount: number;
  roomServiceRevenuePaise: number;
  directDineInCount: number;
  directDineInRevenuePaise: number;
  topSellingItems: MenuItemAnalytics[];
}
