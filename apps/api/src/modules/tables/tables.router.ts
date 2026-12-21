import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent, mapAlarmToDTO } from "../alarms/alarms.router.js";
import { shouldRingAlarmForUser } from "../alarms/alarm-rules.service.js";
import { sendAlarmPushToUsers } from "../devices/devices.service.js";
import { formatTableLabel } from "@coastal-view/shared";

export const tablesRouter = Router();

function getTableSection(tableNumber: string): string {
  const s = String(tableNumber).toLowerCase();
  if (s.startsWith("mc-") || s.includes("mocktail")) return "Mocktail Counter";
  return "Restaurant";
}

// GET /api/v1/tables — List all tables with section, timers, status, assignment, and active order stats
tablesRouter.get("/", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), (req: Request, res: Response) => {
  const tables = db.getRestaurantTables();
  const allOrders = db.getOrders();
  const idleLimitMinutes = Number(db.getSettingValue<number>("waiter_table_idle_minutes", 20));
  const nowMs = Date.now();
  const assignments = db.data.tableAssignments || [];
  const reservations = (db.data.tableReservations || []).filter((r: any) => r.status === "active");

  const result = tables.map((t: any) => {
    let currentOrderNumber: string | null = null;
    let currentOrderStatus: string | null = null;
    let activeItemsCount = 0;
    let totalPaise = 0;
    let seatedAt: string | null = null;
    let lastOrderAt: string | null = null;
    let needsAttention = false;

    if (t.current_order_id) {
      const order = allOrders.find(o => o.id === t.current_order_id && o.status !== "cancelled");
      if (order) {
        currentOrderNumber = order.order_number;
        currentOrderStatus = order.status;
        totalPaise = order.total_paise;
        seatedAt = order.created_at;
        lastOrderAt = order.updated_at || order.created_at;
        const items = db.getOrderItems(order.id);
        activeItemsCount = items.reduce((sum, i) => sum + i.quantity, 0);
        const idleMin = (nowMs - new Date(lastOrderAt).getTime()) / 60000;
        if (idleMin >= idleLimitMinutes && order.status !== "delivered") {
          needsAttention = true;
        }
      }
    }

    const assign = assignments.find((a: any) => a.table_number === t.table_number);
    const reservation = reservations.find((r: any) => r.table_number === t.table_number) || null;

    let displayStatus: string = t.status;
    if (t.status === "busy" && currentOrderStatus === "ready") {
      displayStatus = "ready_to_serve";
    } else if (t.status === "busy" && currentOrderStatus) {
      displayStatus = "order_in_progress";
    }

    return {
      id: t.id,
      tableNumber: t.table_number,
      section: t.section || assign?.section || getTableSection(t.table_number),
      capacity: t.capacity,
      status: t.status,
      displayStatus,
      currentOrderId: t.current_order_id || null,
      currentOrderNumber,
      currentOrderStatus,
      activeItemsCount,
      totalPaise,
      seatedAt,
      lastOrderAt,
      needsAttention,
      assignedWaiterId: assign?.waiter_id || null,
      isMyTable: assign?.waiter_id === req.user!.id,
      reservation,
      updatedAt: t.updated_at
    };
  });

  res.json({ tables: result });
});

