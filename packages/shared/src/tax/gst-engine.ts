// Shared GST Tax Engine for Coastal View OS
// Supports Regular, Composition, Unregistered, Accommodation Slabs, SAC/HSN Codes, Inclusive/Exclusive Pricing, and Indian FY sequences.

export type GstRegistrationType = "regular" | "composition" | "unregistered";
export type PricingMode = "exclusive" | "inclusive";
export type RoundingPolicy = "line" | "invoice";

export interface GstTaxCategory {
  id: string;
  name: string;
  sac_code: string; // e.g. "996311" [CONFIRM WITH CA]
  description?: string;
  default_rate_percent: number;
  cgst_percent: number;
  sgst_percent: number;
  igst_percent: number;
  cess_percent?: number;
  itc_eligible: boolean;
  is_exempt: boolean;
  effective_from: string; // ISO String
  effective_to?: string | null;
}

export interface AccommodationSlabRule {
  id: string;
  from_amount_paise: number; // e.g. 0
  to_amount_paise: number | null; // e.g. 700000 or null for above
  rate_percent: number; // e.g. 5% or 12%
  is_exempt: boolean;
  effective_from: string; // ISO String
  effective_to?: string | null; // null if active
  notes?: string;
}

export interface GstEngineConfig {
  registrationType: GstRegistrationType;
  propertyGstin: string;
  restaurantGstin?: string;
  stateCode: string; // e.g. "19"
  igstEnabled: boolean; // default false [CONFIRM WITH CA]
  defaultPricingMode: PricingMode;
  roundingPolicy: RoundingPolicy;
  invoicePrefix: string; // default "CV/"
  compositionDisclaimer?: string;
}

export interface TaxLineInput {
  id?: string;
  description: string;
  categoryId: string; // e.g. "accommodation", "restaurant_food", "laundry"
  unitPricePaise: number;
  quantity: number;
  isInclusive?: boolean;
  itemOverridePercent?: number | null;
  // Evaluated per room per night for accommodation slabs
  declaredTariffPerRoomPerNightPaise?: number;
}

export interface TaxLineResult {
  id?: string;
  description: string;
  sacCode: string;
  unitPricePaise: number;
  quantity: number;
  isInclusive: boolean;
  ratePercent: number;
  taxableAmountPaise: number;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalTaxPaise: number;
  totalAmountPaise: number;
  appliedGstin: string;
}

export interface TaxCalculationResult {
  registrationType: GstRegistrationType;
  documentTitle: "TAX INVOICE" | "BILL OF SUPPLY";
  isInterState: boolean;
  subtotalTaxablePaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  cessTotalPaise: number;
  totalTaxPaise: number;
  unroundedGrandTotalPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  lines: TaxLineResult[];
  disclaimer?: string;
}

// Indian GSTIN State Codes
export const INDIAN_GST_STATES: Record<string, string> = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "25": "Daman and Diu",
  "26": "Dadra & Nagar Haveli and Daman & Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman & Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh (New)",
  "38": "Ladakh",
  "97": "Other Territory",
  "99": "Centre Jurisdiction"
};

const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Calculates the GST check digit using the standard Indian Modulo-36 algorithm.
 */
export function calculateGstCheckDigit(gstin14: string): string {
  if (gstin14.length !== 14) {
    throw new Error("Input must be exactly 14 characters to compute GST check digit");
  }
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const val = GST_CHARS.indexOf(gstin14[i].toUpperCase());
    if (val === -1) {
      throw new Error(`Invalid character '${gstin14[i]}' in GSTIN`);
    }
    const factor = (i % 2 === 0) ? 1 : 2;
    const prod = val * factor;
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  const checkCode = (36 - (sum % 36)) % 36;
  return GST_CHARS[checkCode];
}

export interface GstinValidationResult {
  isValid: boolean;
  error?: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  entityNumber?: string;
  checkDigit?: string;
}

