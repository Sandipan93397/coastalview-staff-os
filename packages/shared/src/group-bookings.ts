import { INDIAN_GST_STATES } from "./tax/gst-engine.js";

export type GroupBookingStatus =
  | "quotation"
  | "tentative"
  | "confirmed"
  | "partly_checked_in"
  | "checked_in"
  | "checked_out"
  | "cancelled";

export type GroupPurpose = "family" | "tour" | "wedding" | "corporate" | "other";
export type GroupSource = "phone" | "walk_in" | "website" | "agent";
export type GroupBillToType = "lead_guest" | "company";
export type GroupMealPlan = "none" | "breakfast" | "half_board" | "full_board";
export type GroupDiscountType = "none" | "percent" | "amount" | "flat_total";
export type GroupDiscountScope = "group" | "room_type" | "room";
export type GroupFolioRuleMode = "master_all" | "split_rooms_master_extras_room" | "custom";
export type GroupChargeCategory = "room" | "extra_bed" | "meal_plan" | "restaurant" | "room_service" | "laundry" | "other";
export type GroupFolioTarget = "master" | "room_folio" | "guest_folio";

export interface CompanyDTO {
  id: string;
  name: string;
  gstin?: string | null;
  billing_address?: string | null;
  place_of_supply_state_code: string;
  place_of_supply_state_name: string;
  contact_person?: string | null;
  phone?: string | null;
  email?: string | null;
  credit_enabled: boolean;
  default_credit_terms_days: number;
  credit_limit_paise: number;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface GroupRoomLineDTO {
  id: string;
  group_booking_id: string;
  reservation_room_id?: string | null;
  stay_id?: string | null;
  room_id: string;
  room_number?: string;
  room_type_id: string;
  room_type_name?: string;
  is_driver_room: boolean;
  check_in_at: string;
  check_out_at: string;
  nights?: number;
  adults_count: number;
  children_count: number;
  extra_bed: boolean;
  extra_bed_charge_paise: number;
  meal_plan: GroupMealPlan;
  meal_plan_charge_paise: number;
  standard_rate_paise: number;
  applied_rate_paise: number;
  discount_paise: number;
  tax_category: string;
  room_note?: string | null;
  status: string;
}

export interface GroupGuestDTO {
  id: string;
  group_booking_id: string;
  group_room_id?: string | null;
  room_number?: string;
  guest_id?: string | null;
  full_name: string;
  mobile?: string | null;
  email?: string | null;
  age?: number | null;
  dob?: string | null;
  guest_category: "adult" | "child" | "infant";
  relation?: string | null;
  is_lead: boolean;
  linked_adult_group_guest_id?: string | null;
  is_foreign_national: boolean;
  id_type?: string | null;
  id_number_masked?: string | null;
  id_verification_status: "pending" | "verified" | "skipped_override";
  id_skip_reason?: string | null;
  id_skip_deadline_at?: string | null;
  consent_captured_at?: string | null;
  form_c_task_id?: string | null;
}

export interface GroupPaymentScheduleItemDTO {
  id: string;
  group_booking_id: string;
  label: string;
  due_type: "percent" | "amount";
  due_percent: number;
  due_amount_paise: number;
  due_date: string;
  paid_amount_paise: number;
  status: "pending" | "partial" | "paid" | "overdue";
  reminder_sent_at?: string | null;
}

export interface GroupPriceBreakdownLine {
  roomLineId?: string;
  roomNumber?: string;
  roomTypeName?: string;
  isDriverRoom?: boolean;
  date: string;
  description: string;
  sacCode: string;
  standardRatePaise: number;
  appliedRatePaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxRatePercent: number;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  slabLabel: string;
}

export interface GroupTaxRateSummary {
  ratePercent: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
}

export interface GroupPriceSummary {
  roomsCount: number;
  nightsCount: number;
  roomRevenuePaise: number;
  extrasRevenuePaise: number;
  discountPaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
  perRoomAveragePaise: number;
  isInterState: boolean;
  rateSummaries: GroupTaxRateSummary[];
  explanationLines: GroupPriceBreakdownLine[];
}

const GSTIN_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Validates a 15-character Indian GSTIN:
 * - Format: 2-digit state code + 10-char PAN (5 letters, 4 digits, 1 letter) + entity digit + 'Z' + check digit
 * - Valid state code in INDIAN_GST_STATES
 * - Valid Luhn mod-36 check digit at index 14
 */
export function validateGstin(raw: string): { valid: boolean; error?: string; stateCode?: string; stateName?: string } {
  const gstin = String(raw || "").trim().toUpperCase();
  if (!gstin) return { valid: false, error: "GSTIN is required" };
  if (gstin.length !== 15) return { valid: false, error: "GSTIN must be exactly 15 characters" };

  const pattern = /^([0-9]{2})([A-Z]{5}[0-9]{4}[A-Z]{1})([1-9A-Z]{1})Z([0-9A-Z]{1})$/;
  const match = gstin.match(pattern);
  if (!match) {
    return { valid: false, error: "Invalid GSTIN structure (expected SS + PAN + Entity + Z + Checksum)" };
  }

  const stateCode = match[1];
  const stateName = INDIAN_GST_STATES[stateCode];
  if (!stateName) {
    return { valid: false, error: `Invalid GSTIN state code '${stateCode}'` };
  }

  // Mod-36 checksum verification
  let factor = 2;
  let sum = 0;
  for (let i = 13; i >= 0; i--) {
    const codePoint = GSTIN_CHARSET.indexOf(gstin[i]);
    if (codePoint < 0) return { valid: false, error: "Invalid character in GSTIN" };
    let addend = factor * codePoint;
    factor = factor === 2 ? 1 : 2;
    addend = Math.floor(addend / 36) + (addend % 36);
    sum += addend;
  }
  const remainder = sum % 36;
  const checkCodePoint = (36 - remainder) % 36;
  const expectedCheckChar = GSTIN_CHARSET[checkCodePoint];
  if (gstin[14] !== expectedCheckChar) {
    return { valid: false, error: `GSTIN check digit mismatch (expected '${expectedCheckChar}')` };
  }

  return { valid: true, stateCode, stateName };
}
