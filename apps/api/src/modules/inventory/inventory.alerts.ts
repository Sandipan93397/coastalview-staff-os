import crypto from "crypto";
import { LocalJsonDb, db } from "../../db/client.js";
import { broadcastAlarmEvent } from "../alarms/alarm-broadcaster.js";
import { getRoutingSettings, isOwnerInQuietHours } from "../routing/routing.settings.js";
import {
  computeMenuAvailability,
  getAllStockSummaries,
  getInventorySettings
} from "./inventory.engine.js";
import { InventoryAlertRecord } from "./inventory.types.js";

function getOrCreateAlertState(
  customDb: LocalJsonDb,
  inventoryItemId: string | null,
  alertType: InventoryAlertRecord["alert_type"]
): InventoryAlertRecord {
  if (!customDb.data.inventoryAlerts) customDb.data.inventoryAlerts = [];
  let rec = customDb.data.inventoryAlerts.find(
    a => a.inventory_item_id === inventoryItemId && a.alert_type === alertType
  );
  if (!rec) {
    rec = {
      id: crypto.randomUUID(),
      inventory_item_id: inventoryItemId,
      alert_type: alertType,
      state: "ok",
      last_alarm_id: null,
      snoozed_until: null,
      last_triggered_at: null,
      last_cleared_at: null
    };
    customDb.data.inventoryAlerts.push(rec);
  }
  return rec;
}

function getStockAlertTargetUserIds(
  customDb: LocalJsonDb,
  isUrgentOutOfStock: boolean,
  nowMs: number
): string[] {
  const settings = getInventorySettings(customDb);
  const roles = customDb.getRoles();
  const roleNameById = new Map(roles.map(r => [r.id, r.name]));
  const ownerQuiet = !isUrgentOutOfStock && settings.quietHoursEnabled && isOwnerInQuietHours(getRoutingSettings(customDb), nowMs);

  const targets: string[] = [];
  for (const u of customDb.getUsers()) {
    if (!u.is_active) continue;
    const roleName = roleNameById.get(u.role_id);
    if (roleName === "manager") {
      targets.push(u.id);
    } else if (roleName === "cook" && u.lead_cook) {
      targets.push(u.id);
    } else if (roleName === "owner" && !ownerQuiet) {
      targets.push(u.id);
    }
  }
  return targets;
}

export interface ReconcileAlertsResult {
  newOutOfStockItems: string[];
  newLowStockItems: string[];
  clearedItems: string[];
  emittedAlarmIds: string[];
}

/**
 * Reconciles inventory alert states with hysteresis and emits grouped, anti-noise notifications.
 */
