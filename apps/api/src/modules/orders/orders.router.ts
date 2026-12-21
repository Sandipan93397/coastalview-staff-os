import crypto from "crypto";
import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requirePermission, requireRole } from "../../middleware/auth.js";
import { PermissionCode, MenuItemDTO, OrderDTO, CreateOrderPayload, convertPaiseToWords, formatTableLabel } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent, mapAlarmToDTO } from "../alarms/alarms.router.js";
import { shouldRingAlarmForUser } from "../alarms/alarm-rules.service.js";
import { sendAlarmPushToUsers } from "../devices/devices.service.js";
import {
  enqueueAndDispatchJob,
  acceptOffer,
  finishAssignmentsBySubject,
  cancelJobBySubject,
  settleOrderRoutingAndAlarms
} from "../routing/routing.service.js";
import { getRoutingSettings } from "../routing/routing.settings.js";
import { syncOrderLifecycleWithKitchenAndAlarms } from "../kitchen/kitchen.service.js";
import {
  adjustOrderReservation,
  appendStockLedger,
  computeMenuAvailability,
  dishAvailabilityKey,
  getEffectiveUnitCostPaise,
  InsufficientStockError,
  releaseOrderStock,
  reserveOrderStock
} from "../inventory/inventory.engine.js";
import { reconcileInventoryAlerts } from "../inventory/inventory.alerts.js";

export const ordersRouter = Router();

// 1. Get menu items with category grouping
ordersRouter.get("/menu", (req: Request, res: Response) => {
  const items = (db.getMenuItems as any)(false, false);
  const categories = (db.getMenuCategories as any)(false);
  const catMap = new Map<string, any>(categories.map((c: any) => [c.id, c]));
  const availability = computeMenuAvailability(db);

  const result: any[] = items.map((m: any) => {
    const cat = catMap.get(m.category_id);
    const taxRate = db.getMenuItemEffectiveTaxRate(m, m.price_paise);
    const itemAvail = availability.byKey.get(dishAvailabilityKey(m.id, null, null));
    const variants = db.getMenuVariants(m.id).map(v => {
      const vAvail = availability.byKey.get(dishAvailabilityKey(m.id, v.id, null));
      return {
        id: v.id,
        itemId: v.item_id,
        code: v.code,
        name: v.name,
        pricePaise: v.price_paise,
        diet: v.diet,
        isActive: v.is_active !== false,
        sortOrder: v.sort_order ?? 1,
        isSoldOut: vAvail ? vAvail.effectiveSoldOut : m.is_sold_out === true,
        portionsAvailable: vAvail ? vAvail.portionsAvailable : null,
        limitingIngredientName: vAvail ? vAvail.limitingIngredientName ?? null : null,
        hasRecipe: vAvail ? vAvail.hasRecipe : false
      };
    });
    const options = db.getMenuItemOptions(m.id).map(o => ({
      id: o.id,
      itemId: o.item_id,
      code: o.code,
      name: o.name,
      extraPricePaise: o.extra_price_paise ?? 0,
      isActive: o.is_active !== false,
      sortOrder: o.sort_order ?? 1
    }));
    const modifiers = db.getMenuModifiers(m.id).map(mod => ({
      id: mod.id,
      itemId: mod.item_id,
      name: mod.name,
      pricePaise: mod.price_paise,
      isActive: mod.is_active !== false
    }));

    return {
      id: m.id,
      code: m.code || m.id,
      categoryId: m.category_id,
      categoryName: cat?.name || "Other",
      name: m.name,
      nameHi: m.name_hi,
      diet: m.diet || (m.is_veg ? "V" : "N"),
      isVeg: m.diet === "V" || m.is_veg,
      pricePaise: m.price_paise,
      taxPercent: taxRate,
      taxCategoryId: m.tax_category_id || cat?.default_tax_category_id,
      taxTreatment: m.tax_treatment || null,
      mrpPaise: m.mrp_paise ?? null,
      exemptReason: m.exempt_reason ?? null,
      isSoldOut: itemAvail ? itemAvail.effectiveSoldOut : m.is_sold_out === true,
      manualSoldOut: m.is_sold_out === true,
      autoSoldOut: itemAvail ? itemAvail.autoSoldOut : false,
      hasRecipe: itemAvail ? itemAvail.hasRecipe : false,
      portionsAvailable: itemAvail ? itemAvail.portionsAvailable : null,
      limitingIngredientName: itemAvail ? itemAvail.limitingIngredientName ?? null : null,
      prepTimeMinutes: m.prep_time_minutes ?? 10,
      station: m.station || cat?.station || "kitchen",
      note: m.note,
      photoKey: m.photo_key,
      photoUrl: m.photo_url,
      sortOrder: m.sort_order ?? 1,
      isActive: m.is_active !== false,
      showInPos: m.show_in_pos !== false,
      showInPortal: m.show_in_portal !== false,
      byWeight: m.by_weight === true,
      needsConfirm: m.needs_confirm === true,
      confirmReason: m.confirm_reason,
      variants,
      options,
      modifiers,
      finalPricePaise: Math.round(m.price_paise * (1 + taxRate / 100)),
      appliedGstPercent: taxRate
    };
  });

  res.json({ categories, items: result });
});

// 2. Toggle item sold out status (Lead Cook / Manager / Owner)
ordersRouter.patch("/menu/:id/toggle-sold-out", requireAuth, requirePermission(PermissionCode.MENU_MANAGE), (req: Request, res: Response) => {
  if (req.user?.role === "cook" && !req.user.leadCook) {
    return res.status(403).json({
      error: "Forbidden: Only the lead cook, manager, or owner can mark menu items sold out."
    });
  }
  const itemId = String(req.params.id);
  const item = db.findMenuItemById(itemId);
  if (!item) {
    return res.status(404).json({ error: "Menu item not found." });
  }

  db.toggleMenuItemSoldOut(itemId);

  logAudit({
    userId: req.user?.id,
    action: "menu:sold_out_toggle",
    entityType: "menu_item",
    entityId: itemId,
    beforeState: { isSoldOut: item.is_sold_out },
    afterState: { isSoldOut: !item.is_sold_out },
    ipAddress: req.ip
  });

  res.json({ success: true, isSoldOut: item.is_sold_out });
});

