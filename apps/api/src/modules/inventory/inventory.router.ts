import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { requireAuth } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { formatIstDateIso } from "../../utils/ist.js";
import { generatePdfFromHtml } from "../printing/pdf-generator.service.js";
import { ensureInventorySeeded } from "./inventory.seed.js";
import { toBaseUnitInteger, formatBaseQuantity } from "./inventory.units.js";
import {
  appendStockLedger,
  buildInventoryItemDTO,
  computeMenuAvailability,
  getAllStockSummaries,
  getEffectiveUnitCostPaise,
  getIngredientStockSummary,
  getInventorySettings,
  postPurchaseReceipt,
  resolveRecipeForOrderLine
} from "./inventory.engine.js";
import { reconcileInventoryAlerts } from "./inventory.alerts.js";

const CSV_BOM = "\uFEFF";

function csvCell(val: unknown): string {
  return `"${String(val ?? "").replace(/"/g, '""')}"`;
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const inventoryRouter = Router();

inventoryRouter.use(requireAuth);

function canCookDoStockOps(req: Request): boolean {
  if (req.user?.role !== "cook") return false;
  if (req.user.leadCook) return true;
  return getInventorySettings(db).allowCookStockOps === true;
}

function requireInventoryView(req: Request, res: Response, next: NextFunction) {
  const role = req.user?.role;
  if (role === "owner" || role === "manager" || canCookDoStockOps(req)) {
    return next();
  }
  return res.status(403).json({
    error: "Forbidden",
    message: "You do not have access to Inventory."
  });
}

function requireInventoryStockWrite(req: Request, res: Response, next: NextFunction) {
  const role = req.user?.role;
  if (role === "owner" || role === "manager" || canCookDoStockOps(req)) {
    return next();
  }
  return res.status(403).json({
    error: "Forbidden",
    message: "You do not have permission to modify stock."
  });
}

function requireInventoryManage(req: Request, res: Response, next: NextFunction) {
  const role = req.user?.role;
  if (role === "owner" || role === "manager") {
    return next();
  }
  return res.status(403).json({
    error: "Forbidden",
    message: "Only Owner or Manager can manage recipes, costs, suppliers, or inventory settings."
  });
}

// 1. Dashboard Summary
inventoryRouter.get("/dashboard", requireInventoryView, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const items = (db.data.inventoryItems || []).filter(i => i.is_active);
  const dtos = items.map(i => buildInventoryItemDTO(db, i));
  const availability = computeMenuAvailability(db);

  const lowStockCount = dtos.filter(d => d.status === "low").length;
  const outOfStockCount = dtos.filter(d => d.status === "out" || d.status === "negative").length;
  const totalStockValuePaise = dtos.reduce((s, d) => s + d.stockValuePaise, 0);

  const today = formatIstDateIso();
  const todayFoodCostPaise = (db.data.stockLedger || [])
    .filter(
      l =>
        l.created_at.slice(0, 10) === today &&
        (l.entry_type === "consumption" || l.entry_type === "staff_meal" || l.entry_type === "complimentary")
    )
    .reduce((s, l) => s + Math.abs(l.total_cost_paise || 0), 0);

  const todayWastagePaise = (db.data.wastageRecords || [])
    .filter(w => w.created_at.slice(0, 10) === today)
    .reduce((s, w) => s + (w.cost_paise || 0), 0);

  res.json({
    cards: {
      lowStockCount,
      outOfStockCount,
      totalStockValuePaise,
      todayFoodCostPaise,
      todayWastagePaise,
      missingRecipesCount: availability.dishesWithNoRecipe.length,
      autoSoldOutCount: availability.autoSoldOutDishes.length
    },
    alerts: db.data.inventoryAlerts || [],
    categories: db.data.inventoryCategories || []
  });
});

// 2. Items & Categories
inventoryRouter.get("/items", requireInventoryView, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const isCook = req.user?.role === "cook";
  const items = (db.data.inventoryItems || []).map(i => {
    const dto = buildInventoryItemDTO(db, i);
    if (isCook) {
      // Cooks never see costs
      return {
        ...dto,
        weightedAvgCostPerBasePaise: 0,
        lastPurchaseCostPerBasePaise: 0,
        stockValuePaise: 0
      };
    }
    return dto;
  });
  res.json({
    items,
    categories: db.data.inventoryCategories || [],
    unitConversions: db.data.unitConversions || []
  });
});

