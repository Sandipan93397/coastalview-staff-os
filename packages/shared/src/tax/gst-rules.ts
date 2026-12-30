/**
 * Shared hospitality GST slab rules and tax breakdown helpers.
 * Threshold: tariffs > ₹7,000/night (700000 paise) attract 18% GST;
 * tariffs <= ₹7,000/night attract 5% GST.
 */

export const ACCOMMODATION_GST_THRESHOLD_PAISE = 700000;

export type GstRateMode = "auto" | "5" | "12" | "18" | "0";

export interface GstTaxSplit {
  ratePercent: number;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
}

export interface InvoiceTaxSummaryRow {
  ratePercent: number;
  cgstPercent: number;
  sgstPercent: number;
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise?: number;
  totalTaxPaise: number;
}

/**
 * Parse an explicit GST override or UI mode ("auto" | "5" | "12" | "18" | "0")
 * into a fixed percentage or null when automatic slab resolution should apply.
 */
export function parseGstOverridePercent(
  gstMode?: GstRateMode | string | null,
  gstOverridePercent?: number | null
): number | null {
  if (typeof gstOverridePercent === "number" && Number.isFinite(gstOverridePercent) && gstOverridePercent >= 0) {
    return gstOverridePercent;
  }
  if (gstMode && gstMode !== "auto") {
    const parsed = Number(gstMode);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return null;
}

/**
 * Returns true when tax is explicitly toggled OFF ("Without GST" / 0% Exempt).
 */
export function isWithoutGstMode(
  gstMode?: GstRateMode | string | null,
  gstOverridePercent?: number | null
): boolean {
  if (gstOverridePercent === 0) return true;
  if (gstMode === "0") return true;
  const parsed = parseGstOverridePercent(gstMode, gstOverridePercent);
  return parsed === 0;
}

/**
 * Normalize raw mode or numeric override into canonical GstRateMode.
 */
export function normalizeGstRateMode(
  gstMode?: GstRateMode | string | null,
  gstOverridePercent?: number | null
): GstRateMode {
  if (gstOverridePercent === 0 || gstMode === "0") return "0";
  if (gstOverridePercent === 5 || gstMode === "5") return "5";
  if (gstOverridePercent === 12 || gstMode === "12") return "12";
  if (gstOverridePercent === 18 || gstMode === "18") return "18";
  return "auto";
}

/**
 * Returns true when an invoice / print document was issued in "Without GST" mode
 * and must suppress GSTIN numbers, GST invoice titles, and tax breakdown blocks.
 */
export function isWithoutGstInvoice(inv?: {
  isWithoutGst?: boolean;
  is_without_gst?: boolean;
  gstRateMode?: GstRateMode | string | null;
  gst_rate_mode?: GstRateMode | string | null;
  registrationType?: string | null;
  registration_type?: string | null;
  documentType?: string | null;
  hotel?: { gstin?: string | null };
  hotelGstin?: string | null;
  hotel_gstin?: string | null;
  subtotalPaise?: number;
  subtotal_paise?: number;
  cgstPaise?: number;
  cgst_paise?: number;
  sgstPaise?: number;
  sgst_paise?: number;
  igstPaise?: number;
  igst_paise?: number;
  items?: Array<{ taxRatePercent?: number; taxTreatment?: string | null }>;
  taxBreakdown?: Array<{ ratePercent?: number; totalTaxPaise?: number }>;
  [key: string]: any;
} | null): boolean {
  if (!inv) return false;
  if (inv.isWithoutGst === true || inv.is_without_gst === true) return true;
  const mode = inv.gstRateMode ?? inv.gst_rate_mode;
  if (mode === "0") return true;
  if (inv.hotel && !inv.hotel.gstin) return true;
  if (inv.hotelGstin === "" || inv.hotel_gstin === "") return true;

  // Backward-compatible detection for previously issued 0%-GST hotel/group invoices
  const regType = inv.registrationType ?? inv.registration_type;
  const docType = inv.documentType;
  if (
    regType !== "composition" &&
    regType !== "unregistered" &&
    docType !== "bill_of_supply" &&
    docType !== "proforma" &&
    docType !== "restaurant_bill"
  ) {
    const subtotal = Number(inv.subtotalPaise ?? inv.subtotal_paise ?? 0);
    const totalTax =
      Number(inv.cgstPaise ?? inv.cgst_paise ?? 0) +
      Number(inv.sgstPaise ?? inv.sgst_paise ?? 0) +
      Number(inv.igstPaise ?? inv.igst_paise ?? 0);
    if (subtotal > 0 && totalTax === 0) {
      if (
        Array.isArray(inv.items) &&
        inv.items.length > 0 &&
        inv.items.every(
          it =>
            typeof it.taxRatePercent === "number" &&
            it.taxRatePercent === 0 &&
            it.taxTreatment !== "exempt_nil" &&
            it.taxTreatment !== "non_gst_pass_through"
        )
      ) {
        return true;
      }
      if (
        Array.isArray(inv.taxBreakdown) &&
        inv.taxBreakdown.length > 0 &&
        inv.taxBreakdown.every(tb => Number(tb.ratePercent ?? -1) === 0 && Number(tb.totalTaxPaise ?? 0) === 0)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Resolve effective accommodation GST percent for a per-room per-night tariff.
 * Auto mode: <= ₹7,000 (700000 paise) -> 5%, > ₹7,000 -> 18%.
 */
export function resolveAccommodationGstRateFromTariff(
  tariffPerNightPaise: number,
  gstMode?: GstRateMode | string | null,
  gstOverridePercent?: number | null
): number {
  const override = parseGstOverridePercent(gstMode, gstOverridePercent);
  if (override !== null) {
    return override;
  }
  return tariffPerNightPaise > ACCOMMODATION_GST_THRESHOLD_PAISE ? 18 : 5;
}

/**
 * Split a taxable amount and GST rate into CGST+SGST (intra-state) or IGST (inter-state).
 */
export function splitGstAmount(
  taxablePaise: number,
  ratePercent: number,
  isInterState = false
): GstTaxSplit {
  const safeTaxable = Math.max(0, Math.round(taxablePaise));
  const safeRate = Math.max(0, ratePercent);
  if (safeRate === 0 || safeTaxable === 0) {
    return {
      ratePercent: safeRate,
      cgstPercent: isInterState ? 0 : safeRate / 2,
      sgstPercent: isInterState ? 0 : safeRate / 2,
      igstPercent: isInterState ? safeRate : 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0
    };
  }
  if (isInterState) {
    const igstPaise = Math.round((safeTaxable * safeRate) / 100);
    return {
      ratePercent: safeRate,
      cgstPercent: 0,
      sgstPercent: 0,
      igstPercent: safeRate,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise,
      totalTaxPaise: igstPaise
    };
  }
  const halfRate = safeRate / 2;
  const cgstPaise = Math.round((safeTaxable * halfRate) / 100);
  const sgstPaise = Math.round((safeTaxable * halfRate) / 100);
  return {
    ratePercent: safeRate,
    cgstPercent: halfRate,
    sgstPercent: halfRate,
    igstPercent: 0,
    cgstPaise,
    sgstPaise,
    igstPaise: 0,
    totalTaxPaise: cgstPaise + sgstPaise
  };
}

/**
 * Build rate-grouped GST breakdown rows from invoice line items, falling back
 * to invoice-level tax totals if legacy items lack per-line tax metadata.
 */
export function buildTaxBreakdownFromInvoice(
  items: Array<{
    amountPaise: number;
    taxRatePercent?: number;
    cgstPaise?: number;
    sgstPaise?: number;
    igstPaise?: number;
  }>,
  totals?: {
    subtotalPaise?: number;
    cgstPaise?: number;
    sgstPaise?: number;
    igstPaise?: number;
  }
): InvoiceTaxSummaryRow[] {
  const groups = new Map<number, InvoiceTaxSummaryRow>();
  const hasExplicitLineTax = items.some(it => typeof it.taxRatePercent === "number");

  if (items.length > 0 && hasExplicitLineTax) {
    for (const item of items) {
      const rate = typeof item.taxRatePercent === "number" ? item.taxRatePercent : 5;
      const half = rate / 2;
      const cgst = typeof item.cgstPaise === "number"
        ? item.cgstPaise
        : Math.round((item.amountPaise * half) / 100);
      const sgst = typeof item.sgstPaise === "number"
        ? item.sgstPaise
        : Math.round((item.amountPaise * half) / 100);
      const igst = typeof item.igstPaise === "number" ? item.igstPaise : 0;

      const existing = groups.get(rate);
      if (existing) {
        existing.taxableAmountPaise += item.amountPaise;
        existing.cgstPaise += cgst;
        existing.sgstPaise += sgst;
        existing.igstPaise = (existing.igstPaise || 0) + igst;
        existing.totalTaxPaise = existing.cgstPaise + existing.sgstPaise + (existing.igstPaise || 0);
      } else {
        groups.set(rate, {
          ratePercent: rate,
          cgstPercent: igst > 0 && cgst === 0 ? 0 : half,
          sgstPercent: igst > 0 && sgst === 0 ? 0 : half,
          taxableAmountPaise: item.amountPaise,
          cgstPaise: cgst,
          sgstPaise: sgst,
          igstPaise: igst,
          totalTaxPaise: cgst + sgst + igst
        });
      }
    }
    return Array.from(groups.values())
      .filter(r => r.taxableAmountPaise > 0 || r.totalTaxPaise > 0)
      .sort((a, b) => a.ratePercent - b.ratePercent);
  }

  const subtotal = totals?.subtotalPaise ?? items.reduce((s, i) => s + i.amountPaise, 0);
  const cgst = totals?.cgstPaise ?? 0;
  const sgst = totals?.sgstPaise ?? 0;
  const igst = totals?.igstPaise ?? 0;
  const totalTax = cgst + sgst + igst;
  if (totalTax <= 0) {
    return [];
  }
  const inferredRate = subtotal > 0 ? Math.round(((totalTax / subtotal) * 100) * 100) / 100 : 5;
  const cleanRate = Math.abs(inferredRate - Math.round(inferredRate)) < 0.1
    ? Math.round(inferredRate)
    : inferredRate;
  const halfRate = Math.round((cleanRate / 2) * 100) / 100;
  return [
    {
      ratePercent: cleanRate,
      cgstPercent: igst > 0 && cgst === 0 ? 0 : halfRate,
      sgstPercent: igst > 0 && sgst === 0 ? 0 : halfRate,
      taxableAmountPaise: subtotal,
      cgstPaise: cgst,
      sgstPaise: sgst,
      igstPaise: igst,
      totalTaxPaise: totalTax
    }
  ];
}
