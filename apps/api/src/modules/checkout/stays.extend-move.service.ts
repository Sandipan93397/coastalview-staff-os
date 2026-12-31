import crypto from "crypto";
import { computeGstTaxes, formatPaiseToINR, SplitPaymentBreakdown, validateSplitPayment } from "@coastal-view/shared";
import { LocalJsonDb, db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent } from "../alarms/alarm-broadcaster.js";
import { formatIstDateIso } from "../../utils/ist.js";

export interface ExtendPreviewInput {
  mode: "date" | "time" | "hours";
  newCheckOutDate?: string;
  newCheckOutTime?: string;
  extraHours?: number;
  manualTotalPaise?: number;
  waiveOverdueFee?: boolean;
  nowMs?: number;
}

export interface ExtendConfirmInput extends ExtendPreviewInput {
  reason: string;
  notes?: string;
  priceOverrideReason?: string;
  allowConflictOverride?: boolean;
  conflictOverrideReason?: string;
  paymentChoice?: "room_bill" | "pay_now";
  paymentMode?: "cash" | "upi" | "card" | "split";
  splitPayment?: SplitPaymentBreakdown;
  paymentAmountPaise?: number;
}

export interface MoveRoomInput {
  toRoomId: string;
  moveType?: "rest_of_stay" | "scheduled";
  scheduledAt?: string;
  pricingMode?: "charge_difference" | "complimentary_upgrade" | "keep_old_rate";
  pricingReason?: string;
  reason: string;
  notes?: string;
  noChargeFault?: boolean;
  // Optional combined "Move AND Extend"
  extendCheckOutDate?: string;
  extendCheckOutTime?: string;
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDays(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((e - s) / 86400000));
}

function parseIstMs(dateStr: string, timeStr: string): number {
  const cleanTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  return new Date(`${dateStr}T${cleanTime}+05:30`).getTime();
}

export function getLateFeeForMinutes(
  minutesLate: number,
  nightlyRatePaise: number,
  customDb: LocalJsonDb = db
): number {
  if (minutesLate <= 0) return 0;
  const band1Paise = Number(customDb.getSettingValue("late_fee_band_2h_paise", 30000)); // ₹300
  const band2Paise = Number(customDb.getSettingValue("late_fee_band_5h_paise", 60000)); // ₹600
  if (minutesLate <= 120) return Math.min(band1Paise, Math.round(nightlyRatePaise * 0.25) || band1Paise);
  if (minutesLate <= 300) return Math.min(band2Paise, Math.round(nightlyRatePaise * 0.5) || band2Paise);
  return nightlyRatePaise;
}