// 3. Create F&B Order / KOT (Table, Room charge or Takeaway)
ordersRouter.post("/", requireAuth, requirePermission(PermissionCode.POS_ORDER_CREATE), async (req: Request, res: Response) => {
  const payload: CreateOrderPayload & {
    overrideReason?: string;
    orderType?: "normal" | "staff_meal" | "complimentary";
    staffMealReason?: string;
  } = req.body;

  const isManagerOrOwner = req.user?.role === "manager" || req.user?.role === "owner";
  const orderType = payload.orderType || "normal";
  if ((orderType === "staff_meal" || orderType === "complimentary") && !isManagerOrOwner) {
    return res.status(403).json({ error: "Staff meals and complimentary orders require manager or owner approval." });
  }
  if (payload.overrideReason && !isManagerOrOwner) {
    return res.status(403).json({ error: "Only manager or owner can override out-of-stock items." });
  }

  try {
    const { order, items, kot, isAppended } = db.createOrder(payload, req.user?.id, "waiter") as any;

    try {
      const stockResult = reserveOrderStock(db, {
        orderId: order.id,
        lines: items.map((oi: any, idx: number) => ({
          orderItemId: oi.id,
          menuItemId: oi.menu_item_id,
          variantId: (payload.items[idx] as any)?.variantId ?? oi.variant_id ?? null,
          optionId: (payload.items[idx] as any)?.optionId ?? oi.option_id ?? null,
          itemName: oi.item_name,
          quantity: oi.quantity,
          weightGrams: (payload.items[idx] as any)?.weightGrams
        })),
        userId: req.user?.id,
        allowOverride: isManagerOrOwner && Boolean(payload.overrideReason),
        overrideReason: payload.overrideReason
      });

      for (const oi of items) {
        const snap = stockResult.snapshotsByOrderItemId.get(oi.id);
        if (snap) {
          oi.recipe_version_id = snap.recipeVersionId;
          oi.recipe_snapshot = snap.snapshot;
          oi.unit_cost_paise = snap.unitCostPaise;
        }
        const mItem = db.findMenuItemById(oi.menu_item_id);
        if (mItem) {
          const anyOi = oi as any;
          const treatment = (mItem as any).tax_treatment || "restaurant_service";
          const catId = mItem.tax_category_id || (
            treatment === "goods_mrp" ? "goods_mrp_water" : treatment === "exempt_nil" ? "exempt_nil" : "restaurant_food"
          );
          const cat = db.getEffectiveTaxCategoryById(catId);
          anyOi.tax_treatment = treatment;
          anyOi.tax_category_id = catId;
          anyOi.hsn_sac_code = cat?.sac_code || "";
          anyOi.tax_rate_percent =
            treatment === "exempt_nil" || treatment === "non_gst_pass_through"
              ? 0
              : cat
              ? cat.default_rate_percent
              : db.getEffectiveTaxRate(catId, oi.unit_price_paise);
          anyOi.mrp_paise = (mItem as any).mrp_paise ?? null;
          anyOi.exempt_reason = (mItem as any).exempt_reason ?? null;
        }
      }

      if (orderType === "staff_meal" || orderType === "complimentary") {
        order.order_type = orderType;
        order.staff_meal_reason = payload.staffMealReason || orderType;
        order.payment_status = "waived";
        order.subtotal_paise = 0;
        order.tax_paise = 0;
        order.total_paise = 0;
      }

      if (stockResult.usedOverride) {
        logAudit({
          userId: req.user?.id,
          action: "inventory:negative_override",
          entityType: "order",
          entityId: order.id,
          reason: payload.overrideReason,
          afterState: { orderNumber: order.order_number, overrideReason: payload.overrideReason },
          ipAddress: req.ip
        });
      }

      reconcileInventoryAlerts(db);
      if (
        order.target_type !== "room" &&
        ["paid", "paid_cash", "paid_upi"].includes(String(order.payment_status || "").toLowerCase())
      ) {
        db.recordSettlementBill(order, {
          settledBy: req.user?.id,
          settledByName: req.user?.fullName,
          paymentMode: payload.paymentMethod || order.payment_status,
          paymentStatus: order.payment_status
        });
      }
      db.save();
    } catch (stockErr: any) {
      // Roll back order/items/KOT on insufficient stock
      if (!isAppended) {
        db.data.orders = db.data.orders.filter(o => o.id !== order.id);
        if (order.table_number) {
          db.updateTableStatus(order.table_number, "free", null);
        }
      }
      const itemIds = new Set(items.map((i: any) => i.id));
      db.data.orderItems = db.data.orderItems.filter(oi => !itemIds.has(oi.id));
      if (kot) {
        db.data.kots = (db.data.kots || []).filter((k: any) => k.id !== kot.id);
      }
      if (isAppended) {
        db.recalculateOrderTotals(order.id);
      }
      db.save();
      if (stockErr instanceof InsufficientStockError) {
        return res.status(409).json({
          error: stockErr.message,
          code: stockErr.code,
          shortItems: stockErr.shortItems
        });
      }
      throw stockErr;
    }
    const targetLabel = order.room_number
      ? `Room ${order.room_number}`
      : (order.table_number ? formatTableLabel(order.table_number) : "Takeaway");
    const itemsSummary = items.map((i: any) => `${i.quantity}x ${i.item_name}`).join(", ");

    logAudit({
      userId: req.user?.id,
      action: isAppended ? "pos:order_appended" : "pos:order_placed",
      entityType: "order",
      entityId: order.id,
      afterState: {
        orderNumber: order.order_number,
        kotNumber: kot?.kot_number,
        targetType: order.target_type,
        target_type: order.target_type,
        roomNumber: order.room_number,
        tableNumber: order.table_number,
        totalPaise: order.total_paise,
        paymentStatus: order.payment_status
      },
      reason: `Order placed by ${req.user?.role} (${req.user?.fullName})`,
      ipAddress: req.ip
    });

    // Staff-placed orders go DIRECTLY to the cook via smart routing
    try {
      const routingSettings = getRoutingSettings(db);
      await enqueueAndDispatchJob({
        jobType: "kitchen_ticket",
        targetRole: "cook",
        subjectType: "kot",
        subjectId: kot?.id || order.id,
        weight: routingSettings.weights.cookTicket,
        priority: "high",
        metadata: {
          title: `Food Order ${kot?.kot_number || order.order_number} · ${targetLabel}`,
          description: `${itemsSummary} · Placed by ${req.user?.fullName || "Waiter"}`,
          category: "order",
          alarmType: "order_for_kitchen",
          roomNumber: order.room_number || undefined,
          tableNumber: order.table_number || undefined,
          targetType: order.target_type,
          placedBy: req.user?.id,
          triggeredBy: req.user?.id,
          orderId: order.id,
          kotId: kot?.id,
          itemsSummary
        }
      }, db);
      broadcastAlarmEvent({
        type: "kitchen_updated",
        alarm: {
          id: "kds_new_" + (kot?.id || order.id),
          title: `New KOT ${kot?.kot_number || order.order_number}`,
          description: itemsSummary,
          category: "order",
          urgency: "high",
          targetRoles: ["cook"],
          orderId: order.id,
          kotId: kot?.id,
          status: "active",
          escalationLevel: 1,
          createdAt: new Date().toISOString()
        }
      });
    } catch {
      // safe fallback
    }

    await flushPostgresWrites(db, { timeoutMs: 2500 });

    res.status(201).json({
      success: true,
      order: {
        id: order.id,
        orderNumber: order.order_number,
        targetType: order.target_type,
        target_type: order.target_type,
        roomNumber: order.room_number,
        tableNumber: order.table_number,
        totalPaise: order.total_paise,
        status: order.status,
        paymentStatus: order.payment_status,
        approvalStatus: order.approval_status,
        approval_status: order.approval_status,
        placedBy: order.placed_by,
        placed_by: order.placed_by
      },
      kot,
      items,
      isAppended: Boolean(isAppended)
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

function isOrderVisibleToWaiter(order: any, waiterId: string): boolean {
  if (order.placed_by === waiterId || order.assigned_waiter_id === waiterId) return true;
  if (order.assigned_waiter_id && order.assigned_waiter_id !== waiterId) return false;
  const offers = (db.data.jobOffers || []).filter(
    (jo: any) =>
      jo.status === "offered" &&
      (db.data.workQueue || []).some((wq: any) => wq.id === jo.job_id && wq.subject_id === order.id)
  );
  if (offers.length > 0 && offers.some((jo: any) => jo.user_id === waiterId)) return true;
  const alarms = db.getAlarms().filter(a => a.status === "active" && a.order_id === order.id);
  if (
    alarms.some(
      a => a.offered_to_user_id === waiterId || (a.escalation_level >= 2 && a.target_roles.includes("waiter"))
    )
  ) {
    return true;
  }
  return !order.assigned_waiter_id && offers.length === 0 && alarms.length === 0;
}

// 3b. Waiter My Open Orders
ordersRouter.get("/my-orders", requireAuth, requirePermission(PermissionCode.POS_ORDER_VIEW), (req: Request, res: Response) => {
  const userId = req.user?.id;
  const allOrders = db.getOrders();
  const myOrders = allOrders.filter(
    o => (o.placed_by === userId || o.assigned_waiter_id === userId) && ["placed", "waiter_assigned", "preparing", "ready", "on_the_way"].includes(o.status)
  );

  const result: OrderDTO[] = myOrders.map(o => {
    const items = db.getOrderItems(o.id).map(oi => ({
      menuItemId: oi.menu_item_id,
      name: oi.item_name,
      quantity: oi.quantity,
      modifiers: oi.modifiers,
      notes: oi.notes,
      unitPricePaise: oi.unit_price_paise,
      totalPaise: oi.total_paise
    }));
    return {
      id: o.id,
      orderNumber: o.order_number,
      source: (o.source as any),
      targetType: o.target_type,
      roomNumber: o.room_number || undefined,
      tableNumber: o.table_number || undefined,
      status: o.status,
      items,
      subtotalPaise: o.subtotal_paise ?? o.total_paise,
      taxPaise: o.tax_paise ?? 0,
      totalPaise: o.total_paise,
      paymentStatus: o.payment_status,
      readyAt: o.ready_at,
      createdAt: o.created_at
    };
  });

  res.json({ orders: result });
});

// 3c. Orders Waiting For Pickup
ordersRouter.get("/waiting-pickup", requireAuth, requirePermission(PermissionCode.POS_ORDER_VIEW), (req: Request, res: Response) => {
  const allOrders = db.getOrders();
  const readyOrders = allOrders
    .filter(o => o.status === "ready")
    .filter(o => req.user?.role !== "waiter" || isOrderVisibleToWaiter(o, req.user.id));

  const result: OrderDTO[] = readyOrders.map(o => {
    const items = db.getOrderItems(o.id).map(oi => ({
      name: oi.item_name,
      quantity: oi.quantity,
      unitPricePaise: oi.unit_price_paise,
      totalPaise: oi.total_paise
    }));
    return {
      id: o.id,
      orderNumber: o.order_number,
      source: (o.source as any),
      targetType: o.target_type,
      roomNumber: o.room_number || undefined,
      tableNumber: o.table_number || undefined,
      status: o.status,
      placedBy: o.placed_by || undefined,
      placedByName: o.placed_by_name || undefined,
      readyAt: o.ready_at,
      items,
      subtotalPaise: o.subtotal_paise ?? o.total_paise,
      taxPaise: o.tax_paise ?? 0,
      totalPaise: o.total_paise,
      paymentStatus: o.payment_status,
      createdAt: o.created_at
    };
  });

  res.json({ orders: result });
});

// 3d. Mark Delivered
// Old duplicate /:id/delivered removed in favor of state machine handler below

// 3e. Request Bill (Table or Takeaway)
ordersRouter.post("/:id/request-bill", requireAuth, requirePermission(PermissionCode.POS_ORDER_VIEW), (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const order = db.findOrderById(orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });

  if (order.table_number) {
    db.updateTableStatus(order.table_number, "bill_requested", order.id);
  }

  const alarm = db.createAlarm({
    title: `Bill Requested: ${order.table_number ? formatTableLabel(order.table_number) : `Takeaway ${order.order_number}`}`,
    description: `Total: ${order.total_paise} paise. Waiter requested bill settlement.`,
    category: "front_desk",
    urgency: "medium",
    targetRoles: ["reception", "manager"],
    tableNumber: order.table_number || undefined,
    orderId: order.id
  });

  const billDto = mapAlarmToDTO(alarm);
  const billTargets = db.getUsers()
    .filter(u => u.is_active !== false && shouldRingAlarmForUser(alarm, u.id, db, Date.now(), { isDevicePlayback: false }).allow)
    .map(u => u.id);

  if (billTargets.length > 0) {
    broadcastAlarmEvent({
      type: "alarm_created",
      alarm: billDto,
      targetUserIds: billTargets,
      message: `Bill requested for ${order.table_number ? formatTableLabel(order.table_number) : `Takeaway ${order.order_number}`}`
    });
    sendAlarmPushToUsers(billTargets, {
      id: alarm.id,
      category: alarm.category,
      roomNumber: alarm.room_number || undefined,
      summary: `${alarm.title} — ${alarm.description}`,
      payment: "Bill Request",
      verification: "verified",
      ttl: 120,
      collapseKey: `alarm_${alarm.id}`
    }).catch(() => {});
  }

  res.json({ success: true, order });
});

// 3f. Cancel Sent Item
ordersRouter.post("/:id/cancel-item", requireAuth, requirePermission(PermissionCode.POS_ORDER_CANCEL), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const { orderItemId, reason, managerPin } = req.body;

  if (!orderItemId || !reason) {
    return res.status(400).json({ error: "orderItemId and reason are required." });
  }

  const order = db.findOrderById(orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (order.status === "settled" || order.status === "cancelled" || String(order.payment_status).startsWith("paid")) {
    return res.status(400).json({ error: `Cannot cancel item on ${order.status} order.` });
  }

  const item = db.getOrderItems(order.id).find(oi => oi.id === orderItemId);
  if (!item) return res.status(404).json({ error: "Order item not found." });
  if (item.is_cancelled) {
    return res.status(400).json({ error: "Order item is already cancelled." });
  }

  // Above ₹500 (50,000 paise), requires manager approval
  if (item.total_paise > 50000 && req.user?.role !== "manager" && req.user?.role !== "owner") {
    if (!managerPin) {
      return res.status(403).json({ error: "Cancelling items over ₹500 requires Manager PIN approval.", requiresManagerPin: true });
    }
    const managers = db.getUsers().filter(u => {
      const r = db.findRoleById(u.role_id);
      return (r?.name === "manager" || r?.name === "owner") && u.pin_hash;
    });
    let pinValid = false;
    for (const m of managers) {
      const { verifyPin } = await import("../../utils/password.js");
      if (await verifyPin(m.pin_hash!, managerPin)) {
        pinValid = true;
        break;
      }
    }
    if (!pinValid) {
      return res.status(401).json({ error: "Invalid Manager PIN." });
    }
  }

  item.is_cancelled = true;
  item.cancelled_reason = reason;

  // Recalculate totals consistently with discount and tax treatment
  db.recalculateOrderTotals(order.id);
  const updatedOrder = db.findOrderById(order.id) || order;
  // Keep room folio charge in sync if attached to a stay
  for (const fc of db.data.folioCharges || []) {
    if (fc.order_id === order.id) {
      (fc as any).amount_paise = updatedOrder.total_paise;
      (fc as any).total_paise = updatedOrder.total_paise;
    }
  }

  logAudit({
    userId: req.user?.id,
    action: "pos:item_cancelled",
    entityType: "order_item",
    entityId: item.id,
    reason,
    afterState: { itemName: item.item_name, itemTotalPaise: item.total_paise, newOrderTotal: order.total_paise },
    ipAddress: req.ip
  });

  // Release active reservations for this cancelled item (or log wastage if already consumed)
  const itemReservations = (db.data.stockReservations || []).filter(
    r => r.order_id === order.id && r.order_item_id === item.id
  );
  for (const resRec of itemReservations) {
    if (resRec.status === "active") {
      resRec.status = "released";
      resRec.override_reason = reason;
      resRec.updated_at = new Date().toISOString();
    } else if (resRec.status === "consumed") {
      const invItem = db.data.inventoryItems?.find(i => i.id === resRec.inventory_item_id);
      const unitCost = invItem ? getEffectiveUnitCostPaise(db, invItem) : 0;
      db.data.wastageRecords?.push({
        id: crypto.randomUUID(),
        inventory_item_id: resRec.inventory_item_id,
        menu_item_id: item.menu_item_id,
        quantity_base: resRec.quantity_base,
        reason: "returned_by_guest",
        cost_paise: resRec.quantity_base * unitCost,
        notes: `Item cancelled after prep: ${reason}`,
        recorded_by: req.user?.id ?? null,
        created_at: new Date().toISOString()
      });
    }
  }
  reconcileInventoryAlerts(db);

  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });
  syncOrderLifecycleWithKitchenAndAlarms(
    order.id,
    "edited",
    `Item ${item.item_name} cancelled: ${reason}`,
    req.user!.id,
    req.user!.fullName,
    db
  );
  res.json({ success: true, order, cancelledItem: item });
});

// PATCH /api/v1/orders/:id/items — Adjust item quantities (+/-) on an open table/order bill
ordersRouter.patch("/:id/items", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const { items, reason } = req.body || {};

  const order = db.findOrderById(orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });

  const prevResSnapshot = (db.data.stockReservations || [])
    .filter(r => r.order_id === orderId)
    .map(r => ({
      ref: r,
      status: r.status,
      override_reason: r.override_reason,
      updated_at: r.updated_at
    }));
  const prevWastageLen = (db.data.wastageRecords || []).length;

  const beforeTotal = order.total_paise;
  const result = db.updateOrderItemQuantities(orderId, items, reason);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Failed to update order items." });
  }

  // Release reservations / log wastage for items reduced to 0
  if (result.removedItems && result.removedItems.length > 0) {
    const removedIds = new Set(result.removedItems.map(i => i.id));
    for (const resRec of db.data.stockReservations || []) {
      if (resRec.order_id !== orderId || !removedIds.has(resRec.order_item_id || "")) continue;
      if (resRec.status === "active") {
        resRec.status = "released";
        resRec.override_reason = reason || "Removed via bill edit";
        resRec.updated_at = new Date().toISOString();
      } else if (resRec.status === "consumed") {
        const invItem = db.data.inventoryItems?.find(i => i.id === resRec.inventory_item_id);
        const unitCost = invItem ? getEffectiveUnitCostPaise(db, invItem) : 0;
        const removedOi = result.removedItems.find(i => i.id === resRec.order_item_id);
        db.data.wastageRecords?.push({
          id: crypto.randomUUID(),
          inventory_item_id: resRec.inventory_item_id,
          menu_item_id: removedOi?.menu_item_id,
          quantity_base: resRec.quantity_base,
          reason: "returned_by_guest",
          cost_paise: resRec.quantity_base * unitCost,
          notes: `Removed during bill edit: ${reason || "qty reduced to 0"}`,
          recorded_by: req.user?.id ?? null,
          created_at: new Date().toISOString()
        });
      }
    }
  }

  // Sync remaining active stock reservations if the order uses recipe reservations
  const hasActiveReservations = (db.data.stockReservations || []).some(
    r => r.order_id === orderId && r.status === "active"
  );
  if (hasActiveReservations) {
    try {
      adjustOrderReservation(db, {
        orderId,
        newLines: (result.items || []).map((oi: any) => ({
          orderItemId: oi.id,
          menuItemId: oi.menu_item_id,
          variantId: oi.variant_id ?? null,
          optionId: oi.option_id ?? null,
          itemName: oi.item_name,
          quantity: oi.quantity
        })),
        userId: req.user?.id,
        allowOverride: req.user?.role === "manager" || req.user?.role === "owner"
      });
    } catch (err: any) {
      if (err instanceof InsufficientStockError && result.previousSnapshot) {
        // Restore previous item quantities and reservation/wastage records cleanly on stock shortfall
        const allItems = db.getOrderItems(orderId);
        for (const prev of result.previousSnapshot) {
          const oi = allItems.find(x => x.id === prev.id);
          if (oi) {
            oi.quantity = prev.quantity;
            oi.total_paise = prev.total_paise;
            oi.is_cancelled = prev.is_cancelled;
            (oi as any).cancelled_reason = prev.cancelled_reason;
          }
        }
        for (const snap of prevResSnapshot) {
          snap.ref.status = snap.status;
          snap.ref.override_reason = snap.override_reason;
          snap.ref.updated_at = snap.updated_at;
        }
        if (db.data.wastageRecords && db.data.wastageRecords.length > prevWastageLen) {
          db.data.wastageRecords.length = prevWastageLen;
        }
        db.recalculateOrderTotals(orderId);
        db.save();
        return res.status(409).json({ error: err.message, code: err.code, shortItems: err.shortItems });
      }
      throw err;
    }
  }

  reconcileInventoryAlerts(db);
  logAudit({
    userId: req.user?.id,
    action: "order:items_edited",
    entityType: "order",
    entityId: order.id,
    reason: reason || "Table bill item quantity adjustment",
    beforeState: { totalPaise: beforeTotal },
    afterState: {
      totalPaise: result.order.total_paise,
      itemsCount: (result.items || []).reduce((s, i) => s + i.quantity, 0)
    },
    ipAddress: req.ip
  });

  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });
  syncOrderLifecycleWithKitchenAndAlarms(
    order.id,
    "edited",
    reason || "Order item quantities updated",
    req.user!.id,
    req.user!.fullName,
    db
  );

  res.json({
    success: true,
    order: {
      id: result.order.id,
      orderNumber: result.order.order_number,
      subtotalPaise: result.order.subtotal_paise,
      taxPaise: result.order.tax_paise,
      totalPaise: result.order.total_paise
    },
    items: result.items
  });
});

