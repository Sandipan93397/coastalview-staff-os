import crypto from "crypto";
import { db, LocalJsonDb, StaffStatusRecord, StaffLoadRecord, WorkQueueRecord, JobOfferRecord, JobAssignmentRecord, AlarmRecord, setRoomDirtyDispatchHook } from "../../db/client.js";
import {
  RoleName,
  RoutingJobType,
  WorkQueuePriority,
  StaffAvailabilityStatus,
  StaffRejectReason,
  AlarmEventPayload,
  TeamBoardMemberDTO,
  TeamBoardResponseDTO,
  StaffStatusDTO,
  StaffLoadDTO,
  JobAssignmentDTO,
  JobOfferDTO,
  WorkQueueItemDTO
} from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import {
  sendAlarmPushToUsers,
  sendCancelAlarmPush,
  sendTakenNoticePush,
  getAllDevices,
  hasActivePushDeviceForUser
} from "../devices/devices.service.js";
import { getRoutingSettings, isOwnerInQuietHours } from "./routing.settings.js";
import { RoutingSettingsDTO } from "@coastal-view/shared";
import { routingDispatcher } from "./routing.pgboss.js";
import { broadcastAlarmEvent as defaultSseBroadcast, hasActiveSseClientForUser } from "../alarms/alarm-broadcaster.js";
import {
  shouldRingAlarmForUser,
  findExistingAlarmByIdempotencyKey
} from "../alarms/alarm-rules.service.js";
import { getCookBoardState, reconcileKitchenState } from "../kitchen/kitchen.service.js";

type AlarmBroadcaster = (payload: AlarmEventPayload) => void;
let alarmBroadcaster: AlarmBroadcaster | null = null;
let lastReconcileAtMs = 0;

export function setRoutingAlarmBroadcaster(fn: AlarmBroadcaster) {
  alarmBroadcaster = fn;
}

setRoomDirtyDispatchHook((task, room, customDb) => {
  enqueueAndDispatchJob(
    {
      jobType: "housekeeping_clean",
      targetRole: "housekeeping",
      subjectId: task.id,
      subjectType: "housekeeping_task",
      weight: 1,
      priority: task.priority === "urgent" ? "emergency" : task.priority === "priority" ? "priority" : "normal",
      metadata: {
        roomNumber: room.room_number,
        title: `${task.priority === "priority" ? "PRIORITY: " : ""}Clean Room ${room.room_number}`,
        description: task.note || `Room ${room.room_number} is dirty and needs cleaning.`,
        category: "housekeeping"
      }
    },
    customDb
  ).catch(err => {
    console.error("[RoomDirtyDispatch] enqueueAndDispatchJob error:", err);
  });
});

function emitAlarmEvent(payload: AlarmEventPayload) {
  if (alarmBroadcaster) {
    alarmBroadcaster(payload);
  } else {
    defaultSseBroadcast(payload);
  }
}

// Per-role async mutex to serialize load counting & assignment
const roleLocks = new Map<string, Promise<void>>();

