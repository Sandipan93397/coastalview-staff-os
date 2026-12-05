import crypto from "crypto";
import { computeGstTaxes, GroupMealDTO, SetMenuDTO } from "@coastal-view/shared";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";

function ensureFoodCollections(): void {
  if (!db.data.setMenus) db.data.setMenus = [];
  if (!db.data.setMenuItems) db.data.setMenuItems = [];
  if (!db.data.groupMeals) db.data.groupMeals = [];
  if (!db.data.groupMealItems) db.data.groupMealItems = [];
  if (!db.data.stockReservations) db.data.stockReservations = [];
  if (!db.data.inventoryAlerts) db.data.inventoryAlerts = [];
  if (!db.data.kots) db.data.kots = [];
  if (!db.data.alarms) db.data.alarms = [];
}

export function listSetMenus(): SetMenuDTO[] {
  ensureFoodCollections();
  return (db.data.setMenus || []).map((sm: any) => ({
    ...sm,
    items: (db.data.setMenuItems || []).filter((i: any) => i.set_menu_id === sm.id)
  }));
}

export function upsertSetMenu(payload: Partial<SetMenuDTO>, staffUserId?: string): SetMenuDTO {
  ensureFoodCollections();
  if (!payload.name?.trim()) throw new Error("Set menu name is required.");
  const now = new Date().toISOString();
  const id = payload.id || "sm_" + crypto.randomUUID();
  const existingIdx = (db.data.setMenus || []).findIndex((s: any) => s.id === id);
  const record = {
    id,
    name: payload.name.trim(),
    description: payload.description || null,
    price_per_adult_paise: Math.max(0, Math.round(payload.price_per_adult_paise || 0)),
    price_per_child_paise: Math.max(0, Math.round(payload.price_per_child_paise || 0)),
    meal_type: payload.meal_type || "lunch_dinner",
    is_active: payload.is_active !== false,
    created_at: existingIdx >= 0 ? db.data.setMenus![existingIdx].created_at : now,
    updated_at: now
  };
  if (existingIdx >= 0) db.data.setMenus![existingIdx] = record;
  else db.data.setMenus!.push(record);

  if (payload.items) {
    db.data.setMenuItems = (db.data.setMenuItems || []).filter((i: any) => i.set_menu_id !== id);
    for (const item of payload.items) {
      db.data.setMenuItems.push({
        id: "smi_" + crypto.randomUUID(),
        set_menu_id: id,
        menu_item_id: item.menu_item_id,
        menu_item_name: item.menu_item_name,
        variant_name: item.variant_name || null,
        quantity_per_head: Number(item.quantity_per_head || 1)
      });
    }
  }
  db.save();
  logAudit({ userId: staffUserId, action: "set_menu:upserted", entityType: "set_menu", entityId: id, reason: `Saved set menu ${record.name}` });
  return listSetMenus().find(s => s.id === id)!;
}

export function checkMealIngredientStock(
  items: Array<{ menu_item_id: string; menu_item_name: string; quantity: number }>
): Array<{ ingredientId: string; ingredientName: string; requiredQty: number; availableQty: number; unit: string }> {
  const recipes = db.data.recipes || [];
  const recipeVersions = db.data.recipeVersions || [];
  const recipeLines = db.data.recipeLines || [];
  const invItems = db.data.inventoryItems || [];

  const requiredByIngredient = new Map<string, number>();

  for (const item of items) {
    const recipe = recipes.find((r: any) => r.menu_item_id === item.menu_item_id);
    if (!recipe) continue;
    const version =
      recipeVersions.find((v: any) => v.recipe_id === recipe.id && v.is_active) ||
      recipeVersions.find((v: any) => v.recipe_id === recipe.id);
    if (!version) continue;
    const lines = recipeLines.filter((l: any) => l.recipe_version_id === version.id);
    for (const line of lines) {
      const qtyPerPlate = Number((line as any).quantity_base ?? (line as any).qty_base ?? 0);
      const totalNeeded = qtyPerPlate * Number(item.quantity || 0);
      if (line.inventory_item_id && totalNeeded > 0) {
        requiredByIngredient.set(
          line.inventory_item_id,
          (requiredByIngredient.get(line.inventory_item_id) || 0) + totalNeeded
        );
      }
    }
  }

  const shortages: Array<{ ingredientId: string; ingredientName: string; requiredQty: number; availableQty: number; unit: string }> = [];
  for (const [ingId, reqQty] of requiredByIngredient.entries()) {
    const inv = invItems.find((i: any) => i.id === ingId) as any;
    if (!inv) continue;
    const batchSum = (db.data.stockBatches || [])
      .filter((b: any) => b.inventory_item_id === ingId && Number(b.qty_remaining_base ?? b.remaining_base ?? 0) > 0)
      .reduce((s: number, b: any) => s + Number(b.qty_remaining_base ?? b.remaining_base ?? 0), 0);
    const available = batchSum > 0 ? batchSum : Number(inv.cached_on_hand_base ?? inv.current_stock_base ?? 0);
    if (available < reqQty) {
      shortages.push({
        ingredientId: ingId,
        ingredientName: inv.name,
        requiredQty: Math.round(reqQty * 1000) / 1000,
        availableQty: Math.round(available * 1000) / 1000,
        unit: inv.base_unit || "unit"
      });
    }
  }
  return shortages;
}

