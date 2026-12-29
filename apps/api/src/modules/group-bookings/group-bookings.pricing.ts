import {
  computeGstTaxes,
  GroupDiscountScope,
  GroupDiscountType,
  GroupMealPlan,
  GroupPriceBreakdownLine,
  GroupPriceSummary,
  GroupTaxRateSummary,
  GstRateMode,
  INDIAN_GST_STATES,
  isWithoutGstMode,
  parseGstOverridePercent,
  TaxLineInput
} from "@coastal-view/shared";
import { db } from "../../db/client.js";

export interface GroupRoomPricingInput {
  id?: string;
  roomId: string;
  roomNumber?: string;
  roomTypeId: string;
  roomTypeName?: string;
  isDriverRoom?: boolean;
  checkInAt: string;
  checkOutAt: string;
  adultsCount?: number;
  childrenCount?: number;
  extraBed?: boolean;
  extraBedChargePaise?: number;
  mealPlan?: GroupMealPlan;
  mealPlanChargePaise?: number;
  standardRatePaise?: number;
  appliedRatePaise?: number;
  discountPaise?: number;
}

export interface GroupExtraChargeInput {
  description: string;
  categoryId?: string;
  unitPricePaise: number;
  quantity: number;
  roomLineId?: string;
}

export interface GroupPricingParams {
  rooms: GroupRoomPricingInput[];
  extras?: GroupExtraChargeInput[];
  groupDiscountType?: GroupDiscountType;
  groupDiscountValue?: number;
  groupDiscountScope?: GroupDiscountScope;
  billToType?: "lead_guest" | "company";
  companyPlaceOfSupplyCode?: string;
  advancePaidPaise?: number;
  earlyCheckInFeePaise?: number;
  lateCheckOutFeePaise?: number;
  gstMode?: "exclusive" | "inclusive";
  gstRateMode?: GstRateMode;
  gstOverridePercent?: number | null;
}

export function getNightsBetween(checkInAt: string, checkOutAt: string): number {
  const start = new Date(checkInAt.slice(0, 10) + "T00:00:00Z").getTime();
  const end = new Date(checkOutAt.slice(0, 10) + "T00:00:00Z").getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 1;
  return Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)));
}

export function getMealPlanDefaultPaise(plan: GroupMealPlan, paxCount: number): number {
  if (plan === "none") return 0;
  const breakfastPerPerson = Number(db.getSettingValue("meal_plan_breakfast_paise", "30000")) || 30000;
  const halfBoardPerPerson = Number(db.getSettingValue("meal_plan_half_board_paise", "70000")) || 70000;
  const fullBoardPerPerson = Number(db.getSettingValue("meal_plan_full_board_paise", "110000")) || 110000;
  const pax = Math.max(1, paxCount);
  if (plan === "breakfast") return breakfastPerPerson * pax;
  if (plan === "half_board") return halfBoardPerPerson * pax;
  if (plan === "full_board") return fullBoardPerPerson * pax;
  return 0;
}