// GET /api/v1/tables/:tableNumber/bill-preview — Consolidated KOT bill + occupied rooms for popup
tablesRouter.get("/:tableNumber/bill-preview", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), (req: Request, res: Response) => {
  const tableNumber = String(req.params.tableNumber);
  const table = db.getRestaurantTables().find((t: any) => t.table_number === tableNumber);
  if (!table) {
    return res.status(404).json({ error: `Table ${tableNumber} not found.` });
  }

  const allOrders = db.getOrders();
  const activeOrder =
    (table.current_order_id
      ? allOrders.find(o => o.id === table.current_order_id && o.status !== "cancelled")
      : undefined) ||
    allOrders.find(
      o =>
        o.table_number === tableNumber &&
        !["cancelled", "rejected", "settled"].includes(o.status) &&
        o.payment_status === "pending"
    );

  const items = activeOrder
    ? db.getOrderItems(activeOrder.id).filter(oi => !oi.is_cancelled)
    : [];
  const kots = activeOrder
    ? (db.data.kots || []).filter((k: any) => k.order_id === activeOrder.id)
    : [];

  const subtotalPaise = activeOrder?.subtotal_paise ?? items.reduce((s, i) => s + (i.total_paise || 0), 0);
  const taxPaise =
    activeOrder?.tax_paise ??
    items.reduce((s, i) => s + Math.round(((i.total_paise || 0) * (i.tax_percent ?? 5)) / 100), 0);
  const discountPaise = Number((activeOrder as any)?.discount_paise || 0);
  const totalPaise = Math.max(0, subtotalPaise + taxPaise - discountPaise);

  const waiterUser = activeOrder?.placed_by ? db.findUserById(activeOrder.placed_by) : undefined;

  // Occupied rooms for "Attach to Room"
  const occupiedRooms = db
    .getRooms()
    .filter(r => r.status === "occupied")
    .map(r => {
      const stay = db.findActiveStayByRoomId(r.id);
      const guestName = stay?.lead_guest_name || (stay?.guest_id ? db.findGuestById(stay.guest_id)?.full_name : undefined) || "In-house Guest";
      return {
        roomId: r.id,
        roomNumber: r.room_number,
        stayId: stay?.id || null,
        guestName
      };
    })
    .filter(r => Boolean(r.stayId))
    .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));

  res.json({
    table: {
      tableNumber: table.table_number,
      status: table.status,
      capacity: table.capacity,
      currentOrderId: activeOrder?.id || null
    },
    order: activeOrder
      ? {
          id: activeOrder.id,
          orderNumber: activeOrder.order_number,
          kotNumbers: kots.map((k: any) => k.kot_number).filter(Boolean),
          waiterName: waiterUser?.full_name || activeOrder.placed_by_name || "Staff",
          status: activeOrder.status,
          paymentStatus: activeOrder.payment_status,
          subtotalPaise,
          taxPaise,
          discountPaise,
          discountReason: (activeOrder as any).discount_reason || null,
          totalPaise,
          createdAt: activeOrder.created_at
        }
      : null,
    items: items.map(oi => {
      const mi = db.findMenuItemById(oi.menu_item_id);
      return {
        id: oi.id,
        menuItemId: oi.menu_item_id,
        itemName: oi.item_name,
        quantity: oi.quantity,
        unitPricePaise: oi.unit_price_paise,
        taxPercent: oi.tax_percent ?? (mi ? db.getMenuItemEffectiveTaxRate(mi, oi.unit_price_paise) : 5),
        taxTreatment: (oi as any).tax_treatment || (mi as any)?.tax_treatment || "restaurant_service",
        totalPaise: oi.total_paise,
        notes: oi.notes || null
      };
    }),
    occupiedRooms
  });
});

// PATCH /api/v1/tables/:tableNumber/status — Update table status (free, busy, bill_requested, needs_cleaning)
tablesRouter.patch("/:tableNumber/status", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), (req: Request, res: Response) => {
  const tableNumber = String(req.params.tableNumber);
  const { status, currentOrderId } = req.body || {};

  if (!["free", "busy", "bill_requested", "needs_cleaning"].includes(status)) {
    return res.status(400).json({ error: "Invalid table status." });
  }

  const success = db.updateTableStatus(tableNumber, status as any, currentOrderId);
  if (!success) {
    return res.status(404).json({ error: `Table ${tableNumber} not found.` });
  }

  logAudit({
    userId: req.user?.id,
    action: "table:status_updated",
    entityType: "restaurant_table",
    entityId: tableNumber,
    afterState: { status, currentOrderId },
    ipAddress: req.ip
  });

  res.json({ success: true, tableNumber, status });
});

// POST /api/v1/tables/:tableNumber/reserve — Hold / reserve a table
tablesRouter.post("/:tableNumber/reserve", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), (req: Request, res: Response) => {
  const tableNumber = String(req.params.tableNumber);
  const { guestLabel = "Reserved", reservedForTime = "", partySize = 2, notes = "" } = req.body || {};
  if (!String(guestLabel).trim() || !String(reservedForTime).trim()) {
    return res.status(400).json({ error: "Reservation name and time are required." });
  }
  if (!db.data.tableReservations) db.data.tableReservations = [];
  const rec = {
    id: "tres_" + crypto.randomUUID(),
    table_number: tableNumber,
    guest_label: String(guestLabel).trim(),
    reserved_for_time: String(reservedForTime).trim(),
    party_size: Number(partySize) || 2,
    notes: String(notes).trim(),
    status: "active",
    created_by: req.user!.id,
    created_at: new Date().toISOString()
  };
  db.data.tableReservations.push(rec);
  db.save();
  res.status(201).json({ success: true, reservation: rec });
});

