import {
  AlarmLogEntryDTO,
  AlarmLogResponseDTO,
  RoleName,
  RoutingSettingsDTO
} from "@coastal-view/shared";
import { AlarmRecord, LocalJsonDb, db } from "../../db/client.js";
import { getRoutingSettings, isOwnerInQuietHours } from "../routing/routing.settings.js";
import { hasActivePushDeviceForUser } from "../devices/devices.service.js";
import { hasActiveSseClientForUser } from "./alarm-broadcaster.js";
import { formatIstDateIso } from "../../utils/ist.js";

export type AlarmDeliveryMode = "ring_critical" | "ring_urgent" | "chime_normal" | "silent";

export interface AlarmDecisionResult {
  allow: boolean;
  reason: string;
  deliveryMode: AlarmDeliveryMode;
  jobState: string;
}

// Per-user cooldown tracker for ring starts (in-memory + testable with nowMs)
const lastRingStartByUser = new Map<string, number>();

export function clearAlarmRuleRuntimeStateForTests(): void {
  lastRingStartByUser.clear();
}

export function recordRingStartForUser(userId: string, nowMs: number = Date.now()): void {
  lastRingStartByUser.set(userId, nowMs);
}

function getUserRoleName(userId: string, customDb: LocalJsonDb): RoleName {
  const user = customDb.findUserById(userId);
  if (!user) return "waiter";
  const role = customDb.findRoleById(user.role_id);
  return (role?.name as RoleName) || "waiter";
}

function isStaffUnreachable(
  statusRec: { user_id?: string; android_ready?: boolean; last_heartbeat_at?: string | null },
  settings: RoutingSettingsDTO,
  nowMs: number
): boolean {
  if (statusRec.android_ready === false) return true;
  if (
    statusRec.user_id &&
    (hasActiveSseClientForUser(statusRec.user_id) || hasActivePushDeviceForUser(statusRec.user_id))
  ) {
    return false;
  }
  const staleMs = settings.heartbeatStaleMinutes * 60 * 1000;
  if (statusRec.last_heartbeat_at) {
    const hbMs = new Date(statusRec.last_heartbeat_at).getTime();
    if (!Number.isNaN(hbMs) && nowMs - hbMs > staleMs) {
      return true;
    }
  }
  return false;
}

export function mapPriorityToDeliveryMode(
  alarm: Pick<AlarmRecord, "urgency" | "alarm_type" | "category" | "offer_id" | "silent_only">,
  settings: RoutingSettingsDTO,
  nowMs: number,
  alarmCreatedAtIso?: string
): AlarmDeliveryMode {
  if (alarm.silent_only) return "silent";
  const isEmergency = alarm.alarm_type === "emergency" || alarm.category === "emergency";
  const isCritical = isEmergency || alarm.urgency === "critical";
  const isActionableJobOffer =
    Boolean(alarm.offer_id) ||
    [
      "housekeeping_clean",
      "housekeeping_service",
      "housekeeping_delivery",
      "guest_order_waiter",
      "ready_for_pickup",
      "order_for_kitchen",
      "kitchen_ticket",
      "kitchen_new_order"
    ].includes(String(alarm.alarm_type || ""));
  const isUrgent = alarm.urgency === "high" || (alarm.urgency === "medium" && isActionableJobOffer);
  const isNormal = alarm.urgency === "medium" && !isActionableJobOffer;

  if (isCritical) {
    if (alarmCreatedAtIso) {
      const elapsedSec = (nowMs - new Date(alarmCreatedAtIso).getTime()) / 1000;
      const maxRing = settings.alarmRules?.maxCriticalRingSec ?? 120;
      if (elapsedSec >= maxRing) {
        return "silent";
      }
    }
    return "ring_critical";
  }

  if (isUrgent) {
    if (alarmCreatedAtIso) {
      const elapsedSec = (nowMs - new Date(alarmCreatedAtIso).getTime()) / 1000;
      const urgentSec = settings.alarmRules?.urgentRingSec ?? 30;
      if (elapsedSec >= urgentSec) {
        return "silent";
      }
    }
    return "ring_urgent";
  }

  if (isNormal) {
    if (alarm.alarm_type === "info" || alarm.category === "front_desk") {
      return "chime_normal";
    }
    return "chime_normal";
  }

  return "silent";
}

/**
 * Resolves the underlying job / ticket / order state for Rule 1 & Rule 4.
 */
