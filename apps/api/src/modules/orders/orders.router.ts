import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode, MenuItemDTO, OrderDTO, CreateOrderPayload } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent } from "../alarms/alarms.router.js";

export const ordersRouter = Router();

// 1. Get menu items with category grouping
ordersRouter.get("/menu", (req: Request, res: Response) => {
  const items = db.getMenuItems();
  const categories = db.getMenuCategories();
  const catMap = new Map(categories.map(c => [c.id, c.name]));

  const result: MenuItemDTO[] = items.map(m => ({
    id: m.id,
    categoryId: m.category_id,
    categoryName: catMap.get(m.category_id) || "Other",
    name: m.name,
    pricePaise: m.price_paise,
    taxPercent: m.tax_percent,
    isVeg: m.is_veg,
    isSoldOut: m.is_sold_out,
    prepTimeMinutes: m.prep_time_minutes
  }));

  res.json({ categories, items: result });
});

// 2. Toggle item sold out status (Manager / Owner)
ordersRouter.patch("/menu/:id/toggle-sold-out", requireAuth, requirePermission(PermissionCode.MENU_MANAGE), (req: Request, res: Response) => {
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

  res.json({ success: true, isSoldOut: !item.is_sold_out });
});

// 3. Create F&B Order / KOT (Room charge or Takeaway)
ordersRouter.post("/", requireAuth, requirePermission(PermissionCode.POS_ORDER_CREATE), (req: Request, res: Response) => {
  const payload: CreateOrderPayload = req.body;

  try {
    const { order, items } = db.createOrder(payload, req.user?.id);

    logAudit({
      userId: req.user?.id,
      action: "pos:order_placed",
      entityType: "order",
      entityId: order.id,
      afterState: {
        orderNumber: order.order_number,
        targetType: order.target_type,
        roomNumber: order.room_number,
        totalPaise: order.total_paise,
        paymentStatus: order.payment_status
      },
      reason: `KOT order placed by ${req.user?.role}`,
      ipAddress: req.ip
    });

    // Broadcast operational alarm for kitchen and waiter
    try {
      const alarm = db.createAlarm({
        title: order.room_number ? `Food Order ${order.order_number} · Room ${order.room_number}` : `Takeaway ${order.order_number}`,
        description: `${items.length} items ordered. Total ${order.total_paise} paise`,
        category: "order",
        urgency: "medium",
        targetRoles: ["cook", "waiter"],
        roomNumber: order.room_number || undefined
      });
      broadcastAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: alarm.id,
          title: alarm.title,
          description: alarm.description,
          category: alarm.category,
          urgency: alarm.urgency,
          targetRoles: alarm.target_roles,
          roomNumber: alarm.room_number || undefined,
          status: alarm.status,
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        message: `New order ${order.order_number}`
      });
    } catch {
      // safe fallback
    }

    res.status(201).json({
      success: true,
      order: {
        id: order.id,
        orderNumber: order.order_number,
        targetType: order.target_type,
        roomNumber: order.room_number,
        totalPaise: order.total_paise,
        status: order.status,
        paymentStatus: order.payment_status
      },
      items
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 4. Kitchen Display System (KDS) live orders
ordersRouter.get("/kitchen-tickets", requireAuth, requirePermission(PermissionCode.KITCHEN_DISPLAY_VIEW), (req: Request, res: Response) => {
  const allOrders = db.getOrders();
  const liveOrders = allOrders.filter(o => ["placed", "preparing", "ready"].includes(o.status));

  const result: OrderDTO[] = liveOrders.map(o => {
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
      guestName: o.guest_name || undefined,
      status: o.status,
      kitchenNotes: o.notes || undefined,
      items,
      subtotalPaise: o.subtotal_paise,
      taxPaise: o.tax_paise,
      totalPaise: o.total_paise,
      paymentStatus: o.payment_status,
      createdAt: o.created_at
    };
  });

  res.json({ orders: result });
});

// 5. Update order state (Cook & Waiter)
ordersRouter.patch("/:id/status", requireAuth, (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const { status } = req.body;

  if (!["placed", "preparing", "ready", "delivered", "cancelled"].includes(status)) {
    return res.status(400).json({ error: "Invalid status value." });
  }

  const success = db.updateOrderStatus(orderId, status);
  if (!success) {
    return res.status(404).json({ error: "Order not found." });
  }

  res.json({ success: true, status });
});

// 6. Waiter Orders
ordersRouter.get("/waiter-tickets", requireAuth, requirePermission(PermissionCode.POS_ORDER_VIEW), (req: Request, res: Response) => {
  const allOrders = db.getOrders();
  const waiterOrders = allOrders.filter(o => o.status !== "cancelled").slice(-30);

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
      guestName: o.guest_name || undefined,
      status: o.status,
      kitchenNotes: o.notes || undefined,
      items,
      subtotalPaise: o.subtotal_paise,
      taxPaise: o.tax_paise,
      totalPaise: o.total_paise,
      paymentStatus: o.payment_status,
      createdAt: o.created_at
    };
  });

  res.json({ orders: result });
});

