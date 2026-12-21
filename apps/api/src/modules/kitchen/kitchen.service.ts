import crypto from "crypto";
import {
  CookBoardResponseDTO,
  CookLoadEntryDTO,
  KotDTO,
  RoleName
} from "@coastal-view/shared";
import {
  db,
  KotRecord,
  LocalJsonDb,
  StaffLoadRecord,
  StaffStatusRecord
} from "../../db/client.js";
import { getRoutingSettings } from "../routing/routing.settings.js";
import { broadcastAlarmEvent } from "../alarms/alarm-broadcaster.js";
import { sendCancelAlarmPush, sendAlarmPushToUsers } from "../devices/devices.service.js";
import { logAudit } from "../audit/audit.service.js";
import { formatIstDateCompact, formatIstDateTime } from "../../utils/ist.js";

export const APP_BUNDLE_VERSION = process.env.APP_BUNDLE_VERSION || "2026.12.01-kds2";

function ensureKitchenCollections(customDb: LocalJsonDb) {
  if (!customDb.data.kots) customDb.data.kots = [];
  if (!customDb.data.staffStatuses) customDb.data.staffStatuses = [];
  if (!customDb.data.staffLoads) customDb.data.staffLoads = [];
  if (!customDb.data.workQueue) customDb.data.workQueue = [];
  if (!customDb.data.jobOffers) customDb.data.jobOffers = [];
  if (!customDb.data.jobAssignments) customDb.data.jobAssignments = [];
  if (!customDb.data.alarmDeliveries) customDb.data.alarmDeliveries = [];
}

function getUserRoleName(userId: string, customDb: LocalJsonDb): RoleName {
  const u = customDb.findUserById(userId);
  if (!u) return "waiter";
  const r = customDb.findRoleById(u.role_id);
  return (r?.name as RoleName) || "waiter";
}

function isStaffUnreachable(st: StaffStatusRecord, customDb: LocalJsonDb, nowMs: number): boolean {
  if (st.android_ready === false) return true;
  const settings = getRoutingSettings(customDb);
  const staleMs = settings.heartbeatStaleMinutes * 60 * 1000;
  if (st.last_heartbeat_at) {
    const hbMs = new Date(st.last_heartbeat_at).getTime();
    if (!Number.isNaN(hbMs) && nowMs - hbMs > staleMs) {
      return true;
    }
  }
  return false;
}

function ensureStaffStatus(userId: string, customDb: LocalJsonDb, nowMs: number): StaffStatusRecord {
  ensureKitchenCollections(customDb);
  let rec = customDb.data.staffStatuses!.find(s => s.user_id === userId);
  if (!rec) {
    const shift = customDb.getStaffShift(userId);
    const onDuty = shift ? shift.on_duty : false;
    const nowIso = new Date(nowMs).toISOString();
    rec = {
      user_id: userId,
      on_duty: onDuty,
      status: onDuty ? "AVAILABLE" : "OFF_DUTY",
      manual_flag: false,
      since: nowIso,
      set_by: "system",
      break_expires_at: null,
      last_heartbeat_at: null,
      android_ready: true,
      readiness_issues: [],
      last_job_finished_at: null,
      last_assigned_at: null,
      updated_at: nowIso
    };
    customDb.data.staffStatuses!.push(rec);
  }
  return rec;
}

function getTargetLabel(kot: Pick<KotRecord, "target_type" | "room_number" | "table_number">): string {
  if (kot.room_number) return `Room ${kot.room_number}`;
  if (kot.table_number) return `Table ${kot.table_number}`;
  return "Takeaway";
}

function resolveKitchenJobForKot(kot: KotRecord, customDb: LocalJsonDb) {
  return customDb.data.workQueue?.find(
    j =>
      j.job_type === "kitchen_ticket" &&
      ["queued", "offered", "assigned"].includes(j.status) &&
      (j.subject_id === kot.id || j.subject_id === kot.order_id || j.metadata?.kotId === kot.id || j.metadata?.orderId === kot.order_id)
  );
}

