import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { broadcastAlarmEvent, mapAlarmToDTO } from "../alarms/alarms.router.js";
import { shouldRingAlarmForUser } from "../alarms/alarm-rules.service.js";
import { sendAlarmPushToUsers } from "../devices/devices.service.js";
import { enqueueAndDispatchJob, settleOrderRoutingAndAlarms } from "../routing/routing.service.js";
import { getRoutingSettings } from "../routing/routing.settings.js";
import { logAudit } from "../audit/audit.service.js";
import { formatIstDateCompact } from "../../utils/ist.js";

export const waiterRouter = Router();

waiterRouter.use(requireAuth, requireRole(["waiter", "manager", "owner"]));

function isWaiterOwnerOfOrder(order: any, userId: string, role: string): boolean {
  if (role === "manager" || role === "owner") return true;
  return order.assigned_waiter_id === userId || order.created_by_user_id === userId;
}

function getWaiterSettings() {
  return {
    pickupAmberSeconds: Number(db.getSettingValue<number>("waiter_pickup_amber_seconds", 180)),
    pickupRedSeconds: Number(db.getSettingValue<number>("waiter_pickup_red_seconds", 360)),
    tableIdleMinutes: Number(db.getSettingValue<number>("waiter_table_idle_minutes", 20)),
    editApprovalPaise: Number(db.getSettingValue<number>("waiter_edit_approval_paise", 50000)),
    voidApprovalPaise: Number(db.getSettingValue<number>("waiter_void_approval_paise", 30000)),
    teamPickupTargetSeconds: Number(db.getSettingValue<number>("waiter_team_pickup_target_seconds", 180)),
    teamDeliveryTargetSeconds: Number(db.getSettingValue<number>("waiter_team_delivery_target_seconds", 300)),
    canTakePayments: Boolean(db.getSettingValue<boolean>("waiter_can_take_payments", false)),
    deliveryChecklist: db.getSettingValue<string[]>("waiter_delivery_checklist", [
      "Cutlery",
      "Napkins",
      "Sauces",
      "Drinks",
      "Room bill slip"
    ]),
    quickNotes: db.getSettingValue<string[]>("waiter_quick_notes", [
      "Less spicy",
      "No onion",
      "No garlic",
      "Extra spicy",
      "Pack separately"
    ]),
    quickMessages: db.getSettingValue<Array<{ key: string; target: string; text: string }>>(
      "waiter_quick_messages",
      [
        { key: "rush", target: "cook", text: "Rush please — guest waiting" },
        { key: "allergy", target: "cook", text: "Guest allergy — please check ticket" },
        { key: "hold_main", target: "cook", text: "Hold the main course until starter is served" },
        { key: "remake", target: "cook", text: "Remake please — guest reported issue" },
        { key: "clear_table", target: "housekeeping", text: "Please clear & sanitize table" },
        { key: "extra_water", target: "housekeeping", text: "Guest needs water / napkins" }
      ]
    ),
    gstPricingMode: db.getSettingValue<"inclusive" | "exclusive">("gst_pricing_mode", "exclusive")
  };
}

function sanitizeOrderForWaiter(o: any) {
  const items = db.getOrderItems(o.id).map((oi: any) => ({
    id: oi.id,
    menuItemId: oi.menu_item_id,
    name: oi.item_name,
    quantity: oi.quantity,
    unitPricePaise: oi.unit_price_paise,
    totalPaise: oi.total_paise,
    notes: oi.notes || "",
    modifiers: oi.modifiers || [],
    allergyFlag: Boolean(oi.allergy_flag),
    courseTag: oi.course_tag || "regular",
    isRush: Boolean(oi.is_rush),
    seatLabel: oi.seat_label || null,
    served: Boolean(oi.served)
  }));
  const kots = (db.data.kots || []).filter((k: any) => k.order_id === o.id);
  const latestKot = kots[kots.length - 1];
  const timeline = (db.data.orderStatusHistory || [])
    .filter((h: any) => h.order_id === o.id)
    .map((h: any) => ({
      status: h.to_status || h.status,
      at: h.created_at,
      by: h.changed_by_name || null
    }));

  const targetLabel =
    o.target_type === "table"
      ? `Table ${o.table_number}`
      : o.target_type === "room"
        ? `Room ${o.room_number}`
        : "Takeaway";

  // Strictly NO guestName, NO ID/KYC, NO payment details of other orders
  return {
    id: o.id,
    orderNumber: o.order_number,
    targetType: o.target_type,
    tableNumber: o.table_number || null,
    roomNumber: o.room_number || null,
    targetLabel,
    guestCount: o.guest_count || null,
    status: o.status,
    kotStatus: latestKot?.status || o.status,
    kotCount: kots.length,
    etaMinutes: o.eta_minutes || 15,
    subtotalPaise: o.subtotal_paise,
    taxPaise: o.tax_paise,
    totalPaise: o.total_paise,
    notes: o.notes || "",
    isRush: Boolean(o.is_rush || items.some(i => i.isRush)),
    hasAllergy: Boolean(items.some(i => i.allergyFlag)),
    readyAt: o.ready_at || null,
    pickedUpAt: o.picked_up_at || null,
    deliveredAt: o.delivered_at || null,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    items,
    timeline
  };
}