// POST /api/v1/tables/:tableNumber/move — Move active order to another free table
tablesRouter.post("/:tableNumber/move", requireAuth, requireRole(["waiter", "manager", "owner"]), async (req: Request, res: Response) => {
  const fromTable = String(req.params.tableNumber);
  const toTable = String(req.body?.toTableNumber || "");
  if (!toTable || fromTable === toTable) {
    return res.status(400).json({ error: "Select a different destination table." });
  }
  const tables = db.getRestaurantTables();
  const src = tables.find(t => t.table_number === fromTable);
  const dst = tables.find(t => t.table_number === toTable);
  if (!src || !dst) return res.status(404).json({ error: "Table not found." });
  if (!src.current_order_id) return res.status(400).json({ error: "Source table has no active order." });
  if (dst.status !== "free" || dst.current_order_id) {
    return res.status(409).json({ error: "Destination table is already occupied." });
  }

  const order = db.findOrderById(src.current_order_id);
  if (order) {
    order.table_number = toTable;
    order.updated_at = new Date().toISOString();
    const kots = (db.data.kots || []).filter((k: any) => k.order_id === order.id);
    kots.forEach((k: any) => {
      k.table_number = toTable;
    });
  }

  db.updateTableStatus(toTable, src.status as any, src.current_order_id);
  db.updateTableStatus(fromTable, "free", undefined);
  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });
  res.json({ success: true, fromTable, toTable, orderId: src.current_order_id });
});

// POST /api/v1/tables/merge — Merge source table orders into target table
tablesRouter.post("/merge", requireAuth, requireRole(["waiter", "manager", "owner"]), async (req: Request, res: Response) => {
  const { sourceTableNumber, targetTableNumber } = req.body || {};
  const srcNum = String(sourceTableNumber || "");
  const dstNum = String(targetTableNumber || "");
  if (!srcNum || !dstNum || srcNum === dstNum) {
    return res.status(400).json({ error: "Select two distinct tables to merge." });
  }
  const tables = db.getRestaurantTables();
  const src = tables.find(t => t.table_number === srcNum);
  const dst = tables.find(t => t.table_number === dstNum);
  if (!src || !dst) return res.status(404).json({ error: "Table not found." });
  if (!src.current_order_id || !dst.current_order_id) {
    return res.status(400).json({ error: "Both tables must have active orders to merge." });
  }

  const srcOrder = db.findOrderById(src.current_order_id);
  const dstOrder = db.findOrderById(dst.current_order_id);
  if (!srcOrder || !dstOrder) return res.status(404).json({ error: "Order not found." });
  if (
    srcOrder.status === "cancelled" ||
    srcOrder.status === "settled" ||
    dstOrder.status === "cancelled" ||
    dstOrder.status === "settled"
  ) {
    return res.status(400).json({ error: "Cannot merge cancelled or settled orders." });
  }

  (db.data.orderItems || []).forEach((oi: any) => {
    if (oi.order_id === srcOrder.id) oi.order_id = dstOrder.id;
  });
  (db.data.kots || []).forEach((k: any) => {
    if (k.order_id === srcOrder.id) {
      k.order_id = dstOrder.id;
      k.table_number = dstNum;
    }
  });
  (db.data.stockReservations || []).forEach((r: any) => {
    if (r.order_id === srcOrder.id && r.status === "active") {
      r.order_id = dstOrder.id;
    }
  });
  db.recalculateOrderTotals(dstOrder.id);

  srcOrder.status = "cancelled";
  (srcOrder as any).is_merged = true;
  srcOrder.subtotal_paise = 0;
  srcOrder.tax_paise = 0;
  srcOrder.total_paise = 0;
  srcOrder.cancel_reason = `Merged into Table ${dstNum}`;
  srcOrder.updated_at = new Date().toISOString();
  db.updateTableStatus(srcNum, "free", undefined);
  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });

  res.json({ success: true, mergedOrderId: dstOrder.id, totalPaise: dstOrder.total_paise });
});

// POST /api/v1/tables/assign — Manager/Owner assigns tables to a waiter for the shift
tablesRouter.post("/assign", requireAuth, requireRole(["manager", "owner"]), (req: Request, res: Response) => {
  const { waiterId, tableNumbers = [], section = "Indoor" } = req.body || {};
  if (!waiterId || !Array.isArray(tableNumbers)) {
    return res.status(400).json({ error: "waiterId and tableNumbers[] are required." });
  }
  if (!db.data.tableAssignments) db.data.tableAssignments = [];
  const tblSet = new Set(tableNumbers.map(String));
  db.data.tableAssignments = db.data.tableAssignments.filter((a: any) => !tblSet.has(a.table_number));
  const now = new Date().toISOString();
  for (const num of tblSet) {
    db.data.tableAssignments.push({
      id: "ta_" + crypto.randomUUID(),
      table_number: num,
      waiter_id: String(waiterId),
      section: String(section),
      assigned_by: req.user!.id,
      assigned_at: now
    });
  }
  db.save();
  res.json({ success: true, assignedCount: tblSet.size });
});