export function mapKotToDTO(
  kot: KotRecord,
  cookId: string | null,
  customDb: LocalJsonDb = db
): KotDTO {
  const order = customDb.findOrderById(kot.order_id);
  const job = resolveKitchenJobForKot(kot, customDb);
  const activeOffer = job
    ? (cookId
        ? customDb.data.jobOffers?.find(o => o.job_id === job.id && o.status === "offered" && o.user_id === cookId)
        : undefined) ||
      customDb.data.jobOffers?.find(o => o.job_id === job.id && o.status === "offered")
    : undefined;

  const users = customDb.getUsers();
  const userMap = new Map(users.map(u => [u.id, u.full_name]));
  const placedById = kot.placed_by || order?.assigned_waiter_id || order?.placed_by || order?.created_by || undefined;
  const waiterName =
    kot.placed_by_name ||
    order?.assigned_waiter_name ||
    order?.placed_by_name ||
    (placedById ? userMap.get(placedById) : undefined) ||
    undefined;

  const rawItems = Array.isArray(kot.items) && kot.items.length > 0
    ? kot.items
    : customDb.getOrderItems(kot.order_id).map(oi => ({
        menu_item_id: oi.menu_item_id,
        item_name: oi.item_name,
        variant_name: (oi as any).variant_name,
        option_name: (oi as any).option_name,
        quantity: oi.quantity,
        modifiers: (oi as any).modifiers,
        notes: (oi as any).notes,
        is_sold_out: false
      }));

  const isOfferedToMe = Boolean(cookId && activeOffer && activeOffer.user_id === cookId && kot.status === "new");
  const isAssignedToMe = Boolean(cookId && kot.accepted_by === cookId && kot.status === "preparing");
  const viewer = cookId ? customDb.findUserById(cookId) : undefined;
  const viewerRole = viewer ? customDb.findRoleById(viewer.role_id)?.name : undefined;
  const canTakeOverPerm = Boolean(
    viewer && (["owner", "manager"].includes(viewerRole || "") || Boolean(viewer.lead_cook))
  );

  return {
    id: kot.id,
    orderId: kot.order_id,
    kotNumber: kot.kot_number,
    sequence: kot.sequence || 1,
    targetType: (kot.target_type as any) || (order?.target_type as any) || "room",
    roomNumber: kot.room_number || order?.room_number || undefined,
    tableNumber: kot.table_number || order?.table_number || undefined,
    source: (kot.source as any) || (order?.source as any) || "waiter",
    station: (kot.station as any) || "kitchen",
    placedBy: placedById,
    placedByName: waiterName,
    waiterName,
    notes: kot.notes || order?.notes || null,
    items: rawItems.map((i: any) => ({
      menuItemId: i.menu_item_id,
      itemName: i.item_name,
      variantName: i.variant_name,
      optionName: i.option_name,
      quantity: i.quantity,
      modifiers: i.modifiers,
      notes: i.notes,
      isSoldOut: Boolean(i.is_sold_out),
      station: i.station
    })),
    itemChecks: (kot as any).item_checks || {},
    hasMissingItems: rawItems.length === 0,
    status: kot.status as any,
    acceptedBy: kot.accepted_by || null,
    acceptedByName: kot.accepted_by_name || null,
    acceptedAt: kot.accepted_at || null,
    readyAt: kot.ready_at || null,
    estimatedPrepMinutes: kot.estimated_prep_minutes || 15,
    offeredToUserId: activeOffer?.user_id || null,
    offerId: activeOffer?.id || null,
    offerExpiresAt: activeOffer?.expires_at || null,
    offeredToMe: isOfferedToMe,
    assignedToMe: isAssignedToMe,
    canTakeOver: Boolean(canTakeOverPerm && ["new", "preparing"].includes(kot.status) && kot.accepted_by !== cookId),
    createdAt: kot.created_at
  };
}

/**
 * ONE SOURCE OF TRUTH for a cook's kitchen display state, status card load, and alarm checks.
 * Never hides an open ticket and derives load directly from real active tickets (+ surfaces any mismatched unknown job).
 */
