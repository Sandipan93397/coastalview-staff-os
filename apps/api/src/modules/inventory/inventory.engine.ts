import crypto from "crypto";
import { DishAvailabilityDTO, InventoryItemDTO } from "@coastal-view/shared";
import { LocalJsonDb } from "../../db/client.js";
import { formatIstDateIso } from "../../utils/ist.js";
import { ensureInventorySeeded, DEFAULT_INVENTORY_SETTINGS } from "./inventory.seed.js";
import { formatBaseQuantity } from "./inventory.units.js";
import {
  InventoryItemRecord,
  PurchaseReceiptRecord,
  RecipeLineRecord,
  RecipeRecord,
  RecipeVersionRecord,
  StockLedgerRecord
} from "./inventory.types.js";

export interface FlattenedRecipeLine {
  inventoryItemId: string;
  quantityBase: number;
  trackPerPlate: boolean;
  usableYieldPct: number;
}

export interface ResolvedRecipeResult {
  recipe: RecipeRecord;
  version: RecipeVersionRecord;
  lines: FlattenedRecipeLine[];
  costPerPortionPaise: number;
}

export interface StockSummary {
  onHandBase: number;
  reservedBase: number;
  availableBase: number;
}

export interface StockShortageDetail {
  inventoryItemId: string;
  ingredientName: string;
  requiredBase: number;
  availableBase: number;
  menuItemId?: string;
  itemName?: string;
  requestedPortions?: number;
  availablePortions?: number;
}

export class InsufficientStockError extends Error {
  public readonly code = "INSUFFICIENT_STOCK";
  public readonly shortItems: StockShortageDetail[];
  constructor(message: string, shortItems: StockShortageDetail[]) {
    super(message);
    this.shortItems = shortItems;
  }
}

export function getInventorySettings(customDb: LocalJsonDb) {
  ensureInventorySeeded(customDb);
  return { ...DEFAULT_INVENTORY_SETTINGS, ...(customDb.data.inventorySettings || {}) };
}

export function getIngredientStockSummary(customDb: LocalJsonDb, itemId: string): StockSummary {
  ensureInventorySeeded(customDb);
  let onHandBase = 0;
  for (const row of customDb.data.stockLedger || []) {
    if (row.inventory_item_id === itemId) {
      onHandBase += row.quantity_base;
    }
  }
  let reservedBase = 0;
  for (const res of customDb.data.stockReservations || []) {
    if (res.inventory_item_id === itemId && res.status === "active") {
      reservedBase += res.quantity_base;
    }
  }
  return {
    onHandBase,
    reservedBase,
    availableBase: onHandBase - reservedBase
  };
}

export function getAllStockSummaries(customDb: LocalJsonDb): Map<string, StockSummary> {
  ensureInventorySeeded(customDb);
  const map = new Map<string, StockSummary>();
  for (const item of customDb.data.inventoryItems || []) {
    map.set(item.id, { onHandBase: 0, reservedBase: 0, availableBase: 0 });
  }
  for (const row of customDb.data.stockLedger || []) {
    const s = map.get(row.inventory_item_id) || { onHandBase: 0, reservedBase: 0, availableBase: 0 };
    s.onHandBase += row.quantity_base;
    map.set(row.inventory_item_id, s);
  }
  for (const res of customDb.data.stockReservations || []) {
    if (res.status === "active") {
      const s = map.get(res.inventory_item_id) || { onHandBase: 0, reservedBase: 0, availableBase: 0 };
      s.reservedBase += res.quantity_base;
      map.set(res.inventory_item_id, s);
    }
  }
  for (const s of map.values()) {
    s.availableBase = s.onHandBase - s.reservedBase;
  }
  return map;
}

export function appendStockLedger(
  customDb: LocalJsonDb,
  entry: Omit<StockLedgerRecord, "id" | "created_at"> & { id?: string; created_at?: string }
): StockLedgerRecord {
  ensureInventorySeeded(customDb);
  if (!Number.isInteger(entry.quantity_base) || entry.quantity_base === 0) {
    throw new Error("Stock ledger quantity_base must be a non-zero integer.");
  }
  const rec: StockLedgerRecord = Object.freeze({
    id: entry.id || crypto.randomUUID(),
    inventory_item_id: entry.inventory_item_id,
    location_id: entry.location_id || "main_store",
    entry_type: entry.entry_type,
    quantity_base: entry.quantity_base,
    cost_per_base_paise: Math.round(entry.cost_per_base_paise || 0),
    total_cost_paise: Math.round(entry.total_cost_paise || 0),
    reference_type: entry.reference_type ?? null,
    reference_id: entry.reference_id ?? null,
    batch_id: entry.batch_id ?? null,
    reason: entry.reason ?? null,
    is_override: Boolean(entry.is_override),
    created_by: entry.created_by ?? null,
    created_at: entry.created_at || new Date().toISOString()
  });
  customDb.data.stockLedger!.push(rec);
  return rec;
}