function emitAlarm(params: {
  title: string;
  description: string;
  category: string;
  urgency: "low" | "medium" | "high" | "emergency" | "critical";
  targetRoles: string[];
  roomNumber?: string;
  orderId?: string;
  targetUserIds?: string[];
  alarmType?: string;
  triggeredBy?: string;
}) {
  const alarm = db.createAlarm({
    title: params.title,
    description: params.description,
    category: params.category as any,
    alarmType: params.alarmType as any,
    urgency: params.urgency as any,
    targetRoles: params.targetRoles,
    roomNumber: params.roomNumber,
    orderId: params.orderId,
    triggeredBy: params.triggeredBy
  });

  const nowMs = Date.now();
  const candidateUserIds =
    params.targetUserIds && params.targetUserIds.length > 0
      ? params.targetUserIds
      : db.getUsers()
          .filter(u => u.is_active !== false)
          .map(u => u.id);

  const eligibleUsers = candidateUserIds.filter(uid =>
    shouldRingAlarmForUser(alarm, uid, db, nowMs, { isDevicePlayback: false }).allow
  );

  if (eligibleUsers.length > 0) {
    const dto = mapAlarmToDTO(alarm);
    broadcastAlarmEvent({
      type: "alarm_created",
      alarm: dto,
      targetUserIds: eligibleUsers,
      message: alarm.title
    });
    sendAlarmPushToUsers(eligibleUsers, {
      id: alarm.id,
      category: alarm.category,
      roomNumber: params.roomNumber,
      summary: `${alarm.title} — ${alarm.description}`,
      payment: "Alert",
      verification: "verified",
      ttl: 120,
      collapseKey: `alarm_${alarm.id}`
    }).catch(() => {});
  }

  return alarm;
}

// 1. GET /api/v1/waiter/home
waiterRouter.get("/home", (req: Request, res: Response) => {
  const waiterId = req.user!.id;
  const role = req.user!.role;
  const settings = getWaiterSettings();
  const nowMs = Date.now();

  const shift = db.getStaffShift(waiterId);
  const staffStatus = (db.data.staffStatuses || []).find(
    (s: any) => s.user_id === waiterId || s.staff_id === waiterId
  );
  const loadRec = (db.data.staffLoads || []).find(
    (l: any) => l.user_id === waiterId || l.staff_id === waiterId
  );

  const allOrders = db.getOrders();
  const mine = allOrders.filter(
    o =>
      isWaiterOwnerOfOrder(o, waiterId, role) &&
      !["cancelled", "rejected"].includes(o.status)
  );

  const activeStatuses = new Set(["new", "pending_approval", "placed", "confirmed", "preparing", "cooking", "ready", "on_the_way", "picked_up", "dispatched"]);
  const activeMine = mine.filter(o => activeStatuses.has(o.status));

  const readyOrders = activeMine
    .filter(o => o.status === "ready")
    .map(o => {
      const readyMs = o.ready_at ? new Date(o.ready_at).getTime() : new Date(o.updated_at).getTime();
      const waitSeconds = Math.max(0, Math.floor((nowMs - readyMs) / 1000));
      const warningLevel =
        waitSeconds >= settings.pickupRedSeconds
          ? "red"
          : waitSeconds >= settings.pickupAmberSeconds
            ? "amber"
            : "normal";
      return {
        ...sanitizeOrderForWaiter(o),
        waitSeconds,
        warningLevel,
        gettingCold: waitSeconds >= settings.pickupRedSeconds
      };
    })
    .sort((a, b) => b.waitSeconds - a.waitSeconds);

  const myActiveOrders = activeMine.map(sanitizeOrderForWaiter);

  // Job offers for this waiter
  const jobOffers = (db.data.jobOffers || [])
    .filter((j: any) => {
      if ((j.user_id !== waiterId && j.staff_id !== waiterId) || (j.status !== "offered" && j.status !== "pending")) {
        return false;
      }
      if (j.expires_at) {
        const expMs = new Date(j.expires_at).getTime();
        if (!Number.isNaN(expMs) && expMs <= nowMs) return false;
      }
      return true;
    })
    .map((j: any) => {
      const wq = (db.data.workQueue || []).find((w: any) => w.id === (j.job_id || j.work_item_id));
      const resolvedOrderId =
        j.order_id || (wq as any)?.metadata?.orderId || (wq as any)?.subject_id || (wq as any)?.entity_id || (wq as any)?.order_id || "";
      const ord = resolvedOrderId ? allOrders.find(o => o.id === resolvedOrderId) : undefined;
      const expiresMs = new Date(j.expires_at).getTime();
      const remainingSeconds = Number.isNaN(expiresMs) ? 30 : Math.max(0, Math.ceil((expiresMs - nowMs) / 1000));
      return {
        id: j.id,
        orderId: resolvedOrderId,
        orderNumber: ord?.order_number || (wq as any)?.metadata?.orderNumber || "",
        targetLabel:
          ord?.target_type === "table"
            ? `Table ${ord.table_number}`
            : ord?.room_number
              ? `Room ${ord.room_number}`
              : (wq as any)?.metadata?.title || "Order",
        itemsSummary: ord
          ? db.getOrderItems(ord.id).map((i: any) => `${i.quantity}x ${i.item_name}`).join(", ")
          : (wq as any)?.metadata?.itemsSummary || "",
        expiresAt: j.expires_at,
        remainingSeconds
      };
    });

  // Today summary (waiter-only, no peer rankings)
  const todayCompact = formatIstDateCompact(nowMs);
  const todayOrders = mine.filter(o => formatIstDateCompact(new Date(o.created_at).getTime()) === todayCompact);
  const deliveredToday = todayOrders.filter(o => o.status === "delivered");
  const pickupDurations = deliveredToday
    .filter(o => o.ready_at && o.picked_up_at)
    .map(o => Math.max(0, Math.round((new Date(o.picked_up_at!).getTime() - new Date(o.ready_at!).getTime()) / 1000)));
  const deliveryDurations = deliveredToday
    .filter(o => o.picked_up_at && o.delivered_at)
    .map(o => Math.max(0, Math.round((new Date(o.delivered_at!).getTime() - new Date(o.picked_up_at!).getTime()) / 1000)));

  const avgReadyToPickupSeconds =
    pickupDurations.length > 0 ? Math.round(pickupDurations.reduce((a, b) => a + b, 0) / pickupDurations.length) : 0;
  const avgPickupToDeliverySeconds =
    deliveryDurations.length > 0 ? Math.round(deliveryDurations.reduce((a, b) => a + b, 0) / deliveryDurations.length) : 0;

  const shiftStartMs = shift?.shift_start ? new Date(shift.shift_start).getTime() : nowMs;
  const shiftHours = shift?.on_duty ? Math.round(((nowMs - shiftStartMs) / 3600000) * 10) / 10 : 0;

  // Notifications scoped to waiter
  const notifications = db
    .getAlarms()
    .filter(a => a.target_roles.includes("waiter") || (a as any).target_user_ids?.includes(waiterId))
    .slice(0, 20)
    .map(a => ({
      id: a.id,
      title: a.title,
      description: a.description,
      urgency: a.urgency,
      status: a.status,
      createdAt: a.created_at
    }));

  const handoverNotes = (db.data.shiftHandoverNotes || []).slice(-10).reverse();
  const favouriteItemIds = (db.data.waiterFavouriteItems || [])
    .filter((f: any) => f.waiter_id === waiterId)
    .map((f: any) => f.menu_item_id);

  // Recent & popular items
  const itemCounts = new Map<string, number>();
  for (const o of todayOrders) {
    for (const oi of db.getOrderItems(o.id)) {
      itemCounts.set(oi.menu_item_id, (itemCounts.get(oi.menu_item_id) || 0) + oi.quantity);
    }
  }
  const recentItemIds = Array.from(itemCounts.keys()).slice(0, 8);
  const popularCounts = new Map<string, number>();
  for (const o of allOrders.filter(x => formatIstDateCompact(new Date(x.created_at).getTime()) === todayCompact)) {
    for (const oi of db.getOrderItems(o.id)) {
      popularCounts.set(oi.menu_item_id, (popularCounts.get(oi.menu_item_id) || 0) + oi.quantity);
    }
  }
  const popularItemIds = Array.from(popularCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(e => e[0]);

  const onDuty = staffStatus ? Boolean(staffStatus.on_duty) : (shift ? Boolean(shift.on_duty) : false);
  const routingSettings = getRoutingSettings(db);

  res.json({
    staff: {
      id: waiterId,
      name: req.user!.fullName,
      onDuty,
      status: staffStatus?.status || (onDuty ? "AVAILABLE" : "OFF_DUTY"),
      activeLoad: (loadRec as any)?.active_job_count ?? activeMine.length,
      maxLoad: (loadRec as any)?.capacity ?? (loadRec as any)?.max_concurrent_jobs ?? routingSettings.capacities.waiter,
      androidReady: staffStatus ? staffStatus.android_ready !== false : true,
      readinessIssues: staffStatus?.readiness_issues || []
    },
    settings,
    readyOrders,
    jobOffers,
    myActiveOrders,
    todaySummary: {
      ordersTaken: todayOrders.length,
      ordersDelivered: deliveredToday.length,
      avgReadyToPickupSeconds,
      avgPickupToDeliverySeconds,
      shiftHours
    },
    notifications,
    handoverNotes,
    favouriteItemIds,
    recentItemIds,
    popularItemIds,
    serverTime: new Date(nowMs).toISOString()
  });
});

// 2. GET /api/v1/waiter/occupied-rooms (room numbers ONLY, NO guest names)
waiterRouter.get("/occupied-rooms", (_req: Request, res: Response) => {
  const rooms = db
    .getRooms()
    .filter(r => r.status === "occupied")
    .map(r => ({
      roomNumber: r.room_number,
      floor: r.floor
    }))
    .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));

  res.json({ rooms });
});