inventoryRouter.post("/items", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const b = req.body || {};
  if (!b.name || !b.categoryId || !b.stockUnit || !b.baseUnit) {
    return res.status(400).json({ error: "name, categoryId, stockUnit, and baseUnit are required." });
  }
  const now = new Date().toISOString();
  const code = (b.code || String(b.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")).replace(/^-|-$/g, "");
  const rec = {
    id: `inv_item_${crypto.randomUUID().slice(0, 8)}`,
    code: `${code}-${crypto.randomUUID().slice(0, 4)}`,
    name: String(b.name).trim(),
    category_id: String(b.categoryId),
    stock_unit: b.stockUnit,
    base_unit: b.baseUnit,
    purchase_unit: b.purchaseUnit || null,
    purchase_conversion_base: b.purchaseConversionBase ? Math.round(Number(b.purchaseConversionBase)) : null,
    reorder_level_base: Math.max(0, Math.round(Number(b.reorderLevelBase || 0))),
    safety_stock_base: Math.max(0, Math.round(Number(b.safetyStockBase || 0))),
    shelf_life_days: b.shelfLifeDays ? Number(b.shelfLifeDays) : null,
    storage_place: b.storagePlace || null,
    default_supplier_id: b.defaultSupplierId || null,
    usable_yield_pct: Math.min(100, Math.max(1, Math.round(Number(b.usableYieldPct ?? 100)))),
    track_per_plate: b.trackPerPlate !== false,
    requires_expiry: Boolean(b.requiresExpiry),
    is_active: b.isActive !== false,
    linked_room_item_id: b.linkedRoomItemId || null,
    notes: b.notes || null,
    weighted_avg_cost_per_base_paise: 0,
    last_purchase_cost_per_base_paise: 0,
    created_at: now,
    updated_at: now
  };
  db.data.inventoryItems!.push(rec);
  logAudit({
    userId: req.user?.id,
    action: "inventory:item_created",
    entityType: "inventory_item",
    entityId: rec.id,
    afterState: rec,
    ipAddress: req.ip
  });
  db.save();
  res.status(201).json({ success: true, item: buildInventoryItemDTO(db, rec) });
});

inventoryRouter.patch("/items/:id", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const item = db.data.inventoryItems?.find(i => i.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Inventory item not found." });
  const b = req.body || {};
  if (b.name !== undefined) item.name = String(b.name).trim();
  if (b.categoryId !== undefined) item.category_id = String(b.categoryId);
  if (b.purchaseUnit !== undefined) item.purchase_unit = b.purchaseUnit || null;
  if (b.purchaseConversionBase !== undefined) item.purchase_conversion_base = b.purchaseConversionBase ? Math.round(Number(b.purchaseConversionBase)) : null;
  if (b.reorderLevelBase !== undefined) item.reorder_level_base = Math.max(0, Math.round(Number(b.reorderLevelBase)));
  if (b.safetyStockBase !== undefined) item.safety_stock_base = Math.max(0, Math.round(Number(b.safetyStockBase)));
  if (b.shelfLifeDays !== undefined) item.shelf_life_days = b.shelfLifeDays ? Number(b.shelfLifeDays) : null;
  if (b.storagePlace !== undefined) item.storage_place = b.storagePlace || null;
  if (b.defaultSupplierId !== undefined) item.default_supplier_id = b.defaultSupplierId || null;
  if (b.usableYieldPct !== undefined) item.usable_yield_pct = Math.min(100, Math.max(1, Math.round(Number(b.usableYieldPct))));
  if (b.trackPerPlate !== undefined) item.track_per_plate = Boolean(b.trackPerPlate);
  if (b.requiresExpiry !== undefined) item.requires_expiry = Boolean(b.requiresExpiry);
  if (b.isActive !== undefined) item.is_active = Boolean(b.isActive);
  item.updated_at = new Date().toISOString();
  reconcileInventoryAlerts(db);
  db.save();
  res.json({ success: true, item: buildInventoryItemDTO(db, item) });
});

// 3. Availability & Impact View
inventoryRouter.get("/availability", requireInventoryView, (_req: Request, res: Response) => {
  const snap = computeMenuAvailability(db);
  res.json({
    dishes: snap.dishes,
    dishesWithNoRecipe: snap.dishesWithNoRecipe,
    autoSoldOutDishes: snap.autoSoldOutDishes,
    ingredientImpacts: Object.values(snap.ingredientImpacts)
  });
});

// 4. Recipes (Versioned + Costing + CSV Import/Export)
inventoryRouter.get("/recipes", requireInventoryManage, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const recipes = (db.data.recipes || []).map(r => {
    const menuItem = db.findMenuItemById(r.menu_item_id);
    const variant = r.variant_id ? db.data.menuVariants?.find(v => v.id === r.variant_id) : undefined;
    const sellingPricePaise = variant ? variant.price_paise : menuItem?.price_paise || 0;
    const resolved = resolveRecipeForOrderLine(db, r.menu_item_id, r.variant_id, r.option_id);
    const costPerPortionPaise = resolved?.costPerPortionPaise || 0;
    const marginPaise = sellingPricePaise - costPerPortionPaise;
    const foodCostPct = sellingPricePaise > 0 ? Math.round((costPerPortionPaise / sellingPricePaise) * 1000) / 10 : 0;
    const versions = (db.data.recipeVersions || []).filter(v => v.recipe_id === r.id);
    const latestVersion = versions.sort((a, b) => b.version_number - a.version_number)[0];
    const rawLines = latestVersion
      ? (db.data.recipeLines || []).filter(l => l.recipe_version_id === latestVersion.id)
      : [];

    return {
      ...r,
      sellingPricePaise,
      costPerPortionPaise,
      marginPaise,
      foodCostPct,
      versionNumber: latestVersion?.version_number || 1,
      effectiveFrom: latestVersion?.effective_from || r.created_at,
      lines: rawLines.map(l => {
        const ing = l.inventory_item_id ? db.data.inventoryItems?.find(i => i.id === l.inventory_item_id) : undefined;
        return {
          ...l,
          ingredientName: ing?.name || l.sub_recipe_id || "Unknown",
          baseUnit: ing?.base_unit || "piece"
        };
      })
    };
  });

  const availability = computeMenuAvailability(db);
  res.json({
    recipes,
    dishesWithNoRecipe: availability.dishesWithNoRecipe
  });
});