export function findMatchingRecipe(
  customDb: LocalJsonDb,
  menuItemId: string,
  variantId?: string | null,
  optionId?: string | null
): RecipeRecord | undefined {
  const recipes = (customDb.data.recipes || []).filter(r => r.is_active && r.menu_item_id === menuItemId);
  if (recipes.length === 0) return undefined;
  if (variantId && optionId) {
    const exact = recipes.find(r => r.variant_id === variantId && r.option_id === optionId);
    if (exact) return exact;
  }
  if (variantId) {
    const varRec = recipes.find(r => r.variant_id === variantId && !r.option_id);
    if (varRec) return varRec;
  }
  if (optionId) {
    const optRec = recipes.find(r => !r.variant_id && r.option_id === optionId);
    if (optRec) return optRec;
  }
  return recipes.find(r => !r.variant_id && !r.option_id);
}

export function getActiveRecipeVersion(
  customDb: LocalJsonDb,
  recipeId: string,
  asOfIso: string = new Date().toISOString()
): RecipeVersionRecord | undefined {
  const versions = (customDb.data.recipeVersions || [])
    .filter(v => v.recipe_id === recipeId && v.effective_from <= asOfIso)
    .sort((a, b) => b.version_number - a.version_number);
  return versions[0] || (customDb.data.recipeVersions || []).find(v => v.recipe_id === recipeId);
}

function flattenRecipeLinesRecursive(
  customDb: LocalJsonDb,
  versionId: string,
  multiplier: number,
  visitedRecipeIds: Set<string>,
  asOfIso: string
): FlattenedRecipeLine[] {
  const lines = (customDb.data.recipeLines || []).filter(l => l.recipe_version_id === versionId);
  const itemMap = new Map((customDb.data.inventoryItems || []).map(i => [i.id, i]));
  const result: FlattenedRecipeLine[] = [];

  for (const line of lines) {
    if (line.inventory_item_id) {
      const item = itemMap.get(line.inventory_item_id);
      if (!item) continue;
      result.push({
        inventoryItemId: item.id,
        quantityBase: Math.round(line.quantity_base * multiplier),
        trackPerPlate: item.track_per_plate !== false,
        usableYieldPct: item.usable_yield_pct || 100
      });
    } else if (line.sub_recipe_id) {
      if (visitedRecipeIds.has(line.sub_recipe_id)) continue;
      const subVer = getActiveRecipeVersion(customDb, line.sub_recipe_id, asOfIso);
      if (!subVer) continue;
      visitedRecipeIds.add(line.sub_recipe_id);
      result.push(
        ...flattenRecipeLinesRecursive(
          customDb,
          subVer.id,
          multiplier * (line.quantity_base || 1),
          visitedRecipeIds,
          asOfIso
        )
      );
      visitedRecipeIds.delete(line.sub_recipe_id);
    }
  }

  // Merge duplicate inventoryItemId lines
  const merged = new Map<string, FlattenedRecipeLine>();
  for (const l of result) {
    const existing = merged.get(l.inventoryItemId);
    if (existing) {
      existing.quantityBase += l.quantityBase;
    } else {
      merged.set(l.inventoryItemId, { ...l });
    }
  }
  return Array.from(merged.values());
}

export function resolveRecipeForOrderLine(
  customDb: LocalJsonDb,
  menuItemId: string,
  variantId?: string | null,
  optionId?: string | null,
  asOfIso: string = new Date().toISOString()
): ResolvedRecipeResult | null {
  ensureInventorySeeded(customDb);
  const recipe = findMatchingRecipe(customDb, menuItemId, variantId, optionId);
  if (!recipe) return null;
  const version = getActiveRecipeVersion(customDb, recipe.id, asOfIso);
  if (!version) return null;

  const lines = flattenRecipeLinesRecursive(customDb, version.id, 1, new Set([recipe.id]), asOfIso);
  const settings = getInventorySettings(customDb);
  const itemMap = new Map((customDb.data.inventoryItems || []).map(i => [i.id, i]));

  let costPaise = 0;
  let hasUntracked = false;
  for (const line of lines) {
    if (!line.trackPerPlate) {
      hasUntracked = true;
      continue;
    }
    const item = itemMap.get(line.inventoryItemId);
    if (!item) continue;
    const unitCost = getEffectiveUnitCostPaise(customDb, item);
    const yieldFactor = (line.usableYieldPct || 100) / 100;
    costPaise += Math.round((line.quantityBase * unitCost) / Math.max(0.01, yieldFactor));
  }
  if (hasUntracked) {
    costPaise += settings.untrackedOverheadPaise;
  }

  return { recipe, version, lines, costPerPortionPaise: costPaise };
}