export function getCookBoardState(
  cookId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now(),
  options?: { readOnly?: boolean }
): CookBoardResponseDTO {
  ensureKitchenCollections(customDb);
  const settings = getRoutingSettings(customDb);
  const cookUser = customDb.findUserById(cookId);
  const shiftFallback = customDb.getStaffShift(cookId);
  const existingStatus = customDb.data.staffStatuses!.find(s => s.user_id === cookId);
  const st: StaffStatusRecord = existingStatus
    ? existingStatus
    : options?.readOnly
    ? {
        user_id: cookId,
        on_duty: shiftFallback ? shiftFallback.on_duty : false,
        status: shiftFallback?.on_duty ? "AVAILABLE" : "OFF_DUTY",
        manual_flag: false,
        since: new Date(nowMs).toISOString(),
        set_by: "system",
        break_expires_at: null,
        last_heartbeat_at: null,
        android_ready: true,
        readiness_issues: [],
        last_job_finished_at: null,
        last_assigned_at: null,
        updated_at: new Date(nowMs).toISOString()
      }
    : ensureStaffStatus(cookId, customDb, nowMs);
  const setByUser = customDb.findUserById(st.set_by);
  const unreachable = isStaffUnreachable(st, customDb, nowMs);
  const capacity = settings.capacities.cook;
  const ticketWeight = settings.weights.cookTicket || 1;

  const openKots = customDb.getKots().filter(k => ["new", "preparing", "ready"].includes(k.status));

  // Alert manager (once per KOT) if any open KOT has 0 items
  if (!options?.readOnly) {
    for (const kot of openKots) {
      const kotDtoCheck = mapKotToDTO(kot, cookId, customDb);
      if (kotDtoCheck.hasMissingItems && !(kot as any).missing_items_alerted) {
        (kot as any).missing_items_alerted = true;
        customDb.createAlarm({
          title: `Empty Ticket Error: ${kot.kot_number}`,
          description: `Kitchen ticket ${kot.kot_number} (${getTargetLabel(kot)}) has 0 items. Please verify order ${kot.order_id}.`,
          category: "front_desk",
          alarmType: "front_desk",
          urgency: "medium",
          targetRoles: ["manager"],
          orderId: kot.order_id,
          kotId: kot.id,
          decisionReason: "empty_ticket_items_guard",
          jobStateAtTrigger: `kot:${kot.status}`
        });
      }
    }
  }

  const allDtos = openKots.map(k => mapKotToDTO(k, cookId, customDb));

  // Group 1: INCOMING FOR YOU (offered to this cook)
  const incomingForYou = allDtos.filter(k => k.offeredToMe);

  // Group 2: PREPARING (mine)
  // Also catch any active kitchen_ticket assignment whose subject_id is a real KOT not yet marked accepted_by this cook
  const myActiveAssignments = customDb.data.jobAssignments!.filter(
    a => a.user_id === cookId && a.status === "active"
  );
  const myAssignedKotIds = new Set(
    myActiveAssignments
      .filter(a => a.job_type === "kitchen_ticket")
      .map(a => a.subject_id)
  );

  const preparingMine = allDtos.filter(
    k => k.status === "preparing" && (k.acceptedBy === cookId || myAssignedKotIds.has(k.id) || myAssignedKotIds.has(k.orderId))
  );

  // Group 3: READY (waiting for pickup)
  const readyForPickup = allDtos.filter(k => k.status === "ready");

  // Group 4: ALL KITCHEN (all open tickets; UI shows Mine/All switch & read-only Take Over for other cook's tickets)
  const allKitchen = allDtos;

  // Derive Load directly from the exact tickets in preparingMine + flag any active assignment missing a real KOT
  const matchedKotIds = new Set(preparingMine.map(k => k.id));
  const matchedOrderIds = new Set(preparingMine.map(k => k.orderId));

  const loadItems: CookLoadEntryDTO[] = preparingMine.map(k => {
    const linkedAsgn = myActiveAssignments.find(
      a => a.subject_id === k.id || a.subject_id === k.orderId
    );
    return {
      assignmentId: linkedAsgn?.id,
      kotId: k.id,
      kotNumber: k.kotNumber,
      orderId: k.orderId,
      title: `${k.kotNumber} · ${k.roomNumber ? `Room ${k.roomNumber}` : k.tableNumber ? `Table ${k.tableNumber}` : "Takeaway"}`,
      targetLabel: k.roomNumber ? `Room ${k.roomNumber}` : k.tableNumber ? `Table ${k.tableNumber}` : "Takeaway",
      weight: linkedAsgn ? Number(linkedAsgn.weight) || ticketWeight : ticketWeight,
      acceptedAt: k.acceptedAt || linkedAsgn?.accepted_at,
      isUnknownJob: false
    };
  });

  const unknownJobs: CookLoadEntryDTO[] = [];
  for (const a of myActiveAssignments) {
    const isAlreadyInBoard = matchedKotIds.has(a.subject_id) || matchedOrderIds.has(a.subject_id);
    if (!isAlreadyInBoard) {
      const entry: CookLoadEntryDTO = {
        assignmentId: a.id,
        orderId: a.subject_id.startsWith("ord_") ? a.subject_id : undefined,
        kotId: a.subject_id.startsWith("kot_") ? a.subject_id : undefined,
        title: `Unknown job (${a.title || a.subject_id})`,
        targetLabel: a.room_number ? `Room ${a.room_number}` : a.table_number ? `Table ${a.table_number}` : "Unknown",
        weight: Number(a.weight) || ticketWeight,
        acceptedAt: a.accepted_at,
        isUnknownJob: true
      };
      unknownJobs.push(entry);
      loadItems.push(entry);
    }
  }

  const derivedLoad = Number(loadItems.reduce((sum, item) => sum + item.weight, 0).toFixed(2));
  const storedLoadRec = customDb.data.staffLoads!.find(l => l.user_id === cookId);
  const storedLoadMismatch = storedLoadRec ? Math.abs(storedLoadRec.current_load - derivedLoad) > 1e-6 : false;
  const hasMismatch = unknownJobs.length > 0 || storedLoadMismatch;

  const nowIso = new Date(nowMs).toISOString();
  const updatedLoad: StaffLoadRecord = {
    user_id: cookId,
    role: "cook",
    current_load: derivedLoad,
    capacity,
    is_carrying_order: false,
    active_job_count: loadItems.length,
    updated_at: nowIso
  };
  if (!options?.readOnly) {
    if (storedLoadRec) {
      Object.assign(storedLoadRec, updatedLoad);
    } else {
      customDb.data.staffLoads!.push(updatedLoad);
    }
  }

  return {
    cookId,
    cookName: cookUser?.full_name || "Chef",
    serverTime: nowIso,
    bundleVersion: APP_BUNDLE_VERSION,
    status: {
      userId: st.user_id,
      onDuty: st.on_duty,
      status: st.status,
      manualFlag: st.manual_flag,
      since: st.since,
      setBy: st.set_by,
      setByName: setByUser?.full_name || st.set_by,
      breakExpiresAt: st.break_expires_at,
      lastHeartbeatAt: st.last_heartbeat_at,
      androidReady: st.android_ready,
      readinessIssues: st.readiness_issues || [],
      unreachable,
      lastJobFinishedAt: st.last_job_finished_at,
      lastAssignedAt: st.last_assigned_at
    },
    load: {
      userId: cookId,
      role: "cook",
      currentLoad: derivedLoad,
      capacity,
      isCarryingOrder: false,
      activeJobCount: loadItems.length,
      updatedAt: nowIso,
      items: loadItems,
      unknownJobs,
      hasMismatch
    },
    incomingForYou,
    preparingMine,
    readyForPickup,
    allKitchen,
    timerThresholds: {
      amberMinutes: settings.kitchenTimers?.amberMinutes ?? 10,
      redMinutes: settings.kitchenTimers?.redMinutes ?? 20
    }
  };
}

/**
 * Silent backfill of missing KOTs for REAL recent orders only (Change A: strictly silent — zero alarms, zero notifications, zero pushes).
 */