// 4. Kitchen Display System (KDS) live orders
ordersRouter.get("/kitchen-tickets", requireAuth, requirePermission(PermissionCode.KITCHEN_DISPLAY_VIEW), (req: Request, res: Response) => {
  const allOrders = db.getOrders();
  const liveOrders = allOrders.filter(o => ["placed", "preparing", "ready"].includes(o.status));
  const isCookViewer = req.user?.role === "cook";

  const result: OrderDTO[] = liveOrders.map(o => {
    const items = db.getOrderItems(o.id).map(oi => ({
      name: oi.item_name,
      quantity: oi.quantity,
      unitPricePaise: isCookViewer ? 0 : oi.unit_price_paise,
      totalPaise: isCookViewer ? 0 : oi.total_paise
    }));

    return {
      id: o.id,
      orderNumber: o.order_number,
      targetType: o.target_type,
      roomNumber: o.room_number || undefined,
      guestName: isCookViewer ? undefined : (o.guest_name || undefined),
      status: o.status,
      kitchenNotes: o.notes || undefined,
      items,
      subtotalPaise: isCookViewer ? 0 : (o.subtotal_paise ?? o.total_paise),
      taxPaise: isCookViewer ? 0 : (o.tax_paise ?? 0),
      totalPaise: isCookViewer ? 0 : o.total_paise,
      paymentStatus: isCookViewer ? "redacted" : o.payment_status,
      createdAt: o.created_at
    };
  });

  res.json({ orders: result });
});

