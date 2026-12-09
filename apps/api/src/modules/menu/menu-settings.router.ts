import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { db, MenuItemRecord, MenuCategoryRecord } from "../../db/client.js";
import { requireAuth } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import {
  previewBulkPriceChanges,
  applyPriceChanges,
  undoPriceBatch,
  checkAndApplyScheduledPriceChanges
} from "./menu-pricing.service.js";
import { validateMenuCsv, exportMenuToCsv } from "./menu-csv.service.js";
import { importMenuFromCsv } from "../../db/import-menu.js";
import { generatePrintableMenuHtml } from "./menu-printable.template.js";
import { generatePdfFromHtml } from "../printing/pdf-generator.service.js";
import {
  MenuItemDTO,
  MenuCategoryDTO,
  MenuItemVariantDTO,
  MenuItemOptionDTO,
  MenuItemModifierDTO,
  MenuNoticeDTO,
  TaxTreatment,
  formatPaiseToINR
} from "@coastal-view/shared";

export const menuSettingsRouter = Router();

// Server-enforced RBAC middleware for Menu Settings:
// - Owner & Manager: full read/write
// - Reception: view-only (GET allowed, all write methods return 403)
// - Waiter, Cook, Housekeeping: 403 on ALL endpoints
function checkMenuSettingsAccess(req: any, res: any, next: any) {
  const role = req.user?.role;
  if (!role) {
    return res.status(401).json({ error: "Authentication required" });
  }

  // Staff roles have no access to Settings
  if (["waiter", "cook", "housekeeping"].includes(role)) {
    return res.status(403).json({
      error: "Forbidden",
      message: `Access denied. Role "${role}" has no access to restaurant menu settings.`
    });
  }

  // Reception is view-only (GET allowed)
  if (req.method === "GET") {
    if (["reception", "manager", "owner"].includes(role)) {
      return next();
    }
  }

  // Write methods restricted to Owner and Manager
  if (["manager", "owner"].includes(role)) {
    return next();
  }

  return res.status(403).json({
    error: "Forbidden",
    message: "Reception has view-only access to restaurant menu; only Owner and Manager can make edits."
  });
}

menuSettingsRouter.use(requireAuth, checkMenuSettingsAccess);

// Helper to format item record into DTO with variants, options, tax calculation
function formatItemDTO(item: MenuItemRecord, catMap: Map<string, MenuCategoryRecord>): MenuItemDTO {
  const cat = catMap.get(item.category_id);
  const taxRate = db.getMenuItemEffectiveTaxRate(item, item.price_paise);
  const variants = db.getMenuVariants(item.id).map(v => ({
    id: v.id,
    itemId: v.item_id,
    code: v.code,
    name: v.name,
    pricePaise: v.price_paise,
    diet: v.diet,
    isActive: v.is_active !== false,
    sortOrder: v.sort_order ?? 1
  }));

  const options = db.getMenuItemOptions(item.id).map(o => ({
    id: o.id,
    itemId: o.item_id,
    code: o.code,
    name: o.name,
    extraPricePaise: o.extra_price_paise ?? 0,
    isActive: o.is_active !== false,
    sortOrder: o.sort_order ?? 1
  }));

  const modifiers = db.getMenuModifiers(item.id).map(m => ({
    id: m.id,
    itemId: m.item_id,
    name: m.name,
    pricePaise: m.price_paise,
    isActive: m.is_active !== false
  }));

  const finalPricePaise = Math.round(item.price_paise * (1 + taxRate / 100));

  return {
    id: item.id,
    code: item.code || item.id,
    categoryId: item.category_id,
    categoryName: cat?.name || "Other",
    name: item.name,
    nameHi: item.name_hi,
    diet: item.diet || (item.is_veg ? "V" : "N"),
    isVeg: item.diet === "V" || item.is_veg,
    pricePaise: item.price_paise,
    taxPercent: taxRate,
    taxCategoryId: item.tax_category_id || cat?.default_tax_category_id,
    taxTreatment: item.tax_treatment || null,
    mrpPaise: item.mrp_paise ?? null,
    exemptReason: item.exempt_reason ?? null,
    isSoldOut: item.is_sold_out === true,
    prepTimeMinutes: item.prep_time_minutes ?? 10,
    station: item.station || cat?.station || "kitchen",
    note: item.note,
    photoKey: item.photo_key,
    photoUrl: item.photo_url,
    sortOrder: item.sort_order ?? 1,
    isActive: item.is_active !== false,
    showInPos: item.show_in_pos !== false,
    showInPortal: item.show_in_portal !== false,
    byWeight: item.by_weight === true,
    needsConfirm: item.needs_confirm === true,
    confirmReason: item.confirm_reason,
    spiceLevel: item.spice_level,
    allergens: item.allergens,
    availableDays: item.available_days,
    availableTimes: item.available_times,
    variants,
    options,
    modifiers,
    finalPricePaise,
    appliedGstPercent: taxRate,
    isPopular: Boolean((item as any).is_popular),
    isChefsPick: Boolean((item as any).is_chefs_pick)
  };
}