export function silentBackfillMissingKots(
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now(),
  options?: { maxAgeHours?: number; excludeOrderIds?: Set<string> }
): KotRecord[] {
  ensureKitchenCollections(customDb);
  const maxAgeMs = (options?.maxAgeHours ?? 4) * 60 * 60 * 1000;
  const createdKots: KotRecord[] = [];
  const existingOrderIdsWithKot = new Set(customDb.getKots().map(k => k.order_id));

  for (const order of customDb.getOrders()) {
    if (options?.excludeOrderIds?.has(order.id)) continue;
    if (existingOrderIdsWithKot.has(order.id)) continue;
    if ((order as any).type === "room_items") continue;
    if (["cancelled", "rejected", "delivered", "settled", "pending_approval", "new", "on_hold"].includes(order.status)) continue;

    const createdMs = new Date(order.created_at).getTime();
    if (Number.isNaN(createdMs) || nowMs - createdMs > maxAgeMs) continue;

    const orderItems = customDb.getOrderItems(order.id);
    if (orderItems.length === 0) continue;

    const seq = customDb.data.kots!.length + 1;
    const todayStr = formatIstDateCompact(createdMs);
    const kotNumber = order.order_number?.startsWith("KOT-")
      ? order.order_number
      : `KOT-${todayStr}-${String(seq).padStart(3, "0")}`;

    const activeAsgn = customDb.data.jobAssignments!.find(
      a => a.status === "active" && a.job_type === "kitchen_ticket" && a.subject_id === order.id
    );
    const assignedCook = activeAsgn ? customDb.findUserById(activeAsgn.user_id) : undefined;

    const kot: KotRecord = {
      id: "kot_" + crypto.randomUUID(),
      order_id: order.id,
      kot_number: kotNumber,
      sequence: seq,
      target_type: order.target_type || "room",
      room_number: order.room_number || null,
      table_number: order.table_number || null,
      source: (order.source as any) || "waiter",
      station: "kitchen",
      placed_by: order.placed_by || order.assigned_waiter_id || order.created_by || null,
      placed_by_name: order.placed_by_name || order.assigned_waiter_name || null,
      items: orderItems.map(oi => ({
        menu_item_id: oi.menu_item_id,
        item_name: oi.item_name,
        quantity: oi.quantity,
        modifiers: (oi as any).modifiers,
        notes: (oi as any).notes,
        is_sold_out: false
      })),
      item_checks: {},
      status: activeAsgn ? "preparing" : (order.status === "ready" ? "ready" : "new"),
      accepted_by: activeAsgn?.user_id || null,
      accepted_by_name: assignedCook?.full_name || null,
      accepted_at: activeAsgn?.accepted_at || null,
      created_at: order.created_at,
      updated_at: new Date(nowMs).toISOString()
    };

    customDb.data.kots!.push(kot);
    existingOrderIdsWithKot.add(order.id);
    createdKots.push(kot);

    // Point any existing kitchen_ticket workQueue/assignment records for this order to the new KOT id
    for (const q of customDb.data.workQueue!) {
      if (q.job_type === "kitchen_ticket" && q.subject_id === order.id) {
        q.subject_id = kot.id;
        q.metadata = { ...(q.metadata || {}), kotId: kot.id, orderId: order.id };
      }
    }
    if (activeAsgn) {
      activeAsgn.subject_id = kot.id;
    }
  }

  if (createdKots.length > 0) {
    customDb.save();
  }
  return createdKots;
}

export interface ReconciliationReport {
  recomputedUsers: number;
  releasedOrphanOffers: string[];
  releasedOrphanJobs: string[];
  releasedOrphanAssignments: string[];
  managerAlertsCreated: number;
  mismatchDetails: string[];
}

/**
 * Reconciles kitchen load counters against real open tickets and cleans up stale/orphan offers & jobs.
 * Per Decision 6:
 * - Releases OFFERS older than orphanOfferMaxMinutes (default 5 minutes).
 * - Releases ASSIGNMENTS / JOBS only if there is NO real open order or ticket behind them (or if older than orphanJobMaxMinutes=120m without backing order).
 * - NEVER silently releases an accepted ticket backed by a real open order: alerts the manager instead!
 */