// 3. GET /api/v1/waiter/insights (personal only, never peer rankings)
waiterRouter.get("/insights", (req: Request, res: Response) => {
  const waiterId = req.user!.id;
  const settings = getWaiterSettings();
  const nowMs = Date.now();
  const todayCompact = formatIstDateCompact(nowMs);
  const shift = db.getStaffShift(waiterId);

  const myOrders = db
    .getOrders()
    .filter(
      o =>
        (o.assigned_waiter_id === waiterId || o.created_by_user_id === waiterId) &&
        formatIstDateCompact(new Date(o.created_at).getTime()) === todayCompact
    );
  const delivered = myOrders.filter(o => o.status === "delivered");
  const pickupDurations = delivered
    .filter(o => o.ready_at && o.picked_up_at)
    .map(o => Math.max(0, Math.round((new Date(o.picked_up_at!).getTime() - new Date(o.ready_at!).getTime()) / 1000)));
  const deliveryDurations = delivered
    .filter(o => o.picked_up_at && o.delivered_at)
    .map(o => Math.max(0, Math.round((new Date(o.delivered_at!).getTime() - new Date(o.picked_up_at!).getTime()) / 1000)));

  const avgPickupSeconds =
    pickupDurations.length > 0 ? Math.round(pickupDurations.reduce((a, b) => a + b, 0) / pickupDurations.length) : 0;
  const avgDeliverySeconds =
    deliveryDurations.length > 0 ? Math.round(deliveryDurations.reduce((a, b) => a + b, 0) / deliveryDurations.length) : 0;

  const shiftStartMs = shift?.shift_start ? new Date(shift.shift_start).getTime() : nowMs - 3600000;
  const shiftHours = Math.max(0.5, Math.round(((nowMs - shiftStartMs) / 3600000) * 10) / 10);
  const ordersPerHour = Math.round((myOrders.length / shiftHours) * 10) / 10;

  const rejectedOrMissedJobs = (db.data.jobOffers || [])
    .filter((j: any) => j.staff_id === waiterId && (j.status === "rejected" || j.status === "expired"))
    .map((j: any) => ({
      offerId: j.id,
      orderId: j.order_id,
      status: j.status,
      reason: j.reject_reason || (j.status === "expired" ? "Timed out" : ""),
      at: j.responded_at || j.expires_at
    }));

  const tipsTodayPaise = (db.data.tips || [])
    .filter((t: any) => t.waiter_id === waiterId && formatIstDateCompact(new Date(t.created_at).getTime()) === todayCompact)
    .reduce((s: number, t: any) => s + Number(t.amount_paise || 0), 0);

  const hints: string[] = [];
  if (avgPickupSeconds > settings.teamPickupTargetSeconds) {
    hints.push(`Your average pickup is ${avgPickupSeconds}s vs ${settings.teamPickupTargetSeconds}s target — check Ready alerts early.`);
  } else {
    hints.push("Pickup speed is within the team target. Keep it up!");
  }
  if (rejectedOrMissedJobs.length > 0) {
    hints.push(`You had ${rejectedOrMissedJobs.length} missed/rejected job offer(s) today — switch to Busy when at capacity.`);
  }

  res.json({
    shiftHours,
    ordersTaken: myOrders.length,
    ordersDelivered: delivered.length,
    ordersPerHour,
    avgPickupSeconds,
    teamPickupTargetSeconds: settings.teamPickupTargetSeconds,
    avgDeliverySeconds,
    teamDeliveryTargetSeconds: settings.teamDeliveryTargetSeconds,
    rejectedOrMissedJobs,
    tipsTodayPaise,
    hints
  });
});