export function reconcileInventoryAlerts(
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): ReconcileAlertsResult {
  const nowIso = new Date(nowMs).toISOString();
  const settings = getInventorySettings(customDb);
  const availability = computeMenuAvailability(customDb, nowIso);
  const stockMap = getAllStockSummaries(customDb);
  const items = (customDb.data.inventoryItems || []).filter(i => i.is_active && i.track_per_plate);

  // Only monitor ingredients that are actually used in at least one active recipe OR have had ledger activity
  const activeRecipeIngredientIds = new Set<string>(Object.keys(availability.ingredientImpacts));
  const ledgerItemIds = new Set<string>((customDb.data.stockLedger || []).map(l => l.inventory_item_id));

  const newOutOfStock: Array<{ itemId: string; name: string; dishes: string[]; alertRec: InventoryAlertRecord }> = [];
  const newLowStock: Array<{ itemId: string; name: string; dishes: string[]; alertRec: InventoryAlertRecord }> = [];
  const clearedItems: string[] = [];
  const emittedAlarmIds: string[] = [];

  for (const item of items) {
    const isMonitored = activeRecipeIngredientIds.has(item.id) || ledgerItemIds.has(item.id);
    if (!isMonitored) continue;

    const summary = stockMap.get(item.id) || { onHandBase: 0, reservedBase: 0, availableBase: 0 };
    const impact = availability.ingredientImpacts[item.id];
    const affectedDishes = impact ? impact.affectedDishes.map(d => d.name) : [];
    const minDishPortions = impact
      ? Math.min(...impact.affectedDishes.map(d => d.portionsAvailable))
      : Number.POSITIVE_INFINITY;

    const outRec = getOrCreateAlertState(customDb, item.id, "out_of_stock");
    const lowRec = getOrCreateAlertState(customDb, item.id, "low_stock");

    // 1. OUT OF STOCK with hysteresis
    if (summary.availableBase <= 0) {
      if (outRec.state === "ok") {
        // Only trigger if it is in a recipe or had stock before (avoid spamming unstocked starter items)
        if (ledgerItemIds.has(item.id) || summary.onHandBase < 0) {
          outRec.state = "active";
          outRec.last_triggered_at = nowIso;
          newOutOfStock.push({ itemId: item.id, name: item.name, dishes: affectedDishes, alertRec: outRec });
        }
      }
    } else if (outRec.state !== "ok") {
      // Restocked -> auto-clear & re-arm
      outRec.state = "ok";
      outRec.last_cleared_at = nowIso;
      if (outRec.last_alarm_id) {
        const alarm = (customDb.data.alarms || []).find(a => a.id === outRec.last_alarm_id);
        if (alarm && alarm.status !== "resolved") {
          alarm.status = "resolved";
          alarm.resolved_at = nowIso;
        }
      }
      clearedItems.push(item.name);
    }

    // 2. LOW STOCK with hysteresis (only when available > 0)
    const isReorderLow = item.reorder_level_base > 0 && summary.availableBase > 0 && summary.availableBase <= item.reorder_level_base;
    const isPortionLow = summary.availableBase > 0 && minDishPortions <= settings.portionAlertLevel;

    if (isReorderLow || isPortionLow) {
      if (lowRec.state === "ok") {
        lowRec.state = "active";
        lowRec.last_triggered_at = nowIso;
        newLowStock.push({ itemId: item.id, name: item.name, dishes: affectedDishes, alertRec: lowRec });
      }
    } else if (summary.availableBase > item.reorder_level_base && minDishPortions > settings.portionAlertLevel) {
      if (lowRec.state !== "ok") {
        lowRec.state = "ok";
        lowRec.last_cleared_at = nowIso;
      }
    }
  }

  // Emit ONE grouped Out-of-Stock notification if any ingredients just hit 0
  if (newOutOfStock.length > 0) {
    const names = newOutOfStock.map(x => x.name);
    const allDishes = Array.from(new Set(newOutOfStock.flatMap(x => x.dishes)));
    const title =
      names.length === 1
        ? `Out of stock: ${names[0]}`
        : `Out of stock: ${names.join(", ")}`;
    const message =
      allDishes.length > 0
        ? `Auto sold-out dishes: ${allDishes.join(", ")}. Receive stock or edit pending orders.`
        : `${names.join(", ")} reached 0 stock.`;

    const targetUsers = getStockAlertTargetUserIds(customDb, true, nowMs);
    const alarm = customDb.createAlarm({
      category: "order",
      urgency: settings.ringOnStockout ? "high" : "medium",
      title,
      description: message,
      targetRoles: ["manager", "cook", "owner"]
    });
    (alarm as any).metadata = {
      actionUrl: "/inventory?tab=receive",
      targetUserIds: targetUsers,
      inventoryAlertType: "out_of_stock",
      ingredientIds: newOutOfStock.map(x => x.itemId),
      affectedDishes: allDishes,
      quickActions: ["Mark restocked / Receive stock", "Edit order", "Snooze"]
    };
    for (const x of newOutOfStock) {
      x.alertRec.last_alarm_id = alarm.id;
    }
    emittedAlarmIds.push(alarm.id);
    try {
      broadcastAlarmEvent({ type: "alarm_created", alarm: alarm as any });
    } catch {
      // ignore if SSE not mounted in unit tests
    }
  }

  // Emit ONE grouped Low-Stock notification if any ingredients just hit low threshold
  if (newLowStock.length > 0) {
    const names = newLowStock.map(x => x.name);
    const allDishes = Array.from(new Set(newLowStock.flatMap(x => x.dishes)));
    const title =
      names.length === 1
        ? `Low stock: ${names[0]}`
        : `Low stock: ${names.join(", ")}`;
    const message =
      allDishes.length > 0
        ? `Needs ordering. Affected dishes: ${allDishes.join(", ")}.`
        : `Needs ordering for ${names.join(", ")}.`;

    const targetUsers = getStockAlertTargetUserIds(customDb, false, nowMs);
    const alarm = customDb.createAlarm({
      category: "order",
      urgency: "medium",
      title,
      description: message,
      targetRoles: ["manager", "cook", "owner"]
    });
    (alarm as any).metadata = {
      actionUrl: "/inventory?tab=purchases",
      targetUserIds: targetUsers,
      inventoryAlertType: "low_stock",
      ingredientIds: newLowStock.map(x => x.itemId),
      affectedDishes: allDishes
    };
    for (const x of newLowStock) {
      x.alertRec.last_alarm_id = alarm.id;
    }
    emittedAlarmIds.push(alarm.id);
    try {
      broadcastAlarmEvent({ type: "alarm_created", alarm: alarm as any });
    } catch {
      // ignore if SSE not mounted
    }
  }

  return {
    newOutOfStockItems: newOutOfStock.map(x => x.name),
    newLowStockItems: newLowStock.map(x => x.name),
    clearedItems,
    emittedAlarmIds
  };
}
