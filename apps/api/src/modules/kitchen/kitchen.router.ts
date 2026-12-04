import crypto from "crypto";
import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent } from "../alarms/alarms.router.js";
import { sendAlarmPushToUsers, sendCancelAlarmPush } from "../devices/devices.service.js";
import { shouldRingAlarmForUser, findExistingAlarmByIdempotencyKey } from "../alarms/alarm-rules.service.js";
import {
  acceptOffer,
  rejectOffer,
  drainQueueForRole,
  enqueueAndDispatchJob,
  finishAssignmentsBySubject,
  reassignAssignment,
  recomputeStaffLoad
} from "../routing/routing.service.js";
import { getRoutingSettings } from "../routing/routing.settings.js";
import { consumeOrderStock, getInventorySettings, releaseOrderStock } from "../inventory/inventory.engine.js";
import { reconcileInventoryAlerts } from "../inventory/inventory.alerts.js";
import {
  APP_BUNDLE_VERSION,
  getCookBoardState,
  reconcileKitchenState,
  toggleKotItemCheck
} from "./kitchen.service.js";

export const kitchenRouter = Router();

// Restrict all /kitchen routes strictly to cook, manager, owner (403 for waiter and housekeeping)
kitchenRouter.use(requireAuth, requireRole(["cook", "manager", "owner"]));

// 1a. GET /api/v1/kitchen/board — ONE SOURCE OF TRUTH for KDS board, load counter & incoming offers
kitchenRouter.get("/board", (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("X-App-Bundle-Version", APP_BUNDLE_VERSION);
  const board = getCookBoardState(req.user!.id, db, Date.now());
  res.json({ success: true, ...board });
});

// 1b. GET /api/v1/kitchen/kots — Live Kitchen Display System tickets (backed by the exact same query)
// Strictly sanitized: NO billing amounts, NO guest names, NO ID documents
kitchenRouter.get("/kots", (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("X-App-Bundle-Version", APP_BUNDLE_VERSION);
  const board = getCookBoardState(req.user!.id, db, Date.now());
  res.json({ kots: board.allKitchen, board });
});

// 1c. POST /api/v1/kitchen/reconcile — Reconcile load, release orphan offers/jobs, and drain queue
kitchenRouter.post("/reconcile", async (req: Request, res: Response) => {
  const report = reconcileKitchenState(db, Date.now());
  await drainQueueForRole("cook", db, Date.now());
  const board = getCookBoardState(req.user!.id, db, Date.now());
  res.json({ success: true, report, board });
});

