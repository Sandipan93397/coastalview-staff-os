import crypto from "crypto";
import { db, GuestRecord } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import {
  CompanyDTO,
  convertPaiseToWords,
  formatPaymentModeDisplay,
  GroupBillToType,
  GroupBookingStatus,
  GroupDiscountScope,
  GroupDiscountType,
  GroupFolioRuleMode,
  GroupGuestDTO,
  GroupPaymentScheduleItemDTO,
  GroupPurpose,
  GroupRoomLineDTO,
  GroupSource,
  GstRateMode,
  isWithoutGstMode,
  normalizeGstRateMode,
  SplitPaymentBreakdown,
  validateGstin,
  validateSplitPayment
} from "@coastal-view/shared";
import { calculateGroupPricing, getNightsBetween } from "./group-bookings.pricing.js";
import { signInvoiceShareToken } from "../printing/invoice-share-token.js";

function ensureGroupCollections(): void {
  if (!db.data.companies) db.data.companies = [];
  if (!db.data.groupRooms) db.data.groupRooms = [];
  if (!db.data.groupGuests) db.data.groupGuests = [];
  if (!db.data.groupPaymentSchedule) db.data.groupPaymentSchedule = [];
  if (!db.data.groupFolioRules) db.data.groupFolioRules = [];
  if (!db.data.groupStatusHistory) db.data.groupStatusHistory = [];
  if (!db.data.groupDocuments) db.data.groupDocuments = [];
}

function getIstDateCompact(date = new Date()): string {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10).replace(/-/g, "");
}