/**
 * Validates a 15-character GSTIN (length, regex, state code, embedded PAN, and checksum).
 */
export function validateGSTIN(gstin: string): GstinValidationResult {
  if (!gstin) {
    return { isValid: false, error: "GSTIN is required" };
  }
  const clean = gstin.trim().toUpperCase();
  if (clean.length !== 15) {
    return { isValid: false, error: `GSTIN must be exactly 15 characters (received ${clean.length})` };
  }

  const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  if (!gstinRegex.test(clean)) {
    return { isValid: false, error: "GSTIN format is invalid (expected 2 digits state code + 10 chars PAN + entity + Z + check digit)" };
  }

  const stateCode = clean.slice(0, 2);
  const stateName = INDIAN_GST_STATES[stateCode];
  if (!stateName) {
    return { isValid: false, error: `Invalid GST state code: '${stateCode}'` };
  }

  const pan = clean.slice(2, 12);
  const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
  if (!panRegex.test(pan)) {
    return { isValid: false, error: `Embedded PAN '${pan}' is invalid` };
  }

  const gstin14 = clean.slice(0, 14);
  const expectedCheck = calculateGstCheckDigit(gstin14);
  const actualCheck = clean[14];

  if (actualCheck !== expectedCheck) {
    return {
      isValid: false,
      error: `Invalid GSTIN check digit '${actualCheck}'. Expected '${expectedCheck}'.`
    };
  }

  return {
    isValid: true,
    stateCode,
    stateName,
    pan,
    entityNumber: clean[12],
    checkDigit: actualCheck
  };
}

/**
 * Validates an invoice number prefix to ensure total invoice number length does not exceed 16 characters.
 * Format: {prefix}{shortFY}/{sequence} -> e.g. CV/26-27/000001 (15 chars)
 */
export function validateInvoicePrefix(prefix: string): { isValid: boolean; error?: string; example: string } {
  const clean = prefix.trim();
  const exampleSeq = "000001"; // 6 digits
  const exampleFy = "26-27"; // 5 chars + slash = 6
  // prefix might end with '/' or not
  const normalizedPrefix = clean.endsWith("/") ? clean : `${clean}/`;
  const example = `${normalizedPrefix}${exampleFy}/${exampleSeq}`;

  if (example.length > 16) {
    return {
      isValid: false,
      error: `Prefix '${clean}' results in invoice number '${example}' (${example.length} chars). Maximum allowed by GST rule is 16 characters.`,
      example
    };
  }

  return { isValid: true, example };
}

/**
 * Calculates Indian short FY string (e.g. "26-27").
 */
export function getShortFinancialYear(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0 is January, 3 is April
  if (month >= 3) {
    const curYearShort = year.toString().slice(-2);
    const nextYearShort = (year + 1).toString().slice(-2);
    return `${curYearShort}-${nextYearShort}`;
  } else {
    const prevYearShort = (year - 1).toString().slice(-2);
    const curYearShort = year.toString().slice(-2);
    return `${prevYearShort}-${curYearShort}`;
  }
}

/**
 * Resolves the applicable accommodation slab tax rate for a room based on its declared tariff per room per night.
 */
export function resolveAccommodationSlabRate(
  tariffPaise: number,
  slabs: AccommodationSlabRule[],
  asOfDate: Date = new Date()
): { ratePercent: number; isExempt: boolean; ruleId?: string } {
  const asOfIso = asOfDate.toISOString();
  
  // Find active rules as of date
  const activeSlabs = slabs.filter(s => {
    const afterStart = !s.effective_from || s.effective_from <= asOfIso;
    const beforeEnd = !s.effective_to || s.effective_to >= asOfIso;
    return afterStart && beforeEnd;
  });

  // Match slab range
  for (const slab of activeSlabs) {
    const minOk = tariffPaise >= slab.from_amount_paise;
    const maxOk = slab.to_amount_paise === null || tariffPaise <= slab.to_amount_paise;
    if (minOk && maxOk) {
      return {
        ratePercent: slab.is_exempt ? 0 : slab.rate_percent,
        isExempt: slab.is_exempt,
        ruleId: slab.id
      };
    }
  }

  // Default fallback if no slab matched
  return { ratePercent: 5, isExempt: false };
}

