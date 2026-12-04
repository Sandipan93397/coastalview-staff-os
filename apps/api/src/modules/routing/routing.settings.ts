import { db, LocalJsonDb } from "../../db/client.js";
import { DEFAULT_ROUTING_SETTINGS, RoutingSettingsDTO } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";

export function getRoutingSettings(customDb: LocalJsonDb = db): RoutingSettingsDTO {
  const raw = customDb.getSettingValue<any>("routing_settings", null);
  let parsed: Partial<RoutingSettingsDTO> = {};
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === "object") {
    parsed = raw;
  }

  const mgrRecRaw = customDb.getSettingValue<any>("manager_has_reception_permissions", true);
  const managerHasReceptionPermissions =
    mgrRecRaw === false || mgrRecRaw === "false" ? false : true;

  return {
    ...DEFAULT_ROUTING_SETTINGS,
    ...parsed,
    managerHasReceptionPermissions:
      parsed.managerHasReceptionPermissions !== undefined
        ? Boolean(parsed.managerHasReceptionPermissions)
        : managerHasReceptionPermissions,
    housekeepingDispatchMode:
      parsed.housekeepingDispatchMode ||
      (parsed.dispatchModeByRole?.housekeeping === "one_at_a_time" ? "one_at_a_time" : "ring_both"),
    dispatchModeByRole: {
      ...DEFAULT_ROUTING_SETTINGS.dispatchModeByRole!,
      ...(parsed.dispatchModeByRole || {})
    },
    dispatchModeByJobType: {
      ...(DEFAULT_ROUTING_SETTINGS.dispatchModeByJobType || {}),
      ...(parsed.dispatchModeByJobType || {})
    },
    busyStaffBehavior: parsed.busyStaffBehavior || DEFAULT_ROUTING_SETTINGS.busyStaffBehavior,
    pickupDispatchRule: parsed.pickupDispatchRule || DEFAULT_ROUTING_SETTINGS.pickupDispatchRule,
    staggerFewerJobsSec: parsed.staggerFewerJobsSec ?? DEFAULT_ROUTING_SETTINGS.staggerFewerJobsSec,
    capacities: {
      ...DEFAULT_ROUTING_SETTINGS.capacities,
      ...(parsed.capacities || {})
    },
    weights: {
      ...DEFAULT_ROUTING_SETTINGS.weights,
      ...(parsed.weights || {})
    },
    offerTimeoutsSec: {
      ...DEFAULT_ROUTING_SETTINGS.offerTimeoutsSec,
      ...(parsed.offerTimeoutsSec || {})
    },
    ownerQuietHours: {
      ...DEFAULT_ROUTING_SETTINGS.ownerQuietHours,
      ...(parsed.ownerQuietHours || {})
    },
    kitchenTimers: {
      ...DEFAULT_ROUTING_SETTINGS.kitchenTimers,
      ...(parsed.kitchenTimers || {})
    },
    alarmRules: {
      ...DEFAULT_ROUTING_SETTINGS.alarmRules,
      ...(parsed.alarmRules || {})
    }
  };
}

export function updateRoutingSettings(
  patch: Partial<RoutingSettingsDTO>,
  actorId: string,
  customDb: LocalJsonDb = db
): RoutingSettingsDTO {
  const before = getRoutingSettings(customDb);
  const next: RoutingSettingsDTO = {
    ...before,
    ...patch,
    dispatchModeByRole: {
      ...DEFAULT_ROUTING_SETTINGS.dispatchModeByRole!,
      ...(before.dispatchModeByRole || {}),
      ...(patch.housekeepingDispatchMode && !patch.dispatchModeByRole?.housekeeping
        ? { housekeeping: patch.housekeepingDispatchMode === "ring_both" ? "ring_together" : "one_at_a_time" }
        : {}),
      ...(patch.dispatchModeByRole || {})
    },
    dispatchModeByJobType: {
      ...(before.dispatchModeByJobType || {}),
      ...(patch.dispatchModeByJobType || {})
    },
    capacities: { ...before.capacities, ...(patch.capacities || {}) },
    weights: { ...before.weights, ...(patch.weights || {}) },
    offerTimeoutsSec: { ...before.offerTimeoutsSec, ...(patch.offerTimeoutsSec || {}) },
    ownerQuietHours: { ...before.ownerQuietHours, ...(patch.ownerQuietHours || {}) },
    kitchenTimers: { ...before.kitchenTimers, ...(patch.kitchenTimers || {}) },
    alarmRules: { ...before.alarmRules, ...(patch.alarmRules || {}) }
  };

  const now = new Date().toISOString();
  customDb.upsertSetting("routing_settings", JSON.stringify(next), actorId, now);
  customDb.upsertSetting(
    "manager_has_reception_permissions",
    String(next.managerHasReceptionPermissions),
    actorId,
    now
  );

  logAudit(
    {
      userId: actorId,
      action: "routing:settings_updated",
      entityType: "routing_settings",
      entityId: "routing_settings",
      beforeState: before,
      afterState: next,
      ipAddress: null
    },
    customDb
  );

  return next;
}

/**
 * Checks whether the current IST time (UTC+05:30) falls within owner quiet hours.
 */
export function isOwnerInQuietHours(settings: RoutingSettingsDTO, nowMs: number = Date.now()): boolean {
  if (!settings.ownerQuietHours?.enabled) return false;

  const parseHHMM = (hhmm: string): number => {
    const [h, m] = (hhmm || "00:00").split(":").map(Number);
    return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
  };

  const startMin = parseHHMM(settings.ownerQuietHours.start);
  const endMin = parseHHMM(settings.ownerQuietHours.end);

  // Convert UTC ms to IST (UTC + 330 minutes)
  const istDate = new Date(nowMs + 330 * 60 * 1000);
  const currentMin = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Overnight wrap (e.g. 23:00 -> 07:00)
  return currentMin >= startMin || currentMin < endMin;
}