export function resolveAlarmBackingState(
  alarm: AlarmRecord,
  customDb: LocalJsonDb,
  nowMs: number
): { existsAndOpen: boolean; needsRecipientAction: boolean; stateLabel: string } {
  if (alarm.is_test) {
    return { existsAndOpen: false, needsRecipientAction: false, stateLabel: "test" };
  }
  if (alarm.status !== "active") {
    return { existsAndOpen: false, needsRecipientAction: false, stateLabel: `alarm:${alarm.status}` };
  }

  // Check linked offer
  if (alarm.offer_id) {
    const offer = customDb.data.jobOffers?.find(o => o.id === alarm.offer_id);
    if (!offer) {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: "offer:missing" };
    }
    if (offer.status !== "offered") {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: `offer:${offer.status}` };
    }
    if (new Date(offer.expires_at).getTime() <= nowMs) {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: "offer:expired" };
    }
    const job = customDb.data.workQueue?.find(j => j.id === offer.job_id);
    if (!job || ["completed", "cancelled", "assigned"].includes(job.status)) {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: `job:${job?.status || "missing"}` };
    }
  }

  // Check linked KOT
  let kotState = "";
  if (alarm.kot_id) {
    const kot = customDb.findKotById(alarm.kot_id);
    if (!kot) {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: "kot:missing" };
    }
    kotState = kot.status;
    if (!["new", "preparing", "ready"].includes(kot.status)) {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: `kot:${kot.status}` };
    }
    if (alarm.alarm_type === "order_for_kitchen" && kot.status !== "new") {
      return { existsAndOpen: true, needsRecipientAction: false, stateLabel: `kot:${kot.status}` };
    }
  }

  // Check linked Order
  if (alarm.order_id) {
    const order = customDb.findOrderById(alarm.order_id);
    if (!order) {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: "order:missing" };
    }
    if (["cancelled", "rejected", "delivered", "settled"].includes(order.status)) {
      return { existsAndOpen: false, needsRecipientAction: false, stateLabel: `order:${order.status}` };
    }
    if (order.status === "on_hold") {
      const holdUntilMs = order.hold_until ? new Date(order.hold_until).getTime() : Infinity;
      if (Number.isNaN(holdUntilMs) || holdUntilMs > nowMs) {
        return { existsAndOpen: true, needsRecipientAction: false, stateLabel: "order:on_hold" };
      }
    }
    if (alarm.alarm_type === "ready_for_pickup" && ["on_the_way", "delivered"].includes(order.status)) {
      return { existsAndOpen: true, needsRecipientAction: false, stateLabel: `order:${order.status}` };
    }
    return {
      existsAndOpen: true,
      needsRecipientAction: true,
      stateLabel: kotState ? `kot:${kotState}/order:${order.status}` : `order:${order.status}`
    };
  }

  return {
    existsAndOpen: true,
    needsRecipientAction: true,
    stateLabel: kotState ? `kot:${kotState}` : (alarm.offer_id ? "offer:offered" : "alarm:active")
  };
}

/**
 * Single server-enforced decision function for whether an alarm may ring for a user.
 * Enforces all 7 rules + Quiet Hours (Owner only, non-urgent only) + Seen snooze + Max ring duration + Cooldown.
 */
