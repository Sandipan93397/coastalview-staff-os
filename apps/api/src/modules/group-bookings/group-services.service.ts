import crypto from "crypto";
import { GroupServiceDTO, ServiceCatalogueItemDTO } from "@coastal-view/shared";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { listGroupMeals } from "./group-food.service.js";

const DEFAULT_CATALOGUE: ServiceCatalogueItemDTO[] = [
  {
    id: "svc_pickup",
    name: "Airport / Station Pickup & Drop",
    category: "Transport",
    unit: "per_group",
    default_price_paise: 150000,
    tax_category: "transport_service",
    sac_code: "996412", // CONFIRM WITH CA
    tax_rate_percent: 5,
    cost_price_paise: 100000,
    lead_time_minutes: 120,
    creates_task: true,
    target_role: "manager",
    post_timing: "on_done",
    is_active: true
  },
  {
    id: "svc_bonfire",
    name: "Bonfire & Barbecue Setup",
    category: "Events",
    unit: "per_group",
    default_price_paise: 250000,
    tax_category: "extra_services",
    sac_code: "998599", // CONFIRM WITH CA
    tax_rate_percent: 18,
    cost_price_paise: 80000,
    lead_time_minutes: 180,
    creates_task: true,
    target_role: "manager",
    post_timing: "on_done",
    is_active: true
  },
  {
    id: "svc_decoration",
    name: "Event / Room Decoration",
    category: "Events",
    unit: "per_group",
    default_price_paise: 300000,
    tax_category: "extra_services",
    sac_code: "998599",
    tax_rate_percent: 18,
    cost_price_paise: 120000,
    lead_time_minutes: 240,
    creates_task: true,
    target_role: "manager",
    post_timing: "on_done",
    is_active: true
  },
  {
    id: "svc_dj",
    name: "Music / DJ Setup",
    category: "Events",
    unit: "per_hour",
    default_price_paise: 200000,
    tax_category: "extra_services",
    sac_code: "998599",
    tax_rate_percent: 18,
    cost_price_paise: 100000,
    lead_time_minutes: 240,
    creates_task: true,
    target_role: "manager",
    post_timing: "on_done",
    is_active: true
  },
  {
    id: "svc_cake",
    name: "Celebration Cake",
    category: "Kitchen",
    unit: "per_item",
    default_price_paise: 120000,
    tax_category: "restaurant_food",
    sac_code: "996331",
    tax_rate_percent: 5,
    cost_price_paise: 50000,
    lead_time_minutes: 180,
    creates_task: true,
    target_role: "kitchen",
    post_timing: "on_done",
    is_active: true
  },
  {
    id: "svc_laundry",
    name: "Group Laundry",
    category: "Housekeeping",
    unit: "per_item",
    default_price_paise: 10000,
    tax_category: "extra_services",
    sac_code: "999712",
    tax_rate_percent: 18,
    cost_price_paise: 4000,
    lead_time_minutes: 120,
    creates_task: true,
    target_role: "housekeeping",
    post_timing: "on_done",
    is_active: true
  }
];

function ensureServiceCollections(): void {
  if (!db.data.serviceCatalogue || db.data.serviceCatalogue.length === 0) {
    db.data.serviceCatalogue = [...DEFAULT_CATALOGUE];
  }
  if (!db.data.groupServices) db.data.groupServices = [];
  if (!db.data.groupTasks) db.data.groupTasks = [];
  if (!db.data.expenses) db.data.expenses = [];
}

export function listServiceCatalogue(): ServiceCatalogueItemDTO[] {
  ensureServiceCollections();
  return [...(db.data.serviceCatalogue || [])];
}

export function upsertServiceCatalogueItem(payload: Partial<ServiceCatalogueItemDTO>, staffUserId?: string): ServiceCatalogueItemDTO {
  ensureServiceCollections();
  if (!payload.name?.trim()) throw new Error("Service name is required.");
  const id = payload.id || "svc_" + crypto.randomUUID();
  const idx = (db.data.serviceCatalogue || []).findIndex((s: any) => s.id === id);
  const item: ServiceCatalogueItemDTO = {
    id,
    name: payload.name.trim(),
    category: payload.category || "Extras",
    unit: payload.unit || "per_item",
    default_price_paise: Math.max(0, Math.round(payload.default_price_paise || 0)),
    tax_category: payload.tax_category || "extra_services",
    sac_code: payload.sac_code || "998599",
    tax_rate_percent: Number(payload.tax_rate_percent ?? 18),
    vendor_name: payload.vendor_name || null,
    cost_price_paise: Math.max(0, Math.round(payload.cost_price_paise || 0)),
    lead_time_minutes: Number(payload.lead_time_minutes ?? 60),
    creates_task: payload.creates_task !== false,
    target_role: payload.target_role || "manager",
    post_timing: payload.post_timing || "on_done",
    is_active: payload.is_active !== false
  };
  if (idx >= 0) db.data.serviceCatalogue![idx] = item;
  else db.data.serviceCatalogue!.push(item);
  db.save();
  logAudit({ userId: staffUserId, action: "service_catalogue:upserted", entityType: "service_catalogue", entityId: id, reason: `Saved service ${item.name}` });
  return item;
}