inventoryRouter.post("/recipes", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const { menuItemId, variantId = null, optionId = null, isSubRecipe = false, lines, notes, effectiveFrom } = req.body || {};
  if (!menuItemId || !Array.isArray(lines) || lines.length === 0) {
    return res.status(400).json({ error: "menuItemId and at least one recipe line are required." });
  }
  const menuItem = db.findMenuItemById(String(menuItemId));
  if (!menuItem && !isSubRecipe) {
    return res.status(404).json({ error: "Menu item not found." });
  }

  const now = new Date().toISOString();
  let recipe = (db.data.recipes || []).find(
    r => r.menu_item_id === menuItemId && (r.variant_id || null) === (variantId || null) && (r.option_id || null) === (optionId || null)
  );
  if (!recipe) {
    const variant = variantId ? db.data.menuVariants?.find(v => v.id === variantId) : undefined;
    recipe = {
      id: `rec_${crypto.randomUUID().slice(0, 8)}`,
      menu_item_id: String(menuItemId),
      variant_id: variantId || null,
      option_id: optionId || null,
      name: variant ? `${menuItem?.name || menuItemId} (${variant.name})` : menuItem?.name || String(menuItemId),
      is_sub_recipe: Boolean(isSubRecipe),
      is_active: true,
      needs_confirm: false,
      created_at: now,
      updated_at: now
    };
    db.data.recipes!.push(recipe);
  } else {
    recipe.needs_confirm = false;
    recipe.updated_at = now;
  }

  const existingVersions = (db.data.recipeVersions || []).filter(v => v.recipe_id === recipe!.id);
  const nextVerNum = existingVersions.reduce((m, v) => Math.max(m, v.version_number), 0) + 1;
  const versionId = `recv_${crypto.randomUUID().slice(0, 8)}`;

  db.data.recipeVersions!.push({
    id: versionId,
    recipe_id: recipe.id,
    version_number: nextVerNum,
    effective_from: effectiveFrom || now,
    created_by: req.user?.id || null,
    notes: notes || null,
    created_at: now
  });

  for (const l of lines) {
    const item = l.inventoryItemId ? db.data.inventoryItems?.find(i => i.id === l.inventoryItemId) : undefined;
    const qtyBase = item && l.unit
      ? toBaseUnitInteger(Number(l.quantity), String(l.unit), item, db.data.unitConversions || [])
      : Math.round(Number(l.quantityBase || l.quantity));
    if (qtyBase <= 0) {
      return res.status(400).json({ error: "Recipe line quantity must be greater than 0." });
    }
    db.data.recipeLines!.push({
      id: crypto.randomUUID(),
      recipe_version_id: versionId,
      inventory_item_id: l.inventoryItemId || null,
      sub_recipe_id: l.subRecipeId || null,
      quantity_base: qtyBase,
      unit_label: l.unit || item?.base_unit || "g",
      needs_confirm: false
    });
  }

  logAudit({
    userId: req.user?.id,
    action: "inventory:recipe_saved",
    entityType: "recipe",
    entityId: recipe.id,
    afterState: { versionNumber: nextVerNum, linesCount: lines.length },
    ipAddress: req.ip
  });
  reconcileInventoryAlerts(db);
  db.save();
  res.status(201).json({ success: true, recipeId: recipe.id, versionNumber: nextVerNum });
});

inventoryRouter.get("/recipes/csv-export", requireInventoryManage, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const rows = [["menu_item_code", "variant_code", "ingredient_code", "quantity", "unit"].join(",")];
  const itemMap = new Map((db.data.inventoryItems || []).map(i => [i.id, i]));
  for (const r of db.data.recipes || []) {
    const mi = db.findMenuItemById(r.menu_item_id);
    const vr = r.variant_id ? db.data.menuVariants?.find(v => v.id === r.variant_id) : undefined;
    const vers = (db.data.recipeVersions || []).filter(v => v.recipe_id === r.id).sort((a, b) => b.version_number - a.version_number)[0];
    if (!vers) continue;
    const lines = (db.data.recipeLines || []).filter(l => l.recipe_version_id === vers.id);
    for (const l of lines) {
      const ing = l.inventory_item_id ? itemMap.get(l.inventory_item_id) : undefined;
      if (!ing) continue;
      rows.push([mi?.code || r.menu_item_id, vr?.code || "", ing.code, String(l.quantity_base), ing.base_unit].join(","));
    }
  }
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="recipes.csv"');
  res.send(rows.join("\n"));
});

inventoryRouter.post("/recipes/csv-import", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const { csvText, dryRun = true } = req.body || {};
  if (!csvText || typeof csvText !== "string") {
    return res.status(400).json({ error: "csvText is required." });
  }
  const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const errors: string[] = [];
  const parsed: Array<{ menuItemId: string; variantId: string | null; inventoryItemId: string; qtyBase: number; unit: string }> = [];

  for (let idx = 0; idx < lines.length; idx++) {
    if (idx === 0 && lines[idx].toLowerCase().startsWith("menu_item")) continue;
    const [menuCode, variantCode, ingCode, qtyStr, unit] = lines[idx].split(",").map(s => (s || "").trim());
    const mi = db.data.menuItems.find(m => m.code === menuCode || m.id === menuCode);
    if (!mi) {
      errors.push(`Line ${idx + 1}: Unknown menu item "${menuCode}"`);
      continue;
    }
    const vr = variantCode ? db.data.menuVariants?.find(v => v.item_id === mi.id && (v.code === variantCode || v.id === variantCode)) : undefined;
    if (variantCode && !vr) {
      errors.push(`Line ${idx + 1}: Unknown variant "${variantCode}"`);
      continue;
    }
    const ing = db.data.inventoryItems?.find(i => i.code === ingCode || i.id === ingCode);
    if (!ing) {
      errors.push(`Line ${idx + 1}: Unknown ingredient "${ingCode}"`);
      continue;
    }
    try {
      const qtyBase = toBaseUnitInteger(Number(qtyStr), unit || ing.base_unit, ing, db.data.unitConversions || []);
      if (qtyBase <= 0) throw new Error("Quantity must be > 0");
      parsed.push({ menuItemId: mi.id, variantId: vr?.id || null, inventoryItemId: ing.id, qtyBase, unit: ing.base_unit });
    } catch (e: any) {
      errors.push(`Line ${idx + 1}: ${e.message}`);
    }
  }

  if (dryRun || errors.length > 0) {
    return res.json({ dryRun: true, validRows: parsed.length, errors });
  }

  // Group by target and save
  const groups = new Map<string, typeof parsed>();
  for (const row of parsed) {
    const k = `${row.menuItemId}::${row.variantId || ""}`;
    const arr = groups.get(k) || [];
    arr.push(row);
    groups.set(k, arr);
  }
  const now = new Date().toISOString();
  for (const [, grp] of groups.entries()) {
    const first = grp[0];
    const mi = db.findMenuItemById(first.menuItemId)!;
    let rec = db.data.recipes!.find(r => r.menu_item_id === first.menuItemId && (r.variant_id || null) === first.variantId && !r.option_id);
    if (!rec) {
      rec = {
        id: `rec_${crypto.randomUUID().slice(0, 8)}`,
        menu_item_id: first.menuItemId,
        variant_id: first.variantId,
        option_id: null,
        name: mi.name,
        is_sub_recipe: false,
        is_active: true,
        needs_confirm: false,
        created_at: now,
        updated_at: now
      };
      db.data.recipes!.push(rec);
    }
    const verId = `recv_${crypto.randomUUID().slice(0, 8)}`;
    const nextVer = (db.data.recipeVersions || []).filter(v => v.recipe_id === rec!.id).length + 1;
    db.data.recipeVersions!.push({ id: verId, recipe_id: rec.id, version_number: nextVer, effective_from: now, created_by: req.user?.id || null, created_at: now });
    for (const r of grp) {
      db.data.recipeLines!.push({ id: crypto.randomUUID(), recipe_version_id: verId, inventory_item_id: r.inventoryItemId, sub_recipe_id: null, quantity_base: r.qtyBase, unit_label: r.unit, needs_confirm: false });
    }
  }
  reconcileInventoryAlerts(db);
  db.save();
  res.json({ dryRun: false, importedRecipes: groups.size, importedLines: parsed.length, errors: [] });
});

