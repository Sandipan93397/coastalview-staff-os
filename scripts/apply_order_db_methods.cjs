const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. Add KotItemRecord, KotRecord, OrderStatusHistoryRecord interfaces if missing
if (!content.includes('export interface KotRecord')) {
  const target = 'export interface MenuItemRecord {';
  const additions = `export interface KotItemRecord {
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

export interface MenuItemRecord {`;
  content = content.replace(target, additions);
}

// 2. Remove any duplicate simple stub at the end of client.ts (lines after markOrderDeliveredAndPostFolio)
const endMatch = content.lastIndexOf('export const db = new MemoryDbClient');
if (endMatch !== -1) {
  // Check if there is duplicate confirmGuestOrder before export const db
  const duplicateBlock = content.slice(endMatch - 2000, endMatch);
  if (duplicateBlock.includes('confirmGuestOrder(orderId: string, confirmedBy: string)')) {
    const dupStart = content.lastIndexOf('confirmGuestOrder(orderId: string, confirmedBy: string)');
    content = content.slice(0, dupStart) + '\n}\n\n' + content.slice(endMatch);
  }
}

// 3. Ensure DatabaseState has kots, orderStatusHistory
content = content.replace(
  '  roomItemCatalogue: RoomItemCatalogueRecord[];',
  `  roomItemCatalogue: RoomItemCatalogueRecord[];
  kots: KotRecord[];
  orderStatusHistory: OrderStatusHistoryRecord[];`
);

// 4. Ensure MemoryDbClient.data initializes kots and orderStatusHistory
content = content.replace(
  '    roomItemCatalogue: [],',
  `    roomItemCatalogue: [],
    kots: [],
    orderStatusHistory: [],`
);

// 5. Replace confirmGuestOrder, holdGuestOrder, cancelGuestOrder, waiterAcceptOrder, markOrderPickup, markOrderDeliveredAndPostFolio
const methodsBlockRegex = /confirmGuestOrder\([\s\S]*?markOrderDeliveredAndPostFolio\([\s\S]*?\n  \}/;

const replacementMethods = `confirmGuestOrder(orderId: string, staffId: string, staffName: string, staffRole: string): { success: boolean; order?: OrderRecord; alreadyHandledBy?: string; error?: string } {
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

  // KOT operations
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

  updateRoomItemCatalogue(id: string, updates: Partial<RoomItemCatalogueRecord>): RoomItemCatalogueRecord | null {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const item = this.data.roomItemCatalogue.find(i => i.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.save();
    return item;
  }`;

content = content.replace(methodsBlockRegex, replacementMethods);

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('client.ts updated with full order state machine and Kot methods');