// 1. GET Full Menu Settings Catalog
menuSettingsRouter.get("/", (req: any, res: any) => {
  // Check due scheduled changes first
  checkAndApplyScheduledPriceChanges(db);

  const categories = db.getMenuCategories(true);
  const catMap = new Map<string, MenuCategoryRecord>(categories.map((c: any) => [c.id, c]));
  const items = db.getMenuItems(true, false).map(i => formatItemDTO(i, catMap));
  const notices = db.getMenuNotices();
  const taxMode = db.getSettingValue("menu_prices_tax_mode", "exclusive");
  const pendingScheduled = db.getScheduledPriceChanges("pending");

  res.json({
    categories: categories.map(c => ({
      id: c.id,
      code: c.code,
      name: c.name,
      sortOrder: c.display_order,
      defaultTaxCategoryId: c.default_tax_category_id,
      station: c.station || "kitchen",
      timeWindow: c.time_window,
      isActive: c.is_active !== false,
      itemCount: items.filter(it => it.categoryId === c.id).length
    })),
    items,
    notices: notices.map(n => ({
      id: n.id,
      key: n.key,
      title: n.title,
      text: n.text,
      enabled: n.enabled,
      sortOrder: n.sort_order,
      notes: n.notes
    })),
    taxMode,
    pendingScheduledCount: pendingScheduled.length
  });
});

menuSettingsRouter.get("/categories", (_req: any, res: any) => {
  const categories = db.getMenuCategories();
  res.json({
    categories: categories.map(c => ({
      id: c.id,
      code: c.code,
      name: c.name,
      sortOrder: c.display_order,
      defaultTaxCategoryId: c.default_tax_category_id,
      station: c.station || "kitchen",
      timeWindow: c.time_window,
      isActive: c.is_active !== false
    }))
  });
});

menuSettingsRouter.get("/items", (_req: any, res: any) => {
  const categories = db.getMenuCategories();
  const catMap = new Map(categories.map(c => [c.id, c]));
  const items = db.getMenuItems().filter(i => !i.is_deleted).map(i => formatItemDTO(i, catMap));
  res.json({ items });
});

menuSettingsRouter.get("/notices", (_req: any, res: any) => {
  const notices = db.getMenuNotices();
  res.json({
    notices: notices.map(n => ({
      id: n.id,
      key: n.key,
      title: n.title,
      text: n.text,
      enabled: n.is_enabled !== false,
      sortOrder: n.sort_order,
      notes: n.notes
    }))
  });
});

// 2. Categories CRUD
menuSettingsRouter.post("/categories", (req: any, res: any) => {
  const { name, code, sortOrder, defaultTaxCategoryId, station, timeWindow, isActive } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Category name is required" });
  }

  const slug = code ? code.trim().toLowerCase().replace(/[^a-z0-9]/g, "-") : name.trim().toLowerCase().replace(/[^a-z0-9]/g, "-");
  const catId = "cat_" + slug.replace(/-/g, "_");

  const existing = db.findMenuCategoryByCode(slug);
  if (existing) {
    return res.status(400).json({ error: `Category with code "${slug}" already exists.` });
  }

  const newCat: MenuCategoryRecord = {
    id: catId,
    code: slug,
    name: name.trim(),
    display_order: Number(sortOrder) || (db.getMenuCategories().length + 1),
    default_tax_category_id: defaultTaxCategoryId || "restaurant_food",
    station: station || "kitchen",
    time_window: timeWindow || null,
    is_active: isActive !== false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  db.insertMenuCategory(newCat);
  logAudit({
    userId: req.user!.id,
    
    action: "menu:category_create",
    entityType: "menu_category",
    entityId: newCat.id,
    details: { name: newCat.name, code: newCat.code }
  } as any);

  res.status(201).json({ category: newCat } as any);
});

menuSettingsRouter.put("/categories/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const updates = req.body;
  const cat = db.findMenuCategoryById(id);
  if (!cat) {
    return res.status(404).json({ error: "Category not found" });
  }

  const allowedUpdates: Partial<MenuCategoryRecord> = {};
  if (updates.name !== undefined) allowedUpdates.name = updates.name.trim();
  if (updates.sortOrder !== undefined) allowedUpdates.display_order = Number(updates.sortOrder);
  if (updates.defaultTaxCategoryId !== undefined) allowedUpdates.default_tax_category_id = updates.defaultTaxCategoryId;
  if (updates.station !== undefined) allowedUpdates.station = updates.station;
  if (updates.timeWindow !== undefined) allowedUpdates.time_window = updates.timeWindow;
  if (updates.isActive !== undefined) allowedUpdates.is_active = updates.isActive;

  db.updateMenuCategory(id, allowedUpdates);
  logAudit({
    userId: req.user!.id,
    
    action: "menu:category_update",
    entityType: "menu_category",
    entityId: id,
    payload: allowedUpdates
  } as any);

  res.json({ success: true, category: db.findMenuCategoryById(id) } as any);
});

menuSettingsRouter.delete("/categories/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const result: any = db.deleteMenuCategory(id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }

  logAudit({
    userId: req.user!.id,
    
    action: "menu:category_delete",
    entityType: "menu_category",
    entityId: id
  } as any);

  res.json({ success: true } as any);
});