// POST /api/v1/tables — Add an extra restaurant table / mocktail counter (Manager/Owner only)
tablesRouter.post("/", requireAuth, requireRole(["manager", "owner"]), (req: Request, res: Response) => {
  const { tableNumber, capacity = 4, section } = req.body || {};
  const cleanNum = String(tableNumber || "").trim();
  if (!cleanNum) {
    return res.status(400).json({ error: "Table number/name is required." });
  }
  const existing = db.getRestaurantTables().find(
    (t: any) => String(t.table_number).toLowerCase() === cleanNum.toLowerCase()
  );
  if (existing) {
    return res.status(409).json({ error: `Table ${cleanNum} already exists.` });
  }
  const created = db.addRestaurantTable(cleanNum, Math.max(1, Number(capacity) || 4)) as any;
  if (section) {
    created.section = String(section).trim();
    db.save();
  }
  logAudit({
    userId: req.user?.id,
    action: "table:created",
    entityType: "table",
    entityId: created.id,
    afterState: { tableNumber: created.table_number, capacity: created.capacity, section: created.section },
    ipAddress: req.ip
  });
  res.status(201).json({ success: true, table: created });
});

// PATCH /api/v1/tables/:id — Edit a table's name/number, capacity, or section (Manager/Owner only)
tablesRouter.patch("/:id", requireAuth, requireRole(["manager", "owner"]), (req: Request, res: Response) => {
  const tableId = String(req.params.id || "").trim();
  const { tableNumber, capacity, section } = req.body || {};

  if (tableNumber === undefined && capacity === undefined && section === undefined) {
    return res.status(400).json({ error: "Provide at least one field to update (tableNumber, capacity, or section)." });
  }

  const existingBefore = db.getRestaurantTables().find(t => t.id === tableId || t.table_number === tableId);
  const beforeSnapshot = existingBefore
    ? { tableNumber: existingBefore.table_number, capacity: existingBefore.capacity, section: existingBefore.section }
    : undefined;

  const result = db.updateRestaurantTable(tableId, { tableNumber, capacity, section });
  if ("error" in result) {
    if (result.error === "not_found") {
      return res.status(404).json({ error: "Table not found." });
    }
    if (result.error === "empty_name") {
      return res.status(400).json({ error: "Table name/number cannot be empty." });
    }
    return res.status(409).json({ error: "Another table with that name already exists." });
  }

  logAudit({
    userId: req.user?.id,
    action: "table:updated",
    entityType: "table",
    entityId: result.table.id,
    beforeState: beforeSnapshot,
    afterState: {
      tableNumber: result.table.table_number,
      capacity: result.table.capacity,
      section: result.table.section
    },
    ipAddress: req.ip
  });

  res.json({ success: true, table: result.table, previousTableNumber: result.oldTableNumber });
});

// POST /api/v1/tables/:tableNumber/request-bill — Notifies cashier/manager & returns table total
tablesRouter.post("/:tableNumber/request-bill", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), (req: Request, res: Response) => {
  const tableNumber = String(req.params.tableNumber);
  const table = db.getRestaurantTables().find(t => t.table_number === tableNumber);
  if (!table) return res.status(404).json({ error: `Table ${tableNumber} not found.` });

  db.updateTableStatus(tableNumber, "bill_requested", table.current_order_id);
  const order = table.current_order_id ? db.findOrderById(table.current_order_id) : undefined;

  const tblLabel = formatTableLabel(tableNumber);
  const alarm = db.createAlarm({
    title: `Bill Requested · ${tblLabel}`,
    description: `${req.user!.fullName} requested the bill for ${tblLabel}${order ? ` (₹${(order.total_paise / 100).toFixed(2)})` : ""}.`,
    category: "billing_request" as any,
    urgency: "medium",
    targetRoles: ["reception", "manager"]
  });
  const dto = mapAlarmToDTO(alarm);
  const eligible = db.getUsers()
    .filter(u => u.is_active !== false && shouldRingAlarmForUser(alarm, u.id, db, Date.now(), { isDevicePlayback: false }).allow)
    .map(u => u.id);

  if (eligible.length > 0) {
    broadcastAlarmEvent({
      type: "alarm_created",
      alarm: dto,
      targetUserIds: eligible,
      message: alarm.title
    });
    sendAlarmPushToUsers(eligible, {
      id: alarm.id,
      category: alarm.category,
      summary: `${alarm.title} — ${alarm.description}`,
      payment: "Bill Request",
      verification: "verified",
      ttl: 120,
      collapseKey: `alarm_${alarm.id}`
    }).catch(() => {});
  }

  res.json({
    success: true,
    tableNumber,
    orderId: order?.id || null,
    totalPaise: order?.total_paise ?? 0
  });
});
