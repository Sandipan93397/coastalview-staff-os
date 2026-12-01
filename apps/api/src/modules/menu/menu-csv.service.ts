import { MemoryDbClient } from "../../db/client.js";
import { parseCsv, CsvMenuRow } from "../../db/import-menu.js";

export interface CsvValidationReport {
  valid: boolean;
  errors: string[];
  totalRows: number;
  categoriesFound: number;
  itemsFound: number;
  variantsFound: number;
  preview: {
    type: string;
    code: string;
    name: string;
    category?: string;
    priceRupees?: number;
    diet?: string;
    action: "create" | "update" | "skip";
  }[];
}

export function validateMenuCsv(
  database: MemoryDbClient,
  csvContent: string
): CsvValidationReport {
  const rows = parseCsv(csvContent);
  const errors: string[] = [];
  const preview: CsvValidationReport["preview"] = [];

  const existingCategories = database.getMenuCategories();
  const existingCategoryCodes = new Set([
    ...existingCategories.map(c => c.code.toLowerCase()),
    ...existingCategories.map(c => c.name.toLowerCase())
  ]);
  const csvCategoryCodes = new Set<string>();

  const seenCodes = new Set<string>();
  const seenItemNames = new Set<string>();

  let catCount = 0;
  let itemCount = 0;
  let varCount = 0;

  // First pass: collect categories defined in CSV
  for (const r of rows) {
    if (r.type === "category") {
      catCount++;
      if (!r.code) errors.push(`Category row missing code: "${r.name}"`);
      if (!r.name) errors.push(`Category row missing name: "${r.code}"`);
      if (r.code) csvCategoryCodes.add(r.code.toLowerCase());
    }
  }

  // Second pass: validate items, variants, options
  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const rowNum = idx + 2; // header is row 1

    if (!r.code) {
      errors.push(`Row ${rowNum}: missing required code`);
      continue;
    }

    if (seenCodes.has(r.code)) {
      errors.push(`Row ${rowNum}: duplicate code "${r.code}"`);
    } else {
      seenCodes.add(r.code);
    }

    if (r.type === "category") {
      const exists = database.findMenuCategoryByCode(r.code);
      preview.push({
        type: "category",
        code: r.code,
        name: r.name,
        action: exists ? "update" : "create"
      });
    } else if (r.type === "item") {
      itemCount++;
      if (!r.name) {
        errors.push(`Row ${rowNum} (${r.code}): item name is required`);
      } else {
        const lowerName = r.name.toLowerCase();
        if (seenItemNames.has(lowerName)) {
          errors.push(`Row ${rowNum} (${r.code}): duplicate item name "${r.name}"`);
        }
        seenItemNames.add(lowerName);
      }

      if (!r.category_code) {
        errors.push(`Row ${rowNum} (${r.code}): item category_code is required`);
      } else {
        const catExists = existingCategoryCodes.has(r.category_code.toLowerCase()) || csvCategoryCodes.has(r.category_code.toLowerCase());
        if (!catExists) {
          errors.push(`Row ${rowNum} (${r.code}): unknown category "${r.category_code}"`);
        }
      }

      if (r.diet && !["V", "E", "N"].includes(r.diet.toUpperCase())) {
        errors.push(`Row ${rowNum} (${r.code}): invalid diet tag "${r.diet}". Must be V, E, or N.`);
      }

      if (r.price_paise !== undefined && r.price_paise !== "") {
        const p = Number(r.price_paise);
        if (isNaN(p) || !Number.isInteger(p) || p < 0) {
          errors.push(`Row ${rowNum} (${r.code}): invalid price_paise "${r.price_paise}". Must be non-negative integer paise.`);
        }
      }

      const existingItem = database.findMenuItemByCode(r.code);
      preview.push({
        type: "item",
        code: r.code,
        name: r.name,
        category: r.category_code,
        priceRupees: r.price_paise ? Number(r.price_paise) / 100 : undefined,
        diet: r.diet,
        action: existingItem ? "update" : "create"
      });
    } else if (r.type === "variant") {
      varCount++;
      if (!r.name) {
        errors.push(`Row ${rowNum} (${r.code}): variant name is required`);
      }
      if (!r.category_code) {
        errors.push(`Row ${rowNum} (${r.code}): variant must specify parent item code in category_code column`);
      } else {
        const parentItemExists = database.findMenuItemByCode(r.category_code) || rows.some(x => x.type === "item" && x.code === r.category_code);
        if (!parentItemExists) {
          errors.push(`Row ${rowNum} (${r.code}): unknown parent item "${r.category_code}" for variant`);
        }
      }

      if (!r.price_paise || isNaN(Number(r.price_paise)) || Number(r.price_paise) < 0) {
        errors.push(`Row ${rowNum} (${r.code}): variant price_paise is required and must be non-negative integer.`);
      }

      preview.push({
        type: "variant",
        code: r.code,
        name: r.name,
        category: r.category_code,
        priceRupees: r.price_paise ? Number(r.price_paise) / 100 : undefined,
        diet: r.diet,
        action: "create"
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    totalRows: rows.length,
    categoriesFound: catCount,
    itemsFound: itemCount,
    variantsFound: varCount,
    preview
  };
}

export function exportMenuToCsv(database: MemoryDbClient): string {
  const categories = database.getMenuCategories();
  const items = database.getMenuItems(true, false);
  const variants = database.getMenuVariants();
  const options = database.getMenuItemOptions();
  const notices = database.getMenuNotices();

  const lines: string[] = [
    "type,code,category_code,name,name_hi,diet,price_paise,note,tax_category,station,options,by_weight,needs_confirm,confirm_reason,sort_order"
  ];

  const escapeCsv = (val?: string | number | boolean | null) => {
    if (val === undefined || val === null) return "";
    const str = String(val);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  // 1. Categories
  for (const c of categories) {
    lines.push([
      "category",
      escapeCsv(c.code),
      "",
      escapeCsv(c.name),
      "",
      "",
      "",
      "",
      escapeCsv(c.default_tax_category_id || "restaurant_food"),
      escapeCsv(c.station || "kitchen"),
      "",
      "",
      "",
      "",
      escapeCsv(c.display_order)
    ].join(","));
  }

  // 2. Items
  const catCodeMap = new Map(categories.map(c => [c.id, c.code]));
  for (const item of items) {
    const catCode = catCodeMap.get(item.category_id) || item.category_id;
    const itemOpts = options.filter(o => o.item_id === item.id).map(o => o.name).join(", ");
    lines.push([
      "item",
      escapeCsv(item.code),
      escapeCsv(catCode),
      escapeCsv(item.name),
      escapeCsv(item.name_hi),
      escapeCsv(item.diet || (item.is_veg ? "V" : "N")),
      escapeCsv(item.price_paise),
      escapeCsv(item.note),
      escapeCsv(item.tax_category_id),
      escapeCsv(item.station),
      escapeCsv(itemOpts),
      escapeCsv(item.by_weight),
      escapeCsv(item.needs_confirm),
      escapeCsv(item.confirm_reason),
      escapeCsv(item.sort_order)
    ].join(","));
  }

  // 3. Variants
  const itemCodeMap = new Map(items.map(i => [i.id, i.code]));
  for (const v of variants) {
    const itemCode = itemCodeMap.get(v.item_id) || v.item_id;
    lines.push([
      "variant",
      escapeCsv(v.code),
      escapeCsv(itemCode),
      escapeCsv(v.name),
      "",
      escapeCsv(v.diet),
      escapeCsv(v.price_paise),
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      escapeCsv(v.sort_order)
    ].join(","));
  }

  // 4. Notices
  for (const n of notices) {
    lines.push([
      "notice",
      escapeCsv(n.key),
      "",
      escapeCsv(n.title),
      "",
      "",
      "",
      escapeCsv(n.text),
      "",
      "",
      "",
      "",
      "",
      "",
      escapeCsv(n.sort_order)
    ].join(","));
  }

  return lines.join("\n");
}