menuSettingsRouter.post("/categories/reorder", (req: any, res: any) => {
  const { categoryIds } = req.body;
  if (!Array.isArray(categoryIds)) {
    return res.status(400).json({ error: "categoryIds array is required" });
  }

  categoryIds.forEach((id: string, idx: number) => {
    db.updateMenuCategory(id, { display_order: idx + 1 });
  });

  logAudit({
    userId: req.user!.id,
    
    action: "menu:categories_reorder",
    entityType: "menu_category",
    entityId: "bulk",
    details: { order: categoryIds }
  } as any);

  res.json({ success: true } as any);
});

// 3. Items CRUD
menuSettingsRouter.post("/items", (req: any, res: any) => {
  const name = req.body.name;
  const nameHi = req.body.nameHi || req.body.name_hi;
  const categoryId = req.body.categoryId || req.body.category_id;
  const diet = req.body.diet;
  const pricePaise = req.body.pricePaise !== undefined ? req.body.pricePaise : req.body.price_paise;
  const note = req.body.note;
  const photoKey = req.body.photoKey || req.body.photo_key;
  const photoUrl = req.body.photoUrl || req.body.photo_url;
  const station = req.body.station;
  const taxCategoryId = req.body.taxCategoryId || req.body.tax_category_id;
  const prepTimeMinutes = req.body.prepTimeMinutes !== undefined ? req.body.prepTimeMinutes : req.body.prep_time_minutes;
  const sortOrder = req.body.sortOrder ?? req.body.sort_order;
  const isActive = req.body.isActive !== undefined ? req.body.isActive : req.body.is_active;
  const showInPos = req.body.showInPos !== undefined ? req.body.showInPos : req.body.show_in_pos;
  const showInPortal = req.body.showInPortal !== undefined ? req.body.showInPortal : req.body.show_in_portal;
  const byWeight = req.body.byWeight !== undefined ? req.body.byWeight : req.body.by_weight;
  const variants = req.body.variants;
  const options = req.body.options;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Item name is required" });
  }
  if (!categoryId) {
    return res.status(400).json({ error: "Category is required" });
  }

  const cat = db.findMenuCategoryById(categoryId);
  if (!cat) {
    return res.status(400).json({ error: "Invalid category ID" });
  }

  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]/g, "-");
  let finalSlug = slug;
  let counter = 1;
  while (db.findMenuItemByCode(finalSlug)) {
    finalSlug = `${slug}-${counter++}`;
  }

  const itemId = "item_" + finalSlug.replace(/-/g, "_");
  const dietTag = (diet as "V" | "E" | "N") || "V";
  const now = new Date().toISOString();

  const newItem: MenuItemRecord = {
    id: itemId,
    code: finalSlug,
    category_id: categoryId,
    name: name.trim(),
    name_hi: nameHi || undefined,
    diet: dietTag,
    is_veg: dietTag === "V",
    price_paise: Number(pricePaise) || 0,
    tax_percent: 5,
    tax_category_id: taxCategoryId || cat.default_tax_category_id || "restaurant_food",
    station: station || cat.station || "kitchen",
    is_sold_out: false,
    prep_time_minutes: Number(prepTimeMinutes) || 10,
    note: note || undefined,
    photo_key: photoKey || undefined,
    photo_url: photoUrl || undefined,
    sortOrder: Number(sortOrder) || (db.getMenuItems().length + 1),
    is_active: isActive !== false,
    show_in_pos: showInPos !== false,
    show_in_portal: showInPortal !== false,
    by_weight: byWeight === true,
    is_popular: req.body?.isPopular === true,
    is_chefs_pick: req.body?.isChefsPick === true,
    needs_confirm: false,
    created_at: now,
    updated_at: now
  };

  db.insertMenuItem(newItem);

  // Add initial variants if provided
  if (Array.isArray(variants)) {
    variants.forEach((v: any, vIdx: number) => {
      db.insertMenuVariant({
        id: "var_" + crypto.randomUUID().slice(0, 8),
        item_id: itemId,
        code: `${finalSlug}-${v.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
        name: v.name,
        price_paise: Number(v.pricePaise) || 0,
        diet: v.diet || dietTag,
        is_active: true,
        sort_order: vIdx + 1,
        created_at: now,
        updated_at: now
      });
    });
  }

  // Add initial options if provided
  if (Array.isArray(options)) {
    options.forEach((o: any, oIdx: number) => {
      db.insertMenuItemOption({
        id: "opt_" + crypto.randomUUID().slice(0, 8),
        item_id: itemId,
        code: `${finalSlug}-opt-${o.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
        name: o.name,
        extra_price_paise: Number(o.extraPricePaise) || 0,
        is_active: true,
        sort_order: oIdx + 1,
        created_at: now,
        updated_at: now
      });
    });
  }

  logAudit({
    userId: req.user!.id,
    
    action: "menu:item_create",
    entityType: "menu_item",
    entityId: newItem.id,
    details: { name: newItem.name, code: newItem.code, pricePaise: newItem.price_paise }
  } as any);

  const catMap = new Map(db.getMenuCategories().map(c => [c.id, c]));
  res.status(201).json({ success: true, item: formatItemDTO(newItem, catMap) } as any);
});