// 5. Update order state (Cook & Waiter)
ordersRouter.patch("/:id/status", requireAuth, requireRole(["owner", "manager", "reception", "cook", "waiter"]), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const { status } = req.body;

  if (req.user?.role === "cook" && status === "delivered") {
    return res.status(403).json({ error: "Cooks cannot mark orders as delivered." });
  }

  if (!["placed", "preparing", "ready", "delivered", "cancelled"].includes(status)) {
    return res.status(400).json({ error: "Invalid status value." });
  }

  const existingOrder = db.findOrderById(orderId);
  if (!existingOrder) {
    return res.status(404).json({ error: "Order not found." });
  }
  if (existingOrder.status === "settled" && status === "cancelled") {
    return res.status(400).json({ error: "Cannot cancel a settled order." });
  }

  const success = db.updateOrderStatus(orderId, status);
  if (!success) {
    return res.status(404).json({ error: "Order not found." });
  }
  if (status === "cancelled") {
    const cancelledOrd = db.findOrderById(orderId);
    if (cancelledOrd?.table_number) {
      const tbl = db.getRestaurantTables().find(t => t.table_number === cancelledOrd.table_number);
      if (tbl && tbl.current_order_id === orderId) {
        db.updateTableStatus(cancelledOrd.table_number, "free", null);
      }
    }
    releaseOrderStock(db, orderId, "Order status set to cancelled");
    if (db.data.settlementBills) {
      db.data.settlementBills = db.data.settlementBills.filter((b: any) => b.order_id !== orderId);
    }
    if (db.data.folioCharges) {
      db.data.folioCharges = db.data.folioCharges.filter((fc: any) => fc.order_id !== orderId);
    }
    reconcileInventoryAlerts(db);
    db.save();
    syncOrderLifecycleWithKitchenAndAlarms(
      orderId,
      "cancelled",
      "Order status set to cancelled",
      req.user?.id || "system",
      req.user?.fullName || "Staff",
      db
    );
  } else if (status === "delivered") {
    await settleOrderRoutingAndAlarms(
      orderId,
      "delivered",
      req.user?.id || "system",
      req.user?.fullName || "Staff",
      db
    );
  }

  await flushPostgresWrites(db, { timeoutMs: 2500 });
  res.json({ success: true, status });
});

// 6. Waiter Orders
ordersRouter.get("/waiter-tickets", requireAuth, requirePermission(PermissionCode.POS_ORDER_VIEW), (req: Request, res: Response) => {
  const allOrders = db.getOrders();
  const isWaiterViewer = req.user?.role === "waiter";
  const waiterOrders = allOrders
    .filter(o => o.status !== "cancelled")
    .filter(o => !isWaiterViewer || isOrderVisibleToWaiter(o, req.user!.id))
    .slice(-30);

  const result: OrderDTO[] = waiterOrders.map(o => {
    const items = db.getOrderItems(o.id).map(oi => ({
      name: oi.item_name,
      quantity: oi.quantity,
      unitPricePaise: oi.unit_price_paise,
      totalPaise: oi.total_paise
    }));

    return {
      id: o.id,
      orderNumber: o.order_number,
      targetType: o.target_type,
      roomNumber: o.room_number || undefined,
      guestName: isWaiterViewer ? undefined : (o.guest_name || undefined),
      status: o.status,
      kitchenNotes: o.notes || undefined,
      items,
      subtotalPaise: o.subtotal_paise ?? o.total_paise,
      taxPaise: o.tax_paise ?? 0,
      totalPaise: o.total_paise,
      paymentStatus: o.payment_status,
      createdAt: o.created_at
    };
  });

  res.json({ orders: result });
});

// Helper to format order for Staff (Owner, Manager, Reception)
function mapOrderToStaffDTO(o: any): OrderDTO {
  const items = db.getOrderItems(o.id).map(oi => ({
    menuItemId: oi.menu_item_id,
    name: oi.item_name,
    quantity: oi.quantity,
    modifiers: (oi as any).modifiers || [],
    notes: (oi as any).notes || "",
    unitPricePaise: oi.unit_price_paise,
    totalPaise: oi.total_paise
  }));

  let realLeadGuestName: string | null = null;
  let inHouseMobile: string | null = null;
  const stay = o.stay_id
    ? db.data.stays.find(s => s.id === o.stay_id)
    : (o.room_number ? db.findActiveStayByRoomNumber(o.room_number) : undefined);
  if (stay) {
    const stayGuestsRes: any = db.getStayGuestsOrdered(stay.id);
    const leadGuest =
      stayGuestsRes?.leadGuest ??
      (Array.isArray(stayGuestsRes) ? stayGuestsRes[0]?.guest || stayGuestsRes[0] : undefined);
    if (leadGuest) {
      realLeadGuestName = leadGuest.full_name;
      inHouseMobile = leadGuest.mobile;
    }
  }

  return {
    id: o.id,
    orderNumber: o.order_number,
    source: (o.source as any),
    type: o.type || "food",
    targetType: o.target_type,
    roomNumber: o.room_number || undefined,
    guestName: o.guest_name || undefined,
    status: o.status,
    approvalStatus: o.approval_status || "pending",
    holdReason: o.hold_reason || null,
    holdUntil: o.hold_until || null,
    cancelReason: o.cancel_reason || null,
    cancelTellGuest: o.cancel_tell_guest || null,
    confirmedBy: o.confirmed_by || null,
    confirmedAt: o.confirmed_at || null,
    assignedWaiterId: o.assigned_waiter_id || null,
    assignedWaiterName: o.assigned_waiter_name || null,
    waiterAssignedAt: o.waiter_assigned_at || null,
    readyAt: o.ready_at || null,
    pickedUpAt: o.picked_up_at || null,
    deliveredAt: o.delivered_at || null,
    kitchenNotes: o.notes || undefined,
    verificationStatus: o.verification_status || "verified",
    typedName: o.typed_name || o.guest_name || null,
    realLeadGuestName,
    inHouseMobile,
    callConfirmedBy: o.call_confirmed_by || null,
    callConfirmedAt: o.call_confirmed_at || null,
    guestSessionId: o.guest_session_id || null,
    trackingId: o.tracking_id || null,
    paymentChoice: o.payment_choice || (o.payment_status === "charged_to_room" ? "room_bill" : "pay_now"),
    highValueFlag: Boolean(o.high_value_flag),
    fraudFlags: o.fraud_flags || [],
    rejectionReason: o.rejection_reason || null,
    guestRating: o.guest_rating || null,
    guestFeedback: o.guest_feedback || null,
    items,
    subtotalPaise: o.subtotal_paise || o.total_paise,
    taxPaise: o.tax_paise || 0,
    totalPaise: o.total_paise,
    paymentStatus: o.payment_status,
    createdAt: o.created_at
  };
}

// 7a. Comprehensive Guest Orders Board (Owner, Manager, Reception)
ordersRouter.get("/guest-orders", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (_req: Request, res: Response) => {
  db.purgeExpiredUnverifiedRequests();
  const allOrders = db.getOrders().filter(o => !o.is_unoccupied_room_request);

  // Group into 5 board columns: New, On hold, In progress, Done, Cancelled
  const newOrders = allOrders.filter(o => o.status === "new" || o.status === "pending_approval").map(mapOrderToStaffDTO);
  const onHoldOrders = allOrders.filter(o => o.status === "on_hold").map(mapOrderToStaffDTO);
  const inProgressOrders = allOrders.filter(o => ["confirmed", "waiter_assigned", "preparing", "ready", "on_the_way"].includes(o.status)).map(mapOrderToStaffDTO);
  const doneOrders = allOrders.filter(o => o.status === "delivered").map(mapOrderToStaffDTO);
  const cancelledOrders = allOrders.filter(o => o.status === "cancelled" || o.status === "rejected").map(mapOrderToStaffDTO);

  res.json({
    new: newOrders,
    on_hold: onHoldOrders,
    in_progress: inProgressOrders,
    done: doneOrders,
    cancelled: cancelledOrders,
    summary: {
      newCount: newOrders.length,
      heldCount: onHoldOrders.length,
      totalActiveCount: newOrders.length + onHoldOrders.length
    }
  });
});

// 7. Pending Room Bill & Guest Portal Approvals (Compatibility Endpoint)
ordersRouter.get("/pending-approvals", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (req: Request, res: Response) => {
  db.purgeExpiredUnverifiedRequests();
  const allOrders = db.getOrders();
  const pending = allOrders.filter(o => (o.status === "pending_approval" || o.status === "new" || o.status === "on_hold") && !o.is_unoccupied_room_request);

  res.json({ pendingOrders: pending.map(mapOrderToStaffDTO) });
});

