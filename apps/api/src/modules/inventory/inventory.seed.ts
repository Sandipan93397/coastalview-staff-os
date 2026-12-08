import crypto from "crypto";
import { LocalJsonDb } from "../../db/client.js";
import {
  InventoryBaseUnit,
  InventoryCategoryKey,
  InventorySettingsDTO,
  InventoryStockUnit
} from "@coastal-view/shared";

export const DEFAULT_INVENTORY_SETTINGS: InventorySettingsDTO = {
  consumptionMoment: "preparing",
  portionAlertLevel: 3,
  allowCookStockOps: false,
  costingMethod: "weighted_average",
  priceJumpAlertPct: 15,
  countApprovalThresholdPaise: 50000, // ₹500
  expiryWarningDays: 3,
  untrackedOverheadPaise: 500, // ₹5 per plate for untracked tiny items
  allowNegativeOverride: true,
  ringOnStockout: false,
  staffMealRequiresApproval: true,
  alertRecipients: ["manager", "lead_cook", "owner"],
  quietHoursEnabled: true
};

const CATEGORIES: Array<{ key: InventoryCategoryKey; name: string; sort: number }> = [
  { key: "meat_and_fish", name: "Meat and fish", sort: 1 },
  { key: "vegetables", name: "Vegetables", sort: 2 },
  { key: "dairy_and_eggs", name: "Dairy and eggs", sort: 3 },
  { key: "grains_and_pantry", name: "Grains and pantry", sort: 4 },
  { key: "oil_and_spices", name: "Oil and spices", sort: 5 },
  { key: "beverages", name: "Beverages", sort: 6 },
  { key: "packaging", name: "Packaging", sort: 7 },
  { key: "cleaning", name: "Cleaning", sort: 8 },
  { key: "room_consumables", name: "Room consumables", sort: 9 },
  { key: "linen", name: "Linen", sort: 10 },
  { key: "other", name: "Other", sort: 11 }
];

interface StarterItemSpec {
  code: string;
  name: string;
  categoryKey: InventoryCategoryKey;
  stockUnit: InventoryStockUnit;
  baseUnit: InventoryBaseUnit;
  trackPerPlate?: boolean;
  requiresExpiry?: boolean;
  purchaseUnit?: string;
  purchaseConversionBase?: number;
}

