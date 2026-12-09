import { splitGstAmount } from "./gst-rules.js";

export type TaxTreatment =
  | "restaurant_service"
  | "goods_mrp"
  | "exempt_nil"
  | "non_gst_pass_through";

export type BillSectionKey =
  | "accommodation"
  | "restaurant_service"
  | "goods_mrp"
  | "services_extras"
  | "exempt_non_gst";

export interface TaxTreatmentRuleSettings {
  discountAllowedTreatments: TaxTreatment[];
  serviceChargeAllowedTreatments: TaxTreatment[];
  serviceChargePercent: number;
  separateBillTreatments: TaxTreatment[];
  separateBillSeriesPrefix: string;
  allowNonGstPassThrough: boolean;
  guestPriceDisplayMode: "inclusive" | "exclusive";
}

export const DEFAULT_TAX_TREATMENT_SETTINGS: TaxTreatmentRuleSettings = {
  discountAllowedTreatments: ["restaurant_service", "goods_mrp"],
  serviceChargeAllowedTreatments: ["restaurant_service"],
  serviceChargePercent: 0,
  separateBillTreatments: [],
  separateBillSeriesPrefix: "CVG",
  allowNonGstPassThrough: false,
  guestPriceDisplayMode: "inclusive"
};

export interface GroupedTaxLineInput {
  id?: string;
  description: string;
  subtitle?: string;
  sectionHint?: "accommodation" | "services_extras";
  taxTreatment?: TaxTreatment | null;
  taxCategoryId?: string | null;
  hsnSacCode?: string | null;
  ratePercent: number;
  unitPricePaise: number;
  quantity: number;
  isInclusive?: boolean;
  mrpPaise?: number | null;
  exemptReason?: string | null;
}

export interface GroupedTaxLineResult {
  id?: string;
  description: string;
  subtitle?: string;
  sectionKey: BillSectionKey;
  taxTreatment: TaxTreatment;
  taxCategoryId?: string | null;
  hsnSacCode: string;
  ratePercent: number;
  unitPricePaise: number;
  quantity: number;
  grossBeforeDiscountPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  totalAmountPaise: number;
  isInclusive: boolean;
  mrpPaise?: number | null;
  mrpWarning?: string | null;
  exemptReason?: string | null;
  formulaText: string;
}

export interface RateTaxRow {
  ratePercent: number;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
}

export interface BillSectionGroup {
  sectionKey: BillSectionKey;
  heading: string;
  items: GroupedTaxLineResult[];
  subtotalTaxablePaise: number;
  subtotalGrossPaise: number;
  totalTaxPaise: number;
  sectionTotalPaise: number;
  taxByRate: RateTaxRow[];
}

export interface GroupedBillTaxInput {
  lines: GroupedTaxLineInput[];
  discountPaise?: number;
  serviceChargePaise?: number;
  serviceChargePercent?: number;
  serviceChargeRatePercent?: number;
  tipPaise?: number;
  isInterState?: boolean;
  roundingMode?: "nearest_rupee" | "none";
  settings?: Partial<TaxTreatmentRuleSettings>;
  mode?: "restaurant_bill" | "hotel_invoice";
}

export interface GroupedBillTaxResult {
  sections: BillSectionGroup[];
  lines: GroupedTaxLineResult[];
  taxSummaryByRate: RateTaxRow[];
  subtotalTaxablePaise: number;
  discountPaise: number;
  serviceChargePaise: number;
  serviceChargeTaxPaise: number;
  tipPaise: number;
  exemptValuePaise: number;
  nilRatedValuePaise: number;
  nonGstValuePaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  totalTaxPaise: number;
  unroundedGrandTotalPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  warnings: string[];
  explanation: string[];
}