// 7b. Record Phone Call Confirmation (Manager / Reception)
ordersRouter.post("/:id/confirm-call", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const result = db.confirmOrderByPhone(orderId, req.user!.id, req.user!.fullName);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Could not record call confirmation." });
  }

  logAudit({
    userId: req.user!.id,
    action: "order:call_confirmed",
    entityType: "order",
    entityId: orderId,
    afterState: {
      callConfirmedBy: result.order.call_confirmed_by,
      callConfirmedAt: result.order.call_confirmed_at
    },
    ipAddress: req.ip
  });

  res.json({ success: true, order: mapOrderToStaffDTO(result.order) });
});

// 7c. Edit Pending Guest Order (Manager / Reception)
ordersRouter.patch("/:id/edit", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const { items, notes } = req.body || {};

  const existingBefore = db.findOrderById(orderId);
  const prevNotes = existingBefore?.notes;
  const prevOrderItemsSnap = (db.data.orderItems || [])
    .filter(oi => oi.order_id === orderId)
    .map(oi => ({ ...oi }));

  const result = db.editPendingOrder(orderId, items, notes);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Failed to edit order." });
  }

  // If order is already confirmed and has active reservations, adjust them atomically
  if (result.order.status === "confirmed" || (db.data.stockReservations || []).some(r => r.order_id === orderId && r.status === "active")) {
    try {
      adjustOrderReservation(db, {
        orderId,
        newLines: (result.items || []).map((oi: any) => ({
          orderItemId: oi.id,
          menuItemId: oi.menu_item_id,
          variantId: oi.variant_id ?? null,
          optionId: oi.option_id ?? null,
          itemName: oi.item_name,
          quantity: oi.quantity
        })),
        userId: req.user!.id
      });
      reconcileInventoryAlerts(db);
    } catch (err: any) {
      if (err instanceof InsufficientStockError) {
        if (db.data.orderItems) {
          db.data.orderItems = db.data.orderItems.filter(oi => oi.order_id !== orderId);
          db.data.orderItems.push(...prevOrderItemsSnap);
        }
        if (existingBefore) existingBefore.notes = prevNotes;
        db.recalculateOrderTotals(orderId);
        db.save();
        return res.status(409).json({ error: err.message, code: err.code, shortItems: err.shortItems });
      }
      throw err;
    }
  }

  logAudit({
    userId: req.user!.id,
    action: "order:edited",
    entityType: "order",
    entityId: orderId,
    afterState: {
      totalPaise: result.order.total_paise,
      highValueFlag: result.order.high_value_flag,
      itemsCount: result.items?.length || 0
    },
    ipAddress: req.ip
  });

  syncOrderLifecycleWithKitchenAndAlarms(
    orderId,
    "edited",
    "Order items or notes edited",
    req.user!.id,
    req.user!.fullName,
    db
  );

  await flushPostgresWrites(db, { timeoutMs: 2500 });
  res.json({ success: true, order: mapOrderToStaffDTO(result.order), items: result.items });
});

// 7d. Quiet Unverified Requests (Unoccupied / Nonexistent Rooms — Zero Alarms)
ordersRouter.get("/unverified-requests", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (_req: Request, res: Response) => {
  db.purgeExpiredUnverifiedRequests();
  const requests = db
    .getOrders()
    .filter(o => o.is_unoccupied_room_request && o.status !== "cancelled")
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map(o => ({
      id: o.id,
      orderNumber: o.order_number,
      roomNumber: o.room_number || "",
      typedName: o.typed_name || o.guest_name || "",
      paymentChoice: o.payment_choice || "room_bill",
      totalPaise: o.total_paise,
      expiresAt: o.expires_at || null,
      createdAt: o.created_at,
      items: db.getOrderItems(o.id).map(oi => ({
        menuItemId: oi.menu_item_id,
        name: oi.item_name,
        quantity: oi.quantity,
        unitPricePaise: oi.unit_price_paise,
        totalPaise: oi.total_paise
      }))
    }));

  res.json({ requests });
});

ordersRouter.delete("/unverified-requests/:id", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const deleted = db.deleteUnverifiedRequest(orderId);
  if (!deleted) {
    return res.status(404).json({ error: "Unverified request not found." });
  }

  logAudit({
    userId: req.user?.id,
    action: "order:unverified_request_dismissed",
    entityType: "order",
    entityId: orderId,
    ipAddress: req.ip
  });

  res.json({ success: true });
});

// ==========================================
// 8. STAFF ORDER ACTIONS: CONFIRM, HOLD, CANCEL
// ==========================================

// 8a. CONFIRM GUEST ORDER
const handleConfirmOrder = async (req: Request, res: Response) => {
  try {
    const orderId = String(req.params.id);
    const staffId = req.user!.id;
    const staffName = req.user!.fullName;
    const staffRole = req.user!.role;

    const result = db.confirmGuestOrder(orderId, staffId, staffName, staffRole);
    if (!result.success || !result.order) {
      if (result.alreadyHandledBy) {
        return res.status(409).json({ error: result.error, alreadyHandledBy: result.alreadyHandledBy });
      }
      return res.status(400).json({ error: result.error || "Confirmation failed" });
    }

    const order = result.order;
    const confirmedOrderItems = db.getOrderItems(order.id);

    // Reserve stock on guest order confirmation (if not room_items)
    if (order.type !== "room_items") {
      const isManagerOrOwner = staffRole === "manager" || staffRole === "owner";
      const { overrideReason } = req.body || {};
      try {
        const stockRes = reserveOrderStock(db, {
          orderId: order.id,
          lines: confirmedOrderItems.map((oi: any) => ({
            orderItemId: oi.id,
            menuItemId: oi.menu_item_id,
            variantId: oi.variant_id ?? null,
            optionId: oi.option_id ?? null,
            itemName: oi.item_name,
            quantity: oi.quantity
          })),
          userId: staffId,
          allowOverride: isManagerOrOwner && Boolean(overrideReason),
          overrideReason
        });
        for (const oi of confirmedOrderItems) {
          const snap = stockRes.snapshotsByOrderItemId.get(oi.id);
          if (snap) {
            oi.recipe_version_id = snap.recipeVersionId;
            oi.recipe_snapshot = snap.snapshot;
            oi.unit_cost_paise = snap.unitCostPaise;
          }
        }
        reconcileInventoryAlerts(db);
      } catch (stockErr: any) {
        order.status = "pending_approval";
        order.approval_status = "pending";
        order.approved_by = null;
        order.approved_at = null;
        db.save();
        if (stockErr instanceof InsufficientStockError) {
          return res.status(409).json({
            error: stockErr.message,
            code: stockErr.code,
            shortItems: stockErr.shortItems
          });
        }
        throw stockErr;
      }
    }

    logAudit({
      userId: staffId,
      action: "order:confirmed",
      entityType: "order",
      entityId: order.id,
      afterState: { status: "confirmed", confirmedBy: staffName },
      ipAddress: req.ip
    });

    // Silence any active manager/reception alarm for this order
    const activeAlarms = db.getAlarms().filter(a => a.status === "active" && a.order_id === order.id);
    for (const alarm of activeAlarms) {
      db.claimAlarm(alarm.id, staffId, staffName);
      broadcastAlarmEvent({
        type: "alarm_claimed",
        alarm: {
          id: alarm.id,
          title: alarm.title,
          description: `Handled by ${staffName}`,
          category: alarm.category,
          urgency: alarm.urgency,
          targetRoles: alarm.target_roles,
          roomNumber: order.room_number || undefined,
          status: "claimed",
          claimedBy: staffId,
          claimedByName: staffName,
          claimedAt: new Date().toISOString(),
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        message: `Handled by ${staffName}`
      });
    }

    const orderItems = db.getOrderItems(order.id);
    const itemsText = orderItems.map((i: any) => `${i.quantity}x ${i.item_name}`).join(", ");

    const routingSettings = getRoutingSettings(db);
    if (order.type === "room_items") {
      // ROOM ITEMS: route to lowest-load available Housekeeper
      await enqueueAndDispatchJob({
        jobType: "housekeeping_delivery",
        targetRole: "housekeeping",
        subjectType: "order",
        subjectId: order.id,
        weight: routingSettings.weights.housekeepingDelivery,
        priority: "high",
        metadata: {
          title: `ROOM ITEMS REQUEST · ROOM ${order.room_number}`,
          description: `${itemsText} · Confirmed by ${staffName}`,
          category: "housekeeping",
          alarmType: "housekeeping_request",
          roomNumber: order.room_number || undefined,
          orderId: order.id,
          itemsSummary: itemsText
        }
      }, db);
    } else {
      // FOOD AND DRINKS: route to lowest-load available Waiter (KOT created on accept)
      await enqueueAndDispatchJob({
        jobType: "guest_order_waiter",
        targetRole: "waiter",
        subjectType: "order",
        subjectId: order.id,
        weight: routingSettings.weights.waiterInKitchen,
        priority: "high",
        metadata: {
          title: `FOOD ORDER · ROOM ${order.room_number}`,
          description: `Order ${order.order_number} (${itemsText}) confirmed by ${staffName}`,
          category: "order",
          alarmType: "order_for_waiter",
          roomNumber: order.room_number || undefined,
          orderId: order.id,
          itemsSummary: itemsText
        }
      }, db);
    }

    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({ success: true, order: mapOrderToStaffDTO(order) });
  } catch (err: any) {
    console.error("handleConfirmOrder error:", err);
    res.status(500).json({ error: err.message || "Confirmation failed" });
  }
};

ordersRouter.post("/:id/confirm", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), handleConfirmOrder);
ordersRouter.patch("/:id/approve", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), handleConfirmOrder);