export function listGroupServices(groupId: string): GroupServiceDTO[] {
  ensureServiceCollections();
  return (db.data.groupServices || [])
    .filter((s: any) => s.group_booking_id === groupId)
    .sort((a: any, b: any) => `${a.service_date}T${a.service_time || "09:00"}`.localeCompare(`${b.service_date}T${b.service_time || "09:00"}`));
}

function postServiceToFolioIfEligible(gb: any, svc: GroupServiceDTO): void {
  if (svc.folio_posted_at) return;
  svc.folio_posted_at = new Date().toISOString();
  gb.extras_json = [
    ...(gb.extras_json || []),
    {
      description: `${svc.name} (${svc.service_date})`,
      categoryId: svc.tax_category || "extra_services",
      unitPricePaise: svc.unit_price_paise,
      quantity: svc.quantity,
      sourceServiceId: svc.id
    }
  ];
}

function recordServiceVendorExpenseIfNeeded(svc: GroupServiceDTO, staffUserId?: string): void {
  if (svc.expense_id || !svc.cost_price_paise || svc.cost_price_paise <= 0) return;
  const expenseId = "exp_svc_" + crypto.randomUUID();
  svc.expense_id = expenseId;
  db.data.expenses!.push({
    id: expenseId,
    date: svc.service_date,
    category_id: "cat_group_services",
    category_name: `Group Service (${svc.category})`,
    vendor_name: svc.vendor_name || "Internal / Vendor",
    description: `Cost for ${svc.name} (Group Service ${svc.id})`,
    amount_paise: Math.round(svc.cost_price_paise * svc.quantity),
    gst_paise: 0,
    payment_mode: "payable",
    group_service_id: svc.id,
    created_by: staffUserId || "system",
    created_at: new Date().toISOString()
  } as any);
}

export function addGroupService(
  groupId: string,
  payload: {
    catalogueId?: string;
    name?: string;
    category?: string;
    unit?: string;
    quantity?: number;
    serviceDate: string;
    serviceTime?: string;
    place?: string;
    note?: string;
    unitPricePaise?: number;
    overrideReason?: string;
    costPricePaise?: number;
    vendorName?: string;
    status?: "requested" | "confirmed";
  },
  staffUserId?: string
): GroupServiceDTO {
  ensureServiceCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");

  const cat = payload.catalogueId ? listServiceCatalogue().find(c => c.id === payload.catalogueId) : undefined;
  const defaultPrice = cat?.default_price_paise ?? 0;
  const unitPrice = payload.unitPricePaise !== undefined ? Math.round(payload.unitPricePaise) : defaultPrice;
  if (cat && payload.unitPricePaise !== undefined && unitPrice !== defaultPrice && !payload.overrideReason?.trim()) {
    throw new Error("A reason is required when overriding a service price.");
  }

  const qty = Math.max(0.5, Number(payload.quantity || 1));
  const totalPaise = Math.round(unitPrice * qty);
  const status = payload.status || "confirmed";
  const postTiming = cat?.post_timing || "on_done";
  const now = new Date().toISOString();
  const id = "gsvc_" + crypto.randomUUID();

  let taskId: string | null = null;
  if (status === "confirmed" && (cat?.creates_task ?? true)) {
    taskId = "gtask_" + crypto.randomUUID();
    db.data.groupTasks!.push({
      id: taskId,
      group_booking_id: groupId,
      source_type: "service",
      source_id: id,
      title: `${cat?.name || payload.name}: ${qty} (${payload.serviceDate} ${payload.serviceTime || ""})`.trim(),
      target_role: cat?.target_role || "manager",
      due_at: `${payload.serviceDate}T${payload.serviceTime || "09:00"}:00+05:30`,
      is_urgent: false,
      status: "pending",
      created_at: now
    });
  }

  const svc: GroupServiceDTO = {
    id,
    group_booking_id: groupId,
    catalogue_id: cat?.id || null,
    name: payload.name || cat?.name || "Custom Service",
    category: payload.category || cat?.category || "Extras",
    unit: payload.unit || cat?.unit || "per_item",
    quantity: qty,
    service_date: payload.serviceDate,
    service_time: payload.serviceTime || "18:00",
    place: payload.place || null,
    note: payload.note || null,
    unit_price_paise: unitPrice,
    override_reason: payload.overrideReason || null,
    total_paise: totalPaise,
    tax_category: cat?.tax_category || "extra_services",
    sac_code: cat?.sac_code || "998599",
    tax_rate_percent: cat?.tax_rate_percent ?? 18,
    vendor_name: payload.vendorName || cat?.vendor_name || null,
    cost_price_paise: payload.costPricePaise ?? cat?.cost_price_paise ?? 0,
    expense_id: null,
    status,
    post_timing: postTiming,
    folio_posted_at: null,
    task_id: taskId
  };

  if (status === "confirmed" && postTiming === "on_confirm") {
    postServiceToFolioIfEligible(gb, svc);
  }
  recordServiceVendorExpenseIfNeeded(svc, staffUserId);

  db.data.groupServices!.push(svc);
  db.save();
  logAudit({ userId: staffUserId, action: "group_service:added", entityType: "group_booking", entityId: groupId, reason: `Added service ${svc.name} (${svc.status})` });
  return svc;
}