export function getSectionHeading(
  key: BillSectionKey,
  mode: "restaurant_bill" | "hotel_invoice" = "hotel_invoice"
): string {
  switch (key) {
    case "accommodation":
      return "Accommodation";
    case "restaurant_service":
      return mode === "restaurant_bill"
        ? "Food and Drinks (restaurant service)"
        : "Restaurant and Food (restaurant service)";
    case "goods_mrp":
      return "Packaged Items (goods)";
    case "services_extras":
      return "Services and Extras";
    case "exempt_non_gst":
      return "Exempt / Non-GST Items";
  }
}

function resolveSectionKey(line: GroupedTaxLineInput, mode: "restaurant_bill" | "hotel_invoice"): BillSectionKey {
  if (mode === "hotel_invoice") {
    if (line.sectionHint === "accommodation") return "accommodation";
    if (line.sectionHint === "services_extras") {
      if (line.taxTreatment === "exempt_nil" || line.taxTreatment === "non_gst_pass_through") {
        return "exempt_non_gst";
      }
      if (line.taxTreatment === "goods_mrp") return "goods_mrp";
      return "services_extras";
    }
  }
  if (line.taxTreatment === "goods_mrp") return "goods_mrp";
  if (line.taxTreatment === "exempt_nil" || line.taxTreatment === "non_gst_pass_through") {
    return "exempt_non_gst";
  }
  return "restaurant_service";
}

/**
 * Formats a gap-free FY document number <= 16 characters.
 * E.g. prefix="CVG", fy="26-27", seq=1 -> "CVG/26-27/00001" (15 chars)
 */
export function formatGapFreeDocNumber(prefix: string, fyShort: string, seq: number): string {
  const cleanPrefix = (prefix || "CVG").replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "CVG";
  const seqStr = String(Math.max(1, seq)).padStart(5, "0");
  const candidate = `${cleanPrefix}/${fyShort}/${seqStr}`;
  if (candidate.length <= 16) return candidate;
  return `${cleanPrefix}${fyShort.replace("-", "")}${seqStr}`.slice(0, 16);
}