// 8b. HOLD GUEST ORDER
ordersRouter.post("/:id/hold", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const staffId = req.user!.id;
  const staffName = req.user!.fullName;
  const staffRole = req.user!.role;
  const { reason, tellGuest } = req.body || {};
  const remindMinutes = Number(req.body?.remindMinutes ?? req.body?.remindInMinutes ?? 10);

  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: "Hold reason is required." });
  }

  const remindMs = Number(remindMinutes || 10) * 60 * 1000;
  const holdUntil = new Date(Date.now() + remindMs).toISOString();

  const result = db.holdGuestOrder(orderId, staffId, staffName, staffRole, String(reason).trim(), holdUntil, tellGuest);
  if (!result.success || !result.order) {
    if (result.alreadyHandledBy) {
      return res.status(409).json({ error: result.error, alreadyHandledBy: result.alreadyHandledBy });
    }
    return res.status(400).json({ error: result.error || "Failed to hold order." });
  }

  const order = result.order;

  logAudit({
    userId: staffId,
    action: "order:held",
    entityType: "order",
    entityId: order.id,
    afterState: { status: "on_hold", holdReason: reason, holdUntil },
    ipAddress: req.ip
  });

  // Silence current alarm & stop any open KOT/routing offers while held
  syncOrderLifecycleWithKitchenAndAlarms(
    order.id,
    "held",
    `Held by ${staffName}: ${reason}`,
    staffId,
    staffName,
    db
  );

  const activeAlarms = db.getAlarms().filter(a => a.status === "active" && a.order_id === order.id);
  for (const alarm of activeAlarms) {
    db.claimAlarm(alarm.id, staffId, staffName);
    broadcastAlarmEvent({
      type: "alarm_silenced",
      alarm: {
        id: alarm.id,
        title: alarm.title,
        description: `Held by ${staffName}: ${reason}`,
        category: alarm.category,
        urgency: alarm.urgency,
        targetRoles: alarm.target_roles,
        roomNumber: order.room_number || undefined,
        status: "claimed",
        claimedBy: staffId,
        claimedByName: staffName,
        claimedAt: new Date().toISOString(),
        escalationLevel: alarm.escalation_level,
        createdAt: alarm.created_at
      },
      message: `Held by ${staffName}`
    });
  }

  res.json({ success: true, order: mapOrderToStaffDTO(order) });
});

// 8c. CANCEL GUEST ORDER
const handleCancelOrder = async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const staffId = req.user!.id;
  const staffName = req.user!.fullName;
  const staffRole = req.user!.role;
  const { reason, tellGuest } = req.body || {};

  const cleanReason = String(reason || "").trim();
  if (!cleanReason) {
    return res.status(400).json({ error: "Cancellation reason is required." });
  }

  const result = db.cancelGuestOrder(orderId, staffId, staffName, staffRole, cleanReason, tellGuest);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Failed to cancel order." });
  }

  const order = result.order;

  // Release any active stock reservations; if already consumed, log wastage (or restore if manager specifies food not made)
  const released = releaseOrderStock(db, order.id, cleanReason);
  if (released === 0) {
    const consumedRes = (db.data.stockReservations || []).filter(
      r => r.order_id === order.id && r.status === "consumed"
    );
    const { restoreStock } = req.body || {};
    const canRestore = Boolean(restoreStock && (staffRole === "manager" || staffRole === "owner"));
    for (const r of consumedRes) {
      const invItem = db.data.inventoryItems?.find(i => i.id === r.inventory_item_id);
      const unitCost = invItem ? getEffectiveUnitCostPaise(db, invItem) : 0;
      if (canRestore) {
        appendStockLedger(db, {
          inventory_item_id: r.inventory_item_id,
          location_id: r.location_id,
          entry_type: "adjustment",
          quantity_base: r.quantity_base,
          cost_per_base_paise: unitCost,
          total_cost_paise: r.quantity_base * unitCost,
          reference_type: "order_cancel_restore",
          reference_id: order.id,
          reason: `Food not made (${cleanReason})`,
          is_override: false,
          created_by: staffId
        });
      } else {
        db.data.wastageRecords?.push({
          id: crypto.randomUUID(),
          inventory_item_id: r.inventory_item_id,
          menu_item_id: null,
          quantity_base: r.quantity_base,
          reason: "returned_by_guest",
          cost_paise: r.quantity_base * unitCost,
          notes: `Cancelled after prep: ${cleanReason}`,
          recorded_by: staffId,
          created_at: new Date().toISOString()
        });
      }
    }
  }
  reconcileInventoryAlerts(db);

  logAudit({
    userId: staffId,
    action: "order:cancelled",
    entityType: "order",
    entityId: orderId,
    afterState: { status: "cancelled", cancelReason: cleanReason },
    reason: cleanReason,
    ipAddress: req.ip
  });

  // Cancel any open routing jobs/offers/KOTs/alarms for this order across all devices
  await cancelJobBySubject("order", order.id, cleanReason, staffId, db);
  syncOrderLifecycleWithKitchenAndAlarms(
    order.id,
    "cancelled",
    cleanReason,
    staffId,
    staffName,
    db
  );

  // Silence all remaining active alarms for this order
  const activeAlarms = db.getAlarms().filter(a => a.status === "active" && a.order_id === order.id);
  for (const alarm of activeAlarms) {
    db.claimAlarm(alarm.id, staffId, staffName);
  }

  await flushPostgresWrites(db, { timeoutMs: 2500 });
  res.json({ success: true, order: mapOrderToStaffDTO(order) });
};

ordersRouter.post("/:id/cancel", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), handleCancelOrder);
ordersRouter.patch("/:id/decline", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), handleCancelOrder);

// ==========================================
// 9. ORDER FLOW AFTER CONFIRM: WAITER & HOUSEKEEPING HANDLERS
// ==========================================

// 9a. Waiter Accepts Order (First Waiter Wins -> Claims & Creates KOT for Cook)
ordersRouter.post("/:id/waiter-accept", requireAuth, requireRole(["waiter", "manager", "owner"]), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const waiterId = req.user!.id;
  const waiterName = req.user!.fullName;

  const result = db.waiterAcceptOrder(orderId, waiterId, waiterName);
  if (!result.success || !result.order) {
    return res.status(409).json({
      error: result.error || "Claim failed",
      alreadyAcceptedBy: result.alreadyAcceptedBy
    });
  }

  const order = result.order;
  const kot = (result as any)?.kot!;

  logAudit({
    userId: waiterId,
    action: "order:waiter_accepted",
    entityType: "order",
    entityId: orderId,
    afterState: { assignedWaiterId: waiterId, assignedWaiterName: waiterName, status: "waiter_assigned" },
    ipAddress: req.ip
  });

  // Accept any open smart-routing offer for this order
  const openWaiterOffer = db.data.jobOffers?.find(
    o => o.status === "offered" && o.user_id === waiterId && db.data.workQueue?.some(j => j.id === o.job_id && j.subject_id === order.id && j.job_type === "guest_order_waiter")
  );
  if (openWaiterOffer) {
    await acceptOffer(openWaiterOffer.id, waiterId, waiterName, db);
  }

  // Claim order_for_waiter alarm
  const waiterAlarms = db.getAlarms().filter(a => a.status === "active" && a.order_id === order.id && a.alarm_type === "order_for_waiter");
  for (const alarm of waiterAlarms) {
    db.claimAlarm(alarm.id, waiterId, waiterName);
    broadcastAlarmEvent({
      type: "alarm_claimed",
      alarm: {
        id: alarm.id,
        title: alarm.title,
        description: `Accepted by ${waiterName}`,
        category: alarm.category,
        alarmType: alarm.alarm_type as any,
        urgency: alarm.urgency,
        targetRoles: alarm.target_roles,
        roomNumber: order.room_number || undefined,
        status: "claimed",
        claimedBy: waiterId,
        claimedByName: waiterName,
        claimedAt: new Date().toISOString(),
        escalationLevel: alarm.escalation_level,
        createdAt: alarm.created_at
      },
      message: `Accepted by ${waiterName}`
    });
  }

  // Route kitchen_ticket to lowest-load available cook
  const orderItems = db.getOrderItems(order.id);
  const itemsText = orderItems.map((i: any) => `${i.quantity}x ${i.item_name}`).join(", ");
  const routingSettings = getRoutingSettings(db);
  await enqueueAndDispatchJob({
    jobType: "kitchen_ticket",
    targetRole: "cook",
    subjectType: "kot",
    subjectId: kot.id,
    weight: routingSettings.weights.cookTicket,
    priority: "normal",
    metadata: {
      title: `NEW KITCHEN ORDER · ROOM ${order.room_number}`,
      description: `${itemsText} · Waiter ${waiterName}`,
      category: "order",
      alarmType: "order_for_kitchen",
      roomNumber: order.room_number || undefined,
      placedBy: waiterId,
      triggeredBy: waiterId,
      orderId: order.id,
      kotId: kot.id,
      itemsSummary: itemsText
    }
  }, db);
  broadcastAlarmEvent({
    type: "kitchen_updated",
    alarm: {
      id: "kds_wa_" + kot.id,
      title: `New KOT ${kot.kot_number}`,
      description: itemsText,
      category: "order",
      urgency: "medium",
      targetRoles: ["cook"],
      orderId: order.id,
      kotId: kot.id,
      status: "active",
      escalationLevel: 1,
      createdAt: new Date().toISOString()
    }
  });

  res.json({ success: true, order: mapOrderToStaffDTO(order), kot });
});