export function listGroupMeals(groupId: string): GroupMealDTO[] {
  ensureFoodCollections();
  return (db.data.groupMeals || [])
    .filter((m: any) => m.group_booking_id === groupId)
    .map((m: any) => ({
      ...m,
      items: (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id === m.id)
    }))
    .sort((a: any, b: any) => `${a.meal_date}T${a.meal_time}`.localeCompare(`${b.meal_date}T${b.meal_time}`));
}

export function getKitchenUpcomingGroupMeals() {
  ensureFoodCollections();
  return (db.data.groupMeals || [])
    .filter((m: any) => ["scheduled", "ticket_created", "in_progress"].includes(m.status))
    .map((m: any) => {
      const gb = db.data.groupBookings.find(g => g.id === m.group_booking_id) as any;
      return {
        ...m,
        groupCode: gb?.group_code || m.group_booking_id,
        groupName: gb?.group_name || "Group",
        items: (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id === m.id)
      };
    });
}

export interface CreateGroupMealPayload {
  mealDate: string;
  mealTime: string;
  place: "restaurant" | "terrace" | "in_room" | "packed";
  tableIds?: string[];
  adultsCount: number;
  childrenCount?: number;
  selectionMode: "meal_plan" | "set_menu" | "a_la_carte";
  setMenuId?: string;
  items?: Array<{
    menuItemId: string;
    menuItemName?: string;
    variantName?: string;
    quantity: number;
    overridePricePaise?: number;
    overrideReason?: string;
    course?: string;
  }>;
  dietVeg?: number;
  dietEgg?: number;
  dietNonVeg?: number;
  dietJain?: number;
  allergyNote?: string;
  allergyNames?: string;
  shortageAction?: "block" | "will_purchase" | "manager_override";
  stockOverrideReason?: string;
  discountPaise?: number;
  discountReason?: string;
  depositPaise?: number;
  waiterNote?: string;
  serveImmediately?: boolean;
}

