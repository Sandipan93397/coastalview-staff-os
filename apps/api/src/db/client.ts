import crypto from "crypto";
import fs from "fs";
import path from "path";
import { config } from "../config/env.js";
import {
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
} from "@coastal-view/shared";

export interface InvoiceRecord {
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
}

export interface RoleRecord {
  id: string;
  name: string;
  description?: string | null;
  created_at: string;
}

export interface PermissionRecord {
  id: string;
  code: string;
  description?: string | null;
}

export interface RolePermissionRecord {
  role_id: string;
  permission_id: string;
}

export interface UserRecord {
  id: string;
  email: string;
  full_name: string;
  role_id: string;
  password_hash: string;
  totp_secret?: string | null;
  totp_enabled: boolean;
  is_active: boolean;
  locked_until?: string | null;
  failed_login_count: number;
  created_at: string;
  updated_at: string;
}

export interface UserSessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent?: string | null;
  ip_address?: string | null;
  is_revoked: boolean;
  expires_at: string;
  created_at: string;
  last_active_at: string;
}

export interface LoginAttemptRecord {
  id: string;
  email: string;
  ip_address?: string | null;
  success: boolean;
  failure_reason?: string | null;
  attempted_at: string;
}

export interface AuditLogRecord {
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
  key: string;
  value: string;
  description?: string | null;
  updated_by?: string | null;
  updated_at: string;
}

export interface RoomTypeRecord {
  id: string;
  name: string;
  base_rate_paise: number;
  base_occupancy: number;
  max_occupancy: number;
  extra_bed_rate_paise: number;
}

export interface RoomRecord {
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
  id: string;
  room_id: string;
  from_status: RoomStatus;
  to_status: RoomStatus;
  changed_by?: string | null;
  reason?: string | null;
  created_at: string;
}

export interface TaxRateRecord {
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
  id: string;
  full_name: string;
  mobile: string;
  email?: string | null;
  age?: number | string | null;
  gender?: string | null;
  nationality?: string | null;
  id_type?: string | null;
  id_number_encrypted?: string | null;
  id_number_masked?: string | null;
  visits_count: number;
  created_at: string;
}

export interface GroupBookingRecord {
  id: string;
  lead_guest_id: string;
  advance_paid_paise: number;
  payment_mode: string;
  created_at: string;
}

export interface StayRecord {
  id: string;
  group_booking_id: string;
  room_id: string;
  room_number: string;
  rent_per_night_paise: number;
  discount_value: number;
  discount_type: string;
  gst_inclusive: boolean;
  gst_percent: number;
  check_in_date: string;
  check_out_date: string;
  bed_charge_paise: number;
  bed_charge_mode: string;
  other_charge_paise: number;
  other_charge_mode: string;
  remarks?: string | null;
  status: "active" | "checked_out";
  created_at: string;
}

export interface StayOccupantRecord {
  id: string;
  stay_id: string;
  guest_id: string;
  role: string;
}

export interface ComplianceTaskRecord {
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
}

export interface ExternalPaymentRecord {
  id: string;
  reservation_id: string;
  gateway_reference: string;
  amount_paise: number;
  payment_mode: string;
  verified: boolean;
  raw_payload?: string | null;
  created_at: string;
}

export interface ReservationRoomRecord {
  id: string;
  reservation_id: string;
  room_id: string;
  check_in_date: string;
  check_out_date: string;
  rate_per_night_paise: number;
  gst_rate_percent: number;
  status: "held" | "confirmed" | "checked_in" | "checked_out" | "cancelled";
  created_at: string;
}

// Stage 3 Models
export interface MenuCategoryRecord {
  id: string;
  name: string;
  display_order: number;
}

export interface MenuItemRecord {
  id: string;
  category_id: string;
  name: string;
  price_paise: number;
  tax_percent: number;
  is_veg: boolean;
  is_sold_out: boolean;
  prep_time_minutes: number;
}

export interface OrderItemRecord {
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  unit_price_paise: number;
  tax_percent: number;
  quantity: number;
  total_paise: number;
}

export interface OrderRecord {
  id: string;
  order_number: string;
  source: "waiter" | "reception" | "guest_portal";
  target_type: "room" | "takeaway";
  room_id?: string | null;
  stay_id?: string | null;
  room_number?: string | null;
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
}

// Stage 5 Models
export interface GuestPortalTokenRecord {
  id: string;
  stay_id: string;
  room_number: string;
  token: string;
  guest_name: string;
  mobile: string;
  expires_at: string;
  created_at: string;
}

export interface PortalServiceRequestRecord {
  id: string;
  stay_id: string;
  room_number: string;
  request_type: "water" | "cleaning" | "linen" | "luggage" | "other";
  notes?: string | null;
  status: "pending" | "acknowledged" | "completed";
  created_at: string;
}

export interface FolioChargeRecord {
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
}