function getIstDateIso(date = new Date()): string {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function generateGroupCode(date = new Date()): string {
  ensureGroupCollections();
  const compact = getIstDateCompact(date);
  const prefix = `GRP-${compact}-`;
  const existing = db.data.groupBookings
    .map(g => String((g as any).group_code || ""))
    .filter(c => c.startsWith(prefix));
  let maxSeq = 0;
  for (const code of existing) {
    const num = parseInt(code.slice(prefix.length), 10);
    if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

function appendStatusHistory(
  groupBookingId: string,
  fromStatus: string | null,
  toStatus: string,
  changedBy: string | undefined,
  reason: string,
  metadata?: any
): void {
  ensureGroupCollections();
  db.data.groupStatusHistory!.push({
    id: "gsh_" + crypto.randomUUID(),
    group_booking_id: groupBookingId,
    from_status: fromStatus,
    to_status: toStatus,
    changed_by: changedBy || null,
    reason,
    metadata_json: metadata || null,
    created_at: new Date().toISOString()
  });
}

export function encryptSensitiveField(value: string | undefined | null): string | null {
  if (!value) return null;
  const key = crypto.createHash("sha256").update(process.env.ID_ENCRYPTION_KEY || "coastal-view-id-key").digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function maskIdNumber(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const clean = raw.trim();
  if (clean.length <= 4) return "XXXX";
  return `${"X".repeat(clean.length - 4)}${clean.slice(-4)}`;
}

// ========================= COMPANIES (B2B) =========================

export function listCompanies(search?: string): CompanyDTO[] {
  ensureGroupCollections();
  let list = [...(db.data.companies || [])] as CompanyDTO[];
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      c =>
        c.name.toLowerCase().includes(q) ||
        (c.gstin || "").toLowerCase().includes(q) ||
        (c.contact_person || "").toLowerCase().includes(q)
    );
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export function createCompany(payload: Partial<CompanyDTO>, staffUserId?: string): CompanyDTO {
  ensureGroupCollections();
  if (!payload.name || !payload.name.trim()) {
    throw new Error("Company name is required.");
  }
  let stateCode = payload.place_of_supply_state_code || "19";
  let stateName = payload.place_of_supply_state_name || "West Bengal";
  let normalizedGstin: string | null = null;
  if (payload.gstin && payload.gstin.trim()) {
    const res = validateGstin(payload.gstin);
    if (!res.valid) throw new Error(res.error || "Invalid GSTIN");
    normalizedGstin = payload.gstin.trim().toUpperCase();
    if (!payload.place_of_supply_state_code && res.stateCode) {
      stateCode = res.stateCode;
      stateName = res.stateName || stateName;
    }
  }
  const now = new Date().toISOString();
  const company: CompanyDTO = {
    id: "cmp_" + crypto.randomUUID(),
    name: payload.name.trim(),
    gstin: normalizedGstin,
    billing_address: payload.billing_address || null,
    place_of_supply_state_code: stateCode,
    place_of_supply_state_name: stateName,
    contact_person: payload.contact_person || null,
    phone: payload.phone || null,
    email: payload.email || null,
    credit_enabled: Boolean(payload.credit_enabled),
    default_credit_terms_days: Math.max(0, Number(payload.default_credit_terms_days || 0)),
    credit_limit_paise: Math.max(0, Number(payload.credit_limit_paise || 0)),
    notes: payload.notes || null,
    created_at: now,
    updated_at: now
  };
  db.data.companies!.push(company);
  db.save();
  logAudit({
    userId: staffUserId,
    action: "company:created",
    entityType: "company",
    entityId: company.id,
    reason: `Created company account ${company.name} (${company.gstin || "No GSTIN"})`
  });
  return company;
}

export function updateCompany(companyId: string, payload: Partial<CompanyDTO>, staffUserId?: string): CompanyDTO {
  ensureGroupCollections();
  const idx = (db.data.companies || []).findIndex(c => c.id === companyId);
  if (idx < 0) throw new Error("Company not found.");
  const current = db.data.companies![idx] as CompanyDTO;
  let normalizedGstin = current.gstin;
  if (payload.gstin !== undefined) {
    if (payload.gstin && payload.gstin.trim()) {
      const res = validateGstin(payload.gstin);
      if (!res.valid) throw new Error(res.error || "Invalid GSTIN");
      normalizedGstin = payload.gstin.trim().toUpperCase();
    } else {
      normalizedGstin = null;
    }
  }
  const updated: CompanyDTO = {
    ...current,
    ...payload,
    id: current.id,
    gstin: normalizedGstin,
    updated_at: new Date().toISOString()
  };
  db.data.companies![idx] = updated;
  db.save();
  logAudit({
    userId: staffUserId,
    action: "company:updated",
    entityType: "company",
    entityId: companyId,
    reason: `Updated company ${updated.name}`
  });
  return updated;
}

// ========================= AUTO-PICK & AVAILABILITY =========================

export interface AutoPickRequest {
  checkInDate: string;
  checkOutDate: string;
  roomTypeId?: string;
  count: number;
  excludeRoomIds?: string[];
  preferAdjacent?: boolean;
}

export function getRoomAvailabilityWithReasons(
  checkInDate: string,
  checkOutDate: string,
  excludeReservationId?: string,
  options?: { checkInTime?: string; checkOutTime?: string; excludeGroupBookingId?: string }
) {
  const rooms = db.getRooms();
  const roomTypes = db.getRoomTypes();

  return rooms.map(room => {
    const rt = roomTypes.find(t => t.id === room.room_type_id);
    const avail = db.checkRoomAvailabilityDetailed(
      room.id,
      checkInDate,
      checkOutDate,
      undefined,
      excludeReservationId,
      {
        checkInTime: options?.checkInTime,
        checkOutTime: options?.checkOutTime,
        excludeGroupBookingId: options?.excludeGroupBookingId
      }
    );

    return {
      roomId: room.id,
      roomNumber: room.room_number,
      floor: room.floor,
      roomTypeId: room.room_type_id,
      roomTypeName: rt?.name || "Room",
      baseRatePaise: rt?.base_rate_paise || 250000,
      housekeepingStatus: room.housekeeping_status || "clean",
      available: avail.available,
      reason: avail.reason || null,
      conflicts: avail.conflicts || []
    };
  });
}

export function autoPickRooms(req: AutoPickRequest) {
  const all = getRoomAvailabilityWithReasons(req.checkInDate, req.checkOutDate);
  const excluded = new Set(req.excludeRoomIds || []);

  const candidates = all.filter(
    r =>
      r.available &&
      !excluded.has(r.roomId) &&
      (!req.roomTypeId || r.roomTypeId === req.roomTypeId)
  );

  // Sort: clean rooms first, then group by floor and numeric room number so adjacent rooms are contiguous
  candidates.sort((a, b) => {
    const cleanScoreA = a.housekeepingStatus === "clean" ? 0 : 1;
    const cleanScoreB = b.housekeepingStatus === "clean" ? 0 : 1;
    if (cleanScoreA !== cleanScoreB) return cleanScoreA - cleanScoreB;
    if (a.floor !== b.floor) return a.floor - b.floor;
    return a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true });
  });

  // Try to find a contiguous block on the same floor if preferAdjacent !== false
  let picked = candidates.slice(0, req.count);
  if (req.preferAdjacent !== false && candidates.length >= req.count && req.count > 1) {
    const byFloor = new Map<number, typeof candidates>();
    for (const c of candidates) {
      const arr = byFloor.get(c.floor) || [];
      arr.push(c);
      byFloor.set(c.floor, arr);
    }
    for (const floorRooms of byFloor.values()) {
      if (floorRooms.length >= req.count) {
        picked = floorRooms.slice(0, req.count);
        break;
      }
    }
  }

  const shortageCount = Math.max(0, req.count - picked.length);
  const alternativeRoomTypes =
    shortageCount > 0
      ? Object.values(
          all
            .filter(r => r.available && !excluded.has(r.roomId) && r.roomTypeId !== req.roomTypeId)
            .reduce<Record<string, { roomTypeId: string; roomTypeName: string; freeCount: number; baseRatePaise: number }>>(
              (acc, r) => {
                if (!acc[r.roomTypeId]) {
                  acc[r.roomTypeId] = {
                    roomTypeId: r.roomTypeId,
                    roomTypeName: r.roomTypeName,
                    freeCount: 0,
                    baseRatePaise: r.baseRatePaise
                  };
                }
                acc[r.roomTypeId].freeCount += 1;
                return acc;
              },
              {}
            )
        )
      : [];

  return {
    picked,
    requestedCount: req.count,
    availableCount: picked.length,
    shortageCount,
    alternativeRoomTypes,
    allRooms: all
  };
}

// ========================= CRUD & LIFECYCLE =========================

export interface CreateGroupBookingPayload {
  saveMode: "quotation" | "tentative" | "confirmed";
  holdUntilAt?: string;
  leadGuest: {
    id?: string;
    fullName: string;
    mobile: string;
    email?: string;
    address?: string;
    dob?: string;
    age?: number;
    idType?: string;
    idNumber?: string;
    idImagePath?: string;
  };
  billToType: GroupBillToType;
  gstRateMode?: GstRateMode;
  gstOverridePercent?: number | null;
  companyId?: string;
  companyPayload?: Partial<CompanyDTO>;
  poNumber?: string;
  creditTermsDays?: number;
  isCreditSale?: boolean;
  groupName?: string;
  purpose: GroupPurpose;
  source: GroupSource;
  agentName?: string;
  agentCommissionType?: "percent" | "amount";
  agentCommissionValue?: number;
  sameDatesForAll?: boolean;
  checkInAt: string;
  checkOutAt: string;
  rooms: Array<{
    roomId: string;
    isDriverRoom?: boolean;
    checkInAt?: string;
    checkOutAt?: string;
    adultsCount?: number;
    childrenCount?: number;
    extraBed?: boolean;
    extraBedChargePaise?: number;
    mealPlan?: "none" | "breakfast" | "half_board" | "full_board";
    mealPlanChargePaise?: number;
    appliedRatePaise?: number;
    discountPaise?: number;
    roomNote?: string;
  }>;
  groupDiscountType?: GroupDiscountType;
  groupDiscountValue?: number;
  groupDiscountScope?: GroupDiscountScope;
  groupDiscountReason?: string;
  earlyCheckInFeePaise?: number;
  lateCheckOutFeePaise?: number;
  extras?: Array<{ description: string; categoryId?: string; unitPricePaise: number; quantity: number }>;
  guests?: Array<{
    roomId?: string;
    fullName: string;
    mobile?: string;
    email?: string;
    age?: number;
    dob?: string;
    guestCategory: "adult" | "child" | "infant";
    relation?: string;
    isLead?: boolean;
    linkedAdultIndex?: number;
    isForeignNational?: boolean;
    passportNumber?: string;
    visaNumber?: string;
    idType?: string;
    idNumber?: string;
    idImagePath?: string;
    consentCaptured?: boolean;
  }>;
  advancePaidPaise?: number;
  paymentMode?: string;
  paymentReference?: string;
  securityDepositPaise?: number;
  paymentSchedule?: Array<{
    label: string;
    dueType: "percent" | "amount";
    duePercent?: number;
    dueAmountPaise?: number;
    dueDate: string;
  }>;
  notes?: string;
}

function resolveOrCreateLeadGuest(lead: CreateGroupBookingPayload["leadGuest"]): GuestRecord {
  if (!lead.fullName?.trim() || !lead.mobile?.trim()) {
    throw new Error("Lead guest name and mobile are required.");
  }
  if (lead.age !== undefined && lead.age !== null && Number(lead.age) < 18) {
    throw new Error("A minor (< 18) can never be the Lead Guest.");
  }
  const trimmedId = lead.idNumber?.trim() || "";
  return db.resolveOrCreateGuest({
    id: lead.id,
    fullName: lead.fullName.trim(),
    mobile: lead.mobile.trim(),
    email: lead.email,
    address: lead.address,
    age: lead.age ?? null,
    dob: lead.dob || undefined,
    idType: trimmedId ? (lead.idType || "ID Document") : lead.idType,
    idNumberMasked: trimmedId ? maskIdNumber(trimmedId) : undefined,
    idNumberEncrypted: trimmedId ? encryptSensitiveField(trimmedId) : undefined
  });
}

export function createGroupBooking(payload: CreateGroupBookingPayload, staffUserId?: string) {
  ensureGroupCollections();

  if (!payload.rooms || payload.rooms.length === 0) {
    throw new Error("Select at least one room for a group booking.");
  }

  // Reject duplicate room IDs for overlapping dates
  const roomIdCounts = new Set<string>();
  for (const r of payload.rooms) {
    if (!db.findRoomById(r.roomId)) {
      throw new Error(`Invalid room selection '${r.roomId}'. Free-text room numbers are not allowed.`);
    }
    if (roomIdCounts.has(r.roomId)) {
      throw new Error("Each room can only appear once in a group booking.");
    }
    roomIdCounts.add(r.roomId);
  }

  if (
    payload.groupDiscountType &&
    payload.groupDiscountType !== "none" &&
    (payload.groupDiscountValue || 0) > 0 &&
    (!payload.groupDiscountReason || !payload.groupDiscountReason.trim())
  ) {
    throw new Error("A discount reason is required whenever a group discount or package rate is applied.");
  }

  const leadGuest = resolveOrCreateLeadGuest(payload.leadGuest);

  // Company resolution / validation
  let company: CompanyDTO | undefined;
  if (payload.billToType === "company") {
    if (payload.companyId) {
      company = (db.data.companies || []).find(c => c.id === payload.companyId);
      if (!company) throw new Error("Selected company account not found.");
    } else if (payload.companyPayload) {
      company = createCompany(payload.companyPayload, staffUserId);
    } else {
      throw new Error("Company details are required when billing to a company.");
    }
  }

  const sameDates = payload.sameDatesForAll !== false;
  const normalizedRooms = payload.rooms.map(r => {
    const room = db.findRoomById(r.roomId)!;
    const rt = db.findRoomTypeById(room.room_type_id);
    const checkInAt = sameDates ? payload.checkInAt : r.checkInAt || payload.checkInAt;
    const checkOutAt = sameDates ? payload.checkOutAt : r.checkOutAt || payload.checkOutAt;
    return {
      ...r,
      roomTypeId: room.room_type_id,
      roomNumber: room.room_number,
      roomTypeName: r.isDriverRoom ? "Driver Room" : rt?.name || "Room",
      checkInAt,
      checkOutAt
    };
  });

  // Atomic availability check BEFORE touching reservation_rooms if holding or confirming
  const holdsRooms = payload.saveMode === "tentative" || payload.saveMode === "confirmed";
  if (holdsRooms) {
    for (const r of normalizedRooms) {
      const checkInDate = r.checkInAt.slice(0, 10);
      const checkOutDate = r.checkOutAt.slice(0, 10);
      const checkInTime = r.checkInAt.includes("T") ? r.checkInAt.slice(11, 16) : undefined;
      const checkOutTime = r.checkOutAt.includes("T") ? r.checkOutAt.slice(11, 16) : undefined;
      if (!db.isRoomAvailableForStay(r.roomId, checkInDate, checkOutDate, null, null, { checkInTime, checkOutTime })) {
        throw new Error(`Room ${r.roomNumber} is not available for ${checkInDate} to ${checkOutDate}. Transaction rolled back.`);
      }
    }
  }

  const now = new Date().toISOString();
  const groupId = "grp_" + crypto.randomUUID();
  const groupCode = generateGroupCode();
  const status: GroupBookingStatus =
    payload.saveMode === "quotation" ? "quotation" : payload.saveMode === "tentative" ? "tentative" : "confirmed";

  // Reserve rooms atomically in reservations + reservationRooms
  let reservationId: string | null = null;
  const resRoomIdsByRoomId = new Map<string, string>();
  if (holdsRooms) {
    reservationId = "res_" + crypto.randomUUID();
    const initialAdvance = Math.max(0, Math.round(payload.advancePaidPaise || 0));
    db.data.reservations.push({
      id: reservationId,
      guest_id: leadGuest.id,
      status: status === "tentative" ? "pending" : "confirmed",
      source: payload.source || "phone",
      booking_reference: groupCode,
      group_booking_id: groupId,
      advancePaidPaise: initialAdvance,
      advance_paid_paise: initialAdvance,
      paymentMode: payload.paymentMode || "Cash",
      booked_by: staffUserId || null,
      created_at: now,
      updated_at: now
    } as any);

    for (const r of normalizedRooms) {
      const rrId = "rr_" + crypto.randomUUID();
      const rate = r.appliedRatePaise ?? (r.isDriverRoom ? 70000 : db.findRoomTypeById(r.roomTypeId)?.base_rate_paise || 250000);
      db.data.reservationRooms.push({
        id: rrId,
        reservation_id: reservationId,
        room_id: r.roomId,
        check_in_date: r.checkInAt.slice(0, 10),
        check_out_date: r.checkOutAt.slice(0, 10),
        rate_per_night_paise: rate,
        gst_rate_percent: db.getEffectiveTaxRate("room_accommodation", rate),
        status: status === "tentative" ? "held" : "confirmed",
        created_at: now
      } as any);
      resRoomIdsByRoomId.set(r.roomId, rrId);
    }
  }

  const cancelDays = Number(db.getSettingValue("group_free_cancellation_days", "7")) || 7;
  const cancelFeePercent = Number(db.getSettingValue("group_cancellation_fee_percent", "25")) || 25;

  const groupRecord: any = {
    id: groupId,
    group_code: groupCode,
    lead_guest_id: leadGuest.id,
    group_name: payload.groupName || `${leadGuest.full_name} Group`,
    status,
    purpose: payload.purpose || "family",
    source: payload.source || "phone",
    agent_name: payload.agentName || null,
    agent_commission_type: payload.agentCommissionType || null,
    agent_commission_value: payload.agentCommissionValue || 0,
    bill_to_type: payload.billToType || "lead_guest",
    company_id: company?.id || null,
    po_number: payload.poNumber || null,
    credit_terms_days: payload.creditTermsDays ?? company?.default_credit_terms_days ?? 0,
    is_credit_sale: Boolean(payload.isCreditSale),
    same_dates_for_all: sameDates,
    check_in_at: payload.checkInAt,
    check_out_at: payload.checkOutAt,
    hold_until_at: payload.holdUntilAt || null,
    cancellation_policy_snapshot_json: {
      freeCancellationDaysBefore: cancelDays,
      cancellationFeePercent: cancelFeePercent
    },
    group_discount_type: payload.groupDiscountType || "none",
    group_discount_value: payload.groupDiscountValue || 0,
    group_discount_scope: payload.groupDiscountScope || "group",
    group_discount_reason: payload.groupDiscountReason || null,
    early_check_in_fee_paise: payload.earlyCheckInFeePaise || 0,
    late_check_out_fee_paise: payload.lateCheckOutFeePaise || 0,
    gst_rate_mode: payload.gstRateMode || "auto",
    gst_override_percent: payload.gstOverridePercent ?? null,
    extras_json: payload.extras || [],
    advance_paid_paise: Math.max(0, Math.round(payload.advancePaidPaise || 0)),
    total_advance_paise: Math.max(0, Math.round(payload.advancePaidPaise || 0)),
    payment_mode: payload.paymentMode || "Cash",
    security_deposit_paise: Math.max(0, Math.round(payload.securityDepositPaise || 0)),
    reservation_id: reservationId,
    master_folio_id: `folio_grp_${groupId}`,
    notes: payload.notes || null,
    created_by: staffUserId || null,
    created_at: now,
    updated_at: now
  };
  db.data.groupBookings.push(groupRecord);

  const createdRoomLines: GroupRoomLineDTO[] = [];
  for (const r of normalizedRooms) {
    const rt = db.findRoomTypeById(r.roomTypeId);
    const stdRate = r.isDriverRoom
      ? Number(db.getSettingValue("driver_room_default_rate_paise", "70000")) || 70000
      : rt?.base_rate_paise || 250000;
    const roomLine: GroupRoomLineDTO = {
      id: "grl_" + crypto.randomUUID(),
      group_booking_id: groupId,
      reservation_room_id: resRoomIdsByRoomId.get(r.roomId) || null,
      stay_id: null,
      room_id: r.roomId,
      room_number: r.roomNumber,
      room_type_id: r.roomTypeId,
      room_type_name: r.roomTypeName,
      is_driver_room: Boolean(r.isDriverRoom),
      check_in_at: r.checkInAt,
      check_out_at: r.checkOutAt,
      nights: getNightsBetween(r.checkInAt, r.checkOutAt),
      adults_count: r.adultsCount ?? (r.isDriverRoom ? 1 : 2),
      children_count: r.childrenCount ?? 0,
      extra_bed: Boolean(r.extraBed),
      extra_bed_charge_paise: r.extraBedChargePaise ?? 0,
      meal_plan: r.mealPlan || "none",
      meal_plan_charge_paise: r.mealPlanChargePaise ?? 0,
      standard_rate_paise: stdRate,
      applied_rate_paise: r.appliedRatePaise ?? stdRate,
      discount_paise: r.discountPaise ?? 0,
      tax_category: r.isDriverRoom ? "driver_room" : "room_accommodation",
      room_note: r.roomNote || null,
      status: status === "quotation" ? "pending" : status === "tentative" ? "held" : "confirmed"
    };
    db.data.groupRooms!.push(roomLine);
    createdRoomLines.push(roomLine);
  }

  // Lead guest is automatically added to groupGuests if not explicitly provided
  const guestInputs: NonNullable<CreateGroupBookingPayload["guests"]> =
    payload.guests && payload.guests.length > 0
      ? payload.guests
      : [
          {
            roomId: createdRoomLines[0]?.room_id,
            fullName: leadGuest.full_name,
            mobile: leadGuest.mobile,
            email: leadGuest.email || undefined,
            age: leadGuest.age !== undefined && leadGuest.age !== null ? Number(leadGuest.age) : undefined,
            dob: leadGuest.dob || undefined,
            guestCategory: "adult",
            isLead: true,
            idType: leadGuest.id_type || undefined,
            idNumber: payload.leadGuest.idNumber
          }
        ];

  const createdGuests: GroupGuestDTO[] = [];
  for (const g of guestInputs) {
    const roomLine = g.roomId ? createdRoomLines.find(rl => rl.room_id === g.roomId) : undefined;
    const gg: any = {
      id: "gg_" + crypto.randomUUID(),
      group_booking_id: groupId,
      group_room_id: roomLine?.id || null,
      room_number: roomLine?.room_number,
      guest_id: g.isLead ? leadGuest.id : null,
      full_name: g.fullName.trim(),
      mobile: g.mobile || null,
      email: g.email || null,
      age: g.age ?? null,
      dob: g.dob || null,
      guest_category: g.guestCategory || "adult",
      relation: g.relation || null,
      is_lead: Boolean(g.isLead),
      linked_adult_group_guest_id:
        g.linkedAdultIndex !== undefined && createdGuests[g.linkedAdultIndex]
          ? createdGuests[g.linkedAdultIndex].id
          : null,
      is_foreign_national: Boolean(g.isForeignNational),
      passport_encrypted: encryptSensitiveField(g.passportNumber),
      visa_encrypted: encryptSensitiveField(g.visaNumber),
      id_type: g.idType || null,
      id_number_masked: maskIdNumber(g.idNumber),
      id_number_encrypted: encryptSensitiveField(g.idNumber),
      id_image_path: g.idImagePath || null,
      id_verification_status: g.idNumber ? "verified" : "pending",
      consent_captured_at: g.consentCaptured ? now : null
    };
    db.data.groupGuests!.push(gg);
    createdGuests.push(gg);
  }

  // Record advance payment in externalPayments ledger if > 0
  if (groupRecord.advance_paid_paise > 0) {
    db.data.externalPayments.push({
      id: "pay_" + crypto.randomUUID(),
      group_booking_id: groupId,
      reservation_id: reservationId || groupId,
      booking_reference: groupCode,
      amount_paise: groupRecord.advance_paid_paise,
      payment_mode: groupRecord.payment_mode,
      reference: payload.paymentReference || `Advance for ${groupCode}`,
      type: "group_advance",
      recorded_by: staffUserId || "system",
      created_at: now
    } as any);
  }

  // Payment schedule
  const summary = computeSummaryForGroupRecord(groupRecord, createdRoomLines, company);
  const schedules = payload.paymentSchedule || [];
  if (schedules.length > 0) {
    for (const s of schedules) {
      const dueAmt =
        s.dueType === "percent"
          ? Math.round((summary.grandTotalPaise * (s.duePercent || 0)) / 100)
          : Math.round(s.dueAmountPaise || 0);
      db.data.groupPaymentSchedule!.push({
        id: "gps_" + crypto.randomUUID(),
        group_booking_id: groupId,
        label: s.label,
        due_type: s.dueType,
        due_percent: s.duePercent || 0,
        due_amount_paise: dueAmt,
        due_date: s.dueDate,
        paid_amount_paise: 0,
        status: "pending"
      } as GroupPaymentScheduleItemDTO);
    }
  } else if (summary.balanceDuePaise > 0) {
    db.data.groupPaymentSchedule!.push({
      id: "gps_" + crypto.randomUUID(),
      group_booking_id: groupId,
      label: "Balance at Check-out",
      due_type: "amount",
      due_percent: 0,
      due_amount_paise: summary.balanceDuePaise,
      due_date: payload.checkOutAt.slice(0, 10),
      paid_amount_paise: 0,
      status: "pending"
    });
  }

  // Default folio rule: Master Folio
  db.data.groupFolioRules!.push({
    id: "gfr_" + crypto.randomUUID(),
    group_booking_id: groupId,
    rule_mode: "master_all",
    charge_routing_json: {
      room: "master",
      extra_bed: "master",
      meal_plan: "master",
      restaurant: "master",
      room_service: "master",
      laundry: "master",
      other: "master"
    },
    updated_by: staffUserId || null,
    updated_at: now
  });

  appendStatusHistory(
    groupId,
    null,
    status,
    staffUserId,
    status === "quotation"
      ? "Created group quotation"
      : status === "tentative"
      ? `Held ${createdRoomLines.length} rooms until ${payload.holdUntilAt || payload.checkInAt}`
      : `Confirmed group booking for ${createdRoomLines.length} rooms`
  );

  db.save();

  logAudit({
    userId: staffUserId,
    action: `group_booking:${status}`,
    entityType: "group_booking",
    entityId: groupId,
    reason: `${groupCode} created (${createdRoomLines.length} rooms, lead: ${leadGuest.full_name})`
  });

  return getGroupBookingDetail(groupId);
}

function computeSummaryForGroupRecord(group: any, roomLines: GroupRoomLineDTO[], company?: CompanyDTO) {
  return calculateGroupPricing({
    rooms: roomLines.map(r => ({
      id: r.id,
      roomId: r.room_id,
      roomNumber: r.room_number,
      roomTypeId: r.room_type_id,
      roomTypeName: r.room_type_name,
      isDriverRoom: r.is_driver_room,
      checkInAt: r.check_in_at,
      checkOutAt: r.check_out_at,
      adultsCount: r.adults_count,
      childrenCount: r.children_count,
      extraBed: r.extra_bed,
      extraBedChargePaise: r.extra_bed_charge_paise,
      mealPlan: r.meal_plan,
      mealPlanChargePaise: r.meal_plan_charge_paise,
      standardRatePaise: r.standard_rate_paise,
      appliedRatePaise: r.applied_rate_paise,
      discountPaise: r.discount_paise
    })),
    extras: group.extras_json || [],
    groupDiscountType: group.group_discount_type,
    groupDiscountValue: group.group_discount_value,
    groupDiscountScope: group.group_discount_scope,
    billToType: group.bill_to_type,
    companyPlaceOfSupplyCode: company?.place_of_supply_state_code,
    advancePaidPaise: group.advance_paid_paise || 0,
    earlyCheckInFeePaise: group.early_check_in_fee_paise || 0,
    lateCheckOutFeePaise: group.late_check_out_fee_paise || 0,
    gstRateMode: group.gst_rate_mode || "auto",
    gstOverridePercent: group.gst_override_percent ?? null
  });
}

export function listGroupBookings(filters: {
  search?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  billToType?: string;
}) {
  ensureGroupCollections();
  if (db.reconcileGroupBookingStatuses()) {
    db.save();
  }
  const list = db.data.groupBookings
    .filter(g => Boolean((g as any).group_code))
    .map(g => {
      const gb = g as any;
      const lead = db.findGuestById(gb.lead_guest_id);
      const company = gb.company_id ? (db.data.companies || []).find(c => c.id === gb.company_id) : undefined;
      const allGroupRooms = (db.data.groupRooms || []).filter(r => r.group_booking_id === gb.id);
      const rooms = allGroupRooms.filter(r => r.status !== "cancelled");
      const guests = (db.data.groupGuests || []).filter(gg => gg.group_booking_id === gb.id);
      const summary = computeSummaryForGroupRecord(gb, rooms, company);
      const excl = db.findActiveExclusionForGroup(gb.id);
      return {
        id: gb.id,
        groupCode: gb.group_code,
        groupName: gb.group_name,
        status: gb.status as GroupBookingStatus,
        purpose: gb.purpose,
        source: gb.source,
        billToType: gb.bill_to_type,
        leadGuestName: lead?.full_name || "Lead Guest",
        leadGuestMobile: lead?.mobile || "",
        companyName: company?.name || null,
        companyGstin: company?.gstin || null,
        checkInAt: gb.check_in_at,
        checkOutAt: gb.check_out_at,
        roomsCount: gb.status === "cancelled" ? allGroupRooms.length : rooms.length,
        guestsCount: Math.max(guests.length, (gb.status === "cancelled" ? allGroupRooms : rooms).reduce((s, r) => s + (r.adults_count || 0) + (r.children_count || 0), 0)),
        totalPaise: summary.grandTotalPaise,
        paidPaise: summary.advancePaidPaise,
        balancePaise: summary.balanceDuePaise,
        isCreditSale: Boolean(gb.is_credit_sale),
        cancelReason: gb.cancel_reason || null,
        cancelledAt: gb.cancelled_at || null,
        excludedFromReport: Boolean(excl),
        excludeReportReason: excl?.reason || null,
        excludedAt: excl?.excluded_at || null,
        excludedByName: excl?.excluded_by_name || null,
        createdAt: gb.created_at
      };
    });

  let filtered = list;
  if (filters.status && filters.status !== "all") {
    filtered = filtered.filter(i => i.status === filters.status);
  }
  if (filters.billToType && filters.billToType !== "all") {
    filtered = filtered.filter(i => i.billToType === filters.billToType);
  }
  if (filters.startDate) {
    filtered = filtered.filter(i => (i.checkInAt || "").slice(0, 10) >= filters.startDate!);
  }
  if (filters.endDate) {
    filtered = filtered.filter(i => (i.checkInAt || "").slice(0, 10) <= filters.endDate!);
  }
  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      i =>
        i.groupCode.toLowerCase().includes(q) ||
        i.leadGuestName.toLowerCase().includes(q) ||
        i.leadGuestMobile.includes(q) ||
        (i.companyName || "").toLowerCase().includes(q) ||
        (i.companyGstin || "").toLowerCase().includes(q)
    );
  }
  return filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function getGroupBookingDetail(groupId: string) {
  ensureGroupCollections();
  if (db.reconcileGroupBookingStatuses()) {
    db.save();
  }
  const gb = db.data.groupBookings.find(g => g.id === groupId || (g as any).group_code === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const leadGuest = db.findGuestById(gb.lead_guest_id);
  const company = gb.company_id ? (db.data.companies || []).find(c => c.id === gb.company_id) : undefined;
  const rooms = (db.data.groupRooms || []).filter(r => r.group_booking_id === gb.id);
  const activeRooms = rooms.filter(r => r.status !== "cancelled");
  const guests = (db.data.groupGuests || []).filter(gg => gg.group_booking_id === gb.id);
  const paymentSchedule = (db.data.groupPaymentSchedule || []).filter(p => p.group_booking_id === gb.id);
  const folioRule = (db.data.groupFolioRules || []).find(fr => fr.group_booking_id === gb.id) || null;
  const statusHistory = (db.data.groupStatusHistory || [])
    .filter(h => h.group_booking_id === gb.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const documents = (db.data.groupDocuments || []).filter(d => d.group_booking_id === gb.id);
  const payments = (db.data.externalPayments || []).filter(p => (p as any).group_booking_id === gb.id);
  const invoices = db.data.invoices
    .filter(i => i.group_booking_id === gb.id)
    .map((i): typeof i & { verifyToken: string } =>
      Object.assign({}, i, { verifyToken: signInvoiceShareToken(i.invoice_number) })
    );

  // Also include restaurant orders & folio charges for member stays
  const stayIds = rooms.map(r => r.stay_id).filter(Boolean) as string[];
  const extraCharges = db.data.folioCharges.filter(fc => stayIds.includes(fc.stay_id));
  const restaurantOrders = db.data.orders.filter(o => o.stay_id && stayIds.includes(o.stay_id));

  const pricing = computeSummaryForGroupRecord(gb, activeRooms, company);
  const totalAdults = activeRooms.reduce((s, r) => s + Number(r.adults_count || 0), 0);
  const totalChildren = activeRooms.reduce((s, r) => s + Number(r.children_count || 0), 0);
  const reportExclusion = db.findActiveExclusionForGroup(gb.id) || null;

  return {
    group: gb,
    reportExclusion,
    leadGuest: leadGuest
      ? {
          id: leadGuest.id,
          fullName: leadGuest.full_name,
          mobile: leadGuest.mobile,
          email: leadGuest.email,
          address: (leadGuest as any).address || null,
          idNumberMasked: leadGuest.id_number_masked || null
        }
      : null,
    company: company || null,
    rooms,
    guests,
    guestSummary: {
      roomsCount: activeRooms.length,
      totalAdults,
      totalChildren,
      totalGuests: totalAdults + totalChildren,
      namedGuestsCount: guests.length
    },
    paymentSchedule,
    folioRule,
    statusHistory,
    documents,
    payments,
    invoices,
    extraCharges,
    restaurantOrders,
    pricing
  };
}

export function confirmGroupBooking(groupId: string, staffUserId?: string, reason?: string) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (gb.status === "cancelled" || gb.status === "checked_out") {
    throw new Error(`Cannot confirm a group in '${gb.status}' status.`);
  }
  const rooms = (db.data.groupRooms || []).filter(r => r.group_booking_id === groupId && r.status !== "cancelled");

  // Atomic overlap check for every room before reserving
  for (const r of rooms) {
    const checkInDate = r.check_in_at.slice(0, 10);
    const checkOutDate = r.check_out_at.slice(0, 10);
    if (!r.reservation_room_id && !db.isRoomAvailableForStay(r.room_id, checkInDate, checkOutDate)) {
      throw new Error(`Room ${r.room_number} is no longer available for ${checkInDate} to ${checkOutDate}.`);
    }
  }

  const now = new Date().toISOString();
  if (!gb.reservation_id) {
    gb.reservation_id = "res_" + crypto.randomUUID();
    const initAdv = Math.max(0, Math.round(Number(gb.advance_paid_paise || 0)));
    db.data.reservations.push({
      id: gb.reservation_id,
      guest_id: gb.lead_guest_id,
      status: "confirmed",
      source: gb.source || "phone",
      booking_reference: gb.group_code,
      group_booking_id: groupId,
      advancePaidPaise: initAdv,
      advance_paid_paise: initAdv,
      paymentMode: gb.payment_mode || gb.advance_payment_mode || "Cash",
      booked_by: staffUserId || null,
      created_at: now,
      updated_at: now
    } as any);
  } else {
    const res = db.findReservationById(gb.reservation_id);
    if (res) res.status = "confirmed";
  }

  for (const r of rooms) {
    if (!r.reservation_room_id) {
      const rrId = "rr_" + crypto.randomUUID();
      db.data.reservationRooms.push({
        id: rrId,
        reservation_id: gb.reservation_id,
        room_id: r.room_id,
        check_in_date: r.check_in_at.slice(0, 10),
        check_out_date: r.check_out_at.slice(0, 10),
        rate_per_night_paise: r.applied_rate_paise,
        gst_rate_percent: db.getEffectiveTaxRate("room_accommodation", r.applied_rate_paise),
        status: "confirmed",
        created_at: now
      } as any);
      r.reservation_room_id = rrId;
    } else {
      const rr = db.data.reservationRooms.find(x => x.id === r.reservation_room_id);
      if (rr) rr.status = "confirmed";
    }
    r.status = "confirmed";
  }

  const prev = gb.status;
  gb.status = "confirmed";
  gb.updated_at = now;
  appendStatusHistory(groupId, prev, "confirmed", staffUserId, reason || "Group booking confirmed");
  db.save();
  logAudit({ userId: staffUserId, action: "group_booking:confirmed", entityType: "group_booking", entityId: groupId, reason: reason || "Confirmed" });
  return getGroupBookingDetail(groupId);
}

export function updateGroupBooking(
  groupId: string,
  payload: {
    groupName?: string;
    purpose?: GroupPurpose;
    source?: GroupSource;
    status?: "quotation" | "tentative" | "confirmed";
    billToType?: "lead_guest" | "company";
    company?: { name?: string; gstin?: string; address?: string };
    poNumber?: string;
    creditTermsDays?: number;
    notes?: string;
    checkInAt?: string;
    checkOutAt?: string;
    leadGuest?: { fullName?: string; mobile?: string; email?: string; address?: string };
    roomRates?: Array<{
      roomLineId: string;
      roomId?: string;
      checkInAt?: string;
      checkOutAt?: string;
      appliedRatePaise?: number;
      adultsCount?: number;
      childrenCount?: number;
      extraBed?: boolean;
      extraBedChargePaise?: number;
      isDriverRoom?: boolean;
      roomNote?: string;
    }>;
    gstRateMode?: GstRateMode;
    gstOverridePercent?: number | null;
    advancePaidPaise?: number;
    advancePaymentMode?: string;
  },
  staffUserId?: string
) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (gb.status === "checked_out" || gb.status === "cancelled") {
    throw new Error(`Cannot edit group in '${gb.status}' status.`);
  }

  if (payload.groupName !== undefined) gb.group_name = payload.groupName;
  if (payload.purpose !== undefined) gb.purpose = payload.purpose;
  if (payload.source !== undefined) gb.source = payload.source;
  if (payload.gstRateMode !== undefined) gb.gst_rate_mode = payload.gstRateMode;
  if (payload.gstOverridePercent !== undefined) gb.gst_override_percent = payload.gstOverridePercent;
  if (
    payload.status &&
    ["quotation", "tentative", "confirmed"].includes(payload.status) &&
    ["quotation", "tentative", "confirmed"].includes(gb.status)
  ) {
    gb.status = payload.status;
  }
  if (payload.billToType !== undefined) {
    gb.bill_to_type = payload.billToType;
    if (payload.billToType === "lead_guest") {
      gb.company_id = null;
    }
  }
  if (payload.company && (gb.bill_to_type === "company" || payload.billToType === "company")) {
    const existingCompany = gb.company_id
      ? (db.data.companies || []).find((c: any) => c.id === gb.company_id)
      : undefined;
    if (existingCompany) {
      if (payload.company.name !== undefined) existingCompany.name = payload.company.name;
      if (payload.company.gstin !== undefined) existingCompany.gstin = payload.company.gstin || null;
      if (payload.company.address !== undefined) existingCompany.billing_address = payload.company.address || null;
    } else if (payload.company.name && payload.company.name.trim()) {
      const created = createCompany(
        {
          name: payload.company.name.trim(),
          gstin: payload.company.gstin || undefined,
          billing_address: payload.company.address || undefined
        },
        staffUserId
      );
      gb.company_id = created.id;
    }
  }
  if (payload.poNumber !== undefined) gb.po_number = payload.poNumber;
  if (payload.creditTermsDays !== undefined) gb.credit_terms_days = Number(payload.creditTermsDays || 0);
  if (payload.notes !== undefined) gb.notes = payload.notes;
  if (payload.advancePaidPaise !== undefined) {
    const cleanAdvance = Math.max(0, Math.round(Number(payload.advancePaidPaise) || 0));
    const oldAdvance = Number(gb.advance_paid_paise || 0);
    gb.advance_paid_paise = cleanAdvance;
    if (payload.advancePaymentMode !== undefined) {
      gb.advance_payment_mode = payload.advancePaymentMode;
    }
    if (gb.reservation_id) {
      const linkedRes = db.findReservationById(gb.reservation_id) as any;
      if (linkedRes) {
        linkedRes.advancePaidPaise = cleanAdvance;
        linkedRes.advance_paid_paise = cleanAdvance;
        if (payload.advancePaymentMode !== undefined) {
          linkedRes.paymentMode = payload.advancePaymentMode;
        }
      }
    }
    for (const stay of db.data.stays as any[]) {
      if (stay.group_booking_id === groupId && stay.status !== "checked_out" && stay.status !== "cancelled") {
        stay.advance_paid_paise = cleanAdvance;
      }
    }
    if (oldAdvance !== cleanAdvance) {
      logAudit({
        userId: staffUserId || null,
        action: "group_booking:advance_updated",
        entityType: "group_booking",
        entityId: groupId,
        beforeState: { advancePaidPaise: oldAdvance },
        afterState: {
          advancePaidPaise: cleanAdvance,
          paymentMode: payload.advancePaymentMode || gb.advance_payment_mode
        }
      });
    }
  } else if (payload.advancePaymentMode !== undefined) {
    gb.advance_payment_mode = payload.advancePaymentMode;
    if (gb.reservation_id) {
      const linkedRes = db.findReservationById(gb.reservation_id) as any;
      if (linkedRes) linkedRes.paymentMode = payload.advancePaymentMode;
    }
  }

  const datesChanged = payload.checkInAt !== undefined || payload.checkOutAt !== undefined;
  const nextCheckInAt = payload.checkInAt !== undefined ? payload.checkInAt : gb.check_in_at;
  const nextCheckOutAt = payload.checkOutAt !== undefined ? payload.checkOutAt : gb.check_out_at;

  if (datesChanged && ["tentative", "confirmed", "partly_checked_in", "checked_in"].includes(gb.status)) {
    const inDate = String(nextCheckInAt).slice(0, 10);
    const outDate = String(nextCheckOutAt).slice(0, 10);
    const inTime = String(nextCheckInAt).includes("T") ? String(nextCheckInAt).slice(11, 16) : undefined;
    const outTime = String(nextCheckOutAt).includes("T") ? String(nextCheckOutAt).slice(11, 16) : undefined;
    const reassignedLineMap = new Map<string, string>();
    for (const u of payload.roomRates || []) {
      if (u.roomId) reassignedLineMap.set(u.roomLineId, u.roomId);
    }
    for (const rl of (db.data.groupRooms || []).filter((r: any) => r.group_booking_id === groupId && !["cancelled", "checked_out"].includes(r.status))) {
      const effectiveRoomId = reassignedLineMap.get(rl.id) || rl.room_id;
      const effRoom = db.findRoomById(effectiveRoomId);
      const free = db.isRoomAvailableForStay(effectiveRoomId, inDate, outDate, gb.reservation_id || null, null, {
        checkInTime: inTime,
        checkOutTime: outTime,
        excludeGroupBookingId: groupId,
        excludeStayId: rl.stay_id || undefined
      });
      if (!free) {
        throw new Error(`Room ${effRoom?.room_number || effectiveRoomId} is not available for ${inDate} to ${outDate}.`);
      }
    }
  }

  if (payload.checkInAt !== undefined) gb.check_in_at = payload.checkInAt;
  if (payload.checkOutAt !== undefined) gb.check_out_at = payload.checkOutAt;

  if (datesChanged) {
    const newNights = getNightsBetween(gb.check_in_at, gb.check_out_at);
    const inDate = String(gb.check_in_at).slice(0, 10);
    const outDate = String(gb.check_out_at).slice(0, 10);
    for (const rl of (db.data.groupRooms || []).filter((r: any) => r.group_booking_id === groupId && r.status !== "cancelled")) {
      rl.check_in_at = gb.check_in_at;
      rl.check_out_at = gb.check_out_at;
      rl.nights = newNights;
      if (rl.reservation_room_id) {
        const rr = db.data.reservationRooms.find((x: any) => x.id === rl.reservation_room_id);
        if (rr) {
          rr.check_in_date = inDate;
          rr.check_out_date = outDate;
        }
      }
      const linkedStay = (
        rl.stay_id
          ? db.data.stays.find((s: any) => s.id === rl.stay_id)
          : db.data.stays.find(
              (s: any) =>
                s.status === "active" &&
                s.room_id === rl.room_id &&
                s.group_booking_id === groupId
            )
      ) as any;
      if (linkedStay && linkedStay.status === "active") {
        linkedStay.check_in_date = inDate;
        linkedStay.check_out_date = outDate;
        linkedStay.expected_check_in_at = rl.check_in_at;
        linkedStay.expected_check_out_at = rl.check_out_at;
        linkedStay.nights = newNights;
        linkedStay.updated_at = new Date().toISOString();
      }
    }
    if (gb.reservation_id) {
      const res = db.findReservationById(gb.reservation_id);
      if (res) {
        res.check_in_date = inDate;
        res.check_out_date = outDate;
      }
    }
  }

  if (payload.gstRateMode !== undefined || payload.gstOverridePercent !== undefined) {
    for (const stay of db.data.stays as any[]) {
      if (stay.group_booking_id === groupId && stay.status === "active") {
        if (payload.gstRateMode !== undefined) stay.gst_rate_mode = payload.gstRateMode;
        if (payload.gstOverridePercent !== undefined) stay.gst_override_percent = payload.gstOverridePercent;
        stay.updated_at = new Date().toISOString();
      }
    }
  }

  if (payload.leadGuest && gb.lead_guest_id) {
    const prevLeadId = gb.lead_guest_id;
    const lg = db.findGuestById(prevLeadId);
    const resolvedLead = db.resolveOrCreateGuest({
      id: prevLeadId,
      fullName: payload.leadGuest.fullName?.trim() || lg?.full_name || "Guest",
      mobile: payload.leadGuest.mobile?.trim() || lg?.mobile || "",
      email: payload.leadGuest.email !== undefined ? (payload.leadGuest.email || null) : lg?.email,
      address: payload.leadGuest.address !== undefined ? (payload.leadGuest.address || null) : (lg as any)?.address,
      excludeGroupBookingId: groupId,
      excludeReservationId: gb.reservation_id || undefined
    });
    if (resolvedLead.id !== prevLeadId) {
      gb.lead_guest_id = resolvedLead.id;
      if (gb.reservation_id) {
        const linkedRes = db.findReservationById(gb.reservation_id);
        if (linkedRes) linkedRes.guest_id = resolvedLead.id;
      }
    }
    for (const gg of (db.data.groupGuests || []).filter((g: any) => g.group_booking_id === groupId && g.is_lead)) {
      gg.guest_id = resolvedLead.id;
      gg.full_name = resolvedLead.full_name;
      gg.mobile = resolvedLead.mobile;
      if (resolvedLead.email !== undefined) gg.email = resolvedLead.email;
    }
    for (const gm of (db.data.groupMembers || []).filter(
      (m: any) => m.group_booking_id === groupId && (m.is_lead || m.guest_id === prevLeadId)
    )) {
      gm.guest_id = resolvedLead.id;
      gm.full_name = resolvedLead.full_name;
      gm.mobile = resolvedLead.mobile;
      if (resolvedLead.email !== undefined) gm.email = resolvedLead.email;
      gm.updated_at = new Date().toISOString();
    }
    for (const st of (db.data.stays as any[]).filter(s => s.group_booking_id === groupId && s.status === "active")) {
      const occ = (db.data.stayOccupants || []).find(
        o => o.stay_id === st.id && (o.guest_id === prevLeadId || o.role.toLowerCase() === "lead")
      );
      if (occ) {
        occ.guest_id = resolvedLead.id;
      }
    }
  }

  const holdsRooms = ["tentative", "confirmed", "partly_checked_in", "checked_in"].includes(gb.status);
  for (const rUpdate of payload.roomRates || []) {
    const rl = (db.data.groupRooms || []).find((r: any) => r.id === rUpdate.roomLineId && r.group_booking_id === groupId);
    if (!rl) continue;

    const targetRoomId = rUpdate.roomId || rl.room_id;
    const targetCheckInAt = rUpdate.checkInAt || rl.check_in_at || gb.check_in_at;
    const targetCheckOutAt = rUpdate.checkOutAt || rl.check_out_at || gb.check_out_at;
    const targetInDate = String(targetCheckInAt).slice(0, 10);
    const targetOutDate = String(targetCheckOutAt).slice(0, 10);
    const targetInTime = String(targetCheckInAt).includes("T") ? String(targetCheckInAt).slice(11, 16) : undefined;
    const targetOutTime = String(targetCheckOutAt).includes("T") ? String(targetCheckOutAt).slice(11, 16) : undefined;

    if (!targetInDate || !targetOutDate || targetOutDate < targetInDate || (targetOutDate === targetInDate && (!targetInTime || !targetOutTime || targetOutTime <= targetInTime))) {
      throw new Error(`Invalid check-in/check-out date for Room ${rl.room_number}. Check-out must be after check-in.`);
    }

    const roomChanged = targetRoomId !== rl.room_id;
    const lineDatesChanged = targetCheckInAt !== rl.check_in_at || targetCheckOutAt !== rl.check_out_at;

    if (roomChanged || lineDatesChanged) {
      const targetRoom = db.findRoomById(targetRoomId);
      if (!targetRoom) {
        throw new Error(`Target room '${targetRoomId}' not found.`);
      }
      const duplicateInGroup = (db.data.groupRooms || []).some((other: any) => {
        if (other.group_booking_id !== groupId || other.id === rl.id || ["cancelled", "checked_out"].includes(other.status)) {
          return false;
        }
        if (other.room_id !== targetRoom.id) return false;
        const oIn = String(other.check_in_at || gb.check_in_at).slice(0, 10);
        const oOut = String(other.check_out_at || gb.check_out_at).slice(0, 10);
        return oIn < targetOutDate && oOut > targetInDate;
      });
      if (duplicateInGroup) {
        throw new Error(`Room ${targetRoom.room_number} is already assigned in this group for overlapping dates.`);
      }

      if (holdsRooms && !datesChanged) {
        const isFree = db.isRoomAvailableForStay(targetRoom.id, targetInDate, targetOutDate, gb.reservation_id || null, null, {
          checkInTime: targetInTime,
          checkOutTime: targetOutTime,
          excludeGroupBookingId: groupId
        });
        if (!isFree || (!gb.reservation_id && targetRoom.status === "occupied")) {
          throw new Error(`Room ${targetRoom.room_number} is not available for ${targetInDate} to ${targetOutDate}.`);
        }
      }

      if (roomChanged) {
        const oldRoomId = rl.room_id;
        const oldRoomNumber = rl.room_number;
        const oldRoom = db.findRoomById(oldRoomId);
        const newRt = db.findRoomTypeById(targetRoom.room_type_id);

        rl.room_id = targetRoom.id;
        rl.room_number = targetRoom.room_number;
        rl.room_type_id = targetRoom.room_type_id;
        if (!rl.is_driver_room) {
          rl.room_type_name = newRt?.name || rl.room_type_name;
        }

        if (rl.stay_id) {
          const stay = db.data.stays.find((s: any) => s.id === rl.stay_id);
          if (stay) {
            stay.room_id = targetRoom.id;
            stay.room_number = targetRoom.room_number;
            if (stay.status === "active") {
              if (oldRoom) oldRoom.status = "dirty";
              targetRoom.status = "occupied";
            }
          }
        }

        for (const gg of (db.data.groupGuests || []).filter(
          (g: any) =>
            g.group_booking_id === groupId &&
            (g.group_room_id === rl.id || g.room_id === oldRoomId || g.room_number === oldRoomNumber)
        )) {
          gg.room_id = targetRoom.id;
          gg.room_number = targetRoom.room_number;
        }

        for (const gm of (db.data.groupMembers || []).filter(
          (m: any) => m.group_booking_id === groupId && m.assigned_room_id === oldRoomId
        )) {
          gm.assigned_room_id = targetRoom.id;
          gm.assigned_room_number = targetRoom.room_number;
        }

        appendStatusHistory(
          groupId,
          gb.status,
          gb.status,
          staffUserId,
          `Changed room ${oldRoomNumber} → ${targetRoom.room_number}`
        );
      }

      if (lineDatesChanged) {
        rl.check_in_at = targetCheckInAt;
        rl.check_out_at = targetCheckOutAt;
        rl.nights = getNightsBetween(targetCheckInAt, targetCheckOutAt);
      }
    }

    if (rUpdate.appliedRatePaise !== undefined) {
      rl.applied_rate_paise = Math.max(0, Math.round(rUpdate.appliedRatePaise));
    }
    if (rUpdate.adultsCount !== undefined) rl.adults_count = Math.max(1, Math.round(rUpdate.adultsCount));
    if (rUpdate.childrenCount !== undefined) rl.children_count = Math.max(0, Math.round(rUpdate.childrenCount));
    if (rUpdate.extraBed !== undefined) rl.extra_bed = Boolean(rUpdate.extraBed);
    if (rUpdate.extraBedChargePaise !== undefined) {
      rl.extra_bed_charge_paise = Math.max(0, Math.round(rUpdate.extraBedChargePaise));
    }
    if (rUpdate.isDriverRoom !== undefined) {
      rl.is_driver_room = Boolean(rUpdate.isDriverRoom);
      rl.tax_category = rl.is_driver_room ? "driver_room" : "room_accommodation";
      if (rl.is_driver_room) {
        rl.room_type_name = "Driver Room";
      } else {
        const curRoom = db.findRoomById(rl.room_id);
        const curRt = curRoom ? db.findRoomTypeById(curRoom.room_type_id) : undefined;
        if (curRt?.name) rl.room_type_name = curRt.name;
      }
    }
    if (rUpdate.roomNote !== undefined) rl.room_note = rUpdate.roomNote || null;

    if (rl.reservation_room_id) {
      const rr = db.data.reservationRooms.find((x: any) => x.id === rl.reservation_room_id);
      if (rr) {
        rr.room_id = rl.room_id;
        rr.check_in_date = String(rl.check_in_at).slice(0, 10);
        rr.check_out_date = String(rl.check_out_at).slice(0, 10);
        rr.rate_per_night_paise = rl.applied_rate_paise;
        rr.gst_rate_percent = db.getEffectiveTaxRate(rl.tax_category as any, rl.applied_rate_paise);
      }
    }
    if (rl.stay_id) {
      const stay = db.data.stays.find((s: any) => s.id === rl.stay_id) as any;
      if (stay && stay.status === "active") {
        stay.check_in_date = String(rl.check_in_at).slice(0, 10);
        stay.check_out_date = String(rl.check_out_at).slice(0, 10);
        stay.expected_check_in_at = rl.check_in_at;
        stay.expected_check_out_at = rl.check_out_at;
        stay.nights = rl.nights;
        stay.rent_per_night_paise = rl.applied_rate_paise;
        stay.rate_paise = rl.applied_rate_paise;
        stay.bed_charge_paise = rl.extra_bed ? rl.extra_bed_charge_paise : 0;
        if (rUpdate.roomNote !== undefined) {
          stay.remarks = rl.room_note;
          stay.notes = rl.room_note;
        }
        stay.updated_at = new Date().toISOString();
      }
    }
  }

  // Re-sync group date span & balance schedule after room line updates
  const activeLinesAfter = (db.data.groupRooms || []).filter((r: any) => r.group_booking_id === groupId && r.status !== "cancelled");
  if (activeLinesAfter.length > 0 && !datesChanged && (payload.roomRates || []).some(r => r.checkInAt || r.checkOutAt)) {
    const sortedIn = [...activeLinesAfter].sort((a, b) => String(a.check_in_at).localeCompare(String(b.check_in_at)));
    const sortedOut = [...activeLinesAfter].sort((a, b) => String(b.check_out_at).localeCompare(String(a.check_out_at)));
    gb.check_in_at = sortedIn[0].check_in_at;
    gb.check_out_at = sortedOut[0].check_out_at;
    const uniqueSpans = new Set(activeLinesAfter.map(r => `${String(r.check_in_at).slice(0, 10)}|${String(r.check_out_at).slice(0, 10)}`));
    gb.same_dates_for_all = uniqueSpans.size <= 1;
  }
  const updatedCompany = gb.company_id ? (db.data.companies || []).find((c: any) => c.id === gb.company_id) : undefined;
  const updatedSummary = computeSummaryForGroupRecord(gb, activeLinesAfter, updatedCompany);
  const pendingBalanceItem = (db.data.groupPaymentSchedule || []).find(
    (p: any) => p.group_booking_id === groupId && p.label === "Balance at Check-out" && p.status !== "paid"
  );
  if (pendingBalanceItem) {
    pendingBalanceItem.due_amount_paise = updatedSummary.balanceDuePaise;
    pendingBalanceItem.due_date = String(gb.check_out_at || "").slice(0, 10);
  }

  gb.updated_at = new Date().toISOString();
  appendStatusHistory(groupId, gb.status, gb.status, staffUserId, "Updated group booking information");
  db.save();
  logAudit({ userId: staffUserId, action: "group_booking:updated", entityType: "group_booking", entityId: groupId, reason: "Updated group booking details" });
  return getGroupBookingDetail(groupId);
}

export function cancelGroupBooking(groupId: string, reason: string, staffUserId?: string) {
  ensureGroupCollections();
  if (!reason || !reason.trim()) throw new Error("Cancellation reason is required.");
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (["checked_in", "partly_checked_in", "checked_out"].includes(gb.status)) {
    throw new Error("Cannot cancel a group that is already checked in or checked out.");
  }
  if (gb.status === "cancelled") {
    throw new Error("Group booking is already cancelled.");
  }

  const now = new Date().toISOString();
  const prev = gb.status;
  const trimmedReason = reason.trim();
  gb.status = "cancelled";
  gb.cancel_reason = trimmedReason;
  gb.cancelled_at = now;
  gb.cancelled_by_user_id = staffUserId || null;
  gb.updated_at = now;

  const rooms = (db.data.groupRooms || []).filter(r => r.group_booking_id === groupId);
  for (const r of rooms) {
    r.status = "cancelled";
    if (r.reservation_room_id) {
      const rr = db.data.reservationRooms.find(x => x.id === r.reservation_room_id);
      if (rr) rr.status = "cancelled";
    }
  }
  if (gb.reservation_id) {
    const res = db.findReservationById(gb.reservation_id) as any;
    if (res) {
      res.status = "cancelled";
      res.cancel_reason = trimmedReason;
      res.updated_at = now;
    }
    for (const rr of db.data.reservationRooms.filter(x => x.reservation_id === gb.reservation_id)) {
      rr.status = "cancelled";
    }
  }
  for (const m of (db.data.groupMeals || []) as any[]) {
    if (m.group_booking_id === groupId && !["served", "cancelled"].includes(m.status)) {
      m.status = "cancelled";
      m.cancel_reason = trimmedReason;
    }
  }
  for (const s of (db.data.groupServices || []) as any[]) {
    if (s.group_booking_id === groupId && !["done", "cancelled"].includes(s.status)) {
      s.status = "cancelled";
    }
  }

  appendStatusHistory(groupId, prev, "cancelled", staffUserId, trimmedReason);
  db.save();
  logAudit({ userId: staffUserId, action: "group_booking:cancelled", entityType: "group_booking", entityId: groupId, reason: trimmedReason });
  return getGroupBookingDetail(groupId);
}

export function deleteGroupBooking(groupId: string, staffUserId?: string, reason?: string) {
  ensureGroupCollections();
  const idx = db.data.groupBookings.findIndex(g => g.id === groupId);
  if (idx === -1) throw new Error("Group booking not found.");
  const gb = db.data.groupBookings[idx] as any;

  if (["checked_in", "partly_checked_in"].includes(gb.status)) {
    throw new Error("Cannot delete a group booking while rooms are checked in. Please check out first.");
  }
  const hasActiveStay = (db.data.stays || []).some(
    s => s.group_booking_id === groupId && s.status === "active"
  );
  if (hasActiveStay) {
    throw new Error("Cannot delete a group booking with active stays.");
  }
  const hasInvoice = (db.data.invoices || []).some(i => (i as any).group_booking_id === groupId);
  if (gb.status === "checked_out" || hasInvoice) {
    throw new Error("Cannot delete a checked-out group booking with an issued invoice.");
  }

  const groupCode = gb.group_code || null;
  const linkedResId = gb.reservation_id || null;
  const removedAdvancePaise = Math.max(0, Number(gb.advance_paid_paise || 0));

  db.data.groupBookings.splice(idx, 1);

  const removedRoomIds = new Set(
    (db.data.groupRooms || []).filter(r => r.group_booking_id === groupId).map(r => r.id)
  );
  const removedResRoomIds = new Set(
    (db.data.groupRooms || [])
      .filter(r => r.group_booking_id === groupId && r.reservation_room_id)
      .map(r => r.reservation_room_id!)
  );
  db.data.groupRooms = (db.data.groupRooms || []).filter(r => r.group_booking_id !== groupId);
  db.data.groupGuests = (db.data.groupGuests || []).filter(gg => gg.group_booking_id !== groupId);

  const removedMemberIds = new Set(
    (db.data.groupMembers || []).filter(m => m.group_booking_id === groupId).map(m => m.id)
  );
  db.data.groupMembers = (db.data.groupMembers || []).filter(m => m.group_booking_id !== groupId);
  db.data.memberDocuments = (db.data.memberDocuments || []).filter(
    (d: any) => !removedMemberIds.has(d.member_id) && d.group_booking_id !== groupId
  );
  db.data.memberUploadLinks = (db.data.memberUploadLinks || []).filter(
    (l: any) => l.group_booking_id !== groupId
  );

  db.data.groupPaymentSchedule = (db.data.groupPaymentSchedule || []).filter(p => p.group_booking_id !== groupId);
  db.data.groupFolioRules = (db.data.groupFolioRules || []).filter(fr => fr.group_booking_id !== groupId);
  db.data.groupStatusHistory = (db.data.groupStatusHistory || []).filter(h => h.group_booking_id !== groupId);
  db.data.groupDocuments = (db.data.groupDocuments || []).filter(d => d.group_booking_id !== groupId);

  const removedMealIds = new Set(
    (db.data.groupMeals || []).filter((m: any) => m.group_booking_id === groupId).map((m: any) => m.id)
  );
  db.data.groupMeals = (db.data.groupMeals || []).filter((m: any) => m.group_booking_id !== groupId);
  db.data.groupMealItems = (db.data.groupMealItems || []).filter((mi: any) => !removedMealIds.has(mi.group_meal_id));
  db.data.groupServices = (db.data.groupServices || []).filter((s: any) => s.group_booking_id !== groupId);
  db.data.groupTasks = (db.data.groupTasks || []).filter((t: any) => t.group_booking_id !== groupId);

  if (linkedResId) {
    db.data.reservations = db.data.reservations.filter(r => r.id !== linkedResId);
  }
  db.data.reservationRooms = (db.data.reservationRooms || []).filter(
    rr => (!linkedResId || rr.reservation_id !== linkedResId) && !removedResRoomIds.has(rr.id) && !removedRoomIds.has(rr.id)
  );

  const beforePayCount = (db.data.externalPayments || []).length;
  db.data.externalPayments = (db.data.externalPayments || []).filter((p: any) => {
    if (p.group_booking_id === groupId) return false;
    if (linkedResId && p.reservation_id === linkedResId) return false;
    if (groupCode && p.booking_reference === groupCode) return false;
    return true;
  });
  const removedPaymentsCount = beforePayCount - (db.data.externalPayments || []).length;

  db.save();
  logAudit({
    userId: staffUserId,
    action: "group_booking:deleted",
    entityType: "group_booking",
    entityId: groupId,
    reason: reason?.trim() || `Deleted group booking ${groupCode || groupId} (Advance removed: ₹${(removedAdvancePaise / 100).toFixed(2)})`
  });

  return {
    success: true,
    deletedGroupId: groupId,
    groupCode,
    removedAdvancePaise,
    removedPaymentsCount
  };
}

export function addGroupRoom(
  groupId: string,
  roomInput: {
    roomId: string;
    isDriverRoom?: boolean;
    checkInAt?: string;
    checkOutAt?: string;
    adultsCount?: number;
    childrenCount?: number;
    appliedRatePaise?: number;
    extraBed?: boolean;
    extraBedChargePaise?: number;
    roomNote?: string;
  },
  staffUserId?: string
) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const room = db.findRoomById(roomInput.roomId);
  if (!room) throw new Error("Room not found.");

  const checkInAt = roomInput.checkInAt || gb.check_in_at;
  const checkOutAt = roomInput.checkOutAt || gb.check_out_at;
  const inDate = String(checkInAt).slice(0, 10);
  const outDate = String(checkOutAt).slice(0, 10);
  if (!inDate || !outDate || outDate <= inDate) {
    throw new Error("Check-out date must be after check-in date.");
  }

  const alreadyInGroup = (db.data.groupRooms || []).some((other: any) => {
    if (other.group_booking_id !== groupId || ["cancelled", "checked_out"].includes(other.status) || other.room_id !== room.id) {
      return false;
    }
    const oIn = String(other.check_in_at || gb.check_in_at).slice(0, 10);
    const oOut = String(other.check_out_at || gb.check_out_at).slice(0, 10);
    return oIn < outDate && oOut > inDate;
  });
  if (alreadyInGroup) {
    throw new Error(`Room ${room.room_number} is already added to this group for overlapping dates.`);
  }

  const checkInTime = String(checkInAt).includes("T") ? String(checkInAt).slice(11, 16) : undefined;
  const checkOutTime = String(checkOutAt).includes("T") ? String(checkOutAt).slice(11, 16) : undefined;
  const holdsRooms = ["tentative", "confirmed", "partly_checked_in", "checked_in"].includes(gb.status);
  if (holdsRooms && !db.isRoomAvailableForStay(room.id, inDate, outDate, null, null, { checkInTime, checkOutTime })) {
    throw new Error(`Room ${room.room_number} is not available for ${inDate} to ${outDate}.`);
  }

  const rt = db.findRoomTypeById(room.room_type_id);
  const stdRate = roomInput.isDriverRoom ? 70000 : rt?.base_rate_paise || 250000;
  const now = new Date().toISOString();
  let rrId: string | null = null;
  if (holdsRooms && gb.reservation_id) {
    rrId = "rr_" + crypto.randomUUID();
    db.data.reservationRooms.push({
      id: rrId,
      reservation_id: gb.reservation_id,
      room_id: room.id,
      check_in_date: inDate,
      check_out_date: outDate,
      rate_per_night_paise: roomInput.appliedRatePaise ?? stdRate,
      gst_rate_percent: db.getEffectiveTaxRate(roomInput.isDriverRoom ? "driver_room" : "room_accommodation", roomInput.appliedRatePaise ?? stdRate),
      status: gb.status === "tentative" ? "held" : "confirmed",
      created_at: now
    } as any);
  }

  const line: GroupRoomLineDTO = {
    id: "grl_" + crypto.randomUUID(),
    group_booking_id: groupId,
    reservation_room_id: rrId,
    stay_id: null,
    room_id: room.id,
    room_number: room.room_number,
    room_type_id: room.room_type_id,
    room_type_name: roomInput.isDriverRoom ? "Driver Room" : rt?.name || "Room",
    is_driver_room: Boolean(roomInput.isDriverRoom),
    check_in_at: checkInAt,
    check_out_at: checkOutAt,
    nights: getNightsBetween(checkInAt, checkOutAt),
    adults_count: Math.max(1, Math.round(roomInput.adultsCount ?? 2)),
    children_count: Math.max(0, Math.round(roomInput.childrenCount ?? 0)),
    extra_bed: Boolean(roomInput.extraBed),
    extra_bed_charge_paise: roomInput.extraBed ? Math.max(0, Math.round(roomInput.extraBedChargePaise ?? 50000)) : 0,
    meal_plan: "none",
    meal_plan_charge_paise: 0,
    standard_rate_paise: stdRate,
    applied_rate_paise: roomInput.appliedRatePaise ?? stdRate,
    discount_paise: 0,
    tax_category: roomInput.isDriverRoom ? "driver_room" : "room_accommodation",
    room_note: roomInput.roomNote || null,
    status: gb.status === "quotation" ? "pending" : gb.status === "tentative" ? "held" : "confirmed"
  };
  db.data.groupRooms!.push(line);

  const activeLines = (db.data.groupRooms || []).filter((r: any) => r.group_booking_id === groupId && r.status !== "cancelled");
  const uniqueSpans = new Set(activeLines.map(r => `${String(r.check_in_at).slice(0, 10)}|${String(r.check_out_at).slice(0, 10)}`));
  gb.same_dates_for_all = uniqueSpans.size <= 1;
  if (inDate < String(gb.check_in_at || "").slice(0, 10)) gb.check_in_at = checkInAt;
  if (outDate > String(gb.check_out_at || "").slice(0, 10)) gb.check_out_at = checkOutAt;

  appendStatusHistory(groupId, gb.status, gb.status, staffUserId, `Added room ${room.room_number} to group`);
  db.save();
  return getGroupBookingDetail(groupId);
}