/** Removes the specified recipes along with their versions and ingredient/sub-recipe lines. */
function deleteRecipesByIds(targetRecipeIds: Set<string>): number {
  const existing = db.data.recipes || [];
  if (targetRecipeIds.size === 0 || existing.length === 0) return 0;

  const removedIds = new Set<string>();
  db.data.recipes = existing.filter(r => {
    if (targetRecipeIds.has(r.id)) {
      removedIds.add(r.id);
      return false;
    }
    return true;
  });

  if (removedIds.size === 0) return 0;

  const removedVersionIds = new Set<string>();
  db.data.recipeVersions = (db.data.recipeVersions || []).filter(v => {
    if (removedIds.has(v.recipe_id)) {
      removedVersionIds.add(v.id);
      return false;
    }
    return true;
  });

  db.data.recipeLines = (db.data.recipeLines || []).filter(
    l => !removedVersionIds.has(l.recipe_version_id) && !(l.sub_recipe_id && removedIds.has(l.sub_recipe_id))
  );

  return removedIds.size;
}

inventoryRouter.delete("/recipes", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const allIds = new Set((db.data.recipes || []).map(r => r.id));
  const deletedCount = deleteRecipesByIds(allIds);

  if (deletedCount > 0) {
    logAudit({
      userId: req.user?.id,
      action: "inventory:recipes_cleared_all",
      entityType: "recipe",
      entityId: "all",
      afterState: { deletedCount },
      ipAddress: req.ip
    });
    reconcileInventoryAlerts(db);
    db.save();
  }

  res.json({ success: true, deletedCount });
});

inventoryRouter.delete("/recipes/:id", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const recipeId = String(req.params.id);
  const target = (db.data.recipes || []).find(r => r.id === recipeId);
  if (!target) {
    return res.status(404).json({ error: "Recipe not found." });
  }

  deleteRecipesByIds(new Set([recipeId]));
  logAudit({
    userId: req.user?.id,
    action: "inventory:recipe_deleted",
    entityType: "recipe",
    entityId: recipeId,
    beforeState: { menuItemId: target.menu_item_id, name: target.name },
    ipAddress: req.ip
  });
  reconcileInventoryAlerts(db);
  db.save();

  res.json({ success: true, deletedId: recipeId });
});

// 5. Purchases & Suppliers
inventoryRouter.get("/suppliers", requireInventoryManage, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  res.json({ suppliers: db.data.suppliers || [], payments: db.data.supplierPayments || [] });
});

inventoryRouter.post("/suppliers", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const { name, phone, itemsSupplied, paymentTerms, notes } = req.body || {};
  if (!name) return res.status(400).json({ error: "Supplier name is required." });
  const now = new Date().toISOString();
  const rec = {
    id: `sup_${crypto.randomUUID().slice(0, 8)}`,
    name: String(name).trim(),
    phone: phone || null,
    items_supplied: itemsSupplied || null,
    payment_terms: paymentTerms || null,
    balance_owed_paise: 0,
    notes: notes || null,
    is_active: true,
    created_at: now,
    updated_at: now
  };
  db.data.suppliers!.push(rec);
  db.save();
  res.status(201).json({ success: true, supplier: rec });
});

inventoryRouter.post("/suppliers/:id/payments", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const supplier = db.data.suppliers?.find(s => s.id === req.params.id);
  if (!supplier) return res.status(404).json({ error: "Supplier not found." });
  const { amountPaise, paymentMode = "cash", paymentDate, purchaseReceiptId = null, notes } = req.body || {};
  const amt = Math.round(Number(amountPaise || 0));
  if (amt <= 0) return res.status(400).json({ error: "Valid payment amount is required." });

  supplier.balance_owed_paise = Math.max(0, supplier.balance_owed_paise - amt);
  supplier.updated_at = new Date().toISOString();

  const payment = {
    id: crypto.randomUUID(),
    supplier_id: supplier.id,
    purchase_receipt_id: purchaseReceiptId,
    amount_paise: amt,
    payment_mode: String(paymentMode),
    payment_date: paymentDate || formatIstDateIso(),
    expense_id: null,
    notes: notes || null,
    created_by: req.user?.id || null,
    created_at: new Date().toISOString()
  };
  db.data.supplierPayments!.push(payment);
  logAudit({ userId: req.user?.id, action: "inventory:supplier_payment", entityType: "supplier", entityId: supplier.id, afterState: payment, ipAddress: req.ip });
  db.save();
  res.status(201).json({ success: true, payment, supplier });
});