export interface AlarmEventRecord {
  id: string;
  alarm_id: string;
  event_type: "triggered" | "claimed" | "escalated" | "resolved" | "silenced";
  actor_id?: string | null;
  payload: Record<string, any>;
  created_at: string;
}

export interface DatabaseState {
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
  stays: StayRecord[];
  stayOccupants: StayOccupantRecord[];
  complianceTasks: ComplianceTaskRecord[];
  // Stage 3
  menuCategories: MenuCategoryRecord[];
  menuItems: MenuItemRecord[];
  orders: OrderRecord[];
  orderItems: OrderItemRecord[];
  folioCharges: FolioChargeRecord[];
  // Stage 4
  alarms: AlarmRecord[];
  alarmEvents: AlarmEventRecord[];
  // Stage 5
  guestPortalTokens: GuestPortalTokenRecord[];
  portalServiceRequests: PortalServiceRequestRecord[];
  // Stage 6
  invoices: InvoiceRecord[];
  // Stage 8
  externalPayments: ExternalPaymentRecord[];
  idempotencyRecords: Record<string, any>;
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

  public filePath: string | null = null;
  private orderSequence = 0;
  private invoiceSequence = 0;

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
  }

  public save() {
    if (this.filePath) {
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf-8");
      } catch (err) {
        console.error("Could not persist DB state", err);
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
  findUserByEmail(email: string): UserRecord | undefined { return this.data.users.find(u => u.email.toLowerCase() === email.toLowerCase()); }
  findUserById(id: string): UserRecord | undefined { return this.data.users.find(u => u.id === id); }
  insertUser(user: UserRecord) {
    if (!this.data.users.some(u => u.id === user.id || u.email === user.email)) {
      this.data.users.push(user);
      this.save();
    }
  }
  updateUser(id: string, updates: Partial<UserRecord>) {
    const user = this.data.users.find(u => u.id === id);
    if (user) {
      Object.assign(user, updates, { updated_at: new Date().toISOString() });
      this.save();
    }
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
      this.save();
    }
  }
  revokeUserSessions(userId: string) {
    this.data.userSessions.forEach(s => {
      if (s.user_id === userId) {
        s.is_revoked = true;
      }
    });
    this.save();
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

  updateRoomStatus(roomId: string, newStatus: RoomStatus, changedBy?: string, reason?: string): boolean {
    const room = this.findRoomById(roomId);
    if (!room) return false;

    const fromStatus = room.status;
    if (fromStatus === "occupied" && newStatus !== "occupied") {
      throw new Error("Occupied room is LOCKED. You must complete checkout & billing to vacate this room.");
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
    const rate = this.data.taxRates.find(r =>
      r.category === category &&
      amountPaise >= r.slab_min_paise &&
      (r.slab_max_paise === 0 || amountPaise <= r.slab_max_paise)
    );
    return rate ? rate.rate_percent : 5;
  }

  // Guests
  getGuests(): GuestRecord[] { return [...this.data.guests]; }
  findGuestById(id: string): GuestRecord | undefined { return this.data.guests.find(g => g.id === id); }
  findGuestByMobile(mobile: string): GuestRecord | undefined { return this.data.guests.find(g => g.mobile === mobile); }
  insertGuest(guest: GuestRecord) {
    if (!this.data.guests.some(g => g.id === guest.id)) {
      this.data.guests.push(guest);
      this.save();
    }
  }

  getReservationRooms(): ReservationRoomRecord[] { return [...this.data.reservationRooms]; }

  isRoomAvailableForStay(roomId: string, checkInDate: string, checkOutDate: string): boolean {
    const inTime = new Date(checkInDate).getTime();
    const outTime = new Date(checkOutDate).getTime();

    // 1. Check reservation rooms
    const activeRes = this.data.reservationRooms.filter(rr =>
      rr.room_id === roomId &&
      ["held", "confirmed", "checked_in"].includes(rr.status)
    );
    for (const stay of activeRes) {
      const stayIn = new Date(stay.check_in_date).getTime();
      const stayOut = new Date(stay.check_out_date).getTime();
      if (inTime < stayOut && outTime > stayIn) {
        return false;
      }
    }

    // 2. Check in-house active stays
    const inHouse = this.data.stays.filter(s => s.room_id === roomId && s.status === "active");
    for (const s of inHouse) {
      const sIn = new Date(s.check_in_date).getTime();
      const sOut = new Date(s.check_out_date).getTime();
      if (inTime < sOut && outTime > sIn) {
        return false;
      }
    }

    return true;
  }

  createReservation(
    guestId: string,
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    ratePerNightPaise: number,
    bookedBy?: string
  ) {
    if (!this.isRoomAvailableForStay(roomId, checkInDate, checkOutDate)) {
      throw new Error(`Room is already booked or occupied for the requested dates (${checkInDate} to ${checkOutDate}).`);
    }

    const resId = "res_" + crypto.randomUUID();
    const rrId = "rr_" + crypto.randomUUID();
    const now = new Date().toISOString();

    const reservation: ReservationRecord = {
      id: resId,
      guest_id: guestId,
      status: "confirmed",
      booked_by: bookedBy || null,
      created_at: now,
      updated_at: now
    };

    const gstRate = this.getEffectiveTaxRate("room_accommodation", ratePerNightPaise);

    const reservationRoom: ReservationRoomRecord = {
      id: rrId,
      reservation_id: resId,
      room_id: roomId,
      check_in_date: checkInDate,
      check_out_date: checkOutDate,
      rate_per_night_paise: ratePerNightPaise,
      gst_rate_percent: gstRate,
      status: "confirmed",
      created_at: now
    };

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
    staffUserId?: string
  ): { groupBookingId: string; stayIds: string[]; totalPaise: number } {
    for (const alloc of allocations) {
      const room = this.findRoomById(alloc.roomId);
      if (!room) throw new Error(`Room ID ${alloc.roomId} does not exist.`);
      if (room.status === "occupied") throw new Error(`Room ${room.room_number} is already occupied.`);
      if (!alloc.guests || alloc.guests.length === 0) throw new Error(`Room ${room.room_number} requires at least one guest.`);
      const leadGuest = alloc.guests.find(g => g.role === "Lead") || alloc.guests[0];
      if (!leadGuest.name || !leadGuest.mobile) throw new Error(`Room ${room.room_number} requires guest name and mobile.`);
    }

    const now = new Date().toISOString();
    const todayStr = now.split("T")[0].replace(/-/g, "");
    const groupBookingId = `GRP-${todayStr}-${Math.floor(1000 + Math.random() * 9000)}`;

    const firstAlloc = allocations[0];
    const firstLead = firstAlloc.guests.find(g => g.role === "Lead") || firstAlloc.guests[0];

    let primaryGuest = this.findGuestByMobile(firstLead.mobile);
    if (!primaryGuest) {
      primaryGuest = {
        id: "gst_" + crypto.randomUUID(),
        full_name: firstLead.name,
        mobile: firstLead.mobile,
        age: firstLead.age ? Number(firstLead.age) : null,
        gender: firstLead.sex,
        nationality: firstLead.nationality,
        id_type: firstLead.idType || "ID Document",
        id_number_encrypted: firstLead.idNumber ? `enc_${firstLead.idNumber}` : null,
        id_number_masked: firstLead.idNumber ? firstLead.idNumber.slice(-4).padStart(firstLead.idNumber.length, "•") : null,
        visits_count: 1,
        created_at: now
      };
      this.insertGuest(primaryGuest);
    } else {
      primaryGuest.visits_count += 1;
      this.save();
    }

    this.data.groupBookings.push({
      id: groupBookingId,
      lead_guest_id: primaryGuest.id,
      advance_paid_paise: advancePaidPaise,
      payment_mode: paymentMode,
      created_at: now
    });

    const stayIds: string[] = [];
    let grandTotalPaise = 0;

    for (const alloc of allocations) {
      const stayId = `STY-${todayStr}-${alloc.roomNumber}-${Math.floor(100 + Math.random() * 900)}`;
      stayIds.push(stayId);

      const inTime = new Date(alloc.checkInDate).getTime();
      const outTime = new Date(alloc.checkOutDate).getTime();
      const nights = Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));

      const roomTariff = alloc.rentPerNightPaise * nights;
      const discountPaise = alloc.discountType === "%"
        ? Math.round((roomTariff * alloc.discount) / 100)
        : alloc.discount * 100;
      const netTariff = roomTariff - discountPaise;
      const extraCharges = (alloc.bedChargeMode === "daily" ? nights : 1) * alloc.bedChargePaise +
        (alloc.otherChargeMode === "daily" ? nights : 1) * alloc.otherChargePaise;

      const gstPaise = alloc.gstInclusive
        ? Math.round((netTariff * alloc.gstPercent) / (100 + alloc.gstPercent))
        : Math.round((netTariff * alloc.gstPercent) / 100);

      const roomTotal = (alloc.gstInclusive ? netTariff : netTariff + gstPaise) + extraCharges;
      grandTotalPaise += roomTotal;

      this.data.stays.push({
        id: stayId,
        group_booking_id: groupBookingId,
        room_id: alloc.roomId,
        room_number: alloc.roomNumber,
        rent_per_night_paise: alloc.rentPerNightPaise,
        discount_value: alloc.discount,
        discount_type: alloc.discountType,
        gst_inclusive: alloc.gstInclusive,
        gst_percent: alloc.gstPercent,
        check_in_date: alloc.checkInDate,
        check_out_date: alloc.checkOutDate,
        bed_charge_paise: alloc.bedChargePaise,
        bed_charge_mode: alloc.bedChargeMode,
        other_charge_paise: alloc.otherChargePaise,
        other_charge_mode: alloc.otherChargeMode,
        remarks: alloc.remarks || null,
        status: "active",
        created_at: now
      });

      for (const occupant of alloc.guests) {
        let occGuest = this.findGuestByMobile(occupant.mobile);
        if (!occGuest) {
          occGuest = {
            id: "gst_" + crypto.randomUUID(),
            full_name: occupant.name,
            mobile: occupant.mobile,
            age: occupant.age ? Number(occupant.age) : null,
            gender: occupant.sex,
            nationality: occupant.nationality,
            id_type: occupant.idType || "ID Document",
            id_number_encrypted: occupant.idNumber ? `enc_${occupant.idNumber}` : null,
            id_number_masked: occupant.idNumber ? occupant.idNumber.slice(-4).padStart(occupant.idNumber.length, "•") : null,
            visits_count: 1,
            created_at: now
          };
          this.insertGuest(occGuest);
        }

        this.data.stayOccupants.push({
          id: "occ_" + crypto.randomUUID(),
          stay_id: stayId,
          guest_id: occGuest.id,
          role: occupant.role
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

    this.save();
    return { groupBookingId, stayIds, totalPaise: grandTotalPaise };
  }

  // --- STAGE 3: Restaurant Menu & KOT POS Operations ---
  getMenuCategories(): MenuCategoryRecord[] { return [...this.data.menuCategories]; }
  insertMenuCategory(cat: MenuCategoryRecord) {
    if (!this.data.menuCategories.some(c => c.id === cat.id)) {
      this.data.menuCategories.push(cat);
      this.save();
    }
  }

  getMenuItems(): MenuItemRecord[] { return [...this.data.menuItems]; }
  findMenuItemById(id: string): MenuItemRecord | undefined { return this.data.menuItems.find(m => m.id === id); }
  insertMenuItem(item: MenuItemRecord) {
    if (!this.data.menuItems.some(m => m.id === item.id)) {
      this.data.menuItems.push(item);
      this.save();
    }
  }
  toggleMenuItemSoldOut(id: string): boolean {
    const item = this.findMenuItemById(id);
    if (!item) return false;
    item.is_sold_out = !item.is_sold_out;
    this.save();
    return true;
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
  ): { order: OrderRecord; items: OrderItemRecord[] } {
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
    const todayStr = now.split("T")[0].replace(/-/g, "");
    this.orderSequence += 1;
    const orderNumber = `KOT-${todayStr}-${String(this.orderSequence).padStart(3, "0")}`;
    const orderId = "ord_" + crypto.randomUUID();

    let subtotalPaise = 0;
    const orderItemsToInsert: OrderItemRecord[] = [];

    // Calculate items with strict price snapshotting
    for (const itemInput of payload.items) {
      const menuItem = this.findMenuItemById(itemInput.menuItemId);
      if (!menuItem) {
        throw new Error(`Menu item ${itemInput.menuItemId} does not exist.`);
      }
      if (menuItem.is_sold_out) {
        throw new Error(`Item "${menuItem.name}" is currently sold out.`);
      }

      const totalItemPaise = menuItem.price_paise * itemInput.quantity;
      subtotalPaise += totalItemPaise;

      orderItemsToInsert.push({
        id: "oi_" + crypto.randomUUID(),
        order_id: orderId,
        menu_item_id: menuItem.id,
        item_name: menuItem.name,
        unit_price_paise: menuItem.price_paise,
        tax_percent: menuItem.tax_percent,
        quantity: itemInput.quantity,
        total_paise: totalItemPaise
      });
    }

    const taxPaise = Math.round(subtotalPaise * 0.05); // 5% Food GST
    const totalPaise = subtotalPaise + taxPaise;

    let paymentStatus: OrderRecord["payment_status"] = "pending";
    if (payload.paymentMethod === "room_bill") paymentStatus = "charged_to_room";
    else if (payload.paymentMethod === "cash") paymentStatus = "paid_cash";
    else if (payload.paymentMethod === "upi") paymentStatus = "paid_upi";

    const isPendingApproval = source === "guest_portal" && payload.paymentMethod === "room_bill";

    const orderRecord: OrderRecord = {
      id: orderId,
      order_number: orderNumber,
      source,
      target_type: payload.targetType,
      room_id: room?.id || null,
      stay_id: stay?.id || null,
      room_number: payload.roomNumber || null,
      guest_name: stay ? "Checked-in Guest" : "Takeaway",
      status: isPendingApproval ? "pending_approval" : "placed",
      approval_status: isPendingApproval ? "pending" : "approved",
      approved_by: isPendingApproval ? null : (staffUserId || "System"),
      approved_at: isPendingApproval ? null : now,
      subtotal_paise: subtotalPaise,
      tax_paise: taxPaise,
      total_paise: totalPaise,
      payment_status: paymentStatus,
      notes: payload.notes || null,
      created_by: staffUserId || null,
      created_at: now,
      updated_at: now
    };

    this.data.orders.push(orderRecord);
    this.data.orderItems.push(...orderItemsToInsert);

    // If charged to room and already approved, post to stay folio immediately
    if (payload.targetType === "room" && stay && !isPendingApproval) {
      for (const oi of orderItemsToInsert) {
        this.data.folioCharges.push({
          id: "fc_" + crypto.randomUUID(),
          stay_id: stay.id,
          order_id: orderId,
          description: `${oi.item_name} (${orderNumber})`,
          category: "Food",
          quantity: oi.quantity,
          unit_rate_paise: oi.unit_price_paise,
          tax_percent: oi.tax_percent,
          total_paise: oi.total_paise,
          created_at: now
        });
      }
    }

    this.save();
    return { order: orderRecord, items: orderItemsToInsert };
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
    if (targetRoles.length === 0) {
      if (payload.category === "order") targetRoles = ["waiter", "cook"];
      else if (payload.category === "housekeeping") targetRoles = ["housekeeping"];
      else targetRoles = ["reception", "manager", "owner"];
    }

    const alarm: AlarmRecord = {
      id,
      title: payload.title,
      description: payload.description,
      category: payload.category,
      urgency: payload.urgency || "medium",
      target_roles: targetRoles,
      room_number: payload.roomNumber || null,
      status: "active",
      claimed_by: null,
      claimed_by_name: null,
      claimed_at: null,
      resolved_by: null,
      resolved_at: null,
      escalation_level: 1,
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
      if (alarm.status !== "active") continue;
      const elapsedSeconds = (now - new Date(alarm.created_at).getTime()) / 1000;

      // Tier 3: >= 300s (5 mins) -> Emergency escalation to Manager & Owner
      if (elapsedSeconds >= 300 && alarm.escalation_level < 3) {
        alarm.escalation_level = 3;
        alarm.urgency = "critical";
        for (const role of ["manager", "owner", "reception"]) {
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
          tax_percent: oi.tax_percent,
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

  // Calculate Indian Financial Year (e.g. "2026-27")
  getFinancialYear(date: Date = new Date()): string {
    const year = date.getFullYear();
    const month = date.getMonth(); // 0 is January, 3 is April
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
    const nextSeq = Math.max(maxSeq, this.invoiceSequence) + 1;
    this.invoiceSequence = nextSeq;
    const formattedSeq = String(nextSeq).padStart(6, "0");
    const invoiceNumber = `CV/${financialYear}/${formattedSeq}`;
    return { invoiceNumber, sequenceNumber: nextSeq };
  }

  // Get Folio summary for a room
  getFolioForRoom(roomNumber: string) {
    const stay = this.findActiveStayByRoomNumber(roomNumber);
    if (!stay) {
      return null;
    }
    const room = this.findRoomByNumber(roomNumber);
    const roomType = room ? this.findRoomTypeById(room.room_type_id) : undefined;
    const groupBooking = this.data.groupBookings.find(g => g.id === stay.group_booking_id);
    const leadGuest = groupBooking ? this.findGuestById(groupBooking.lead_guest_id) : undefined;
    const occupants = this.data.stayOccupants
      .filter(o => o.stay_id === stay.id)
      .map(o => {
        const g = this.findGuestById(o.guest_id);
        return { ...o, guest: g };
      });

    // Calculate nights
    const checkInTime = new Date(stay.check_in_date).getTime();
    const checkOutTime = new Date(stay.check_out_date).getTime();
    const diffDays = Math.round((checkOutTime - checkInTime) / (1000 * 60 * 60 * 24));
    const nights = Math.max(1, isNaN(diffDays) ? 1 : diffDays);

    // Accommodation charge
    const roomRatePaise = stay.rent_per_night_paise;
    const roomChargesPaise = roomRatePaise * nights;

    // Extra bed charge
    const bedChargesPaise = stay.bed_charge_paise * (stay.bed_charge_mode === "daily" ? nights : 1);

    // Other charge
    const otherChargesPaise = stay.other_charge_paise * (stay.other_charge_mode === "daily" ? nights : 1);

    // F&B orders charged to room
    const foodOrders = this.data.orders.filter(
      o => (o.stay_id === stay.id || o.room_number === roomNumber) &&
        o.payment_status === "charged_to_room" &&
        o.status !== "cancelled"
    );
    const foodTotalPaise = foodOrders.reduce((sum, o) => sum + o.total_paise, 0);

    // Additional folio charges
    const extraFolio = this.data.folioCharges.filter(f => f.stay_id === stay.id);
    const extraFolioPaise = extraFolio.reduce((sum, f) => sum + f.total_paise, 0);

    const subtotalPaise = roomChargesPaise + bedChargesPaise + otherChargesPaise + foodTotalPaise + extraFolioPaise;

    // GST: 5% (2.5% CGST + 2.5% SGST)
    const cgstPaise = Math.round(subtotalPaise * 0.025);
    const sgstPaise = Math.round(subtotalPaise * 0.025);
    const totalGstPaise = cgstPaise + sgstPaise;

    const advancePaidPaise = groupBooking?.advance_paid_paise || 0;
    const balanceDuePaise = Math.max(0, subtotalPaise + totalGstPaise - advancePaidPaise);

    return {
      stay,
      room,
      roomType,
      leadGuest,
      occupants,
      nights,
      roomChargesPaise,
      bedChargesPaise,
      otherChargesPaise,
      foodOrders,
      foodTotalPaise,
      extraFolio,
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
    const groupBooking = this.data.groupBookings.find(g => g.id === stay.group_booking_id);
    const leadGuest = groupBooking ? this.findGuestById(groupBooking.lead_guest_id) : undefined;
    const occupants = this.data.stayOccupants.filter(o => o.stay_id === stay.id);

    // Calculate nights
    const checkInTime = new Date(stay.check_in_date).getTime();
    const checkOutTime = new Date(stay.check_out_date).getTime();
    const diffDays = Math.round((checkOutTime - checkInTime) / (1000 * 60 * 60 * 24));
    const nights = Math.max(1, isNaN(diffDays) ? 1 : diffDays);

    const roomTypeName = roomType?.name || (room?.floor === 1 ? "Deluxe Room" : "Executive Suite");
    const checkInFormatted = this.formatDateDMY(stay.check_in_date);
    const checkOutFormatted = this.formatDateDMY(stay.check_out_date);

    // Build Line Items
    const items: InvoiceItemDTO[] = [];

    // Accommodation item matching authentic invoice format
    const extraBedNote = stay.bed_charge_paise > 0 ? " (with 01 Extra Bed)" : "";
    items.push({
      description: `Accommodation Charges — ${roomTypeName}`,
      subtext: `01 ${roomTypeName}${extraBedNote} × ${nights} Night (${checkInFormatted} to ${checkOutFormatted})`,
      ratePaise: stay.rent_per_night_paise,
      quantity: nights,
      amountPaise: stay.rent_per_night_paise * nights
    });

    if (stay.bed_charge_paise > 0) {
      const bedQty = stay.bed_charge_mode === "daily" ? nights : 1;
      items.push({
        description: `Extra Bed Charges`,
        subtext: `01 Extra Bed × ${bedQty} ${bedQty > 1 ? "Nights" : "Night"} (${checkInFormatted} to ${checkOutFormatted})`,
        ratePaise: stay.bed_charge_paise,
        quantity: bedQty,
        amountPaise: stay.bed_charge_paise * bedQty
      });
    }

    if (stay.other_charge_paise > 0) {
      const otherQty = stay.other_charge_mode === "daily" ? nights : 1;
      items.push({
        description: `Additional Amenities / Charges`,
        subtext: `Room Amenities (${checkInFormatted} to ${checkOutFormatted})`,
        ratePaise: stay.other_charge_paise,
        quantity: otherQty,
        amountPaise: stay.other_charge_paise * otherQty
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
      o => (o.stay_id === stay.id || o.room_number === stay.room_number) &&
        o.payment_status === "charged_to_room" &&
        o.status !== "cancelled"
    );
    for (const fo of foodOrders) {
      const orderItems = this.data.orderItems.filter(oi => oi.order_id === fo.id);
      items.push({
        description: `Restaurant Dining (Order #${fo.order_number})`,
        subtext: `${orderItems.length} items billed to Room ${stay.room_number}`,
        ratePaise: fo.subtotal_paise,
        quantity: 1,
        amountPaise: fo.subtotal_paise
      });
    }

    // Subtotal
    const subtotalPaise = items.reduce((sum, item) => sum + item.amountPaise, 0);

    // GST @ 2.5% CGST + 2.5% SGST (Standard 5% hospitality slab)
    const cgstPaise = Math.round(subtotalPaise * 0.025);
    const sgstPaise = Math.round(subtotalPaise * 0.025);
    const igstPaise = 0;

    const guestChargesPaise = 0;
    const cancellationChargesPaise = 0;
    const advancePaise = payload.advanceDeductedPaise !== undefined
      ? payload.advanceDeductedPaise
      : (groupBooking?.advance_paid_paise || 0);

    const totalBeforeAdvance = subtotalPaise + cgstPaise + sgstPaise + guestChargesPaise;
    const totalReceiptPaise = Math.max(0, totalBeforeAdvance - advancePaise - cancellationChargesPaise);
    const totalInWords = convertPaiseToWords(totalReceiptPaise);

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

    const customerName = payload.customerName || leadGuest?.full_name || "Valued Guest";
    const customerMobile = payload.customerMobile || leadGuest?.mobile || "";
    const customerGstin = payload.customerGstin || (leadGuest as any)?.gstin || "";
    const paxCount = Math.max(1, occupants.length);
    const noOfPax = (payload as any).noOfPax || `${paxCount} ${paxCount > 1 ? "Persons" : "Person"}`;
    const totalRooms = `01 Room (${roomTypeName})`;

    const invoiceDateFormatted = this.formatDateDMY(today.toISOString());

    const invoiceRecord: InvoiceRecord = {
      id: "inv_" + crypto.randomUUID(),
      invoice_number: invoiceNumber,
      financial_year: financialYear,
      sequence_number: sequenceNumber,
      stay_id: stay.id,
      group_booking_id: stay.group_booking_id,
      customer_name: customerName,
      customer_mobile: customerMobile,
      customer_gstin: customerGstin || null,
      no_of_pax: noOfPax,
      total_rooms: totalRooms,
      invoice_date: invoiceDateFormatted,
      check_in_date: checkInFormatted,
      check_out_date: checkOutFormatted,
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
      payment_mode: payload.paymentMode,
      payment_reference: payload.paymentReference || null,
      settled_by: staffUserId,
      created_at: today.toISOString()
    };

    this.data.invoices.push(invoiceRecord);

    // Update Stay status to checked_out
    stay.status = "checked_out";

    // Transition room to dirty status
    if (room) {
      const prevStatus = room.status;
      room.status = "dirty";
      room.updated_at = today.toISOString();
      this.data.roomStatusHistory.push({
        id: "rsh_" + crypto.randomUUID(),
        room_id: room.id,
        from_status: prevStatus,
        to_status: "dirty",
        changed_by: staffUserId,
        reason: `Guest checked out, folio settled (Invoice: ${invoiceNumber})`,
        created_at: today.toISOString()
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
        paymentMode: payload.paymentMode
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
      gstin: invoiceRecord.customer_gstin || hotelGstin,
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
      hotelName,
      hotelAddress,
      hotelPhones,
      hotelEmail,
      hotelGstin,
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

    // Find or create Guest
    let guest = this.findGuestByMobile(payload.guestPhone);
    if (!guest) {
      guest = {
        id: "gst_" + crypto.randomUUID(),
        full_name: payload.guestName,
        mobile: payload.guestPhone,
        email: payload.guestEmail || null,
        visits_count: 1,
        created_at: now
      };
      this.data.guests.push(guest);
    } else {
      guest.visits_count += 1;
      if (payload.guestEmail) guest.email = payload.guestEmail;
    }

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
      guest_id: guest.id,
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
      targetRoles: ["reception", "manager", "owner"],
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

    return {
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      invoiceDate: inv.invoice_date,
      customerName: inv.customer_name,
      customerMobile: inv.customer_mobile,
      noOfPax: inv.no_of_pax,
      totalRooms: inv.total_rooms,
      gstin: inv.customer_gstin || getVal("gstin", "19BDJPD6308M1Z9"),
      checkInDate: inv.check_in_date,
      checkOutDate: inv.check_out_date,
      nights: inv.nights,
      items: inv.items,
      subtotalPaise: inv.subtotal_paise,
      cgstPaise: inv.cgst_paise,
      sgstPaise: inv.sgst_paise,
      igstPaise: inv.igst_paise,
      advancePaise: inv.advance_paise,
      guestChargesPaise: inv.guest_charges_paise,
      cancellationChargesPaise: inv.cancellation_charges_paise,
      totalReceiptPaise: inv.total_receipt_paise,
      totalInWords: inv.total_in_words,
      paymentMode: inv.payment_mode,
      hotelName: getVal("hotel_name", "Hotel Coastal View Manage by Ani's"),
      hotelAddress: getVal("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"),
      hotelPhones: getVal("contact_phone", "78120 27551, +91 96205 36361"),
      hotelEmail: getVal("contact_email", "coastalviewbyanis@gmail.com"),
      hotelGstin: getVal("gstin", "19BDJPD6308M1Z9"),
      checkoutTime: getVal("checkout_time", "9:30 A.M."),
      logoUrl: "/coastal-view-logo.jpg"
    };
  }

  // Stage 9: Daily Manager Flash Report
  getDailyFlashReport(targetDate?: string): DailyFlashReportDTO {
    const dateStr = targetDate || new Date().toISOString().split("T")[0];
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
      const rate = rt?.base_rate_paise || (room?.floor === 1 ? 250000 : 300000);
      roomAccommodationPaise += rate;
    }

    const adrPaise = occupiedRooms > 0 ? Math.round(roomAccommodationPaise / occupiedRooms) : 0;
    const revparPaise = totalRooms > 0 ? Math.round(roomAccommodationPaise / totalRooms) : 0;

    // F&B Food revenue today (from orders placed or delivered today)
    const orders = this.getOrders();
    const todaysOrders = orders.filter(o => o.created_at.startsWith(dateStr) && o.status !== "cancelled");
    const restaurantFoodPaise = todaysOrders.reduce((sum, o) => sum + o.total_paise, 0);

    const extraChargesPaise = 0;
    const totalRevenuePaise = roomAccommodationPaise + restaurantFoodPaise + extraChargesPaise;

    // Collections from invoices or payments today
    const invoices = this.getInvoices().filter(i => i.invoice_date === dateStr || i.created_at.startsWith(dateStr));
    let cashPaise = 0;
    let upiPaise = 0;
    let cardPaise = 0;

    for (const inv of invoices) {
      const mode = (inv.payment_mode || "cash").toLowerCase();
      if (mode.includes("upi")) upiPaise += inv.total_receipt_paise;
      else if (mode.includes("card")) cardPaise += inv.total_receipt_paise;
      else cashPaise += inv.total_receipt_paise;
    }

    // Include external website payments if any today
    const extPayments = (this.data.externalPayments || []).filter(p => p.created_at.startsWith(dateStr));
    for (const ep of extPayments) {
      const mode = (ep.payment_mode || "").toLowerCase();
      if (mode.includes("upi")) upiPaise += ep.amount_paise;
      else if (mode.includes("card")) cardPaise += ep.amount_paise;
      else cashPaise += ep.amount_paise;
    }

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
        return rawDate.split("T")[0];
      }
      return rawDate;
    };

    const invoices = this.getInvoices().filter(i => {
      const d = normalizeDate(i.invoice_date) || normalizeDate(i.created_at);
      return !sDate || !eDate || (d >= sDate && d <= eDate);
    });

    const summaryItems: GstInvoiceSummaryItem[] = invoices.map(inv => {
      let roomTaxable = 0;
      let foodTaxable = 0;

      if (inv.items && inv.items.length > 0) {
        for (const it of inv.items) {
          const desc = (it.description || "").toLowerCase();
          const amt = it.amountPaise || (it as any).amount_paise || (it.ratePaise ? it.ratePaise * it.quantity : 0);
          if (desc.includes("room") || desc.includes("deluxe") || desc.includes("suite") || desc.includes("accommodation") || desc.includes("driver")) {
            roomTaxable += amt;
          } else {
            foodTaxable += amt;
          }
        }
      }
      if (roomTaxable === 0 && foodTaxable === 0) {
        roomTaxable = inv.subtotal_paise || 0;
      }

      const roomGst = Math.round((roomTaxable * 12) / 100);
      const foodGst = Math.round((foodTaxable * 5) / 100);
      const totalTaxable = roomTaxable + foodTaxable;
      const totalGst = roomGst + foodGst;
      const cgst = Math.round(totalGst / 2);
      const sgst = totalGst - cgst;

      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoice_number,
        invoiceDate: inv.invoice_date,
        guestName: inv.customer_name,
        customerGstin: inv.customer_gstin || null,
        roomNumber: inv.total_rooms || "101",
        accommodationTaxablePaise: roomTaxable,
        accommodationGstPercent: 12,
        accommodationGstPaise: roomGst,
        foodTaxablePaise: foodTaxable,
        foodGstPercent: 5,
        foodGstPaise: foodGst,
        totalTaxablePaise: totalTaxable,
        cgstPaise: cgst,
        sgstPaise: sgst,
        totalGstPaise: totalGst,
        totalInvoicePaise: totalTaxable + totalGst,
        settlementMode: inv.payment_mode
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

  // Stage 9: Kitchen & POS Analytics
  getPosAnalytics(startDate?: string, endDate?: string): PosAnalyticsDTO {
    const sDate = startDate || "2026-01-01";
    const eDate = endDate || "2026-12-31";

    const orders = this.getOrders().filter(o => {
      const d = o.created_at.split("T")[0];
      return d >= sDate && d <= eDate && o.status !== "cancelled";
    });

    let roomServiceCount = 0;
    let roomServiceRevenuePaise = 0;
    let directDineInCount = 0;
    let directDineInRevenuePaise = 0;

    const itemMap = new Map<string, { name: string; categoryName: string; quantitySold: number; revenuePaise: number }>();

    for (const ord of orders) {
      if (ord.target_type === "room") {
        roomServiceCount++;
        roomServiceRevenuePaise += ord.total_paise;
      } else {
        directDineInCount++;
        directDineInRevenuePaise += ord.total_paise;
      }

      const items = this.getOrderItems(ord.id);
      for (const it of items) {
        const existing = itemMap.get(it.menu_item_id);
        const revenue = it.total_paise;
        if (existing) {
          existing.quantitySold += it.quantity;
          existing.revenuePaise += revenue;
        } else {
          const menuItem = this.getMenuItems().find(m => m.id === it.menu_item_id);
          itemMap.set(it.menu_item_id, {
            name: menuItem?.name || "Special Dish",
            categoryName: menuItem ? this.getMenuCategories().find(c => c.id === menuItem.category_id)?.name || "Food" : "Food",
            quantitySold: it.quantity,
            revenuePaise: revenue
          });
        }
      }
    }

    const topSellingItems = Array.from(itemMap.values()).sort((a, b) => b.quantitySold - a.quantitySold);

    return {
      startDate: sDate,
      endDate: eDate,
      totalOrdersCount: orders.length,
      totalRevenuePaise: roomServiceRevenuePaise + directDineInRevenuePaise,
      roomServiceCount,
      roomServiceRevenuePaise,
      directDineInCount,
      directDineInRevenuePaise,
      topSellingItems
    };
  }
}

export const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");