export function previewStayExtension(
  customDb: LocalJsonDb,
  stayId: string,
  input: ExtendPreviewInput
) {
  const stay = customDb.data.stays.find(s => s.id === stayId);
  if (!stay) throw new Error("Stay not found.");

  const nowMs = input.nowMs ?? Date.now();
  const room = customDb.findRoomById(stay.room_id);
  const roomType = room ? customDb.getRoomTypes().find(rt => rt.id === room.room_type_id) : undefined;
  const defaultOutTime = customDb.getSettingValue<string>("standard_checkout_time", "09:30");
  const currentOutDate = stay.check_out_date;
  const currentOutTime = stay.late_checkout_time || defaultOutTime;
  const currentOutMs = parseIstMs(currentOutDate, currentOutTime);

  let targetOutDate = currentOutDate;
  let targetOutTime = currentOutTime;
  let nightsAdded = 0;
  let hoursAdded = 0;

  if (input.mode === "date") {
    targetOutDate = input.newCheckOutDate || addDays(currentOutDate, 1);
    targetOutTime = input.newCheckOutTime || defaultOutTime;
    nightsAdded = diffDays(currentOutDate, targetOutDate);
    if (nightsAdded <= 0) throw new Error("New check-out date must be after current check-out date.");
  } else if (input.mode === "time") {
    targetOutDate = currentOutDate;
    targetOutTime = input.newCheckOutTime || "14:00";
    const targetMs = parseIstMs(targetOutDate, targetOutTime);
    if (targetMs <= currentOutMs) throw new Error("New check-out time must be after current check-out time.");
    hoursAdded = Math.round(((targetMs - currentOutMs) / 3600000) * 10) / 10;
  } else if (input.mode === "hours") {
    const hrs = Number(input.extraHours || 0);
    if (hrs <= 0) throw new Error("Extra hours must be greater than 0.");
    const targetMs = currentOutMs + hrs * 3600000;
    const istOffset = 5.5 * 3600000;
    const istDt = new Date(targetMs + istOffset);
    targetOutDate = istDt.toISOString().slice(0, 10);
    targetOutTime = istDt.toISOString().slice(11, 16);
    hoursAdded = hrs;
  }

  // Availability check (only date range changes conflict across days; same-day late checkout checks next-day check-in buffer)
  const checkEnd = targetOutDate > currentOutDate ? targetOutDate : addDays(currentOutDate, 1);
  const avail =
    targetOutDate > currentOutDate
      ? customDb.checkRoomAvailabilityDetailed(stay.room_id, currentOutDate, checkEnd, stay.id)
      : { available: true, conflicts: [], maxAvailableCheckOutDate: undefined };

  // Overdue minutes calculation
  const overdueMinutes = Math.max(0, Math.round((nowMs - currentOutMs) / 60000));
  const chargeOverdueSetting = customDb.getSettingValue<boolean>("charge_overdue_time", true);
  const nightlyRatePaise = stay.rent_per_night_paise || room?.custom_rate_paise || roomType?.base_rate_paise || 250000;

  let baseFeePaise = 0;
  let overdueFeePaise = 0;

  if (input.mode === "date") {
    baseFeePaise = nightsAdded * nightlyRatePaise;
    if (chargeOverdueSetting && overdueMinutes > 15 && !input.waiveOverdueFee) {
      overdueFeePaise = getLateFeeForMinutes(overdueMinutes, nightlyRatePaise, customDb);
    }
  } else if (input.mode === "time") {
    const totalMinutes = Math.max(overdueMinutes, Math.round(hoursAdded * 60));
    baseFeePaise = getLateFeeForMinutes(totalMinutes, nightlyRatePaise, customDb);
  } else if (input.mode === "hours") {
    baseFeePaise = typeof input.manualTotalPaise === "number" ? Math.max(0, Math.round(input.manualTotalPaise)) : 0;
  }

  const preOverrideSubtotal = baseFeePaise + overdueFeePaise;
  const finalSubtotalPaise =
    typeof input.manualTotalPaise === "number" ? Math.max(0, Math.round(input.manualTotalPaise)) : preOverrideSubtotal;

  // GST calculation using shared GST engine
  const effectivePerNight = input.mode === "date" && nightsAdded > 0 ? Math.round(finalSubtotalPaise / nightsAdded) : finalSubtotalPaise;
  const gstResult = computeGstTaxes(
    [
      {
        description: input.mode === "date" ? "Stay Extension" : "Late Check-out Fee",
        categoryId: "accommodation",
        unitPricePaise: finalSubtotalPaise,
        quantity: 1,
        declaredTariffPerRoomPerNightPaise: effectivePerNight
      }
    ],
    customDb.getGstEngineConfig(),
    customDb.getTaxCategories(),
    customDb.getAccommodationSlabs()
  );

  const taxPaise = gstResult.totalTaxPaise;
  const totalExtraPaise = gstResult.grandTotalPaise;

  const folio = (customDb.data.folios || []).find((f: any) => f.stay_id === stay.id);
  const currentFolioBalancePaise = folio
    ? Number(folio.balance_paise ?? (folio.total_paise || 0) - (folio.paid_paise || 0))
    : (customDb.data.folioCharges || [])
        .filter((fc: any) => fc.stay_id === stay.id)
        .reduce((s: number, fc: any) => s + (fc.total_paise || 0), 0);

  return {
    stayId: stay.id,
    roomNumber: stay.room_number,
    currentCheckOutDate: currentOutDate,
    currentCheckOutTime: currentOutTime,
    newCheckOutDate: targetOutDate,
    newCheckOutTime: targetOutTime,
    nightsAdded,
    hoursAdded,
    available: avail.available,
    conflicts: avail.conflicts,
    maxAvailableCheckOutDate: avail.maxAvailableCheckOutDate || null,
    nightlyRatePaise,
    overdueMinutes,
    overdueFeePaise,
    subtotalPaise: gstResult.subtotalTaxablePaise,
    taxPaise,
    totalExtraPaise,
    appliedTaxRatePct: gstResult.lines[0]?.ratePercent ?? 5,
    currentFolioBalancePaise,
    newFolioBalancePaise: currentFolioBalancePaise + totalExtraPaise
  };
}