menuSettingsRouter.put("/items/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const item = db.findMenuItemById(id);
  if (!item) {
    return res.status(404).json({ error: "Menu item not found" });
  }

  const updates = req.body;
  const allowedUpdates: Partial<MenuItemRecord> = {};
  if (updates.name !== undefined) allowedUpdates.name = updates.name.trim();
  if (updates.nameHi !== undefined) allowedUpdates.name_hi = updates.nameHi;
  if (updates.categoryId !== undefined) allowedUpdates.category_id = updates.categoryId;
  if (updates.diet !== undefined) {
    allowedUpdates.diet = updates.diet;
    allowedUpdates.is_veg = updates.diet === "V";
  }
  if (updates.note !== undefined) allowedUpdates.note = updates.note;
  if (updates.photoKey !== undefined) allowedUpdates.photo_key = updates.photoKey;
  if (updates.photoUrl !== undefined) allowedUpdates.photo_url = updates.photoUrl;
  if (updates.station !== undefined) allowedUpdates.station = updates.station;
  if (updates.taxCategoryId !== undefined) allowedUpdates.tax_category_id = updates.taxCategoryId;
  if (updates.prepTimeMinutes !== undefined) allowedUpdates.prep_time_minutes = Number(updates.prepTimeMinutes);
  if (updates.sortOrder !== undefined) allowedUpdates.sort_order = Number(updates.sortOrder);
  if (updates.isActive !== undefined) allowedUpdates.is_active = updates.isActive;
  if (updates.showInPos !== undefined) allowedUpdates.show_in_pos = updates.showInPos;
  if (updates.showInPortal !== undefined) allowedUpdates.show_in_portal = updates.showInPortal;
  if (updates.byWeight !== undefined) allowedUpdates.by_weight = updates.byWeight;
  if (updates.isSoldOut !== undefined) allowedUpdates.is_sold_out = Boolean(updates.isSoldOut);
  if (updates.isPopular !== undefined) (allowedUpdates as any).is_popular = Boolean(updates.isPopular);
  if (updates.isChefsPick !== undefined) (allowedUpdates as any).is_chefs_pick = Boolean(updates.isChefsPick);

  db.updateMenuItem(id, allowedUpdates);
  logAudit({
    userId: req.user!.id,
    
    action: "menu:item_update",
    entityType: "menu_item",
    entityId: id,
    payload: allowedUpdates
  } as any);

  const catMap = new Map(db.getMenuCategories().map(c => [c.id, c]));
  res.json({ success: true, item: formatItemDTO(db.findMenuItemById(id)!, catMap) } as any);
});

// Upload resized WebP photo for a menu item
menuSettingsRouter.post("/items/:id/photo", (req: any, res: any) => {
  const id = String(req.params.id);
  const item = db.findMenuItemById(id);
  if (!item) return res.status(404).json({ error: "Menu item not found" });

  const dataUrl = String(req.body?.dataUrl || "");
  const match = dataUrl.match(/^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: "Please upload a valid WebP image." });
  }

  const buf = Buffer.from(match[1], "base64");
  if (buf.length > 512 * 1024) {
    return res.status(400).json({ error: "Compressed WebP image must be under 512 KB." });
  }

  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
  const photoDir = path.resolve(process.cwd(), "vault", "menu-photos");
  fs.mkdirSync(photoDir, { recursive: true });
  const fileName = `${safeId}.webp`;
  fs.writeFileSync(path.join(photoDir, fileName), buf);

  const photoUrl = `/api/v1/guest/menu-photos/${fileName}?v=${Date.now()}`;
  db.updateMenuItem(id, { photo_url: photoUrl });

  const catMap = new Map(db.getMenuCategories().map(c => [c.id, c]));
  res.json({ success: true, photoUrl, item: formatItemDTO(db.findMenuItemById(id)!, catMap) });
});

// Inline price change for single item
menuSettingsRouter.patch("/items/:id/price", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const { newPricePaise, reason, effectiveAt } = req.body;

  if (newPricePaise === undefined || isNaN(Number(newPricePaise)) || Number(newPricePaise) < 0) {
    return res.status(400).json({ error: "Valid integer newPricePaise is required" });
  }

  const result = applyPriceChanges(
    db,
    [{ itemId: id, newPricePaise: Number(newPricePaise) }],
    req.user!.id,
    req.user!.fullName,
    reason || "Single item price update",
    effectiveAt
  );

  const catMap = new Map(db.getMenuCategories().map(c => [c.id, c]));
  res.json({ ...(result as any), item: formatItemDTO(db.findMenuItemById(id)!, catMap) });
});

menuSettingsRouter.patch("/items/:id/sold-out", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const success = db.toggleMenuItemSoldOut(id);
  if (!success) {
    return res.status(404).json({ error: "Menu item not found" });
  }

  const item = db.findMenuItemById(id)!;
  logAudit({
    userId: req.user!.id,
    
    action: "menu:sold_out_toggle",
    entityType: "menu_item",
    entityId: id,
    details: { isSoldOut: item.is_sold_out }
  } as any);

  res.json({ success: true, isSoldOut: item.is_sold_out } as any);
});

menuSettingsRouter.patch("/items/:id/active", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const item = db.findMenuItemById(id);
  if (!item) return res.status(404).json({ error: "Menu item not found" });

  const newActive = item.is_active === false ? true : false;
  db.updateMenuItem(id, { is_active: newActive });

  logAudit({
    userId: req.user!.id,
    
    action: "menu:active_toggle",
    entityType: "menu_item",
    entityId: id,
    details: { isActive: newActive }
  } as any);

  res.json({ success: true, isActive: newActive } as any);
});