export function getIndianFyShort(date = new Date()): string {
  const m = date.getMonth() + 1;
  const y = date.getFullYear();
  const startYear = m >= 4 ? y : y - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

export function calculateGroupedBillTax(input: GroupedBillTaxInput): GroupedBillTaxResult {
  const settings: TaxTreatmentRuleSettings = {
    ...DEFAULT_TAX_TREATMENT_SETTINGS,
    ...(input.settings || {})
  };
  const mode = input.mode || "hotel_invoice";
  const isInterState = Boolean(input.isInterState);
  const warnings: string[] = [];
  const explanation: string[] = [];

  // 1. Validate classification & MRP Legal Metrology check
  for (const line of input.lines) {
    if (!line.taxTreatment) {
      throw new Error(`UNCLASSIFIED_TAX_ITEM: Item '${line.description}' has no tax treatment set.`);
    }
    if (line.taxTreatment === "non_gst_pass_through" && !settings.allowNonGstPassThrough) {
      throw new Error(
        `NON_GST_DISABLED: Item '${line.description}' uses non_gst_pass_through which is disabled in Settings.`
      );
    }
    if (
      line.taxTreatment === "goods_mrp" &&
      typeof line.mrpPaise === "number" &&
      line.mrpPaise > 0 &&
      line.unitPricePaise > line.mrpPaise
    ) {
      const msg = `MRP_WARNING (${line.description}): Selling price ₹${(line.unitPricePaise / 100).toFixed(2)} exceeds printed MRP ₹${(line.mrpPaise / 100).toFixed(2)}. TODO: CONFIRM WITH CA: selling above the printed price, legal metrology rules.`;
      warnings.push(msg);
    }
  }

  // 2. Compute gross before discount and allocate discount proportionally to allowed treatments
  const lineGrosses = input.lines.map(l => Math.max(0, Math.round(l.unitPricePaise * l.quantity)));
  const totalDiscountRequested = Math.max(0, Math.round(input.discountPaise || 0));
  const eligibleIndices = input.lines
    .map((l, idx) => (settings.discountAllowedTreatments.includes(l.taxTreatment!) ? idx : -1))
    .filter(idx => idx >= 0);
  const eligibleGrossSum = eligibleIndices.reduce((acc, idx) => acc + lineGrosses[idx], 0);
  const effectiveDiscountTotal = Math.min(totalDiscountRequested, eligibleGrossSum);

  const lineDiscounts = new Array<number>(input.lines.length).fill(0);
  if (effectiveDiscountTotal > 0 && eligibleGrossSum > 0) {
    let allocated = 0;
    for (let i = 0; i < eligibleIndices.length; i++) {
      const idx = eligibleIndices[i];
      if (i === eligibleIndices.length - 1) {
        lineDiscounts[idx] = Math.max(0, effectiveDiscountTotal - allocated);
      } else {
        const share = Math.round((lineGrosses[idx] * effectiveDiscountTotal) / eligibleGrossSum);
        lineDiscounts[idx] = Math.min(lineGrosses[idx], share);
        allocated += lineDiscounts[idx];
      }
    }
    explanation.push(
      `Discount ₹${(effectiveDiscountTotal / 100).toFixed(2)} spread proportionally across ${eligibleIndices.length} eligible line(s).`
    );
  }

  // 3. Calculate per-line tax
  let exemptValuePaise = 0;
  let nilRatedValuePaise = 0;
  let nonGstValuePaise = 0;

  const computedLines: GroupedTaxLineResult[] = input.lines.map((line, idx) => {
    const treatment = line.taxTreatment!;
    const grossBeforeDiscount = lineGrosses[idx];
    const discountPaise = lineDiscounts[idx];
    const netLineBase = Math.max(0, grossBeforeDiscount - discountPaise);
    const isExemptOrNonGst = treatment === "exempt_nil" || treatment === "non_gst_pass_through";
    const ratePercent = isExemptOrNonGst ? 0 : Math.max(0, Number(line.ratePercent || 0));
    const isInclusive = treatment === "goods_mrp" ? true : Boolean(line.isInclusive);

    let taxablePaise = netLineBase;
    let totalTaxPaise = 0;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    let cgstPercent = isInterState ? 0 : ratePercent / 2;
    let sgstPercent = isInterState ? 0 : ratePercent / 2;
    let igstPercent = isInterState ? ratePercent : 0;

    if (isExemptOrNonGst || ratePercent === 0) {
      if (treatment === "non_gst_pass_through") {
        nonGstValuePaise += netLineBase;
      } else if (treatment === "exempt_nil") {
        exemptValuePaise += netLineBase;
      } else {
        nilRatedValuePaise += netLineBase;
      }
    } else if (isInclusive) {
      taxablePaise = Math.round((netLineBase * 100) / (100 + ratePercent));
      totalTaxPaise = Math.max(0, netLineBase - taxablePaise);
      if (isInterState) {
        igstPaise = totalTaxPaise;
      } else {
        cgstPaise = Math.floor(totalTaxPaise / 2);
        sgstPaise = totalTaxPaise - cgstPaise;
      }
    } else {
      const split = splitGstAmount(netLineBase, ratePercent, isInterState);
      cgstPaise = split.cgstPaise;
      sgstPaise = split.sgstPaise;
      igstPaise = split.igstPaise;
      totalTaxPaise = split.totalTaxPaise;
      cgstPercent = split.cgstPercent;
      sgstPercent = split.sgstPercent;
      igstPercent = split.igstPercent;
    }

    const totalAmountPaise = taxablePaise + totalTaxPaise;
    const sectionKey = resolveSectionKey(line, mode);
    const mrpWarning =
      treatment === "goods_mrp" && line.mrpPaise && line.unitPricePaise > line.mrpPaise
        ? `Above MRP (₹${(line.mrpPaise / 100).toFixed(2)}) — TODO: CONFIRM WITH CA`
        : null;

    const formulaText = isExemptOrNonGst
      ? `${treatment === "non_gst_pass_through" ? "Non-GST" : "Exempt"}: ₹${(netLineBase / 100).toFixed(2)} @ 0% = ₹0.00 tax`
      : isInclusive
      ? `Inclusive ₹${(netLineBase / 100).toFixed(2)} ÷ (1 + ${ratePercent}%) = Taxable ₹${(taxablePaise / 100).toFixed(2)} + Tax ₹${(totalTaxPaise / 100).toFixed(2)}`
      : `Exclusive ₹${(taxablePaise / 100).toFixed(2)} × ${ratePercent}% = Tax ₹${(totalTaxPaise / 100).toFixed(2)}`;

    explanation.push(`${line.description} [${treatment}]: ${formulaText}`);

    return {
      id: line.id,
      description: line.description,
      subtitle: line.subtitle,
      sectionKey,
      taxTreatment: treatment,
      taxCategoryId: line.taxCategoryId || null,
      hsnSacCode: line.hsnSacCode || "",
      ratePercent,
      unitPricePaise: line.unitPricePaise,
      quantity: line.quantity,
      grossBeforeDiscountPaise: grossBeforeDiscount,
      discountPaise,
      taxablePaise,
      cgstPercent,
      sgstPercent,
      igstPercent,
      cgstPaise,
      sgstPaise,
      igstPaise,
      totalTaxPaise,
      totalAmountPaise,
      isInclusive,
      mrpPaise: line.mrpPaise ?? null,
      mrpWarning,
      exemptReason: line.exemptReason ?? null,
      formulaText
    };
  });

  // 4. Service Charge (applies only to allowed treatments)
  const scEligibleTaxable = computedLines
    .filter(l => settings.serviceChargeAllowedTreatments.includes(l.taxTreatment))
    .reduce((acc, l) => acc + l.taxablePaise, 0);

  let serviceChargePaise = 0;
  if (typeof input.serviceChargePaise === "number" && input.serviceChargePaise > 0 && scEligibleTaxable > 0) {
    serviceChargePaise = Math.round(input.serviceChargePaise);
  } else if ((input.serviceChargePercent ?? settings.serviceChargePercent) > 0 && scEligibleTaxable > 0) {
    const pct = input.serviceChargePercent ?? settings.serviceChargePercent;
    serviceChargePaise = Math.round((scEligibleTaxable * pct) / 100);
  }

  let serviceChargeTaxPaise = 0;
  let scCgst = 0;
  let scSgst = 0;
  let scIgst = 0;
  const scRate = input.serviceChargeRatePercent ?? 5;
  if (serviceChargePaise > 0 && scRate > 0) {
    const scSplit = splitGstAmount(serviceChargePaise, scRate, isInterState);
    serviceChargeTaxPaise = scSplit.totalTaxPaise;
    scCgst = scSplit.cgstPaise;
    scSgst = scSplit.sgstPaise;
    scIgst = scSplit.igstPaise;
    explanation.push(
      `Service Charge ₹${(serviceChargePaise / 100).toFixed(2)} (on allowed treatments) × ${scRate}% = Tax ₹${(serviceChargeTaxPaise / 100).toFixed(2)}`
    );
  }

  // 5. Tips (never taxed)
  const tipPaise = Math.max(0, Math.round(input.tipPaise || 0));
  if (tipPaise > 0) {
    explanation.push(`Tip ₹${(tipPaise / 100).toFixed(2)}: Never taxed (0%).`);
  }

  // 6. Group into sections & aggregate per-rate rows
  const sectionOrder: BillSectionKey[] =
    mode === "restaurant_bill"
      ? ["restaurant_service", "goods_mrp", "exempt_non_gst"]
      : ["accommodation", "restaurant_service", "goods_mrp", "services_extras", "exempt_non_gst"];

  const aggregateByRate = (items: GroupedTaxLineResult[], includeServiceCharge = false): RateTaxRow[] => {
    const map = new Map<number, RateTaxRow>();
    const addRow = (
      rate: number,
      taxable: number,
      cgst: number,
      sgst: number,
      igst: number,
      totTax: number
    ) => {
      const existing = map.get(rate);
      if (existing) {
        existing.taxablePaise += taxable;
        existing.cgstPaise += cgst;
        existing.sgstPaise += sgst;
        existing.igstPaise += igst;
        existing.totalTaxPaise += totTax;
      } else {
        map.set(rate, {
          ratePercent: rate,
          cgstPercent: isInterState ? 0 : rate / 2,
          sgstPercent: isInterState ? 0 : rate / 2,
          igstPercent: isInterState ? rate : 0,
          taxablePaise: taxable,
          cgstPaise: cgst,
          sgstPaise: sgst,
          igstPaise: igst,
          totalTaxPaise: totTax
        });
      }
    };
    for (const it of items) {
      addRow(it.ratePercent, it.taxablePaise, it.cgstPaise, it.sgstPaise, it.igstPaise, it.totalTaxPaise);
    }
    if (includeServiceCharge && serviceChargePaise > 0) {
      addRow(scRate, serviceChargePaise, scCgst, scSgst, scIgst, serviceChargeTaxPaise);
    }
    return Array.from(map.values()).sort((a, b) => a.ratePercent - b.ratePercent);
  };

  const sections: BillSectionGroup[] = [];
  for (const key of sectionOrder) {
    const items = computedLines.filter(l => l.sectionKey === key);
    if (items.length === 0) continue;
    const subtotalTaxablePaise = items.reduce((acc, l) => acc + l.taxablePaise, 0);
    const totalTaxPaise = items.reduce((acc, l) => acc + l.totalTaxPaise, 0);
    const sectionTotalPaise = items.reduce((acc, l) => acc + l.totalAmountPaise, 0);
    sections.push({
      sectionKey: key,
      heading: getSectionHeading(key, mode),
      items,
      subtotalTaxablePaise,
      subtotalGrossPaise: sectionTotalPaise,
      totalTaxPaise,
      sectionTotalPaise,
      taxByRate: aggregateByRate(items, false)
    });
  }

  const taxSummaryByRate = aggregateByRate(computedLines, true);
  const subtotalTaxablePaise =
    computedLines.reduce((acc, l) => acc + l.taxablePaise, 0) + serviceChargePaise;
  const cgstTotalPaise = computedLines.reduce((acc, l) => acc + l.cgstPaise, 0) + scCgst;
  const sgstTotalPaise = computedLines.reduce((acc, l) => acc + l.sgstPaise, 0) + scSgst;
  const igstTotalPaise = computedLines.reduce((acc, l) => acc + l.igstPaise, 0) + scIgst;
  const totalTaxPaise = cgstTotalPaise + sgstTotalPaise + igstTotalPaise;
  const unroundedGrandTotalPaise = subtotalTaxablePaise + totalTaxPaise + tipPaise;
  const roundingMode = input.roundingMode || "nearest_rupee";
  const grandTotalPaise =
    roundingMode === "nearest_rupee"
      ? Math.round(unroundedGrandTotalPaise / 100) * 100
      : unroundedGrandTotalPaise;
  const roundOffPaise = grandTotalPaise - unroundedGrandTotalPaise;

  return {
    sections,
    lines: computedLines,
    taxSummaryByRate,
    subtotalTaxablePaise,
    discountPaise: effectiveDiscountTotal,
    serviceChargePaise,
    serviceChargeTaxPaise,
    tipPaise,
    exemptValuePaise,
    nilRatedValuePaise,
    nonGstValuePaise,
    cgstTotalPaise,
    sgstTotalPaise,
    igstTotalPaise,
    totalTaxPaise,
    unroundedGrandTotalPaise,
    roundOffPaise,
    grandTotalPaise,
    warnings,
    explanation
  };
}