// 4. POST /api/v1/waiter/orders (with idempotencyKey, sold-out check, variant/allergy/course/rush)
waiterRouter.post("/orders", async (req: Request, res: Response) => {
  const waiterId = req.user!.id;
  const waiterName = req.user!.fullName;
  const {
    idempotencyKey,
    targetType,
    tableNumber,
    roomNumber,
    guestCount,
    seatLabels,
    notes,
    items,
    isRush
  } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Order must contain at least one item." });
  }

  // Offline draft idempotency deduplication
  if (idempotencyKey) {
    const existingKey = (db.data.orderDraftKeys || []).find(
      (k: any) => k.idempotency_key === String(idempotencyKey) && k.waiter_id === waiterId
    );
    if (existingKey) {
      const existingOrder = db.findOrderById(existingKey.order_id);
      if (existingOrder) {
        return res.status(200).json({
          success: true,
          deduplicated: true,
          order: sanitizeOrderForWaiter(existingOrder)
        });
      }
    }
  }

  // Live sold-out verification
  const soldOutIds: string[] = [];
  const preparedItems: any[] = [];
  for (const inp of items) {
    const mi = db.findMenuItemById(String(inp.menuItemId || ""));
    if (!mi) {
      return res.status(400).json({ error: `Menu item ${inp.menuItemId} does not exist.` });
    }
    if (mi.is_sold_out || mi.is_deleted || mi.is_active === false) {
      soldOutIds.push(mi.id);
      continue;
    }
    let unitPrice = mi.price_paise;
    let displayName = mi.name;
    if (inp.variantId) {
      const v = db.findMenuVariantById(String(inp.variantId));
      if (v && v.item_id === mi.id) {
        unitPrice = v.price_paise;
        displayName = `${mi.name} (${v.name})`;
      }
    }
    if (inp.optionId) {
      const opt = db.getMenuItemOptions(mi.id).find((o: any) => o.id === String(inp.optionId));
      if (opt) {
        unitPrice += opt.extra_price_paise || 0;
        displayName = `${displayName} · ${opt.name}`;
      }
    }
    preparedItems.push({
      menuItem: mi,
      unitPrice,
      displayName,
      quantity: Math.max(1, Math.floor(Number(inp.quantity) || 1)),
      notes: inp.notes ? String(inp.notes).slice(0, 200) : "",
      modifiers: Array.isArray(inp.modifiers) ? inp.modifiers : [],
      allergyFlag: Boolean(inp.allergyFlag),
      courseTag: inp.courseTag || "regular",
      isRush: Boolean(inp.isRush || isRush),
      seatLabel: inp.seatLabel ? String(inp.seatLabel) : null
    });
  }

  if (soldOutIds.length > 0) {
    return res.status(409).json({
      code: "ITEM_SOLD_OUT",
      error: "One or more items just went out of stock.",
      soldOutItemIds: soldOutIds
    });
  }

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const orderId = "ord_" + crypto.randomUUID();
  const orderNumber = `KOT-${formatIstDateCompact(nowMs)}-${String((db.getOrders().length || 0) + 1).padStart(3, "0")}`;

  let subtotalPaise = 0;
  let taxPaise = 0;
  const settings = getWaiterSettings();

  for (const p of preparedItems) {
    const lineTotal = p.unitPrice * p.quantity;
    subtotalPaise += lineTotal;
    const rate = db.getMenuItemEffectiveTaxRate(p.menuItem, p.unitPrice);
    if (settings.gstPricingMode !== "inclusive") {
      taxPaise += Math.round((lineTotal * rate) / 100);
    }
    db.data.orderItems.push({
      id: "oi_" + crypto.randomUUID(),
      order_id: orderId,
      menu_item_id: p.menuItem.id,
      item_name: p.displayName,
      unit_price_paise: p.unitPrice,
      tax_percent: rate,
      quantity: p.quantity,
      total_paise: lineTotal,
      notes: p.notes,
      modifiers: p.modifiers,
      allergy_flag: p.allergyFlag,
      course_tag: p.courseTag,
      is_rush: p.isRush,
      seat_label: p.seatLabel,
      served: false,
      created_at: now
    } as any);
  }

  const resolvedTargetType = targetType === "room" ? "room" : targetType === "takeaway" ? "takeaway" : "table";
  const activeStay =
    resolvedTargetType === "room" && roomNumber
      ? db.findActiveStayByRoomNumber(String(roomNumber))
      : undefined;

  const orderRec: any = {
    id: orderId,
    order_number: orderNumber,
    source: "waiter_pos",
    type: "food",
    target_type: resolvedTargetType,
    table_number: resolvedTargetType === "table" ? String(tableNumber || "1") : undefined,
    room_number: resolvedTargetType === "room" ? String(roomNumber || "") : undefined,
    stay_id: activeStay?.id || undefined,
    guest_count: guestCount ? Number(guestCount) : undefined,
    seat_labels: Array.isArray(seatLabels) ? seatLabels : undefined,
    status: "placed",
    approval_status: "approved",
    assigned_waiter_id: waiterId,
    assigned_waiter_name: waiterName,
    created_by_user_id: waiterId,
    payment_status: resolvedTargetType === "room" ? "charged_to_room" : "pending",
    notes: notes ? String(notes).slice(0, 500) : undefined,
    is_rush: Boolean(isRush || preparedItems.some(p => p.isRush)),
    eta_minutes: Math.max(...preparedItems.map(p => p.menuItem.prep_time_minutes || 15)),
    subtotal_paise: subtotalPaise,
    tax_paise: taxPaise,
    total_paise: subtotalPaise + taxPaise,
    created_at: now,
    updated_at: now
  };

  db.data.orders.push(orderRec);
  db.addOrderStatusHistory(orderId, "new", "placed", "create", waiterName, req.user!.role);

  // Create Kitchen KOT
  const kotId = "kot_" + crypto.randomUUID();
  if (!db.data.kots) db.data.kots = [];
  db.data.kots.push({
    id: kotId,
    order_id: orderId,
    kot_number: orderNumber,
    status: "new",
    target_type: resolvedTargetType,
    room_number: orderRec.room_number || null,
    table_number: orderRec.table_number || null,
    placed_by: waiterId,
    placed_by_name: waiterName,
    has_allergy: preparedItems.some(p => p.allergyFlag),
    is_rush: orderRec.is_rush,
    course_summary: preparedItems.map(p => p.courseTag),
    items: preparedItems.map(p => ({
      menu_item_id: p.menuItem.id,
      item_name: p.displayName,
      name: p.displayName,
      quantity: p.quantity,
      notes: p.notes,
      allergyFlag: p.allergyFlag,
      courseTag: p.courseTag,
      isRush: p.isRush
    })),
    created_at: now
  });

  if (resolvedTargetType === "table" && tableNumber) {
    db.updateTableStatus(String(tableNumber), "busy", orderId);
  }

  if (idempotencyKey) {
    if (!db.data.orderDraftKeys) db.data.orderDraftKeys = [];
    db.data.orderDraftKeys.push({
      idempotency_key: String(idempotencyKey),
      waiter_id: waiterId,
      order_id: orderId,
      created_at: now
    });
  }

  db.save();

  const itemsSummary = preparedItems
    .map(p => `${p.quantity}x ${p.displayName}${p.allergyFlag ? " [ALLERGY]" : ""}`)
    .join(", ");
  const targetLabel =
    resolvedTargetType === "table"
      ? `Table ${tableNumber}`
      : resolvedTargetType === "room"
        ? `Room ${roomNumber}`
        : "Takeaway";

  try {
    const routingSettings = getRoutingSettings(db);
    await enqueueAndDispatchJob(
      {
        jobType: "kitchen_ticket",
        targetRole: "cook",
        subjectType: "kot",
        subjectId: kotId,
        weight: routingSettings.weights.cookTicket,
        priority: orderRec.is_rush || preparedItems.some(p => p.allergyFlag) ? "emergency" : "high",
        metadata: {
          title: `${orderRec.is_rush ? "RUSH " : ""}Food Order ${orderNumber} · ${targetLabel}`,
          description: `${itemsSummary} · Placed by ${waiterName}`,
          category: "order",
          alarmType: "order_for_kitchen",
          roomNumber: orderRec.room_number || undefined,
          tableNumber: orderRec.table_number || undefined,
          targetType: resolvedTargetType,
          placedBy: waiterId,
          triggeredBy: waiterId,
          orderId,
          kotId,
          itemsSummary
        }
      },
      db
    );
    broadcastAlarmEvent({
      type: "kitchen_updated",
      alarm: {
        id: "kds_new_" + kotId,
        title: `Food Order ${orderNumber} · ${targetLabel}`,
        description: itemsSummary,
        category: "order",
        urgency: orderRec.is_rush ? "critical" : "high",
        targetRoles: ["cook"],
        status: "active",
        escalationLevel: 0,
        createdAt: now
      },
      message: `New order ${orderNumber} sent to Kitchen`
    });
  } catch (err) {
    console.error("[WaiterOrder] Failed to dispatch kitchen_ticket:", err);
  }

  logAudit({
    userId: waiterId,
    action: "waiter:order_created",
    entityType: "order",
    entityId: orderId,
    afterState: { orderNumber, totalPaise: orderRec.total_paise },
    ipAddress: req.ip
  });

  res.status(201).json({ success: true, order: sanitizeOrderForWaiter(orderRec) });
});