export function removeGroupRoom(groupId: string, roomLineId: string, reason: string, staffUserId?: string) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const roomLine = (db.data.groupRooms || []).find(r => r.id === roomLineId && r.group_booking_id === groupId);
  if (!roomLine) throw new Error("Group room line not found.");
  if (roomLine.status === "checked_in") throw new Error("Cannot remove a room that is already checked in.");

  roomLine.status = "cancelled";
  if (roomLine.reservation_room_id) {
    const rr = db.data.reservationRooms.find(x => x.id === roomLine.reservation_room_id);
    if (rr) rr.status = "cancelled";
  }

  // Apply cancellation policy fee if group was confirmed
  let cancellationFeePaise = 0;
  if (gb.status === "confirmed" || gb.status === "partly_checked_in") {
    const policy = gb.cancellation_policy_snapshot_json || { freeCancellationDaysBefore: 7, cancellationFeePercent: 25 };
    const daysUntilCheckIn = Math.ceil(
      (new Date(roomLine.check_in_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );
    if (daysUntilCheckIn < policy.freeCancellationDaysBefore) {
      const roomValue = roomLine.applied_rate_paise * (roomLine.nights || 1);
      cancellationFeePaise = Math.round((roomValue * policy.cancellationFeePercent) / 100);
      if (cancellationFeePaise > 0) {
        gb.extras_json = [
          ...(gb.extras_json || []),
          {
            description: `Cancellation Fee — Room ${roomLine.room_number}`,
            categoryId: "extra_services",
            unitPricePaise: cancellationFeePaise,
            quantity: 1
          }
        ];
      }
    }
  }

  appendStatusHistory(
    groupId,
    gb.status,
    gb.status,
    staffUserId,
    `Removed room ${roomLine.room_number}: ${reason} (Fee: ₹${(cancellationFeePaise / 100).toFixed(2)})`
  );
  db.save();
  return getGroupBookingDetail(groupId);
}

// ========================= ROOMING LIST & PUBLIC TOKEN =========================

export function createRoomingListToken(groupId: string, staffUserId?: string) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const rawToken = crypto.randomBytes(32).toString("hex"); // long cryptographically random token, never IP-based
  gb.rooming_list_token_hash = crypto.createHash("sha256").update(rawToken).digest("hex");
  gb.rooming_list_token_expires_at = gb.check_out_at;
  db.save();
  logAudit({
    userId: staffUserId,
    action: "group_booking:rooming_link_created",
    entityType: "group_booking",
    entityId: groupId,
    reason: "Generated pre-arrival rooming list link"
  });
  return {
    token: rawToken,
    expiresAt: gb.rooming_list_token_expires_at,
    urlPath: `/group-rooming/${rawToken}`
  };
}