// 2. POST /api/v1/kitchen/kots/:id/accept — Atomic Claim & Start Cooking
kitchenRouter.post("/kots/:id/accept", async (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const cookId = req.user!.id;
  const cookName = req.user!.fullName;

  const existingKot = db.findKotById(kotId);
  if (!existingKot) {
    return res.status(404).json({ error: "KOT ticket not found." });
  }
  if (existingKot.status !== "new") {
    return res.status(409).json({
      error: `Already taken — already accepted by ${existingKot.accepted_by_name || "another cook"}`,
      alreadyAcceptedBy: existingKot.accepted_by_name || "another cook"
    });
  }

  // Check for any open offer (for this cook or another cook if claiming directly)
  const linkedJob = db.data.workQueue?.find(
    j =>
      j.job_type === "kitchen_ticket" &&
      ["queued", "offered", "assigned"].includes(j.status) &&
      (j.subject_id === kotId || j.subject_id === existingKot.order_id || j.metadata?.kotId === kotId)
  );
  const openOfferForMe = linkedJob
    ? db.data.jobOffers?.find(o => o.job_id === linkedJob.id && o.status === "offered" && o.user_id === cookId)
    : undefined;

  if (openOfferForMe) {
    const offerRes = await acceptOffer(openOfferForMe.id, cookId, cookName, db);
    if (!offerRes.success) {
      return res.status(409).json({ error: offerRes.error || "Already taken" });
    }
  } else {
    const result = db.acceptKot(kotId, cookId, cookName);
    if (!result.success || !result.kot) {
      return res.status(409).json({
        error: result.error || "Already taken",
        alreadyAcceptedBy: result.alreadyAcceptedBy
      });
    }

    // Keep routing state & active alarms synchronized when claimed directly
    const nowIso = new Date().toISOString();
    const cancelledUserIds: string[] = [];
    if (linkedJob) {
      linkedJob.status = "assigned";
      linkedJob.updated_at = nowIso;
      for (const o of db.data.jobOffers || []) {
        if (o.job_id === linkedJob.id && o.status === "offered") {
          o.status = o.user_id === cookId ? "accepted" : "cancelled";
          o.responded_at = nowIso;
          if (o.user_id !== cookId) {
            o.cancel_reason = "taken_by_other";
            o.taken_by_user_id = cookId;
            o.taken_by_name = cookName;
            o.taken_at = nowIso;
            cancelledUserIds.push(o.user_id);
          }
        }
      }
      const existingAsgn = db.data.jobAssignments?.find(
        a => a.job_id === linkedJob.id && a.status === "active"
      );
      if (!existingAsgn) {
        db.data.jobAssignments = db.data.jobAssignments || [];
        db.data.jobAssignments.push({
          id: "asgn_" + crypto.randomUUID(),
          job_id: linkedJob.id,
          job_type: "kitchen_ticket",
          subject_type: "kot",
          subject_id: kotId,
          user_id: cookId,
          weight: linkedJob.weight || 1,
          status: "active",
          accepted_at: nowIso,
          finished_at: null,
          title: linkedJob.metadata?.title || `KOT ${existingKot.kot_number}`,
          room_number: existingKot.room_number || null,
          table_number: existingKot.table_number || null
        });
      }
      recomputeStaffLoad(cookId, db);
    }

    // Claim & silence any active kitchen alarms for this KOT so no device keeps ringing
    const kotAlarms = db.getAlarms().filter(
      a => a.status === "active" && (a.kot_id === kotId || (linkedJob && a.offer_id && db.data.jobOffers?.some(o => o.id === a.offer_id && o.job_id === linkedJob.id)))
    );
    for (const a of kotAlarms) {
      db.claimAlarm(a.id, cookId, cookName);
      broadcastAlarmEvent({
        type: "alarm_silenced",
        alarm: {
          id: a.id,
          category: a.category,
          urgency: a.urgency,
          title: a.title,
          description: a.description,
          roomNumber: a.room_number || undefined,
          orderId: a.order_id || undefined,
          kotId: a.kot_id || undefined,
          targetRoles: a.target_roles,
          status: "claimed",
          claimedBy: cookId,
          claimedByName: cookName,
          claimedAt: nowIso,
          escalationLevel: a.escalation_level,
          createdAt: a.created_at
        },
        targetUserIds: Array.from(new Set([cookId, ...cancelledUserIds])),
        message: `Accepted by ${cookName}`
      });
      sendCancelAlarmPush(a.id, cookName, Array.from(new Set([cookId, ...cancelledUserIds]))).catch(() => {});
    }
  }

  const updatedKot = db.findKotById(kotId)!;

  // Consume reserved stock if configured consumption moment is "preparing"
  if (getInventorySettings(db).consumptionMoment === "preparing") {
    const order = db.findOrderById(updatedKot.order_id);
    const entryType =
      order?.order_type === "staff_meal"
        ? "staff_meal"
        : order?.order_type === "complimentary"
        ? "complimentary"
        : "consumption";
    consumeOrderStock(db, { orderId: updatedKot.order_id, userId: cookId, entryType });
    reconcileInventoryAlerts(db);
    db.save();
  }

  logAudit({
    userId: cookId,
    action: "kitchen:kot_accepted",
    entityType: "kot",
    entityId: kotId,
    afterState: { acceptedBy: cookName, status: "preparing" },
    ipAddress: req.ip
  });

  // Silence any active order_for_kitchen alarm for this KOT/order across ALL devices
  const activeAlarms = db.getAlarms().filter(
    a => a.status === "active" && (a.kot_id === kotId || a.order_id === updatedKot.order_id)
  );
  for (const alarm of activeAlarms) {
    db.claimAlarm(alarm.id, cookId, cookName);
    broadcastAlarmEvent({
      type: "alarm_silenced",
      alarm: {
        id: alarm.id,
        title: alarm.title,
        description: `Accepted by Chef ${cookName}`,
        category: alarm.category,
        alarmType: alarm.alarm_type as any,
        urgency: alarm.urgency,
        targetRoles: alarm.target_roles,
        roomNumber: alarm.room_number || undefined,
        tableNumber: alarm.table_number || undefined,
        status: "claimed",
        claimedBy: cookId,
        claimedByName: cookName,
        claimedAt: new Date().toISOString(),
        escalationLevel: alarm.escalation_level,
        createdAt: alarm.created_at
      },
      message: `Accepted by Chef ${cookName}`
    });
    sendCancelAlarmPush(alarm.id, cookName).catch(() => {});
  }

  // Tell KDS clients + waiter silently (no alarm ring for waiter)
  const waiterIds = [updatedKot.placed_by].filter(Boolean) as string[];
  broadcastAlarmEvent({
    type: "kitchen_updated",
    alarm: {
      id: "kot_acc_" + kotId,
      title: `Chef ${cookName} started ${updatedKot.kot_number}`,
      description: `Cooking started`,
      category: "order",
      urgency: "low",
      targetRoles: ["cook", "waiter"],
      orderId: updatedKot.order_id,
      kotId: updatedKot.id,
      status: "claimed",
      claimedBy: cookId,
      claimedByName: cookName,
      escalationLevel: 1,
      createdAt: new Date().toISOString()
    },
    targetUserIds: waiterIds.length ? undefined : undefined,
    message: `Accepted by Chef ${cookName}`
  });

  const board = getCookBoardState(cookId, db, Date.now());
  res.json({ success: true, kot: updatedKot, board });
});