export function reconcileKitchenState(
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): ReconciliationReport {
  ensureKitchenCollections(customDb);
  const settings = getRoutingSettings(customDb);
  const maxOfferAgeMs = (settings.alarmRules?.orphanOfferMaxMinutes ?? 5) * 60 * 1000;
  const maxOrphanJobAgeMs = (settings.alarmRules?.orphanJobMaxMinutes ?? 120) * 60 * 1000;
  const nowIso = new Date(nowMs).toISOString();

  const report: ReconciliationReport = {
    recomputedUsers: 0,
    releasedOrphanOffers: [],
    releasedOrphanJobs: [],
    releasedOrphanAssignments: [],
    managerAlertsCreated: 0,
    mismatchDetails: []
  };

  const isRealOpenBacking = (subjectType: string, subjectId: string, metadata?: Record<string, any>): { hasBacking: boolean; isClosed: boolean; label: string } => {
    const kotId = metadata?.kotId || (subjectId.startsWith("kot_") ? subjectId : null);
    const orderId = metadata?.orderId || (subjectId.startsWith("ord_") ? subjectId : null);

    if (kotId) {
      const kot = customDb.findKotById(kotId);
      if (kot) {
        const order = customDb.findOrderById(kot.order_id);
        const closed = !["new", "preparing", "ready"].includes(kot.status) || Boolean(order && ["cancelled", "rejected", "delivered", "settled"].includes(order.status));
        return { hasBacking: true, isClosed: closed, label: `KOT ${kot.kot_number} (${kot.status})` };
      }
    }
    if (orderId) {
      const order = customDb.findOrderById(orderId);
      if (order) {
        const closed = ["cancelled", "rejected", "delivered", "settled"].includes(order.status);
        return { hasBacking: true, isClosed: closed, label: `Order ${order.order_number} (${order.status})` };
      }
    }
    return { hasBacking: false, isClosed: false, label: subjectId };
  };

  // 1. Release stale/orphan offers (> 5 minutes or missing/closed backing order/KOT)
  for (const off of customDb.data.jobOffers!) {
    if (off.status !== "offered") continue;
    const job = customDb.data.workQueue!.find(j => j.id === off.job_id);
    const offerAgeMs = nowMs - new Date(off.offered_at).getTime();
    const expiredMs = new Date(off.expires_at).getTime();
    const backing = job ? isRealOpenBacking(job.subject_type, job.subject_id, job.metadata) : { hasBacking: false, isClosed: true, label: off.job_id };

    const isStaleOffer = offerAgeMs > maxOfferAgeMs || expiredMs <= nowMs;
    if (backing.isClosed || (!backing.hasBacking && isStaleOffer) || isStaleOffer) {
      off.status = "expired";
      off.reason = backing.isClosed ? "backing_closed" : "reconciled_stale_offer";
      off.responded_at = nowIso;
      report.releasedOrphanOffers.push(off.id);

      const alarm = customDb.findAlarmById(off.alarm_id);
      if (alarm && alarm.status === "active") {
        alarm.status = "cancelled";
        alarm.updated_at = nowIso;
        broadcastAlarmEvent({
          type: "alarm_silenced",
          alarm: {
            id: alarm.id,
            title: alarm.title,
            description: alarm.description,
            category: alarm.category,
            urgency: alarm.urgency,
            targetRoles: alarm.target_roles,
            status: "cancelled",
            escalationLevel: alarm.escalation_level,
            createdAt: alarm.created_at
          },
          targetUserIds: [off.user_id],
          message: "Orphan/expired offer reconciled"
        });
        sendCancelAlarmPush(alarm.id, "Offer reconciled", [off.user_id]).catch(() => {});
      }

      if (job && job.status === "offered") {
        if (backing.isClosed || (!backing.hasBacking && nowMs - new Date(job.created_at).getTime() >= maxOrphanJobAgeMs)) {
          job.status = "cancelled";
          job.updated_at = nowIso;
          report.releasedOrphanJobs.push(job.id);
        } else {
          job.status = "queued";
          job.current_step += 1;
          job.updated_at = nowIso;
        }
      }
    }
  }

  // 2. Check active kitchen assignments
  for (const asgn of customDb.data.jobAssignments!) {
    if (asgn.status !== "active" || asgn.job_type !== "kitchen_ticket") continue;
    const job = customDb.data.workQueue!.find(j => j.id === asgn.job_id);
    const backing = isRealOpenBacking(asgn.subject_type, asgn.subject_id, job?.metadata);
    const ageMs = nowMs - new Date(asgn.accepted_at).getTime();

    if (backing.isClosed) {
      asgn.status = "finished";
      asgn.finished_at = nowIso;
      asgn.reassigned_reason = "reconciled_closed_order";
      if (job && job.status !== "completed" && job.status !== "cancelled") {
        job.status = "completed";
        job.updated_at = nowIso;
      }
      report.releasedOrphanAssignments.push(asgn.id);
      report.mismatchDetails.push(`Finished assignment ${asgn.id} for closed ${backing.label}`);
    } else if (!backing.hasBacking && ageMs >= maxOrphanJobAgeMs) {
      asgn.status = "released";
      asgn.finished_at = nowIso;
      asgn.reassigned_reason = "reconciled_orphan_no_backing_order";
      if (job && ["queued", "offered", "assigned"].includes(job.status)) {
        job.status = "cancelled";
        job.updated_at = nowIso;
        report.releasedOrphanJobs.push(job.id);
      }
      report.releasedOrphanAssignments.push(asgn.id);
      report.mismatchDetails.push(`Released orphan assignment ${asgn.id} (>120m with no backing order/KOT)`);
    } else if (backing.hasBacking && !backing.isClosed) {
      // Real open order exists! NEVER release silently. Check if a KOT is missing for it and alert manager.
      const hasKot = Boolean(
        customDb.findKotById(asgn.subject_id) ||
        customDb.getKots().some(k => k.order_id === asgn.subject_id || k.order_id === job?.metadata?.orderId)
      );
      if (!hasKot) {
        report.mismatchDetails.push(`Accepted assignment ${asgn.id} for ${backing.label} has no KOT on board`);
      }
    }
  }

  // 3. Cancel orphan queued jobs older than 120m with no real order/KOT, or closed orders
  for (const job of customDb.data.workQueue!) {
    if (job.job_type !== "kitchen_ticket" || !["queued", "offered"].includes(job.status)) continue;
    const backing = isRealOpenBacking(job.subject_type, job.subject_id, job.metadata);
    const ageMs = nowMs - new Date(job.created_at).getTime();
    if (backing.isClosed || (!backing.hasBacking && ageMs >= maxOrphanJobAgeMs)) {
      job.status = "cancelled";
      job.updated_at = nowIso;
      report.releasedOrphanJobs.push(job.id);
      report.mismatchDetails.push(`Cancelled orphan queued job ${job.id} (${backing.label})`);
    }
  }

  // 4. Recompute load for all cooks from real board state and detect stored-load drift
  const cooks = customDb.getUsers().filter(u => u.is_active !== false && getUserRoleName(u.id, customDb) === "cook");
  for (const cook of cooks) {
    const prevLoad = customDb.data.staffLoads!.find(l => l.user_id === cook.id)?.current_load ?? 0;
    const board = getCookBoardState(cook.id, customDb, nowMs);
    report.recomputedUsers += 1;
    if (Math.abs(prevLoad - board.load.currentLoad) > 1e-6 || board.load.unknownJobs.length > 0) {
      report.mismatchDetails.push(
        `Cook ${cook.full_name}: load ${prevLoad} -> ${board.load.currentLoad} (${board.load.unknownJobs.length} unknown job(s))`
      );
    }
  }

  // 5. Raise a normal manager notification if any mismatch was fixed or detected
  if (report.mismatchDetails.length > 0 || report.releasedOrphanAssignments.length > 0 || report.releasedOrphanJobs.length > 0) {
    const summary = report.mismatchDetails.slice(0, 5).join("; ") ||
      `Released ${report.releasedOrphanOffers.length} orphan offer(s), ${report.releasedOrphanJobs.length} job(s), ${report.releasedOrphanAssignments.length} assignment(s).`;

    const existingRecent = customDb.getAlarms().find(
      a =>
        a.title === "Kitchen load mismatch fixed" &&
        a.description === summary &&
        (a.status === "active" || nowMs - new Date(a.created_at).getTime() < 30 * 60 * 1000)
    );

    if (!existingRecent) {
      const alarm = customDb.createAlarm({
        title: "Kitchen load mismatch fixed",
        description: summary,
        category: "front_desk",
        alarmType: "front_desk",
        urgency: "medium",
        targetRoles: ["manager"],
        decisionReason: "reconcile_kitchen_load_mismatch",
        jobStateAtTrigger: "reconcile"
      });
      report.managerAlertsCreated += 1;
      const mgrIds = customDb.getUsers()
        .filter(u => u.is_active !== false && getUserRoleName(u.id, customDb) === "manager")
        .map(u => u.id);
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
          status: alarm.status,
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        targetUserIds: mgrIds,
        message: summary
      });
    }
  }

  if (
    report.releasedOrphanOffers.length > 0 ||
    report.releasedOrphanJobs.length > 0 ||
    report.releasedOrphanAssignments.length > 0 ||
    report.managerAlertsCreated > 0 ||
    report.mismatchDetails.length > 0
  ) {
    customDb.save();
  }
  return report;
}

