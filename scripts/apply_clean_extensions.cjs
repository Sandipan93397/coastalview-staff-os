const fs = require('fs');

let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. Interfaces to add
const interfacesToAdd = `
export interface KotItemRecord {
  menu_item_id: string;
  item_name: string;
  quantity: number;
  modifiers?: any[];
  notes?: string;
  is_sold_out?: boolean;
}

export interface KotRecord {
  id: string;
  order_id: string;
  kot_number: string;
  sequence: number;
  target_type: string;
  room_number?: string | null;
  table_number?: string | null;
  source: string;
  placed_by?: string | null;
  placed_by_name?: string | null;
  items: KotItemRecord[];
  status: "new" | "preparing" | "ready" | "completed" | "cancelled";
  accepted_by?: string | null;
  accepted_by_name?: string | null;
  accepted_at?: string | null;
  ready_at?: string | null;
  estimated_prep_minutes?: number;
  created_at: string;
  updated_at: string;
  [key: string]: any;
}

export interface OrderStatusHistoryRecord {
  id: string;
  order_id: string;
  from_status: string;
  to_status: string;
  action: string;
  changed_by?: string | null;
  changed_by_role?: string | null;
  reason?: string | null;
  created_at: string;
  [key: string]: any;
}

export interface GuestPortalSessionRecord {
  id: string;
  session_token_hash: string;
  room_number_entered: string;
  stay_id?: string | null;
  entered_name: string;
  mobile_check_passed?: boolean | null;
  verification_status: "verified" | "mismatch";
  device_hash: string;
  user_agent?: string | null;
  revoked_at?: string | null;
  last_seen_at: string;
  created_at: string;
}

export interface VerificationAttemptRecord {
  id: string;
  room_number: string;
  session_id: string;
  device_hash: string;
  result: "verified" | "mismatch";
  attempted_at: string;
}

export interface RoomUnverifiedLockRecord {
  room_number: string;
  locked_at: string;
  reason: string;
  unlocked_at: string | null;
  unlocked_by: string | null;
}
`;

// Insert interfaces before OrderRecord
code = code.replace('export interface OrderRecord {', interfacesToAdd + '\nexport interface OrderRecord {');

// 2. Enhance OrderRecord interface
code = code.replace(
  '  status: "pending_approval" | "placed" | "preparing" | "ready" | "delivered" | "cancelled";',
  '  type?: "food" | "room_items";\n  status: "new" | "pending_approval" | "on_hold" | "confirmed" | "waiter_assigned" | "preparing" | "ready" | "on_the_way" | "delivered" | "cancelled" | "rejected" | "placed";'
);

code = code.replace(
  '  updated_at: string;',
  `  updated_at: string;
  hold_reason?: string | null;
  hold_until?: string | null;
  hold_tell_guest?: boolean;
  cancel_reason?: string | null;
  cancel_tell_guest?: boolean;
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  assigned_waiter_id?: string | null;
  assigned_waiter_name?: string | null;
  waiter_assigned_at?: string | null;
  guest_rating?: number | null;
  guest_feedback?: string | null;
  picked_up_at?: string | null;
  delivered_at?: string | null;
  verification_status?: string | null;
  call_confirmed_by?: string | null;
  call_confirmed_at?: string | null;
  guest_session_id?: string | null;
  tracking_id?: string | null;
  is_unoccupied_room_request?: boolean;
  high_value_flag?: boolean;
  fraud_flags?: string[];
  expires_at?: string | null;
  refund_required?: boolean;
  rejection_reason?: string | null;
  guest_received_at?: string | null;
  typed_name?: string | null;
  payment_choice?: any;
  device_hash?: string;
  user_agent?: string | null;
  public_ip?: string | null;
  [key: string]: any;`
);