// 2b. POST /api/v1/kitchen/kots/:id/reject — Reject offered ticket (reason required) & re-dispatch
kitchenRouter.post("/kots/:id/reject", async (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const cookId = req.user!.id;
  const cookName = req.user!.fullName;
  const { reason, details, menuItemId } = req.body || {};

  const cleanReason = String(reason || "").trim();
  if (!cleanReason) {
    return res.status(400).json({ error: "A reject reason is required (out_of_stock, too_busy, or other)." });
  }

  const kot = db.findKotById(kotId);
  if (!kot) {
    return res.status(404).json({ error: "KOT ticket not found." });
  }

  // If out_of_stock with a chosen item, mark item sold out & alert waiter/manager once
  if (cleanReason === "out_of_stock" && menuItemId) {
    const rejItem = db.rejectKotItem(kotId, String(menuItemId), String(details || "Out of stock"), cookId, cookName);
    if (rejItem.success) {
      const idempKey = `oos:${kotId}:${menuItemId}`;
      if (!findExistingAlarmByIdempotencyKey(idempKey, db)) {
        const alert = db.createAlarm({
          title: `ITEM OUT OF STOCK: ${rejItem.menuItemName}`,
          description: `Chef ${cookName} marked ${rejItem.menuItemName} SOLD OUT on ${kot.kot_number}.`,
          category: "order",
          alarmType: "order_out_of_stock",
          urgency: "high",
          targetRoles: ["waiter", "manager"],
          roomNumber: kot.room_number || undefined,
          tableNumber: kot.table_number || undefined,
          orderId: kot.order_id,
          kotId: kot.id,
          triggeredBy: cookId,
          idempotencyKey: idempKey,
          decisionReason: "item_out_of_stock",
          jobStateAtTrigger: `kot:${kot.status}`
        });
        const nowMs = Date.now();
        const eligible = db.getUsers()
          .filter(u => u.is_active !== false && shouldRingAlarmForUser(alert, u.id, db, nowMs).allow)
          .map(u => u.id);
        if (eligible.length > 0) {
          broadcastAlarmEvent({
            type: "alarm_created",
            alarm: {
              id: alert.id,
              title: alert.title,
              description: alert.description,
              category: alert.category,
              alarmType: alert.alarm_type as any,
              urgency: alert.urgency,
              targetRoles: alert.target_roles,
              roomNumber: alert.room_number || undefined,
              tableNumber: alert.table_number || undefined,
              orderId: kot.order_id,
              kotId: kot.id,
              status: alert.status,
              escalationLevel: alert.escalation_level,
              createdAt: alert.created_at
            },
            targetUserIds: eligible,
            message: alert.title
          });
          sendAlarmPushToUsers(eligible, {
            id: alert.id,
            category: alert.category,
            summary: alert.title,
            ttl: 60,
            collapseKey: `oos_${kot.id}`
          }).catch(() => {});
        }
      }
    }
  }

  const openOffer = db.data.jobOffers?.find(
    o =>
      o.status === "offered" &&
      o.user_id === cookId &&
      db.data.workQueue?.some(j => j.id === o.job_id && (j.subject_id === kotId || j.subject_id === kot.order_id))
  );

  if (openOffer) {
    const fullReason = details ? `${cleanReason}: ${String(details).trim()}` : cleanReason;
    const rejRes = await rejectOffer(openOffer.id, cookId, fullReason, db);
    if (!rejRes.success) {
      return res.status(400).json({ error: rejRes.error || "Could not reject offer." });
    }
  }

  logAudit({
    userId: cookId,
    action: "kitchen:kot_rejected",
    entityType: "kot",
    entityId: kotId,
    reason: details ? `${cleanReason}: ${details}` : cleanReason,
    ipAddress: req.ip
  });

  const board = getCookBoardState(cookId, db, Date.now());
  res.json({ success: true, board });
});