// 5. PATCH /api/v1/waiter/orders/:id/edit (pre-accept free edit vs post-accept new KOT + reason + manager approval)
waiterRouter.patch("/orders/:id/edit", (req: Request, res: Response) => {
  const orderId = String(req.params.id);
  const order = db.findOrderById(orderId);
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (!isWaiterOwnerOfOrder(order, req.user!.id, req.user!.role)) {
    return res.status(403).json({ error: "You can only edit your own orders." });
  }
  if (
    ["settled", "delivered", "cancelled", "rejected"].includes(order.status) ||
    String(order.payment_status).startsWith("paid")
  ) {
    return res.status(400).json({ error: `Cannot edit ${order.status} order.` });
  }

  const { addItems = [], removeOrderItemIds = [], reason = "" } = req.body || {};
  const kots = (db.data.kots || []).filter((k: any) => k.order_id === orderId);
  const latestKot = kots[kots.length - 1];
  const isPostAccept =
    ["preparing", "cooking", "ready"].includes(order.status) ||
    (latestKot && ["preparing", "accepted", "ready"].includes(latestKot.status));

  const settings = getWaiterSettings();

  if (isPostAccept && Array.isArray(removeOrderItemIds) && removeOrderItemIds.length > 0 && !String(reason).trim()) {
    return res.status(400).json({ error: "A reason is required to remove items after kitchen acceptance." });
  }

  let removedPaise = 0;
  for (const rId of removeOrderItemIds) {
    const oi = (db.data.orderItems || []).find((x: any) => x.id === rId && x.order_id === orderId);
    if (oi) removedPaise += oi.total_paise;
  }

  if (isPostAccept && removedPaise > settings.editApprovalPaise && req.user!.role === "waiter") {
    if (!db.data.orderEdits) db.data.orderEdits = [];
    const editRec = {
      id: "oe_" + crypto.randomUUID(),
      order_id: orderId,
      edited_by: req.user!.id,
      stage: "post_accept",
      diff_summary: `Requested removal of ${removeOrderItemIds.length} item(s) worth ₹${(removedPaise / 100).toFixed(2)}`,
      reason: String(reason),
      requires_manager_approval: true,
      approval_status: "pending",
      created_at: new Date().toISOString()
    };
    db.data.orderEdits.push(editRec);
    db.save();

    emitAlarm({
      title: `Approval needed: Edit ${order.order_number}`,
      description: `${req.user!.fullName} requested item removal (₹${(removedPaise / 100).toFixed(2)}): ${reason}`,
      category: "order_edit_approval",
      urgency: "high",
      targetRoles: ["manager", "owner"],
      orderId
    });

    return res.status(202).json({
      success: true,
      requiresManagerApproval: true,
      editRequest: editRec
    });
  }

  // Remove items
  if (Array.isArray(removeOrderItemIds) && removeOrderItemIds.length > 0) {
    const rmSet = new Set(removeOrderItemIds.map(String));
    db.data.orderItems = (db.data.orderItems || []).filter(
      (oi: any) => !(oi.order_id === orderId && rmSet.has(oi.id))
    );
  }

  // Add new items
  const addedForKot: any[] = [];
  const now = new Date().toISOString();
  for (const inp of addItems) {
    const mi = db.findMenuItemById(String(inp.menuItemId || ""));
    if (!mi || mi.is_sold_out) continue;
    const qty = Math.max(1, Math.floor(Number(inp.quantity) || 1));
    const lineTotal = mi.price_paise * qty;
    db.data.orderItems.push({
      id: "oi_" + crypto.randomUUID(),
      order_id: orderId,
      menu_item_id: mi.id,
      item_name: mi.name,
      unit_price_paise: mi.price_paise,
      tax_percent: db.getMenuItemEffectiveTaxRate(mi, mi.price_paise),
      quantity: qty,
      total_paise: lineTotal,
      notes: inp.notes || "",
      allergy_flag: Boolean(inp.allergyFlag),
      course_tag: inp.courseTag || "regular",
      is_rush: Boolean(inp.isRush),
      created_at: now
    } as any);
    addedForKot.push({ name: mi.name, quantity: qty, notes: inp.notes || "" });
  }

  // Recompute totals
  const currentItems = db.getOrderItems(orderId).filter(oi => !oi.is_cancelled);
  const sub = currentItems.reduce((s, i) => s + i.total_paise, 0);
  const tax =
    settings.gstPricingMode === "inclusive"
      ? 0
      : currentItems.reduce((s, i) => s + Math.round((i.total_paise * (i.tax_percent || 5)) / 100), 0);
  order.subtotal_paise = sub;
  order.tax_paise = tax;
  order.total_paise = sub + tax;
  order.updated_at = now;

  if (isPostAccept && addedForKot.length > 0) {
    db.data.kots.push({
      id: "kot_" + crypto.randomUUID(),
      order_id: orderId,
      kot_number: `${order.order_number}-ADD${kots.length + 1}`,
      status: "new",
      supplementary: true,
      items: addedForKot,
      created_at: now
    });
    emitAlarm({
      title: `Supplementary KOT · ${order.order_number}`,
      description: `Added: ${addedForKot.map(a => `${a.quantity}x ${a.name}`).join(", ")}`,
      category: "kitchen_new_order",
      urgency: "medium",
      targetRoles: ["cook"],
      orderId
    });
  }

  if (!db.data.orderEdits) db.data.orderEdits = [];
  db.data.orderEdits.push({
    id: "oe_" + crypto.randomUUID(),
    order_id: orderId,
    edited_by: req.user!.id,
    stage: isPostAccept ? "post_accept" : "pre_accept",
    diff_summary: `Added ${addedForKot.length}, removed ${removeOrderItemIds.length}`,
    reason: String(reason || ""),
    requires_manager_approval: false,
    approval_status: "approved",
    created_at: now
  });

  db.save();
  res.json({
    success: true,
    stage: isPostAccept ? "post_accept" : "pre_accept",
    order: sanitizeOrderForWaiter(order)
  });
});