export function getPublicRoomingListByToken(rawToken: string) {
  ensureGroupCollections();
  const hash = crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
  const gb = db.data.groupBookings.find(g => (g as any).rooming_list_token_hash === hash) as any;
  if (!gb) throw new Error("Invalid or revoked rooming list link.");
  if (gb.rooming_list_token_expires_at && new Date(gb.rooming_list_token_expires_at).getTime() < Date.now()) {
    throw new Error("Rooming list link has expired.");
  }
  const rooms = (db.data.groupRooms || []).filter(r => r.group_booking_id === gb.id && r.status !== "cancelled");
  const guests = (db.data.groupGuests || [])
    .filter(gg => gg.group_booking_id === gb.id)
    .map(gg => ({
      id: gg.id,
      group_room_id: gg.group_room_id,
      full_name: gg.full_name,
      age: gg.age,
      guest_category: gg.guest_category,
      relation: gg.relation,
      is_lead: gg.is_lead,
      id_type: gg.id_type,
      id_number_masked: gg.id_number_masked,
      id_verification_status: gg.id_verification_status
    }));
  return {
    groupCode: gb.group_code,
    groupName: gb.group_name,
    checkInAt: gb.check_in_at,
    checkOutAt: gb.check_out_at,
    rooms: rooms.map(r => ({ id: r.id, roomNumber: r.room_number, roomTypeName: r.room_type_name })),
    guests
  };
}