export function getEffectiveUnitCostPaise(customDb: LocalJsonDb, item: InventoryItemRecord): number {
  const settings = getInventorySettings(customDb);
  if (settings.costingMethod === "fifo") {
    const batches = (customDb.data.stockBatches || [])
      .filter(b => b.inventory_item_id === item.id && b.remaining_base > 0)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (batches.length > 0) {
      return batches[0].unit_cost_per_base_paise;
    }
  }
  return item.weighted_avg_cost_per_base_paise || item.last_purchase_cost_per_base_paise || 0;
}

export function dishAvailabilityKey(menuItemId: string, variantId?: string | null, optionId?: string | null): string {
  return `${menuItemId}::${variantId || ""}::${optionId || ""}`;
}

export interface MenuAvailabilitySnapshot {
  byKey: Map<string, DishAvailabilityDTO>;
  dishes: DishAvailabilityDTO[];
  dishesWithNoRecipe: Array<{ menuItemId: string; variantId?: string | null; name: string; categoryName: string }>;
  autoSoldOutDishes: Array<{ menuItemId: string; variantId?: string | null; name: string; limitingIngredientName: string }>;
  ingredientImpacts: Record<
    string,
    {
      inventoryItemId: string;
      name: string;
      availableBase: number;
      formattedAvailable: string;
      affectedDishes: Array<{ menuItemId: string; name: string; portionsAvailable: number }>;
    }
  >;
}

/**
 * THE ONE availability function used everywhere (Menu, POS, Waiter App, KDS, Guest Portal).
 * Computes live availability directly from ledger + active reservations; caches nothing stale.
 */