const STARTER_ITEMS: StarterItemSpec[] = [
  // Meat & Fish
  { code: "ing-chicken-raw", name: "Chicken (raw)", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-mutton", name: "Mutton", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-pomfret", name: "Pomfret", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-parshe", name: "Parshe", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-hilsa", name: "Hilsa", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-prawn", name: "Prawn", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-crab", name: "Crab", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-katla", name: "Katla", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-ruhi", name: "Ruhi", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-bhetki", name: "Bhetki", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-vola", name: "Vola", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-amudi", name: "Amudi", categoryKey: "meat_and_fish", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },

  // Dairy & Eggs
  { code: "ing-eggs", name: "Eggs", categoryKey: "dairy_and_eggs", stockUnit: "piece", baseUnit: "piece", purchaseUnit: "tray", purchaseConversionBase: 30, requiresExpiry: true },
  { code: "ing-paneer", name: "Paneer", categoryKey: "dairy_and_eggs", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-milk", name: "Milk", categoryKey: "dairy_and_eggs", stockUnit: "litre", baseUnit: "ml", requiresExpiry: true },
  { code: "ing-curd", name: "Curd / Dahi", categoryKey: "dairy_and_eggs", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },
  { code: "ing-butter", name: "Butter", categoryKey: "dairy_and_eggs", stockUnit: "kg", baseUnit: "g", requiresExpiry: true },

  // Vegetables
  { code: "ing-potatoes", name: "Potatoes", categoryKey: "vegetables", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-onions", name: "Onions", categoryKey: "vegetables", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-tomatoes", name: "Tomatoes", categoryKey: "vegetables", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-vegetables", name: "Mixed Vegetables", categoryKey: "vegetables", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-begun", name: "Brinjal (Begun)", categoryKey: "vegetables", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-gobi", name: "Cauliflower (Gobi)", categoryKey: "vegetables", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-vindi", name: "Okra (Vindi)", categoryKey: "vegetables", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-mushroom", name: "Mushroom", categoryKey: "vegetables", stockUnit: "packet", baseUnit: "g", purchaseUnit: "packet", purchaseConversionBase: 200 },
  { code: "ing-baby-corn", name: "Baby Corn", categoryKey: "vegetables", stockUnit: "packet", baseUnit: "g", purchaseUnit: "packet", purchaseConversionBase: 200 },
  { code: "ing-lemon", name: "Lemon", categoryKey: "vegetables", stockUnit: "piece", baseUnit: "piece" },

  // Grains & Pantry
  { code: "ing-rice", name: "Rice", categoryKey: "grains_and_pantry", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-flour", name: "Flour (Atta / Maida)", categoryKey: "grains_and_pantry", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-dal", name: "Dal", categoryKey: "grains_and_pantry", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-chana", name: "Chana", categoryKey: "grains_and_pantry", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-bread", name: "Bread", categoryKey: "grains_and_pantry", stockUnit: "packet", baseUnit: "piece", purchaseUnit: "packet", purchaseConversionBase: 12 },
  { code: "ing-noodles", name: "Chowmin Noodles", categoryKey: "grains_and_pantry", stockUnit: "packet", baseUnit: "g", purchaseUnit: "packet", purchaseConversionBase: 500 },
  { code: "ing-maggie", name: "Maggie Noodles", categoryKey: "grains_and_pantry", stockUnit: "packet", baseUnit: "piece", purchaseUnit: "packet", purchaseConversionBase: 1 },
  { code: "ing-papad", name: "Papad", categoryKey: "grains_and_pantry", stockUnit: "piece", baseUnit: "piece" },
  { code: "ing-kaju", name: "Cashew (Kaju)", categoryKey: "grains_and_pantry", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-peanut", name: "Peanuts", categoryKey: "grains_and_pantry", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-posto", name: "Poppy Seeds (Posto)", categoryKey: "grains_and_pantry", stockUnit: "kg", baseUnit: "g" },

  // Oil & Spices
  { code: "ing-oil", name: "Cooking Oil", categoryKey: "oil_and_spices", stockUnit: "litre", baseUnit: "ml" },
  { code: "ing-sugar", name: "Sugar", categoryKey: "oil_and_spices", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-salt", name: "Salt", categoryKey: "oil_and_spices", stockUnit: "kg", baseUnit: "g", trackPerPlate: false },
  { code: "ing-spices", name: "Spices Mix", categoryKey: "oil_and_spices", stockUnit: "kg", baseUnit: "g", trackPerPlate: false },
  { code: "ing-gas", name: "Cooking Gas (LPG)", categoryKey: "other", stockUnit: "kg", baseUnit: "g", trackPerPlate: false },

  // Beverages
  { code: "ing-tea", name: "Tea Leaves", categoryKey: "beverages", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-green-tea", name: "Green Tea Bags", categoryKey: "beverages", stockUnit: "piece", baseUnit: "piece" },
  { code: "ing-coffee", name: "Coffee", categoryKey: "beverages", stockUnit: "kg", baseUnit: "g" },
  { code: "ing-soda", name: "Soda / Cold Drinks", categoryKey: "beverages", stockUnit: "litre", baseUnit: "ml" },
  { code: "ing-syrup", name: "Mocktail Syrup", categoryKey: "beverages", stockUnit: "litre", baseUnit: "ml" },

  // Room Consumables & Linen
  { code: "room-towel", name: "Towel", categoryKey: "linen", stockUnit: "piece", baseUnit: "piece" },
  { code: "room-soap", name: "Soap", categoryKey: "room_consumables", stockUnit: "piece", baseUnit: "piece" },
  { code: "room-shampoo", name: "Shampoo", categoryKey: "room_consumables", stockUnit: "piece", baseUnit: "piece" },
  { code: "room-water-bottle", name: "Water Bottle", categoryKey: "room_consumables", stockUnit: "piece", baseUnit: "piece" },
  { code: "room-pillow", name: "Pillow", categoryKey: "linen", stockUnit: "piece", baseUnit: "piece" },
  { code: "room-blanket", name: "Blanket", categoryKey: "linen", stockUnit: "piece", baseUnit: "piece" },
  { code: "room-slippers", name: "Slippers", categoryKey: "room_consumables", stockUnit: "piece", baseUnit: "piece" },
  { code: "room-toothbrush-kit", name: "Toothbrush Kit", categoryKey: "room_consumables", stockUnit: "piece", baseUnit: "piece" }
];

export function ensureInventorySeeded(
  customDb: LocalJsonDb,
  options?: { seedWorkedExample?: boolean }
): void {
  const d = customDb.data;
  if (!d.inventoryCategories) d.inventoryCategories = [];
  if (!d.inventoryItems) d.inventoryItems = [];
  if (!d.unitConversions) d.unitConversions = [];
  if (!d.recipes) d.recipes = [];
  if (!d.recipeVersions) d.recipeVersions = [];
  if (!d.recipeLines) d.recipeLines = [];
  if (!d.stockBatches) d.stockBatches = [];
  if (!d.stockLedger) d.stockLedger = [];
  if (!d.stockReservations) d.stockReservations = [];
  if (!d.suppliers) d.suppliers = [];
  if (!d.purchaseReceipts) d.purchaseReceipts = [];
  if (!d.purchaseLines) d.purchaseLines = [];
  if (!d.supplierPayments) d.supplierPayments = [];
  if (!d.stockCounts) d.stockCounts = [];
  if (!d.stockCountLines) d.stockCountLines = [];
  if (!d.wastageRecords) d.wastageRecords = [];
  if (!d.inventoryAlerts) d.inventoryAlerts = [];
  if (!d.ingredientPriceHistory) d.ingredientPriceHistory = [];
  if (!d.inventorySettings) {
    d.inventorySettings = { ...DEFAULT_INVENTORY_SETTINGS };
  }

  const now = new Date().toISOString();

  // 1. Seed Categories
  const catByKey = new Map(d.inventoryCategories.map(c => [c.key, c]));
  for (const cat of CATEGORIES) {
    if (!catByKey.has(cat.key)) {
      const rec = {
        id: `inv_cat_${cat.key}`,
        key: cat.key,
        name: cat.name,
        sort_order: cat.sort,
        created_at: now
      };
      d.inventoryCategories.push(rec);
      catByKey.set(cat.key, rec);
    }
  }

  // 2. Seed Starter Items (with 0 stock, no invented recipes)
  const itemByCode = new Map(d.inventoryItems.map(i => [i.code, i]));
  for (const spec of STARTER_ITEMS) {
    if (!itemByCode.has(spec.code)) {
      const cat = catByKey.get(spec.categoryKey)!;
      const roomItem = d.roomItemCatalogue?.find(
        r => r.name.toLowerCase().includes(spec.name.toLowerCase()) || spec.name.toLowerCase().includes(r.name.toLowerCase())
      );
      const rec = {
        id: `inv_item_${spec.code.replace(/[^a-z0-9]/gi, "_")}`,
        code: spec.code,
        name: spec.name,
        category_id: cat.id,
        stock_unit: spec.stockUnit,
        base_unit: spec.baseUnit,
        purchase_unit: spec.purchaseUnit ?? null,
        purchase_conversion_base: spec.purchaseConversionBase ?? null,
        reorder_level_base: 0,
        safety_stock_base: 0,
        shelf_life_days: null,
        storage_place: spec.categoryKey === "linen" || spec.categoryKey === "room_consumables" ? "Housekeeping Store" : "Main Kitchen Store",
        default_supplier_id: null,
        usable_yield_pct: 100,
        track_per_plate: spec.trackPerPlate !== false,
        requires_expiry: spec.requiresExpiry === true,
        is_active: true,
        linked_room_item_id: roomItem?.id ?? null,
        notes: null,
        weighted_avg_cost_per_base_paise: 0,
        last_purchase_cost_per_base_paise: 0,
        created_at: now,
        updated_at: now
      };
      d.inventoryItems.push(rec);
      itemByCode.set(spec.code, rec);
    }
  }

  // 3. Seed Worked Example ONLY when explicitly requested so menus
  // stay available until staff manually configure recipes.
  const shouldSeedWorkedExample = Boolean(options?.seedWorkedExample);
  const chickenItem = itemByCode.get("ing-chicken-raw");
  if (shouldSeedWorkedExample && chickenItem && d.menuItems && d.menuItems.length > 0) {
    const chilliTargets = d.menuItems.filter(
      m =>
        !m.is_deleted &&
        (m.code === "chicken-chilly-manchurian-garlic" ||
          m.code === "dry-chilly-chicken-6-pc" ||
          m.name.toLowerCase().includes("chilli chicken") ||
          m.name.toLowerCase().includes("chilly chicken"))
    );

    for (const target of chilliTargets) {
      const existing = d.recipes.find(r => r.menu_item_id === target.id && !r.variant_id && !r.option_id);
      if (!existing) {
        const recipeId = `rec_confirm_${target.id}`;
        const versionId = `recv_confirm_${target.id}_v1`;
        d.recipes.push({
          id: recipeId,
          menu_item_id: target.id,
          variant_id: null,
          option_id: null,
          name: `${target.name} (CONFIRM)`,
          is_sub_recipe: false,
          is_active: true,
          needs_confirm: true,
          created_at: now,
          updated_at: now
        });
        d.recipeVersions.push({
          id: versionId,
          recipe_id: recipeId,
          version_number: 1,
          effective_from: now,
          created_by: "system-seed",
          notes: "CONFIRM: Worked example seed (250 g Chicken raw per plate)",
          created_at: now
        });
        d.recipeLines.push({
          id: crypto.randomUUID(),
          recipe_version_id: versionId,
          inventory_item_id: chickenItem.id,
          sub_recipe_id: null,
          quantity_base: 250, // 250 g
          unit_label: "g",
          needs_confirm: true
        });
      }
    }
  }
}