menuSettingsRouter.patch("/items/:id/clear-confirm", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const item = db.findMenuItemById(id);
  if (!item) return res.status(404).json({ error: "Menu item not found" });

  db.updateMenuItem(id, { needs_confirm: false, confirm_reason: undefined });
  logAudit({
    userId: req.user!.id,
    
    action: "menu:confirm_cleared",
    entityType: "menu_item",
    entityId: id
  } as any);

  res.json({ success: true } as any);
});

menuSettingsRouter.delete("/items/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const result: any = db.deleteMenuItem(id);
  if (!result.success) {
    return res.status(404).json({ error: result.error });
  }

  logAudit({
    userId: req.user!.id,
    action: result.softDeleted ? "menu:item_soft_deleted" : "menu:item_deleted",
    entityType: "menu_item",
    entityId: id,
    details: { softDeleted: result.softDeleted }
  } as any);

  res.json({ success: true, softDeleted: result.softDeleted });
});

menuSettingsRouter.post("/items/reorder", (req: any, res: any) => {
  const { itemIds } = req.body;
  if (!Array.isArray(itemIds)) {
    return res.status(400).json({ error: "itemIds array is required" });
  }

  itemIds.forEach((id: string, idx: number) => {
    db.updateMenuItem(id, { sort_order: idx + 1 });
  });

  logAudit({
    userId: req.user!.id,
    
    action: "menu:items_reorder",
    entityType: "menu_item",
    entityId: "bulk",
    details: { order: itemIds }
  } as any);

  res.json({ success: true } as any);
});

// 4. Variants & Options CRUD
menuSettingsRouter.post("/items/:id/variants", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const { name, pricePaise, diet, sortOrder } = req.body;
  const parent = db.findMenuItemById(id);
  if (!parent) return res.status(404).json({ error: "Parent item not found" });

  const varId = "var_" + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  const newVar = {
    id: varId,
    item_id: id,
    code: `${parent.code}-${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
    name: name.trim(),
    price_paise: Number(pricePaise) || 0,
    diet: diet || parent.diet || "V",
    is_active: true,
    sort_order: Number(sortOrder) || 1,
    created_at: now,
    updated_at: now
  };
  db.insertMenuVariant(newVar);
  res.status(201).json({ variant: newVar });
});

menuSettingsRouter.put("/variants/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const updates = req.body;
  const success = db.updateMenuVariant(id, updates);
  if (!success) return res.status(404).json({ error: "Variant not found" });
  res.json({ success: true, variant: db.findMenuVariantById(id) });
});

menuSettingsRouter.delete("/variants/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const success = db.deleteMenuVariant(id);
  if (!success) return res.status(404).json({ error: "Variant not found" });
  res.json({ success: true });
});

menuSettingsRouter.post("/items/:id/options", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const { name, extraPricePaise, sortOrder } = req.body;
  const parent = db.findMenuItemById(id);
  if (!parent) return res.status(404).json({ error: "Parent item not found" });

  const optId = "opt_" + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  const newOpt = {
    id: optId,
    item_id: id,
    code: `${parent.code}-opt-${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
    name: name.trim(),
    extra_price_paise: Number(extraPricePaise) || 0,
    is_active: true,
    sort_order: Number(sortOrder) || 1,
    created_at: now,
    updated_at: now
  };
  db.insertMenuItemOption(newOpt);
  res.status(201).json({ option: newOpt });
});

menuSettingsRouter.put("/options/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const updates = req.body;
  const success = db.updateMenuItemOption(id, updates);
  if (!success) return res.status(404).json({ error: "Option not found" });
  res.json({ success: true, option: db.findMenuItemOptionById(id) });
});

menuSettingsRouter.delete("/options/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const success = db.deleteMenuItemOption(id);
  if (!success) return res.status(404).json({ error: "Option not found" });
  res.json({ success: true });
});

// 5. Bulk Price Changes & History
menuSettingsRouter.post("/prices/single", (req: any, res: any) => {
  const { menuItemId, variantId, newPricePaise, reason, effectiveAt } = req.body;
  if (!menuItemId || newPricePaise === undefined) {
    return res.status(400).json({ error: "menuItemId and newPricePaise are required" });
  }

  const items = [{
    itemId: menuItemId,
    variantId: variantId || undefined,
    newPricePaise: Number(newPricePaise)
  }];

  try {
    const result = applyPriceChanges(
      db,
      items,
      req.user!.id,
      req.user!.fullName || req.user!.email || "Staff",
      reason ? String(reason).trim() : "Single price update",
      effectiveAt
    );
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to update price" });
  }
});