export function shouldRingAlarmForUser(
  alarm: AlarmRecord,
  userId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now(),
  options?: { checkCooldown?: boolean; isDevicePlayback?: boolean }
): AlarmDecisionResult {
  const settings = getRoutingSettings(customDb);
  const user = customDb.findUserById(userId);
  if (!user || user.is_active === false) {
    return { allow: false, reason: "user_inactive_or_missing", deliveryMode: "silent", jobState: "unknown" };
  }

  const userRole = getUserRoleName(userId, customDb);
  const backing = resolveAlarmBackingState(alarm, customDb, nowMs);

  // Rule 1: Real open job exists (not test, deleted, cancelled, finished)
  if (!backing.existsAndOpen) {
    return { allow: false, reason: `rule1_no_open_job:${backing.stateLabel}`, deliveryMode: "silent", jobState: backing.stateLabel };
  }

  // Rule 4: Job still needs recipient's action
  if (!backing.needsRecipientAction) {
    return { allow: false, reason: `rule4_no_action_needed:${backing.stateLabel}`, deliveryMode: "silent", jobState: backing.stateLabel };
  }

  // Rule 5: Not raised by recipient's own action
  if (alarm.triggered_by && alarm.triggered_by === userId) {
    return { allow: false, reason: "rule5_own_action", deliveryMode: "silent", jobState: backing.stateLabel };
  }
  if (
    alarm.placed_by === userId &&
    (alarm.alarm_type === "order_for_kitchen" || alarm.alarm_type === "order_for_waiter")
  ) {
    return { allow: false, reason: "rule5_waiter_own_order", deliveryMode: "silent", jobState: backing.stateLabel };
  }

  // Rule 2: Recipient is currently offered or the valid target/fallback
  if (alarm.offered_to_user_id) {
    const isOfferedTarget = alarm.offered_to_user_id === userId;
    const isEscalatedTarget = alarm.escalation_level >= 2 && alarm.target_roles.includes(userRole);
    if (!isOfferedTarget && !isEscalatedTarget) {
      return { allow: false, reason: "rule2_not_current_offer_recipient", deliveryMode: "silent", jobState: backing.stateLabel };
    }
  } else {
    if (!alarm.target_roles.includes(userRole)) {
      return { allow: false, reason: "rule2_role_not_targeted", deliveryMode: "silent", jobState: backing.stateLabel };
    }
    if (
      alarm.alarm_type === "ready_for_pickup" &&
      alarm.escalation_level === 1 &&
      alarm.placed_by &&
      alarm.placed_by !== userId
    ) {
      return { allow: false, reason: "rule2_not_owning_waiter", deliveryMode: "silent", jobState: backing.stateLabel };
    }
  }

  // Rule 3: On duty, Available, reachable and not on break
  // (Bypassed for explicit direct Owner/Manager staff calls so staff still receive the alert alarm)
  const isDirectStaffCall = alarm.decision_reason === "direct_staff_call" && alarm.offered_to_user_id === userId;
  const statusRec = customDb.data.staffStatuses?.find(s => s.user_id === userId);
  const shiftRec = customDb.getStaffShift(userId);
  const isOnDuty = statusRec ? statusRec.on_duty : (shiftRec ? shiftRec.on_duty : userRole === "owner");
  const availStatus = statusRec ? statusRec.status : (isOnDuty ? "AVAILABLE" : "OFF_DUTY");

  if (!isDirectStaffCall) {
    if (userRole !== "owner" && !isOnDuty) {
      return { allow: false, reason: "rule3_off_duty", deliveryMode: "silent", jobState: backing.stateLabel };
    }
    if (["BUSY", "ON_BREAK", "OFF_DUTY"].includes(availStatus) && userRole !== "owner") {
      return { allow: false, reason: `rule3_status_${availStatus}`, deliveryMode: "silent", jobState: backing.stateLabel };
    }
    if (userRole === "owner" && (availStatus === "BUSY" || availStatus === "ON_BREAK")) {
      return { allow: false, reason: `rule3_owner_${availStatus}`, deliveryMode: "silent", jobState: backing.stateLabel };
    }
    if (statusRec && isStaffUnreachable(statusRec, settings, nowMs)) {
      return { allow: false, reason: "rule3_unreachable", deliveryMode: "silent", jobState: backing.stateLabel };
    }
  }

  // Quiet hours (Decision 5): OWNER ONLY, and non-urgent only. Emergency bypasses for everyone.
  const isEmergency = alarm.alarm_type === "emergency" || alarm.category === "emergency";
  const isUrgentOrCritical = isEmergency || alarm.urgency === "critical" || alarm.urgency === "high";
  if (userRole === "owner" && !isUrgentOrCritical && isOwnerInQuietHours(settings, nowMs)) {
    return { allow: false, reason: "quiet_hours_owner_non_urgent", deliveryMode: "silent", jobState: backing.stateLabel };
  }

  // Seen snooze check
  const snoozeMap: Record<string, string> = (alarm as any).snooze_until_by_user || {};
  const userSnooze = snoozeMap[userId] || alarm.snooze_until;
  if (userSnooze && new Date(userSnooze).getTime() > nowMs) {
    return { allow: false, reason: "seen_snoozed", deliveryMode: "silent", jobState: backing.stateLabel };
  }

  // Rule 6: Priority & Max Ring Duration check (Seen reminders get a fresh ring window from seen_reminded_at)
  const ringSinceIso = (alarm as any).seen_reminded_at || alarm.created_at;
  const deliveryMode = mapPriorityToDeliveryMode(alarm, settings, nowMs, ringSinceIso);
  if (options?.isDevicePlayback && deliveryMode === "silent") {
    return { allow: false, reason: "rule6_priority_or_max_duration_silent", deliveryMode: "silent", jobState: backing.stateLabel };
  }

  // Rule 7: Not already handled & optional per-person cooldown
  if (alarm.claimed_by && alarm.status !== "active") {
    return { allow: false, reason: "rule7_already_claimed", deliveryMode: "silent", jobState: backing.stateLabel };
  }

  if (options?.checkCooldown) {
    const cooldownMs = (settings.alarmRules?.perPersonCooldownSec ?? 10) * 1000;
    const lastMs = lastRingStartByUser.get(userId);
    if (lastMs !== undefined && nowMs - lastMs < cooldownMs && !isEmergency) {
      return { allow: false, reason: "burst_per_person_cooldown", deliveryMode: "silent", jobState: backing.stateLabel };
    }
  }

  return {
    allow: true,
    reason: isEmergency ? "emergency_bypass" : "all_rules_satisfied",
    deliveryMode,
    jobState: backing.stateLabel
  };
}

