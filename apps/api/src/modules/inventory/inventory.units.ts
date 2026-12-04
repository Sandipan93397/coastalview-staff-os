import { InventoryBaseUnit, InventoryStockUnit } from "@coastal-view/shared";
import { InventoryItemRecord, UnitConversionRecord } from "./inventory.types.js";

/**
 * Converts a display quantity in a given unit into an exact integer in base_unit (g, ml, piece).
 * Throws if unit is incompatible or quantity is invalid.
 */
export function toBaseUnitInteger(
  qty: number,
  unit: string,
  item: Pick<InventoryItemRecord, "base_unit" | "purchase_unit" | "purchase_conversion_base">,
  customConversions: UnitConversionRecord[] = []
): number {
  if (!Number.isFinite(qty) || qty < 0) {
    throw new Error(`Invalid quantity: ${qty}`);
  }
  const u = unit.trim().toLowerCase();

  // Check item-level purchase unit conversion first
  if (
    item.purchase_unit &&
    item.purchase_conversion_base &&
    u === item.purchase_unit.trim().toLowerCase()
  ) {
    return Math.round(qty * item.purchase_conversion_base);
  }

  // Check custom conversions table
  const custom = customConversions.find(
    c =>
      c.from_unit.trim().toLowerCase() === u &&
      c.to_base_unit === item.base_unit
  );
  if (custom) {
    return Math.round(qty * custom.multiplier);
  }

  // Standard metric / count integer conversions
  if (item.base_unit === "g") {
    if (u === "g" || u === "gram" || u === "grams") return Math.round(qty);
    if (u === "kg" || u === "kilogram" || u === "kilograms") return Math.round(qty * 1000);
  }
  if (item.base_unit === "ml") {
    if (u === "ml" || u === "millilitre" || u === "milliliter") return Math.round(qty);
    if (u === "l" || u === "litre" || u === "liter" || u === "litres" || u === "liters") {
      return Math.round(qty * 1000);
    }
  }
  if (item.base_unit === "piece") {
    if (u === "piece" || u === "pieces" || u === "pc" || u === "pcs") return Math.round(qty);
    if (u === "dozen" || u === "doz") return Math.round(qty * 12);
    if (u === "tray" && item.purchase_conversion_base) {
      return Math.round(qty * item.purchase_conversion_base);
    }
  }

  throw new Error(`Incompatible unit "${unit}" for base unit "${item.base_unit}"`);
}

export function getUnitMultiplierToBase(
  unit: string,
  baseUnit: InventoryBaseUnit,
  purchaseUnit?: string | null,
  purchaseConversionBase?: number | null
): number {
  const u = unit.trim().toLowerCase();
  if (purchaseUnit && purchaseConversionBase && u === purchaseUnit.trim().toLowerCase()) {
    return purchaseConversionBase;
  }
  if (baseUnit === "g") {
    if (u === "kg") return 1000;
    if (u === "g") return 1;
  }
  if (baseUnit === "ml") {
    if (u === "litre" || u === "l") return 1000;
    if (u === "ml") return 1;
  }
  if (baseUnit === "piece") {
    if (u === "dozen") return 12;
    if (u === "piece" || u === "pc") return 1;
  }
  return 1;
}

export function formatBaseQuantity(
  baseQty: number,
  stockUnit: InventoryStockUnit,
  baseUnit: InventoryBaseUnit
): string {
  if (baseUnit === "g") {
    if (stockUnit === "kg" || Math.abs(baseQty) >= 1000) {
      if (baseQty === 0) return "0 kg";
      const kg = (baseQty / 1000).toFixed(baseQty % 1000 === 0 ? 0 : 2).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
      return `${kg} kg`;
    }
    return `${baseQty} g`;
  }
  if (baseUnit === "ml") {
    if (stockUnit === "litre" || Math.abs(baseQty) >= 1000) {
      if (baseQty === 0) return "0 L";
      const l = (baseQty / 1000).toFixed(baseQty % 1000 === 0 ? 0 : 2).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
      return `${l} L`;
    }
    return `${baseQty} ml`;
  }
  return `${baseQty} pc`;
}