export function computeMenuAvailability(
  customDb: LocalJsonDb,
  asOfIso: string = new Date().toISOString()
): MenuAvailabilitySnapshot {
  ensureInventorySeeded(customDb);
  const settings = getInventorySettings(customDb);
  const stockMap = getAllStockSummaries(customDb);
  const itemMap = new Map((customDb.data.inventoryItems || []).map(i => [i.id, i]));
  const catMap = new Map((customDb.data.menuCategories || []).map(c => [c.id, c]));
  const menuItems = (customDb.data.menuItems || []).filter(m => !m.is_deleted && m.is_active !== false);

  const byKey = new Map<string, DishAvailabilityDTO>();
  const dishes: DishAvailabilityDTO[] = [];
  const dishesWithNoRecipe: MenuAvailabilitySnapshot["dishesWithNoRecipe"] = [];
  const autoSoldOutDishes: MenuAvailabilitySnapshot["autoSoldOutDishes"] = [];
  const ingredientImpacts: MenuAvailabilitySnapshot["ingredientImpacts"] = {};

  const evaluateTarget = (
    menuItemId: string,
    variantId: string | null,
    optionId: string | null,
    displayName: string,
    categoryName: string,
    manualSoldOut: boolean
  ): DishAvailabilityDTO => {
    const resolved = resolveRecipeForOrderLine(customDb, menuItemId, variantId, optionId, asOfIso);
    const trackedLines = resolved ? resolved.lines.filter(l => l.trackPerPlate && l.quantityBase > 0) : [];

    if (!resolved || trackedLines.length === 0) {
      dishesWithNoRecipe.push({ menuItemId, variantId, name: displayName, categoryName });
      const dto: DishAvailabilityDTO = {
        menuItemId,
        variantId,
        optionId,
        dishName: displayName,
        categoryName,
        hasRecipe: false,
        manualSoldOut,
        autoSoldOut: false,
        effectiveSoldOut: manualSoldOut,
        portionsAvailable: null,
        limitingIngredientId: null,
        limitingIngredientName: null,
        lowStockBadge: false,
        guestStatusText: manualSoldOut ? "Back soon" : null,
        staffStatusText: manualSoldOut ? "Sold out (manual)" : "Recipe missing"
      };
      byKey.set(dishAvailabilityKey(menuItemId, variantId, optionId), dto);
      dishes.push(dto);
      return dto;
    }

    let minPortions = Number.POSITIVE_INFINITY;
    let limitingItem: InventoryItemRecord | undefined;

    for (const line of trackedLines) {
      const stock = stockMap.get(line.inventoryItemId) || { onHandBase: 0, reservedBase: 0, availableBase: 0 };
      const portions = Math.max(0, Math.floor(stock.availableBase / line.quantityBase));
      if (portions < minPortions) {
        minPortions = portions;
        limitingItem = itemMap.get(line.inventoryItemId);
      }

      // Track shared ingredient impact
      const ing = itemMap.get(line.inventoryItemId);
      if (ing) {
        if (!ingredientImpacts[ing.id]) {
          ingredientImpacts[ing.id] = {
            inventoryItemId: ing.id,
            name: ing.name,
            availableBase: stock.availableBase,
            formattedAvailable: formatBaseQuantity(stock.availableBase, ing.stock_unit, ing.base_unit),
            affectedDishes: []
          };
        }
        ingredientImpacts[ing.id].affectedDishes.push({
          menuItemId,
          name: displayName,
          portionsAvailable: portions
        });
      }
    }

    if (!Number.isFinite(minPortions)) minPortions = 0;

    const autoSoldOut = minPortions <= 0;
    const effectiveSoldOut = manualSoldOut || autoSoldOut;
    const lowStockBadge = !effectiveSoldOut && minPortions <= settings.portionAlertLevel;

    if (autoSoldOut && limitingItem) {
      autoSoldOutDishes.push({
        menuItemId,
        variantId,
        name: displayName,
        limitingIngredientName: limitingItem.name
      });
    }

    const dto: DishAvailabilityDTO = {
      menuItemId,
      variantId,
      optionId,
      dishName: displayName,
      categoryName,
      hasRecipe: true,
      manualSoldOut,
      autoSoldOut,
      effectiveSoldOut,
      portionsAvailable: minPortions,
      limitingIngredientId: limitingItem?.id ?? null,
      limitingIngredientName: limitingItem?.name ?? null,
      lowStockBadge,
      guestStatusText: effectiveSoldOut ? "Back soon" : lowStockBadge ? "Only a few left" : null,
      staffStatusText: manualSoldOut
        ? "Sold out (manual)"
        : autoSoldOut
        ? `Sold out (${limitingItem?.name || "stock"})`
        : lowStockBadge
        ? `${minPortions} left (limited by ${limitingItem?.name || "stock"})`
        : `${minPortions} available`
    };
    byKey.set(dishAvailabilityKey(menuItemId, variantId, optionId), dto);
    dishes.push(dto);
    return dto;
  };

  for (const m of menuItems) {
    const catName = catMap.get(m.category_id)?.name || "Other";
    const variants = (customDb.data.menuVariants || []).filter(v => v.item_id === m.id && v.is_active !== false);
    const manualSoldOut = m.is_sold_out === true;

    const baseDto = evaluateTarget(m.id, null, null, m.name, catName, manualSoldOut);

    if (variants.length > 0) {
      let anyVariantAvailable = false;
      for (const v of variants) {
        const vDto = evaluateTarget(m.id, v.id, null, `${m.name} (${v.name})`, catName, manualSoldOut);
        if (!vDto.effectiveSoldOut) anyVariantAvailable = true;
      }
      // If item itself has no recipe but all variants have recipes and are sold out, mark parent sold out
      if (!baseDto.hasRecipe && variants.some(v => byKey.get(dishAvailabilityKey(m.id, v.id, null))?.hasRecipe)) {
        baseDto.autoSoldOut = !anyVariantAvailable;
        baseDto.effectiveSoldOut = manualSoldOut || !anyVariantAvailable;
        if (baseDto.effectiveSoldOut) baseDto.guestStatusText = "Back soon";
      }
    }
  }

  return { byKey, dishes, dishesWithNoRecipe, autoSoldOutDishes, ingredientImpacts };
}

export interface OrderStockLineInput {
  orderItemId?: string;
  menuItemId: string;
  variantId?: string | null;
  optionId?: string | null;
  itemName: string;
  quantity: number;
  weightGrams?: number;
}

/**
 * Atomically checks and reserves stock for all lines of an order.
 * Totals shared ingredients across all items in the order before reserving.
 */
