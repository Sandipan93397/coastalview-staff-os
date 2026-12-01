import fs from "fs";
import path from "path";
import crypto from "crypto";
import { MemoryDbClient, MenuItemRecord, MenuCategoryRecord, MenuVariantRecord, MenuItemOptionRecord, MenuNoticeRecord } from "./client.js";

export interface MenuImportSummary {
  categoriesCreated: number;
  categoriesSkipped: number;
  itemsCreated: number;
  itemsSkipped: number;
  itemsFlaggedConfirm: { code: string; name: string; reason: string }[];
  demoItemsRemoved: string[];
  demoItemsSoftDeleted: string[];
  variantsCreated: number;
  optionsCreated: number;
  noticesCreated: number;
}

export interface CsvMenuRow {
  type: string;
  code: string;
  category_code: string;
  name: string;
  name_hi?: string;
  diet?: string;
  price_paise?: string;
  note?: string;
  tax_category?: string;
  station?: string;
  options?: string;
  by_weight?: string;
  needs_confirm?: string;
  confirm_reason?: string;
  sort_order?: string;
}

export function parseCsv(content: string): CsvMenuRow[] {
  const lines = content.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length === 0) return [];

  // Parse header
  const headerLine = lines[0];
  const headers = parseCsvLine(headerLine);

  const rows: CsvMenuRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.startsWith("#")) continue;
    const values = parseCsvLine(rawLine);
    const row: any = {};
    headers.forEach((h, idx) => {
      row[h.trim()] = values[idx] !== undefined ? values[idx].trim() : "";
    });
    if (row.type && row.code) {
      rows.push(row as CsvMenuRow);
    }
  }

  return rows;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