// 9b. Waiter Picks Up Food (Status -> "on_the_way")
ordersRouter.post("/:id/waiter-pickup", requireAuth, requireRole(["waiter", "manager", "owner"]), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const waiterId = req.user!.id;
  const waiterName = req.user!.fullName;

  const result = db.markOrderPickup(orderId, waiterId, waiterName);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Failed to mark pickup." });
  }

  await settleOrderRoutingAndAlarms(orderId, "pickup", waiterId, waiterName, db);

  res.json({ success: true, order: mapOrderToStaffDTO(result.order) });
});

// 9c. Order Delivered to Room (Waiter or Housekeeper -> Posts to Folio exactly once!)
ordersRouter.post("/:id/delivered", requireAuth, requireRole(["waiter", "housekeeping", "manager", "owner"]), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const staffId = req.user!.id;
  const staffName = req.user!.fullName;
  const staffRole = req.user!.role;

  const result = db.markOrderDeliveredAndPostFolio(orderId, staffId, staffName, staffRole);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Failed to mark delivered." });
  }

  const order = result.order;

  logAudit({
    userId: staffId,
    action: "order:delivered",
    entityType: "order",
    entityId: orderId,
    afterState: { status: "delivered", deliveredAt: order.delivered_at, paymentStatus: order.payment_status },
    ipAddress: req.ip
  });

  // Finish all active routing assignments & silence/cancel remaining alarms for this order
  await settleOrderRoutingAndAlarms(orderId, "delivered", staffId, staffName, db);

  res.json({ success: true, order: mapOrderToStaffDTO(order) });
});

// GET /api/v1/orders/kot-history — List recent KOT tickets with status and prep timestamps
ordersRouter.get("/kot-history", requireAuth, requireRole(["owner", "manager", "cook", "waiter", "reception"]), (req: Request, res: Response) => {
  const limit = req.query.limit ? Math.min(100, Math.max(1, Number(req.query.limit))) : 50;
  const kots = db.getKotHistory(limit);
  res.json({ success: true, kots });
});

// GET /api/v1/orders/settlement-bills — List automatically saved POS settlement bills
ordersRouter.get("/settlement-bills", requireAuth, requireRole(["owner", "manager", "cook", "waiter", "reception"]), (req: Request, res: Response) => {
  const limit = req.query.limit ? Math.min(500, Math.max(1, Number(req.query.limit))) : 100;
  const date = typeof req.query.date === "string" ? req.query.date : undefined;
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  const bills = db.getSettlementBills({ limit, date, search });
  res.json({ success: true, bills });
});

// GET /api/v1/orders/daily-sales — Today's F&B sales summary, revenue breakdown, category stats
ordersRouter.get("/daily-sales", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const dateStr = typeof req.query.date === "string" ? req.query.date : undefined;
  const summary = db.getDailySalesSummary(dateStr);
  res.json({ success: true, summary });
});

// POST /api/v1/orders/:id/attach-room — Attach a table/takeaway bill to an occupied room's folio & free table
ordersRouter.post("/:id/attach-room", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const { roomNumber } = req.body || {};
  if (!roomNumber) {
    return res.status(400).json({ error: "roomNumber is required." });
  }

  const order = db.findOrderById(orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (order.status === "cancelled" || order.status === "settled" || String(order.payment_status).startsWith("paid")) {
    return res.status(400).json({ error: `Cannot attach a ${order.status} order to a room.` });
  }

  const room = db.findRoomByNumber(String(roomNumber).trim());
  if (!room || room.status !== "occupied") {
    return res.status(400).json({ error: `Room ${roomNumber} is not currently occupied.` });
  }
  const stay = db.findActiveStayByRoomId(room.id);
  if (!stay) {
    return res.status(400).json({ error: `No active stay found for Room ${room.room_number}.` });
  }

  const prevTable = order.table_number;
  order.target_type = "room";
  order.room_id = room.id;
  order.room_number = room.room_number;
  order.stay_id = stay.id;
  order.payment_status = "charged_to_room";
  order.payment_mode = "room_bill";
  for (const k of db.data.kots || []) {
    if ((k as any).order_id === order.id) {
      (k as any).target_type = "room";
      (k as any).room_number = room.room_number;
      (k as any).table_number = null;
    }
  }
  if (prevTable) {
    order.special_instructions = [order.special_instructions, `Attached from Table ${prevTable}`].filter(Boolean).join(" · ");
    db.updateTableStatus(prevTable, "free", null);
  }
  order.updated_at = new Date().toISOString();

  logAudit({
    userId: req.user?.id,
    action: "order:attached_to_room",
    entityType: "order",
    entityId: order.id,
    afterState: { roomNumber: room.room_number, stayId: stay.id, fromTable: prevTable, totalPaise: order.total_paise },
    ipAddress: req.ip
  });
  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });

  res.json({
    success: true,
    orderId: order.id,
    roomNumber: room.room_number,
    stayId: stay.id,
    freedTable: prevTable || null
  });
});

// POST /api/v1/orders/:id/settle — Settle table/order bill directly and free table
ordersRouter.post("/:id/settle", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), async (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const { paymentMode = "cash", discountPaise = 0, discountReason = "", cashPaise, upiPaise } = req.body || {};

  const order = db.findOrderById(orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (order.status === "cancelled") return res.status(400).json({ error: "Cannot settle a cancelled order." });
  if (order.status === "settled") return res.status(400).json({ error: "Order is already settled." });

  const disc = Math.max(0, Math.round(Number(discountPaise || 0)));
  const isManagerOrOwner = req.user?.role === "manager" || req.user?.role === "owner";
  if (disc > 0 && !String(discountReason).trim()) {
    return res.status(400).json({ error: "Discount reason is required." });
  }
  if (disc > 50000 && !isManagerOrOwner) {
    return res.status(403).json({ error: "Discounts over ₹500 require Manager or Owner approval." });
  }

  const baseTotal = (order.subtotal_paise || 0) + (order.tax_paise || 0);
  const effectiveBase = baseTotal > 0 ? baseTotal : order.total_paise;
  const finalTotal = Math.max(0, effectiveBase - disc);
  if (paymentMode === "split") {
    const splitCash = Math.round(Number(cashPaise ?? 0));
    const splitUpi = Math.round(Number(upiPaise ?? 0));
    if (!Number.isFinite(splitCash) || !Number.isFinite(splitUpi) || splitCash < 0 || splitUpi < 0 || splitCash + splitUpi !== finalTotal) {
      return res.status(400).json({ error: "Split cash + UPI amounts must be non-negative and equal net total." });
    }
    (order as any).split_payment = { cashPaise: splitCash, upiPaise: splitUpi };
  }

  (order as any).discount_paise = disc;
  (order as any).discount_reason = disc > 0 ? String(discountReason).trim() : null;
  order.total_paise = finalTotal;
  order.payment_mode = String(paymentMode);
  order.payment_status = paymentMode === "cash" ? "paid_cash" : paymentMode === "upi" ? "paid_upi" : "paid";
  order.status = "settled";
  order.updated_at = new Date().toISOString();

  const prevTable = order.table_number;
  if (prevTable) {
    db.updateTableStatus(prevTable, "free", null);
  }

  const settlementBill = db.recordSettlementBill(order, {
    settledBy: req.user?.id,
    settledByName: req.user?.fullName,
    paymentMode: String(paymentMode),
    paymentStatus: order.payment_status,
    discountPaise: disc,
    discountReason: disc > 0 ? String(discountReason).trim() : null,
    splitPayment: paymentMode === "split" ? (order as any).split_payment : null,
    settledAt: order.updated_at
  });

  logAudit({
    userId: req.user?.id,
    action: "order:settled",
    entityType: "order",
    entityId: order.id,
    afterState: { paymentMode, paymentStatus: order.payment_status, discountPaise: disc, totalPaise: order.total_paise, freedTable: prevTable, billNumber: settlementBill.bill_number },
    ipAddress: req.ip
  });
  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });

  res.json({ success: true, orderId: order.id, totalPaise: order.total_paise, paymentStatus: order.payment_status, freedTable: prevTable || null, settlementBill });
});