export function submitPublicRoomingListByToken(
  rawToken: string,
  guestsInput: Array<{
    groupRoomId?: string;
    fullName: string;
    age?: number;
    dob?: string;
    guestCategory: "adult" | "child" | "infant";
    relation?: string;
    idType?: string;
    idNumber?: string;
  }>
) {
  ensureGroupCollections();
  const hash = crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
  const gb = db.data.groupBookings.find(g => (g as any).rooming_list_token_hash === hash) as any;
  if (!gb) throw new Error("Invalid or revoked rooming list link.");
  if (gb.rooming_list_token_expires_at && new Date(gb.rooming_list_token_expires_at).getTime() < Date.now()) {
    throw new Error("Rooming list link has expired.");
  }

  for (const g of guestsInput) {
    if (!g.fullName || !g.fullName.trim()) continue;
    db.data.groupGuests!.push({
      id: "gg_" + crypto.randomUUID(),
      group_booking_id: gb.id,
      group_room_id: g.groupRoomId || null,
      full_name: g.fullName.trim(),
      age: g.age ?? null,
      dob: g.dob || null,
      guest_category: g.guestCategory || "adult",
      relation: g.relation || null,
      is_lead: false,
      is_foreign_national: false,
      id_type: g.idType || null,
      id_number_masked: maskIdNumber(g.idNumber),
      id_number_encrypted: encryptSensitiveField(g.idNumber),
      id_verification_status: g.idNumber ? "verified" : "pending",
      consent_captured_at: new Date().toISOString()
    });
  }
  db.save();
  return getPublicRoomingListByToken(rawToken);
}