export function importMenuFromCsv(
  database: MemoryDbClient,
  options: {
    csvPath?: string;
    csvContent?: string;
    forcePrices?: boolean;
    dryRun?: boolean;
    userId?: string;
    userName?: string;
  } = {}
): MenuImportSummary {
  let content = options.csvContent;
  if (!content) {
    const candidates = [
      options.csvPath,
      path.resolve(process.cwd(), "db/seeds/menu.csv"),
      path.resolve(process.cwd(), "../../db/seeds/menu.csv"),
      path.resolve(process.cwd(), "../../../db/seeds/menu.csv")
    ].filter(Boolean) as string[];

    for (const p of candidates) {
      if (fs.existsSync(p)) {
        content = fs.readFileSync(p, "utf-8");
        break;
      }
    }
  }

  if (!content) {
    throw new Error("menu.csv not found at configured paths.");
  }

  const rows = parseCsv(content);
  const summary: MenuImportSummary = {
    categoriesCreated: 0,
    categoriesSkipped: 0,
    itemsCreated: 0,
    itemsSkipped: 0,
    itemsFlaggedConfirm: [],
    demoItemsRemoved: [],
    demoItemsSoftDeleted: [],
    variantsCreated: 0,
    optionsCreated: 0,
    noticesCreated: 0
  };

  if (options.dryRun) {
    // Dry run preview validation only
    return summary;
  }

  // 1. Clean up demo items (only items from the original 12 demo items)
  const DEMO_ITEMS = [
    { id: "menu_chai", name: "Masala Chai" },
    { id: "menu_coffee", name: "Filter Coffee" },
    { id: "menu_lime_soda", name: "Fresh Lime Soda" },
    { id: "menu_water", name: "Mineral Water (1L)" },
    { id: "menu_paratha", name: "Aloo Paratha with Curd" },
    { id: "menu_omelette", name: "Bread Omelette / Toast" },
    { id: "menu_sandwich", name: "Veg Sandwich" },
    { id: "menu_fries", name: "French Fries" },
    { id: "menu_paneer", name: "Paneer Butter Masala" },
    { id: "menu_dal_rice", name: "Dal Tadka & Rice" },
    { id: "menu_jamun", name: "Gulab Jamun (2)" },
    { id: "menu_icecream", name: "Ice Cream" }
  ];

  for (const demo of DEMO_ITEMS) {
    const existing = database.findMenuItemById(demo.id);
    if (!existing) continue;

    // Check if demo item has order history
    const hasOrderHistory = (database.data.orderItems || []).some(oi => oi.menu_item_id === demo.id);
    if (hasOrderHistory) {
      if (!existing.is_deleted) {
        existing.is_deleted = true;
        existing.is_active = false;
        existing.is_sold_out = true;
        existing.show_in_pos = false;
        existing.show_in_portal = false;
        existing.deleted_at = new Date().toISOString();
        summary.demoItemsSoftDeleted.push(`${demo.name} (${demo.id})`);
      }
    } else {
      const idx = database.data.menuItems.findIndex(m => m.id === demo.id);
      if (idx !== -1) {
        database.data.menuItems.splice(idx, 1);
        summary.demoItemsRemoved.push(`${demo.name} (${demo.id})`);
      }
    }
  }

  // Also clean up obsolete demo categories if they have no active items
  const DEMO_CAT_IDS = ["cat_beverages", "cat_breakfast", "cat_snacks", "cat_main", "cat_dessert"];
  for (const catId of DEMO_CAT_IDS) {
    const hasRemainingItems = (database.data.menuItems || []).some(m => m.category_id === catId && !m.is_deleted);
    if (!hasRemainingItems) {
      const catIdx = (database.data.menuCategories || []).findIndex(c => c.id === catId);
      if (catIdx !== -1) {
        database.data.menuCategories.splice(catIdx, 1);
      }
    }
  }

  const categoryRows = rows.filter(r => r.type === "category");
  const itemRows = rows.filter(r => r.type === "item");
  const variantRows = rows.filter(r => r.type === "variant");
  const noticeRows = rows.filter(r => r.type === "notice");

  // 2. Import categories
  for (const r of categoryRows) {
    const existing = database.findMenuCategoryByCode(r.code);
    if (existing) {
      summary.categoriesSkipped++;
    } else {
      const catId = "cat_" + r.code.replace(/-/g, "_");
      const newCat: MenuCategoryRecord = {
        id: catId,
        code: r.code,
        name: r.name,
        display_order: parseInt(r.sort_order || "0") || 1,
        default_tax_category_id: r.tax_category || "restaurant_food",
        station: (r.station as any) || "kitchen",
        time_window: r.code === "breakfast" ? { start: "07:00", end: "11:00" } : null,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      database.insertMenuCategory(newCat);
      summary.categoriesCreated++;
    }
  }

  // 3. Import items
  const batchId = "batch_seed_" + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();

  for (const r of itemRows) {
    const cat = database.findMenuCategoryByCode(r.category_code);
    const categoryId = cat ? cat.id : (r.category_code || "cat_general");

    const existing = database.findMenuItemByCode(r.code);
    const pricePaise = r.price_paise ? parseInt(r.price_paise) : 0;
    const isNeedsConfirm = r.needs_confirm === "true";

    if (isNeedsConfirm) {
      summary.itemsFlaggedConfirm.push({
        code: r.code,
        name: r.name,
        reason: r.confirm_reason || "Flagged for confirmation"
      });
    }

    if (existing) {
      if (options.forcePrices && existing.price_paise !== pricePaise && pricePaise > 0) {
        const oldPrice = existing.price_paise;
        existing.price_paise = pricePaise;
        existing.updated_at = now;
        database.insertMenuPriceHistory({
          id: "mph_" + crypto.randomUUID(),
          batch_id: batchId,
          item_id: existing.id,
          item_name: existing.name,
          old_price_paise: oldPrice,
          new_price_paise: pricePaise,
          changed_by_user_id: options.userId || "system_import",
          changed_by_name: options.userName || "System Seed",
          reason: "Seed force import",
          created_at: now
        });
      }
      summary.itemsSkipped++;
    } else {
      const itemId = "item_" + r.code.replace(/-/g, "_");
      const diet = (r.diet as "V" | "E" | "N") || "V";
      const newItem: MenuItemRecord = {
        id: itemId,
        code: r.code,
        category_id: categoryId,
        name: r.name,
        name_hi: r.name_hi || undefined,
        diet,
        is_veg: diet === "V",
        price_paise: pricePaise,
        tax_percent: 5,
        tax_category_id: r.tax_category || (cat?.default_tax_category_id) || "restaurant_food",
        station: (r.station as any) || cat?.station || "kitchen",
        is_sold_out: false,
        prep_time_minutes: 10,
        note: r.note || undefined,
        sort_order: parseInt(r.sort_order || "0") || 1,
        is_active: true,
        show_in_pos: true,
        show_in_portal: true,
        by_weight: r.by_weight === "true",
        needs_confirm: isNeedsConfirm,
        confirm_reason: r.confirm_reason || undefined,
        created_at: now,
        updated_at: now
      };
      database.insertMenuItem(newItem);
      summary.itemsCreated++;

      // Free options if printed in options column
      if (r.options) {
        const optionNames = r.options.split(",").map(o => o.trim()).filter(Boolean);
        optionNames.forEach((optName, oIdx) => {
          const optCode = r.code + "-opt-" + optName.toLowerCase().replace(/[^a-z0-9]/g, "-");
          const optId = "opt_" + crypto.randomUUID().slice(0, 8);
          database.insertMenuItemOption({
            id: optId,
            item_id: itemId,
            code: optCode,
            name: optName,
            extra_price_paise: 0,
            is_active: true,
            sort_order: oIdx + 1,
            created_at: now,
            updated_at: now
          });
          summary.optionsCreated++;
        });
      }
    }
  }

  // 4. Import variants
  for (const r of variantRows) {
    const parentItem = database.findMenuItemByCode(r.category_code);
    if (!parentItem) continue;

    const existingVariants = database.getMenuVariants(parentItem.id);
    const existing = existingVariants.find(v => v.code === r.code || v.name.toLowerCase() === r.name.toLowerCase());
    const pricePaise = r.price_paise ? parseInt(r.price_paise) : 0;

    if (existing) {
      if (options.forcePrices && existing.price_paise !== pricePaise && pricePaise > 0) {
        const oldPrice = existing.price_paise;
        existing.price_paise = pricePaise;
        existing.updated_at = now;
        database.insertMenuPriceHistory({
          id: "mph_" + crypto.randomUUID(),
          batch_id: batchId,
          item_id: parentItem.id,
          variant_id: existing.id,
          item_name: parentItem.name,
          variant_name: existing.name,
          old_price_paise: oldPrice,
          new_price_paise: pricePaise,
          changed_by_user_id: options.userId || "system_import",
          changed_by_name: options.userName || "System Seed",
          reason: "Seed force import",
          created_at: now
        });
      }
    } else {
      const varId = "var_" + crypto.randomUUID().slice(0, 8);
      const varDiet = (r.diet as "V" | "E" | "N") || parentItem.diet || "V";
      const newVariant: MenuVariantRecord = {
        id: varId,
        item_id: parentItem.id,
        code: r.code,
        name: r.name,
        price_paise: pricePaise,
        diet: varDiet,
        is_active: true,
        sort_order: parseInt(r.sort_order || "0") || 1,
        created_at: now,
        updated_at: now
      };
      database.insertMenuVariant(newVariant);
      summary.variantsCreated++;
    }
  }

  // 5. Import notices
  const NOTICE_TEXTS: Record<string, string> = {
    "notice-contact": "+91 7812027551",
    "notice-weight": "Fish & Chicken P.R.C., per item as per kg – ₹300/kg. Mutton ₹350/kg.",
    "notice-outside-food": "Outside food not allowed.",
    "notice-hookah": "Drinks & hookah available."
  };

  for (const r of noticeRows) {
    const existing = database.findMenuNoticeByKey(r.code);
    if (!existing) {
      const isHookah = r.code === "notice-hookah";
      const notice: MenuNoticeRecord = {
        id: "not_" + r.code.replace(/-/g, "_"),
        key: r.code,
        title: r.name,
        text: NOTICE_TEXTS[r.code] || r.name,
        enabled: isHookah ? false : true,
        sort_order: parseInt(r.sort_order || "0") || 1,
        notes: isHookah ? "TODO CONFIRM WITH LAWYER: hookah and tobacco rules" : undefined,
        created_at: now,
        updated_at: now
      };
      database.insertMenuNotice(notice);
      summary.noticesCreated++;
    }
  }

  // Save database to disk
  database.save();

  return summary;
}

// Standalone CLI runner
async function runCli() {
  const isMain = process.argv[1] && (
    process.argv[1].endsWith("import-menu.ts") ||
    process.argv[1].endsWith("import-menu.js")
  );
  if (!isMain) return;

  const { db } = await import("./client.js");
  const force = process.argv.includes("--force-prices");
  const summary = importMenuFromCsv(db, { forcePrices: force });
  console.log("=== COASTAL VIEW MENU IMPORT COMPLETE ===");
  console.log(`Categories created: ${summary.categoriesCreated}`);
  console.log(`Categories skipped: ${summary.categoriesSkipped}`);
  console.log(`Items created:      ${summary.itemsCreated}`);
  console.log(`Items skipped:      ${summary.itemsSkipped}`);
  console.log(`Variants created:   ${summary.variantsCreated}`);
  console.log(`Options created:    ${summary.optionsCreated}`);
  console.log(`Notices created:    ${summary.noticesCreated}`);
  console.log(`Demo items deleted: ${summary.demoItemsRemoved.length}`);
  summary.demoItemsRemoved.forEach(d => console.log(`  - Deleted: ${d}`));
  console.log(`Demo items soft-del:${summary.demoItemsSoftDeleted.length}`);
  summary.demoItemsSoftDeleted.forEach(d => console.log(`  - Soft-deleted: ${d}`));
  console.log(`Items flagged CONFIRM: ${summary.itemsFlaggedConfirm.length}`);
  summary.itemsFlaggedConfirm.forEach(c => console.log(`  - [CONFIRM] ${c.code} (${c.name}): ${c.reason}`));
}

runCli().catch(err => {
  console.error("Menu import failed:", err);
  process.exit(1);
});
