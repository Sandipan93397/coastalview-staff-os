import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { KotDTO } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent } from "../alarms/alarms.router.js";
import {
  acceptOffer,
  enqueueAndDispatchJob,
  finishAssignmentsBySubject,
  reassignAssignment
} from "../routing/routing.service.js";
import { getRoutingSettings } from "../routing/routing.settings.js";

export const kitchenRouter = Router();

// Restrict all /kitchen routes strictly to cook, manager, owner (403 for waiter and housekeeping)
kitchenRouter.use(requireAuth, requireRole(["cook", "manager", "owner"]));

// 1. GET /api/v1/kitchen/kots — Live Kitchen Display System tickets
// Strictly sanitized: NO billing amounts, NO guest names, NO ID documents
kitchenRouter.get("/kots", (_req: Request, res: Response) => {
  const allKots = db.getKots();
  const liveKots = allKots.filter(k => ["new", "preparing", "ready"].includes(k.status));

  const result: KotDTO[] = liveKots.map(k => ({
    id: k.id,
    orderId: k.order_id,
    kotNumber: k.kot_number,
    sequence: k.sequence,
    targetType: (k.target_type as any) || "room",
    roomNumber: k.room_number || undefined,
    tableNumber: k.table_number || undefined,
    source: k.source,
    placedBy: k.placed_by || undefined,
    placedByName: k.placed_by_name || undefined,
    items: (k.items || []).map((i: any) => ({
      menuItemId: i.menu_item_id,
      itemName: i.item_name,
      quantity: i.quantity,
      modifiers: i.modifiers,
      notes: i.notes,
      isSoldOut: i.is_sold_out
    })),
    status: k.status as any,
    acceptedBy: k.accepted_by || null,
    acceptedByName: k.accepted_by_name || null,
    acceptedAt: k.accepted_at || null,
    readyAt: k.ready_at || null,
    estimatedPrepMinutes: k.estimated_prep_minutes || 15,
    createdAt: k.created_at
  }));

  res.json({ kots: result });
});

// 2. POST /api/v1/kitchen/kots/:id/accept — Atomic Claim & Start Cooking
kitchenRouter.post("/kots/:id/accept", async (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const cookId = req.user!.id;
  const cookName = req.user!.fullName;

  const openOffer = db.data.jobOffers?.find(
    o => o.status === "offered" && o.user_id === cookId && db.data.workQueue?.some(j => j.id === o.job_id && j.subject_id === kotId)
  );
  if (openOffer) {
    await acceptOffer(openOffer.id, cookId, cookName, db);
  }

  const result = db.acceptKot(kotId, cookId, cookName);

  if (!result.success || !result.kot) {
    return res.status(409).json({
      error: result.error || "Claim failed",
      alreadyAcceptedBy: result.alreadyAcceptedBy
    });
  }

  logAudit({
    userId: cookId,
    action: "kitchen:kot_accepted",
    entityType: "kot",
    entityId: kotId,
    afterState: { acceptedBy: cookName, status: "preparing" },
    ipAddress: req.ip
  });

  // Find and silence any active order_for_kitchen alarm for this order/kot
  const activeAlarms = db.getAlarms().filter(a => a.status === "active" && (a.kot_id === kotId || a.order_id === result.kot!.order_id));
  for (const alarm of activeAlarms) {
    db.claimAlarm(alarm.id, cookId, cookName);
    broadcastAlarmEvent({
      type: "alarm_claimed",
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
  }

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
  const targetLabel = kot.room_number ? `Room ${kot.room_number}` : (kot.table_number ? `Table ${kot.table_number}` : "Takeaway");
  const itemsText = (kot.items || []).map((i: any) => `${i.quantity}x ${i.item_name}`).join(", ");

  // Finish cook's kitchen_ticket assignment so their load drops & queued tickets drain
  await finishAssignmentsBySubject("kot", kotId, req.user?.id || "cook", db);

  logAudit({
    userId: req.user?.id,
    action: "kitchen:kot_marked_ready",
    entityType: "kot",
    entityId: kotId,
    afterState: { readyAt: kot.ready_at, status: "ready" },
    ipAddress: null
  });

  // Route ready_for_pickup FIRST to owning waiter, then fallback to other free waiter
  const order = db.findOrderById(kot.order_id);
  const owningWaiterId = kot.placed_by || order?.assigned_waiter_id || null;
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
      orderId: kot.order_id,
      kotId: kot.id,
      itemsSummary: itemsText
    }
  }, db);

  res.json({ success: true, kot, routingJobId: pickupJob.id });
});

// 3b. POST /api/v1/kitchen/kots/:id/take-over — Another cook takes over a ticket (logged)
kitchenRouter.post("/kots/:id/take-over", async (req: Request, res: Response) => {
  const kotId = String(req.params.id);
  const newCookId = req.user!.id;
  const newCookName = req.user!.fullName;
  const reason = String(req.body?.reason || "Cook take-over from KDS").trim();

  const kot = db.getKots().find(k => k.id === kotId);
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

  const activeAsgn = db.data.jobAssignments?.find(
    a => a.subject_type === "kot" && a.subject_id === kotId && a.status === "active"
  );
  if (activeAsgn) {
    await reassignAssignment(activeAsgn.id, newCookId, reason, newCookId, db);
  }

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
  res.json({ success: true, kot });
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

  // Trigger alert to waiter and manager
  const item = (result as any).menuItem;
  const alarm = db.createAlarm({
    title: `ITEM OUT OF STOCK: ${item?.name || "Menu Item"}`,
    description: `Kitchen chef rejected item on ${result.kot.kot_number}. Reason: ${reason}. Item is now marked SOLD OUT.`,
    category: "order",
    alarmType: "order_out_of_stock",
    urgency: "high",
    targetRoles: ["waiter", "manager"],
    roomNumber: result.kot.room_number || undefined,
    tableNumber: result.kot.table_number || undefined,
    orderId: result.kot.order_id,
    kotId: result.kot.id
  });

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
      status: alarm.status,
      escalationLevel: alarm.escalation_level,
      createdAt: alarm.created_at
    },
    message: `Item out of stock: ${item?.name || "Item"}`
  });

  res.json({ success: true, kot: result.kot, menuItem: (result as any).menuItem });
});