export async function withRoleLock<T>(role: string, fn: () => Promise<T> | T): Promise<T> {
  const prev = roleLocks.get(role) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>(resolve => {
    release = resolve;
  });
  roleLocks.set(role, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

const PRIORITY_RANK: Record<WorkQueuePriority, number> = {
  emergency: 4,
  priority: 3,
  high: 2,
  normal: 1
};

function ensureCollections(customDb: LocalJsonDb) {
  if (!customDb.data.staffStatuses) customDb.data.staffStatuses = [];
  if (!customDb.data.staffLoads) customDb.data.staffLoads = [];
  if (!customDb.data.workQueue) customDb.data.workQueue = [];
  if (!customDb.data.jobOffers) customDb.data.jobOffers = [];
  if (!customDb.data.jobAssignments) customDb.data.jobAssignments = [];
  if (!customDb.data.alarmDeliveries) customDb.data.alarmDeliveries = [];
}

function getUserRoleName(userId: string, customDb: LocalJsonDb): RoleName {
  const user = customDb.findUserById(userId);
  if (!user) return "waiter";
  const role = customDb.findRoleById(user.role_id);
  return (role?.name as RoleName) || "waiter";
}

function getCapacityForRole(role: RoleName, customDb: LocalJsonDb): number {
  const settings = getRoutingSettings(customDb);
  if (role === "waiter") return settings.capacities.waiter;
  if (role === "cook") return settings.capacities.cook;
  if (role === "housekeeping") return settings.capacities.housekeeping;
  return 0; // manager and owner have no numeric capacity
}

function getOfferTimeoutSec(jobType: RoutingJobType, targetRole: RoleName, isPreferredOwner: boolean, customDb: LocalJsonDb): number {
  const settings = getRoutingSettings(customDb);
  if (jobType === "ready_for_pickup" && isPreferredOwner) {
    return settings.offerTimeoutsSec.pickupOwner;
  }
  if (targetRole === "waiter") return settings.offerTimeoutsSec.waiter;
  if (targetRole === "cook") return settings.offerTimeoutsSec.cook;
  if (targetRole === "housekeeping") return settings.offerTimeoutsSec.housekeeping;
  return settings.offerTimeoutsSec.manager;
}

export function getOrInitStaffStatus(userId: string, customDb: LocalJsonDb = db): StaffStatusRecord {
  ensureCollections(customDb);
  let rec = customDb.data.staffStatuses!.find(s => s.user_id === userId);
  if (!rec) {
    const shift = customDb.getStaffShift(userId);
    const onDuty = shift ? shift.on_duty : false;
    const now = new Date().toISOString();
    rec = {
      user_id: userId,
      on_duty: onDuty,
      status: onDuty ? "AVAILABLE" : "OFF_DUTY",
      manual_flag: false,
      since: now,
      set_by: "system",
      break_expires_at: null,
      last_heartbeat_at: null,
      android_ready: true,
      readiness_issues: [],
      last_job_finished_at: null,
      last_assigned_at: null,
      updated_at: now
    };
    customDb.data.staffStatuses!.push(rec);
  }
  return rec;
}

export function isStaffUnreachable(statusRec: StaffStatusRecord, customDb: LocalJsonDb = db, nowMs: number = Date.now()): boolean {
  if (statusRec.android_ready === false) return true;
  // Reachable if the staff member has a live open SSE connection or an approved active FCM push device
  if (hasActiveSseClientForUser(statusRec.user_id) || hasActivePushDeviceForUser(statusRec.user_id)) {
    return false;
  }

  const settings = getRoutingSettings(customDb);
  const staleMs = settings.heartbeatStaleMinutes * 60 * 1000;
  if (statusRec.last_heartbeat_at) {
    const hbMs = new Date(statusRec.last_heartbeat_at).getTime();
    if (!isNaN(hbMs) && nowMs - hbMs > staleMs) {
      return true;
    }
  }
  return false;
}

export function recomputeStaffLoad(userId: string, customDb: LocalJsonDb = db): StaffLoadRecord {
  ensureCollections(customDb);
  const role = getUserRoleName(userId, customDb);
  const capacity = getCapacityForRole(role, customDb);
  const activeAssignments = customDb.data.jobAssignments!.filter(
    a => a.user_id === userId && a.status === "active"
  );

  const currentLoad = Number(
    activeAssignments.reduce((sum, a) => sum + (Number(a.weight) || 0), 0).toFixed(2)
  );
  const isCarryingOrder =
    role === "waiter" &&
    activeAssignments.some(a => a.job_type === "ready_for_pickup" || a.job_type === "carrying");

  const now = new Date().toISOString();
  let loadRec = customDb.data.staffLoads!.find(l => l.user_id === userId);
  if (!loadRec) {
    loadRec = {
      user_id: userId,
      role,
      current_load: currentLoad,
      capacity,
      is_carrying_order: isCarryingOrder,
      active_job_count: activeAssignments.length,
      updated_at: now
    };
    customDb.data.staffLoads!.push(loadRec);
  } else {
    loadRec.role = role;
    loadRec.current_load = currentLoad;
    loadRec.capacity = capacity;
    loadRec.is_carrying_order = isCarryingOrder;
    loadRec.active_job_count = activeAssignments.length;
    loadRec.updated_at = now;
  }

  // Auto-Busy / Auto-Free
  const statusRec = getOrInitStaffStatus(userId, customDb);
  if (statusRec.on_duty && !statusRec.manual_flag && statusRec.status !== "ON_BREAK") {
    const shouldBeBusy = (capacity > 0 && currentLoad >= capacity) || isCarryingOrder;
    if (shouldBeBusy && statusRec.status !== "BUSY") {
      statusRec.status = "BUSY";
      statusRec.since = now;
      statusRec.set_by = "system:auto_busy";
      statusRec.updated_at = now;
    } else if (!shouldBeBusy && statusRec.status === "BUSY") {
      statusRec.status = "AVAILABLE";
      statusRec.since = now;
      statusRec.set_by = "system:auto_free";
      statusRec.updated_at = now;
    }
  }

  return loadRec;
}

function createManagerAlert(
  title: string,
  description: string,
  urgency: "low" | "medium" | "high" | "critical",
  includeOwner: boolean,
  customDb: LocalJsonDb,
  nowMs: number = Date.now(),
  idempotencyKey?: string
): AlarmRecord {
  if (idempotencyKey) {
    const existing = findExistingAlarmByIdempotencyKey(idempotencyKey, customDb);
    if (existing) return existing;
  }

  const targetRoles = includeOwner ? ["manager", "owner"] : ["manager"];
  const alarm = customDb.createAlarm({
    title,
    description,
    category: urgency === "critical" ? "emergency" : "front_desk",
    alarmType: urgency === "critical" ? "emergency" : "front_desk",
    urgency,
    targetRoles,
    idempotencyKey,
    decisionReason: includeOwner ? "manager_and_owner_escalation" : "manager_queue_alert",
    jobStateAtTrigger: "queued"
  });

  const candidateUsers = customDb.getUsers()
    .filter(u => u.is_active !== false && targetRoles.includes(getUserRoleName(u.id, customDb)))
    .map(u => u.id);

  // Enforce server alarm rules + quiet hours (owner only, non-urgent only) at send time
  const allowedUsers = candidateUsers.filter(uid =>
    shouldRingAlarmForUser(alarm, uid, customDb, nowMs, { isDevicePlayback: false }).allow
  );

  if (allowedUsers.length > 0) {
    emitAlarmEvent({
      type: urgency === "critical" ? "alarm_escalated" : "alarm_created",
      alarm: mapAlarmRecordToDTO(alarm),
      targetUserIds: allowedUsers,
      message: title
    });

    sendAlarmPushToUsers(allowedUsers, {
      id: alarm.id,
      category: alarm.category,
      summary: `${title} — ${description}`,
      ttl: 120,
      collapseKey: `mgr_${alarm.id}`
    }).catch(() => {});
  }

  return alarm;
}

export function mapAlarmRecordToDTO(alarm: AlarmRecord) {
  return {
    id: alarm.id,
    title: alarm.title,
    description: alarm.description,
    category: alarm.category,
    alarmType: alarm.alarm_type as any,
    urgency: alarm.urgency,
    targetRoles: alarm.target_roles,
    roomNumber: alarm.room_number || undefined,
    tableNumber: alarm.table_number || undefined,
    targetType: alarm.target_type as any,
    placedBy: alarm.placed_by || undefined,
    orderId: alarm.order_id || undefined,
    kotId: alarm.kot_id || undefined,
    itemsSummary: alarm.items_summary || undefined,
    status: alarm.status,
    claimedBy: alarm.claimed_by || undefined,
    claimedByName: alarm.claimed_by_name || undefined,
    claimedAt: alarm.claimed_at || undefined,
    resolvedBy: alarm.resolved_by || undefined,
    resolvedAt: alarm.resolved_at || undefined,
    escalationLevel: alarm.escalation_level,
    offeredToUserId: alarm.offered_to_user_id || undefined,
    offerId: alarm.offer_id || undefined,
    expiresAt: alarm.expires_at || undefined,
    alsoAlertedNames: alarm.also_alerted_names,
    isOwnOrder: alarm.is_own_order,
    createdAt: alarm.created_at
  };
}

function getDispatchModeForJob(job: WorkQueueRecord, settings: RoutingSettingsDTO): "ring_together" | "one_at_a_time" {
  if (job.target_role === "manager" || job.target_role === "owner" || job.job_type === "emergency") {
    return "one_at_a_time";
  }
  const byJobType = settings.dispatchModeByJobType?.[job.job_type as RoutingJobType];
  if (byJobType) return byJobType;
  if (job.target_role === "housekeeping") {
    if (settings.dispatchModeByRole?.housekeeping) return settings.dispatchModeByRole.housekeeping;
    return settings.housekeepingDispatchMode === "one_at_a_time" ? "one_at_a_time" : "ring_together";
  }
  if (job.target_role === "waiter") {
    return settings.dispatchModeByRole?.waiter || "ring_together";
  }
  if (job.target_role === "cook") {
    return settings.dispatchModeByRole?.cook || "ring_together";
  }
  return "one_at_a_time";
}

function getTodayAcceptedCount(userId: string, customDb: LocalJsonDb, nowMs: number): number {
  const istDay = new Date(nowMs + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  return (customDb.data.jobOffers || []).filter(
    o =>
      o.user_id === userId &&
      o.status === "accepted" &&
      o.responded_at &&
      new Date(new Date(o.responded_at).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10) === istDay
  ).length;
}

function buildTakenNoticeText(job: WorkQueueRecord, takerName: string): { title: string; body: string } {
  const roomOrTable = job.metadata?.roomNumber
    ? `Room ${job.metadata.roomNumber}`
    : job.metadata?.tableNumber
      ? `Table ${job.metadata.tableNumber}`
      : job.metadata?.targetType === "takeaway"
        ? "Takeaway"
        : "";
  if (job.job_type === "housekeeping_clean" || job.job_type === "housekeeping_service" || job.job_type === "housekeeping_delivery") {
    const label = job.metadata?.title || (roomOrTable ? `Clean ${roomOrTable}` : "Housekeeping task");
    return { title: `${takerName} took: ${label}`, body: `Handled by ${takerName}` };
  }
  if (job.job_type === "kitchen_ticket") {
    const label = job.metadata?.title || (roomOrTable ? `Ticket (${roomOrTable})` : "Kitchen ticket");
    return { title: `${takerName} started: ${label}`, body: `Started by ${takerName}` };
  }
  if (job.job_type === "ready_for_pickup") {
    const label = job.metadata?.title || (roomOrTable ? `Pickup (${roomOrTable})` : "Order pickup");
    return { title: `${takerName} is carrying: ${label}`, body: `Picked up by ${takerName}` };
  }
  const label = job.metadata?.title || (roomOrTable ? `Order for ${roomOrTable}` : "Order");
  return { title: `${takerName} took: ${label}`, body: `Accepted by ${takerName}` };
}

function cancelOfferAlarm(offer: JobOfferRecord, reasonText: string, customDb: LocalJsonDb) {
  const alarm = customDb.findAlarmById(offer.alarm_id);
  if (alarm && alarm.status === "active") {
    alarm.status = "cancelled";
    alarm.updated_at = new Date().toISOString();
    emitAlarmEvent({
      type: "alarm_silenced",
      alarm: mapAlarmRecordToDTO(alarm),
      targetUserIds: [offer.user_id],
      message: reasonText
    });
    sendCancelAlarmPush(alarm.id, reasonText, [offer.user_id]).catch(() => {});
  }
  const deliveries = customDb.data.alarmDeliveries?.filter(d => d.offer_id === offer.id && !d.cancelled_at) || [];
  const now = new Date().toISOString();
  for (const d of deliveries) {
    d.cancelled_at = now;
  }
}

function getRejectedOrExpiredUserIdsForJob(jobId: string, customDb: LocalJsonDb): Set<string> {
  // Never re-offer to anyone who already rejected, expired, accepted, or currently has an active offer.
  // Note: offers cancelled via "taken_by_other" may be re-offered only if the assignee later releases/ends shift.
  const offers = customDb.data.jobOffers?.filter(
    o =>
      o.job_id === jobId &&
      (o.status === "rejected" ||
        o.status === "expired" ||
        o.status === "accepted" ||
        o.status === "offered")
  ) || [];
  return new Set(offers.map(o => o.user_id));
}

function selectCandidate(
  job: WorkQueueRecord,
  excludeUserIds: Set<string>,
  customDb: LocalJsonDb,
  nowMs: number
): { userId: string; role: RoleName; isPreferredOwner: boolean } | null {
  const settings = getRoutingSettings(customDb);
  const allUsers = customDb.getUsers().filter(u => u.is_active !== false);

  // Special case 1: ready_for_pickup -> preferred owning waiter first
  if (job.job_type === "ready_for_pickup" && job.preferred_user_id && !excludeUserIds.has(job.preferred_user_id)) {
    const prefStatus = getOrInitStaffStatus(job.preferred_user_id, customDb);
    const prefLoad = recomputeStaffLoad(job.preferred_user_id, customDb);
    if (
      prefStatus.on_duty &&
      prefStatus.status === "AVAILABLE" &&
      !isStaffUnreachable(prefStatus, customDb, nowMs) &&
      !prefLoad.is_carrying_order
    ) {
      return { userId: job.preferred_user_id, role: "waiter", isPreferredOwner: true };
    }
  }

  // Special case 2: manager_approval / manager_alert -> Manager first, then Owner
  if (job.target_role === "manager") {
    const managers = allUsers.filter(u => getUserRoleName(u.id, customDb) === "manager" && !excludeUserIds.has(u.id));
    for (const m of managers) {
      const st = getOrInitStaffStatus(m.id, customDb);
      if (st.on_duty && st.status === "AVAILABLE" && !isStaffUnreachable(st, customDb, nowMs)) {
        return { userId: m.id, role: "manager", isPreferredOwner: false };
      }
    }

    // Fallback to Owner
    const isUrgentOrEmergency = job.priority === "emergency" || job.priority === "priority" || job.metadata?.urgent === true;
    const quiet = isOwnerInQuietHours(settings, nowMs);
    if (isUrgentOrEmergency || !quiet) {
      const owners = allUsers.filter(u => getUserRoleName(u.id, customDb) === "owner" && !excludeUserIds.has(u.id));
      for (const o of owners) {
        const st = getOrInitStaffStatus(o.id, customDb);
        if (st.status !== "BUSY" && st.status !== "ON_BREAK" && !isStaffUnreachable(st, customDb, nowMs)) {
          return { userId: o.id, role: "owner", isPreferredOwner: false };
        }
      }
    }
    return null;
  }

  // Standard role routing: waiter, cook, housekeeping
  const roleUsers = allUsers.filter(
    u => getUserRoleName(u.id, customDb) === job.target_role && !excludeUserIds.has(u.id)
  );

  const eligible: { userId: string; load: number; isLeadCook: boolean; idleMs: number; assignedMs: number }[] = [];

  for (const u of roleUsers) {
    const st = getOrInitStaffStatus(u.id, customDb);
    if (!st.on_duty || st.status !== "AVAILABLE") continue;
    if (isStaffUnreachable(st, customDb, nowMs)) continue;

    const loadRec = recomputeStaffLoad(u.id, customDb);
    if (loadRec.role === "waiter" && loadRec.is_carrying_order) continue;

    // Include pending 'offered' offers in effective load so simultaneous jobs split fairly & never exceed capacity
    const pendingOffersWeight = (customDb.data.jobOffers || [])
      .filter((o: any) => o.user_id === u.id && o.status === "offered")
      .reduce((sum: number, o: any) => {
        const oj = customDb.data.workQueue?.find((q: any) => q.id === o.job_id);
        return sum + (oj ? Number(oj.weight) || 0 : 0);
      }, 0);
    const effectiveLoad = Number((loadRec.current_load + pendingOffersWeight).toFixed(2));

    if (loadRec.capacity > 0 && effectiveLoad + job.weight > loadRec.capacity + 1e-6) continue;

    eligible.push({
      userId: u.id,
      load: effectiveLoad,
      isLeadCook: Boolean(u.lead_cook),
      idleMs: st.last_job_finished_at ? new Date(st.last_job_finished_at).getTime() : 0,
      assignedMs: st.last_assigned_at ? new Date(st.last_assigned_at).getTime() : 0
    });
  }

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    if (Math.abs(a.load - b.load) > 1e-6) return a.load - b.load;
    if (job.target_role === "cook" && settings.preferLeadCookOnEqualLoad !== false && a.isLeadCook !== b.isLeadCook) {
      return a.isLeadCook ? -1 : 1;
    }
    if (a.idleMs !== b.idleMs) return a.idleMs - b.idleMs;
    return a.assignedMs - b.assignedMs;
  });

  return { userId: eligible[0].userId, role: job.target_role as RoleName, isPreferredOwner: false };
}

function createOfferForCandidate(
  job: WorkQueueRecord,
  candidateUserId: string,
  candidateRole: RoleName,
  isPreferredOwner: boolean,
  customDb: LocalJsonDb,
  nowMs: number,
  skipStepGuard: boolean = false,
  opts?: { alsoAlertedNames?: string[]; isOwnOrder?: boolean; silentOnly?: boolean }
): JobOfferRecord | null {
  if (!skipStepGuard && !routingDispatcher.markStepDispatched(job.id, job.current_step)) {
    return null; // Idempotent guard against duplicate dispatch on same step
  }

  const nowIso = new Date(nowMs).toISOString();
  const timeoutSec = getOfferTimeoutSec(job.job_type as RoutingJobType, candidateRole, isPreferredOwner, customDb);
  const expiresIso = new Date(nowMs + timeoutSec * 1000).toISOString();
  const offerId = "off_" + crypto.randomUUID();
  const idempotencyKey = `${job.id}:${job.current_step}:${candidateUserId}`;

  // Idempotency key guard: never create a second alarm for the same job + step + recipient
  const existingAlarm = findExistingAlarmByIdempotencyKey(idempotencyKey, customDb);
  if (existingAlarm) {
    const existingOffer = customDb.data.jobOffers!.find(
      o => o.job_id === job.id && o.step === job.current_step && o.user_id === candidateUserId
    );
    if (existingOffer) return existingOffer;
  }

  const meta = job.metadata || {};
  const alarm = existingAlarm || customDb.createAlarm({
    title: meta.title || `New ${job.job_type} job`,
    description: meta.description || `Assigned offer for ${job.subject_id}`,
    category: meta.category || (job.target_role === "housekeeping" ? "housekeeping" : job.target_role === "manager" ? "front_desk" : "order"),
    alarmType: meta.alarmType || (job.job_type as any),
    urgency: opts?.silentOnly ? "low" : job.priority === "emergency" ? "critical" : job.priority === "priority" || job.priority === "high" ? "high" : "medium",
    targetRoles: [candidateRole],
    offeredToUserId: candidateUserId,
    offerId,
    expiresAt: expiresIso,
    roomNumber: meta.roomNumber,
    tableNumber: meta.tableNumber,
    targetType: meta.targetType,
    placedBy: meta.placedBy,
    triggeredBy: meta.triggeredBy,
    orderId: meta.orderId,
    kotId: meta.kotId,
    itemsSummary: meta.itemsSummary,
    idempotencyKey,
    alsoAlertedNames: opts?.alsoAlertedNames,
    isOwnOrder: opts?.isOwnOrder,
    decisionReason: opts?.silentOnly ? "busy_silent_notification" : `offered_to_${candidateRole}`,
    jobStateAtTrigger: job.status
  });
  if (opts?.silentOnly) {
    alarm.silent_only = true;
  }

  const offer: JobOfferRecord = {
    id: offerId,
    job_id: job.id,
    step: job.current_step,
    user_id: candidateUserId,
    alarm_id: alarm.id,
    status: "offered",
    reason: null,
    offered_at: nowIso,
    expires_at: expiresIso,
    responded_at: null,
    also_alerted_names: opts?.alsoAlertedNames,
    is_own_order: opts?.isOwnOrder,
    silent_only: opts?.silentOnly
  };

  customDb.data.jobOffers!.push(offer);
  job.status = "offered";
  job.updated_at = nowIso;

  // Re-verify alarm decision rules at send time before SSE/FCM delivery
  if (opts?.silentOnly) {
    emitAlarmEvent({
      type: "alarm_created",
      alarm: { ...mapAlarmRecordToDTO(alarm), deliveryMode: "silent" },
      targetUserIds: [candidateUserId],
      message: alarm.title
    });
    sendTakenNoticePush([candidateUserId], {
      alarmId: alarm.id,
      jobId: job.id,
      title: alarm.title,
      body: alarm.description,
      takenByName: "",
      collapseKey: `silent_${job.id}`
    }).catch(() => {});
  } else {
    const sendDecision = shouldRingAlarmForUser(alarm, candidateUserId, customDb, nowMs, { isDevicePlayback: false });
    if (sendDecision.allow) {
      const userDevices = getAllDevices().filter(d => d.userId === candidateUserId);
      for (const dev of userDevices) {
        customDb.data.alarmDeliveries!.push({
          id: "adel_" + crypto.randomUUID(),
          alarm_id: alarm.id,
          offer_id: offerId,
          user_id: candidateUserId,
          device_id: dev.id,
          channel: "fcm",
          delivered_at: nowIso,
          cancelled_at: null
        });
      }
      customDb.data.alarmDeliveries!.push({
        id: "adel_" + crypto.randomUUID(),
        alarm_id: alarm.id,
        offer_id: offerId,
        user_id: candidateUserId,
        device_id: null,
        channel: "sse",
        delivered_at: nowIso,
        cancelled_at: null
      });

      // Target ONLY the offered recipient (do not ring managers/owners on normal offers!)
      emitAlarmEvent({
        type: "alarm_created",
        alarm: mapAlarmRecordToDTO(alarm),
        targetUserIds: [candidateUserId],
        message: alarm.title
      });

      sendAlarmPushToUsers([candidateUserId], {
        id: alarm.id,
        category: alarm.category,
        roomNumber: alarm.room_number || undefined,
        summary: alarm.items_summary || alarm.title,
        ttl: timeoutSec,
        collapseKey: `job_${job.id}`
      }).catch(() => {});
    } else {
      // Record delivery suppression/failure so manager visibility & audit show why it did not ring
      customDb.data.alarmDeliveries!.push({
        id: "adel_" + crypto.randomUUID(),
        alarm_id: alarm.id,
        offer_id: offerId,
        user_id: candidateUserId,
        device_id: null,
        channel: "failed",
        delivered_at: nowIso,
        cancelled_at: null,
        reason: sendDecision.reason || "suppressed"
      } as any);
      if (job.job_type === "housekeeping_clean" || job.job_type === "housekeeping_service" || job.job_type === "housekeeping_delivery") {
        const mgrIds = customDb
          .getUsers()
          .filter(u => u.is_active !== false && ["manager", "owner"].includes(getUserRoleName(u.id, customDb)))
          .map(u => u.id);
        emitAlarmEvent({
          type: "alarm_escalated",
          alarm: mapAlarmRecordToDTO(alarm),
          targetUserIds: mgrIds,
          message: `Housekeeping alarm for Room ${alarm.room_number || (job.metadata?.roomNumber as string) || "?"} could not be delivered (${sendDecision.reason || "suppressed"})`
        });
      }
    }
  }

  if (job.job_type === "kitchen_ticket") {
    emitAlarmEvent({
      type: "kitchen_updated",
      alarm: mapAlarmRecordToDTO(alarm),
      message: "Kitchen offer updated"
    });
  }

  logAudit(
    {
      userId: candidateUserId,
      action: "routing:job_offered",
      entityType: "job_offer",
      entityId: offerId,
      afterState: {
        jobId: job.id,
        jobType: job.job_type,
        step: job.current_step,
        offeredTo: candidateUserId,
        expiresAt: expiresIso
      },
      ipAddress: null
    },
    customDb
  );

  customDb.save();
  return offer;
}

export async function dispatchJobLocked(
  jobId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<{ offered: boolean; offer?: JobOfferRecord; queued?: boolean }> {
  ensureCollections(customDb);
  const job = customDb.data.workQueue!.find(j => j.id === jobId);
  if (!job || job.status === "assigned" || job.status === "completed" || job.status === "cancelled") {
    return { offered: false };
  }

  return withRoleLock(job.target_role, () => {
    const freshJob = customDb.data.workQueue!.find(j => j.id === jobId);
    if (!freshJob || freshJob.status === "assigned" || freshJob.status === "completed" || freshJob.status === "cancelled") {
      return { offered: false };
    }

    // Emergency: ring manager AND owner at the same time
    if (freshJob.job_type === "emergency") {
      if (!routingDispatcher.markStepDispatched(freshJob.id, freshJob.current_step)) {
        return { offered: false };
      }
      const nowIso = new Date(nowMs).toISOString();
      const targets = customDb.getUsers().filter(
        u => u.is_active !== false && ["manager", "owner"].includes(getUserRoleName(u.id, customDb))
      );
      const alarm = customDb.createAlarm({
        title: freshJob.metadata?.title || "EMERGENCY ALARM",
        description: freshJob.metadata?.description || "Immediate attention required",
        category: "emergency",
        alarmType: "emergency",
        urgency: "critical",
        targetRoles: ["manager", "owner"],
        roomNumber: freshJob.metadata?.roomNumber
      });
      for (const t of targets) {
        const offerId = "off_" + crypto.randomUUID();
        customDb.data.jobOffers!.push({
          id: offerId,
          job_id: freshJob.id,
          step: freshJob.current_step,
          user_id: t.id,
          alarm_id: alarm.id,
          status: "offered",
          offered_at: nowIso,
          expires_at: new Date(nowMs + 60_000).toISOString()
        });
      }
      freshJob.status = "offered";
      emitAlarmEvent({
        type: "alarm_created",
        alarm: mapAlarmRecordToDTO(alarm),
        targetUserIds: targets.map(t => t.id),
        message: alarm.title
      });
      sendAlarmPushToUsers(targets.map(t => t.id), {
        id: alarm.id,
        category: "emergency",
        roomNumber: alarm.room_number || undefined,
        summary: alarm.title
      }).catch(() => {});
      customDb.save();
      return { offered: true };
    }

    // Never offer/ring a kitchen_ticket backed by a real OrderRecord whose KotRecord is missing (cook could not see it on KDS)
    if (freshJob.job_type === "kitchen_ticket") {
      const kotId = freshJob.metadata?.kotId || (freshJob.subject_id.startsWith("kot_") ? freshJob.subject_id : undefined);
      const orderId = freshJob.metadata?.orderId || (freshJob.subject_id.startsWith("ord_") ? freshJob.subject_id : undefined);
      const linkedOrder = orderId ? customDb.findOrderById(orderId) : undefined;
      const linkedKot =
        (kotId && customDb.findKotById(kotId)) ||
        (orderId && customDb.getKots().find(k => k.order_id === orderId));
      if (linkedOrder && !linkedKot) {
        freshJob.status = "queued";
        freshJob.updated_at = new Date(nowMs).toISOString();
        customDb.save();
        return { offered: false, queued: true };
      }
    }

    const excluded = getRejectedOrExpiredUserIdsForJob(freshJob.id, customDb);
    const settings = getRoutingSettings(customDb);
    const dispatchMode = getDispatchModeForJob(freshJob, settings);

    // "Ring everyone together" mode (default for housekeeping, waiter, cook)
    if (dispatchMode === "ring_together") {
      // Optional pickup rule: "owner_first" offers to owning waiter first on step 1
      if (
        freshJob.job_type === "ready_for_pickup" &&
        settings.pickupDispatchRule === "owner_first" &&
        freshJob.current_step === 1 &&
        freshJob.preferred_user_id &&
        !excluded.has(freshJob.preferred_user_id)
      ) {
        const prefSt = getOrInitStaffStatus(freshJob.preferred_user_id, customDb);
        const prefLoad = recomputeStaffLoad(freshJob.preferred_user_id, customDb);
        if (
          prefSt.on_duty &&
          prefSt.status === "AVAILABLE" &&
          !isStaffUnreachable(prefSt, customDb, nowMs) &&
          prefLoad.current_load < prefLoad.capacity
        ) {
          const ownerOffer = createOfferForCandidate(
            freshJob,
            freshJob.preferred_user_id,
            freshJob.target_role as RoleName,
            true,
            customDb,
            nowMs,
            false,
            { isOwnOrder: true }
          );
          if (ownerOffer) return { offered: true, offer: ownerOffer };
        }
      }

      const roleUsers = customDb
        .getUsers()
        .filter(u => u.is_active !== false && getUserRoleName(u.id, customDb) === freshJob.target_role && !excluded.has(u.id));

      let ringCandidates: Array<{ user: any; isPreferredOwner: boolean }> = [];
      const silentBusyCandidates: Array<{ user: any; isPreferredOwner: boolean }> = [];

      for (const u of roleUsers) {
        const st = getOrInitStaffStatus(u.id, customDb);
        if (!st.on_duty || st.status === "ON_BREAK" || isStaffUnreachable(st, customDb, nowMs)) continue;
        const loadRec = recomputeStaffLoad(u.id, customDb);
        const isAvailable = st.status === "AVAILABLE" && loadRec.current_load < loadRec.capacity;
        const isPref = freshJob.preferred_user_id === u.id;

        if (isAvailable) {
          ringCandidates.push({ user: u, isPreferredOwner: isPref });
        } else if (settings.busyStaffBehavior === "ring") {
          ringCandidates.push({ user: u, isPreferredOwner: isPref });
        } else if (settings.busyStaffBehavior !== "nothing") {
          silentBusyCandidates.push({ user: u, isPreferredOwner: isPref });
        }
      }

      // Optional stagger: give colleague(s) with fewer accepted jobs today a N-second head-start
      const staggerSec = settings.staggerFewerJobsSec ?? 0;
      if (staggerSec > 0 && ringCandidates.length > 1 && freshJob.current_step === 1 && !freshJob.metadata?.staggerReleased) {
        const withCounts = ringCandidates.map(c => ({
          ...c,
          todayCount: getTodayAcceptedCount(c.user.id, customDb, nowMs)
        }));
        const minCount = Math.min(...withCounts.map(c => c.todayCount));
        const hasImbalance = withCounts.some(c => c.todayCount > minCount);
        if (hasImbalance) {
          ringCandidates = withCounts.filter(c => c.todayCount === minCount);
          freshJob.metadata = {
            ...(freshJob.metadata || {}),
            staggerHoldUntilMs: nowMs + staggerSec * 1000
          };
        }
      }

      if (ringCandidates.length > 0 || silentBusyCandidates.length > 0) {
        if (ringCandidates.length > 0 && !routingDispatcher.markStepDispatched(freshJob.id, freshJob.current_step)) {
          return { offered: false };
        }
        const offers: JobOfferRecord[] = [];
        const ringingNames = ringCandidates.map(c => c.user.full_name);

        for (const c of ringCandidates) {
          const others = ringingNames.filter(n => n !== c.user.full_name);
          const offer = createOfferForCandidate(
            freshJob,
            c.user.id,
            freshJob.target_role as RoleName,
            c.isPreferredOwner,
            customDb,
            nowMs,
            true,
            { alsoAlertedNames: others, isOwnOrder: c.isPreferredOwner }
          );
          if (offer) offers.push(offer);
        }

        // Busy staff receive a silent notification only (never rings, never blocks queue state when nobody is available)
        for (const c of silentBusyCandidates) {
          const idempKey = `${freshJob.id}:${freshJob.current_step}:${c.user.id}:silent`;
          if (!findExistingAlarmByIdempotencyKey(idempKey, customDb)) {
            const meta = freshJob.metadata || {};
            const silentAlarm = customDb.createAlarm({
              title: meta.title || `New ${freshJob.job_type} job`,
              description: meta.description || `Waiting in queue (${freshJob.subject_id})`,
              category: meta.category || (freshJob.target_role === "housekeeping" ? "housekeeping" : "order"),
              alarmType: meta.alarmType || (freshJob.job_type as any),
              urgency: "low",
              targetRoles: [freshJob.target_role],
              offeredToUserId: c.user.id,
              roomNumber: meta.roomNumber,
              tableNumber: meta.tableNumber,
              targetType: meta.targetType,
              orderId: meta.orderId,
              kotId: meta.kotId,
              itemsSummary: meta.itemsSummary,
              idempotencyKey: idempKey,
              decisionReason: "busy_silent_notification",
              jobStateAtTrigger: freshJob.status
            });
            silentAlarm.silent_only = true;
            emitAlarmEvent({
              type: "alarm_created",
              alarm: { ...mapAlarmRecordToDTO(silentAlarm), deliveryMode: "silent" },
              targetUserIds: [c.user.id],
              message: silentAlarm.title
            });
            sendTakenNoticePush([c.user.id], {
              alarmId: silentAlarm.id,
              jobId: freshJob.id,
              title: silentAlarm.title,
              body: silentAlarm.description,
              takenByName: "",
              collapseKey: `silent_${freshJob.id}`
            }).catch(() => {});
          }
        }

        if (offers.length > 0) {
          freshJob.status = "offered";
          freshJob.metadata = {
            ...(freshJob.metadata || {}),
            ringingNames
          };
          freshJob.updated_at = new Date(nowMs).toISOString();
          customDb.save();
          return { offered: true, offer: offers[0] };
        }
      }
    }

    const candidate = selectCandidate(freshJob, excluded, customDb, nowMs);

    if (candidate) {
      const offer = createOfferForCandidate(
        freshJob,
        candidate.userId,
        candidate.role,
        candidate.isPreferredOwner,
        customDb,
        nowMs
      );
      return { offered: Boolean(offer), offer: offer || undefined };
    }

    // Nobody could take it -> queue it with clear waitReason
    freshJob.status = "queued";
    freshJob.updated_at = new Date(nowMs).toISOString();

    const roleUsers = customDb.getUsers().filter(
      u => u.is_active !== false && getUserRoleName(u.id, customDb) === freshJob.target_role
    );
    const anyOnDuty = roleUsers.some(u => getOrInitStaffStatus(u.id, customDb).on_duty);
    const anyAvailable = roleUsers.some(u => {
      const st = getOrInitStaffStatus(u.id, customDb);
      return st.on_duty && st.status === "AVAILABLE";
    });
    if (!freshJob.metadata) freshJob.metadata = {};
    freshJob.metadata.waitReason = !anyOnDuty
      ? `Nobody on duty (${freshJob.target_role})`
      : !anyAvailable
        ? `All ${freshJob.target_role} staff busy or on break`
        : `All ${freshJob.target_role} staff at capacity or unreachable`;

    if (!anyOnDuty && freshJob.escalation_level < 1) {
      freshJob.escalation_level = 1;
      createManagerAlert(
        `No ${freshJob.target_role} on duty`,
        `Job ${freshJob.metadata?.title || freshJob.subject_id} is queued because no ${freshJob.target_role} is on duty.`,
        "high",
        true,
        customDb
      );
    }

    // Housekeeping PRIORITY job when all housekeepers busy: alert manager & offer to whoever finishes sooner
    if (
      freshJob.target_role === "housekeeping" &&
      (freshJob.priority === "priority" || freshJob.priority === "emergency") &&
      anyOnDuty &&
      !freshJob.metadata?.priorityEtaAlerted
    ) {
      freshJob.metadata = { ...(freshJob.metadata || {}), priorityEtaAlerted: true };
      const busyHks = roleUsers
        .filter(u => getOrInitStaffStatus(u.id, customDb).on_duty && !excluded.has(u.id))
        .map(u => {
          const active = customDb.data.jobAssignments!.find(a => a.user_id === u.id && a.status === "active");
          const elapsedMin = active ? Math.floor((nowMs - new Date(active.accepted_at).getTime()) / 60_000) : 0;
          const estRemainingMin = Math.max(1, 15 - elapsedMin);
          return { user: u, estRemainingMin };
        })
        .sort((a, b) => a.estRemainingMin - b.estRemainingMin);

      if (busyHks.length > 0) {
        const soonest = busyHks[0];
        createManagerAlert(
          `Priority Housekeeping Waiting · Room ${freshJob.metadata?.roomNumber || ""}`,
          `All housekeepers busy. ${soonest.user.full_name} finishes soonest (~${soonest.estRemainingMin} min).`,
          "high",
          false,
          customDb
        );
        freshJob.current_step += 1;
        createOfferForCandidate(freshJob, soonest.user.id, "housekeeping", false, customDb, nowMs);
      }
    }

    customDb.save();
    return { offered: false, queued: true };
  });
}

export async function enqueueAndDispatchJob(
  params: {
    jobType: RoutingJobType;
    targetRole: RoleName;
    subjectType: string;
    subjectId: string;
    weight: number;
    priority?: WorkQueuePriority;
    preferredUserId?: string | null;
    metadata?: Record<string, any>;
  },
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<WorkQueueRecord> {
  ensureCollections(customDb);
  // Idempotency guard: if an active job already exists for this exact subject & type, do not duplicate it
  const existingOpen = customDb.data.workQueue!.find(
    j =>
      j.job_type === params.jobType &&
      j.subject_type === params.subjectType &&
      j.subject_id === params.subjectId &&
      (j.status === "queued" || j.status === "offered" || j.status === "assigned")
  );
  if (existingOpen) {
    return existingOpen;
  }

  const priority: WorkQueuePriority = params.priority || "normal";
  const nowIso = new Date(nowMs).toISOString();

  const job: WorkQueueRecord = {
    id: "wq_" + crypto.randomUUID(),
    job_type: params.jobType,
    target_role: params.targetRole,
    subject_type: params.subjectType,
    subject_id: params.subjectId,
    weight: params.weight,
    priority,
    priority_rank: PRIORITY_RANK[priority],
    preferred_user_id: params.preferredUserId || null,
    status: "queued",
    escalation_level: 0,
    current_step: 1,
    metadata: params.metadata || {},
    created_at: nowIso,
    updated_at: nowIso
  };

  customDb.data.workQueue!.push(job);
  customDb.save();

  // Owner "Always notify me too" for non-owner jobs
  const settings = getRoutingSettings(customDb);
  if (settings.ownerAlwaysNotify && params.targetRole !== "owner") {
    const owners = customDb.getUsers().filter(u => getUserRoleName(u.id, customDb) === "owner");
    const ownerIds = owners.map(o => o.id);
    if (ownerIds.length > 0 && !isOwnerInQuietHours(settings, nowMs)) {
      emitAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: "info_" + job.id,
          title: `[Owner Copy] ${params.metadata?.title || params.jobType}`,
          description: params.metadata?.description || "",
          category: "front_desk",
          urgency: "low",
          targetRoles: ["owner"],
          status: "active",
          escalationLevel: 0,
          createdAt: nowIso
        },
        targetUserIds: ownerIds,
        message: `[Owner Copy] ${params.metadata?.title || params.jobType}`
      });
    }
  }

  await dispatchJobLocked(job.id, customDb, nowMs);
  return job;
}