export function reserveOrderStock(
  customDb: LocalJsonDb,
  params: {
    orderId: string;
    lines: OrderStockLineInput[];
    userId?: string;
    allowOverride?: boolean;
    overrideReason?: string;
  }
): {
  reservedCount: number;
  usedOverride: boolean;
  snapshotsByOrderItemId: Map<string, { recipeVersionId: string; snapshot: any; unitCostPaise: number }>;
} {
  ensureInventorySeeded(customDb);
  const settings = getInventorySettings(customDb);
  const itemMap = new Map((customDb.data.inventoryItems || []).map(i => [i.id, i]));
  const menuMap = new Map((customDb.data.menuItems || []).map(m => [m.id, m]));
  const stockMap = getAllStockSummaries(customDb);

  const requiredByIngredient = new Map<string, number>();
  const perLineBreakdown: Array<{
    line: OrderStockLineInput;
    resolved: ResolvedRecipeResult;
    deductions: Array<{ inventoryItemId: string; qtyBase: number }>;
  }> = [];

  const snapshotsByOrderItemId = new Map<string, { recipeVersionId: string; snapshot: any; unitCostPaise: number }>();

  for (const line of params.lines) {
    const menuItem = menuMap.get(line.menuItemId);
    if (menuItem?.is_sold_out) {
      throw new InsufficientStockError(`${line.itemName} is manually marked sold out.`, []);
    }

    const resolved = resolveRecipeForOrderLine(customDb, line.menuItemId, line.variantId, line.optionId);
    if (!resolved) continue;

    const deductions: Array<{ inventoryItemId: string; qtyBase: number }> = [];
    for (const rLine of resolved.lines) {
      if (!rLine.trackPerPlate) continue;
      let neededBase = rLine.quantityBase * line.quantity;
      // Weight-based item deducts ordered weight directly
      if (menuItem?.by_weight && line.weightGrams && line.weightGrams > 0 && resolved.lines.length === 1) {
        neededBase = Math.round(line.weightGrams * line.quantity);
      }
      if (neededBase <= 0) continue;
      deductions.push({ inventoryItemId: rLine.inventoryItemId, qtyBase: neededBase });
      requiredByIngredient.set(
        rLine.inventoryItemId,
        (requiredByIngredient.get(rLine.inventoryItemId) || 0) + neededBase
      );
    }

    perLineBreakdown.push({ line, resolved, deductions });
    if (line.orderItemId) {
      snapshotsByOrderItemId.set(line.orderItemId, {
        recipeVersionId: resolved.version.id,
        snapshot: resolved.lines,
        unitCostPaise: resolved.costPerPortionPaise
      });
    }
  }

  // Check total availability per ingredient
  const shortItems: StockShortageDetail[] = [];
  for (const [ingId, reqBase] of requiredByIngredient.entries()) {
    const summary = stockMap.get(ingId) || { onHandBase: 0, reservedBase: 0, availableBase: 0 };
    if (summary.availableBase < reqBase) {
      const ing = itemMap.get(ingId);
      // Compute partial portions for the first matching line
      const firstLine = perLineBreakdown.find(b => b.deductions.some(d => d.inventoryItemId === ingId));
      const perPortion = firstLine?.deductions.find(d => d.inventoryItemId === ingId)?.qtyBase
        ? Math.round(firstLine.deductions.find(d => d.inventoryItemId === ingId)!.qtyBase / Math.max(1, firstLine.line.quantity))
        : reqBase;
      const availablePortions = perPortion > 0 ? Math.max(0, Math.floor(summary.availableBase / perPortion)) : 0;

      shortItems.push({
        inventoryItemId: ingId,
        ingredientName: ing?.name || ingId,
        requiredBase: reqBase,
        availableBase: summary.availableBase,
        menuItemId: firstLine?.line.menuItemId,
        itemName: firstLine?.line.itemName,
        requestedPortions: firstLine?.line.quantity,
        availablePortions
      });
    }
  }

  const canOverride = Boolean(params.allowOverride && settings.allowNegativeOverride && params.overrideReason?.trim());
  if (shortItems.length > 0 && !canOverride) {
    const msg = shortItems
      .map(s =>
        s.availablePortions && s.availablePortions > 0 && s.requestedPortions
          ? `Only ${s.availablePortions} plate(s) of ${s.itemName} available (limited by ${s.ingredientName})`
          : `Out of stock: ${s.ingredientName}`
      )
      .join("; ");
    throw new InsufficientStockError(msg, shortItems);
  }

  // Commit reservations atomically
  const now = new Date().toISOString();
  let reservedCount = 0;
  for (const b of perLineBreakdown) {
    for (const d of b.deductions) {
      customDb.data.stockReservations!.push({
        id: crypto.randomUUID(),
        order_id: params.orderId,
        order_item_id: b.line.orderItemId ?? null,
        inventory_item_id: d.inventoryItemId,
        location_id: "main_store",
        quantity_base: d.qtyBase,
        status: "active",
        is_override: shortItems.some(s => s.inventoryItemId === d.inventoryItemId),
        override_reason: canOverride ? params.overrideReason!.trim() : null,
        created_by: params.userId ?? null,
        created_at: now,
        updated_at: now
      });
      reservedCount++;
    }
  }

  return { reservedCount, usedOverride: shortItems.length > 0 && canOverride, snapshotsByOrderItemId };
}