menuSettingsRouter.post("/prices/bulk-preview", (req: any, res: any) => {
  const changeType = req.body.changeType || req.body.adjustmentType || "percent";
  const rawValue = req.body.changeValue !== undefined ? req.body.changeValue : req.body.adjustmentValue;
  if (rawValue === undefined) {
    return res.status(400).json({ error: "changeType/adjustmentType and changeValue/adjustmentValue are required" });
  }

  const categoryIds = req.body.categoryIds || (req.body.categoryId ? [req.body.categoryId] : undefined);
  const itemIds = req.body.itemIds;

  let rounding = req.body.rounding;
  if (rounding === "nearest_1") rounding = 1;
  else if (rounding === "nearest_5") rounding = 5;
  else if (rounding === "nearest_10") rounding = 10;
  else if (rounding === "none") rounding = undefined;

  const effectiveChangeType = changeType === "fixed_rupees" ? "amount" : (changeType as any);
  const effectiveChangeValue = changeType === "fixed_rupees" ? Math.round(Number(rawValue) * 100) : Number(rawValue);

  const preview = previewBulkPriceChanges(db, {
    itemIds,
    categoryIds,
    changeType: effectiveChangeType,
    changeValue: effectiveChangeValue,
    rounding: rounding ? Number(rounding) as any : undefined
  });

  res.json({ preview, totalItems: preview.length });
});

menuSettingsRouter.post("/prices/bulk-apply", (req: any, res: any) => {
  let { items, reason, effectiveAt, effectiveMode } = req.body;
  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: "A reason is required for bulk price changes." });
  }

  // If items array wasn't provided directly, compute from adjustment parameters
  if (!items || !Array.isArray(items) || items.length === 0) {
    const changeType = req.body.changeType || req.body.adjustmentType || "percent";
    const rawValue = req.body.changeValue !== undefined ? req.body.changeValue : req.body.adjustmentValue;
    const categoryIds = req.body.categoryIds || (req.body.categoryId ? [req.body.categoryId] : undefined);
    const itemIds = req.body.itemIds;

    let rounding = req.body.rounding;
    if (rounding === "nearest_1") rounding = 1;
    else if (rounding === "nearest_5") rounding = 5;
    else if (rounding === "nearest_10") rounding = 10;
    else if (rounding === "none") rounding = undefined;

    const effectiveChangeType = changeType === "fixed_rupees" ? "amount" : (changeType as any);
    const effectiveChangeValue = changeType === "fixed_rupees" ? Math.round(Number(rawValue) * 100) : Number(rawValue);

    const preview = previewBulkPriceChanges(db, {
      itemIds,
      categoryIds,
      changeType: effectiveChangeType,
      changeValue: effectiveChangeValue,
      rounding: rounding ? Number(rounding) as any : undefined
    });

    items = preview.map(p => ({
      itemId: p.itemId,
      variantId: p.variantId,
      newPricePaise: p.newPricePaise
    }));
  }

  if (!items || items.length === 0) {
    return res.status(400).json({ error: "No items affected by adjustment." });
  }

  try {
    const result = applyPriceChanges(
      db,
      items,
      req.user!.id,
      req.user!.fullName || req.user!.email || "Staff",
      reason.trim(),
      effectiveAt
    );
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to apply price changes" });
  }
});

menuSettingsRouter.get("/prices/history", (req: any, res: any) => {
  const { itemId } = req.query;
  const history = db.getMenuPriceHistory(itemId ? String(itemId) : undefined);
  res.json({ history });
});

menuSettingsRouter.post(["/prices/undo-batch/:batchId", "/prices/undo/:batchId"], (req: any, res: any) => {
  const { batchId } = req.params;
  try {
    const result = undoPriceBatch(db, batchId, req.user!.id, req.user!.fullName || req.user!.email || "Staff");
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to undo price batch" });
  }
});

menuSettingsRouter.get("/prices/scheduled", (_req: Request, res: Response) => {
  checkAndApplyScheduledPriceChanges(db);
  const pending = db.getScheduledPriceChanges("pending");
  res.json({ scheduled: pending });
});

menuSettingsRouter.delete("/prices/scheduled/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const success = db.updateScheduledPriceChange(id, { status: "cancelled" });
  if (!success) {
    return res.status(404).json({ error: "Scheduled price change not found" });
  }

  logAudit({
    userId: req.user!.id,
    
    action: "menu:scheduled_price_cancelled",
    entityType: "scheduled_price_change",
    entityId: id
  } as any);

  res.json({ success: true } as any);
});

menuSettingsRouter.post("/prices/check-scheduled", (req: any, res: any) => {
  const asOf = req.body.asOf ? new Date(req.body.asOf) : new Date();
  const appliedCount = checkAndApplyScheduledPriceChanges(db, asOf);
  res.json({ success: true, appliedCount });
});

// 6. CSV Import & Export
menuSettingsRouter.get("/export.csv", (_req: Request, res: Response) => {
  const csv = exportMenuToCsv(db);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", 'attachment; filename="coastal-view-menu.csv"');
  res.send(csv);
});

menuSettingsRouter.post("/import-csv", (req: any, res: any) => {
  const { csvContent, dryRun, forcePrices } = req.body;
  if (!csvContent || typeof csvContent !== "string") {
    return res.status(400).json({ error: "csvContent string is required" });
  }

  // 1. Strict validation
  const validation = validateMenuCsv(db, csvContent);
  if (!validation.valid) {
    return res.status(400).json({
      error: "CSV validation failed. No changes were applied.",
      report: validation
    });
  }

  if (dryRun) {
    return res.json({
      success: true,
      dryRun: true,
      report: validation
    });
  }

  // 2. Apply import atomically
  const summary = importMenuFromCsv(db, {
    csvContent,
    forcePrices: forcePrices === true,
    userId: req.user!.id,
    userName: req.user!.fullName
  });

  logAudit({
    userId: req.user!.id,
    
    action: "menu:csv_imported",
    entityType: "menu_pricing",
    entityId: "bulk_csv",
    details: {
      categoriesCreated: summary.categoriesCreated,
      itemsCreated: summary.itemsCreated,
      itemsSkipped: summary.itemsSkipped,
      forcePrices: forcePrices === true
    }
  } as any);

  res.json({ success: true, summary, report: validation } as any);
});

