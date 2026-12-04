export type InventoryBaseUnit = "g" | "ml" | "piece";
export type InventoryStockUnit =
  | "kg"
  | "g"
  | "litre"
  | "ml"
  | "piece"
  | "packet"
  | "tray"
  | "dozen";

export type InventoryCategoryKey =
  | "meat_and_fish"
  | "vegetables"
  | "dairy_and_eggs"
  | "grains_and_pantry"
  | "oil_and_spices"
  | "beverages"
  | "packaging"
  | "cleaning"
  | "room_consumables"
  | "linen"
  | "other";

export type StockLedgerEntryType =
  | "opening"
  | "purchase"
  | "reservation"
  | "release"
  | "consumption"
  | "wastage"
  | "spoilage"
  | "return_to_supplier"
  | "transfer"
  | "adjustment"
  | "stock_count"
  | "staff_meal"
  | "complimentary"
  | "sample";

export type InventoryCostingMethod = "weighted_average" | "fifo";
export type InventoryConsumptionMoment = "preparing" | "ready";

export interface InventorySettingsDTO {
  consumptionMoment: InventoryConsumptionMoment;
  portionAlertLevel: number;
  allowCookStockOps: boolean;
  costingMethod: InventoryCostingMethod;
  priceJumpAlertPct: number;
  countApprovalThresholdPaise: number;
  expiryWarningDays: number;
  untrackedOverheadPaise: number;
  allowNegativeOverride: boolean;
  ringOnStockout: boolean;
  staffMealRequiresApproval: boolean;
  alertRecipients: string[];
  quietHoursEnabled: boolean;
}

export interface DishAvailabilityDTO {
  menuItemId: string;
  variantId?: string | null;
  optionId?: string | null;
  dishName?: string;
  categoryName?: string;
  hasRecipe: boolean;
  manualSoldOut: boolean;
  autoSoldOut: boolean;
  effectiveSoldOut: boolean;
  portionsAvailable: number | null; // null when no recipe (untracked)
  limitingIngredientId?: string | null;
  limitingIngredientName?: string | null;
  lowStockBadge: boolean;
  guestStatusText?: "Back soon" | "Only a few left" | null;
  staffStatusText?: string | null;
}

export interface InventoryItemDTO {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  categoryName: string;
  stockUnit: InventoryStockUnit;
  baseUnit: InventoryBaseUnit;
  purchaseUnit?: string | null;
  purchaseConversionBase?: number | null;
  reorderLevelBase: number;
  safetyStockBase: number;
  shelfLifeDays?: number | null;
  storagePlace?: string | null;
  defaultSupplierId?: string | null;
  defaultSupplierName?: string | null;
  usableYieldPct: number;
  trackPerPlate: boolean;
  requiresExpiry: boolean;
  isActive: boolean;
  onHandBase: number;
  reservedBase: number;
  availableBase: number;
  weightedAvgCostPerBasePaise: number;
  lastPurchaseCostPerBasePaise: number;
  stockValuePaise: number;
  status: "ok" | "low" | "out" | "negative";
  linkedRoomItemId?: string | null;
  notes?: string | null;
}