export function confirmStayExtension(
  customDb: LocalJsonDb,
  stayId: string,
  userId: string,
  userRole: string,
  input: ExtendConfirmInput
) {
  const stay = customDb.data.stays.find(s => s.id === stayId);
  if (!stay) throw new Error("Stay not found.");
  if (!input.reason || !input.reason.trim()) throw new Error("Extension reason is required.");

  const preview = previewStayExtension(customDb, stayId, input);
  const isManagerOrOwner = userRole === "manager" || userRole === "owner";

  if (!preview.available && !(input.allowConflictOverride && isManagerOrOwner && input.conflictOverrideReason?.trim())) {
    const first = preview.conflicts[0];
    throw new Error(
      `Conflict: Room ${stay.room_number} is booked/blocked from ${first?.checkInDate || preview.currentCheckOutDate} (${first?.ref || first?.type || "conflict"}).`
    );
  }

  if (typeof input.manualTotalPaise === "number") {
    if (input.manualTotalPaise === 0 && !isManagerOrOwner) {
      throw new Error("Complimentary (₹0) extensions require Manager or Owner approval.");
    }
    if (!input.priceOverrideReason?.trim()) {
      throw new Error("A written reason is required for manual price changes.");
    }
  }

  // Validate split payment before mutating stay/folio state
  const payAmt = input.paymentChoice === "pay_now" ? Math.round(input.paymentAmountPaise || preview.totalExtraPaise) : 0;
  const isSplitPayment = input.paymentChoice === "pay_now" && String(input.paymentMode || "").toLowerCase() === "split";
  let validatedSplit: { cashPaise: number; upiPaise: number; cardPaise: number } | null = null;
  if (isSplitPayment) {
    if (payAmt <= 0) {
      throw new Error("Split payment is only valid when payment amount is greater than zero.");
    }
    validatedSplit = validateSplitPayment(payAmt, input.splitPayment);
  }

  const nowIso = new Date().toISOString();
  const prevCheckOutAt = stay.expected_check_out_at || `${preview.currentCheckOutDate}T${preview.currentCheckOutTime}:00+05:30`;
  const newCheckOutAt = `${preview.newCheckOutDate}T${preview.newCheckOutTime}:00+05:30`;

  // Update stay
  stay.check_out_date = preview.newCheckOutDate;
  stay.expected_check_out_at = newCheckOutAt;
  if (input.mode === "time" || input.mode === "hours") {
    stay.late_checkout_time = preview.newCheckOutTime;
    stay.late_checkout_fee_paise = (stay.late_checkout_fee_paise || 0) + preview.totalExtraPaise;
    stay.late_checkout_reason = input.reason.trim();
  }
  if (preview.nightsAdded > 0) {
    stay.nights = (stay.nights || 1) + preview.nightsAdded;
  }
  stay.updated_at = nowIso;

  // Update linked reservation_rooms if present
  for (const rr of customDb.data.reservationRooms || []) {
    if (
      rr.room_id === stay.room_id &&
      (!stay.reservation_id || rr.reservation_id === stay.reservation_id) &&
      ["confirmed", "checked_in"].includes(rr.status)
    ) {
      rr.check_out_date = preview.newCheckOutDate;
    }
  }

  // Record stay_extensions
  if (!customDb.data.stayExtensions) customDb.data.stayExtensions = [];
  const extRec = {
    id: `stx_${crypto.randomUUID().slice(0, 8)}`,
    stay_id: stay.id,
    previous_check_out_at: prevCheckOutAt,
    new_check_out_at: newCheckOutAt,
    extension_type: input.mode,
    nights_added: preview.nightsAdded,
    hours_added: preview.hoursAdded,
    fee_paise: preview.subtotalPaise,
    tax_paise: preview.taxPaise,
    overdue_fee_paise: preview.overdueFeePaise,
    reason: input.reason.trim(),
    notes: input.notes || null,
    is_override: Boolean(!preview.available && input.allowConflictOverride),
    override_reason: input.conflictOverrideReason || null,
    is_complimentary: preview.totalExtraPaise === 0,
    created_by: userId,
    created_at: nowIso
  };
  customDb.data.stayExtensions.push(extRec);

  // Record stay_changes
  if (!customDb.data.stayChanges) customDb.data.stayChanges = [];
  customDb.data.stayChanges.push({
    id: `stc_${crypto.randomUUID().slice(0, 8)}`,
    stay_id: stay.id,
    change_type: input.mode === "date" ? "extension" : "late_checkout",
    old_check_out_at: prevCheckOutAt,
    new_check_out_at: newCheckOutAt,
    nights_delta: preview.nightsAdded,
    fee_paise: preview.totalExtraPaise,
    reason: input.reason.trim(),
    changed_by: userId,
    created_at: nowIso
  });

  // Record stay_price_history if overridden
  if (typeof input.manualTotalPaise === "number") {
    if (!customDb.data.stayPriceHistory) customDb.data.stayPriceHistory = [];
    customDb.data.stayPriceHistory.push({
      id: `sph_${crypto.randomUUID().slice(0, 8)}`,
      stay_id: stay.id,
      previous_amount_paise: preview.nightlyRatePaise,
      new_amount_paise: input.manualTotalPaise,
      reason: input.priceOverrideReason!.trim(),
      changed_by: userId,
      created_at: nowIso
    } as any);
  }

  // Add folio charge with tax snapshot
  if (preview.totalExtraPaise > 0) {
    if (!customDb.data.folioCharges) customDb.data.folioCharges = [];
    customDb.data.folioCharges.push({
      id: `fc_${crypto.randomUUID().slice(0, 8)}`,
      stay_id: stay.id,
      description:
        input.mode === "date"
          ? `Stay Extension (${preview.nightsAdded} night(s) to ${preview.newCheckOutDate})`
          : `Late Check-out Extension (to ${preview.newCheckOutTime})`,
      category: "Service",
      tax_category: "accommodation",
      quantity: Math.max(1, preview.nightsAdded || 1),
      unit_rate_paise: preview.subtotalPaise,
      tax_percent: preview.appliedTaxRatePct,
      tax_paise: preview.taxPaise,
      total_paise: preview.totalExtraPaise,
      created_at: nowIso
    });
  }

  // Take payment now if selected
  let paymentRecord: any = null;
  if (input.paymentChoice === "pay_now" && payAmt > 0) {
    if (!customDb.data.externalPayments) customDb.data.externalPayments = [];
    paymentRecord = {
      id: `pay_${crypto.randomUUID().slice(0, 8)}`,
      stay_id: stay.id,
      amount_paise: payAmt,
      payment_mode: isSplitPayment ? "split" : (input.paymentMode || "cash"),
      split_payment: validatedSplit,
      status: "captured",
      notes: `Extension payment (${preview.newCheckOutDate} ${preview.newCheckOutTime})`,
      received_by: userId,
      created_at: nowIso
    };
    customDb.data.externalPayments.push(paymentRecord);
  }

  // Resolve any active overdue / checkout reminder alarms for this room immediately
  for (const alarm of customDb.data.alarms || []) {
    if (
      alarm.status !== "resolved" &&
      alarm.room_number === stay.room_number &&
      (alarm.title.toLowerCase().includes("overdue") ||
        alarm.title.toLowerCase().includes("vacat") ||
        alarm.title.toLowerCase().includes("check-out") ||
        alarm.title.toLowerCase().includes("checkout"))
    ) {
      alarm.status = "resolved";
      alarm.resolved_at = nowIso;
      alarm.resolved_by = userId;
      try {
        broadcastAlarmEvent({ type: "alarm_resolved", alarm: alarm as any });
      } catch {
        // ignore if SSE not active
      }
    }
  }

  logAudit({
    userId,
    action: "stay:extended",
    entityType: "stay",
    entityId: stay.id,
    beforeState: { expectedCheckOutAt: prevCheckOutAt },
    afterState: { expectedCheckOutAt: newCheckOutAt, extraPaise: preview.totalExtraPaise, reason: input.reason },
    reason: input.reason.trim()
  });

  customDb.save();

  return {
    stay,
    extension: extRec,
    payment: paymentRecord,
    summaryMessage: `Room ${stay.room_number} extended to ${preview.newCheckOutDate}, ${preview.newCheckOutTime} (${preview.nightsAdded > 0 ? `${preview.nightsAdded} night(s)` : `${preview.hoursAdded} hr(s)`}). Extra ${formatPaiseToINR(preview.totalExtraPaise)} added to the bill.`
  };
}