// 7. Pending Room Bill Approvals (Manager / Reception)
ordersRouter.get("/pending-approvals", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (req: Request, res: Response) => {
  const allOrders = db.getOrders();
  const pending = allOrders.filter(o => o.status === "pending_approval");

  const result: OrderDTO[] = pending.map(o => {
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
      guestName: o.guest_name || undefined,
      status: o.status,
      approvalStatus: o.approval_status || "pending",
      kitchenNotes: o.notes || undefined,
      items,
      subtotalPaise: o.subtotal_paise,
      taxPaise: o.tax_paise,
      totalPaise: o.total_paise,
      paymentStatus: o.payment_status,
      createdAt: o.created_at
    };
  });

  res.json({ pendingOrders: result });
});

// 8. Approve Guest Room Bill Order (Manager / Reception)
ordersRouter.patch("/:id/approve", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const managerId = req.user!.id;
  const managerName = req.user!.fullName;

  const result = db.approveOrder(orderId, managerId, managerName);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Approval failed" });
  }

  const order = result.order;

  logAudit({
    userId: managerId,
    action: "order:approved",
    entityType: "order",
    entityId: order.id,
    afterState: { status: "placed", approvalStatus: "approved", approvedBy: managerName },
    ipAddress: req.ip
  });

  // Now that order is approved, trigger Kitchen Display System (KDS) alarm
  const alarm = db.createAlarm({
    title: `Approved Order ${order.order_number} · Room ${order.room_number}`,
    description: `Manager approved food order for Room ${order.room_number}. Ready to cook!`,
    category: "order",
    urgency: "medium",
    targetRoles: ["cook", "waiter"],
    roomNumber: order.room_number || undefined
  });

  broadcastAlarmEvent({
    type: "alarm_created",
    alarm: {
      id: alarm.id,
      title: alarm.title,
      description: alarm.description,
      category: alarm.category,
      urgency: alarm.urgency,
      targetRoles: alarm.target_roles,
      roomNumber: order.room_number || undefined,
      status: alarm.status,
      escalationLevel: alarm.escalation_level,
      createdAt: alarm.created_at
    },
    message: `Order ${order.order_number} approved and dispatched to kitchen`
  });

  res.json({ success: true, order });
});

// 9. Decline Guest Room Bill Order
ordersRouter.patch("/:id/decline", requireAuth, requirePermission(PermissionCode.ORDER_APPROVE), (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const managerId = req.user!.id;
  const reason = req.body.reason || "Declined by management";

  const result = db.declineOrder(orderId, managerId, reason);
  if (!result.success || !result.order) {
    return res.status(400).json({ error: result.error || "Decline failed" });
  }

  logAudit({
    userId: managerId,
    action: "order:declined",
    entityType: "order",
    entityId: orderId,
    afterState: { status: "cancelled", approvalStatus: "declined" },
    reason,
    ipAddress: req.ip
  });

  res.json({ success: true, order: result.order });
});