export function upsertGroupGuest(
  groupId: string,
  guestInput: Partial<GroupGuestDTO> & { idNumber?: string; passportNumber?: string; visaNumber?: string },
  staffUserId?: string
) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (!guestInput.full_name || !guestInput.full_name.trim()) throw new Error("Guest full name is required.");
  const existingForPolicy = guestInput.id
    ? (db.data.groupGuests || []).find(g => g.id === guestInput.id && g.group_booking_id === groupId)
    : undefined;
  const incomingNewId = Boolean(guestInput.idNumber && guestInput.idNumber.trim());
  const existingWasAadhaar = Boolean(existingForPolicy?.id_type && /aadhaa?r|uidai/i.test(existingForPolicy.id_type));
  const settingAadhaarType = Boolean(guestInput.id_type && /aadhaa?r|uidai/i.test(guestInput.id_type));
  if (incomingNewId && (settingAadhaarType || (!guestInput.id_type || /id document|aadhaa?r|uidai/i.test(guestInput.id_type))) && /^\d{12}$/.test(guestInput.idNumber!.replace(/[\s-]/g, "").trim())) {
    throw new Error("Aadhaar card is not accepted per hotel ID policy. Please use Passport, Driving License, or Voter ID.");
  }
  if ((incomingNewId || !existingWasAadhaar) && settingAadhaarType) {
    throw new Error("Aadhaar card is not accepted per hotel ID policy. Please use Passport, Driving License, or Voter ID.");
  }
  if (guestInput.is_lead && guestInput.age !== undefined && guestInput.age !== null && guestInput.age < 18) {
    throw new Error("A minor (< 18) cannot be Lead Guest.");
  }

  const targetRoomLine = guestInput.group_room_id
    ? (db.data.groupRooms || []).find(r => r.id === guestInput.group_room_id && r.group_booking_id === groupId && r.status !== "cancelled")
    : undefined;

  if (guestInput.id) {
    const existing = (db.data.groupGuests || []).find(g => g.id === guestInput.id && g.group_booking_id === groupId);
    if (!existing) throw new Error("Guest entry not found.");
    const prevGroupRoomId = existing.group_room_id;
    const prevNameLower = String(existing.full_name || "").trim().toLowerCase();
    Object.assign(existing, {
      ...guestInput,
      room_id: targetRoomLine ? targetRoomLine.room_id : (guestInput.group_room_id === null ? null : existing.room_id ?? null),
      room_number: targetRoomLine ? targetRoomLine.room_number : (guestInput.group_room_id === null ? null : existing.room_number ?? null),
      id_number_masked: guestInput.idNumber ? maskIdNumber(guestInput.idNumber) : existing.id_number_masked,
      id_number_encrypted: guestInput.idNumber ? encryptSensitiveField(guestInput.idNumber) : existing.id_number_encrypted,
      passport_encrypted: guestInput.passportNumber ? encryptSensitiveField(guestInput.passportNumber) : existing.passport_encrypted,
      visa_encrypted: guestInput.visaNumber ? encryptSensitiveField(guestInput.visaNumber) : existing.visa_encrypted,
      id_verification_status: guestInput.idNumber ? "verified" : (guestInput.id_verification_status || existing.id_verification_status)
    });

    if (existing.guest_id) {
      const resolved = db.resolveOrCreateGuest({
        id: existing.guest_id,
        fullName: existing.full_name,
        mobile: existing.mobile || "",
        email: existing.email !== undefined ? existing.email : undefined,
        age: existing.age ?? null,
        dob: existing.dob || null,
        idType: existing.id_type || null,
        idNumberMasked: existing.id_number_masked || null,
        idNumberEncrypted: existing.id_number_encrypted || null,
        excludeGroupBookingId: groupId,
        excludeReservationId: gb.reservation_id || undefined
      });
      if (resolved.id !== existing.guest_id) {
        const oldGuestId = existing.guest_id;
        existing.guest_id = resolved.id;
        for (const st of (db.data.stays as any[]).filter(s => s.group_booking_id === groupId && s.status === "active")) {
          const occ = (db.data.stayOccupants || []).find(o => o.stay_id === st.id && o.guest_id === oldGuestId);
          if (occ) occ.guest_id = resolved.id;
        }
      }
      if (existing.is_lead) {
        gb.lead_guest_id = resolved.id;
        if (gb.reservation_id) {
          const linkedRes = db.findReservationById(gb.reservation_id);
          if (linkedRes) linkedRes.guest_id = resolved.id;
        }
      }
    }

    for (const gm of (db.data.groupMembers || []) as any[]) {
      if (gm.group_booking_id !== groupId) continue;
      const matchesMember =
        (existing.guest_id && gm.guest_id === existing.guest_id) ||
        (gm.group_room_id === prevGroupRoomId &&
          String(gm.full_name || "").trim().toLowerCase() === prevNameLower);
      if (matchesMember) {
        gm.full_name = existing.full_name;
        gm.mobile = existing.mobile || null;
        gm.email = existing.email || null;
        gm.age = existing.age ?? null;
        gm.dob = existing.dob || null;
        gm.id_type = existing.id_type || null;
        if (existing.id_number_masked) gm.id_number_masked = existing.id_number_masked;
        if (existing.id_number_encrypted) gm.id_number_encrypted = existing.id_number_encrypted;
        if (existing.id_verification_status === "verified") gm.id_status = "verified";
        gm.updated_at = new Date().toISOString();
      }
    }
  } else {
    let createdGuestId: string | null = null;
    if (targetRoomLine?.stay_id) {
      const resolvedNew = db.resolveOrCreateGuest({
        fullName: guestInput.full_name.trim(),
        mobile: guestInput.mobile || "",
        email: guestInput.email || null,
        age: guestInput.age ?? null,
        dob: guestInput.dob || null,
        nationality: guestInput.is_foreign_national ? "Foreign" : "Indian",
        idType: guestInput.id_type || null,
        idNumberMasked: maskIdNumber(guestInput.idNumber),
        idNumberEncrypted: encryptSensitiveField(guestInput.idNumber),
        excludeGroupBookingId: groupId
      });
      createdGuestId = resolvedNew.id;
    }

    db.data.groupGuests!.push({
      id: "gg_" + crypto.randomUUID(),
      group_booking_id: groupId,
      group_room_id: guestInput.group_room_id || null,
      room_id: targetRoomLine?.room_id || null,
      room_number: targetRoomLine?.room_number || null,
      guest_id: createdGuestId,
      full_name: guestInput.full_name.trim(),
      mobile: guestInput.mobile || null,
      email: guestInput.email || null,
      age: guestInput.age ?? null,
      dob: guestInput.dob || null,
      guest_category: guestInput.guest_category || "adult",
      relation: guestInput.relation || null,
      is_lead: Boolean(guestInput.is_lead),
      linked_adult_group_guest_id: guestInput.linked_adult_group_guest_id || null,
      is_foreign_national: Boolean(guestInput.is_foreign_national),
      passport_encrypted: encryptSensitiveField(guestInput.passportNumber),
      visa_encrypted: encryptSensitiveField(guestInput.visaNumber),
      id_type: guestInput.id_type || null,
      id_number_masked: maskIdNumber(guestInput.idNumber),
      id_number_encrypted: encryptSensitiveField(guestInput.idNumber),
      id_verification_status: guestInput.idNumber ? "verified" : (guestInput.id_verification_status || "pending"),
      consent_captured_at: new Date().toISOString()
    });

    if (targetRoomLine?.stay_id && createdGuestId) {
      if (!db.data.stayOccupants.some(o => o.stay_id === targetRoomLine.stay_id && o.guest_id === createdGuestId)) {
        db.data.stayOccupants.push({
          id: "occ_" + crypto.randomUUID(),
          stay_id: targetRoomLine.stay_id,
          guest_id: createdGuestId,
          role: guestInput.is_lead ? "Lead" : "Guest",
          dob: guestInput.dob || null,
          is_under_18:
            guestInput.guest_category === "child" ||
            (guestInput.age !== null && guestInput.age !== undefined && Number(guestInput.age) < 18)
        } as any);
      }
    }
  }
  db.save();
  logAudit({ userId: staffUserId, action: "group_guest:upserted", entityType: "group_booking", entityId: groupId, reason: `Updated rooming list guest ${guestInput.full_name}` });
  return getGroupBookingDetail(groupId);
}

export function removeGroupGuest(groupId: string, guestId: string, staffUserId?: string) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const existing = (db.data.groupGuests || []).find(g => g.id === guestId && g.group_booking_id === groupId);
  if (!existing) throw new Error("Guest entry not found.");
  if (existing.is_lead) {
    throw new Error("Cannot remove the Lead Guest from a group booking.");
  }
  if (["checked_in", "partly_checked_in"].includes(gb.status) && existing.group_room_id) {
    const remainingInRoom = (db.data.groupGuests || []).filter(
      g => g.group_booking_id === groupId && g.group_room_id === existing.group_room_id && g.id !== guestId
    );
    const hasMinor = remainingInRoom.some(
      g => g.guest_category === "child" || (g.age !== null && g.age !== undefined && Number(g.age) < 18)
    );
    const hasAdult = remainingInRoom.some(
      g => g.guest_category !== "child" && (g.age === null || g.age === undefined || Number(g.age) >= 18)
    );
    if (hasMinor && !hasAdult) {
      throw new Error("Cannot remove the last adult from a checked-in room that contains a minor.");
    }
  }
  const idx = (db.data.groupGuests || []).findIndex(g => g.id === guestId && g.group_booking_id === groupId);
  const [removed] = db.data.groupGuests!.splice(idx, 1);
  if (removed?.guest_id) {
    const roomLine = removed.group_room_id
      ? (db.data.groupRooms || []).find((r: any) => r.id === removed.group_room_id)
      : undefined;
    if (roomLine?.stay_id) {
      db.data.stayOccupants = (db.data.stayOccupants || []).filter(
        o => !(o.stay_id === roomLine.stay_id && o.guest_id === removed.guest_id)
      );
    }
  }
  db.save();
  logAudit({ userId: staffUserId, action: "group_guest:removed", entityType: "group_booking", entityId: groupId, reason: `Removed guest ${removed.full_name}` });
  return getGroupBookingDetail(groupId);
}

// ========================= GROUP CHECK-IN =========================