menuSettingsRouter.post("/import/validate", (req: any, res: any) => {
  const { csvContent } = req.body;
  if (!csvContent || typeof csvContent !== "string") {
    return res.status(400).json({ error: "csvContent string is required" });
  }
  const report = validateMenuCsv(db, csvContent);
  res.json({ success: true, report });
});

menuSettingsRouter.post("/import/apply", (req: any, res: any) => {
  const { csvContent, forcePrices } = req.body;
  if (!csvContent || typeof csvContent !== "string") {
    return res.status(400).json({ error: "csvContent string is required" });
  }
  const report = validateMenuCsv(db, csvContent);
  if (!report.valid) {
    return res.status(400).json({ error: "Cannot apply CSV with validation errors", report });
  }
  const summary = importMenuFromCsv(db, {
    csvContent,
    forcePrices: forcePrices === true,
    userId: req.user!.id,
    userName: req.user!.fullName || req.user!.email || "Staff"
  });
  res.json({ success: true, summary, report });
});

// 7. Menu Notices CRUD
menuSettingsRouter.get("/notices", (_req: Request, res: Response) => {
  const notices = db.getMenuNotices();
  res.json({ notices });
});

menuSettingsRouter.put("/notices/:id", (req: any, res: any) => {
  const id = String(req.params.id) as string;
  const { enabled, text, title } = req.body;
  const updates: any = {};
  if (enabled !== undefined) updates.enabled = Boolean(enabled);
  if (text !== undefined) updates.text = text.trim();
  if (title !== undefined) updates.title = title.trim();

  const success = db.updateMenuNotice(id, updates);
  if (!success) return res.status(404).json({ error: "Notice not found" });

  logAudit({
    userId: req.user!.id,
    
    action: "menu:notice_update",
    entityType: "menu_notice",
    entityId: id,
    payload: updates
  } as any);

  res.json({ success: true, notice: db.findMenuNoticeByKey(id) } as any);
});

// 8. Printable Menu Data & PDF
menuSettingsRouter.get("/printable", (_req: Request, res: Response) => {
  const categories = (db.getMenuCategories as any)(false);
  const catMap = new Map<string, any>(categories.map((c: any) => [c.id, c]));
  const items = (db.getMenuItems as any)(false, false).map((i: any) => formatItemDTO(i, catMap));
  const notices = db.getMenuNotices().filter(n => n.enabled);

  res.json({
    hotelName: "Coastal View",
    tagline: "MANAGE BY ANI'S",
    categories: categories.map((c: any) => ({
      id: c.id,
      name: c.name,
      items: items.filter((it: any) => it.categoryId === c.id)
    })),
    notices: notices.map(n => ({ key: n.key, title: n.title, text: n.text }))
  });
});

menuSettingsRouter.get("/printable.html", (_req: Request, res: Response) => {
  const html = generatePrintableMenuHtml(db);
  res.setHeader("Content-Type", "text/html");
  res.send(html);
});