inventoryRouter.get("/purchases", requireInventoryView, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const itemsMap = new Map((db.data.inventoryItems || []).map(i => [i.id, i.name]));
  const receipts = (db.data.purchaseReceipts || []).map(r => {
    const buyer = (r as any).purchased_by_name || (r.received_by ? db.findUserById(r.received_by)?.full_name : null) || null;
    return {
      ...r,
      purchased_by_name: buyer,
      lines: (db.data.purchaseLines || [])
        .filter(l => l.purchase_receipt_id === r.id)
        .map(l => ({ ...l, item_name: itemsMap.get(l.inventory_item_id) || l.inventory_item_id }))
    };
  });
  res.json({ receipts });
});

inventoryRouter.get("/purchases/needs-ordering", requireInventoryView, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const stockMap = getAllStockSummaries(db);
  const needs = (db.data.inventoryItems || [])
    .filter(i => i.is_active && i.track_per_plate)
    .map(i => {
      const s = stockMap.get(i.id) || { onHandBase: 0, reservedBase: 0, availableBase: 0 };
      const supplier = i.default_supplier_id ? db.data.suppliers?.find(sup => sup.id === i.default_supplier_id) : undefined;
      return {
        inventoryItemId: i.id,
        name: i.name,
        availableBase: s.availableBase,
        formattedAvailable: formatBaseQuantity(s.availableBase, i.stock_unit, i.base_unit),
        reorderLevelBase: i.reorder_level_base,
        supplierName: supplier?.name || "Unassigned",
        supplierPhone: supplier?.phone || null,
        needsOrder: s.availableBase <= i.reorder_level_base
      };
    })
    .filter(x => x.needsOrder);

  const whatsappText = needs.length > 0
    ? `Coastal View Order List:\n` + needs.map(n => `- ${n.name} (Current: ${n.formattedAvailable})`).join("\n")
    : "All items above reorder level.";
  res.json({ items: needs, whatsappText });
});

inventoryRouter.post("/purchases", requireInventoryStockWrite, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const b = req.body || {};
  if (!Array.isArray(b.lines) || b.lines.length === 0) {
    return res.status(400).json({ error: "At least one purchase line is required." });
  }
  const now = new Date().toISOString();
  const receiptId = `po_${crypto.randomUUID().slice(0, 8)}`;
  const receiptNum = `GRN-${String((db.data.purchaseReceipts?.length || 0) + 1).padStart(4, "0")}`;

  let totalPaise = 0;
  let taxPaise = 0;
  const createdLines: any[] = [];

  for (const l of b.lines) {
    const item = db.data.inventoryItems?.find(i => i.id === l.inventoryItemId);
    if (!item) return res.status(404).json({ error: `Inventory item ${l.inventoryItemId} not found.` });
    const qtyDisplay = Number(l.quantity);
    const unit = String(l.unit || item.purchase_unit || item.stock_unit);
    const qtyBase = toBaseUnitInteger(qtyDisplay, unit, item, db.data.unitConversions || []);
    if (qtyBase <= 0) return res.status(400).json({ error: "Purchase quantity must be > 0." });

    const unitPricePaise = Math.round(Number(l.unitPricePaise || 0));
    const lineTaxPaise = Math.round(Number(l.taxPaise || 0));
    const lineTotalPaise = Math.round(qtyDisplay * unitPricePaise) + lineTaxPaise;
    totalPaise += lineTotalPaise;
    taxPaise += lineTaxPaise;

    const lineRec = {
      id: crypto.randomUUID(),
      purchase_receipt_id: receiptId,
      inventory_item_id: item.id,
      purchase_qty_display: qtyDisplay,
      purchase_unit: unit,
      quantity_base: qtyBase,
      unit_price_paise: unitPricePaise,
      tax_paise: lineTaxPaise,
      line_total_paise: lineTotalPaise,
      batch_code: l.batchCode || null,
      expiry_date: l.expiryDate || null
    };
    db.data.purchaseLines!.push(lineRec);
    createdLines.push(lineRec);
  }

  const paymentStatus = b.paymentStatus || "paid";
  const paidAmountPaise = paymentStatus === "paid" ? totalPaise : Math.round(Number(b.paidAmountPaise || 0));

  const receipt = {
    id: receiptId,
    receipt_number: receiptNum,
    supplier_id: b.supplierId || null,
    receipt_date: b.receiptDate || formatIstDateIso(),
    status: "draft" as const,
    bill_number: b.billNumber || null,
    bill_photo_key: b.billPhotoKey || null,
    payment_status: paymentStatus,
    paid_amount_paise: paidAmountPaise,
    tax_paise: taxPaise,
    total_paise: totalPaise,
    expense_id: null,
    received_by: req.user?.id || null,
    purchased_by_name: b.purchasedByName ? String(b.purchasedByName).trim() : (req.user?.fullName || null),
    notes: b.notes || null,
    created_at: now,
    updated_at: now
  };
  db.data.purchaseReceipts!.push(receipt);

  let priceJumps: any[] = [];
  if (b.postImmediately !== false) {
    const postRes = postPurchaseReceipt(db, receiptId, req.user?.id);
    priceJumps = postRes.priceJumps;
    reconcileInventoryAlerts(db);
  }

  logAudit({
    userId: req.user?.id,
    action: "inventory:purchase_received",
    entityType: "purchase_receipt",
    entityId: receiptId,
    afterState: { receiptNumber: receiptNum, status: receipt.status, totalPaise },
    ipAddress: req.ip
  });
  db.save();
  res.status(201).json({ success: true, receipt, lines: createdLines, priceJumps });
});