export function createGroupMeal(
  groupId: string,
  payload: CreateGroupMealPayload,
  staffUserId?: string,
  userRole?: string
): GroupMealDTO {
  ensureFoodCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");

  const totalHeadcount = Math.max(1, (payload.adultsCount || 0) + (payload.childrenCount || 0));
  const leadMinutes = Number(db.getSettingValue("group_meal_lead_minutes", "90")) || 90;
  const largeOrderLimit = Number(db.getSettingValue("group_meal_approval_plates", "15")) || 15;
  const requiresApproval = totalHeadcount >= largeOrderLimit && !["owner", "manager"].includes(String(userRole || "").toLowerCase());

  const mealDateTime = new Date(`${payload.mealDate}T${payload.mealTime}:00+05:30`);
  const prepStartAt = new Date(mealDateTime.getTime() - leadMinutes * 60 * 1000).toISOString();

  // Resolve items from setMenu or a_la_carte
  let resolvedItems: Array<{
    menu_item_id: string;
    menu_item_name: string;
    variant_name: string | null;
    quantity: number;
    unit_price_paise: number;
    override_price_paise: number | null;
    override_reason: string | null;
    course: string;
  }> = [];

  let subtotalPaise = 0;

  if (payload.selectionMode === "set_menu" && payload.setMenuId) {
    const sm = listSetMenus().find(s => s.id === payload.setMenuId);
    if (!sm) throw new Error("Selected set menu not found.");
    subtotalPaise =
      (payload.adultsCount || 0) * sm.price_per_adult_paise +
      (payload.childrenCount || 0) * sm.price_per_child_paise;
    resolvedItems = sm.items.map(i => ({
      menu_item_id: i.menu_item_id,
      menu_item_name: i.menu_item_name,
      variant_name: i.variant_name || null,
      quantity: Math.ceil(i.quantity_per_head * totalHeadcount),
      unit_price_paise: 0,
      override_price_paise: null,
      override_reason: null,
      course: "main"
    }));
  } else {
    for (const item of payload.items || []) {
      const menuItem = db.data.menuItems.find(m => m.id === item.menuItemId);
      const unitPrice = menuItem?.price_paise || 0;
      const effectivePrice = item.overridePricePaise !== undefined ? item.overridePricePaise : unitPrice;
      subtotalPaise += effectivePrice * Math.max(1, item.quantity);
      resolvedItems.push({
        menu_item_id: item.menuItemId,
        menu_item_name: item.menuItemName || menuItem?.name || item.menuItemId,
        variant_name: item.variantName || null,
        quantity: Math.max(1, item.quantity),
        unit_price_paise: unitPrice,
        override_price_paise: item.overridePricePaise ?? null,
        override_reason: item.overrideReason || null,
        course: item.course || "main"
      });
    }
  }

  // Stock & Recipe Check
  const shortages = checkMealIngredientStock(
    resolvedItems.map(i => ({ menu_item_id: i.menu_item_id, menu_item_name: i.menu_item_name, quantity: i.quantity }))
  );
  let stockStatus: "ok" | "shortage_will_purchase" | "shortage_override" = "ok";
  if (shortages.length > 0) {
    const action = payload.shortageAction || "block";
    if (action === "block") {
      const summary = shortages
        .map(s => `Need ${s.requiredQty} ${s.unit} ${s.ingredientName}, ${s.availableQty} ${s.unit} available`)
        .join("; ");
      throw new Error(`Insufficient stock: ${summary}`);
    } else if (action === "will_purchase") {
      stockStatus = "shortage_will_purchase";
      for (const s of shortages) {
        db.data.inventoryAlerts!.push({
          id: "ial_" + crypto.randomUUID(),
          alert_type: "low_stock",
          needs_ordering: true,
          inventory_item_id: s.ingredientId,
          ingredient_name: s.ingredientName,
          required_qty: s.requiredQty,
          available_qty: s.availableQty,
          unit: s.unit,
          needed_by_date: payload.mealDate,
          group_booking_id: groupId,
          status: "open",
          created_at: new Date().toISOString()
        } as any);
      }
    } else if (action === "manager_override") {
      if (!["owner", "manager"].includes(String(userRole || "").toLowerCase())) {
        throw new Error("Stock shortage override requires Manager or Owner role.");
      }
      if (!payload.stockOverrideReason?.trim()) {
        throw new Error("A written reason is required for stock shortage override.");
      }
      stockStatus = "shortage_override";
    }
  }

  const discountPaise = Math.max(0, Math.round(payload.discountPaise || 0));
  const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  const taxResult = computeGstTaxes(
    [
      {
        description: `Group Meal (${payload.mealDate} ${payload.mealTime})`,
        categoryId: "restaurant_food",
        unitPricePaise: taxablePaise,
        quantity: 1,
        isInclusive: false
      }
    ],
    db.getGstEngineConfig(),
    db.getTaxCategories(),
    db.getAccommodationSlabs()
  );

  const now = new Date().toISOString();
  const mealId = "gm_" + crypto.randomUUID();

  const mealRecord: any = {
    id: mealId,
    group_booking_id: groupId,
    meal_date: payload.mealDate,
    meal_time: payload.mealTime,
    place: payload.place,
    table_ids_json: payload.tableIds || [],
    adults_count: payload.adultsCount,
    children_count: payload.childrenCount || 0,
    selection_mode: payload.selectionMode,
    set_menu_id: payload.setMenuId || null,
    diet_veg: payload.dietVeg || 0,
    diet_egg: payload.dietEgg || 0,
    diet_non_veg: payload.dietNonVeg || 0,
    diet_jain: payload.dietJain || 0,
    allergy_note: payload.allergyNote || null,
    allergy_names: payload.allergyNames || null,
    status: requiresApproval ? "pending_approval" : "scheduled",
    requires_manager_approval: requiresApproval,
    approved_by: requiresApproval ? null : staffUserId || null,
    prep_lead_minutes: leadMinutes,
    prep_start_at: prepStartAt,
    kitchen_ticket_id: null,
    stock_status: stockStatus,
    stock_shortages: shortages,
    stock_override_reason: payload.stockOverrideReason || null,
    folio_posted_at: null,
    total_paise: taxResult.grandTotalPaise,
    tax_paise: taxResult.totalTaxPaise,
    discount_paise: discountPaise,
    discount_reason: payload.discountReason || null,
    deposit_paise: Math.max(0, Math.round(payload.depositPaise || 0)),
    waiter_note: payload.waiterNote || null,
    created_by: staffUserId || null,
    created_at: now,
    updated_at: now
  };

  db.data.groupMeals!.push(mealRecord);

  for (const item of resolvedItems) {
    db.data.groupMealItems!.push({
      id: "gmi_" + crypto.randomUUID(),
      group_meal_id: mealId,
      ...item
    });
  }

  // Reserve stock if scheduled (and no blocking shortage)
  if (shortages.length === 0) {
    db.data.stockReservations!.push({
      id: "sres_" + crypto.randomUUID(),
      source_type: "group_meal",
      source_id: mealId,
      group_booking_id: groupId,
      reserved_for_date: payload.mealDate,
      items_json: resolvedItems,
      status: "active",
      created_at: now
    } as any);
  }

  // Reserve/tag tables without exposing billing details
  for (const tableId of payload.tableIds || []) {
    const table = (db.data.restaurantTables || []).find((t: any) => t.id === tableId);
    if (table) {
      (table as any).group_label = `GROUP: ${gb.group_code} (${totalHeadcount} Pax)`;
    }
  }

  // IMPORTANT: Zero alarms emitted at booking time!
  db.save();
  logAudit({
    userId: staffUserId,
    action: "group_meal:created",
    entityType: "group_booking",
    entityId: groupId,
    reason: `Scheduled group meal on ${payload.mealDate} ${payload.mealTime} (${totalHeadcount} Pax)`
  });
  if (payload.serveImmediately && !requiresApproval) {
    return markGroupMealServed(groupId, mealId, staffUserId);
  }
  return listGroupMeals(groupId).find(m => m.id === mealId)!;
}