// 6. Pickup & Deliver
waiterRouter.post("/orders/:id/pickup", async (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (!isWaiterOwnerOfOrder(order, req.user!.id, req.user!.role)) {
    return res.status(403).json({ error: "Access denied." });
  }
  const now = new Date().toISOString();
  const prev = order.status;
  order.status = "on_the_way";
  if (!order.assigned_waiter_id) {
    order.assigned_waiter_id = req.user!.id;
    order.assigned_waiter_name = req.user!.fullName;
  }
  order.picked_up_at = now;
  order.updated_at = now;
  db.addOrderStatusHistory(order.id, prev, "on_the_way", "pickup", req.user!.fullName, req.user!.role);
  await settleOrderRoutingAndAlarms(order.id, "pickup", req.user!.id, req.user!.fullName, db);
  db.save();
  res.json({ success: true, order: sanitizeOrderForWaiter(order) });
});

waiterRouter.post("/orders/:id/deliver", async (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (!isWaiterOwnerOfOrder(order, req.user!.id, req.user!.role)) {
    return res.status(403).json({ error: "Access denied." });
  }
  const now = new Date().toISOString();
  const prev = order.status;
  order.status = "delivered";
  order.delivered_at = now;
  order.updated_at = now;
  if (req.body?.checklistConfirmed) {
    (order as any).delivery_checklist_confirmed = true;
  }
  db.addOrderStatusHistory(order.id, prev, "delivered", "deliver", req.user!.fullName, req.user!.role);

  let folioPosted = false;
  if (order.target_type === "room" && order.stay_id) {
    if (!db.data.folioCharges) db.data.folioCharges = [];
    if (!db.data.folioCharges.some(fc => fc.order_id === order.id)) {
      db.data.folioCharges.push({
        id: "fc_" + crypto.randomUUID(),
        stay_id: order.stay_id,
        order_id: order.id,
        description: `In-Room Dining (${order.order_number})`,
        category: "Food",
        amount_paise: order.total_paise,
        total_paise: order.total_paise,
        charge_type: "food",
        created_at: now
      } as any);
      folioPosted = true;
    }
  }
  await settleOrderRoutingAndAlarms(order.id, "delivered", req.user!.id, req.user!.fullName, db);
  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });
  res.json({ success: true, folioPosted, order: sanitizeOrderForWaiter(order) });
});