/**
 * Checks if creating a new alarm would duplicate an active or already-handled alarm with the same idempotencyKey.
 * Key format: `${jobId}:${step}:${recipientId}`
 */
export function findExistingAlarmByIdempotencyKey(
  idempotencyKey: string,
  customDb: LocalJsonDb = db
): AlarmRecord | undefined {
  if (!idempotencyKey) return undefined;
  return customDb.getAlarms().find(a => a.idempotency_key === idempotencyKey);
}

/**
 * Applies 30s burst collapsing and 10s per-person cooldown for active alarms returned to a user.
 */
export function applyBurstAndDecisionFilter(
  alarms: AlarmRecord[],
  userId: string,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): { visibleAlarms: (AlarmRecord & { deliveryMode: AlarmDeliveryMode; burstCount?: number })[]; suppressedCount: number } {
  const settings = getRoutingSettings(customDb);
  const burstWindowMs = (settings.alarmRules?.burstWindowSec ?? 30) * 1000;
  const visible: (AlarmRecord & { deliveryMode: AlarmDeliveryMode; burstCount?: number })[] = [];
  let suppressedCount = 0;

  for (const alarm of alarms) {
    const decision = shouldRingAlarmForUser(alarm, userId, customDb, nowMs, { isDevicePlayback: false });
    if (!decision.allow) {
      suppressedCount += 1;
      continue;
    }
    visible.push(Object.assign({}, alarm, { deliveryMode: decision.deliveryMode }));
  }

  // Collapse multiple recent ringing alarms within 30s burst window into a single primary ring count
  const recentRinging = visible.filter(
    a =>
      (a.deliveryMode === "ring_critical" || a.deliveryMode === "ring_urgent") &&
      nowMs - new Date(a.created_at).getTime() <= burstWindowMs
  );
  if (recentRinging.length > 1) {
    recentRinging[0].burstCount = recentRinging.length;
    for (let i = 1; i < recentRinging.length; i++) {
      recentRinging[i].deliveryMode = "silent";
    }
  }

  return { visibleAlarms: visible, suppressedCount };
}

/**
 * Computes the Owner & Manager Alarm Log with unnecessary-alarm flags and Top Causes summary.
 */
