import crypto from "crypto";
import fs from "fs";
import path from "path";
import { config } from "../config/env.js";
import { RoomStatus, CheckinRoomAllocation, OrderDTO, CreateOrderPayload, CreateAlarmPayload, AlarmDTO } from "@coastal-view/shared";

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
  status: "held" | "confirmed" | "checked_in" | "checked_out" | "cancelled";
  booked_by?: string | null;
  created_at: string;
  updated_at: string;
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
    portalServiceRequests: []
  };

  public filePath: string | null = null;
  private orderSequence = 0;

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
    const activeStays = this.data.reservationRooms.filter(rr =>
      rr.room_id === roomId &&
      ["held", "confirmed", "checked_in"].includes(rr.status)
    );

    const inTime = new Date(checkInDate).getTime();
    const outTime = new Date(checkOutDate).getTime();

    for (const stay of activeStays) {
      const stayIn = new Date(stay.check_in_date).getTime();
      const stayOut = new Date(stay.check_out_date).getTime();

      if (inTime < stayOut && outTime > stayIn) {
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
      portalServiceRequests: []
    };
    this.orderSequence = 0;
    this.save();
  }
}

export const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");
