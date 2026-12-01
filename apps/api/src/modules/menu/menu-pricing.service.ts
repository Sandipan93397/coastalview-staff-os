import crypto from "crypto";
import {
  db,
  MemoryDbClient,
  MenuItemRecord,
  MenuVariantRecord,
  MenuPriceHistoryRecord,
  ScheduledPriceChangeRecord
} from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { BulkPricePreviewItemDTO } from "@coastal-view/shared";

export interface BulkPriceInput {
  itemIds?: string[];
  categoryIds?: string[];
  changeType: "percent" | "amount";
  changeValue: number; // e.g. 10 for 10% or 2000 for ₹20 in paise
  rounding?: 1 | 5 | 10; // nearest ₹1, ₹5 or ₹10 (in rupees)
}

export function computeNewPricePaise(
  currentPaise: number,
  changeType: "percent" | "amount",
  changeValue: number,
  rounding?: 1 | 5 | 10
): number {
  let newPaise = currentPaise;
  if (changeType === "percent") {
    newPaise = Math.round(currentPaise * (1 + changeValue / 100));
  } else {
    newPaise = currentPaise + changeValue;
  }
  if (newPaise < 0) newPaise = 0;

  if (rounding) {
    const roundingPaise = rounding * 100;
    newPaise = Math.round(newPaise / roundingPaise) * roundingPaise;
  }
  return newPaise;
}

export function previewBulkPriceChanges(
  database: MemoryDbClient,
  input: BulkPriceInput
): BulkPricePreviewItemDTO[] {
  const items = database.getMenuItems(true, false);
  const categories = database.getMenuCategories();
  const catMap = new Map(categories.map(c => [c.id, c.name]));

  const targetCategoryIds = new Set(input.categoryIds || []);
  const targetItemIds = new Set(input.itemIds || []);
  const filterByCat = targetCategoryIds.size > 0;
  const filterByItem = targetItemIds.size > 0;

  const previewList: BulkPricePreviewItemDTO[] = [];

  for (const item of items) {
    const matchesCat = filterByCat && targetCategoryIds.has(item.category_id);
    const matchesItem = filterByItem && targetItemIds.has(item.id);

    if ((filterByCat || filterByItem) && !matchesCat && !matchesItem) {
      continue;
    }

    const variants = database.getMenuVariants(item.id);
    const taxRate = database.getMenuItemEffectiveTaxRate(item);
    const categoryName = catMap.get(item.category_id) || "Other";

    if (variants.length > 0) {
      for (const v of variants) {
        const newPaise = computeNewPricePaise(v.price_paise, input.changeType, input.changeValue, input.rounding);
        const currFinal = Math.round(v.price_paise * (1 + taxRate / 100));
        const newFinal = Math.round(newPaise * (1 + taxRate / 100));
        previewList.push({
          itemId: item.id,
          variantId: v.id,
          itemName: item.name,
          variantName: v.name,
          categoryName,
          currentPricePaise: v.price_paise,
          newPricePaise: newPaise,
          diffPaise: newPaise - v.price_paise,
          appliedGstPercent: taxRate,
          currentFinalPaise: currFinal,
          newFinalPaise: newFinal
        });
      }
    } else {
      const newPaise = computeNewPricePaise(item.price_paise, input.changeType, input.changeValue, input.rounding);
      const currFinal = Math.round(item.price_paise * (1 + taxRate / 100));
      const newFinal = Math.round(newPaise * (1 + taxRate / 100));
      previewList.push({
        itemId: item.id,
        variantId: null,
        itemName: item.name,
        variantName: null,
        categoryName,
        currentPricePaise: item.price_paise,
        newPricePaise: newPaise,
        diffPaise: newPaise - item.price_paise,
        appliedGstPercent: taxRate,
        currentFinalPaise: currFinal,
        newFinalPaise: newFinal
      });
    }
  }

  return previewList;
}