export function updateGroupServiceStatus(
  groupId: string,
  serviceId: string,
  status: "requested" | "confirmed" | "in_progress" | "done" | "cancelled",
  staffUserId?: string
): GroupServiceDTO {
  ensureServiceCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const svc = (db.data.groupServices || []).find((s: any) => s.id === serviceId && s.group_booking_id === groupId) as GroupServiceDTO | undefined;
  if (!svc) throw new Error("Group service not found.");

  svc.status = status;
  if (status === "confirmed" && !svc.task_id) {
    svc.task_id = "gtask_" + crypto.randomUUID();
    db.data.groupTasks!.push({
      id: svc.task_id,
      group_booking_id: groupId,
      source_type: "service",
      source_id: svc.id,
      title: `${svc.name} (${svc.service_date} ${svc.service_time || ""})`.trim(),
      target_role: "manager",
      due_at: `${svc.service_date}T${svc.service_time || "09:00"}:00+05:30`,
      is_urgent: false,
      status: "pending",
      created_at: new Date().toISOString()
    });
  }

  if (status === "done" || (status === "confirmed" && svc.post_timing === "on_confirm")) {
    postServiceToFolioIfEligible(gb, svc);
  }
  if (svc.task_id && (status === "done" || status === "cancelled")) {
    const task = (db.data.groupTasks || []).find((t: any) => t.id === svc.task_id);
    if (task) task.status = status === "done" ? "done" : "cancelled";
  }

  db.save();
  logAudit({ userId: staffUserId, action: "group_service:status", entityType: "group_service", entityId: serviceId, reason: `Service status -> ${status}` });
  return svc;
}

export function getGroupItinerary(groupId: string) {
  ensureServiceCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const meals = listGroupMeals(groupId).filter(m => m.status !== "cancelled");
  const services = listGroupServices(groupId).filter(s => s.status !== "cancelled");

  const items: Array<{ date: string; time: string; type: string; title: string; place?: string; status: string }> = [
    {
      date: (gb.check_in_at || "").slice(0, 10),
      time: "12:00",
      type: "arrival",
      title: `Group Check-in (${gb.group_code})`,
      status: gb.status
    },
    ...meals.map(m => ({
      date: m.meal_date,
      time: m.meal_time,
      type: "meal",
      title: `${m.selection_mode.replace("_", " ")} Meal (${m.adults_count + m.children_count} Pax)`,
      place: m.place,
      status: m.status
    })),
    ...services.map(s => ({
      date: s.service_date,
      time: s.service_time || "09:00",
      type: "service",
      title: `${s.name} (×${s.quantity})`,
      place: s.place || undefined,
      status: s.status
    })),
    {
      date: (gb.check_out_at || "").slice(0, 10),
      time: "09:30",
      type: "departure",
      title: `Group Check-out (${gb.group_code})`,
      status: gb.status
    }
  ];

  return items.sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
}