export function releaseOrderStock(customDb: LocalJsonDb, orderId: string, reason = "order_cancelled"): number {
  ensureInventorySeeded(customDb);
  const now = new Date().toISOString();
  let released = 0;
  for (const res of customDb.data.stockReservations || []) {
    if (res.order_id === orderId && res.status === "active") {
      res.status = "released";
      res.override_reason = res.override_reason || reason;
      res.updated_at = now;
      released++;
    }
  }
  return released;
}

export function adjustOrderReservation(
  customDb: LocalJsonDb,
  params: {
    orderId: string;
    newLines: OrderStockLineInput[];
    userId?: string;
    allowOverride?: boolean;
    overrideReason?: string;
  }
) {
  // Snapshot existing active reservations so we can restore if the new check fails
  const activeSnapshot = (customDb.data.stockReservations || [])
    .filter(r => r.order_id === params.orderId && r.status === "active")
    .map(r => ({ ...r }));

  releaseOrderStock(customDb, params.orderId, "order_edited");
  try {
    return reserveOrderStock(customDb, {
      orderId: params.orderId,
      lines: params.newLines,
      userId: params.userId,
      allowOverride: params.allowOverride,
      overrideReason: params.overrideReason
    });
  } catch (err) {
    // Restore previous reservations on failure
    const now = new Date().toISOString();
    for (const old of activeSnapshot) {
      const target = customDb.data.stockReservations?.find(r => r.id === old.id);
      if (target) {
        target.status = "active";
        target.updated_at = now;
      }
    }
    throw err;
  }
}

export function consumeOrderStock(
  customDb: LocalJsonDb,
  params: { orderId: string; userId?: string; entryType?: "consumption" | "staff_meal" | "complimentary" }
): number {
  ensureInventorySeeded(customDb);
  const now = new Date().toISOString();
  const itemMap = new Map((customDb.data.inventoryItems || []).map(i => [i.id, i]));
  const activeReservations = (customDb.data.stockReservations || []).filter(
    r => r.order_id === params.orderId && r.status === "active"
  );
  if (activeReservations.length === 0) return 0;

  let consumed = 0;
  for (const res of activeReservations) {
    res.status = "consumed";
    res.updated_at = now;

    const item = itemMap.get(res.inventory_item_id);
    const fallbackUnitCost = item ? getEffectiveUnitCostPaise(customDb, item) : 0;

    // FEFO batch deduction if batches exist
    let remainingToDeduct = res.quantity_base;
    const batches = (customDb.data.stockBatches || [])
      .filter(b => b.inventory_item_id === res.inventory_item_id && b.remaining_base > 0)
      .sort((a, b) => {
        if (a.expiry_date && b.expiry_date) return a.expiry_date.localeCompare(b.expiry_date);
        if (a.expiry_date) return -1;
        if (b.expiry_date) return 1;
        return a.created_at.localeCompare(b.created_at);
      });

    for (const batch of batches) {
      if (remainingToDeduct <= 0) break;
      const take = Math.min(remainingToDeduct, batch.remaining_base);
      batch.remaining_base -= take;
      remainingToDeduct -= take;
      appendStockLedger(customDb, {
        inventory_item_id: res.inventory_item_id,
        location_id: res.location_id,
        entry_type: params.entryType || "consumption",
        quantity_base: -take,
        cost_per_base_paise: batch.unit_cost_per_base_paise,
        total_cost_paise: take * batch.unit_cost_per_base_paise,
        reference_type: "order",
        reference_id: params.orderId,
        batch_id: batch.id,
        reason: res.override_reason || null,
        is_override: res.is_override,
        created_by: params.userId ?? null,
        created_at: now
      });
      consumed++;
    }

    if (remainingToDeduct > 0) {
      appendStockLedger(customDb, {
        inventory_item_id: res.inventory_item_id,
        location_id: res.location_id,
        entry_type: params.entryType || "consumption",
        quantity_base: -remainingToDeduct,
        cost_per_base_paise: fallbackUnitCost,
        total_cost_paise: remainingToDeduct * fallbackUnitCost,
        reference_type: "order",
        reference_id: params.orderId,
        batch_id: null,
        reason: res.override_reason || null,
        is_override: res.is_override,
        created_by: params.userId ?? null,
        created_at: now
      });
      consumed++;
    }
  }

  return consumed;
}