export function getAvailableRoomsForMove(
  customDb: LocalJsonDb,
  stayId: string,
  checkOutDateOverride?: string
) {
  const stay = customDb.data.stays.find(s => s.id === stayId);
  if (!stay) throw new Error("Stay not found.");

  const today = formatIstDateIso();
  const windowStart = stay.check_in_date > today ? stay.check_in_date : today;
  const windowEnd = checkOutDateOverride || stay.check_out_date;

  const roomTypes = customDb.getRoomTypes();
  const typeMap = new Map(roomTypes.map(rt => [rt.id, rt]));
  const currentRoom = customDb.findRoomById(stay.room_id);
  const currentRate = stay.rent_per_night_paise || (currentRoom ? typeMap.get(currentRoom.room_type_id)?.base_rate_paise : 0) || 250000;
  const remainingNights = Math.max(1, diffDays(windowStart, windowEnd));

  const rooms = customDb.getRooms().map(r => {
    const rt = typeMap.get(r.room_type_id);
    const ratePaise = r.custom_rate_paise || rt?.base_rate_paise || 250000;
    const isCurrent = r.id === stay.room_id;
    let selectable = !isCurrent && r.status === "available" && r.is_active !== false && !r.is_blocked;
    let disabledReason: string | null = null;

    if (isCurrent) {
      selectable = false;
      disabledReason = "Current room";
    } else if (r.status !== "available") {
      selectable = false;
      disabledReason = `Room is ${r.status}`;
    } else if (r.is_blocked) {
      selectable = false;
      disabledReason = r.block_reason || "Blocked";
    } else {
      const avail = customDb.checkRoomAvailabilityDetailed(r.id, windowStart, windowEnd, stay.id);
      if (!avail.available) {
        selectable = false;
        disabledReason = `Conflict: ${avail.conflicts[0]?.ref || avail.conflicts[0]?.type || "Booked"}`;
      }
    }

    const diffPerNightPaise = ratePaise - currentRate;
    return {
      roomId: r.id,
      roomNumber: r.room_number,
      floor: r.floor,
      roomTypeId: r.room_type_id,
      roomTypeName: rt?.name || "Standard",
      status: r.status,
      ratePaise,
      diffPerNightPaise,
      totalDiffPaise: diffPerNightPaise * remainingNights,
      remainingNights,
      selectable,
      disabledReason
    };
  });

  const suggested =
    rooms.find(r => r.selectable && r.roomTypeId === currentRoom?.room_type_id) ||
    rooms.find(r => r.selectable) ||
    null;

  return {
    currentRoomNumber: stay.room_number,
    currentRatePaise: currentRate,
    remainingNights,
    autoSuggestedRoomId: suggested?.roomId || null,
    rooms
  };
}