// 7. Item-by-item served tick
waiterRouter.patch("/orders/:id/items/:itemId/served", (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (!isWaiterOwnerOfOrder(order, req.user!.id, req.user!.role)) {
    return res.status(403).json({ error: "Access denied." });
  }
  const item = (db.data.orderItems || []).find(
    (oi: any) => oi.id === String(req.params.itemId) && oi.order_id === order.id
  ) as any;
  if (!item) return res.status(404).json({ error: "Order item not found." });
  item.served = req.body?.served !== undefined ? Boolean(req.body.served) : !item.served;
  db.save();
  res.json({ success: true, order: sanitizeOrderForWaiter(order) });
});

// 8. Report Issue / Missing or Wrong / Remake
waiterRouter.post("/orders/:id/issue", (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (!isWaiterOwnerOfOrder(order, req.user!.id, req.user!.role)) {
    return res.status(403).json({ error: "Access denied." });
  }
  const { issueType = "missing", reason = "" } = req.body || {};
  if (!String(reason).trim()) {
    return res.status(400).json({ error: "Please provide a reason for the issue." });
  }
  if (!db.data.orderIssues) db.data.orderIssues = [];
  const rec = {
    id: "iss_" + crypto.randomUUID(),
    order_id: order.id,
    reported_by: req.user!.id,
    issue_type: String(issueType),
    reason: String(reason).trim(),
    resolution_status: "open",
    created_at: new Date().toISOString()
  };
  db.data.orderIssues.push(rec);
  db.save();

  emitAlarm({
    title: `Order Issue (${issueType}) · ${order.order_number}`,
    description: `${req.user!.fullName}: ${rec.reason}`,
    category: "order_issue",
    urgency: "high",
    targetRoles: ["cook", "manager"],
    orderId: order.id
  });

  res.status(201).json({ success: true, issue: rec });
});

// 9. Discount / Void Request (Waiter cannot apply directly)
waiterRouter.post("/orders/:id/request-discount-void", (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (!isWaiterOwnerOfOrder(order, req.user!.id, req.user!.role)) {
    return res.status(403).json({ error: "Access denied." });
  }
  const { requestType = "void", reason = "", amountPaise } = req.body || {};
  if (!String(reason).trim()) {
    return res.status(400).json({ error: "Reason is required." });
  }
  if (!db.data.orderEdits) db.data.orderEdits = [];
  const reqRec = {
    id: "req_" + crypto.randomUUID(),
    order_id: order.id,
    edited_by: req.user!.id,
    stage: `request_${requestType}`,
    diff_summary: `${requestType.toUpperCase()} request${amountPaise ? ` (₹${(Number(amountPaise) / 100).toFixed(2)})` : ""}`,
    reason: String(reason).trim(),
    requires_manager_approval: true,
    approval_status: "pending",
    created_at: new Date().toISOString()
  };
  db.data.orderEdits.push(reqRec);
  db.save();

  emitAlarm({
    title: `${requestType.toUpperCase()} Request · ${order.order_number}`,
    description: `${req.user!.fullName}: ${reqRec.reason}`,
    category: "manager_approval",
    urgency: "high",
    targetRoles: ["manager", "owner"],
    orderId: order.id
  });

  res.status(202).json({ success: true, request: reqRec });
});

// 10. Quick Messages, Call Manager, Handover
waiterRouter.post("/quick-message", (req: Request, res: Response) => {
  const { targetRole = "cook", templateKey = "custom", messageText = "", orderId, tableOrRoom } = req.body || {};
  if (!String(messageText).trim()) {
    return res.status(400).json({ error: "Message text is required." });
  }
  if (!db.data.quickMessages) db.data.quickMessages = [];
  const msg = {
    id: "qm_" + crypto.randomUUID(),
    sender_id: req.user!.id,
    sender_name: req.user!.fullName,
    target_role: String(targetRole),
    order_id: orderId || null,
    table_or_room: tableOrRoom || null,
    template_key: String(templateKey),
    message_text: String(messageText).trim(),
    created_at: new Date().toISOString()
  };
  db.data.quickMessages.push(msg);
  db.save();

  emitAlarm({
    title: `Waiter Note${tableOrRoom ? ` (${tableOrRoom})` : ""}`,
    description: `${req.user!.fullName}: ${msg.message_text}`,
    category: "quick_message",
    urgency: templateKey === "rush" || templateKey === "allergy" ? "high" : "medium",
    targetRoles: [String(targetRole)],
    orderId
  });

  res.status(201).json({ success: true, message: msg });
});

waiterRouter.post("/call-manager", (req: Request, res: Response) => {
  const { reason = "Waiter requested manager assistance", emergency = false, tableOrRoom } = req.body || {};
  const alarm = emitAlarm({
    title: emergency ? `EMERGENCY · Waiter ${req.user!.fullName}` : `Manager Needed · ${req.user!.fullName}`,
    description: `${tableOrRoom ? `[${tableOrRoom}] ` : ""}${String(reason).trim()}`,
    category: "staff_help",
    urgency: emergency ? "emergency" : "medium",
    targetRoles: emergency ? ["manager", "owner"] : ["manager"]
  });
  res.status(201).json({ success: true, alarmId: alarm.id });
});

waiterRouter.post("/handover", (req: Request, res: Response) => {
  const { tablesOnHold = "", vipNotes = "", pendingIssues = "" } = req.body || {};
  if (!db.data.shiftHandoverNotes) db.data.shiftHandoverNotes = [];
  const note = {
    id: "sh_" + crypto.randomUUID(),
    author_id: req.user!.id,
    author_name: req.user!.fullName,
    shift_date: formatIstDateCompact(Date.now()),
    tables_on_hold: String(tablesOnHold).trim(),
    vip_notes: String(vipNotes).trim(),
    pending_issues: String(pendingIssues).trim(),
    created_at: new Date().toISOString()
  };
  db.data.shiftHandoverNotes.push(note);
  db.save();
  res.status(201).json({ success: true, note });
});