export function deductRoomItemOnDelivery(
  customDb: LocalJsonDb,
  params: { roomItemName: string; quantity: number; referenceId: string; userId?: string; reason?: string }
): boolean {
  ensureInventorySeeded(customDb);
  const needle = params.roomItemName.trim().toLowerCase();
  const item = (customDb.data.inventoryItems || []).find(
    i =>
      i.is_active &&
      (i.name.toLowerCase() === needle ||
        needle.includes(i.name.toLowerCase()) ||
        i.name.toLowerCase().includes(needle))
  );
  if (!item || params.quantity <= 0) return false;

  const qtyBase = Math.round(params.quantity);
  const unitCost = getEffectiveUnitCostPaise(customDb, item);
  appendStockLedger(customDb, {
    inventory_item_id: item.id,
    location_id: "main_store",
    entry_type: "consumption",
    quantity_base: -qtyBase,
    cost_per_base_paise: unitCost,
    total_cost_paise: qtyBase * unitCost,
    reference_type: "room_delivery",
    reference_id: params.referenceId,
    reason: params.reason || `Room delivery: ${params.roomItemName}`,
    is_override: false,
    created_by: params.userId ?? null
  });
  return true;
}

export function postPurchaseReceipt(
  customDb: LocalJsonDb,
  receiptId: string,
  userId?: string
): { receipt: PurchaseReceiptRecord; priceJumps: Array<{ itemName: string; changePct: number }> } {
  ensureInventorySeeded(customDb);
  const settings = getInventorySettings(customDb);
  const receipt = customDb.data.purchaseReceipts?.find(r => r.id === receiptId);
  if (!receipt) throw new Error("Purchase receipt not found.");
  if (receipt.status === "posted") throw new Error("Purchase receipt is already posted.");

  const lines = (customDb.data.purchaseLines || []).filter(l => l.purchase_receipt_id === receipt.id);
  if (lines.length === 0) throw new Error("Purchase receipt has no lines.");

  const now = new Date().toISOString();
  const priceJumps: Array<{ itemName: string; changePct: number }> = [];

  for (const line of lines) {
    const item = customDb.data.inventoryItems?.find(i => i.id === line.inventory_item_id);
    if (!item) continue;

    const currentStock = getIngredientStockSummary(customDb, item.id);
    const existingQty = Math.max(0, currentStock.onHandBase);
    const newUnitCostPerBase = Math.round(line.line_total_paise / Math.max(1, line.quantity_base));

    // Weighted average cost calculation
    const prevAvg = item.weighted_avg_cost_per_base_paise || 0;
    const newAvg =
      existingQty + line.quantity_base > 0
        ? Math.round(
            (existingQty * prevAvg + line.quantity_base * newUnitCostPerBase) /
              (existingQty + line.quantity_base)
          )
        : newUnitCostPerBase;

    // Price jump check
    if (item.last_purchase_cost_per_base_paise > 0) {
      const changePct = Math.round(
        ((newUnitCostPerBase - item.last_purchase_cost_per_base_paise) /
          item.last_purchase_cost_per_base_paise) *
          100
      );
      const flagged = changePct >= settings.priceJumpAlertPct;
      customDb.data.ingredientPriceHistory!.push({
        id: crypto.randomUUID(),
        inventory_item_id: item.id,
        supplier_id: receipt.supplier_id ?? null,
        purchase_receipt_id: receipt.id,
        previous_cost_per_base_paise: item.last_purchase_cost_per_base_paise,
        new_cost_per_base_paise: newUnitCostPerBase,
        change_pct: changePct,
        flagged_jump: flagged,
        recorded_at: now
      });
      if (flagged) {
        priceJumps.push({ itemName: item.name, changePct });
      }
    }

    item.weighted_avg_cost_per_base_paise = newAvg;
    item.last_purchase_cost_per_base_paise = newUnitCostPerBase;
    item.updated_at = now;

    // Create batch
    const batchId = crypto.randomUUID();
    customDb.data.stockBatches!.push({
      id: batchId,
      inventory_item_id: item.id,
      location_id: "main_store",
      batch_code: line.batch_code ?? receipt.bill_number ?? receipt.receipt_number,
      expiry_date: line.expiry_date ?? null,
      received_base: line.quantity_base,
      remaining_base: line.quantity_base,
      unit_cost_per_base_paise: newUnitCostPerBase,
      purchase_receipt_id: receipt.id,
      created_at: now
    });

    // Append purchase ledger row
    appendStockLedger(customDb, {
      inventory_item_id: item.id,
      location_id: "main_store",
      entry_type: "purchase",
      quantity_base: line.quantity_base,
      cost_per_base_paise: newUnitCostPerBase,
      total_cost_paise: line.line_total_paise,
      reference_type: "purchase_receipt",
      reference_id: receipt.id,
      batch_id: batchId,
      reason: `Purchase ${receipt.receipt_number}`,
      is_override: false,
      created_by: userId ?? receipt.received_by ?? null,
      created_at: now
    });
  }

  // Update supplier balance owed if unpaid/partly
  const unpaidPaise = Math.max(0, receipt.total_paise - receipt.paid_amount_paise);
  if (receipt.supplier_id && unpaidPaise > 0) {
    const supplier = customDb.data.suppliers?.find(s => s.id === receipt.supplier_id);
    if (supplier) {
      supplier.balance_owed_paise += unpaidPaise;
      supplier.updated_at = now;
    }
  }

  // Create ONE linked ExpenseRecord in Expenses & P&L ("Cost of Goods / Inventory") with zero double counting
  if (!receipt.expense_id) {
    if (!customDb.data.expenseCategories) customDb.data.expenseCategories = [];
    let cogsCat = customDb.data.expenseCategories.find(c => c.name.toLowerCase().includes("cost of goods"));
    if (!cogsCat) {
      cogsCat = customDb.createExpenseCategory("Cost of Goods / Inventory", "Inventory purchases linked to stock receipts");
    }
    const supplier = receipt.supplier_id
      ? customDb.data.suppliers?.find(s => s.id === receipt.supplier_id)
      : undefined;
    const expense = customDb.createExpense({
      categoryId: cogsCat.id,
      vendorName: supplier?.name || "Inventory Supplier",
      date: receipt.receipt_date || formatIstDateIso(),
      amountPaise: receipt.total_paise,
      gstPaise: receipt.tax_paise || 0,
      paymentMode: receipt.payment_status === "paid" ? "cash" : "bank_transfer",
      description: `Inventory Purchase ${receipt.receipt_number}${receipt.bill_number ? ` (Bill ${receipt.bill_number})` : ""}`,
      createdBy: userId || receipt.received_by || "system"
    });
    receipt.expense_id = expense.id;
  }

  receipt.status = "posted";
  receipt.updated_at = now;
  return { receipt, priceJumps };
}