/**
 * Universal Tax Calculator for Coastal View OS.
 * Computes line-by-line and aggregate taxes according to registration type, slabs, overrides, and inclusive/exclusive rules.
 */
export function computeGstTaxes(
  items: TaxLineInput[],
  config: GstEngineConfig,
  categories: GstTaxCategory[],
  accommodationSlabs: AccommodationSlabRule[],
  destinationStateCode?: string,
  asOfDate: Date = new Date()
): TaxCalculationResult {
  const isComposition = config.registrationType === "composition";
  const isUnregistered = config.registrationType === "unregistered";
  const isTaxFreeRegistration = isComposition || isUnregistered;

  const documentTitle = isTaxFreeRegistration ? "BILL OF SUPPLY" : "TAX INVOICE";

  // Check intra-state vs inter-state
  // Immovable hotel property is supplied at the property location
  // Default is intra-state (CGST + SGST) unless IGST is explicitly enabled and customer is from another state
  const isInterState = Boolean(
    config.igstEnabled &&
    destinationStateCode &&
    destinationStateCode !== config.stateCode
  );

  const appliedPropertyGstin = config.propertyGstin || "";
  const appliedRestaurantGstin = config.restaurantGstin || appliedPropertyGstin;

  const resultLines: TaxLineResult[] = [];
  let subtotalTaxablePaise = 0;
  let cgstTotalPaise = 0;
  let sgstTotalPaise = 0;
  let igstTotalPaise = 0;
  let cessTotalPaise = 0;
  let unroundedGrandTotalPaise = 0;

  for (const item of items) {
    const isInclusive = item.isInclusive !== undefined ? item.isInclusive : (config.defaultPricingMode === "inclusive");
    const rawTotalPaise = Math.round(item.unitPricePaise * item.quantity);

    // 1. Resolve rate & SAC
    let ratePercent = 0;
    let sacCode = "999799"; // default other
    let isExempt = false;

    const category = categories.find(c => c.id === item.categoryId);
    if (category) {
      sacCode = category.sac_code || sacCode;
      ratePercent = category.default_rate_percent;
      isExempt = category.is_exempt;
    }

    // Accommodation category special slab resolution
    // TODO: CONFIRM WITH CA: slab basis for hourly stays (currently evaluated on the amount charged for the stay)
    if (
      item.categoryId === "accommodation" ||
      item.categoryId === "extra_bed" ||
      item.categoryId === "driver_room" ||
      item.categoryId === "hourly_stay"
    ) {
      const tariffToTest = item.declaredTariffPerRoomPerNightPaise !== undefined
        ? item.declaredTariffPerRoomPerNightPaise
        : item.categoryId === "hourly_stay"
        ? item.unitPricePaise * item.quantity
        : item.unitPricePaise;

      const slabMatch = resolveAccommodationSlabRate(tariffToTest, accommodationSlabs, asOfDate);
      ratePercent = slabMatch.ratePercent;
      isExempt = slabMatch.isExempt;
    }

    // Item-level override takes precedence over categories and slabs
    if (item.itemOverridePercent !== undefined && item.itemOverridePercent !== null) {
      ratePercent = item.itemOverridePercent;
      isExempt = ratePercent === 0;
    }

    // Under Composition or Unregistered, all tax rates are 0% on documents
    if (isTaxFreeRegistration || isExempt) {
      ratePercent = 0;
    }

    // 2. Compute taxable amount and tax breakdown
    let taxableAmountPaise = 0;
    let lineCgstPaise = 0;
    let lineSgstPaise = 0;
    let lineIgstPaise = 0;
    let lineTotalTaxPaise = 0;
    let lineTotalAmountPaise = 0;

    let cgstPercent = 0;
    let sgstPercent = 0;
    let igstPercent = 0;

    if (ratePercent > 0) {
      if (isInterState) {
        igstPercent = ratePercent;
      } else {
        cgstPercent = ratePercent / 2;
        sgstPercent = ratePercent / 2;
      }
    }

    if (isInclusive && ratePercent > 0) {
      // Inclusive: rawTotalPaise includes tax
      taxableAmountPaise = Math.round(rawTotalPaise / (1 + (ratePercent / 100)));
      lineTotalTaxPaise = rawTotalPaise - taxableAmountPaise;

      if (isInterState) {
        lineIgstPaise = lineTotalTaxPaise;
      } else {
        lineCgstPaise = Math.round(lineTotalTaxPaise / 2);
        lineSgstPaise = lineTotalTaxPaise - lineCgstPaise;
      }
      lineTotalAmountPaise = rawTotalPaise;
    } else {
      // Exclusive: rawTotalPaise is taxable amount
      taxableAmountPaise = rawTotalPaise;
      if (ratePercent > 0) {
        if (isInterState) {
          lineIgstPaise = Math.round((taxableAmountPaise * igstPercent) / 100);
          lineTotalTaxPaise = lineIgstPaise;
        } else {
          lineCgstPaise = Math.round((taxableAmountPaise * cgstPercent) / 100);
          lineSgstPaise = Math.round((taxableAmountPaise * sgstPercent) / 100);
          lineTotalTaxPaise = lineCgstPaise + lineSgstPaise;
        }
      }
      lineTotalAmountPaise = taxableAmountPaise + lineTotalTaxPaise;
    }

    const appliedGstin = item.categoryId.startsWith("restaurant") || item.categoryId === "beverages"
      ? appliedRestaurantGstin
      : appliedPropertyGstin;

    resultLines.push({
      id: item.id,
      description: item.description,
      sacCode,
      unitPricePaise: item.unitPricePaise,
      quantity: item.quantity,
      isInclusive,
      ratePercent,
      taxableAmountPaise,
      cgstPercent,
      sgstPercent,
      igstPercent,
      cgstPaise: lineCgstPaise,
      sgstPaise: lineSgstPaise,
      igstPaise: lineIgstPaise,
      cessPaise: 0,
      totalTaxPaise: lineTotalTaxPaise,
      totalAmountPaise: lineTotalAmountPaise,
      appliedGstin
    });

    subtotalTaxablePaise += taxableAmountPaise;
    cgstTotalPaise += lineCgstPaise;
    sgstTotalPaise += lineSgstPaise;
    igstTotalPaise += lineIgstPaise;
    unroundedGrandTotalPaise += lineTotalAmountPaise;
  }

  const totalTaxPaise = cgstTotalPaise + sgstTotalPaise + igstTotalPaise + cessTotalPaise;

  // Round off to nearest Rupee (100 paise)
  // e.g., 1386000 paise -> roundOff = 0, grandTotal = 1386000
  // e.g., 553572 paise -> roundOff = -72 or +28 -> nearest 100 paise
  const roundedGrandTotalPaise = Math.round(unroundedGrandTotalPaise / 100) * 100;
  const roundOffPaise = roundedGrandTotalPaise - unroundedGrandTotalPaise;

  let compositionDisclaimer = undefined;
  if (isComposition) {
    compositionDisclaimer = config.compositionDisclaimer || "Composition taxable person, not eligible to collect tax on supplies.";
  }

  return {
    registrationType: config.registrationType,
    documentTitle,
    isInterState,
    subtotalTaxablePaise,
    cgstTotalPaise,
    sgstTotalPaise,
    igstTotalPaise,
    cessTotalPaise,
    totalTaxPaise,
    unroundedGrandTotalPaise,
    roundOffPaise,
    grandTotalPaise: roundedGrandTotalPaise,
    lines: resultLines,
    disclaimer: compositionDisclaimer
  };
}