/**
 * Cancels or updates KOTs, routing jobs, offers, and active alarms when an order is cancelled, held, or edited.
 */
export function syncOrderLifecycleWithKitchenAndAlarms(
  orderId: string,
  action: "cancelled" | "held" | "edited",
  reason: string,
  actorId: string,
  actorName: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): void {
  ensureKitchenCollections(customDb);
  const nowIso = new Date(nowMs).toISOString();
  const order = customDb.findOrderById(orderId);
  const matchingKots = customDb.getKots().filter(k => k.order_id === orderId);

  if (action === "edited" && order) {
    const orderItems = customDb.getOrderItems(orderId).filter(oi => !oi.is_cancelled);
    const activeKots = matchingKots.filter(k => ["new", "preparing"].includes(k.status));
    const primaryKots = activeKots.filter(k => !(k as any).supplementary);
    const kot = primaryKots.length === 1 ? primaryKots[0] : activeKots.length === 1 ? activeKots[0] : null;
    if (kot) {
      kot.items = orderItems.map(oi => ({
        menu_item_id: oi.menu_item_id,
        item_name: oi.item_name,
        quantity: oi.quantity,
        modifiers: (oi as any).modifiers,
        notes: (oi as any).notes,
        is_sold_out: false
      }));
      kot.notes = order.notes || null;
      kot.updated_at = nowIso;
    }
    customDb.save();
    broadcastAlarmEvent({
      type: "kitchen_updated",
      alarm: {
        id: "sync_" + orderId,
        title: `Order ${order.order_number} updated`,
        description: reason,
        category: "order",
        urgency: "low",
        targetRoles: ["cook"],
        orderId,
        status: "resolved",
        escalationLevel: 1,
        createdAt: nowIso
      },
      message: `Order ${order.order_number} updated`
    });
    return;
  }

  // Cancelled or Held: stop ringing alarms, cancel KOTs/offers/assignments
  for (const kot of matchingKots) {
    if (action === "cancelled" && ["new", "preparing", "ready"].includes(kot.status)) {
      kot.status = "cancelled";
      kot.updated_at = nowIso;
    }
  }

  const kotIds = new Set(matchingKots.map(k => k.id));
  for (const job of customDb.data.workQueue!) {
    const matches = job.subject_id === orderId || kotIds.has(job.subject_id) || job.metadata?.orderId === orderId;
    if (!matches || !["queued", "offered", "assigned"].includes(job.status)) continue;

    if (action === "cancelled") {
      job.status = "cancelled";
      job.updated_at = nowIso;
    } else if (action === "held") {
      job.status = "cancelled"; // held orders wait until resumed/confirmed; do not stay offered/ringing
      job.updated_at = nowIso;
    }

    for (const off of customDb.data.jobOffers!) {
      if (off.job_id === job.id && off.status === "offered") {
        off.status = "cancelled";
        off.reason = reason;
        off.responded_at = nowIso;
      }
    }
  }

  for (const asgn of customDb.data.jobAssignments!) {
    if (asgn.status === "active" && (asgn.subject_id === orderId || kotIds.has(asgn.subject_id))) {
      asgn.status = "released";
      asgn.finished_at = nowIso;
      asgn.reassigned_reason = reason;
    }
  }

  const affectedAlarms = customDb.getAlarms().filter(
    a => a.status === "active" && (a.order_id === orderId || (a.kot_id && kotIds.has(a.kot_id)))
  );
  for (const alarm of affectedAlarms) {
    alarm.status = "cancelled";
    alarm.updated_at = nowIso;
    const targets = alarm.offered_to_user_id ? [alarm.offered_to_user_id] : undefined;
    broadcastAlarmEvent({
      type: "alarm_silenced",
      alarm: {
        id: alarm.id,
        title: alarm.title,
        description: reason,
        category: alarm.category,
        urgency: alarm.urgency,
        targetRoles: alarm.target_roles,
        orderId: alarm.order_id || undefined,
        kotId: alarm.kot_id || undefined,
        status: "cancelled",
        escalationLevel: alarm.escalation_level,
        createdAt: alarm.created_at
      },
      targetUserIds: targets,
      message: `${action} by ${actorName}: ${reason}`
    });
    sendCancelAlarmPush(alarm.id, `${actorName}: ${reason}`, targets).catch(() => {});
  }

  // Recompute load for cooks who held/were offered this order
  for (const u of customDb.getUsers().filter(usr => getUserRoleName(usr.id, customDb) === "cook")) {
    getCookBoardState(u.id, customDb, nowMs);
  }

  customDb.save();
}