export function buildInventoryItemDTO(customDb: LocalJsonDb, item: InventoryItemRecord): InventoryItemDTO {
  const cat = (customDb.data.inventoryCategories || []).find(c => c.id === item.category_id);
  const supplier = item.default_supplier_id
    ? (customDb.data.suppliers || []).find(s => s.id === item.default_supplier_id)
    : undefined;
  const summary = getIngredientStockSummary(customDb, item.id);
  const unitCost = getEffectiveUnitCostPaise(customDb, item);
  const status: InventoryItemDTO["status"] =
    summary.availableBase < 0
      ? "negative"
      : summary.availableBase === 0
      ? "out"
      : item.reorder_level_base > 0 && summary.availableBase <= item.reorder_level_base
      ? "low"
      : "ok";

  return {
    id: item.id,
    code: item.code,
    name: item.name,
    categoryId: item.category_id,
    categoryName: cat?.name || "Other",
    stockUnit: item.stock_unit,
    baseUnit: item.base_unit,
    purchaseUnit: item.purchase_unit ?? null,
    purchaseConversionBase: item.purchase_conversion_base ?? null,
    reorderLevelBase: item.reorder_level_base,
    safetyStockBase: item.safety_stock_base,
    shelfLifeDays: item.shelf_life_days ?? null,
    storagePlace: item.storage_place ?? null,
    defaultSupplierId: item.default_supplier_id ?? null,
    defaultSupplierName: supplier?.name ?? null,
    usableYieldPct: item.usable_yield_pct,
    trackPerPlate: item.track_per_plate,
    requiresExpiry: item.requires_expiry,
    isActive: item.is_active,
    onHandBase: summary.onHandBase,
    reservedBase: summary.reservedBase,
    availableBase: summary.availableBase,
    weightedAvgCostPerBasePaise: item.weighted_avg_cost_per_base_paise,
    lastPurchaseCostPerBasePaise: item.last_purchase_cost_per_base_paise,
    stockValuePaise: Math.max(0, summary.onHandBase) * unitCost,
    status,
    linkedRoomItemId: item.linked_room_item_id ?? null,
    notes: item.notes ?? null
  };
}