menuSettingsRouter.get("/printable.pdf", async (_req: Request, res: Response) => {
  try {
    const html = generatePrintableMenuHtml(db);
    const pdfBuffer = await generatePdfFromHtml(html, { format: "A4" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="coastal-view-food-menu.pdf"');
    res.send(pdfBuffer);
  } catch (err: any) {
    console.error("PDF generation error:", err);
    res.status(500).json({ error: "Failed to generate PDF: " + err.message });
  }
});

const VALID_TREATMENTS: TaxTreatment[] = [
  "restaurant_service",
  "goods_mrp",
  "exempt_nil",
  "non_gst_pass_through"
];

function findTargetRecordsForBulk(categoryId?: string, itemIds?: string[]) {
  const menuItems = (db.data.menuItems || []).filter((m: any) => {
    if (Array.isArray(itemIds) && itemIds.length > 0) return itemIds.includes(m.id);
    if (categoryId) return m.category_id === categoryId;
    return false;
  });
  return menuItems;
}

menuSettingsRouter.get("/tax-treatments/unclassified", (_req: Request, res: Response) => {
  res.json(db.getUnclassifiedTaxItems());
});

menuSettingsRouter.post("/tax-treatments/bulk-preview", (req: Request, res: Response) => {
  const { categoryId, itemIds, taxTreatment, taxCategoryId, mrpPaise, exemptReason } = req.body || {};
  if (!VALID_TREATMENTS.includes(taxTreatment)) {
    return res.status(400).json({ error: "Valid taxTreatment is required." });
  }
  const targets = findTargetRecordsForBulk(categoryId, itemIds);
  const warnings: string[] = [];
  const preview = targets.map((m: any) => {
    const mrpWarning =
      taxTreatment === "goods_mrp" && typeof mrpPaise === "number" && mrpPaise > 0 && m.price_paise > mrpPaise
        ? `Selling price ₹${(m.price_paise / 100).toFixed(2)} > printed MRP ₹${(mrpPaise / 100).toFixed(2)} (TODO: CONFIRM WITH CA: legal metrology rules)`
        : null;
    if (mrpWarning) warnings.push(`${m.name}: ${mrpWarning}`);
    return {
      id: m.id,
      name: m.name,
      pricePaise: m.price_paise,
      currentTreatment: m.tax_treatment || null,
      nextTreatment: taxTreatment,
      nextCategoryId: taxCategoryId || m.tax_category_id || null,
      mrpPaise: mrpPaise ?? m.mrp_paise ?? null,
      exemptReason: exemptReason || null,
      mrpWarning
    };
  });
  res.json({ count: preview.length, preview, warnings });
});

menuSettingsRouter.post("/tax-treatments/bulk-apply", (req: Request, res: Response) => {
  const { categoryId, itemIds, taxTreatment, taxCategoryId, mrpPaise, exemptReason, reason } = req.body || {};
  if (!VALID_TREATMENTS.includes(taxTreatment)) {
    return res.status(400).json({ error: "Valid taxTreatment is required." });
  }
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: "A written reason is required to change tax treatments." });
  }
  if (taxTreatment === "exempt_nil" && (!exemptReason || !String(exemptReason).trim())) {
    return res.status(400).json({ error: "An exempt reason is required for exempt/nil-rated items." });
  }

  const targets = findTargetRecordsForBulk(categoryId, itemIds);
  const now = new Date().toISOString();
  const warnings: string[] = [];

  for (const m of targets as any[]) {
    m.tax_treatment = taxTreatment;
    if (taxCategoryId) m.tax_category_id = taxCategoryId;
    if (mrpPaise !== undefined) m.mrp_paise = mrpPaise !== null ? Number(mrpPaise) : null;
    if (exemptReason !== undefined) m.exempt_reason = exemptReason || null;
    m.updated_at = now;
    if (taxTreatment === "goods_mrp" && m.mrp_paise && m.price_paise > m.mrp_paise) {
      warnings.push(`${m.name}: selling above MRP (TODO: CONFIRM WITH CA: legal metrology rules)`);
    }
  }
  db.save();

  logAudit({
    userId: req.user?.id,
    action: "menu:tax_treatment_bulk_updated",
    entityType: "menu_tax_treatment",
    entityId: categoryId || "custom_selection",
    afterState: { count: targets.length, taxTreatment, taxCategoryId, exemptReason },
    reason: String(reason).trim(),
    ipAddress: req.ip
  });

  res.json({ success: true, updatedCount: targets.length, warnings });
});

menuSettingsRouter.patch("/tax-treatments/item", (req: Request, res: Response) => {
  const { kind = "menu_item", id, taxTreatment, taxCategoryId, mrpPaise, exemptReason, reason } = req.body || {};
  if (!id || !VALID_TREATMENTS.includes(taxTreatment)) {
    return res.status(400).json({ error: "Valid id and taxTreatment are required." });
  }
  if (!reason || String(reason).trim().length < 3) {
    return res.status(400).json({ error: "A written reason is required." });
  }
  if (taxTreatment === "exempt_nil" && (!exemptReason || !String(exemptReason).trim())) {
    return res.status(400).json({ error: "An exempt reason is required for exempt/nil-rated items." });
  }

  let record: any;
  if (kind === "menu_item") record = (db.data.menuItems || []).find((x: any) => x.id === id);
  else if (kind === "menu_variant") record = (db.data.menuItemVariants || []).find((x: any) => x.id === id);
  else if (kind === "menu_option") record = (db.data.menuItemOptions || []).find((x: any) => x.id === id);
  else if (kind === "room_item") record = (db.data.roomItems || []).find((x: any) => x.id === id);
  else if (kind === "service") record = (db.data.servicesCatalogue || []).find((x: any) => x.id === id);

  if (!record) return res.status(404).json({ error: "Target item not found." });

  const prev = { tax_treatment: record.tax_treatment, tax_category_id: record.tax_category_id, mrp_paise: record.mrp_paise };
  record.tax_treatment = taxTreatment;
  if (taxCategoryId !== undefined) record.tax_category_id = taxCategoryId || undefined;
  if (mrpPaise !== undefined) record.mrp_paise = mrpPaise !== null ? Number(mrpPaise) : null;
  if (exemptReason !== undefined) record.exempt_reason = exemptReason || null;
  record.updated_at = new Date().toISOString();
  db.save();

  const price = Number(record.price_paise ?? record.extra_price_paise ?? 0);
  const mrpWarning =
    taxTreatment === "goods_mrp" && record.mrp_paise && price > record.mrp_paise
      ? `Selling price ₹${(price / 100).toFixed(2)} exceeds printed MRP ₹${(record.mrp_paise / 100).toFixed(2)} (TODO: CONFIRM WITH CA: legal metrology rules)`
      : null;

  logAudit({
    userId: req.user?.id,
    action: "menu:tax_treatment_updated",
    entityType: kind,
    entityId: id,
    beforeState: prev,
    afterState: { tax_treatment: record.tax_treatment, tax_category_id: record.tax_category_id, mrp_paise: record.mrp_paise },
    reason: String(reason).trim(),
    ipAddress: req.ip
  });

  res.json({ success: true, item: record, mrpWarning });
});