// 2c. POST /api/v1/kitchen/kots/:id/items/:itemIndex/toggle — Per-item prep tick box
kitchenRouter.post("/kots/:id/items/:itemIndex/toggle", (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const itemIndex = Number(req.params.itemIndex);
  const checked = Boolean(req.body?.checked);
  if (Number.isNaN(itemIndex) || itemIndex < 0) {
    return res.status(400).json({ error: "Invalid item index" });
  }
  const result = toggleKotItemCheck(kotId, itemIndex, checked, db);
  if (!result.success || !result.kot) {
    return res.status(404).json({ error: result.error || "KOT not found" });
  }
  broadcastAlarmEvent({
    type: "kitchen_updated",
    alarm: {
      id: "item_" + kotId,
      title: `Item check updated on ${result.kot.kot_number}`,
      description: "",
      category: "order",
      urgency: "low",
      targetRoles: ["cook"],
      kotId,
      status: "resolved",
      escalationLevel: 1,
      createdAt: new Date().toISOString()
    }
  });
  res.json({ success: true, kot: result.kot });
});

// 3. POST /api/v1/kitchen/kots/:id/ready — Mark Cooked & Trigger Waiter Pickup Routing
kitchenRouter.post("/kots/:id/ready", async (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const result = db.markKotReady(kotId);

  if (!result.success || !result.kot) {
    return res.status(400).json({ error: result.error || "Could not mark KOT ready." });
  }

  const kot = result.kot;
  const order = db.findOrderById(kot.order_id);

  // Consume reserved stock if configured consumption moment is "ready" (or if still unconsumed)
  if (getInventorySettings(db).consumptionMoment === "ready") {
    const entryType =
      order?.order_type === "staff_meal"
        ? "staff_meal"
        : order?.order_type === "complimentary"
        ? "complimentary"
        : "consumption";
    consumeOrderStock(db, { orderId: kot.order_id, userId: req.user?.id, entryType });
    reconcileInventoryAlerts(db);
    db.save();
  }
  const targetLabel = kot.room_number ? `Room ${kot.room_number}` : (kot.table_number ? `Table ${kot.table_number}` : "Takeaway");
  const itemsText = (kot.items || []).map((i: any) => `${i.quantity}x ${i.item_name}`).join(", ");

  // Finish cook's kitchen_ticket assignment so their load drops & queued tickets drain
  await finishAssignmentsBySubject("kot", kotId, req.user?.id || "cook", db);
  await finishAssignmentsBySubject("kot", kot.order_id, req.user?.id || "cook", db);

  logAudit({
    userId: req.user?.id,
    action: "kitchen:kot_marked_ready",
    entityType: "kot",
    entityId: kotId,
    afterState: { readyAt: kot.ready_at, status: "ready" },
    ipAddress: null
  });

  // Route ready_for_pickup FIRST to owning waiter, then fallback to other free waiter
  const owningWaiterId = kot.placed_by || order?.assigned_waiter_id || order?.placed_by || null;
  const routingSettings = getRoutingSettings(db);

  const pickupJob = await enqueueAndDispatchJob({
    jobType: "ready_for_pickup",
    targetRole: "waiter",
    subjectType: "order",
    subjectId: kot.order_id,
    weight: routingSettings.weights.waiterCarrying,
    priority: "high",
    preferredUserId: owningWaiterId,
    metadata: {
      title: `READY FOR PICKUP · ${targetLabel.toUpperCase()}`,
      description: `${itemsText} · Cooked by ${req.user?.fullName || "Kitchen"}`,
      category: "order",
      alarmType: "ready_for_pickup",
      roomNumber: kot.room_number || undefined,
      tableNumber: kot.table_number || undefined,
      targetType: (kot.target_type as any) || "room",
      placedBy: owningWaiterId || undefined,
      triggeredBy: req.user?.id,
      orderId: kot.order_id,
      kotId: kot.id,
      itemsSummary: itemsText
    }
  }, db);

  broadcastAlarmEvent({
    type: "kitchen_updated",
    alarm: {
      id: "ready_" + kotId,
      title: `${kot.kot_number} ready for pickup`,
      description: itemsText,
      category: "order",
      urgency: "low",
      targetRoles: ["cook"],
      kotId,
      orderId: kot.order_id,
      status: "resolved",
      escalationLevel: 1,
      createdAt: new Date().toISOString()
    }
  });

  const board = getCookBoardState(req.user!.id, db, Date.now());
  res.json({ success: true, kot, routingJobId: pickupJob.id, board });
});