export function toggleKotItemCheck(
  kotId: string,
  itemIndex: number,
  checked: boolean,
  customDb: LocalJsonDb = db
): { success: boolean; kot?: KotRecord; error?: string } {
  const kot = customDb.findKotById(kotId);
  if (!kot) return { success: false, error: "KOT not found" };
  if (!kot.item_checks) kot.item_checks = {};
  kot.item_checks[String(itemIndex)] = checked;
  kot.updated_at = new Date().toISOString();
  customDb.save();
  return { success: true, kot };
}

/**
 * Diagnostics payload for /dev/kitchen-diagnostics (read-only).
 */
export function getKitchenDiagnostics(
  cookId?: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
) {
  ensureKitchenCollections(customDb);
  const users = customDb.getUsers();
  const userMap = new Map(users.map(u => [u.id, u.full_name]));
  const cooks = users
    .filter(u => u.is_active !== false && getUserRoleName(u.id, customDb) === "cook")
    .map(u => {
      const st = ensureStaffStatus(u.id, customDb, nowMs);
      return {
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        onDuty: st.on_duty,
        status: st.status,
        unreachable: isStaffUnreachable(st, customDb, nowMs)
      };
    });

  const selectedCookId = cookId && cooks.some(c => c.id === cookId) ? cookId : (cooks[0]?.id || "usr_cook");
  const chosenCook = cooks.find(c => c.id === selectedCookId) || { id: selectedCookId, fullName: userMap.get(selectedCookId) || selectedCookId, onDuty: false, status: "OFF_DUTY", unreachable: false };

  const allKots = customDb.getKots();
  const allOrders = customDb.getOrders().filter(o => (o as any).type !== "room_items");
  const kotsByOrderId = new Map(allKots.map(k => [k.order_id, k]));

  // Union of every KOT and every F&B order so missing KOTs are immediately exposed side-by-side
  const ticketRows: any[] = [];
  const seenOrderIds = new Set<string>();

  for (const kot of allKots) {
    seenOrderIds.add(kot.order_id);
    const order = customDb.findOrderById(kot.order_id);
    const jobs = customDb.data.workQueue!.filter(
      j => j.job_type === "kitchen_ticket" && (j.subject_id === kot.id || j.subject_id === kot.order_id)
    );
    const jobIds = new Set(jobs.map(j => j.id));
    const offers = customDb.data.jobOffers!.filter(o => jobIds.has(o.job_id));
    const assignments = customDb.data.jobAssignments!.filter(
      a => jobIds.has(a.job_id) || a.subject_id === kot.id || a.subject_id === kot.order_id
    );
    const alarms = customDb.getAlarms().filter(a => a.kot_id === kot.id || a.order_id === kot.order_id);

    ticketRows.push({
      rowType: "kot",
      kotId: kot.id,
      orderId: kot.order_id,
      ticketNumber: kot.kot_number,
      kotStatus: kot.status,
      orderStatus: order?.status || "missing_order",
      cookAssignment: kot.accepted_by ? `${kot.accepted_by_name || userMap.get(kot.accepted_by) || kot.accepted_by} (${kot.accepted_by})` : null,
      station: kot.station || "kitchen",
      target: getTargetLabel(kot),
      itemsCount: (kot.items || []).length,
      createdAtUtc: kot.created_at,
      createdAtIst: formatIstDateTime(kot.created_at),
      jobs: jobs.map(j => ({ id: j.id, status: j.status, subjectId: j.subject_id, step: j.current_step })),
      offers: offers.map(o => ({
        id: o.id,
        userId: o.user_id,
        userName: userMap.get(o.user_id) || o.user_id,
        status: o.status,
        offeredAtIst: formatIstDateTime(o.offered_at),
        expiresAtIst: formatIstDateTime(o.expires_at)
      })),
      assignments: assignments.map(a => ({
        id: a.id,
        userId: a.user_id,
        userName: userMap.get(a.user_id) || a.user_id,
        status: a.status,
        weight: a.weight
      })),
      alarms: alarms.map(a => ({
        id: a.id,
        title: a.title,
        status: a.status,
        urgency: a.urgency,
        offeredToUserId: a.offered_to_user_id,
        createdAtIst: formatIstDateTime(a.created_at)
      }))
    });
  }

  for (const order of allOrders) {
    if (seenOrderIds.has(order.id)) continue;
    const jobs = customDb.data.workQueue!.filter(
      j => j.job_type === "kitchen_ticket" && (j.subject_id === order.id || j.metadata?.orderId === order.id)
    );
    const jobIds = new Set(jobs.map(j => j.id));
    const offers = customDb.data.jobOffers!.filter(o => jobIds.has(o.job_id));
    const assignments = customDb.data.jobAssignments!.filter(
      a => jobIds.has(a.job_id) || a.subject_id === order.id
    );
    const alarms = customDb.getAlarms().filter(a => a.order_id === order.id);

    ticketRows.push({
      rowType: "order_missing_kot",
      kotId: null,
      orderId: order.id,
      ticketNumber: order.order_number,
      kotStatus: "MISSING_KOT",
      orderStatus: order.status,
      cookAssignment: assignments.find(a => a.status === "active")
        ? `${userMap.get(assignments.find(a => a.status === "active")!.user_id) || "Cook"} (assignment only)`
        : null,
      station: "kitchen",
      target: order.room_number ? `Room ${order.room_number}` : order.table_number ? `Table ${order.table_number}` : "Takeaway",
      itemsCount: customDb.getOrderItems(order.id).length,
      createdAtUtc: order.created_at,
      createdAtIst: formatIstDateTime(order.created_at),
      jobs: jobs.map(j => ({ id: j.id, status: j.status, subjectId: j.subject_id, step: j.current_step })),
      offers: offers.map(o => ({
        id: o.id,
        userId: o.user_id,
        userName: userMap.get(o.user_id) || o.user_id,
        status: o.status,
        offeredAtIst: formatIstDateTime(o.offered_at),
        expiresAtIst: formatIstDateTime(o.expires_at)
      })),
      assignments: assignments.map(a => ({
        id: a.id,
        userId: a.user_id,
        userName: userMap.get(a.user_id) || a.user_id,
        status: a.status,
        weight: a.weight
      })),
      alarms: alarms.map(a => ({
        id: a.id,
        title: a.title,
        status: a.status,
        urgency: a.urgency,
        offeredToUserId: a.offered_to_user_id,
        createdAtIst: formatIstDateTime(a.created_at)
      }))
    });
  }

  // Raw stored load BEFORE unified board calculation
  const rawStoredLoad = customDb.data.staffLoads!.find(l => l.user_id === selectedCookId) || null;
  const rawActiveAssignments = customDb.data.jobAssignments!.filter(
    a => a.user_id === selectedCookId && a.status === "active"
  );
  const rawBoardKots = allKots.filter(k => ["new", "preparing", "ready"].includes(k.status));
  const unifiedBoard = getCookBoardState(selectedCookId, customDb, nowMs, { readOnly: true });

  // Explicit Diff Analysis
  const diff: { code: string; severity: "critical" | "warning" | "info"; detail: string }[] = [];
  const ordersWithoutKot = ticketRows.filter(r => r.rowType === "order_missing_kot" && !["cancelled", "rejected", "delivered"].includes(r.orderStatus));
  if (ordersWithoutKot.length > 0) {
    diff.push({
      code: "ORDERS_MISSING_KOT",
      severity: "critical",
      detail: `${ordersWithoutKot.length} open order(s) have no KotRecord in db.kots (${ordersWithoutKot.map(o => o.ticketNumber).join(", ")}).`
    });
  }
  for (const a of rawActiveAssignments) {
    if (!kotsByOrderId.has(a.subject_id) && !allKots.some(k => k.id === a.subject_id)) {
      diff.push({
        code: "ACTIVE_ASSIGNMENT_WITHOUT_KOT",
        severity: "critical",
        detail: `Active assignment ${a.id} references ${a.subject_id}, which has no matching KotRecord.`
      });
    }
  }
  if (unifiedBoard.load.unknownJobs.length > 0) {
    diff.push({
      code: "UNKNOWN_JOBS_IN_LOAD",
      severity: "critical",
      detail: `${unifiedBoard.load.unknownJobs.length} unknown job(s) counted in cook load.`
    });
  }
  if (rawStoredLoad && Math.abs(rawStoredLoad.current_load - unifiedBoard.preparingMine.length) > 1e-6) {
    diff.push({
      code: "STORED_LOAD_VS_BOARD_MISMATCH",
      severity: "warning",
      detail: `Stored staffLoads=${rawStoredLoad.current_load} while preparingMine=${unifiedBoard.preparingMine.length}.`
    });
  }
  const utcVsIstMismatch = ticketRows.filter(r => {
    const utcDay = String(r.createdAtUtc || "").slice(0, 10).replace(/-/g, "");
    const istDay = formatIstDateCompact(r.createdAtUtc);
    return r.ticketNumber?.startsWith(`KOT-${utcDay}`) && utcDay !== istDay;
  });
  if (utcVsIstMismatch.length > 0) {
    diff.push({
      code: "UTC_VS_IST_TICKET_DATE",
      severity: "warning",
      detail: `${utcVsIstMismatch.length} ticket(s) stamped with UTC date instead of IST date.`
    });
  }

  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    generatedAtIst: formatIstDateTime(nowMs),
    cooks,
    chosenCook,
    tickets: ticketRows,
    boardQuery: {
      rawKotCount: rawBoardKots.length,
      incomingForYouCount: unifiedBoard.incomingForYou.length,
      preparingMineCount: unifiedBoard.preparingMine.length,
      readyForPickupCount: unifiedBoard.readyForPickup.length,
      allKitchenCount: unifiedBoard.allKitchen.length,
      rows: unifiedBoard.allKitchen
    },
    loadQuery: {
      storedStaffLoad: rawStoredLoad,
      activeAssignmentCount: rawActiveAssignments.length,
      activeAssignments: rawActiveAssignments,
      unifiedLoad: unifiedBoard.load
    },
    diff
  };
}