export function applyPriceChanges(
  database: MemoryDbClient,
  changes: {
    itemId: string;
    variantId?: string | null;
    newPricePaise: number;
  }[],
  userId: string,
  userName: string,
  reason: string,
  effectiveAt?: string
): { success: boolean; batchId: string; appliedCount: number; scheduledCount: number } {
  if (!changes || changes.length === 0) {
    throw new Error("No price changes provided.");
  }
  if (!reason || reason.trim().length === 0) {
    throw new Error("A reason is required for price changes.");
  }

  const batchId = "bat_" + crypto.randomUUID().slice(0, 8);
  const now = new Date();
  const effectiveDate = effectiveAt ? new Date(effectiveAt) : now;
  const isScheduled = effectiveDate.getTime() > now.getTime();

  if (isScheduled) {
    // Schedule changes
    for (const ch of changes) {
      const item = database.findMenuItemById(ch.itemId);
      if (!item) continue;
      let variantName: string | null = null;
      let oldPrice = item.price_paise;
      if (ch.variantId) {
        const v = database.findMenuVariantById(ch.variantId);
        if (v) {
          variantName = v.name;
          oldPrice = v.price_paise;
        }
      }

      database.insertScheduledPriceChange({
        id: "spc_" + crypto.randomUUID(),
        batch_id: batchId,
        item_id: item.id,
        variant_id: ch.variantId || null,
        item_name: item.name,
        variant_name: variantName,
        old_price_paise: oldPrice,
        new_price_paise: ch.newPricePaise,
        reason,
        effective_at: effectiveDate.toISOString(),
        status: "pending",
        created_by_user_id: userId,
        created_by_name: userName,
        created_at: now.toISOString()
      });
    }

    logAudit({
      userId,
      
      action: "menu:prices_scheduled",
      entityType: "menu_pricing",
      entityId: batchId,
      details: {
        reason,
        effectiveAt: effectiveDate.toISOString(),
        itemCount: changes.length
      }
    } as any);

    database.save();
    return { success: true, batchId, appliedCount: 0, scheduledCount: changes.length };
  }

  // Apply immediately (atomic all-or-nothing staging)
  const historyToInsert: MenuPriceHistoryRecord[] = [];
  const stagedItemUpdates: { item: MenuItemRecord; newPrice: number }[] = [];
  const stagedVariantUpdates: { variant: MenuVariantRecord; newPrice: number }[] = [];

  for (const ch of changes) {
    const item = database.findMenuItemById(ch.itemId);
    if (!item) {
      throw new Error(`Menu item ${ch.itemId} not found. Batch aborted.`);
    }

    if (ch.variantId) {
      const v = database.findMenuVariantById(ch.variantId);
      if (!v || v.item_id !== item.id) {
        throw new Error(`Variant ${ch.variantId} not found on item ${item.name}. Batch aborted.`);
      }
      historyToInsert.push({
        id: "mph_" + crypto.randomUUID(),
        batch_id: batchId,
        item_id: item.id,
        variant_id: v.id,
        item_name: item.name,
        variant_name: v.name,
        old_price_paise: v.price_paise,
        new_price_paise: ch.newPricePaise,
        changed_by_user_id: userId,
        changed_by_name: userName,
        reason,
        created_at: now.toISOString()
      } as any);
      stagedVariantUpdates.push({ variant: v, newPrice: ch.newPricePaise });
    } else {
      historyToInsert.push({
        id: "mph_" + crypto.randomUUID(),
        batch_id: batchId,
        item_id: item.id,
        variant_id: null,
        item_name: item.name,
        variant_name: null,
        old_price_paise: item.price_paise,
        new_price_paise: ch.newPricePaise,
        changed_by_user_id: userId,
        changed_by_name: userName,
        reason,
        created_at: now.toISOString()
      });
      stagedItemUpdates.push({ item, newPrice: ch.newPricePaise });
    }
  }

  // Commit all staged updates
  for (const u of stagedItemUpdates) {
    u.item.price_paise = u.newPrice;
    u.item.updated_at = now.toISOString();
  }
  for (const u of stagedVariantUpdates) {
    u.variant.price_paise = u.newPrice;
    u.variant.updated_at = now.toISOString();
  }
  for (const h of historyToInsert) {
    database.insertMenuPriceHistory(h);
  }

  logAudit({
    userId,
    
    action: "menu:prices_updated",
    entityType: "menu_pricing",
    entityId: batchId,
    details: {
      reason,
      itemCount: changes.length,
      batchId
    }
  } as any);

  database.save();
  return { success: true, batchId, appliedCount: changes.length, scheduledCount: 0 };
}

