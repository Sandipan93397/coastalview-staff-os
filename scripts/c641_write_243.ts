import crypto from "crypto";
import fs from "fs";
import path from "path";
import { config } from "../config/env.js";
import { RoomStatus } from "@coastal-view/shared";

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

// Stage 1 Models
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
  check_in_date: string;  // YYYY-MM-DD
  check_out_date: string; // YYYY-MM-DD
  rate_per_night_paise: number;
  gst_rate_percent: number;
  status: "held" | "confirmed" | "checked_in" | "checked_out" | "cancelled";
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
  // Stage 1
  roomTypes: RoomTypeRecord[];
  rooms: RoomRecord[];
  roomStatusHistory: RoomStatusHistoryRecord[];
  taxRates: TaxRateRecord[];
  guests: GuestRecord[];
  reservations: ReservationRecord[];
  reservationRooms: ReservationRoomRecord[];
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
    reservationRooms: []
  };

  public filePath: string | null = null;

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

  // Audit Logs
  insertAuditLog(log: AuditLogRecord) {
    this.data.auditLogs.push(log);
    this.save();
  }
  getAuditLogs(limit = 100): AuditLogRecord[] {
    return [...this.data.auditLogs].reverse().slice(0, limit);
  }

  // System Settings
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

  // --- STAGE 1: Rooms & Types ---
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

    // Strict Rule: Occupied is locked from manual status changes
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
    return rate ? rate.rate_percent : 12; // 12% default placeholder
  }

  // Reservations & Concurrency
  getGuests(): GuestRecord[] { return [...this.data.guests]; }
  findGuestById(id: string): GuestRecord | undefined { return this.data.guests.find(g => g.id === id); }
  insertGuest(guest: GuestRecord) {
    if (!this.data.guests.some(g => g.id === guest.id)) {
      this.data.guests.push(guest);
      this.save();
    }
  }

  getReservationRooms(): ReservationRoomRecord[] { return [...this.data.reservationRooms]; }

  // Double-booking check: standard half-open [checkIn, checkOut) overlap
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

      // Half-open interval overlap check: [inTime, outTime) overlaps [stayIn, stayOut)
      if (inTime < stayOut && outTime > stayIn) {
        return false; // Overlap detected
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
  ): { reservation: ReservationRecord; reservationRoom: ReservationRoomRecord } {
    // Atomic check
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
      reservationRooms: []
    };
    this.save();
  }
}

export const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");