export function checkInGroup(
  groupId: string,
  options: {
    roomLineIds?: string[]; // omit for full group check-in; subset for partial arrival
    skipIdReason?: string;
    skipIdDeadlineAt?: string;
    minorOverrideReason?: string;
    minorGuardianContact?: string;
  },
  staffUserId?: string
) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (!["confirmed", "partly_checked_in", "tentative"].includes(gb.status)) {
    throw new Error(`Cannot check in a group in '${gb.status}' status.`);
  }

  const allRooms = (db.data.groupRooms || []).filter(r => r.group_booking_id === groupId && r.status !== "cancelled");
  const targetRooms = options.roomLineIds?.length
    ? allRooms.filter(r => options.roomLineIds!.includes(r.id) && r.status !== "checked_in")
    : allRooms.filter(r => r.status !== "checked_in");

  if (targetRooms.length === 0) {
    throw new Error("No pending rooms selected for check-in.");
  }

  const guests = (db.data.groupGuests || []).filter(gg => gg.group_booking_id === groupId);

  // Under-18 minor-only room guard
  for (const roomLine of targetRooms) {
    const roomGuests = guests.filter(gg => gg.group_room_id === roomLine.id);
    if (roomGuests.length > 0) {
      const hasAdult = roomGuests.some(gg => gg.guest_category === "adult" && (gg.age === null || gg.age === undefined || gg.age >= 18));
      if (!hasAdult && (!options.minorOverrideReason || !options.minorGuardianContact)) {
        throw new Error(
          `Room ${roomLine.room_number} contains only minors (< 18). Manager override reason and guardian contact are required.`
        );
      }
    }
  }

  // Room availability & maintenance guard before mutating state
  for (const roomLine of targetRooms) {
    const room = db.findRoomById(roomLine.room_id);
    if (!room) {
      throw new Error(`Room ${roomLine.room_number} not found.`);
    }
    if (["maintenance", "out_of_order"].includes(String(room.status))) {
      throw new Error(`Room ${room.room_number} is currently under ${room.status} and cannot be checked in.`);
    }
    if (room.status === "occupied") {
      const targetIn = roomLine.check_in_at.slice(0, 10);
      const activeStay = (db.data.stays || []).find(
        (s: any) =>
          s.room_id === room.id &&
          s.status === "active" &&
          s.group_booking_id !== groupId &&
          s.check_in_date <= targetIn &&
          s.check_out_date > targetIn
      );
      if (activeStay) {
        throw new Error(`Room ${room.room_number} is currently occupied by another active stay.`);
      }
    }
  }

  const now = new Date().toISOString();
  if (!db.data.stayOccupants) db.data.stayOccupants = [];

  for (const roomLine of targetRooms) {
    const room = db.findRoomById(roomLine.room_id)!;
    const stayId = "sty_" + crypto.randomUUID();

    const roomGuests = guests.filter(gg => gg.group_room_id === roomLine.id);
    const effectiveGuests = roomGuests.length > 0 ? roomGuests : guests.filter(gg => gg.is_lead);
    const primaryGuestId = effectiveGuests[0]?.guest_id || gb.lead_guest_id || null;

    // Mark active stay linked to group & primary guest
    db.data.stays.push({
      id: stayId,
      group_booking_id: groupId,
      reservation_id: gb.reservation_id || null,
      guest_id: primaryGuestId,
      room_id: room.id,
      room_number: room.room_number,
      stay_type: "overnight",
      billing_unit: "night",
      check_in_date: roomLine.check_in_at.slice(0, 10),
      check_out_date: roomLine.check_out_at.slice(0, 10),
      expected_check_in_at: roomLine.check_in_at,
      expected_check_out_at: roomLine.check_out_at,
      rent_per_night_paise: roomLine.applied_rate_paise,
      rate_paise: roomLine.applied_rate_paise,
      gst_rate_mode: gb.gst_rate_mode || "auto",
      gst_override_percent: gb.gst_override_percent ?? null,
      bed_charge_paise: roomLine.extra_bed ? roomLine.extra_bed_charge_paise : 0,
      status: "active",
      created_at: now
    } as any);

    // Sync stayOccupants so police register & room folio lookups work uniformly
    const roomMembers = (db.data.groupMembers || []).filter(
      (m: any) =>
        m.group_booking_id === groupId &&
        (m.group_room_id === roomLine.id || m.room_id === room.id || String(m.room_number) === String(room.room_number))
    );
    for (const gg of effectiveGuests) {
      let gidToLink = gg.guest_id;
      if (!gidToLink && gg.id_number_encrypted) {
        // Ensure a rooming-list guest with an ID gets a linked guest record
        const createdOccGuest: any = {
          id: "gst_" + crypto.randomUUID(),
          full_name: gg.full_name,
          mobile: gg.mobile || "",
          dob: gg.dob || null,
          age: gg.age ?? null,
          nationality: gg.nationality || "Indian",
          id_type: gg.id_type || "ID Document",
          id_number_masked: gg.id_number_masked || null,
          id_number_encrypted: gg.id_number_encrypted,
          is_under_18: gg.guest_category === "child" || (gg.age !== null && gg.age !== undefined && Number(gg.age) < 18),
          visits_count: 1,
          created_at: now
        };
        db.insertGuest(createdOccGuest);
        gg.guest_id = createdOccGuest.id;
        gidToLink = createdOccGuest.id;
      }
      gidToLink = gidToLink || gb.lead_guest_id;
      if (gidToLink) {
        db.data.stayOccupants.push({
          id: "occ_" + crypto.randomUUID(),
          stay_id: stayId,
          guest_id: gidToLink,
          role: gg.is_lead ? "Lead" : "Guest",
          is_under_18: gg.guest_category === "child" || (gg.age !== null && gg.age !== undefined && Number(gg.age) < 18),
          created_at: now
        } as any);
      }
    }

    // Sync v2 groupMembers assigned to this room
    for (const m of roomMembers as any[]) {
      if (m.guest_id && !db.data.stayOccupants.some(o => o.stay_id === stayId && o.guest_id === m.guest_id)) {
        db.data.stayOccupants.push({
          id: "occ_" + crypto.randomUUID(),
          stay_id: stayId,
          guest_id: m.guest_id,
          role: m.is_lead ? "Lead" : "Guest",
          is_under_18: Boolean(m.is_under_18 || m.guest_category === "child"),
          created_at: now
        } as any);
      }
      if (m.arrival_status !== "checked_in") {
        m.arrival_status = "checked_in";
        m.checked_in_at = now;
      }
    }

    room.status = "occupied";
    roomLine.stay_id = stayId;
    roomLine.status = "checked_in";
    if (roomLine.reservation_room_id) {
      const rr = db.data.reservationRooms.find(x => x.id === roomLine.reservation_room_id);
      if (rr) rr.status = "checked_in";
    }

    // Link guests & handle unverified / Form C tasks
    for (const gg of effectiveGuests) {
      if (gg.id_verification_status === "pending" && options.skipIdReason) {
        gg.id_verification_status = "skipped_override";
        gg.id_skip_reason = options.skipIdReason;
        gg.id_skip_deadline_at = options.skipIdDeadlineAt || null;
      }
      if (gg.is_foreign_national && !gg.form_c_task_id) {
        const taskId = "cmp_task_" + crypto.randomUUID();
        db.data.complianceTasks.push({
          id: taskId,
          stay_id: stayId,
          guest_id: gg.guest_id || gb.lead_guest_id,
          task_type: "FORM_C",
          status: "pending",
          created_at: now
        } as any);
        gg.form_c_task_id = taskId;
      }
    }
  }

  const allCheckedIn = allRooms.every(r => r.status === "checked_in");
  const prevStatus = gb.status;
  gb.status = allCheckedIn ? "checked_in" : "partly_checked_in";
  gb.updated_at = now;

  if (gb.reservation_id) {
    const linkedRes = db.data.reservations.find(r => r.id === gb.reservation_id);
    if (linkedRes && linkedRes.status !== "cancelled") {
      if (allCheckedIn) {
        linkedRes.status = "checked_in";
      }
      linkedRes.updated_at = now;
    }
  }

  appendStatusHistory(
    groupId,
    prevStatus,
    gb.status,
    staffUserId,
    allCheckedIn
      ? `Checked in all ${targetRooms.length} rooms`
      : `Partial check-in for ${targetRooms.map(r => r.room_number).join(", ")}`
  );
  db.save();

  logAudit({
    userId: staffUserId,
    action: "group_booking:checked_in",
    entityType: "group_booking",
    entityId: groupId,
    reason: `Checked in ${targetRooms.length} rooms (${gb.status})`
  });
  return getGroupBookingDetail(groupId);
}

// ========================= PAYMENTS, FOLIO RULES & CHECK-OUT =========================

export function recordGroupPayment(
  groupId: string,
  payload: {
    amountPaise: number;
    paymentMode: string;
    splitPayment?: SplitPaymentBreakdown;
    reference?: string;
    scheduleId?: string;
  },
  staffUserId?: string
) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const amount = Math.round(payload.amountPaise || 0);
  if (amount <= 0) throw new Error("Payment amount must be greater than zero.");

  const isSplitMode = String(payload.paymentMode || "").toLowerCase() === "split";
  const validatedSplit = isSplitMode ? validateSplitPayment(amount, payload.splitPayment) : null;
  const resolvedMode = isSplitMode ? "split" : (payload.paymentMode || "Cash");

  const now = new Date().toISOString();
  const payment = {
    id: "pay_" + crypto.randomUUID(),
    group_booking_id: groupId,
    reservation_id: gb.reservation_id || groupId,
    booking_reference: gb.group_code,
    amount_paise: amount,
    payment_mode: resolvedMode,
    split_payment: validatedSplit,
    reference: payload.reference || `Payment for ${gb.group_code}`,
    type: "group_payment",
    recorded_by: staffUserId || "system",
    created_at: now
  };
  db.data.externalPayments.push(payment as any);
  gb.advance_paid_paise = (gb.advance_paid_paise || 0) + amount;
  gb.total_advance_paise = gb.advance_paid_paise;
  gb.updated_at = now;

  // Apply to payment schedule items
  let remaining = amount;
  const schedules = (db.data.groupPaymentSchedule || []).filter(s => s.group_booking_id === groupId);
  for (const s of schedules) {
    if (remaining <= 0) break;
    if (payload.scheduleId && s.id !== payload.scheduleId) continue;
    const dueLeft = Math.max(0, s.due_amount_paise - s.paid_amount_paise);
    if (dueLeft <= 0) continue;
    const applied = Math.min(remaining, dueLeft);
    s.paid_amount_paise += applied;
    remaining -= applied;
    s.status = s.paid_amount_paise >= s.due_amount_paise ? "paid" : "partial";
  }

  db.save();
  logAudit({
    userId: staffUserId,
    action: "group_booking:payment_recorded",
    entityType: "group_booking",
    entityId: groupId,
    reason: `Recorded ₹${(amount / 100).toFixed(2)} via ${formatPaymentModeDisplay(resolvedMode, validatedSplit)}`
  });
  return { payment, detail: getGroupBookingDetail(groupId) };
}

export function updateFolioRules(
  groupId: string,
  payload: { ruleMode: GroupFolioRuleMode; chargeRouting?: Record<string, string> },
  staffUserId?: string
) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");

  const defaultRouting =
    payload.ruleMode === "split_rooms_master_extras_room"
      ? {
          room: "master",
          extra_bed: "master",
          meal_plan: "master",
          restaurant: "room_folio",
          room_service: "room_folio",
          laundry: "room_folio",
          other: "room_folio"
        }
      : {
          room: "master",
          extra_bed: "master",
          meal_plan: "master",
          restaurant: "master",
          room_service: "master",
          laundry: "master",
          other: "master"
        };

  const existing = (db.data.groupFolioRules || []).find(fr => fr.group_booking_id === groupId);
  const now = new Date().toISOString();
  if (existing) {
    existing.rule_mode = payload.ruleMode;
    existing.charge_routing_json = payload.chargeRouting || defaultRouting;
    existing.updated_by = staffUserId || null;
    existing.updated_at = now;
  } else {
    db.data.groupFolioRules!.push({
      id: "gfr_" + crypto.randomUUID(),
      group_booking_id: groupId,
      rule_mode: payload.ruleMode,
      charge_routing_json: payload.chargeRouting || defaultRouting,
      updated_by: staffUserId || null,
      updated_at: now
    });
  }
  db.save();
  return getGroupBookingDetail(groupId);
}