export function undoPriceBatch(
  database: MemoryDbClient,
  batchId: string,
  userId: string,
  userName: string
): { success: boolean; undoneCount: number } {
  const allHistory = database.getMenuPriceHistory();
  const batchRecords = allHistory.filter(h => h.batch_id === batchId);

  if (batchRecords.length === 0) {
    throw new Error(`Batch ${batchId} not found in price history.`);
  }

  // Check if any newer change exists for any of these items/variants
  for (const br of batchRecords) {
    const newer = (allHistory as any[]).find((h: any) => {
      if (h.batch_id === batchId) return false;
      const sameItem = h.item_id === br.item_id;
      const sameVariant = (h.variant_id || null) === (br.variant_id || null);
      const isNewer = new Date(h.created_at).getTime() > new Date(br.created_at).getTime();
      return sameItem && sameVariant && isNewer;
    });

    if (newer) {
      throw new Error(
        `Cannot undo batch: a newer price change exists for ${br.item_name} ${br.variant_name ? "(" + br.variant_name + ")" : ""}.`
      );
    }
  }

  const undoBatchId = "undo_" + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();

  // Revert each record to old_price_paise
  for (const br of batchRecords) {
    if (br.variant_id) {
      const v = database.findMenuVariantById(br.variant_id);
      if (v) {
        const current = v.price_paise;
        v.price_paise = br.old_price_paise;
        v.updated_at = now;
        database.insertMenuPriceHistory({
          id: "mph_" + crypto.randomUUID(),
          batch_id: undoBatchId,
          item_id: br.item_id,
          variant_id: v.id,
          item_name: br.item_name,
          variant_name: br.variant_name,
          old_price_paise: current,
          new_price_paise: br.old_price_paise,
          changed_by_user_id: userId,
          changed_by_name: userName,
          reason: `Undo batch ${batchId}`,
          created_at: now
        });
      }
    } else {
      const item = database.findMenuItemById(br.item_id);
      if (item) {
        const current = item.price_paise;
        item.price_paise = br.old_price_paise;
        item.updated_at = now;
        database.insertMenuPriceHistory({
          id: "mph_" + crypto.randomUUID(),
          batch_id: undoBatchId,
          item_id: item.id,
          variant_id: null,
          item_name: item.name,
          variant_name: null,
          old_price_paise: current,
          new_price_paise: br.old_price_paise,
          changed_by_user_id: userId,
          changed_by_name: userName,
          reason: `Undo batch ${batchId}`,
          created_at: now
        });
      }
    }
  }

  logAudit({
    userId,
    
    action: "menu:prices_undo_batch",
    entityType: "menu_pricing",
    entityId: undoBatchId,
    details: {
      undoneBatchId: batchId,
      revertedCount: batchRecords.length
    }
  } as any);

  database.save();
  return { success: true, undoneCount: batchRecords.length };
}

export function checkAndApplyScheduledPriceChanges(
  database: MemoryDbClient,
  asOf: Date | string = new Date()
): number {
  const pending = database.getScheduledPriceChanges("pending");
  const asOfDate = typeof asOf === "string" ? new Date(asOf) : asOf;
  const nowMs = asOfDate.getTime();
  const asOfIso = asOfDate.toISOString();
  let appliedCount = 0;

  for (const spc of pending) {
    const effectiveMs = new Date(spc.effective_at).getTime();
    if (effectiveMs <= nowMs) {
      if (spc.variant_id) {
        const v = database.findMenuVariantById(spc.variant_id);
        if (v) {
          const old = v.price_paise;
          v.price_paise = spc.new_price_paise;
          v.updated_at = asOfIso;
          database.insertMenuPriceHistory({
            id: "mph_" + crypto.randomUUID(),
            batch_id: spc.batch_id,
            item_id: spc.item_id,
            variant_id: v.id,
            item_name: spc.item_name,
            variant_name: spc.variant_name,
            old_price_paise: old,
            new_price_paise: spc.new_price_paise,
            changed_by_user_id: spc.created_by_user_id,
            changed_by_name: spc.created_by_name,
            reason: `Scheduled change: ${spc.reason}`,
            created_at: asOfIso
          } as any);
        }
      } else {
        const item = database.findMenuItemById(spc.item_id);
        if (item) {
          const old = item.price_paise;
          item.price_paise = spc.new_price_paise;
          item.updated_at = asOfIso;
          database.insertMenuPriceHistory({
            id: "mph_" + crypto.randomUUID(),
            batch_id: spc.batch_id,
            item_id: item.id,
            variant_id: null,
            item_name: item.name,
            variant_name: null,
            old_price_paise: old,
            new_price_paise: spc.new_price_paise,
            changed_by_user_id: spc.created_by_user_id,
            changed_by_name: spc.created_by_name,
            reason: `Scheduled change: ${spc.reason}`,
            created_at: asOfIso
          });
        }
      }

      database.updateScheduledPriceChange(spc.id, {
        status: "applied"
      });
      appliedCount++;
    }
  }

  if (appliedCount > 0) {
    database.save();
  }
  return appliedCount;
}