/**
 * Called by background scheduler or tests with fake timers:
 * Creates ONE kitchen ticket + ONE cook alarm when now >= prep_start_at.
 */
export function processDueGroupMealTickets(nowDate = new Date()): Array<{ mealId: string; kotId: string; alarmId: string }> {
  ensureFoodCollections();
  const created: Array<{ mealId: string; kotId: string; alarmId: string }> = [];
  const nowMs = nowDate.getTime();

  for (const meal of db.data.groupMeals || []) {
    if (meal.status !== "scheduled" || meal.kitchen_ticket_id) continue;
    const prepMs = new Date(meal.prep_start_at).getTime();
    if (Number.isNaN(prepMs) || nowMs < prepMs) continue;

    const gb = db.data.groupBookings.find(g => g.id === meal.group_booking_id) as any;
    const items = (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id === meal.id);
    const totalPax = (meal.adults_count || 0) + (meal.children_count || 0);
    const kotId = "kot_grp_" + crypto.randomUUID();
    const alarmId = "alm_grp_" + crypto.randomUUID();
    const nowIso = nowDate.toISOString();

    db.data.kots.push({
      id: kotId,
      order_id: meal.id,
      kot_number: `GRP-KOT-${meal.meal_date.replace(/-/g, "")}`,
      type: "group_meal",
      group_booking_id: meal.group_booking_id,
      group_code: gb?.group_code,
      group_name: gb?.group_name,
      serve_time: meal.meal_time,
      place: meal.place,
      headcount: totalPax,
      diet_summary: {
        veg: meal.diet_veg,
        egg: meal.diet_egg,
        non_veg: meal.diet_non_veg,
        jain: meal.diet_jain,
        allergy_note: meal.allergy_note,
        allergy_names: meal.allergy_names
      },
      items,
      status: "new",
      created_at: nowIso
    } as any);

    // One alarm ringing all on-duty cooks together under anti-noise rules
    db.data.alarms.push({
      id: alarmId,
      title: `GROUP MEAL PREP: ${gb?.group_name || gb?.group_code} (${totalPax} Pax) @ ${meal.meal_time}`,
      category: "kitchen_group_meal",
      target_roles: ["cook"],
      entity_type: "group_meal",
      entity_id: meal.id,
      status: "active",
      created_at: nowIso
    } as any);

    meal.kitchen_ticket_id = kotId;
    meal.status = "ticket_created";
    meal.updated_at = nowIso;
    created.push({ mealId: meal.id, kotId, alarmId });
  }

  if (created.length > 0) db.save();
  return created;
}