export function executeRoomMove(
  customDb: LocalJsonDb,
  stayId: string,
  userId: string,
  userRole: string,
  input: MoveRoomInput
) {
  const stay = customDb.data.stays.find(s => s.id === stayId);
  if (!stay) throw new Error("Stay not found.");
  if (!input.reason || !input.reason.trim()) throw new Error("Move reason is required.");

  const isManagerOrOwner = userRole === "manager" || userRole === "owner";
  const maxMoves = Number(customDb.getSettingValue("max_room_moves_without_approval", 3));
  const priorMoves = (customDb.data.roomMoves || []).filter((m: any) => m.stay_id === stay.id).length;
  if (priorMoves >= maxMoves && !isManagerOrOwner) {
    throw new Error(`Stay has already moved ${priorMoves} times (limit ${maxMoves}). Manager approval required.`);
  }

  const pricingMode = input.pricingMode || "charge_difference";
  if ((pricingMode === "complimentary_upgrade" || pricingMode === "keep_old_rate" || input.noChargeFault) && !isManagerOrOwner) {
    throw new Error("Complimentary upgrades, rate holds, and no-charge fault moves require Manager or Owner approval.");
  }

  const targetRoom = customDb.findRoomById(input.toRoomId);
  if (!targetRoom) throw new Error("Target room not found.");
  if (targetRoom.id === stay.room_id) throw new Error("Target room must be different from current room.");
  if (targetRoom.status !== "available" || targetRoom.is_blocked) {
    throw new Error(`Room ${targetRoom.room_number} is not clean & available (${targetRoom.status}).`);
  }

  const today = formatIstDateIso();
  const windowStart = stay.check_in_date > today ? stay.check_in_date : today;
  const windowEnd = input.extendCheckOutDate || stay.check_out_date;
  const avail = customDb.checkRoomAvailabilityDetailed(targetRoom.id, windowStart, windowEnd, stay.id);
  if (!avail.available) {
    throw new Error(`Room ${targetRoom.room_number} has a calendar conflict (${avail.conflicts[0]?.ref || "booked"}).`);
  }

  const nowIso = new Date().toISOString();

  // Future scheduled move
  if (input.moveType === "scheduled" && input.scheduledAt && new Date(input.scheduledAt).getTime() > Date.now()) {
    if (!customDb.data.scheduledRoomMoves) customDb.data.scheduledRoomMoves = [];
    const sched = {
      id: `srm_${crypto.randomUUID().slice(0, 8)}`,
      stay_id: stay.id,
      from_room_id: stay.room_id,
      to_room_id: targetRoom.id,
      scheduled_at: input.scheduledAt,
      status: "pending",
      payload_json: input,
      created_by: userId,
      created_at: nowIso
    };
    customDb.data.scheduledRoomMoves.push(sched);
    customDb.save();
    return { scheduled: true, scheduledMove: sched, summaryMessage: `Scheduled move from Room ${stay.room_number} to Room ${targetRoom.room_number} at ${input.scheduledAt}.` };
  }

  const oldRoom = customDb.findRoomById(stay.room_id);
  const oldRoomNumber = stay.room_number;
  const oldRoomId = stay.room_id;

  const roomTypes = customDb.getRoomTypes();
  const targetType = roomTypes.find(rt => rt.id === targetRoom.room_type_id);
  const oldRate = stay.rent_per_night_paise || 250000;
  const newRate = targetRoom.custom_rate_paise || targetType?.base_rate_paise || oldRate;
  const remainingNights = Math.max(1, diffDays(windowStart, stay.check_out_date));

  let diffSubtotalPaise = 0;
  if (pricingMode === "charge_difference" && !input.noChargeFault) {
    diffSubtotalPaise = (newRate - oldRate) * remainingNights;
  }

  // 1. Update stay to new room (same stay, folio, guests, IDs, advance)
  stay.room_id = targetRoom.id;
  stay.room_number = targetRoom.room_number;
  stay.room_type_id = targetRoom.room_type_id;
  if (pricingMode === "charge_difference" && !input.noChargeFault) {
    stay.rent_per_night_paise = newRate;
  }
  stay.updated_at = nowIso;

  // Update linked reservationRooms
  for (const rr of customDb.data.reservationRooms || []) {
    if (
      rr.room_id === oldRoomId &&
      (!stay.reservation_id || rr.reservation_id === stay.reservation_id) &&
      ["confirmed", "checked_in"].includes(rr.status)
    ) {
      rr.room_id = targetRoom.id;
      rr.room_number = targetRoom.room_number;
    }
  }

  // 2. Old room -> DIRTY + 1 housekeeping task & alarm; New room -> OCCUPIED
  if (oldRoom) {
    oldRoom.status = "dirty";
    oldRoom.updated_at = nowIso;
    if (!customDb.data.roomStatusHistory) customDb.data.roomStatusHistory = [];
    customDb.data.roomStatusHistory.push({
      id: `rsh_${crypto.randomUUID().slice(0, 8)}`,
      room_id: oldRoom.id,
      previous_status: "occupied",
      new_status: "dirty",
      changed_by: userId,
      reason: `Room move: ${oldRoomNumber} -> ${targetRoom.room_number}`,
      created_at: nowIso
    } as any);
    customDb.createHousekeepingTask({
      room_number: oldRoomNumber,
      type: "turnover" as any,
      priority: "medium",
      note: `Room move cleanup: ${oldRoomNumber} -> ${targetRoom.room_number}`,
      source: "staff"
    });
  }
  targetRoom.status = "occupied";
  targetRoom.updated_at = nowIso;

  // 3. Record room_moves & stay_changes
  if (!customDb.data.roomMoves) customDb.data.roomMoves = [];
  const moveRec = {
    id: `rmv_${crypto.randomUUID().slice(0, 8)}`,
    stay_id: stay.id,
    from_room_id: oldRoomId,
    from_room_number: oldRoomNumber,
    to_room_id: targetRoom.id,
    to_room_number: targetRoom.room_number,
    reason: input.reason.trim(),
    notes: input.notes || null,
    pricing_mode: pricingMode,
    price_diff_paise: diffSubtotalPaise,
    moved_by: userId,
    moved_at: nowIso
  };
  customDb.data.roomMoves.push(moveRec);

  if (!customDb.data.stayChanges) customDb.data.stayChanges = [];
  customDb.data.stayChanges.push({
    id: `stc_${crypto.randomUUID().slice(0, 8)}`,
    stay_id: stay.id,
    change_type: "room_move",
    old_room_id: oldRoomId,
    new_room_id: targetRoom.id,
    fee_paise: diffSubtotalPaise,
    reason: input.reason.trim(),
    changed_by: userId,
    created_at: nowIso
  });

  // 4. Folio difference charge/credit for remaining nights (past nights keep their tax history)
  if (diffSubtotalPaise !== 0) {
    const gstRes = computeGstTaxes(
      [
        {
          description: `Room Move (${oldRoomNumber} → ${targetRoom.room_number})`,
          categoryId: "accommodation",
          unitPricePaise: Math.abs(diffSubtotalPaise),
          quantity: 1,
          declaredTariffPerRoomPerNightPaise: newRate
        }
      ],
      customDb.getGstEngineConfig(),
      customDb.getTaxCategories(),
      customDb.getAccommodationSlabs()
    );
    const signedTotal = diffSubtotalPaise > 0 ? gstRes.grandTotalPaise : -gstRes.grandTotalPaise;
    if (!customDb.data.folioCharges) customDb.data.folioCharges = [];
    customDb.data.folioCharges.push({
      id: `fc_${crypto.randomUUID().slice(0, 8)}`,
      stay_id: stay.id,
      description: `Room Move (${oldRoomNumber} → ${targetRoom.room_number}, ${remainingNights} night(s))`,
      category: "Service",
      tax_category: "accommodation",
      quantity: remainingNights,
      unit_rate_paise: newRate - oldRate,
      tax_percent: gstRes.lines[0]?.ratePercent ?? 5,
      tax_paise: diffSubtotalPaise > 0 ? gstRes.totalTaxPaise : -gstRes.totalTaxPaise,
      total_paise: signedTotal,
      created_at: nowIso
    });
  }

  // 5. Move open restaurant orders & Guest Portal sessions to new room number
  for (const ord of customDb.data.orders || []) {
    if (ord.stay_id === stay.id && !["cancelled", "rejected", "settled"].includes(ord.status)) {
      ord.room_id = targetRoom.id;
      ord.room_number = targetRoom.room_number;
      ord.updated_at = nowIso;
    }
  }
  for (const sess of customDb.data.guestPortalSessions || []) {
    if (sess.stay_id === stay.id && !sess.revoked_at) {
      sess.room_number_entered = targetRoom.room_number;
    }
  }

  // 6. Optional combined "Move AND Extend"
  let extensionResult: any = null;
  if (input.extendCheckOutDate && input.extendCheckOutDate > stay.check_out_date) {
    extensionResult = confirmStayExtension(customDb, stay.id, userId, userRole, {
      mode: "date",
      newCheckOutDate: input.extendCheckOutDate,
      newCheckOutTime: input.extendCheckOutTime,
      reason: `Combined Move & Extend: ${input.reason}`
    });
  }

  logAudit({
    userId,
    action: "stay:room_moved",
    entityType: "stay",
    entityId: stay.id,
    beforeState: { roomNumber: oldRoomNumber },
    afterState: { roomNumber: targetRoom.room_number, pricingMode, diffSubtotalPaise },
    reason: input.reason.trim()
  });

  customDb.save();

  return {
    scheduled: false,
    stay,
    move: moveRec,
    extension: extensionResult?.extension || null,
    summaryMessage: `Moved Room ${oldRoomNumber} to Room ${targetRoom.room_number}.${diffSubtotalPaise !== 0 ? ` Difference ${formatPaiseToINR(diffSubtotalPaise)} applied.` : ""}`
  };
}