export function calculateGroupPricing(params: GroupPricingParams): GroupPriceSummary {
  const gstConfig = db.getGstEngineConfig();
  const taxCategories = db.getTaxCategories();
  const slabs = db.getAccommodationSlabs();
  const driverTaxMode: string = db.getSettingValue("driver_room_tax_mode", "accommodation_slab"); // CONFIRM WITH CA
  const driverCustomRate = Number(db.getSettingValue("driver_room_custom_tax_percent", "5"));

  const hotelStateCode = gstConfig.stateCode || "19";
  const isInterState =
    Boolean(gstConfig.igstEnabled) &&
    params.billToType === "company" &&
    Boolean(params.companyPlaceOfSupplyCode) &&
    params.companyPlaceOfSupplyCode !== hotelStateCode &&
    Boolean(INDIAN_GST_STATES[params.companyPlaceOfSupplyCode!]);

  const isInclusive = params.gstMode === "inclusive";
  const explicitGroupOverride = parseGstOverridePercent(params.gstRateMode, params.gstOverridePercent);
  const isWithoutGst = isWithoutGstMode(params.gstRateMode, explicitGroupOverride);

  // 1. Compute base per-room room revenue before group-level discount/flat_total
  const roomEntries = params.rooms.map(r => {
    const nights = getNightsBetween(r.checkInAt, r.checkOutAt);
    const roomType = db.findRoomTypeById(r.roomTypeId);
    const room = db.findRoomById(r.roomId);
    const defaultDriverRate = Number(db.getSettingValue("driver_room_default_rate_paise", "70000")) || 70000;
    const standardRate =
      r.standardRatePaise !== undefined
        ? Math.max(0, Math.round(r.standardRatePaise))
        : r.isDriverRoom
        ? defaultDriverRate
        : roomType?.base_rate_paise || 250000;
    const appliedRate =
      r.appliedRatePaise !== undefined ? Math.max(0, Math.round(r.appliedRatePaise)) : standardRate;
    const roomDiscount = Math.max(0, Math.round(r.discountPaise || 0));
    const grossRoomSubtotal = Math.max(0, appliedRate * nights - roomDiscount);
    return {
      input: r,
      nights,
      roomNumber: r.roomNumber || room?.room_number || r.roomId,
      roomTypeName: r.roomTypeName || (r.isDriverRoom ? "Driver Room" : roomType?.name || "Room"),
      standardRate,
      appliedRate,
      roomDiscount,
      grossRoomSubtotal
    };
  });

  const totalGrossRoomRevenue = roomEntries.reduce((s, e) => s + e.grossRoomSubtotal, 0);

  // 2. Apply Group Discount or Flat Total proportionally across rooms for accurate per-room per-night GST slabs
  const discountType = params.groupDiscountType || "none";
  const discountValue = Math.max(0, Math.round(params.groupDiscountValue || 0));

  let groupLevelDiscountPaise = 0;
  if (discountType === "percent" && discountValue > 0) {
    groupLevelDiscountPaise = Math.round((totalGrossRoomRevenue * Math.min(100, discountValue)) / 100);
  } else if (discountType === "amount" && discountValue > 0) {
    groupLevelDiscountPaise = Math.min(totalGrossRoomRevenue, discountValue);
  } else if (discountType === "flat_total" && discountValue > 0 && totalGrossRoomRevenue > 0) {
    groupLevelDiscountPaise = Math.max(0, totalGrossRoomRevenue - discountValue);
  }

  let distributedSoFar = 0;
  const effectiveRoomTotals = roomEntries.map((entry, idx) => {
    let share = 0;
    if (groupLevelDiscountPaise > 0 && totalGrossRoomRevenue > 0) {
      if (idx === roomEntries.length - 1) {
        share = Math.max(0, groupLevelDiscountPaise - distributedSoFar);
      } else {
        share = Math.round((entry.grossRoomSubtotal / totalGrossRoomRevenue) * groupLevelDiscountPaise);
        distributedSoFar += share;
      }
    }
    const netRoomTotal = Math.max(0, entry.grossRoomSubtotal - share);
    const effectivePerNight = Math.round(netRoomTotal / entry.nights);
    return {
      ...entry,
      groupDiscountShare: share,
      netRoomTotal,
      effectivePerNight
    };
  });

  // 3. Build tax line inputs per room and per extra
  const taxInputs: TaxLineInput[] = [];
  const explanationMeta: Array<{
    roomLineId?: string;
    roomNumber?: string;
    roomTypeName?: string;
    isDriverRoom?: boolean;
    date: string;
    standardRatePaise: number;
    appliedRatePaise: number;
    discountPaise: number;
    slabLabel: string;
  }> = [];

  for (const r of effectiveRoomTotals) {
    let itemOverridePercent: number | null = explicitGroupOverride;
    let slabLabel = explicitGroupOverride !== null
      ? `Manual GST (${explicitGroupOverride}%)`
      : `Tariff ₹${(r.effectivePerNight / 100).toFixed(0)}/night`;
    if (explicitGroupOverride === null && r.input.isDriverRoom) {
      if (driverTaxMode === "exempt") {
        itemOverridePercent = 0;
        slabLabel = "Driver Room Exempt (CA Setting)";
      } else if (driverTaxMode === "custom_rate") {
        itemOverridePercent = driverCustomRate;
        slabLabel = `Driver Room ${driverCustomRate}% (CA Setting)`;
      } else {
        slabLabel = `Driver Room Accommodation Slab (₹${(r.effectivePerNight / 100).toFixed(0)}/night)`;
      }
    }

    taxInputs.push({
      id: r.input.id || r.input.roomId,
      description: r.input.isDriverRoom
        ? `Accommodation Charges — Driver Room (${r.roomNumber})`
        : `Accommodation Charges — ${r.roomTypeName} (Room ${r.roomNumber})`,
      categoryId: "accommodation",
      unitPricePaise: r.effectivePerNight,
      quantity: r.nights,
      isInclusive,
      itemOverridePercent,
      declaredTariffPerRoomPerNightPaise: r.effectivePerNight
    });
    explanationMeta.push({
      roomLineId: r.input.id,
      roomNumber: r.roomNumber,
      roomTypeName: r.roomTypeName,
      isDriverRoom: Boolean(r.input.isDriverRoom),
      date: `${r.input.checkInAt.slice(0, 10)} → ${r.input.checkOutAt.slice(0, 10)}`,
      standardRatePaise: r.standardRate * r.nights,
      appliedRatePaise: r.appliedRate * r.nights,
      discountPaise: r.roomDiscount + r.groupDiscountShare,
      slabLabel
    });

    if (r.input.extraBed && (r.input.extraBedChargePaise || 0) > 0) {
      const bedCharge = Math.round(r.input.extraBedChargePaise || 0);
      taxInputs.push({
        id: `${r.input.id || r.input.roomId}_extrabed`,
        description: `Extra Bed — Room ${r.roomNumber}`,
        categoryId: "accommodation",
        unitPricePaise: bedCharge,
        quantity: r.nights,
        isInclusive,
        itemOverridePercent: explicitGroupOverride,
        declaredTariffPerRoomPerNightPaise: r.effectivePerNight
      });
      explanationMeta.push({
        roomLineId: r.input.id,
        roomNumber: r.roomNumber,
        roomTypeName: r.roomTypeName,
        date: `${r.input.checkInAt.slice(0, 10)} → ${r.input.checkOutAt.slice(0, 10)}`,
        standardRatePaise: bedCharge * r.nights,
        appliedRatePaise: bedCharge * r.nights,
        discountPaise: 0,
        slabLabel: "Extra Bed (Room Slab)"
      });
    }

    if (r.input.mealPlan && r.input.mealPlan !== "none") {
      const pax = Math.max(1, (r.input.adultsCount || 2) + (r.input.childrenCount || 0));
      const mealUnit =
        r.input.mealPlanChargePaise !== undefined && r.input.mealPlanChargePaise > 0
          ? Math.round(r.input.mealPlanChargePaise)
          : getMealPlanDefaultPaise(r.input.mealPlan, pax);
      if (mealUnit > 0) {
        taxInputs.push({
          id: `${r.input.id || r.input.roomId}_meal`,
          description: `Meal Plan (${r.input.mealPlan.replace("_", " ")}) — Room ${r.roomNumber}`,
          categoryId: "restaurant_food",
          unitPricePaise: mealUnit,
          quantity: r.nights,
          isInclusive,
          itemOverridePercent: isWithoutGst ? 0 : undefined
        });
        explanationMeta.push({
          roomLineId: r.input.id,
          roomNumber: r.roomNumber,
          roomTypeName: r.roomTypeName,
          date: `${r.input.checkInAt.slice(0, 10)} → ${r.input.checkOutAt.slice(0, 10)}`,
          standardRatePaise: mealUnit * r.nights,
          appliedRatePaise: mealUnit * r.nights,
          discountPaise: 0,
          slabLabel: "F&B / Meal Plan Tax"
        });
      }
    }
  }

  if ((params.earlyCheckInFeePaise || 0) > 0) {
    const fee = Math.round(params.earlyCheckInFeePaise || 0);
    taxInputs.push({
      id: "early_checkin_fee",
      description: "Early Check-in Charges",
      categoryId: "accommodation",
      unitPricePaise: fee,
      quantity: 1,
      isInclusive,
      itemOverridePercent: explicitGroupOverride,
      declaredTariffPerRoomPerNightPaise: fee
    });
    explanationMeta.push({
      date: "Arrival",
      standardRatePaise: fee,
      appliedRatePaise: fee,
      discountPaise: 0,
      slabLabel: "Early Check-in"
    });
  }

  if ((params.lateCheckOutFeePaise || 0) > 0) {
    const fee = Math.round(params.lateCheckOutFeePaise || 0);
    taxInputs.push({
      id: "late_checkout_fee",
      description: "Late Check-out Charges",
      categoryId: "accommodation",
      unitPricePaise: fee,
      quantity: 1,
      isInclusive,
      itemOverridePercent: explicitGroupOverride,
      declaredTariffPerRoomPerNightPaise: fee
    });
    explanationMeta.push({
      date: "Departure",
      standardRatePaise: fee,
      appliedRatePaise: fee,
      discountPaise: 0,
      slabLabel: "Late Check-out"
    });
  }

  for (const extra of params.extras || []) {
    if ((extra.unitPricePaise || 0) <= 0 || (extra.quantity || 0) <= 0) continue;
    taxInputs.push({
      description: extra.description,
      categoryId: extra.categoryId || "extra_services",
      unitPricePaise: Math.round(extra.unitPricePaise),
      quantity: Math.round(extra.quantity),
      isInclusive,
      itemOverridePercent: isWithoutGst ? 0 : (extra.categoryId === "restaurant_food" ? null : explicitGroupOverride)
    });
    explanationMeta.push({
      roomLineId: extra.roomLineId,
      date: "Group Stay",
      standardRatePaise: Math.round(extra.unitPricePaise) * Math.round(extra.quantity),
      appliedRatePaise: Math.round(extra.unitPricePaise) * Math.round(extra.quantity),
      discountPaise: 0,
      slabLabel: extra.categoryId || "Extra Service"
    });
  }

  const taxResult = computeGstTaxes(
    taxInputs,
    gstConfig,
    taxCategories,
    slabs,
    isInterState ? params.companyPlaceOfSupplyCode : hotelStateCode
  );

  const rateMap = new Map<number, GroupTaxRateSummary>();
  const explanationLines: GroupPriceBreakdownLine[] = [];

  taxResult.lines.forEach((line, idx) => {
    const meta = explanationMeta[idx] || {
      date: "",
      standardRatePaise: line.taxableAmountPaise,
      appliedRatePaise: line.taxableAmountPaise,
      discountPaise: 0,
      slabLabel: `${line.ratePercent}% GST`
    };
    const rateEntry = rateMap.get(line.ratePercent) || {
      ratePercent: line.ratePercent,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0
    };
    rateEntry.taxablePaise += line.taxableAmountPaise;
    rateEntry.cgstPaise += line.cgstPaise;
    rateEntry.sgstPaise += line.sgstPaise;
    rateEntry.igstPaise += line.igstPaise;
    rateEntry.totalTaxPaise += line.totalTaxPaise;
    rateMap.set(line.ratePercent, rateEntry);

    explanationLines.push({
      roomLineId: meta.roomLineId,
      roomNumber: meta.roomNumber,
      roomTypeName: meta.roomTypeName,
      isDriverRoom: meta.isDriverRoom,
      date: meta.date,
      description: line.description,
      sacCode: line.sacCode,
      standardRatePaise: meta.standardRatePaise,
      appliedRatePaise: meta.appliedRatePaise,
      discountPaise: meta.discountPaise,
      taxablePaise: line.taxableAmountPaise,
      taxRatePercent: line.ratePercent,
      cgstPercent: line.cgstPercent,
      sgstPercent: line.sgstPercent,
      igstPercent: line.igstPercent,
      cgstPaise: line.cgstPaise,
      sgstPaise: line.sgstPaise,
      igstPaise: line.igstPaise,
      totalPaise: line.totalAmountPaise,
      slabLabel: meta.slabLabel
    });
  });

  const roomRevenuePaise = effectiveRoomTotals.reduce((s, r) => s + r.netRoomTotal, 0);
  const totalDiscountPaise =
    effectiveRoomTotals.reduce((s, r) => s + r.roomDiscount + r.groupDiscountShare, 0);
  const extrasRevenuePaise = Math.max(0, taxResult.subtotalTaxablePaise - roomRevenuePaise);
  const advancePaidPaise = Math.max(0, Math.round(params.advancePaidPaise || 0));
  const grandTotalPaise = taxResult.grandTotalPaise;
  const balanceDuePaise = Math.max(0, grandTotalPaise - advancePaidPaise);
  const roomsCount = effectiveRoomTotals.length;
  const nightsCount =
    effectiveRoomTotals.length > 0
      ? Math.max(...effectiveRoomTotals.map(r => r.nights))
      : 0;

  return {
    roomsCount,
    nightsCount,
    roomRevenuePaise,
    extrasRevenuePaise,
    discountPaise: totalDiscountPaise,
    taxableValuePaise: taxResult.subtotalTaxablePaise,
    cgstPaise: taxResult.cgstTotalPaise,
    sgstPaise: taxResult.sgstTotalPaise,
    igstPaise: taxResult.igstTotalPaise,
    totalTaxPaise: taxResult.totalTaxPaise,
    roundOffPaise: taxResult.roundOffPaise,
    grandTotalPaise,
    advancePaidPaise,
    balanceDuePaise,
    perRoomAveragePaise: roomsCount > 0 ? Math.round(grandTotalPaise / roomsCount) : 0,
    isInterState,
    rateSummaries: Array.from(rateMap.values()).sort((a, b) => a.ratePercent - b.ratePercent),
    explanationLines
  };
}