export function checkOutGroup(
  groupId: string,
  options: {
    paymentMode: string;
    paymentReference?: string;
    splitPayment?: SplitPaymentBreakdown;
    cashPaise?: number;
    upiPaise?: number;
    cardPaise?: number;
    isCreditSale?: boolean;
    creditDueDate?: string;
    userRole?: string;
    roomLineIds?: string[]; // optional subset for partial room departure
    gstRateMode?: GstRateMode;
    gstOverridePercent?: number | null;
    advancePaidPaise?: number;
    advancePaymentMode?: string;
  },
  staffUserId?: string
) {
  ensureGroupCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (gb.status === "checked_out") {
    throw new Error("Group booking is already checked out.");
  }
  if (gb.status === "cancelled") {
    throw new Error("Cannot check out a cancelled group booking.");
  }

  if (options.isCreditSale && !["owner", "manager"].includes(String(options.userRole || "").toLowerCase())) {
    throw new Error("Credit sales (UNPAID company credit invoices) are restricted to Owner and Manager only.");
  }

  if (options.gstRateMode !== undefined) {
    gb.gst_rate_mode = options.gstRateMode;
  }
  if (options.gstOverridePercent !== undefined) {
    gb.gst_override_percent = options.gstOverridePercent;
  }

  const detail = getGroupBookingDetail(groupId);
  const activeRooms = detail.rooms.filter(r => !["cancelled", "checked_out"].includes(r.status));
  if (activeRooms.length === 0) throw new Error("No rooms to check out.");

  const targetRooms = options.roomLineIds?.length
    ? activeRooms.filter(r => options.roomLineIds!.includes(r.id))
    : activeRooms;
  if (targetRooms.length === 0) throw new Error("No matching active rooms selected for check-out.");

  const now = new Date();
  const nowIso = now.toISOString();
  const remainingAfter = activeRooms.filter(r => !targetRooms.some(t => t.id === r.id));

  // Partial departure: release departing rooms & close their stays without closing the whole group yet
  if (remainingAfter.length > 0) {
    for (const r of targetRooms) {
      r.status = "checked_out";
      for (const stay of db.data.stays || []) {
        const matchesRoomStay =
          (r.stay_id && stay.id === r.stay_id) ||
          ((stay.group_booking_id === groupId || (gb.reservation_id && stay.reservation_id === gb.reservation_id)) &&
            stay.room_id === r.room_id &&
            stay.status === "active");
        if (matchesRoomStay) {
          stay.status = "checked_out";
          stay.actual_check_out_at = nowIso;
        }
      }
      if (r.reservation_room_id) {
        const rr = db.data.reservationRooms.find(x => x.id === r.reservation_room_id);
        if (rr) rr.status = "checked_out";
      }
      const room = db.findRoomById(r.room_id);
      if (room) {
        room.status = "available";
        room.housekeeping_status = "dirty";
      }
      for (const m of (db.data.groupMembers || []) as any[]) {
        if (
          m.group_booking_id === groupId &&
          (m.room_id === r.room_id || String(m.room_number) === String(r.room_number))
        ) {
          m.arrival_status = "checked_out";
          m.checked_out_at = nowIso;
        }
      }
    }

    appendStatusHistory(
      groupId,
      gb.status,
      gb.status,
      staffUserId,
      `Partial check-out for room(s): ${targetRooms.map(r => r.room_number).join(", ")}. ${remainingAfter.length} room(s) still active.`
    );
    db.save();
    logAudit({
      userId: staffUserId,
      action: "group_booking:partial_checked_out",
      entityType: "group_booking",
      entityId: groupId,
      reason: `Partial check-out for ${targetRooms.length} room(s)`
    });
    return { partial: true, checkedOutRooms: targetRooms.length, remainingRooms: remainingAfter.length, detail: getGroupBookingDetail(groupId) };
  }

  const pricing = detail.pricing;
  const isUnpaidCredit = Boolean(options.isCreditSale);
  const totalReceiptPaise = pricing.balanceDuePaise;
  const isSplitMode = !isUnpaidCredit && String(options.paymentMode || "").toLowerCase() === "split";
  const rawSplit = options.splitPayment ?? (
    options.cashPaise !== undefined || options.upiPaise !== undefined || options.cardPaise !== undefined
      ? { cashPaise: options.cashPaise ?? 0, upiPaise: options.upiPaise ?? 0, cardPaise: options.cardPaise ?? 0 }
      : null
  );
  const validatedSplit = isSplitMode ? validateSplitPayment(totalReceiptPaise, rawSplit) : null;

  const financialYear = db.getFinancialYear(now);
  const { invoiceNumber: rawInvoiceNumber, sequenceNumber } = db.getNextInvoiceSequence(financialYear);
  const compactFy = financialYear.replace(/^20(\d{2})-(\d{2})$/, "$1-$2");
  const invoiceNumber =
    rawInvoiceNumber.length <= 16
      ? rawInvoiceNumber
      : `CV/${compactFy}/${String(sequenceNumber).padStart(6, "0")}`;
  const company = detail.company;
  const leadGuest = detail.leadGuest;

  const customerName =
    gb.bill_to_type === "company" && company ? company.name : leadGuest?.fullName || "Valued Guest";
  const effectiveGroupGstMode = normalizeGstRateMode(gb.gst_rate_mode, gb.gst_override_percent);
  const isWithoutGst = isWithoutGstMode(effectiveGroupGstMode, gb.gst_override_percent);
  const customerGstin = isWithoutGst ? null : (gb.bill_to_type === "company" && company ? company.gstin || null : null);
  const customerMobile =
    gb.bill_to_type === "company" && company ? company.phone || leadGuest?.mobile || "" : leadGuest?.mobile || "";

  const billableRooms = detail.rooms.filter(r => r.status !== "cancelled");
  const paxCount = Math.max(
    1,
    billableRooms.reduce((s, r) => s + (r.adults_count || 0) + (r.children_count || 0), 0)
  );
  const driverCount = billableRooms.filter(r => r.is_driver_room).length;
  const standardRoomsCount = billableRooms.length - driverCount;
  const totalRoomsLabel =
    driverCount > 0
      ? `${String(billableRooms.length).padStart(2, "0")} Rooms (${String(standardRoomsCount).padStart(2, "0")} Standard + ${String(driverCount).padStart(2, "0")} Driver)`
      : `${String(billableRooms.length).padStart(2, "0")} Rooms`;

  const items = pricing.explanationLines.map(line => ({
    description: line.description,
    subtext: `${line.date} • ${line.slabLabel}`,
    ratePaise: line.appliedRatePaise,
    quantity: 1,
    amountPaise: line.taxablePaise,
    taxRatePercent: line.taxRatePercent,
    sacCode: line.sacCode,
    cgstPaise: line.cgstPaise,
    sgstPaise: line.sgstPaise,
    igstPaise: line.igstPaise
  }));

  const resolvedPaymentMode = isUnpaidCredit ? "Company Credit" : isSplitMode ? "split" : options.paymentMode;

  const invoiceRecord: any = {
    id: "inv_" + crypto.randomUUID(),
    invoice_number: invoiceNumber, // <= 16 chars gap-free
    financial_year: financialYear,
    sequence_number: sequenceNumber,
    stay_id: activeRooms[0]?.stay_id || null,
    group_booking_id: groupId,
    checkout_type: "group",
    customer_name: customerName,
    company_name: company?.name || null,
    customer_mobile: customerMobile,
    customer_gstin: customerGstin,
    place_of_supply: company?.place_of_supply_state_name || "West Bengal",
    no_of_pax: `${paxCount} Persons`,
    total_rooms: totalRoomsLabel,
    invoice_date: db.formatDateDMY(now.toISOString()),
    check_in_date: db.formatDateDMY(gb.check_in_at),
    check_out_date: db.formatDateDMY(gb.check_out_at),
    stay_type: "overnight",
    nights: pricing.nightsCount,
    items,
    subtotal_paise: pricing.taxableValuePaise,
    cgst_paise: pricing.cgstPaise,
    sgst_paise: pricing.sgstPaise,
    igst_paise: pricing.igstPaise,
    round_off_paise: pricing.roundOffPaise,
    advance_paise: pricing.advancePaidPaise,
    guest_charges_paise: pricing.extrasRevenuePaise,
    cancellation_charges_paise: 0,
    total_receipt_paise: totalReceiptPaise,
    total_in_words: convertPaiseToWords(totalReceiptPaise),
    payment_mode: resolvedPaymentMode,
    split_payment: validatedSplit,
    payment_reference: options.paymentReference || null,
    payment_status: isUnpaidCredit ? "UNPAID" : "PAID",
    credit_due_date: isUnpaidCredit ? options.creditDueDate || gb.check_out_at.slice(0, 10) : null,
    masked_id_summary: leadGuest?.idNumberMasked ? `${leadGuest.idNumberMasked} (Verified)` : null,
    hotel_name: db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's"),
    hotel_address: db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"),
    hotel_phones: db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361"),
    hotel_email: db.getSettingValue("contact_email", "coastalviewbyanis@gmail.com"),
    hotel_gstin: isWithoutGst ? "" : db.getSettingValue("gstin", "19BDJPD6308M1Z9"),
    gst_rate_mode: effectiveGroupGstMode,
    is_without_gst: isWithoutGst,
    document_title: isWithoutGst ? "INVOICE" : "GST INVOICE",
    checkout_time: db.getSettingValue("checkout_time", "9:30 A.M."),
    settled_by: staffUserId || "system",
    created_at: now.toISOString()
  };

  db.data.invoices.push(invoiceRecord);
  db.recordCheckoutInvoice(invoiceRecord, {
    roomNumber: targetRooms.map(r => r.room_number).join(", "),
    checkoutType: "group",
    settledBy: staffUserId || "system"
  });

  // Release rooms, close stays, sync reservationRooms & groupMembers
  for (const r of targetRooms) {
    r.status = "checked_out";
    for (const stay of db.data.stays || []) {
      const matchesRoomStay =
        (r.stay_id && stay.id === r.stay_id) ||
        ((stay.group_booking_id === groupId || (gb.reservation_id && stay.reservation_id === gb.reservation_id)) &&
          stay.room_id === r.room_id &&
          stay.status === "active");
      if (matchesRoomStay) {
        stay.status = "checked_out";
        stay.actual_check_out_at = nowIso;
      }
    }
    if (r.reservation_room_id) {
      const rr = db.data.reservationRooms.find(x => x.id === r.reservation_room_id);
      if (rr) rr.status = "checked_out";
    }
    const room = db.findRoomById(r.room_id);
    if (room) {
      room.status = "available";
      room.housekeeping_status = "dirty";
    }
    for (const m of (db.data.groupMembers || []) as any[]) {
      if (
        m.group_booking_id === groupId &&
        (m.room_id === r.room_id || String(m.room_number) === String(r.room_number))
      ) {
        m.arrival_status = "checked_out";
        m.checked_out_at = nowIso;
      }
    }
  }

  // Record final settlement payment in externalPayments & mark schedule paid
  if (!isUnpaidCredit && totalReceiptPaise > 0) {
    db.data.externalPayments.push({
      id: "pay_" + crypto.randomUUID(),
      group_booking_id: groupId,
      booking_reference: gb.group_code,
      amount_paise: totalReceiptPaise,
      payment_mode: resolvedPaymentMode || "Cash",
      split_payment: validatedSplit,
      reference: options.paymentReference || `Invoice ${invoiceNumber}`,
      type: "group_settlement",
      recorded_by: staffUserId || "system",
      created_at: nowIso
    } as any);
    for (const s of (db.data.groupPaymentSchedule || []) as any[]) {
      if (s.group_booking_id === groupId && s.status !== "paid") {
        s.paid_amount_paise = s.due_amount_paise;
        s.status = "paid";
      }
    }
  }

  const prev = gb.status;
  gb.status = "checked_out";
  gb.is_credit_sale = isUnpaidCredit;
  gb.updated_at = now.toISOString();

  if (gb.reservation_id) {
    const linkedRes = db.data.reservations.find(r => r.id === gb.reservation_id);
    if (linkedRes && linkedRes.status !== "cancelled") {
      const nonCancelledRRs = (db.data.reservationRooms || []).filter(
        rr => rr.reservation_id === gb.reservation_id && rr.status !== "cancelled"
      );
      if (nonCancelledRRs.length === 0 || nonCancelledRRs.every(rr => rr.status === "checked_out")) {
        linkedRes.status = "checked_out";
      }
      linkedRes.updated_at = nowIso;
    }
  }

  db.data.groupDocuments!.push({
    id: "gdoc_" + crypto.randomUUID(),
    group_booking_id: groupId,
    doc_type: "gst_invoice",
    document_number: invoiceNumber,
    invoice_id: invoiceRecord.id,
    snapshot_json: invoiceRecord,
    is_duplicate_reprint: false,
    created_by: staffUserId || null,
    created_at: now.toISOString()
  });

  appendStatusHistory(
    groupId,
    prev,
    "checked_out",
    staffUserId,
    `Group checked out. Invoice ${invoiceNumber} issued (${isUnpaidCredit ? "UNPAID Credit" : "PAID"}).`
  );
  db.save();

  logAudit({
    userId: staffUserId,
    action: "group_booking:checked_out",
    entityType: "group_booking",
    entityId: groupId,
    reason: `Issued Group GST Invoice ${invoiceNumber}`
  });

  return { invoice: invoiceRecord, detail: getGroupBookingDetail(groupId) };
}

// ========================= CALENDAR BARS & REPORTS =========================

export function getGroupCalendarBars(startDate: string, endDate: string) {
  ensureGroupCollections();
  if (db.reconcileGroupBookingStatuses()) {
    db.save();
  }
  return db.data.groupBookings
    .filter(g => {
      const gb = g as any;
      if (!gb.group_code || gb.status === "cancelled" || gb.status === "quotation") return false;
      const ci = (gb.check_in_at || "").slice(0, 10);
      const co = (gb.check_out_at || "").slice(0, 10);
      return ci <= endDate && co >= startDate;
    })
    .map(g => {
      const gb = g as any;
      const lead = db.findGuestById(gb.lead_guest_id);
      const company = gb.company_id ? (db.data.companies || []).find(c => c.id === gb.company_id) : undefined;
      const rooms = (db.data.groupRooms || []).filter(r => r.group_booking_id === gb.id && r.status !== "cancelled");
      return {
        groupId: gb.id,
        groupCode: gb.group_code,
        label: `${gb.group_code} • ${company?.name || lead?.full_name || gb.group_name}`,
        status: gb.status,
        checkInDate: (gb.check_in_at || "").slice(0, 10),
        checkOutDate: (gb.check_out_at || "").slice(0, 10),
        roomIds: rooms.map(r => r.room_id),
        roomNumbers: rooms.map(r => r.room_number)
      };
    });
}

export function getGroupReports() {
  ensureGroupCollections();
  const allGroups = listGroupBookings({});
  const excludedGroups = allGroups.filter(g => g.excludedFromReport);
  const groups = allGroups.filter(g => !g.excludedFromReport);
  const invoices = db.data.invoices.filter(
    i =>
      Boolean(i.group_booking_id) &&
      i.status !== "cancelled" &&
      i.status !== "voided" &&
      !db.isInvoiceExcludedFromReports(i)
  );
  const unpaidCreditInvoices = invoices.filter(i => (i as any).payment_status === "UNPAID");

  const now = new Date();
  const aging = unpaidCreditInvoices.map(inv => {
    const due = (inv as any).credit_due_date || inv.created_at.slice(0, 10);
    const daysPastDue = Math.max(0, Math.floor((now.getTime() - new Date(due).getTime()) / (1000 * 60 * 60 * 24)));
    return {
      invoiceId: inv.id,
      invoiceNumber: inv.invoice_number,
      customerName: inv.customer_name,
      customerGstin: inv.customer_gstin,
      amountPaise: inv.total_receipt_paise,
      dueDate: due,
      daysPastDue,
      bucket: daysPastDue <= 15 ? "0-15 days" : daysPastDue <= 30 ? "16-30 days" : "31+ days"
    };
  });

  const allGuests = db.data.groupGuests || [];
  const verifiedGuests = allGuests.filter(g => g.id_verification_status === "verified").length;

  return {
    generatedAtIst: getIstDateIso(now),
    summary: {
      totalGroups: groups.length,
      confirmedGroups: groups.filter(g => ["confirmed", "partly_checked_in", "checked_in"].includes(g.status)).length,
      totalRevenuePaise: groups.filter(g => g.status !== "cancelled" && g.status !== "quotation").reduce((s, g) => s + g.totalPaise, 0),
      totalCollectedPaise: groups.reduce((s, g) => s + g.paidPaise, 0),
      totalOutstandingPaise: groups.filter(g => g.status !== "cancelled" && g.status !== "quotation").reduce((s, g) => s + g.balancePaise, 0),
      unpaidCreditTotalPaise: aging.reduce((s, a) => s + a.amountPaise, 0),
      excludedGroupsCount: excludedGroups.length,
      excludedTotalPaise: excludedGroups.reduce((s, g) => s + g.totalPaise, 0),
      idVerificationRatePercent: allGuests.length > 0 ? Math.round((verifiedGuests / allGuests.length) * 100) : 100
    },
    groupsByStatus: groups,
    creditAging: aging,
    gstSummary: {
      totalCgstPaise: invoices.reduce((s, i) => s + (i.cgst_paise || 0), 0),
      totalSgstPaise: invoices.reduce((s, i) => s + (i.sgst_paise || 0), 0),
      totalIgstPaise: invoices.reduce((s, i) => s + ((i as any).igst_paise || 0), 0)
    }
  };
}