inventoryRouter.post("/purchases/:id/post", requireInventoryStockWrite, (req: Request, res: Response) => {
  try {
    const result = postPurchaseReceipt(db, String(req.params.id), req.user?.id);
    reconcileInventoryAlerts(db);
    db.save();
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 6. Stock Ledger, Adjustments & Transfers
inventoryRouter.get("/ledger", requireInventoryView, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const itemId = typeof req.query.itemId === "string" ? req.query.itemId : undefined;
  let rows = [...(db.data.stockLedger || [])];
  if (itemId) rows = rows.filter(r => r.inventory_item_id === itemId);
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  res.json({ entries: rows.slice(0, 500) });
});

inventoryRouter.post("/adjustments", requireInventoryManage, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const { inventoryItemId, quantityBase, reason, locationId = "main_store" } = req.body || {};
  if (!inventoryItemId || !quantityBase || !reason) {
    return res.status(400).json({ error: "inventoryItemId, quantityBase, and reason are required." });
  }
  const item = db.data.inventoryItems?.find(i => i.id === inventoryItemId);
  if (!item) return res.status(404).json({ error: "Inventory item not found." });
  const qtyInt = Math.round(Number(quantityBase));
  const unitCost = getEffectiveUnitCostPaise(db, item);
  const entry = appendStockLedger(db, {
    inventory_item_id: item.id,
    location_id: locationId,
    entry_type: "adjustment",
    quantity_base: qtyInt,
    cost_per_base_paise: unitCost,
    total_cost_paise: Math.abs(qtyInt) * unitCost,
    reason: String(reason).trim(),
    is_override: false,
    created_by: req.user?.id ?? null
  });
  logAudit({ userId: req.user?.id, action: "inventory:adjustment", entityType: "stock_ledger", entityId: entry.id, reason: String(reason), afterState: entry, ipAddress: req.ip });
  reconcileInventoryAlerts(db);
  db.save();
  res.status(201).json({ success: true, entry });
});

// 7. Stock Counts (Offline-ready idempotent sync)
inventoryRouter.get("/counts", requireInventoryView, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const counts = (db.data.stockCounts || []).map(c => ({
    ...c,
    lines: (db.data.stockCountLines || []).filter(l => l.stock_count_id === c.id)
  }));
  res.json({ counts });
});

inventoryRouter.post("/counts", requireInventoryStockWrite, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const { categoryId = null, locationId = "main_store", notes = null } = req.body || {};
  const count = {
    id: `cnt_${crypto.randomUUID().slice(0, 8)}`,
    category_id: categoryId,
    location_id: locationId,
    status: "in_progress" as const,
    started_by: req.user?.id || null,
    approved_by: null,
    notes,
    created_at: new Date().toISOString(),
    posted_at: null
  };
  db.data.stockCounts!.push(count);
  db.save();
  res.status(201).json({ success: true, count });
});

inventoryRouter.post("/counts/:id/lines", requireInventoryStockWrite, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const count = db.data.stockCounts?.find(c => c.id === req.params.id);
  if (!count) return res.status(404).json({ error: "Stock count not found." });
  if (count.status === "posted") return res.status(400).json({ error: "Stock count already posted." });

  const { inventoryItemId, countedBase, reason, idempotencyKey } = req.body || {};
  if (idempotencyKey) {
    const existing = db.data.stockCountLines?.find(l => l.idempotency_key === idempotencyKey);
    if (existing) {
      return res.json({ success: true, line: existing, deduplicated: true });
    }
  }

  const item = db.data.inventoryItems?.find(i => i.id === inventoryItemId);
  if (!item) return res.status(404).json({ error: "Inventory item not found." });
  const counted = Math.max(0, Math.round(Number(countedBase)));
  const sys = getIngredientStockSummary(db, item.id).onHandBase;
  const diff = counted - sys;
  const unitCost = getEffectiveUnitCostPaise(db, item);

  const line = {
    id: crypto.randomUUID(),
    stock_count_id: count.id,
    inventory_item_id: item.id,
    system_base: sys,
    counted_base: counted,
    difference_base: diff,
    variance_cost_paise: diff * unitCost,
    reason: reason || null,
    idempotency_key: idempotencyKey || null,
    counted_by: req.user?.id || null,
    counted_at: new Date().toISOString()
  };
  db.data.stockCountLines!.push(line);
  db.save();
  res.status(201).json({ success: true, line, deduplicated: false });
});

inventoryRouter.post("/counts/:id/post", requireInventoryStockWrite, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const count = db.data.stockCounts?.find(c => c.id === req.params.id);
  if (!count) return res.status(404).json({ error: "Stock count not found." });
  if (count.status === "posted") return res.status(400).json({ error: "Already posted." });

  const lines = (db.data.stockCountLines || []).filter(l => l.stock_count_id === count.id);
  const settings = getInventorySettings(db);
  const totalAbsVariancePaise = lines.reduce((s, l) => s + Math.abs(l.variance_cost_paise), 0);
  const isManagerOrOwner = req.user?.role === "manager" || req.user?.role === "owner";

  if (totalAbsVariancePaise > settings.countApprovalThresholdPaise && !isManagerOrOwner) {
    count.status = "pending_approval";
    db.save();
    return res.status(202).json({
      success: true,
      pendingApproval: true,
      message: "Variance exceeds threshold; awaiting Manager/Owner approval.",
      count
    });
  }

  const now = new Date().toISOString();
  for (const l of lines) {
    if (l.difference_base !== 0) {
      const item = db.data.inventoryItems?.find(i => i.id === l.inventory_item_id);
      const unitCost = item ? getEffectiveUnitCostPaise(db, item) : 0;
      appendStockLedger(db, {
        inventory_item_id: l.inventory_item_id,
        location_id: count.location_id,
        entry_type: "stock_count",
        quantity_base: l.difference_base,
        cost_per_base_paise: unitCost,
        total_cost_paise: Math.abs(l.difference_base) * unitCost,
        reference_type: "stock_count",
        reference_id: count.id,
        reason: l.reason || "Physical stock count adjustment",
        is_override: false,
        created_by: req.user?.id || null,
        created_at: now
      });
    }
  }
  count.status = "posted";
  count.approved_by = req.user?.id || null;
  count.posted_at = now;
  reconcileInventoryAlerts(db);
  db.save();
  res.json({ success: true, count });
});