export async function drainQueueForRole(
  role: RoleName,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<void> {
  ensureCollections(customDb);
  const queuedJobs = customDb.data.workQueue!
    .filter(j => j.target_role === role && j.status === "queued")
    .sort((a, b) => {
      if (b.priority_rank !== a.priority_rank) return b.priority_rank - a.priority_rank;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

  for (const job of queuedJobs) {
    await dispatchJobLocked(job.id, customDb, nowMs);
  }
}

export async function acceptOffer(
  offerId: string,
  userId: string,
  userName: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<{ success: boolean; assignment?: JobAssignmentRecord; job?: WorkQueueRecord; error?: string }> {
  ensureCollections(customDb);
  const offer = customDb.data.jobOffers!.find(o => o.id === offerId);
  if (!offer) {
    return { success: false, error: "Offer not found" };
  }

  const job = customDb.data.workQueue!.find(j => j.id === offer.job_id);
  if (!job) {
    return { success: false, error: "Job not found" };
  }

  return withRoleLock(job.target_role, () => {
    if (offer.status !== "offered") {
      const acceptedSibling = customDb.data.jobOffers!.find(o => o.job_id === job.id && o.status === "accepted");
      const takerName = offer.taken_by_name || (acceptedSibling ? customDb.findUserById(acceptedSibling.user_id)?.full_name : undefined);
      return { success: false, error: takerName ? `Already taken by ${takerName}` : "Already taken" };
    }
    if (offer.user_id !== userId) {
      return { success: false, error: "Offer belongs to another staff member" };
    }

    const nowIso = new Date(nowMs).toISOString();
    offer.status = "accepted";
    offer.responded_at = nowIso;
    offer.time_to_accept_ms = Math.max(0, nowMs - new Date(offer.offered_at).getTime());

    // Cancel any other open offers for the same job (e.g. ring_together / emergency) and send silent "Taken by <name>" notice
    const takenText = buildTakenNoticeText(job, userName);
    const otherUserIds: string[] = [];
    for (const other of customDb.data.jobOffers!) {
      if (other.job_id === job.id && other.id !== offer.id && other.status === "offered") {
        other.status = "cancelled";
        other.cancel_reason = "taken_by_other";
        other.taken_by_user_id = userId;
        other.taken_by_name = userName;
        other.taken_at = nowIso;
        other.responded_at = nowIso;
        otherUserIds.push(other.user_id);
        cancelOfferAlarm(other, `Claimed by ${userName}`, customDb);
      }
    }

    job.status = "assigned";
    job.metadata = {
      ...(job.metadata || {}),
      acceptedByName: userName,
      acceptedByUserId: userId,
      acceptedAt: nowIso
    };
    job.updated_at = nowIso;

    // Claim underlying alarm
    const alarm = customDb.findAlarmById(offer.alarm_id);
    if (alarm && alarm.status === "active") {
      customDb.claimAlarm(alarm.id, userId, userName);
      emitAlarmEvent({
        type: "alarm_silenced",
        alarm: mapAlarmRecordToDTO(alarm),
        targetUserIds: [userId, ...otherUserIds],
        message: `Accepted by ${userName}`
      });
      sendCancelAlarmPush(alarm.id, userName, [userId, ...otherUserIds]).catch(() => {});
    }

    // Sweep any other active alarms linked to this same KOT/job so nothing keeps ringing
    const kotIdForJob = job.job_type === "kitchen_ticket" ? (job.metadata?.kotId || job.subject_id) : undefined;
    for (const extraAlarm of customDb.getAlarms()) {
      if (
        extraAlarm.status === "active" &&
        extraAlarm.id !== offer.alarm_id &&
        ((kotIdForJob && extraAlarm.kot_id === kotIdForJob && extraAlarm.alarm_type === "order_for_kitchen") ||
          (extraAlarm.offer_id && customDb.data.jobOffers?.some(o => o.id === extraAlarm.offer_id && o.job_id === job.id)))
      ) {
        customDb.claimAlarm(extraAlarm.id, userId, userName);
        emitAlarmEvent({
          type: "alarm_silenced",
          alarm: mapAlarmRecordToDTO(extraAlarm),
          targetUserIds: [userId, ...otherUserIds],
          message: `Accepted by ${userName}`
        });
        sendCancelAlarmPush(extraAlarm.id, userName, [userId, ...otherUserIds]).catch(() => {});
      }
    }

    if (otherUserIds.length > 0) {
      const mgrOwnerIds = customDb
        .getUsers()
        .filter(u => u.is_active !== false && ["manager", "owner"].includes(getUserRoleName(u.id, customDb)))
        .map(u => u.id);
      emitAlarmEvent({
        type: "alarm_taken",
        alarm: {
          ...(alarm ? mapAlarmRecordToDTO(alarm) : ({ id: "taken_" + job.id, category: "order", urgency: "low", targetRoles: [job.target_role], status: "claimed", escalationLevel: 0, createdAt: nowIso } as any)),
          title: takenText.title,
          description: takenText.body,
          claimedBy: userId,
          claimedByName: userName,
          claimedAt: nowIso,
          deliveryMode: "silent"
        },
        targetUserIds: Array.from(new Set([...otherUserIds, ...mgrOwnerIds])),
        message: takenText.title
      });
      sendTakenNoticePush(otherUserIds, {
        alarmId: offer.alarm_id,
        jobId: job.id,
        title: takenText.title,
        body: takenText.body,
        takenByName: userName
      }).catch(() => {});
    }

    // For ready_for_pickup, transfer order ownership if another waiter accepted it
    if (job.job_type === "ready_for_pickup") {
      const order = customDb.findOrderById(job.subject_id) ||
        (job.metadata?.orderId ? customDb.findOrderById(job.metadata.orderId) : undefined);
      if (order) {
        const prevOwner = order.assigned_waiter_id;
        order.assigned_waiter_id = userId;
        order.assigned_waiter_name = userName;
        order.updated_at = nowIso;
        if (prevOwner && prevOwner !== userId && !otherUserIds.includes(prevOwner)) {
          sendTakenNoticePush([prevOwner], {
            alarmId: offer.alarm_id,
            jobId: job.id,
            title: takenText.title,
            body: takenText.body,
            takenByName: userName
          }).catch(() => {});
        }
      }
    }

    // Sync KOT status when accepting a kitchen_ticket offer from any UI (StatusBar or KDS)
    if (job.job_type === "kitchen_ticket") {
      const kot = customDb.findKotById(job.subject_id) ||
        (job.metadata?.kotId ? customDb.findKotById(job.metadata.kotId) : undefined) ||
        customDb.getKots().find(k => (k.order_id === job.subject_id || k.order_id === job.metadata?.orderId) && k.status === "new") ||
        customDb.getKots().find(k => k.order_id === job.subject_id || k.order_id === job.metadata?.orderId);
      if (kot && kot.status === "new") {
        customDb.acceptKot(kot.id, userId, userName);
      }
      emitAlarmEvent({
        type: "kitchen_updated",
        alarm: alarm ? mapAlarmRecordToDTO(alarm) : ({} as any),
        message: `Accepted by Chef ${userName}`
      });
    }

    const assignment: JobAssignmentRecord = {
      id: "asgn_" + crypto.randomUUID(),
      job_id: job.id,
      job_type: job.job_type,
      subject_type: job.subject_type,
      subject_id: job.subject_id,
      user_id: userId,
      weight: job.weight,
      status: "active",
      accepted_at: nowIso,
      finished_at: null,
      title: job.metadata?.title || job.job_type,
      room_number: job.metadata?.roomNumber || null,
      table_number: job.metadata?.tableNumber || null
    };
    customDb.data.jobAssignments!.push(assignment);

    const statusRec = getOrInitStaffStatus(userId, customDb);
    statusRec.last_assigned_at = nowIso;
    statusRec.last_heartbeat_at = nowIso;
    statusRec.updated_at = nowIso;
    recomputeStaffLoad(userId, customDb);

    // If ready_for_pickup ownership transferred from another waiter, notify the first waiter
    if (job.job_type === "ready_for_pickup" && job.preferred_user_id && job.preferred_user_id !== userId) {
      const order = customDb.findOrderById(job.subject_id);
      if (order) {
        order.assigned_waiter_id = userId;
        order.assigned_waiter_name = userName;
      }
      emitAlarmEvent({
        type: "alarm_silenced",
        alarm: alarm ? mapAlarmRecordToDTO(alarm) : ({} as any),
        targetUserIds: [job.preferred_user_id],
        message: `Pickup for ${job.metadata?.roomNumber ? "Room " + job.metadata.roomNumber : "Order"} transferred to ${userName}`
      });
    }

    logAudit(
      {
        userId,
        action: "routing:offer_accepted",
        entityType: "job_offer",
        entityId: offer.id,
        afterState: { jobId: job.id, assignmentId: assignment.id, userId },
        ipAddress: null
      },
      customDb
    );

    customDb.save();
    return { success: true, assignment, job };
  });
}

export async function rejectOffer(
  offerId: string,
  userId: string,
  reason: StaffRejectReason | string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<{ success: boolean; error?: string }> {
  ensureCollections(customDb);
  if (!reason || !String(reason).trim()) {
    return { success: false, error: "Reject reason is required" };
  }

  const offer = customDb.data.jobOffers!.find(o => o.id === offerId);
  if (!offer) return { success: false, error: "Offer not found" };
  const job = customDb.data.workQueue!.find(j => j.id === offer.job_id);
  if (!job) return { success: false, error: "Job not found" };

  let shouldRedispatch = false;
  await withRoleLock(job.target_role, () => {
    if (offer.status !== "offered") {
      return;
    }
    const nowIso = new Date(nowMs).toISOString();
    offer.status = "rejected";
    offer.reason = String(reason).trim();
    offer.responded_at = nowIso;

    cancelOfferAlarm(offer, `Rejected (${offer.reason})`, customDb);

    // Keep the job ringing for any other recipients who still hold an active offer on this job
    const stillOffered = customDb.data.jobOffers!.some(o => o.job_id === job.id && o.status === "offered");
    if (!stillOffered) {
      job.status = "queued";
      job.current_step += 1;
      job.updated_at = nowIso;
      shouldRedispatch = true;
    }

    logAudit(
      {
        userId,
        action: "routing:offer_rejected",
        entityType: "job_offer",
        entityId: offer.id,
        reason: offer.reason,
        afterState: { jobId: job.id, step: job.current_step },
        ipAddress: null
      },
      customDb
    );
    customDb.save();
  });

  if (shouldRedispatch) {
    await dispatchJobLocked(job.id, customDb, nowMs);
    if (job.job_type === "kitchen_ticket") {
      emitAlarmEvent({
        type: "kitchen_updated",
        alarm: ({ id: "kds_" + job.id } as any),
        message: "Offer rejected and re-dispatched"
      });
    }
  }
  return { success: true };
}

export async function finishAssignment(
  assignmentId: string,
  actorId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<{ success: boolean; assignment?: JobAssignmentRecord; error?: string }> {
  ensureCollections(customDb);
  const assignment = customDb.data.jobAssignments!.find(a => a.id === assignmentId);
  if (!assignment) return { success: false, error: "Assignment not found" };

  const role = getUserRoleName(assignment.user_id, customDb);
  await withRoleLock(role, () => {
    if (assignment.status !== "active") return;
    const nowIso = new Date(nowMs).toISOString();
    assignment.status = "finished";
    assignment.finished_at = nowIso;

    const job = customDb.data.workQueue!.find(j => j.id === assignment.job_id);
    if (job && job.status !== "completed") {
      job.status = "completed";
      job.updated_at = nowIso;
    }

    const st = getOrInitStaffStatus(assignment.user_id, customDb);
    st.last_job_finished_at = nowIso;
    recomputeStaffLoad(assignment.user_id, customDb);

    logAudit(
      {
        userId: actorId,
        action: "routing:job_finished",
        entityType: "job_assignment",
        entityId: assignment.id,
        afterState: { userId: assignment.user_id, jobId: assignment.job_id },
        ipAddress: null
      },
      customDb
    );
    customDb.save();
  });

  await drainQueueForRole(role, customDb, nowMs);
  return { success: true, assignment };
}

export async function finishAssignmentsBySubject(
  subjectType: string,
  subjectId: string,
  actorId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<void> {
  ensureCollections(customDb);
  const matching = customDb.data.jobAssignments!.filter(
    a => a.subject_type === subjectType && a.subject_id === subjectId && a.status === "active"
  );
  for (const a of matching) {
    await finishAssignment(a.id, actorId, customDb, nowMs);
  }
  // Also close any still-offered / queued jobs for this subject (e.g. task completed directly from task list)
  const openJobs = customDb.data.workQueue!.filter(
    j =>
      (j.status === "queued" || j.status === "offered") &&
      ((j.subject_type === subjectType && j.subject_id === subjectId) ||
        (subjectType === "order" && j.metadata?.orderId === subjectId))
  );
  if (openJobs.length > 0) {
    const nowIso = new Date(nowMs).toISOString();
    const affectedRoles = new Set<RoleName>();
    for (const job of openJobs) {
      job.status = "completed";
      job.updated_at = nowIso;
      affectedRoles.add(job.target_role as RoleName);
      for (const off of customDb.data.jobOffers!.filter(o => o.job_id === job.id && o.status === "offered")) {
        off.status = "cancelled";
        off.reason = "Completed directly";
        off.responded_at = nowIso;
        recomputeStaffLoad(off.user_id, customDb);
        const alarm = customDb.findAlarmById(off.alarm_id);
        if (alarm && alarm.status === "active") {
          customDb.claimAlarm(alarm.id, actorId, "Staff");
          emitAlarmEvent({ type: "alarm_silenced", alarm: mapAlarmRecordToDTO(alarm), targetUserIds: [off.user_id], message: "Task completed" });
          sendCancelAlarmPush(alarm.id, "Task completed", [off.user_id]).catch(() => {});
        }
      }
    }
    customDb.save();
    for (const r of affectedRoles) {
      await drainQueueForRole(r, customDb, nowMs);
    }
  }
}

export async function settleOrderRoutingAndAlarms(
  orderId: string,
  stage: "pickup" | "delivered",
  actorId: string,
  actorName: string,
  customDb: LocalJsonDb = db
): Promise<void> {
  ensureCollections(customDb);
  const targetJobTypes = stage === "pickup" ? new Set(["ready_for_pickup", "guest_order_waiter"]) : null;

  const matchingOffers = (customDb.data.jobOffers || []).filter(o => {
    if (o.status !== "offered" || o.user_id !== actorId) return false;
    const job = customDb.data.workQueue?.find(j => j.id === o.job_id);
    if (!job) return false;
    const matchesOrder = job.subject_id === orderId || job.metadata?.orderId === orderId;
    if (!matchesOrder) return false;
    return targetJobTypes ? targetJobTypes.has(job.job_type) : true;
  });

  for (const off of matchingOffers) {
    await acceptOffer(off.id, actorId, actorName, customDb);
  }

  if (stage === "delivered") {
    await finishAssignmentsBySubject("order", orderId, actorId, customDb);
  }

  const remainingAlarms = customDb.getAlarms().filter(a => {
    if (a.status !== "active" || a.order_id !== orderId) return false;
    if (stage === "pickup") {
      return a.alarm_type === "ready_for_pickup" || a.alarm_type === "order_for_waiter";
    }
    return true;
  });

  for (const alarm of remainingAlarms) {
    const claimed = customDb.claimAlarm(alarm.id, actorId, actorName);
    if (claimed.success && claimed.alarm) {
      emitAlarmEvent({
        type: "alarm_silenced",
        alarm: mapAlarmRecordToDTO(claimed.alarm),
        message: stage === "pickup" ? `Picked up by ${actorName}` : `Delivered by ${actorName}`
      });
      sendCancelAlarmPush(alarm.id, actorName).catch(() => {});
    }
  }

  if (actorId && actorId !== "system") {
    recomputeStaffLoad(actorId, customDb);
    customDb.save();
  }
}

export async function cancelJobBySubject(
  subjectType: string,
  subjectId: string,
  reason: string,
  actorId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<void> {
  ensureCollections(customDb);
  const jobs = customDb.data.workQueue!.filter(
    j => j.subject_type === subjectType && j.subject_id === subjectId && ["queued", "offered", "assigned"].includes(j.status)
  );
  const nowIso = new Date(nowMs).toISOString();

  for (const job of jobs) {
    job.status = "cancelled";
    job.updated_at = nowIso;

    const offers = customDb.data.jobOffers!.filter(o => o.job_id === job.id && o.status === "offered");
    for (const off of offers) {
      off.status = "cancelled";
      off.reason = reason;
      off.responded_at = nowIso;
      cancelOfferAlarm(off, reason, customDb);
    }
  }

  await finishAssignmentsBySubject(subjectType, subjectId, actorId, customDb, nowMs);
  customDb.save();
}

export async function setStaffShiftStatus(
  userId: string,
  onDuty: boolean,
  setBy: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<StaffStatusRecord> {
  ensureCollections(customDb);
  const role = getUserRoleName(userId, customDb);
  customDb.toggleStaffShift(userId, onDuty, setBy === userId ? "self" : "manager");

  const nowIso = new Date(nowMs).toISOString();
  const st = getOrInitStaffStatus(userId, customDb);
  st.on_duty = onDuty;
  st.since = nowIso;
  st.set_by = setBy;
  st.updated_at = nowIso;

  if (onDuty) {
    st.status = "AVAILABLE";
    st.manual_flag = false;
    st.break_expires_at = null;
    recomputeStaffLoad(userId, customDb);
    logAudit(
      {
        userId: setBy,
        action: "routing:shift_started",
        entityType: "staff_status",
        entityId: userId,
        afterState: { onDuty: true, status: st.status },
        ipAddress: null
      },
      customDb
    );
    customDb.save();
    if (role === "cook") {
      reconcileKitchenState(customDb, nowMs);
    }
    await drainQueueForRole(role, customDb, nowMs);
  } else {
    st.status = "OFF_DUTY";
    st.manual_flag = false;
    st.break_expires_at = null;

    // Cancel any open offers to this user & re-dispatch immediately
    const openOffers = customDb.data.jobOffers!.filter(o => o.user_id === userId && o.status === "offered");
    const jobsToRedispatch: string[] = [];
    for (const off of openOffers) {
      off.status = "cancelled";
      off.reason = "staff_off_duty";
      off.responded_at = nowIso;
      cancelOfferAlarm(off, "Staff ended shift", customDb);
      const job = customDb.data.workQueue!.find(j => j.id === off.job_id);
      if (job && job.status === "offered") {
        job.status = "queued";
        job.current_step += 1;
        jobsToRedispatch.push(job.id);
      }
    }

    // Re-dispatch open assignments held by this user and alert Manager
    const openAssignments = customDb.data.jobAssignments!.filter(
      a => a.user_id === userId && a.status === "active"
    );
    if (openAssignments.length > 0) {
      const user = customDb.findUserById(userId);
      createManagerAlert(
        `${user?.full_name || "Staff"} ended shift with ${openAssignments.length} open job(s)`,
        `Open jobs are being re-dispatched automatically.`,
        "high",
        false,
        customDb,
        nowMs
      );
      for (const a of openAssignments) {
        a.status = "released";
        a.finished_at = nowIso;
        a.reassigned_reason = "staff_ended_shift";
        if (a.job_type === "kitchen_ticket") {
          const kot = customDb.findKotById(a.subject_id) || customDb.getKots().find(k => k.order_id === a.subject_id);
          if (kot && kot.status === "preparing") {
            kot.status = "new";
            kot.accepted_by = null;
            kot.accepted_by_name = null;
            kot.accepted_at = null;
            kot.updated_at = nowIso;
          }
        }
        const job = customDb.data.workQueue!.find(j => j.id === a.job_id);
        if (job) {
          job.status = "queued";
          job.current_step += 1;
          jobsToRedispatch.push(job.id);
        }
      }
    }

    recomputeStaffLoad(userId, customDb);
    logAudit(
      {
        userId: setBy,
        action: "routing:shift_ended",
        entityType: "staff_status",
        entityId: userId,
        afterState: { onDuty: false, redispatchedJobs: jobsToRedispatch.length },
        ipAddress: null
      },
      customDb
    );
    customDb.save();

    for (const jid of jobsToRedispatch) {
      await dispatchJobLocked(jid, customDb, nowMs);
    }
  }

  return st;
}

export async function setStaffAvailabilityStatus(
  userId: string,
  status: StaffAvailabilityStatus,
  manual: boolean,
  setBy: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<StaffStatusRecord> {
  ensureCollections(customDb);
  if (status === "OFF_DUTY") {
    return setStaffShiftStatus(userId, false, setBy, customDb, nowMs);
  }

  const role = getUserRoleName(userId, customDb);
  const settings = getRoutingSettings(customDb);
  const nowIso = new Date(nowMs).toISOString();
  const st = getOrInitStaffStatus(userId, customDb);

  if (!st.on_duty) {
    st.on_duty = true;
    customDb.toggleStaffShift(userId, true, setBy === userId ? "self" : "manager");
  }

  st.status = status;
  st.manual_flag = manual && (status === "BUSY" || status === "ON_BREAK");
  st.since = nowIso;
  st.set_by = setBy;
  st.updated_at = nowIso;
  st.break_expires_at =
    status === "ON_BREAK"
      ? new Date(nowMs + settings.breakAutoReleaseMinutes * 60_000).toISOString()
      : null;

  logAudit(
    {
      userId: setBy,
      action: "routing:status_changed",
      entityType: "staff_status",
      entityId: userId,
      afterState: { status, manual: st.manual_flag, setBy },
      ipAddress: null
    },
    customDb
  );

  // If BUSY or ON_BREAK, cancel any currently offered jobs so they immediately route to someone else
  const jobsToRedispatch: string[] = [];
  if (status === "BUSY" || status === "ON_BREAK") {
    const openOffers = customDb.data.jobOffers!.filter(o => o.user_id === userId && o.status === "offered");
    for (const off of openOffers) {
      off.status = "cancelled";
      off.reason = `staff_${status.toLowerCase()}`;
      off.responded_at = nowIso;
      cancelOfferAlarm(off, `Staff marked ${status}`, customDb);
      const job = customDb.data.workQueue!.find(j => j.id === off.job_id);
      if (job && job.status === "offered") {
        job.status = "queued";
        job.current_step += 1;
        jobsToRedispatch.push(job.id);
      }
    }
  }

  customDb.save();

  for (const jid of jobsToRedispatch) {
    await dispatchJobLocked(jid, customDb, nowMs);
  }

  if (status === "AVAILABLE") {
    recomputeStaffLoad(userId, customDb);
    customDb.save();
    if (role === "cook") {
      reconcileKitchenState(customDb, nowMs);
    }
    await drainQueueForRole(role, customDb, nowMs);
  }

  return st;
}

export async function reassignAssignment(
  assignmentId: string,
  targetUserId: string,
  reason: string,
  actorId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<{ success: boolean; assignment?: JobAssignmentRecord; error?: string }> {
  ensureCollections(customDb);
  if (!reason || !reason.trim()) {
    return { success: false, error: "Reassignment reason is required" };
  }
  const existing = customDb.data.jobAssignments!.find(a => a.id === assignmentId && a.status === "active");
  if (!existing) return { success: false, error: "Active assignment not found" };
  const targetUser = customDb.findUserById(targetUserId);
  if (!targetUser) return { success: false, error: "Target user not found" };

  const nowIso = new Date(nowMs).toISOString();
  const prevUserId = existing.user_id;
  existing.status = "reassigned";
  existing.finished_at = nowIso;
  existing.reassigned_reason = reason.trim();

  const nextAssignment: JobAssignmentRecord = {
    id: "asgn_" + crypto.randomUUID(),
    job_id: existing.job_id,
    job_type: existing.job_type,
    subject_type: existing.subject_type,
    subject_id: existing.subject_id,
    user_id: targetUserId,
    weight: existing.weight,
    status: "active",
    accepted_at: nowIso,
    finished_at: null,
    title: existing.title,
    room_number: existing.room_number,
    table_number: existing.table_number
  };
  customDb.data.jobAssignments!.push(nextAssignment);

  if (existing.job_type === "kitchen_ticket") {
    const kot = customDb.findKotById(existing.subject_id) || customDb.getKots().find(k => k.order_id === existing.subject_id);
    if (kot) {
      kot.accepted_by = targetUserId;
      kot.accepted_by_name = targetUser.full_name;
      if (kot.status === "new") {
        kot.status = "preparing";
        kot.accepted_at = nowIso;
      }
      kot.updated_at = nowIso;
    }
    emitAlarmEvent({
      type: "kitchen_updated",
      alarm: ({ id: "reassign_" + existing.id } as any),
      message: `Ticket reassigned to ${targetUser.full_name}`
    });
  }

  recomputeStaffLoad(prevUserId, customDb);
  recomputeStaffLoad(targetUserId, customDb);

  logAudit(
    {
      userId: actorId,
      action: "routing:assignment_reassigned",
      entityType: "job_assignment",
      entityId: assignmentId,
      beforeState: { userId: prevUserId },
      afterState: { userId: targetUserId, newAssignmentId: nextAssignment.id },
      reason: reason.trim(),
      ipAddress: null
    },
    customDb
  );

  customDb.save();
  await drainQueueForRole(getUserRoleName(prevUserId, customDb), customDb, nowMs);
  return { success: true, assignment: nextAssignment };
}

export async function releaseAssignmentToQueue(
  assignmentId: string,
  reason: string,
  actorId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<{ success: boolean; error?: string }> {
  ensureCollections(customDb);
  const existing = customDb.data.jobAssignments!.find(a => a.id === assignmentId && a.status === "active");
  if (!existing) return { success: false, error: "Active assignment not found" };

  const nowIso = new Date(nowMs).toISOString();
  const prevUserId = existing.user_id;
  existing.status = "released";
  existing.finished_at = nowIso;
  existing.reassigned_reason = reason || "released_by_manager";

  const job = customDb.data.workQueue!.find(j => j.id === existing.job_id);
  if (job) {
    job.status = "queued";
    job.current_step += 1;
    job.updated_at = nowIso;
  }

  if (existing.job_type === "kitchen_ticket") {
    const kot = customDb.findKotById(existing.subject_id) || customDb.getKots().find(k => k.order_id === existing.subject_id);
    if (kot && kot.status === "preparing") {
      kot.status = "new";
      kot.accepted_by = null;
      kot.accepted_by_name = null;
      kot.accepted_at = null;
      kot.updated_at = nowIso;
    }
    emitAlarmEvent({
      type: "kitchen_updated",
      alarm: ({ id: "release_" + existing.id } as any),
      message: "Ticket released back to queue"
    });
  }

  recomputeStaffLoad(prevUserId, customDb);

  logAudit(
    {
      userId: actorId,
      action: "routing:assignment_released",
      entityType: "job_assignment",
      entityId: assignmentId,
      beforeState: { userId: prevUserId },
      afterState: { jobId: existing.job_id, status: "queued" },
      reason: reason || "Released to queue",
      ipAddress: null
    },
    customDb
  );

  customDb.save();
  if (job) {
    await dispatchJobLocked(job.id, customDb, nowMs);
  }
  return { success: true };
}

/**
 * Periodic sweeper & fake-timer-friendly tick:
 * - Expires timed-out offers and immediately offers to next candidate
 * - Escalates waiting queued jobs (60s manager, 180s owner, voice-call fallback, ring-all if enabled)
 * - Auto-releases expired manual Breaks with reminder
 * - Detects newly unreachable staff holding open jobs and re-dispatches them
 */
export async function tickDispatcher(
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<void> {
  ensureCollections(customDb);
  const settings = getRoutingSettings(customDb);
  const nowIso = new Date(nowMs).toISOString();
  let mutated = false;

  // 1. Expire timed-out offers
  const expiredOffers = customDb.data.jobOffers!.filter(
    o => o.status === "offered" && new Date(o.expires_at).getTime() <= nowMs
  );
  const jobsToRedispatch = new Set<string>();

  for (const off of expiredOffers) {
    mutated = true;
    off.status = "expired";
    off.responded_at = nowIso;
    cancelOfferAlarm(off, "Offer timed out", customDb);

    const job = customDb.data.workQueue!.find(j => j.id === off.job_id);
    if (job && job.status === "offered") {
      job.status = "queued";
      job.current_step += 1;
      job.updated_at = nowIso;
      jobsToRedispatch.add(job.id);
    }

    logAudit(
      {
        userId: off.user_id,
        action: "routing:offer_expired",
        entityType: "job_offer",
        entityId: off.id,
        afterState: { jobId: off.job_id },
        ipAddress: null
      },
      customDb
    );
  }

  // 1b. Release staggered ring-together offers once staggerHoldUntilMs expires
  for (const job of customDb.data.workQueue!) {
    if (
      job.status === "offered" &&
      job.metadata?.staggerHoldUntilMs &&
      !job.metadata?.staggerReleased &&
      Number(job.metadata.staggerHoldUntilMs) <= nowMs
    ) {
      job.metadata.staggerReleased = true;
      job.current_step += 1;
      job.updated_at = nowIso;
      jobsToRedispatch.add(job.id);
      mutated = true;
    }
  }

  // 2. Auto-release expired manual Breaks
  for (const st of customDb.data.staffStatuses!) {
    if (st.status === "ON_BREAK" && st.break_expires_at && new Date(st.break_expires_at).getTime() <= nowMs) {
      mutated = true;
      st.status = "AVAILABLE";
      st.manual_flag = false;
      st.break_expires_at = null;
      st.since = nowIso;
      st.set_by = "system:break_auto_release";
      st.updated_at = nowIso;

      const alarm = customDb.createAlarm({
        title: "Break Ended — You are now Available",
        description: "Your scheduled break has ended and you are back on the routing rotation.",
        category: "front_desk",
        urgency: "low",
        targetRoles: [getUserRoleName(st.user_id, customDb)],
        offeredToUserId: st.user_id
      });
      emitAlarmEvent({
        type: "alarm_created",
        alarm: mapAlarmRecordToDTO(alarm),
        targetUserIds: [st.user_id],
        message: alarm.title
      });

      const role = getUserRoleName(st.user_id, customDb);
      await drainQueueForRole(role, customDb, nowMs);
    }
  }

  // 3. Detect genuinely offline staff (heartbeat stale, NOT merely android_ready=false) holding active non-cooking jobs
  const staleMs = settings.heartbeatStaleMinutes * 60 * 1000;
  for (const st of customDb.data.staffStatuses!) {
    const hasActivePushDevice = getAllDevices().some(
      d => d.userId === st.user_id && d.approved !== false && Boolean(d.fcmToken)
    );
    const hbMs = st.last_heartbeat_at ? new Date(st.last_heartbeat_at).getTime() : NaN;
    const isHeartbeatTrulyStale = !hasActivePushDevice && !isNaN(hbMs) && nowMs - hbMs > staleMs;

    if (st.on_duty && isHeartbeatTrulyStale) {
      const openAssignments = customDb.data.jobAssignments!.filter(
        a =>
          a.user_id === st.user_id &&
          a.status === "active" &&
          a.job_type !== "kitchen_ticket" &&
          nowMs - new Date(a.accepted_at).getTime() > staleMs
      );
      if (openAssignments.length > 0) {
        mutated = true;
        const user = customDb.findUserById(st.user_id);
        createManagerAlert(
          `${user?.full_name || "Staff"} is unreachable with ${openAssignments.length} open job(s)`,
          `Heartbeat stale. Re-dispatching open jobs.`,
          "high",
          false,
          customDb
        );
        for (const a of openAssignments) {
          a.status = "released";
          a.finished_at = nowIso;
          a.reassigned_reason = "staff_unreachable";
          const job = customDb.data.workQueue!.find(j => j.id === a.job_id);
          if (job) {
            job.status = "queued";
            job.current_step += 1;
            jobsToRedispatch.add(job.id);
          }
        }
        recomputeStaffLoad(st.user_id, customDb);
      }
    }
  }

  if (mutated) {
    customDb.save();
    mutated = false;
  }

  for (const jid of jobsToRedispatch) {
    mutated = true;
    await dispatchJobLocked(jid, customDb, nowMs);
  }

  // 4. Escalate queued jobs
  for (const job of customDb.data.workQueue!) {
    if (job.status !== "queued" && job.status !== "offered") continue;
    const ageSec = (nowMs - new Date(job.created_at).getTime()) / 1000;

    if (job.status === "queued") {
      // Never re-ring if someone already accepted this job
      const alreadyAccepted = customDb.data.jobOffers!.some(
        o => o.job_id === job.id && o.status === "accepted"
      );
      if (alreadyAccepted) continue;

      // Ring all on-duty people together if enabled and threshold passed — but NEVER re-ring anyone who already rejected/expired once
      if (settings.ringAllIfAllBusyEnabled && ageSec >= settings.ringAllAfterSec && !job.ring_all_triggered) {
        job.ring_all_triggered = true;
        mutated = true;
        const excludedForJob = getRejectedOrExpiredUserIdsForJob(job.id, customDb);
        const onDutyIds = customDb.getUsers()
          .filter(u => u.is_active !== false && getUserRoleName(u.id, customDb) === job.target_role && !excludedForJob.has(u.id))
          .filter(u => {
            const st = getOrInitStaffStatus(u.id, customDb);
            return st.on_duty && !isStaffUnreachable(st, customDb, nowMs);
          })
          .map(u => u.id);

        if (onDutyIds.length > 0) {
          const alarm = customDb.createAlarm({
            title: `[ALL BUSY RING-ALL] ${job.metadata?.title || job.job_type}`,
            description: job.metadata?.description || "All staff busy; first to accept wins.",
            category: "order",
            urgency: "high",
            targetRoles: [job.target_role],
            roomNumber: job.metadata?.roomNumber
          });
          for (const uid of onDutyIds) {
            customDb.data.jobOffers!.push({
              id: "off_" + crypto.randomUUID(),
              job_id: job.id,
              step: job.current_step,
              user_id: uid,
              alarm_id: alarm.id,
              status: "offered",
              offered_at: nowIso,
              expires_at: new Date(nowMs + 60_000).toISOString()
            });
          }
          emitAlarmEvent({
            type: "alarm_created",
            alarm: mapAlarmRecordToDTO(alarm),
            targetUserIds: onDutyIds,
            message: alarm.title
          });
          sendAlarmPushToUsers(onDutyIds, {
            id: alarm.id,
            category: alarm.category,
            roomNumber: alarm.room_number || undefined,
            summary: alarm.title
          }).catch(() => {});
        }
      }

      if (ageSec >= settings.queueAlertManagerSec && job.escalation_level < 1) {
        job.escalation_level = 1;
        mutated = true;
        createManagerAlert(
          `Waiting for a free ${job.target_role}: ${job.metadata?.title || job.subject_id}`,
          `Job has been waiting ${Math.round(ageSec)}s in queue.`,
          job.job_type === "ready_for_pickup" ? "high" : "medium",
          false,
          customDb,
          nowMs,
          `${job.id}:mgr_alert`
        );
        logAudit(
          {
            userId: null,
            action: "routing:queue_alert_manager",
            entityType: "work_queue",
            entityId: job.id,
            afterState: { ageSec: Math.round(ageSec), escalationLevel: 1 },
            ipAddress: null
          },
          customDb
        );
      }

      if (ageSec >= settings.queueEscalateOwnerSec && job.escalation_level < 2) {
        job.escalation_level = 2;
        mutated = true;
        createManagerAlert(
          `ESCALATED (${Math.round(ageSec)}s): Waiting for ${job.target_role}`,
          `${job.metadata?.title || job.subject_id} has waited 3+ minutes.`,
          "critical",
          true,
          customDb,
          nowMs,
          `${job.id}:owner_esc`
        );
        logAudit(
          {
            userId: null,
            action: "routing:queue_escalated_owner",
            entityType: "work_queue",
            entityId: job.id,
            afterState: { ageSec: Math.round(ageSec), escalationLevel: 2 },
            ipAddress: null
          },
          customDb
        );
      }
    }

    // Voice-call fallback at 3 minutes for manager/owner jobs
    if (
      (job.target_role === "manager" || job.target_role === "owner") &&
      ageSec >= settings.voiceCallFallbackSec &&
      !job.voice_fallback_triggered
    ) {
      job.voice_fallback_triggered = true;
      job.escalation_level = 3;
      mutated = true;
      createManagerAlert(
        `VOICE-CALL FALLBACK TRIGGERED: ${job.metadata?.title || job.subject_id}`,
        `No Manager or Owner responded within ${settings.voiceCallFallbackSec}s. Initiating voice call fallback.`,
        "critical",
        true,
        customDb,
        nowMs,
        `${job.id}:voice_fb`
      );
      logAudit(
        {
          userId: null,
          action: "routing:voice_call_fallback",
          entityType: "work_queue",
          entityId: job.id,
          afterState: { ageSec: Math.round(ageSec) },
          ipAddress: null
        },
        customDb
      );
    }
  }

  // 5. Enforce Max Ring Duration (120s critical -> silent persistent + escalate) & Seen Snooze re-reminders
  const maxCriticalRingMs = (settings.alarmRules?.maxCriticalRingSec ?? 120) * 1000;
  for (const alarm of customDb.getAlarms()) {
    if (alarm.status !== "active" || alarm.is_test) continue;

    // Max ring duration check
    const alarmAgeMs = nowMs - new Date(alarm.created_at).getTime();
    if (alarm.urgency === "critical" && alarmAgeMs >= maxCriticalRingMs && !(alarm as any).max_ring_silenced) {
      (alarm as any).max_ring_silenced = true;
      alarm.updated_at = nowIso;
      mutated = true;
      const targets = alarm.offered_to_user_id ? [alarm.offered_to_user_id] : undefined;
      emitAlarmEvent({
        type: "alarm_silenced",
        alarm: mapAlarmRecordToDTO(alarm),
        targetUserIds: targets,
        message: "Max ring duration reached; switched to silent persistent alert"
      });
      sendCancelAlarmPush(alarm.id, "Max ring duration reached", targets).catch(() => {});
    }

    // Seen snooze reminder check
    if (alarm.snooze_until && new Date(alarm.snooze_until).getTime() <= nowMs && !(alarm as any).seen_reminded) {
      (alarm as any).seen_reminded = true;
      (alarm as any).seen_reminded_at = nowIso;
      alarm.snooze_until = null;
      alarm.snooze_until_by_user = {};
      alarm.updated_at = nowIso;
      mutated = true;
      const targets = alarm.offered_to_user_id
        ? [alarm.offered_to_user_id]
        : customDb.getUsers()
            .filter(u => u.is_active !== false && alarm.target_roles.includes(getUserRoleName(u.id, customDb)))
            .map(u => u.id);
      const allowed = targets.filter(uid =>
        shouldRingAlarmForUser(alarm, uid, customDb, nowMs, { isDevicePlayback: false }).allow
      );
      if (allowed.length > 0) {
        emitAlarmEvent({
          type: "alarm_created",
          alarm: mapAlarmRecordToDTO(alarm),
          targetUserIds: allowed,
          message: `Reminder: ${alarm.title}`
        });
        sendAlarmPushToUsers(allowed, {
          id: alarm.id,
          category: alarm.category,
          roomNumber: alarm.room_number || undefined,
          guestName: alarm.placed_by || undefined,
          summary: `Reminder: ${alarm.items_summary || alarm.title}`,
          payment: "Reminder",
          verification: "verified",
          ttl: 120,
          collapseKey: `alarm_${alarm.id}_remind`
        }).catch(() => {});
      }
    }
  }

  // 6. Periodic kitchen reconciliation (every 60 seconds)
  if (Math.abs(nowMs - lastReconcileAtMs) >= 60_000) {
    lastReconcileAtMs = nowMs;
    reconcileKitchenState(customDb, nowMs);
  }

  if (mutated) {
    customDb.save();
  }
}

export async function recoverDispatcherOnStartup(customDb: LocalJsonDb = db, nowMs: number = Date.now()): Promise<void> {
  ensureCollections(customDb);
  // First mark any already-active offers in our idempotency set so we never double-offer after restart
  for (const off of customDb.data.jobOffers!) {
    if (off.status === "offered") {
      routingDispatcher.markStepDispatched(off.job_id, off.step);
    }
  }
  await tickDispatcher(customDb, nowMs);
  for (const role of ["waiter", "cook", "housekeeping", "manager"] as RoleName[]) {
    await drainQueueForRole(role, customDb, nowMs);
  }
}

export async function resolveQueuedJob(
  jobId: string,
  reason: string,
  actorId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): Promise<{ success: boolean; error?: string }> {
  ensureCollections(customDb);
  const job = customDb.data.workQueue!.find(j => j.id === jobId);
  if (!job) return { success: false, error: "Queued job not found" };
  if (job.status === "completed" || job.status === "cancelled") {
    return { success: true };
  }

  const nowIso = new Date(nowMs).toISOString();
  job.status = "cancelled";
  job.updated_at = nowIso;
  job.metadata = { ...(job.metadata || {}), resolvedBy: actorId, resolveReason: reason };

  const offers = customDb.data.jobOffers!.filter(o => o.job_id === job.id && o.status === "offered");
  for (const off of offers) {
    off.status = "cancelled";
    off.reason = reason;
    off.responded_at = nowIso;
    recomputeStaffLoad(off.user_id, customDb);
    const alarm = customDb.findAlarmById(off.alarm_id);
    if (alarm && alarm.status === "active") {
      customDb.claimAlarm(alarm.id, actorId, "Manager");
      emitAlarmEvent({ type: "alarm_silenced", alarm: mapAlarmRecordToDTO(alarm), message: reason });
    }
  }

  logAudit(
    {
      userId: actorId,
      action: "routing:queue_job_resolved",
      entityType: "work_queue",
      entityId: job.id,
      reason,
      afterState: { status: job.status, jobType: job.job_type },
      ipAddress: null
    },
    customDb
  );
  customDb.save();
  return { success: true };
}

const GENERIC_PLACEHOLDER_NAMES = new Set(["hotel owner", "hotel manager", "lead cook", "second cook"]);

export function getTeamBoard(customDb: LocalJsonDb = db, nowMs: number = Date.now()): TeamBoardResponseDTO {
  ensureCollections(customDb);
  const settings = getRoutingSettings(customDb);
  const allActiveUsers = customDb.getUsers().filter(u => u.is_active !== false);
  const hasRealNamedStaff = allActiveUsers.some(u => !GENERIC_PLACEHOLDER_NAMES.has((u.full_name || "").trim().toLowerCase()));
  const users = hasRealNamedStaff
    ? allActiveUsers.filter(u => !GENERIC_PLACEHOLDER_NAMES.has((u.full_name || "").trim().toLowerCase()))
    : allActiveUsers;
  const userMap = new Map(users.map(u => [u.id, u.full_name]));
  const todayStart = new Date(nowMs);
  todayStart.setUTCHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();

  const members: TeamBoardMemberDTO[] = users.map(u => {
    const role = getUserRoleName(u.id, customDb);
    const st = getOrInitStaffStatus(u.id, customDb);
    const loadRec = recomputeStaffLoad(u.id, customDb);
    const unreachable = isStaffUnreachable(st, customDb, nowMs);

    const activeJobs: JobAssignmentDTO[] = customDb.data.jobAssignments!
      .filter(a => a.user_id === u.id && a.status === "active")
      .map(a => ({
        id: a.id,
        jobId: a.job_id,
        jobType: a.job_type as RoutingJobType,
        subjectType: a.subject_type,
        subjectId: a.subject_id,
        userId: a.user_id,
        userName: u.full_name,
        weight: a.weight,
        status: a.status,
        acceptedAt: a.accepted_at,
        finishedAt: a.finished_at,
        title: a.title || a.job_type,
        roomNumber: a.room_number || undefined,
        tableNumber: a.table_number || undefined
      }));

    const finishedToday = customDb.data.jobAssignments!.filter(
      a => a.user_id === u.id && a.status === "finished" && a.finished_at && new Date(a.finished_at).getTime() >= todayMs
    );

    const acceptedOffersToday = customDb.data.jobOffers!.filter(
      o => o.user_id === u.id && o.status === "accepted" && o.responded_at && new Date(o.offered_at).getTime() >= todayMs
    );
    const avgAcceptSeconds =
      acceptedOffersToday.length > 0
        ? Math.round(
            acceptedOffersToday.reduce(
              (sum, o) => sum + Math.max(0, (new Date(o.responded_at!).getTime() - new Date(o.offered_at).getTime()) / 1000),
              0
            ) / acceptedOffersToday.length
          )
        : null;

    const rejectsToday = customDb.data.jobOffers!.filter(
      o => o.user_id === u.id && o.status === "rejected" && new Date(o.offered_at).getTime() >= todayMs
    ).length;

    return {
      userId: u.id,
      fullName: u.full_name,
      role,
      status: st.status,
      onDuty: st.on_duty,
      manualFlag: st.manual_flag,
      since: st.since,
      setBy: st.set_by,
      setByName: userMap.get(st.set_by) || st.set_by,
      breakExpiresAt: st.break_expires_at,
      unreachable,
      androidReady: st.android_ready,
      readinessIssues: st.readiness_issues || [],
      lastHeartbeatAt: st.last_heartbeat_at,
      currentLoad: loadRec.current_load,
      capacity: loadRec.capacity,
      isCarryingOrder: loadRec.is_carrying_order,
      activeJobs,
      jobsDoneToday: finishedToday.length,
      avgAcceptSeconds,
      rejectsToday,
      repeatedRejectsWarning: rejectsToday >= 3
    };
  });

  const queue: WorkQueueItemDTO[] = customDb.data.workQueue!
    .filter(q => q.status === "queued" || q.status === "offered")
    .sort((a, b) => b.priority_rank - a.priority_rank || new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map(q => ({
      id: q.id,
      jobType: q.job_type as RoutingJobType,
      targetRole: q.target_role as RoleName,
      subjectType: q.subject_type,
      subjectId: q.subject_id,
      weight: q.weight,
      priority: q.priority,
      priorityRank: q.priority_rank,
      preferredUserId: q.preferred_user_id,
      status: q.status,
      escalationLevel: q.escalation_level,
      currentStep: q.current_step,
      metadata: q.metadata,
      createdAt: q.created_at,
      updatedAt: q.updated_at
    }));

  const activeOffers: JobOfferDTO[] = customDb.data.jobOffers!
    .filter(o => o.status === "offered")
    .map(o => ({
      id: o.id,
      jobId: o.job_id,
      step: o.step,
      userId: o.user_id,
      userName: userMap.get(o.user_id) || o.user_id,
      alarmId: o.alarm_id,
      status: o.status,
      reason: o.reason,
      offeredAt: o.offered_at,
      expiresAt: o.expires_at,
      respondedAt: o.responded_at
    }));

  return {
    members,
    queue,
    activeOffers,
    settings,
    serverTime: new Date(nowMs).toISOString()
  };
}

export function getMyRoutingState(userId: string, customDb: LocalJsonDb = db, nowMs: number = Date.now()): {
  status: StaffStatusDTO;
  load: StaffLoadDTO;
  activeJobs: JobAssignmentDTO[];
  activeOffers: JobOfferDTO[];
} {
  ensureCollections(customDb);
  const role = getUserRoleName(userId, customDb);
  if (role === "cook") {
    const board = getCookBoardState(userId, customDb, nowMs);
    const activeJobs: JobAssignmentDTO[] = board.load.items.map(item => ({
      id: item.assignmentId || item.kotId || item.orderId || "job",
      jobId: item.kotId || item.orderId || "",
      jobType: "kitchen_ticket",
      subjectType: "kot",
      subjectId: item.kotId || item.orderId || "",
      userId,
      weight: item.weight,
      status: "active",
      acceptedAt: item.acceptedAt || board.serverTime,
      finishedAt: null,
      title: item.title
    }));
    const jobById = new Map((customDb.data.workQueue || []).map(j => [j.id, j]));
    const activeOffers: JobOfferDTO[] = customDb.data.jobOffers!
      .filter(o => {
        if (o.user_id !== userId) return false;
        if (o.status === "offered") return true;
        if (o.status === "cancelled" && o.cancel_reason === "taken_by_other") {
          const j = jobById.get(o.job_id);
          return j && j.status === "assigned";
        }
        return false;
      })
      .map(o => ({
        id: o.id,
        jobId: o.job_id,
        step: o.step,
        userId: o.user_id,
        alarmId: o.alarm_id,
        status: o.status,
        offeredAt: o.offered_at,
        expiresAt: o.expires_at,
        takenByUserId: o.taken_by_user_id,
        takenByName: o.taken_by_name,
        takenAt: o.taken_at,
        isOwnOrder: o.is_own_order,
        alsoAlertedNames: o.also_alerted_names,
        silentOnly: o.silent_only
      }));
    return {
      status: board.status,
      load: {
        userId: board.load.userId,
        role: board.load.role,
        currentLoad: board.load.currentLoad,
        capacity: board.load.capacity,
        isCarryingOrder: false,
        activeJobCount: board.load.activeJobCount,
        updatedAt: board.load.updatedAt
      },
      activeJobs,
      activeOffers
    };
  }

  const st = getOrInitStaffStatus(userId, customDb);
  const loadRec = recomputeStaffLoad(userId, customDb);
  const unreachable = isStaffUnreachable(st, customDb, nowMs);
  const setByUser = customDb.findUserById(st.set_by);

  const activeJobs: JobAssignmentDTO[] = customDb.data.jobAssignments!
    .filter(a => a.user_id === userId && a.status === "active")
    .map(a => ({
      id: a.id,
      jobId: a.job_id,
      jobType: a.job_type as RoutingJobType,
      subjectType: a.subject_type,
      subjectId: a.subject_id,
      userId: a.user_id,
      weight: a.weight,
      status: a.status,
      acceptedAt: a.accepted_at,
      finishedAt: a.finished_at,
      title: a.title || a.job_type,
      roomNumber: a.room_number || undefined,
      tableNumber: a.table_number || undefined
    }));

  const jobById = new Map((customDb.data.workQueue || []).map(j => [j.id, j]));
  const activeOffers: JobOfferDTO[] = customDb.data.jobOffers!
    .filter(o => {
      if (o.user_id !== userId) return false;
      if (o.status === "offered") return true;
      if (o.status === "cancelled" && o.cancel_reason === "taken_by_other") {
        const j = jobById.get(o.job_id);
        return j && j.status === "assigned";
      }
      return false;
    })
    .map(o => ({
      id: o.id,
      jobId: o.job_id,
      step: o.step,
      userId: o.user_id,
      alarmId: o.alarm_id,
      status: o.status,
      offeredAt: o.offered_at,
      expiresAt: o.expires_at,
      takenByUserId: o.taken_by_user_id,
      takenByName: o.taken_by_name,
      takenAt: o.taken_at,
      isOwnOrder: o.is_own_order,
      alsoAlertedNames: o.also_alerted_names,
      silentOnly: o.silent_only
    }));

  return {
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
      userId: loadRec.user_id,
      role: loadRec.role as RoleName,
      currentLoad: loadRec.current_load,
      capacity: loadRec.capacity,
      isCarryingOrder: loadRec.is_carrying_order,
      activeJobCount: loadRec.active_job_count,
      updatedAt: loadRec.updated_at
    },
    activeJobs,
    activeOffers
  };
}