// 11. Tips, Split Bill, Optional Payment Collection, Favourites
waiterRouter.post("/orders/:id/tip", (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  const amountPaise = Math.max(0, Math.round(Number(req.body?.amountPaise) || 0));
  if (!db.data.tips) db.data.tips = [];
  const tip = {
    id: "tip_" + crypto.randomUUID(),
    order_id: order.id,
    table_or_room: order.table_number ? `Table ${order.table_number}` : `Room ${order.room_number || ""}`,
    waiter_id: req.user!.id,
    amount_paise: amountPaise,
    created_at: new Date().toISOString()
  };
  db.data.tips.push(tip);
  db.save();
  res.status(201).json({ success: true, tip });
});

waiterRouter.post("/orders/:id/split", (req: Request, res: Response) => {
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  const mode: "equal" | "seat" | "item" = req.body?.mode || "equal";
  const items = db.getOrderItems(order.id);
  const settings = getWaiterSettings();

  const calcTax = (sub: number) =>
    settings.gstPricingMode === "inclusive" ? 0 : Math.round((sub * 5) / 100);

  let splits: Array<{ label: string; subtotalPaise: number; taxPaise: number; totalPaise: number; items: any[] }> = [];

  if (mode === "equal") {
    const parts = Math.max(2, Math.min(12, Math.floor(Number(req.body?.parts) || 2)));
    const baseSub = Math.floor((order.subtotal_paise ?? order.total_paise) / parts);
    const remSub = (order.subtotal_paise ?? order.total_paise) - baseSub * parts;
    splits = Array.from({ length: parts }).map((_, idx) => {
      const sub = baseSub + (idx === 0 ? remSub : 0);
      const tax = calcTax(sub);
      return { label: `Guest ${idx + 1}`, subtotalPaise: sub, taxPaise: tax, totalPaise: sub + tax, items: [] };
    });
  } else if (mode === "seat") {
    const bySeat = new Map<string, any[]>();
    for (const it of items as any[]) {
      const key = it.seat_label || "Shared";
      if (!bySeat.has(key)) bySeat.set(key, []);
      bySeat.get(key)!.push(it);
    }
    for (const [seat, seatItems] of bySeat.entries()) {
      const sub = seatItems.reduce((s, i) => s + i.total_paise, 0);
      const tax = calcTax(sub);
      splits.push({ label: seat, subtotalPaise: sub, taxPaise: tax, totalPaise: sub + tax, items: seatItems });
    }
  } else {
    // By item groups: req.body.groups = [[itemId1], [itemId2]]
    const groups: string[][] = Array.isArray(req.body?.groups) ? req.body.groups : items.map(i => [i.id]);
    splits = groups.map((ids, idx) => {
      const grpItems = items.filter(i => ids.includes(i.id));
      const sub = grpItems.reduce((s, i) => s + i.total_paise, 0);
      const tax = calcTax(sub);
      return { label: `Bill ${idx + 1}`, subtotalPaise: sub, taxPaise: tax, totalPaise: sub + tax, items: grpItems };
    });
  }

  res.json({ success: true, mode, splits });
});

waiterRouter.post("/orders/:id/collect-payment", async (req: Request, res: Response) => {
  const settings = getWaiterSettings();
  if (!settings.canTakePayments && req.user!.role === "waiter") {
    return res.status(403).json({ error: "Waiters are not permitted to collect payments in Settings." });
  }
  const order = db.findOrderById(String(req.params.id));
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (
    order.status === "cancelled" ||
    order.status === "settled" ||
    String(order.payment_status).startsWith("paid")
  ) {
    return res.status(400).json({ error: `Order is already ${order.status}.` });
  }
  const { paymentMode = "cash", amountPaise = order.total_paise } = req.body || {};
  if (!db.data.waiterCashCollections) db.data.waiterCashCollections = [];
  const rec = {
    id: "wcc_" + crypto.randomUUID(),
    order_id: order.id,
    waiter_id: req.user!.id,
    payment_mode: String(paymentMode),
    amount_paise: Number(amountPaise),
    created_at: new Date().toISOString()
  };
  db.data.waiterCashCollections.push(rec);
  order.payment_status = paymentMode === "cash" ? "paid_cash" : paymentMode === "upi" ? "paid_upi" : "paid";
  order.payment_mode = String(paymentMode);
  order.status = "settled";
  order.updated_at = rec.created_at;
  if (order.table_number) {
    const tbl = db.getRestaurantTables().find(t => t.table_number === order.table_number);
    if (tbl && tbl.current_order_id === order.id) {
      db.updateTableStatus(order.table_number, "free", null);
    }
  }
  db.recordSettlementBill(order, {
    settledBy: req.user!.id,
    settledByName: req.user!.fullName,
    paymentMode: String(paymentMode),
    paymentStatus: order.payment_status,
    settledAt: rec.created_at
  });
  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2500 });
  res.status(201).json({ success: true, collection: rec });
});

waiterRouter.post("/favourites/:menuItemId", (req: Request, res: Response) => {
  const waiterId = req.user!.id;
  const menuItemId = String(req.params.menuItemId);
  if (!db.data.waiterFavouriteItems) db.data.waiterFavouriteItems = [];
  const idx = db.data.waiterFavouriteItems.findIndex(
    (f: any) => f.waiter_id === waiterId && f.menu_item_id === menuItemId
  );
  let favourited = false;
  if (idx >= 0) {
    db.data.waiterFavouriteItems.splice(idx, 1);
  } else {
    db.data.waiterFavouriteItems.push({
      id: "fav_" + crypto.randomUUID(),
      waiter_id: waiterId,
      menu_item_id: menuItemId,
      created_at: new Date().toISOString()
    });
    favourited = true;
  }
  db.save();
  res.json({ success: true, favourited });
});