// 8. Wastage
inventoryRouter.get("/wastage", requireInventoryView, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const itemsById = new Map((db.data.inventoryItems || []).map(i => [i.id, i]));
  const wastage = [...(db.data.wastageRecords || [])]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(w => {
      const ing = w.inventory_item_id ? itemsById.get(w.inventory_item_id) : undefined;
      return {
        ...w,
        itemName: ing?.name || (w.menu_item_id ? db.findMenuItemById(w.menu_item_id)?.name : null) || "Unknown Item",
        baseUnit: ing?.base_unit || "unit"
      };
    });
  res.json({ wastage });
});

inventoryRouter.post("/wastage", requireInventoryStockWrite, (req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const { inventoryItemId, menuItemId, quantityBase, reason, notes, photoKey, responsibleUserId } = req.body || {};
  if (!reason || (!inventoryItemId && !menuItemId) || !quantityBase) {
    return res.status(400).json({ error: "reason, quantityBase, and inventoryItemId or menuItemId are required." });
  }
  const qty = Math.max(1, Math.round(Number(quantityBase)));
  const now = new Date().toISOString();
  let totalCostPaise = 0;

  if (inventoryItemId) {
    const item = db.data.inventoryItems?.find(i => i.id === inventoryItemId);
    if (!item) return res.status(404).json({ error: "Inventory item not found." });
    const unitCost = getEffectiveUnitCostPaise(db, item);
    totalCostPaise = qty * unitCost;
    appendStockLedger(db, {
      inventory_item_id: item.id,
      location_id: "main_store",
      entry_type: reason === "spoiled" || reason === "expired" ? "spoilage" : "wastage",
      quantity_base: -qty,
      cost_per_base_paise: unitCost,
      total_cost_paise: totalCostPaise,
      reason: String(reason),
      is_override: false,
      created_by: req.user?.id || null,
      created_at: now
    });
  } else if (menuItemId) {
    const resolved = resolveRecipeForOrderLine(db, String(menuItemId));
    if (resolved) {
      for (const line of resolved.lines) {
        if (!line.trackPerPlate) continue;
        const item = db.data.inventoryItems?.find(i => i.id === line.inventoryItemId);
        const unitCost = item ? getEffectiveUnitCostPaise(db, item) : 0;
        const deduct = line.quantityBase * qty;
        totalCostPaise += deduct * unitCost;
        appendStockLedger(db, {
          inventory_item_id: line.inventoryItemId,
          location_id: "main_store",
          entry_type: "wastage",
          quantity_base: -deduct,
          cost_per_base_paise: unitCost,
          total_cost_paise: deduct * unitCost,
          reason: String(reason),
          is_override: false,
          created_by: req.user?.id || null,
          created_at: now
        });
      }
    }
  }

  const rec = {
    id: crypto.randomUUID(),
    inventory_item_id: inventoryItemId || null,
    menu_item_id: menuItemId || null,
    quantity_base: qty,
    reason,
    cost_paise: totalCostPaise,
    photo_key: photoKey || null,
    notes: notes || null,
    responsible_user_id: responsibleUserId || null,
    recorded_by: req.user?.id || null,
    created_at: now
  };
  db.data.wastageRecords!.push(rec);
  logAudit({ userId: req.user?.id, action: "inventory:wastage", entityType: "wastage", entityId: rec.id, reason: String(reason), afterState: rec, ipAddress: req.ip });
  reconcileInventoryAlerts(db);
  db.save();
  res.status(201).json({ success: true, wastage: rec });
});