function postMealItemsToGroupFolio(gb: any, meal: any): void {
  const mealItems = (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id === meal.id);
  const extrasToAdd: any[] = [];
  if (meal.selection_mode === "a_la_carte" && mealItems.length > 0) {
    for (const mi of mealItems) {
      const unitP = mi.override_price_paise !== null && mi.override_price_paise !== undefined ? mi.override_price_paise : mi.unit_price_paise;
      const variantLabel = mi.variant_name ? ` (${mi.variant_name})` : "";
      extrasToAdd.push({
        description: `Group Food — ${mi.menu_item_name}${variantLabel} × ${mi.quantity} (${meal.meal_date} ${meal.meal_time})`,
        categoryId: "restaurant_food",
        unitPricePaise: unitP,
        quantity: mi.quantity,
        sourceMealId: meal.id
      });
    }
    if ((meal.discount_paise || 0) > 0) {
      extrasToAdd.push({
        description: `Group Food Discount (${meal.meal_date} ${meal.meal_time})`,
        categoryId: "restaurant_food",
        unitPricePaise: -Math.abs(meal.discount_paise),
        quantity: 1,
        sourceMealId: meal.id
      });
    }
  } else {
    const smName = meal.set_menu_id
      ? (db.data.setMenus || []).find((s: any) => s.id === meal.set_menu_id)?.name || "Set Menu"
      : "Group Meal";
    extrasToAdd.push({
      description: `Group Food — ${smName} (${meal.meal_date} ${meal.meal_time}, ${meal.adults_count + meal.children_count} Pax)`,
      categoryId: "restaurant_food",
      unitPricePaise: Math.max(0, meal.total_paise - meal.tax_paise),
      quantity: 1,
      sourceMealId: meal.id
    });
  }
  gb.extras_json = [...(gb.extras_json || []).filter((e: any) => e.sourceMealId !== meal.id), ...extrasToAdd];
}