// 3. Update DatabaseState
code = code.replace(
  '  emailLogs: EmailLogRecord[];',
  `  emailLogs: EmailLogRecord[];
  kots: KotRecord[];
  orderStatusHistory: OrderStatusHistoryRecord[];
  guestPortalSessions: GuestPortalSessionRecord[];
  verificationAttempts: VerificationAttemptRecord[];
  roomUnverifiedLocks: RoomUnverifiedLockRecord[];`
);

// 4. Update initial data & reset()
code = code.replace(
  '    servicesCatalogue: [],',
  `    servicesCatalogue: [],
    roomItemCatalogue: [],
    roomBlocks: [],
    calendarAlerts: [],
    emailLogs: [],
    kots: [],
    orderStatusHistory: [],
    guestPortalSessions: [],
    verificationAttempts: [],
    roomUnverifiedLocks: [],`
);

code = code.replace(
  '      servicesCatalogue: [],',
  `      servicesCatalogue: [],
      roomItemCatalogue: [],
      roomBlocks: [],
      calendarAlerts: [],
      emailLogs: [],
      kots: [],
      orderStatusHistory: [],
      guestPortalSessions: [],
      verificationAttempts: [],
      roomUnverifiedLocks: [],`
);

// 5. Methods to inject into MemoryDbClient before export const db
const methodsToInject = `
  // --- Seed & Settings Helpers ---
  insertTaxCategory(cat: any) {
    if (!this.data.taxCategories) this.data.taxCategories = [];
    if (!this.data.taxCategories.some(c => c.id === cat.id)) {
      this.data.taxCategories.push(cat);
      this.save();
    }
  }

  insertAccommodationSlab(slab: any) {
    if (!this.data.accommodationSlabs) this.data.accommodationSlabs = [];
    if (!this.data.accommodationSlabs.some(s => s.id === slab.id)) {
      this.data.accommodationSlabs.push(slab);
      this.save();
    }
  }

  insertRoomItemCatalogue(item: any) {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    if (!this.data.roomItemCatalogue.some(i => i.id === item.id)) {
      this.data.roomItemCatalogue.push(item);
      this.save();
    }
  }

  getRoomItemCatalogue(): RoomItemCatalogueRecord[] {
    return [...(this.data.roomItemCatalogue || [])];
  }

  updateRoomItemCatalogue(id: string, updates: Partial<RoomItemCatalogueRecord>): RoomItemCatalogueRecord | null {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const item = this.data.roomItemCatalogue.find(i => i.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.save();
    return item;
  }

  insertServiceExtraItem(item: any) {
    if (!this.data.servicesCatalogue) this.data.servicesCatalogue = [];
    this.data.servicesCatalogue.push(item);
    this.save();
  }

  ensureTables() {
    if (!this.data.restaurantTables || this.data.restaurantTables.length === 0) {
      const now = new Date().toISOString();
      this.data.restaurantTables = Array.from({ length: 12 }, (_, i) => ({
        id: "tbl_" + (i + 1),
        table_number: "T-" + (i + 1),
        capacity: i < 4 ? 2 : i < 10 ? 4 : 6,
        status: "free",
        updated_at: now
      }));
      this.save();
    }
  }

  getStaffShift(userId: string): any {
    if (!this.data.staffShifts) this.data.staffShifts = [];
    let shift = this.data.staffShifts.find(s => s.user_id === userId);
    if (!shift) {
      shift = { user_id: userId, on_duty: true, last_toggled_at: new Date().toISOString() };
      this.data.staffShifts.push(shift);
      this.save();
    }
    return shift;
  }

  toggleStaffShift(userId: string, onDuty?: boolean): any {
    const shift = this.getStaffShift(userId);
    shift.on_duty = onDuty !== undefined ? onDuty : !shift.on_duty;
    shift.last_toggled_at = new Date().toISOString();
    this.save();
    return shift;
  }

  getStayGuestsOrdered(stayId: string): { leadGuest: any; otherGuests: any[]; allGuests: any[] } {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    const lead = occupants.find(o => o.role === "lead") || occupants[0];
    const leadGuest = lead ? this.findGuestById(lead.guest_id) : null;
    const others = occupants.filter(o => o !== lead).map(o => this.findGuestById(o.guest_id)).filter(Boolean);
    const allGuests = occupants.map(o => this.findGuestById(o.guest_id)).filter(Boolean);
    return { leadGuest, otherGuests: others, allGuests };
  }

  // --- KOT Operations ---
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
    if (order && (order.status === "waiter_assigned" || order.status === "confirmed")) {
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
    if (order && (order.status === "preparing" || order.status === "waiter_assigned")) {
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

  rejectKotItem(kotId: string, menuItemId: string, reason: string, staffId: string, staffName: string): { success: boolean; kot?: KotRecord; menuItemName?: string; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT ticket not found." };
    const item = kot.items.find(i => i.menu_item_id === menuItemId);
    if (item) {
      item.is_sold_out = true;
    }
    const menuItem = this.findMenuItemById(menuItemId);
    if (menuItem) {
      menuItem.is_sold_out = true;
    }
    kot.updated_at = new Date().toISOString();
    this.save();
    return { success: true, kot, menuItemName: menuItem?.name || "Item" };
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

  // --- Staff Guest Orders Actions ---
  confirmGuestOrder(orderId: string, staffId: string, staffName: string, staffRole: string): { success: boolean; order?: OrderRecord; alreadyHandledBy?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    const openStatuses = ["new", "pending_approval", "on_hold", "placed"];
    if (!openStatuses.includes(order.status)) {
      return {
        success: false,
        alreadyHandledBy: order.approved_by || order.confirmed_by || "another staff member",
        error: \`Order has already been handled (current status: \${order.status}).\`
      };
    }

    // Phone confirmation requirement for Mismatch or High-Value (> threshold) on Room Bill
    const isRoomBill = order.payment_choice === "room_bill" || order.payment_status === "charged_to_room";
    if (isRoomBill && (order.verification_status === "mismatch" || order.high_value_flag)) {
      if (!order.call_confirmed_by) {
        return {
          success: false,
          error: "A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."
        };
      }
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

  approveOrder(orderId: string, managerId: string, managerName: string): { success: boolean; order?: OrderRecord; error?: string } {
    return this.confirmGuestOrder(orderId, managerId, managerName, "manager");
  }

  holdGuestOrder(orderId: string, staffId: string, staffName: string, staffRole: string, reason: string, holdUntil: string, tellGuest?: boolean): { success: boolean; order?: OrderRecord; alreadyHandledBy?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    const openStatuses = ["new", "pending_approval", "placed", "on_hold"];
    if (!openStatuses.includes(order.status)) {
      return {
        success: false,
        alreadyHandledBy: order.approved_by || order.confirmed_by || "another staff member",
        error: \`Order has already been handled (current status: \${order.status}).\`
      };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    order.status = "on_hold";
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

    if (order.status === "delivered" || order.status === "cancelled") {
      return {
        success: false,
        alreadyHandledBy: order.approved_by || "another staff member",
        error: \`Order is already \${order.status}.\`
      };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    order.status = "cancelled";
    order.cancel_reason = reason;
    order.cancel_tell_guest = tellGuest !== false;
    order.updated_at = now;

    if (order.payment_status === "paid" || order.payment_status === "paid_upi") {
      (order as any).refund_required = true;
    }

    this.addOrderStatusHistory(order.id, oldStatus, "cancelled", "cancel", staffName, staffRole, reason);
    this.save();
    return { success: true, order };
  }

  declineOrder(orderId: string, managerId: string, reason?: string): { success: boolean; order?: OrderRecord; error?: string } {
    return this.cancelGuestOrder(orderId, managerId, "Manager", "manager", reason || "Declined by management", true);
  }

  confirmOrderByPhone(orderId: string, staffId: string, staffName: string): { success: boolean; order?: OrderRecord; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };
    const now = new Date().toISOString();
    order.call_confirmed_by = staffName;
    (order as any).call_confirmed_by_id = staffId;
    order.call_confirmed_at = now;
    order.updated_at = now;
    this.save();
    return { success: true, order };
  }

  editPendingOrder(orderId: string, items: any[], notes?: string): OrderRecord | null {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return null;
    if (notes !== undefined) order.notes = notes;
    order.updated_at = new Date().toISOString();
    this.save();
    return order;
  }

  waiterAcceptOrder(orderId: string, waiterId: string, waiterName: string): { success: boolean; order?: OrderRecord; kot?: KotRecord; alreadyAcceptedBy?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };

    if (order.status !== "confirmed") {
      return {
        success: false,
        alreadyAcceptedBy: order.assigned_waiter_name || "another waiter",
        error: order.assigned_waiter_name ? \`Accepted by \${order.assigned_waiter_name}\` : "Order is not in confirmed status."
      };
    }

    const now = new Date().toISOString();
    const oldStatus = order.status;
    order.status = "waiter_assigned";
    order.assigned_waiter_id = waiterId;
    order.assigned_waiter_name = waiterName;
    order.waiter_assigned_at = now;
    order.updated_at = now;

    if (!this.data.kots) this.data.kots = [];
    const todayStr = now.split("T")[0].replace(/-/g, "");
    const seq = (this.data.kots.length + 1);
    const kotNumber = \`KOT-\${todayStr}-\${String(seq).padStart(3, "0")}\`;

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
      placed_by: waiterId,
      placed_by_name: waiterName,
      items: orderItems.map(oi => ({
        menu_item_id: oi.menu_item_id,
        item_name: oi.item_name,
        quantity: oi.quantity,
        modifiers: oi.modifiers,
        notes: oi.notes,
        is_sold_out: false
      })),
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
    order.status = "on_the_way";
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

    // Post to folio charges exactly once if room bill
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
              description: \`\${oi.item_name} (\${order.order_number})\`,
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

  // --- Guest Portal Sessions, Verification & Rate-Limiting ---
  createGuestPortalSession(input: Omit<GuestPortalSessionRecord, "id" | "created_at" | "last_seen_at" | "revoked_at">): GuestPortalSessionRecord {
    if (!this.data.guestPortalSessions) this.data.guestPortalSessions = [];
    const now = new Date().toISOString();
    const session: GuestPortalSessionRecord = {
      id: "gps_" + crypto.randomUUID(),
      ...input,
      revoked_at: null,
      last_seen_at: now,
      created_at: now
    };
    this.data.guestPortalSessions.push(session);
    this.save();
    return session;
  }

  findGuestPortalSessionByTokenHash(tokenHash: string): GuestPortalSessionRecord | undefined {
    if (!this.data.guestPortalSessions) return undefined;
    return this.data.guestPortalSessions.find(s => s.session_token_hash === tokenHash);
  }

  findGuestPortalSessionById(id: string): GuestPortalSessionRecord | undefined {
    if (!this.data.guestPortalSessions) return undefined;
    return this.data.guestPortalSessions.find(s => s.id === id);
  }

  revokeGuestPortalSession(id: string): boolean {
    if (!this.data.guestPortalSessions) return false;
    const s = this.data.guestPortalSessions.find(s => s.id === id);
    if (!s) return false;
    s.revoked_at = new Date().toISOString();
    this.save();
    return true;
  }

  touchGuestPortalSession(id: string): void {
    if (!this.data.guestPortalSessions) return;
    const s = this.data.guestPortalSessions.find(s => s.id === id);
    if (s) {
      s.last_seen_at = new Date().toISOString();
      this.save();
    }
  }

  recordVerificationAttempt(attempt: Omit<VerificationAttemptRecord, "id" | "attempted_at"> & { attempted_at?: string }): VerificationAttemptRecord {
    if (!this.data.verificationAttempts) this.data.verificationAttempts = [];
    const rec: VerificationAttemptRecord = {
      id: "va_" + crypto.randomUUID(),
      ...attempt,
      attempted_at: attempt.attempted_at || new Date().toISOString()
    };
    this.data.verificationAttempts.push(rec);
    this.save();
    return rec;
  }

  getRecentVerificationAttempts(windowMinutes: number): VerificationAttemptRecord[] {
    if (!this.data.verificationAttempts) return [];
    const cutoff = Date.now() - windowMinutes * 60 * 1000;
    return this.data.verificationAttempts.filter(a => new Date(a.attempted_at).getTime() >= cutoff);
  }

  isRoomUnverifiedPaused(roomNumber: string): RoomUnverifiedLockRecord | undefined {
    if (!this.data.roomUnverifiedLocks) return undefined;
    return this.data.roomUnverifiedLocks.find(l => l.room_number === roomNumber && l.unlocked_at === null);
  }

  getLastRoomUnlockTime(roomNumber: string): number {
    if (!this.data.roomUnverifiedLocks) return 0;
    const unlocks = this.data.roomUnverifiedLocks
      .filter(l => l.room_number === roomNumber && l.unlocked_at !== null)
      .map(l => new Date(l.unlocked_at!).getTime());
    return unlocks.length > 0 ? Math.max(...unlocks) : 0;
  }

  pauseRoomUnverified(roomNumber: string, reason: string): RoomUnverifiedLockRecord {
    if (!this.data.roomUnverifiedLocks) this.data.roomUnverifiedLocks = [];
    const existing = this.isRoomUnverifiedPaused(roomNumber);
    if (existing) return existing;
    const lock: RoomUnverifiedLockRecord = {
      room_number: roomNumber,
      locked_at: new Date().toISOString(),
      reason,
      unlocked_at: null,
      unlocked_by: null
    };
    this.data.roomUnverifiedLocks.push(lock);
    this.save();
    return lock;
  }

  unlockRoomUnverified(roomNumber: string, staffName: string): boolean {
    if (!this.data.roomUnverifiedLocks) return false;
    const lock = this.isRoomUnverifiedPaused(roomNumber);
    if (!lock) return false;
    lock.unlocked_at = new Date().toISOString();
    lock.unlocked_by = staffName;
    this.save();
    return true;
  }

  getActivePausedRooms(): RoomUnverifiedLockRecord[] {
    if (!this.data.roomUnverifiedLocks) return [];
    return this.data.roomUnverifiedLocks.filter(l => l.unlocked_at === null);
  }

  createGuestPortalOrder(params: {
    session: GuestPortalSessionRecord;
    items: { menuItemId: string; quantity: number }[];
    paymentChoice: "room_bill" | "pay_now";
    type?: "food" | "room_items";
    notes?: string;
    activeStay?: StayRecord;
    room?: RoomRecord;
    fraudFlags?: string[];
    publicIp?: string | null;
  }): { order: OrderRecord; items: OrderItemRecord[] } {
    if (!params.items || params.items.length === 0) {
      throw new Error("Order must contain at least one item.");
    }

    const orderType: "food" | "room_items" = params.type === "room_items" ? "room_items" : "food";
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const todayStr = now.split("T")[0].replace(/-/g, "");
    this.orderSequence += 1;
    const orderNumber = \`KOT-\${todayStr}-\${String(this.orderSequence).padStart(3, "0")}\`;
    const orderId = "ord_" + crypto.randomUUID();
    const trackingId = "trk_" + crypto.randomUUID();

    let subtotalPaise = 0;
    const orderItemsToInsert: OrderItemRecord[] = [];

    if (orderType === "room_items") {
      const catalogue = this.getRoomItemCatalogue();
      for (const itemInput of params.items) {
        const qty = Math.floor(Number(itemInput.quantity));
        if (!qty || qty <= 0) {
          throw new Error("Item quantity must be a positive integer.");
        }
        const roomItem = catalogue.find(i => i.id === itemInput.menuItemId);
        if (!roomItem) {
          throw new Error(\`Room item \${itemInput.menuItemId} does not exist.\`);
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
          throw new Error(\`Menu item \${itemInput.menuItemId} does not exist.\`);
        }
        if (menuItem.is_sold_out) {
          throw new Error(\`Item "\${menuItem.name}" is currently sold out.\`);
        }
        const totalItemPaise = menuItem.price_paise * qty;
        subtotalPaise += totalItemPaise;
        orderItemsToInsert.push({
          id: "oi_" + crypto.randomUUID(),
          order_id: orderId,
          menu_item_id: menuItem.id,
          item_name: menuItem.name,
          unit_price_paise: menuItem.price_paise,
          tax_percent: menuItem.tax_percent,
          quantity: qty,
          total_paise: totalItemPaise,
          created_at: now
        });
      }
    }

    const taxPaise = orderType === "room_items" ? Math.round(subtotalPaise * 0.18) : Math.round(subtotalPaise * 0.05);
    const totalPaise = subtotalPaise + taxPaise;

    const highValueThreshold = this.getSettingValue<number>("guest_portal_high_value_paise", 300000);
    const retentionHours = this.getSettingValue<number>("guest_portal_unverified_retention_hours", 24);
    const isUnoccupied = !params.activeStay || !params.room || params.room.status !== "occupied";
    const expiresAt = isUnoccupied ? new Date(nowMs + retentionHours * 3600 * 1000).toISOString() : null;

    const paymentStatus: OrderRecord["payment_status"] =
      params.paymentChoice === "room_bill" ? "charged_to_room" : "pending";

    const orderRecord: OrderRecord = {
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
      // TODO: CONFIRM WITH LAWYER (DPDP) — null unless ip_logging_enabled === true
      public_ip: params.publicIp || null,
      rejection_reason: null
    };

    this.data.orders.push(orderRecord);
    this.data.orderItems.push(...orderItemsToInsert);
    this.addOrderStatusHistory(orderRecord.id, "none", "pending_approval", "guest_create", params.session.entered_name, "guest");
    this.save();
    return { order: orderRecord, items: orderItemsToInsert };
  }

  purgeExpiredUnverifiedRequests(nowMs: number = Date.now()): number {
    const expiredIds = new Set<string>();
    for (const o of this.data.orders) {
      if (o.is_unoccupied_room_request && o.expires_at && new Date(o.expires_at).getTime() <= nowMs) {
        expiredIds.add(o.id);
      }
    }
    if (expiredIds.size === 0) return 0;
    this.data.orders = this.data.orders.filter(o => !expiredIds.has(o.id));
    this.data.orderItems = this.data.orderItems.filter(oi => !expiredIds.has(oi.order_id));
    this.save();
    return expiredIds.size;
  }

  deleteUnverifiedRequest(orderId: string): boolean {
    const o = this.data.orders.find(ord => ord.id === orderId);
    if (!o || !o.is_unoccupied_room_request) return false;
    this.data.orders = this.data.orders.filter(ord => ord.id !== orderId);
    this.data.orderItems = this.data.orderItems.filter(oi => oi.order_id !== orderId);
    this.save();
    return true;
  }

  purgeExpiredOrderIps(nowMs: number = Date.now()): number {
    const retentionDays = this.getSettingValue<number>("ip_logging_retention_days", 30);
    const cutoff = nowMs - retentionDays * 24 * 3600 * 1000;
    let cleared = 0;
    for (const o of this.data.orders) {
      if (o.public_ip && new Date(o.created_at).getTime() < cutoff) {
        o.public_ip = null;
        cleared++;
      }
    }
    if (cleared > 0) this.save();
    return cleared;
  }
`;

const lastDbExport = 'export const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");';
const closingBraceIdx = code.lastIndexOf('}');

code = code.slice(0, closingBraceIdx) + '\n\n' + methodsToInject + '\n}\n\n' + lastDbExport + '\n';

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log('Successfully applied clean complete extensions to client.ts');