// 3b. POST /api/v1/kitchen/kots/:id/take-over — Lead cook, manager, or owner takes over a ticket (logged)
kitchenRouter.post("/kots/:id/take-over", async (req: Request, res: Response) => {
  if (req.user?.role === "cook" && !req.user.leadCook) {
    return res.status(403).json({ error: "Forbidden: Only the lead cook, manager, or owner can take over another cook's ticket." });
  }
  const kotId = String(req.params.id);
  const newCookId = req.user!.id;
  const newCookName = req.user!.fullName;
  const reason = String(req.body?.reason || "Cook take-over from KDS").trim();

  const kot = db.findKotById(kotId);
  if (!kot) {
    return res.status(404).json({ error: "KOT not found" });
  }

  const prevCookId = kot.accepted_by;
  const prevCookName = kot.accepted_by_name;
  kot.accepted_by = newCookId;
  kot.accepted_by_name = newCookName;
  if (kot.status === "new") {
    kot.status = "preparing";
    kot.accepted_at = new Date().toISOString();
  }
  kot.updated_at = new Date().toISOString();

  // Cancel any open offers/alarms on this KOT
  const linkedJob = db.data.workQueue?.find(
    j => j.job_type === "kitchen_ticket" && (j.subject_id === kotId || j.subject_id === kot.order_id)
  );
  if (linkedJob) {
    for (const off of db.data.jobOffers || []) {
      if (off.job_id === linkedJob.id && off.status === "offered") {
        off.status = "cancelled";
        off.responded_at = new Date().toISOString();
        const alarm = db.findAlarmById(off.alarm_id);
        if (alarm && alarm.status === "active") {
          db.claimAlarm(alarm.id, newCookId, newCookName);
          sendCancelAlarmPush(alarm.id, newCookName).catch(() => {});
        }
      }
    }
    linkedJob.status = "assigned";
  }

  const activeAsgn = db.data.jobAssignments?.find(
    a => a.job_type === "kitchen_ticket" && (a.subject_id === kotId || a.subject_id === kot.order_id) && a.status === "active"
  );
  if (activeAsgn) {
    await reassignAssignment(activeAsgn.id, newCookId, reason, newCookId, db);
  } else if (linkedJob) {
    db.data.jobAssignments = db.data.jobAssignments || [];
    db.data.jobAssignments.push({
      id: "asgn_" + crypto.randomUUID(),
      job_id: linkedJob.id,
      job_type: "kitchen_ticket",
      subject_type: "kot",
      subject_id: kotId,
      user_id: newCookId,
      weight: linkedJob.weight || 1,
      status: "active",
      accepted_at: new Date().toISOString(),
      finished_at: null,
      title: linkedJob.metadata?.title || kot.kot_number,
      room_number: kot.room_number || null,
      table_number: kot.table_number || null
    });
  }

  if (prevCookId) recomputeStaffLoad(prevCookId, db);
  recomputeStaffLoad(newCookId, db);

  logAudit({
    userId: newCookId,
    action: "kitchen:kot_taken_over",
    entityType: "kot",
    entityId: kotId,
    beforeState: { acceptedBy: prevCookId, acceptedByName: prevCookName },
    afterState: { acceptedBy: newCookId, acceptedByName: newCookName },
    reason,
    ipAddress: null
  });

  db.save();
  broadcastAlarmEvent({
    type: "kitchen_updated",
    alarm: {
      id: "takeover_" + kotId,
      title: `${kot.kot_number} taken over by ${newCookName}`,
      description: reason,
      category: "order",
      urgency: "low",
      targetRoles: ["cook"],
      kotId,
      status: "claimed",
      escalationLevel: 1,
      createdAt: new Date().toISOString()
    }
  });

  const board = getCookBoardState(newCookId, db, Date.now());
  res.json({ success: true, kot, board });
});