export function buildAlarmLog(customDb: LocalJsonDb = db, nowMs: number = Date.now()): AlarmLogResponseDTO {
  const alarms = customDb.getAlarms();
  const events = customDb.data.alarmEvents || [];
  const users = customDb.getUsers();
  const userMap = new Map(users.map(u => [u.id, u.full_name]));
  const offersById = new Map((customDb.data.jobOffers || []).map(o => [o.id, o]));
  const statusesByUser = new Map((customDb.data.staffStatuses || []).map(s => [s.user_id, s]));

  // Track duplicate signature counts (orderId/kotId + alarmType + recipient)
  const signatureSeen = new Map<string, string>();
  const entries: AlarmLogEntryDTO[] = [];

  for (const alarm of alarms) {
    const alarmEvents = events.filter(e => e.alarm_id === alarm.id);
    const createdMs = new Date(alarm.created_at).getTime();
    const endIso = alarm.claimed_at || alarm.resolved_at || (alarm.status === "cancelled" ? alarm.updated_at : null);
    const endMs = endIso ? new Date(endIso).getTime() : nowMs;
    const durationSec = Math.max(0, Math.round((endMs - createdMs) / 1000));

    const offer = alarm.offer_id ? offersById.get(alarm.offer_id) : undefined;
    let outcome: AlarmLogEntryDTO["outcome"] = "active";
    if (offer?.status === "accepted" || alarm.status === "claimed") outcome = "accepted";
    else if (offer?.status === "rejected") outcome = "rejected";
    else if (offer?.status === "expired") outcome = "timed_out";
    else if (alarm.status === "resolved") outcome = "resolved";
    else if (alarm.status === "cancelled") outcome = "cancelled";
    else if (alarm.seen_at || alarmEvents.some(e => e.event_type === "seen")) outcome = "seen";

    const recipientIds: string[] = [];
    if (alarm.offered_to_user_id) recipientIds.push(alarm.offered_to_user_id);
    const recipientLabel = alarm.offered_to_user_id
      ? (userMap.get(alarm.offered_to_user_id) || alarm.offered_to_user_id)
      : (alarm.target_roles || []).join(", ");

    const flags: string[] = [];
    if (alarm.is_test || alarm.title.toLowerCase().includes("test alarm")) {
      flags.push("test_alarm");
    }
    if (alarm.status === "cancelled" && durationSec <= 5) {
      flags.push("cancelled_within_5s");
    }
    if ((outcome === "timed_out" || (outcome === "cancelled" && !alarm.claimed_by)) && durationSec >= 15) {
      flags.push("rung_with_no_action");
    }
    const dupSig = `${alarm.order_id || alarm.kot_id || alarm.title}:${alarm.alarm_type || alarm.category}:${alarm.offered_to_user_id || (alarm.target_roles || []).join(",")}`;
    if (signatureSeen.has(dupSig)) {
      flags.push("duplicate_alarm");
    } else {
      signatureSeen.set(dupSig, alarm.id);
    }

    if (alarm.offered_to_user_id) {
      const st = statusesByUser.get(alarm.offered_to_user_id);
      if (st && (!st.on_duty || st.status === "BUSY" || st.status === "ON_BREAK")) {
        flags.push("recipient_busy_or_off_duty");
      }
    }

    // Missing backing job (order/KOT referenced by alarm does not exist or KOT missing for kitchen order)
    if (alarm.kot_id && !customDb.findKotById(alarm.kot_id)) {
      flags.push("missing_backing_job");
    } else if (alarm.order_id && !customDb.findOrderById(alarm.order_id)) {
      flags.push("missing_backing_job");
    } else if (alarm.alarm_type === "order_for_kitchen" && alarm.order_id && !alarm.kot_id) {
      const hasKot = customDb.getKots().some(k => k.order_id === alarm.order_id);
      if (!hasKot) flags.push("missing_backing_job");
    }

    entries.push({
      id: alarm.id,
      title: alarm.title,
      alarmType: alarm.alarm_type || alarm.category,
      category: alarm.category,
      urgency: alarm.urgency,
      recipientLabel,
      recipientIds,
      decisionReason: alarm.decision_reason || (alarm.offered_to_user_id ? "targeted_offer" : "role_broadcast"),
      jobStateAtTrigger: alarm.job_state_at_trigger || (alarm.kot_id ? "kot:new" : (alarm.order_id ? "order:open" : "alarm")),
      createdAt: alarm.created_at,
      durationSec,
      outcome,
      unnecessaryFlags: flags,
      isUnnecessary: flags.length > 0
    });
  }

  entries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const dayMap = new Map<string, { date: string; total: number; unnecessary: number }>();
  const typeMap = new Map<string, { type: string; total: number; unnecessary: number }>();
  const causeMap = new Map<string, number>();

  for (const e of entries) {
    const day = formatIstDateIso(e.createdAt);
    const dRec = dayMap.get(day) || { date: day, total: 0, unnecessary: 0 };
    dRec.total += 1;
    if (e.isUnnecessary) dRec.unnecessary += 1;
    dayMap.set(day, dRec);

    const tKey = e.alarmType || e.category || "unknown";
    const tRec = typeMap.get(tKey) || { type: tKey, total: 0, unnecessary: 0 };
    tRec.total += 1;
    if (e.isUnnecessary) tRec.unnecessary += 1;
    typeMap.set(tKey, tRec);

    for (const f of e.unnecessaryFlags) {
      causeMap.set(f, (causeMap.get(f) || 0) + 1);
    }
  }

  const topCauses = Array.from(causeMap.entries())
    .map(([cause, count]) => ({ cause, count }))
    .sort((a, b) => b.count - a.count);

  return {
    entries,
    summary: {
      total: entries.length,
      unnecessaryCount: entries.filter(e => e.isUnnecessary).length,
      countsPerDay: Array.from(dayMap.values()).sort((a, b) => b.date.localeCompare(a.date)),
      countsPerType: Array.from(typeMap.values()).sort((a, b) => b.total - a.total),
      topCauses
    }
  };
}
