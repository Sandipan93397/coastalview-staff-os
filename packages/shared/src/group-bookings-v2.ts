export type GroupMealPlace = "restaurant" | "terrace" | "in_room" | "packed";
export type GroupMealSelectionMode = "meal_plan" | "set_menu" | "a_la_carte";
export type GroupMealStatus =
  | "pending_approval"
  | "scheduled"
  | "ticket_created"
  | "in_progress"
  | "served"
  | "cancelled";

export interface SetMenuDTO {
  id: string;
  name: string;
  description?: string | null;
  price_per_adult_paise: number;
  price_per_child_paise: number;
  meal_type: string;
  is_active: boolean;
  items: Array<{
    id: string;
    menu_item_id: string;
    menu_item_name: string;
    variant_name?: string | null;
    quantity_per_head: number;
  }>;
}

export interface GroupMealItemDTO {
  id: string;
  group_meal_id: string;
  menu_item_id: string;
  menu_item_name: string;
  variant_name?: string | null;
  quantity: number;
  unit_price_paise: number;
  override_price_paise?: number | null;
  override_reason?: string | null;
  course?: string;
}

export interface GroupMealDTO {
  id: string;
  group_booking_id: string;
  meal_date: string;
  meal_time: string;
  place: GroupMealPlace;
  table_ids_json?: string[];
  adults_count: number;
  children_count: number;
  selection_mode: GroupMealSelectionMode;
  set_menu_id?: string | null;
  diet_veg: number;
  diet_egg: number;
  diet_non_veg: number;
  diet_jain: number;
  allergy_note?: string | null;
  allergy_names?: string | null;
  status: GroupMealStatus;
  requires_manager_approval: boolean;
  approved_by?: string | null;
  prep_lead_minutes: number;
  prep_start_at?: string | null;
  kitchen_ticket_id?: string | null;
  stock_status: "ok" | "shortage_will_purchase" | "shortage_override";
  stock_shortages?: Array<{
    ingredientName: string;
    requiredQty: number;
    availableQty: number;
    unit: string;
  }>;
  stock_override_reason?: string | null;
  folio_posted_at?: string | null;
  total_paise: number;
  tax_paise: number;
  discount_paise: number;
  discount_reason?: string | null;
  deposit_paise: number;
  waiter_note?: string | null;
  items: GroupMealItemDTO[];
}

export interface ServiceCatalogueItemDTO {
  id: string;
  name: string;
  category: string;
  unit: "per_person" | "per_group" | "per_hour" | "per_day" | "per_item";
  default_price_paise: number;
  tax_category: string;
  sac_code: string;
  tax_rate_percent: number;
  vendor_name?: string | null;
  cost_price_paise: number;
  lead_time_minutes: number;
  creates_task: boolean;
  target_role: "manager" | "housekeeping" | "kitchen" | "reception";
  post_timing: "on_done" | "on_confirm";
  is_active: boolean;
}

export interface GroupServiceDTO {
  id: string;
  group_booking_id: string;
  catalogue_id?: string | null;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  service_date: string;
  service_time?: string | null;
  place?: string | null;
  note?: string | null;
  unit_price_paise: number;
  override_reason?: string | null;
  total_paise: number;
  tax_category: string;
  sac_code: string;
  tax_rate_percent: number;
  vendor_name?: string | null;
  cost_price_paise: number;
  expense_id?: string | null;
  status: "requested" | "confirmed" | "in_progress" | "done" | "cancelled";
  post_timing: "on_done" | "on_confirm";
  folio_posted_at?: string | null;
  task_id?: string | null;
}

export interface GroupMemberDTO {
  id: string;
  group_booking_id: string;
  group_room_id?: string | null;
  room_number?: string;
  guest_id?: string | null;
  full_name: string;
  mobile?: string | null;
  email?: string | null;
  dob?: string | null;
  age?: number | null;
  gender?: string | null;
  nationality?: string;
  guest_category: "adult" | "child" | "infant";
  relation?: string | null;
  is_lead: boolean;
  linked_adult_member_id?: string | null;
  arrival_status: "not_arrived" | "arrived" | "checked_in";
  id_status: "missing" | "uploaded" | "needs_review" | "verified" | "rejected";
  id_type?: string | null;
  id_number_masked?: string | null;
  address?: string | null;
  is_foreign_national: boolean;
  form_c_task_id?: string | null;
  duplicate_warning?: string | null;
  skip_id_reason?: string | null;
  skip_id_deadline_at?: string | null;
  documents_count?: number;
  checked_in_at?: string | null;
}

export interface MemberDocumentDTO {
  id: string;
  group_booking_id: string;
  member_id: string;
  doc_type: string;
  page_order: number;
  original_filename?: string | null;
  mime_type: string;
  size_bytes: number;
  sha256_hash: string;
  av_status: "pending" | "clean" | "infected";
  scan_result_json?: any;
  verified_by?: string | null;
  verified_at?: string | null;
  created_at: string;
}