export function updateGroupMealAfterTicket(
  groupId: string,
  mealId: string,
  updates: Partial<CreateGroupMealPayload>,
  staffUserId?: string
): GroupMealDTO {
  ensureFoodCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (gb.status === "checked_out") throw new Error("Cannot edit food orders after group check-out.");

  const meal = (db.data.groupMeals || []).find((m: any) => m.id === mealId && m.group_booking_id === groupId);
  if (!meal) throw new Error("Group meal not found.");
  if (meal.status === "cancelled") throw new Error("Cannot edit a cancelled group meal.");

  if (updates.mealDate !== undefined) meal.meal_date = updates.mealDate;
  if (updates.mealTime !== undefined) meal.meal_time = updates.mealTime;
  if (updates.place !== undefined) meal.place = updates.place;
  if (updates.adultsCount !== undefined) meal.adults_count = updates.adultsCount;
  if (updates.childrenCount !== undefined) meal.children_count = updates.childrenCount;
  if (updates.dietVeg !== undefined) meal.diet_veg = updates.dietVeg;
  if (updates.dietEgg !== undefined) meal.diet_egg = updates.dietEgg;
  if (updates.dietNonVeg !== undefined) meal.diet_non_veg = updates.dietNonVeg;
  if (updates.dietJain !== undefined) meal.diet_jain = updates.dietJain;
  if (updates.allergyNote !== undefined) meal.allergy_note = updates.allergyNote;
  if (updates.waiterNote !== undefined) meal.waiter_note = updates.waiterNote;

  // Recalculate prep_start_at if date/time changed
  if (updates.mealDate !== undefined || updates.mealTime !== undefined) {
    const mealDateTime = new Date(`${meal.meal_date}T${meal.meal_time}:00+05:30`);
    meal.prep_start_at = new Date(mealDateTime.getTime() - (meal.prep_lead_minutes || 90) * 60 * 1000).toISOString();
  }

  // Update menu items & recalculate totals if items are provided
  if (updates.items && updates.items.length > 0) {
    db.data.groupMealItems = (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id !== mealId);
    let subtotalPaise = 0;
    for (const item of updates.items) {
      const menuItem = db.data.menuItems.find(m => m.id === item.menuItemId);
      const unitPrice = menuItem?.price_paise || 0;
      const effectivePrice = item.overridePricePaise !== undefined ? item.overridePricePaise : unitPrice;
      const qty = Math.max(1, item.quantity);
      subtotalPaise += effectivePrice * qty;
      db.data.groupMealItems.push({
        id: "gmi_" + crypto.randomUUID(),
        group_meal_id: mealId,
        menu_item_id: item.menuItemId,
        menu_item_name: item.menuItemName || menuItem?.name || item.menuItemId,
        variant_name: item.variantName || null,
        quantity: qty,
        unit_price_paise: unitPrice,
        override_price_paise: item.overridePricePaise ?? null,
        override_reason: item.overrideReason || null,
        course: item.course || "main"
      });
    }
    const taxablePaise = Math.max(0, subtotalPaise - (meal.discount_paise || 0));
    const taxResult = computeGstTaxes(
      [{ description: `Group Meal (${meal.meal_date} ${meal.meal_time})`, categoryId: "restaurant_food", unitPricePaise: taxablePaise, quantity: 1, isInclusive: false }],
      db.getGstEngineConfig(),
      db.getTaxCategories(),
      db.getAccommodationSlabs()
    );
    meal.total_paise = taxResult.grandTotalPaise;
    meal.tax_paise = taxResult.totalTaxPaise;
  }

  meal.updated_at = new Date().toISOString();

  // If already posted to folio, refresh the folio items so Final Invoice reflects the edit
  if (meal.folio_posted_at) {
    postMealItemsToGroupFolio(gb, meal);
  }

  if (meal.kitchen_ticket_id) {
    const kot = db.data.kots.find((k: any) => k.id === meal.kitchen_ticket_id) as any;
    if (kot) {
      kot.items = (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id === mealId);
      kot.headcount = (meal.adults_count || 0) + (meal.children_count || 0);
      kot.serve_time = meal.meal_time;
      kot.has_change_notice = true;
      kot.change_notice_text = `CHANGE NOTICE: Updated headcount (${kot.headcount} Pax) / items / notes`;
    }
  }
  db.save();
  logAudit({ userId: staffUserId, action: "group_meal:updated", entityType: "group_meal", entityId: mealId, reason: "Edited group meal order" });
  return listGroupMeals(groupId).find(m => m.id === mealId)!;
}

export function deleteGroupMeal(groupId: string, mealId: string, staffUserId?: string): { deleted: boolean; mealId: string } {
  ensureFoodCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (gb.status === "checked_out") throw new Error("Cannot delete food orders after group check-out.");

  const meal = (db.data.groupMeals || []).find((m: any) => m.id === mealId && m.group_booking_id === groupId);
  if (!meal) throw new Error("Group meal not found.");

  // Cancel any linked KOT
  if (meal.kitchen_ticket_id) {
    const kot = db.data.kots.find((k: any) => k.id === meal.kitchen_ticket_id);
    if (kot) kot.status = "cancelled";
  }

  // Release reserved stock
  for (const res of db.data.stockReservations || []) {
    if ((res as any).source_type === "group_meal" && (res as any).source_id === mealId) {
      res.status = "released";
    }
  }

  // Remove from group folio / final invoice if posted
  if (gb.extras_json) {
    gb.extras_json = gb.extras_json.filter((e: any) => e.sourceMealId !== mealId);
  }

  db.data.groupMealItems = (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id !== mealId);
  db.data.groupMeals = (db.data.groupMeals || []).filter((m: any) => m.id !== mealId);
  db.save();

  logAudit({ userId: staffUserId, action: "group_meal:deleted", entityType: "group_meal", entityId: mealId, reason: "Deleted group food order" });
  return { deleted: true, mealId };
}

export function cancelGroupMeal(groupId: string, mealId: string, reason: string, staffUserId?: string): GroupMealDTO {
  ensureFoodCollections();
  const meal = (db.data.groupMeals || []).find((m: any) => m.id === mealId && m.group_booking_id === groupId);
  if (!meal) throw new Error("Group meal not found.");
  meal.status = "cancelled";
  meal.updated_at = new Date().toISOString();

  // Remove/cancel kitchen ticket if created
  if (meal.kitchen_ticket_id) {
    const kot = db.data.kots.find((k: any) => k.id === meal.kitchen_ticket_id);
    if (kot) kot.status = "cancelled";
  }

  // Release reserved stock
  for (const res of db.data.stockReservations || []) {
    if ((res as any).source_type === "group_meal" && (res as any).source_id === mealId) {
      res.status = "released";
    }
  }

  db.save();
  logAudit({ userId: staffUserId, action: "group_meal:cancelled", entityType: "group_meal", entityId: mealId, reason: reason || "Cancelled" });
  return listGroupMeals(groupId).find(m => m.id === mealId)!;
}