// GET /api/v1/orders/:id/bill-pdf — Generate 80mm / A5 / A4 PDF KOT bill
ordersRouter.get("/:id/bill-pdf", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), async (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });

  const format = String(req.query.format || "80mm");
  const is80mm = format === "80mm";
  const items = db.getOrderItems(order.id).filter(i => !i.is_cancelled);

  const hotelName = db.getSettingValue<string>("hotel_name", "Hotel Coastal View Manage by Ani's");
  const hotelAddress = db.getSettingValue<string>("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
  const hotelPhones = db.getSettingValue<string>("contact_phone", "78120 27551, +91 96205 36361");
  const gstin = db.getSettingValue<string>("gstin", "") || db.getSettingValue<string>("hotel_gstin", "19BDJPD6308M1Z9");

  const subtotal = order.subtotal_paise ?? items.reduce((s, i) => s + i.total_paise, 0);
  const tax = order.tax_paise ?? 0;
  const cgst = Math.floor(tax / 2);
  const sgst = tax - cgst;
  const discount = Number((order as any).discount_paise || 0);
  const discountReason = String((order as any).discount_reason || "");
  const total = Math.max(0, subtotal + tax - discount);

  const fmt = (p: number) =>
    `₹${(Number(p || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const destLabel = order.table_number
    ? formatTableLabel(order.table_number)
    : order.room_number
    ? `Room ${order.room_number}`
    : "Takeaway";
  const dateStr = new Date(order.created_at || Date.now()).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  const waiter = order.created_by ? db.findUserById(order.created_by) : null;
  const statusLabel = order.payment_status === "paid" || order.status === "settled"
    ? `PAID (${String(order.payment_mode || "Settled").toUpperCase()})`
    : order.payment_status === "charged_to_room"
    ? `CHARGED TO ROOM ${order.room_number || ""}`
    : "OPEN / BILL REQUESTED";

  const itemRowsHtml = items
    .map((i, idx) => {
      const unitRate = i.unit_price_paise || Math.round(i.total_paise / Math.max(1, i.quantity));
      if (is80mm) {
        return `
          <tr>
            <td style="padding:3px 0; border-bottom:1px dotted #cbd5e1;">
              <div style="font-weight:600;">${i.item_name}</div>
              <div style="font-size:9.5px; color:#475569;">${i.quantity} × ${fmt(unitRate)}</div>
            </td>
            <td align="right" style="padding:3px 0; border-bottom:1px dotted #cbd5e1; font-weight:600; vertical-align:top; white-space:nowrap;">
              ${fmt(i.total_paise)}
            </td>
          </tr>`;
      }
      const bg = idx % 2 === 1 ? "#f8fafc" : "#ffffff";
      return `
        <tr style="background:${bg};">
          <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center;">${idx + 1}</td>
          <td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:600;">${i.item_name}</td>
          <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center; color:#475569;">996331</td>
          <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center;">${i.quantity}</td>
          <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:right; white-space:nowrap;">${fmt(unitRate)}</td>
          <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:right; font-weight:700; white-space:nowrap;">${fmt(i.total_paise)}</td>
        </tr>`;
    })
    .join("");

  const html = is80mm
    ? `<!doctype html><html><body style="font-family: 'Segoe UI', Arial, sans-serif; margin: 10px; width: 70mm; font-size: 11px; color: #0f172a;">
        <div style="text-align:center; border-bottom:1px dashed #475569; padding-bottom:6px; margin-bottom:6px;">
          <div style="font-size:13px; font-weight:800; color:#14307a;">${hotelName}</div>
          <div style="font-size:9.5px; color:#475569;">${hotelAddress}</div>
          <div style="font-size:9.5px; color:#475569;">Ph: ${hotelPhones}</div>
          ${gstin ? `<div style="font-size:9.5px; font-weight:700;">GSTIN: ${gstin}</div>` : ""}
        </div>
        <div style="text-align:center; font-weight:800; font-size:11.5px; letter-spacing:0.5px; margin-bottom:4px;">RESTAURANT BILL</div>
        <div style="font-size:10px; border-bottom:1px dashed #475569; padding-bottom:5px; margin-bottom:6px; line-height:1.45;">
          <div><strong>Bill No:</strong> ${order.order_number}</div>
          <div><strong>Date:</strong> ${dateStr}</div>
          <div><strong>Location:</strong> ${destLabel}${waiter ? ` · <strong>Staff:</strong> ${waiter.full_name}` : ""}</div>
          <div><strong>Status:</strong> ${statusLabel}</div>
        </div>
        <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse; font-size:10.5px;">
          <thead>
            <tr style="border-bottom:1px solid #334155; font-size:9.5px; color:#475569;">
              <th align="left" style="padding-bottom:3px;">ITEM / QTY × RATE</th>
              <th align="right" style="padding-bottom:3px;">AMT</th>
            </tr>
          </thead>
          <tbody>${itemRowsHtml}</tbody>
        </table>
        <div style="border-top:1px dashed #475569; margin-top:6px; padding-top:5px; font-size:10.5px;">
          <table width="100%" cellspacing="0" cellpadding="1">
            <tr><td>Subtotal</td><td align="right">${fmt(subtotal)}</td></tr>
            <tr><td>CGST (2.5%)</td><td align="right">${fmt(cgst)}</td></tr>
            <tr><td>SGST (2.5%)</td><td align="right">${fmt(sgst)}</td></tr>
            ${discount > 0 ? `<tr style="color:#047857;"><td>Discount${discountReason ? ` (${discountReason})` : ""}</td><td align="right">-${fmt(discount)}</td></tr>` : ""}
            <tr style="font-weight:800; font-size:12.5px; border-top:1px solid #0f172a;">
              <td style="padding-top:4px;">GRAND TOTAL</td>
              <td align="right" style="padding-top:4px;">${fmt(total)}</td>
            </tr>
          </table>
        </div>
        <div style="text-align:center; border-top:1px dashed #475569; margin-top:8px; padding-top:6px; font-size:9.5px; color:#475569;">
          Thank you for dining with us!<br/>Hotel Coastal View
        </div>
      </body></html>`
    : `<!doctype html><html><body style="font-family: 'Segoe UI', Arial, sans-serif; margin: 22px; font-size: 12px; color: #0f172a;">
        <div style="border-top: 4px solid #14307a; padding-top: 10px; display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:12px;">
          <div>
            <div style="font-size:18px; font-weight:800; color:#14307a;">${hotelName}</div>
            <div style="font-size:10.5px; color:#475569; margin-top:2px;">${hotelAddress}</div>
            <div style="font-size:10.5px; color:#475569;">Ph: ${hotelPhones}${gstin ? ` &nbsp;|&nbsp; GSTIN: <strong>${gstin}</strong>` : ""}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:13px; font-weight:800; color:#14307a; background:#f0f6fa; border:1px solid #14307a; padding:4px 10px; border-radius:4px;">RESTAURANT BILL</div>
            <div style="font-size:10px; font-weight:700; color:#047857; margin-top:4px;">${statusLabel}</div>
          </div>
        </div>
        <table width="100%" cellspacing="0" cellpadding="6" style="border-collapse:collapse; border:1px solid #cbd5e1; margin-bottom:12px; font-size:11px; background:#f8fafc;">
          <tr>
            <td width="50%"><strong>Bill / Order No:</strong> ${order.order_number}</td>
            <td width="50%"><strong>Date & Time:</strong> ${dateStr}</td>
          </tr>
          <tr>
            <td><strong>Location:</strong> ${destLabel}</td>
            <td><strong>Served By:</strong> ${waiter?.full_name || "Restaurant Staff"}</td>
          </tr>
        </table>
        <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse; font-size:11px; margin-bottom:14px;">
          <thead>
            <tr style="background:#14307a; color:#ffffff;">
              <th style="padding:7px 8px; border:1px solid #14307a; width:28px;">#</th>
              <th align="left" style="padding:7px 8px; border:1px solid #14307a;">Item Description</th>
              <th style="padding:7px 8px; border:1px solid #14307a; width:60px;">SAC</th>
              <th style="padding:7px 8px; border:1px solid #14307a; width:40px;">Qty</th>
              <th align="right" style="padding:7px 8px; border:1px solid #14307a; width:75px;">Rate</th>
              <th align="right" style="padding:7px 8px; border:1px solid #14307a; width:85px;">Amount</th>
            </tr>
          </thead>
          <tbody>${itemRowsHtml}</tbody>
        </table>
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px;">
          <div style="flex:1; font-size:10.5px; color:#475569;">
            <div><strong style="color:#14307a;">Amount in Words:</strong></div>
            <div style="margin-top:2px; color:#0f172a;">${convertPaiseToWords(total)}</div>
          </div>
          <table cellspacing="0" cellpadding="5" style="border-collapse:collapse; width:240px; border:1px solid #cbd5e1; font-size:11px;">
            <tr><td>Subtotal</td><td align="right">${fmt(subtotal)}</td></tr>
            <tr><td>CGST (2.5%)</td><td align="right">${fmt(cgst)}</td></tr>
            <tr><td>SGST (2.5%)</td><td align="right">${fmt(sgst)}</td></tr>
            ${discount > 0 ? `<tr style="color:#047857;"><td>Discount${discountReason ? ` (${discountReason})` : ""}</td><td align="right">-${fmt(discount)}</td></tr>` : ""}
            <tr style="background:#dbeafe; color:#14307a; font-weight:800; font-size:13px;">
              <td style="border-top:1px solid #14307a;">GRAND TOTAL</td>
              <td align="right" style="border-top:1px solid #14307a;">${fmt(total)}</td>
            </tr>
          </table>
        </div>
        <div style="margin-top:28px; border-top:1px solid #cbd5e1; padding-top:8px; display:flex; justify-content:space-between; font-size:10px; color:#475569;">
          <span>Thank you for dining with us!</span>
          <span>Guest Signature &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Authorised Signatory</span>
        </div>
      </body></html>`;

  const { buildRestaurantBillBundle } = await import("../printing/tax-treatment-bill.service.js");
  const { getHtmlForFormat } = await import("../printing/printing.router.js");
  const { generateInvoicePdfFromData } = await import("../printing/pdf-generator.service.js");
  const normFmt = format.toLowerCase() === "a5" ? "a5" : format.toLowerCase() === "a4" ? "a4" : "80mm";
  const queryDiscount = req.query.discountPaise !== undefined ? Math.max(0, Math.round(Number(req.query.discountPaise) || 0)) : undefined;
  const querySplit = req.query.splitCount !== undefined ? Math.max(1, Math.floor(Number(req.query.splitCount) || 1)) : undefined;
  const bundle = buildRestaurantBillBundle(order, {
    compactMode: req.query.compact === "true",
    discountPaise: queryDiscount,
    splitCount: querySplit,
    roundingMode: "none"
  });
  const groupedHtml = getHtmlForFormat(bundle.primary, normFmt);
  if (req.query.output === "html") {
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      success: true,
      format: normFmt,
      orderNumber: order.order_number,
      html: groupedHtml || html,
      totalPaise: bundle.primary.totalReceiptPaise,
      subtotalPaise: bundle.primary.subtotalPaise
    });
  }
  const pdf = await generateInvoicePdfFromData(bundle.primary, groupedHtml || html, normFmt);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="bill-${order.order_number}.pdf"`);
  res.send(pdf);
});