// 9. Reports (Reconciled with Ledger, Orders, Purchases & Expenses)
inventoryRouter.get("/reports", requireInventoryManage, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const items = (db.data.inventoryItems || []).map(i => buildInventoryItemDTO(db, i));
  const negativeStock = items.filter(i => i.onHandBase < 0 || i.availableBase < 0);

  // Theoretical vs Actual Variance per ingredient
  const theoreticalByIng = new Map<string, number>();
  for (const oi of db.data.orderItems || []) {
    if (oi.is_cancelled || !Array.isArray(oi.recipe_snapshot)) continue;
    for (const line of oi.recipe_snapshot) {
      if (!line.trackPerPlate) continue;
      theoreticalByIng.set(
        line.inventoryItemId,
        (theoreticalByIng.get(line.inventoryItemId) || 0) + line.quantityBase * (oi.quantity || 1)
      );
    }
  }
  const actualConsumedByIng = new Map<string, number>();
  for (const l of db.data.stockLedger || []) {
    if (["consumption", "wastage", "spoilage", "staff_meal", "complimentary"].includes(l.entry_type)) {
      actualConsumedByIng.set(l.inventory_item_id, (actualConsumedByIng.get(l.inventory_item_id) || 0) + Math.abs(l.quantity_base));
    }
  }
  const variance = items.map(i => {
    const theo = theoreticalByIng.get(i.id) || 0;
    const actual = actualConsumedByIng.get(i.id) || 0;
    return {
      inventoryItemId: i.id,
      name: i.name,
      baseUnit: i.baseUnit,
      theoreticalBase: theo,
      actualBase: actual,
      gapBase: actual - theo,
      gapCostPaise: (actual - theo) * (i.weightedAvgCostPerBasePaise || i.lastPurchaseCostPerBasePaise || 0)
    };
  }).filter(v => v.theoreticalBase > 0 || v.actualBase > 0);

  // Food cost % & Gross margin per recipe
  const dishMargins = (db.data.recipes || []).map(r => {
    const mi = db.findMenuItemById(r.menu_item_id);
    const vr = r.variant_id ? db.data.menuVariants?.find(v => v.id === r.variant_id) : undefined;
    const pricePaise = vr ? vr.price_paise : mi?.price_paise || 0;
    const resolved = resolveRecipeForOrderLine(db, r.menu_item_id, r.variant_id, r.option_id);
    const costPaise = resolved?.costPerPortionPaise || 0;
    return {
      recipeId: r.id,
      dishName: r.name,
      sellingPricePaise: pricePaise,
      costPaise,
      marginPaise: pricePaise - costPaise,
      foodCostPct: pricePaise > 0 ? Math.round((costPaise / pricePaise) * 1000) / 10 : 0
    };
  });

  // Expiry report
  const today = formatIstDateIso();
  const expiryBatches = (db.data.stockBatches || []).filter(b => b.remaining_base > 0 && b.expiry_date);

  res.json({
    stockOnHand: items,
    negativeStock,
    variance,
    dishMargins,
    expiryBatches,
    priceHistory: db.data.ingredientPriceHistory || [],
    supplierBalances: (db.data.suppliers || []).map(s => ({ id: s.id, name: s.name, balanceOwedPaise: s.balance_owed_paise })),
    wastageByReason: (db.data.wastageRecords || []).reduce((acc: Record<string, number>, w) => {
      acc[w.reason] = (acc[w.reason] || 0) + w.cost_paise;
      return acc;
    }, {}),
    todayDate: today
  });
});

inventoryRouter.get("/reports/export-csv", requireInventoryManage, (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const items = (db.data.inventoryItems || []).map(i => buildInventoryItemDTO(db, i));
  const headers = [
    "Item Name",
    "Category",
    "Status",
    "On Hand",
    "Reserved",
    "Available",
    "Reorder Level",
    "Avg Unit Cost (INR)",
    "Stock Value (INR)"
  ];
  const rows = items.map(i => [
    csvCell(i.name),
    csvCell(i.categoryName),
    csvCell(i.status),
    csvCell(formatBaseQuantity(i.onHandBase, i.stockUnit, i.baseUnit)),
    csvCell(`${i.reservedBase} ${i.baseUnit}`),
    csvCell(formatBaseQuantity(i.availableBase, i.stockUnit, i.baseUnit)),
    csvCell(formatBaseQuantity(i.reorderLevelBase, i.stockUnit, i.baseUnit)),
    ((i.weightedAvgCostPerBasePaise || i.lastPurchaseCostPerBasePaise || 0) / 100).toFixed(2),
    (i.stockValuePaise / 100).toFixed(2)
  ].join(","));
  const csv = CSV_BOM + [headers.join(","), ...rows].join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="inventory-stock-valuation.csv"');
  res.status(200).send(csv);
});

inventoryRouter.get("/reports/export-pdf", requireInventoryManage, async (_req: Request, res: Response) => {
  ensureInventorySeeded(db);
  const items = (db.data.inventoryItems || []).map(i => buildInventoryItemDTO(db, i));
  const html = `<!doctype html><html><body style="font-family:sans-serif;padding:24px;">
    <h2>Coastal View — Inventory Stock Valuation Report</h2>
    <table border="1" cellspacing="0" cellpadding="6" width="100%">
      <tr><th>Item</th><th>Category</th><th>On Hand</th><th>Reserved</th><th>Available</th><th>Value (INR)</th></tr>
      ${items.map(i => `<tr><td>${escapeHtml(i.name)}</td><td>${escapeHtml(i.categoryName)}</td><td>${escapeHtml(formatBaseQuantity(i.onHandBase, i.stockUnit, i.baseUnit))}</td><td>${i.reservedBase} ${escapeHtml(i.baseUnit)}</td><td>${escapeHtml(formatBaseQuantity(i.availableBase, i.stockUnit, i.baseUnit))}</td><td>₹${(i.stockValuePaise / 100).toFixed(2)}</td></tr>`).join("")}
    </table>
  </body></html>`;
  const pdfBuffer = await generatePdfFromHtml(html);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'attachment; filename="inventory-stock-report.pdf"');
  res.send(pdfBuffer);
});

// 10. Settings & Alert Snooze
inventoryRouter.get("/settings", requireInventoryView, (_req: Request, res: Response) => {
  res.json({ settings: getInventorySettings(db) });
});

inventoryRouter.patch("/settings", requireInventoryManage, (req: Request, res: Response) => {
  const current = getInventorySettings(db);
  db.data.inventorySettings = { ...current, ...(req.body || {}) };
  logAudit({ userId: req.user?.id, action: "inventory:settings_updated", entityType: "inventory_settings", entityId: "default", afterState: db.data.inventorySettings, ipAddress: req.ip });
  db.save();
  res.json({ success: true, settings: db.data.inventorySettings });
});

inventoryRouter.post("/alerts/:id/snooze", requireInventoryView, (req: Request, res: Response) => {
  const alert = db.data.inventoryAlerts?.find(a => a.id === req.params.id);
  if (!alert) return res.status(404).json({ error: "Alert not found." });
  const minutes = Math.max(5, Number(req.body?.minutes || 60));
  alert.state = "snoozed";
  alert.snoozed_until = new Date(Date.now() + minutes * 60_000).toISOString();
  db.save();
  res.json({ success: true, alert });
});