export function markGroupMealServed(groupId: string, mealId: string, staffUserId?: string): GroupMealDTO {
  ensureFoodCollections();
  const meal = (db.data.groupMeals || []).find((m: any) => m.id === mealId && m.group_booking_id === groupId);
  if (!meal) throw new Error("Group meal not found.");
  if (meal.status === "cancelled") throw new Error("Cannot serve a cancelled meal.");

  const now = new Date().toISOString();
  meal.status = "served";
  meal.updated_at = now;

  // Post to group folio ONLY when SERVED (itemized menu dishes for Final Invoice)
  if (!meal.folio_posted_at) {
    meal.folio_posted_at = now;
    const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
    if (gb) {
      const mealItems = (db.data.groupMealItems || []).filter((i: any) => i.group_meal_id === mealId);
      const extrasToAdd: any[] = [];
      if (meal.selection_mode === "a_la_carte" && mealItems.length > 0) {
        for (const mi of mealItems) {
          const unitP = mi.override_price_paise !== null && mi.override_price_paise !== undefined ? mi.override_price_paise : mi.unit_price_paise;
          const variantLabel = mi.variant_name ? ` (${mi.variant_name})` : "";
          extrasToAdd.push({
            description: `Group Food — ${mi.menu_item_name}${variantLabel} × ${mi.quantity} (${meal.meal_date} ${meal.meal_time})`,
            categoryId: "restaurant_food",
            unitPricePaise: unitP,
            quantity: mi.quantity,
            sourceMealId: mealId
          });
        }
        if ((meal.discount_paise || 0) > 0) {
          extrasToAdd.push({
            description: `Group Food Discount (${meal.meal_date} ${meal.meal_time})`,
            categoryId: "restaurant_food",
            unitPricePaise: -Math.abs(meal.discount_paise),
            quantity: 1,
            sourceMealId: mealId
          });
        }
      } else {
        const smName = meal.set_menu_id
          ? (db.data.setMenus || []).find((s: any) => s.id === meal.set_menu_id)?.name || "Set Menu"
          : "Group Meal";
        extrasToAdd.push({
          description: `Group Food — ${smName} (${meal.meal_date} ${meal.meal_time}, ${meal.adults_count + meal.children_count} Pax)`,
          categoryId: "restaurant_food",
          unitPricePaise: Math.max(0, meal.total_paise - meal.tax_paise),
          quantity: 1,
          sourceMealId: mealId
        });
      }
      gb.extras_json = [...(gb.extras_json || []), ...extrasToAdd];
    }
  }

  db.save();
  logAudit({ userId: staffUserId, action: "group_meal:served", entityType: "group_meal", entityId: mealId, reason: "Marked group meal served & posted to folio" });
  return listGroupMeals(groupId).find(m => m.id === mealId)!;
}

export function tagWalkUpOrderToGroup(
  groupId: string,
  payload: { orderId: string; payByGuestNow?: boolean },
  staffUserId?: string
) {
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const order = db.data.orders.find(o => o.id === payload.orderId) as any;
  if (!order) throw new Error("Order not found.");

  order.group_booking_id = groupId;
  order.pay_by_guest_now = Boolean(payload.payByGuestNow);
  if (!payload.payByGuestNow) {
    gb.extras_json = [
      ...(gb.extras_json || []),
      {
        description: `Walk-up Order ${order.order_number || order.id}`,
        categoryId: "restaurant_food",
        unitPricePaise: order.subtotal_paise || order.total_paise || 0,
        quantity: 1,
        sourceOrderId: order.id
      }
    ];
  }
  db.save();
  logAudit({
    userId: staffUserId,
    action: "group_meal:walkup_tagged",
    entityType: "group_booking",
    entityId: groupId,
    reason: payload.payByGuestNow ? `Order ${order.id} paid by guest directly (excluded from group bill)` : `Tagged order ${order.id} to group folio`
  });
  return order;
}