// 4. POST /api/v1/kitchen/kots/:id/running-late — Delay notification
kitchenRouter.post("/kots/:id/running-late", (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const minutes = Number(req.body?.minutes || 10);

  const result = db.delayKot(kotId, minutes);
  if (!result.success || !result.kot) {
    return res.status(404).json({ error: "KOT not found" });
  }

  logAudit({
    userId: req.user?.id,
    action: "kitchen:kot_delayed",
    entityType: "kot",
    entityId: kotId,
    reason: `Running late: +${minutes} minutes added`,
    ipAddress: req.ip
  });

  broadcastAlarmEvent({
    type: "kitchen_updated",
    alarm: {
      id: "delay_" + kotId,
      title: `${result.kot.kot_number} +${minutes}m`,
      description: "",
      category: "order",
      urgency: "low",
      targetRoles: ["cook"],
      kotId,
      status: "resolved",
      escalationLevel: 1,
      createdAt: new Date().toISOString()
    }
  });

  res.json({ success: true, estimatedPrepMinutes: result.kot.estimated_prep_minutes });
});

// 5. POST /api/v1/kitchen/kots/:id/reject-item — Out of Stock Reject
kitchenRouter.post("/kots/:id/reject-item", (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const { menuItemId, reason } = req.body;

  if (!menuItemId || !reason) {
    return res.status(400).json({ error: "menuItemId and reason are required." });
  }

  const result = db.rejectKotItem(kotId, menuItemId, reason, req.user!.id, req.user!.fullName);
  if (!result.success || !result.kot) {
    return res.status(404).json({ error: "KOT or Item not found." });
  }

  logAudit({
    userId: req.user?.id,
    action: "kitchen:item_rejected_out_of_stock",
    entityType: "menu_item",
    entityId: menuItemId,
    reason,
    ipAddress: req.ip
  });

  // Deduplicated alert once to waiter and manager (never ringing the cook who marked it out of stock)
  const itemName = result.menuItem?.name || result.menuItemName || "Menu Item";
  const idempKey = `oos:${kotId}:${menuItemId}`;
  let alarm = findExistingAlarmByIdempotencyKey(idempKey, db);
  if (!alarm) {
    alarm = db.createAlarm({
      title: `ITEM OUT OF STOCK: ${itemName}`,
      description: `Kitchen chef rejected item on ${result.kot.kot_number}. Reason: ${reason}. Item is now marked SOLD OUT.`,
      category: "order",
      alarmType: "order_out_of_stock",
      urgency: "high",
      targetRoles: ["waiter", "manager"],
      roomNumber: result.kot.room_number || undefined,
      tableNumber: result.kot.table_number || undefined,
      orderId: result.kot.order_id,
      kotId: result.kot.id,
      triggeredBy: req.user!.id,
      idempotencyKey: idempKey,
      decisionReason: "item_out_of_stock",
      jobStateAtTrigger: `kot:${result.kot.status}`
    });

    const nowMs = Date.now();
    const eligible = db.getUsers()
      .filter(u => u.is_active !== false && shouldRingAlarmForUser(alarm!, u.id, db, nowMs).allow)
      .map(u => u.id);

    if (eligible.length > 0) {
      broadcastAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: alarm.id,
          title: alarm.title,
          description: alarm.description,
          category: alarm.category,
          alarmType: alarm.alarm_type as any,
          urgency: alarm.urgency,
          targetRoles: alarm.target_roles,
          roomNumber: alarm.room_number || undefined,
          tableNumber: alarm.table_number || undefined,
          orderId: result.kot.order_id,
          kotId: result.kot.id,
          status: alarm.status,
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        targetUserIds: eligible,
        message: `Item out of stock: ${itemName}`
      });
      sendAlarmPushToUsers(eligible, {
        id: alarm.id,
        category: alarm.category,
        roomNumber: alarm.room_number || undefined,
        summary: alarm.title,
        ttl: 60,
        collapseKey: `oos_${result.kot.id}`
      }).catch(() => {});
    }
  }

  broadcastAlarmEvent({
    type: "kitchen_updated",
    alarm: {
      id: "oos_kds_" + kotId,
      title: alarm.title,
      description: alarm.description,
      category: "order",
      urgency: "low",
      targetRoles: ["cook"],
      kotId,
      status: "resolved",
      escalationLevel: 1,
      createdAt: new Date().toISOString()
    }
  });

  res.json({ success: true, kot: result.kot, menuItem: result.menuItem });
});
