import {
  InventoryBaseUnit,
  InventoryCategoryKey,
  InventorySettingsDTO,
  InventoryStockUnit,
  StockLedgerEntryType
} from "@coastal-view/shared";

export interface InventoryCategoryRecord {
  id: string;
  key: InventoryCategoryKey;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface SupplierRecord {
  id: string;
  name: string;
  phone?: string | null;
  items_supplied?: string | null;
  payment_terms?: string | null;
  balance_owed_paise: number;
  notes?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventoryItemRecord {
  id: string;
  code: string;
  name: string;
  category_id: string;
  stock_unit: InventoryStockUnit;
  base_unit: InventoryBaseUnit;
  purchase_unit?: string | null;
  purchase_conversion_base?: number | null;
  reorder_level_base: number;
  safety_stock_base: number;
  shelf_life_days?: number | null;
  storage_place?: string | null;
  default_supplier_id?: string | null;
  usable_yield_pct: number;
  track_per_plate: boolean;
  requires_expiry: boolean;
  is_active: boolean;
  linked_room_item_id?: string | null;
  notes?: string | null;
  weighted_avg_cost_per_base_paise: number;
  last_purchase_cost_per_base_paise: number;
  created_at: string;
  updated_at: string;
}

export interface UnitConversionRecord {
  id: string;
  inventory_item_id?: string | null;
  from_unit: string;
  to_base_unit: InventoryBaseUnit;
  multiplier: number;
  created_at: string;
}

export interface RecipeRecord {
  id: string;
  menu_item_id: string;
  variant_id?: string | null;
  option_id?: string | null;
  name: string;
  is_sub_recipe: boolean;
  is_active: boolean;
  needs_confirm: boolean;
  created_at: string;
  updated_at: string;
}

export interface RecipeVersionRecord {
  id: string;
  recipe_id: string;
  version_number: number;
  effective_from: string;
  created_by?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface RecipeLineRecord {
  id: string;
  recipe_version_id: string;
  inventory_item_id?: string | null;
  sub_recipe_id?: string | null;
  quantity_base: number;
  unit_label: string;
  needs_confirm: boolean;
}

export interface StockBatchRecord {
  id: string;
  inventory_item_id: string;
  location_id: string;
  batch_code?: string | null;
  expiry_date?: string | null;
  received_base: number;
  remaining_base: number;
  unit_cost_per_base_paise: number;
  purchase_receipt_id?: string | null;
  created_at: string;
}

export interface StockLedgerRecord {
  id: string;
  inventory_item_id: string;
  location_id: string;
  entry_type: StockLedgerEntryType;
  quantity_base: number; // positive for inflow, negative for outflow
  cost_per_base_paise: number;
  total_cost_paise: number;
  reference_type?: string | null;
  reference_id?: string | null;
  batch_id?: string | null;
  reason?: string | null;
  is_override: boolean;
  created_by?: string | null;
  created_at: string;
}

export interface StockReservationRecord {
  id: string;
  order_id: string;
  order_item_id?: string | null;
  inventory_item_id: string;
  location_id: string;
  quantity_base: number;
  status: "active" | "consumed" | "released";
  is_override: boolean;
  override_reason?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PurchaseReceiptRecord {
  id: string;
  receipt_number: string;
  supplier_id?: string | null;
  receipt_date: string;
  status: "draft" | "posted";
  bill_number?: string | null;
  bill_photo_key?: string | null;
  payment_status: "paid" | "unpaid" | "partly";
  paid_amount_paise: number;
  tax_paise: number;
  total_paise: number;
  expense_id?: string | null;
  received_by?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PurchaseLineRecord {
  id: string;
  purchase_receipt_id: string;
  inventory_item_id: string;
  purchase_qty_display: number;
  purchase_unit: string;
  quantity_base: number;
  unit_price_paise: number;
  tax_paise: number;
  line_total_paise: number;
  batch_code?: string | null;
  expiry_date?: string | null;
}

export interface SupplierPaymentRecord {
  id: string;
  supplier_id: string;
  purchase_receipt_id?: string | null;
  amount_paise: number;
  payment_mode: string;
  payment_date: string;
  expense_id?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface StockCountRecord {
  id: string;
  category_id?: string | null;
  location_id: string;
  status: "in_progress" | "pending_approval" | "posted";
  started_by?: string | null;
  approved_by?: string | null;
  notes?: string | null;
  created_at: string;
  posted_at?: string | null;
}

export interface StockCountLineRecord {
  id: string;
  stock_count_id: string;
  inventory_item_id: string;
  system_base: number;
  counted_base: number;
  difference_base: number;
  variance_cost_paise: number;
  reason?: string | null;
  idempotency_key?: string | null;
  counted_by?: string | null;
  counted_at: string;
}

export interface WastageRecord {
  id: string;
  inventory_item_id?: string | null;
  menu_item_id?: string | null;
  quantity_base: number;
  reason: "spoiled" | "dropped" | "burnt" | "returned_by_guest" | "expired" | "other";
  cost_paise: number;
  photo_key?: string | null;
  notes?: string | null;
  responsible_user_id?: string | null;
  recorded_by?: string | null;
  created_at: string;
}

export interface InventoryAlertRecord {
  id: string;
  inventory_item_id?: string | null;
  alert_type:
    | "low_stock"
    | "out_of_stock"
    | "expiry_soon"
    | "expired"
    | "negative_stock"
    | "unusual_usage"
    | "count_variance"
    | "price_jump"
    | "no_supplier"
    | "missing_recipe";
  state: "ok" | "active" | "snoozed";
  last_alarm_id?: string | null;
  snoozed_until?: string | null;
  last_triggered_at?: string | null;
  last_cleared_at?: string | null;
}

export interface IngredientPriceHistoryRecord {
  id: string;
  inventory_item_id: string;
  supplier_id?: string | null;
  purchase_receipt_id?: string | null;
  previous_cost_per_base_paise: number;
  new_cost_per_base_paise: number;
  change_pct: number;
  flagged_jump: boolean;
  recorded_at: string;
}

export type InventorySettingsRecord = InventorySettingsDTO;
