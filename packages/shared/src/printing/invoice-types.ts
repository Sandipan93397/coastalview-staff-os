/**
 * Types & Data Contracts for Invoice & Document Printing (A4, A5, 80mm)
 */

import type { BillSectionGroup, TaxTreatment } from "../tax/tax-treatment.js";
import type { GstRateMode } from "../tax/gst-rules.js";

export type PrintFormat = "a4" | "a5" | "80mm";

export type DocumentType =
  | "tax_invoice"
  | "advance_receipt"
  | "restaurant_bill"
  | "credit_note"
  | "proforma"
  | "bill_of_supply";

export type PrintLanguage = "en" | "hi" | "both";

export interface PrintInvoiceItem {
  id?: string;
  description: string;
  subtitle?: string;
  ratePaise: number;
  quantity: number;
  amountPaise: number;
  taxRatePercent: number;
  sacCode?: string;
  hsnSacCode?: string;
  taxTreatment?: TaxTreatment;
  mrpPaise?: number | null;
  exemptReason?: string | null;
  category?: "room" | "restaurant" | "service" | "extra";
}

export interface TaxBreakdownLine {
  ratePercent: number;
  cgstPercent: number;
  sgstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  taxableAmountPaise: number;
  totalTaxPaise: number;
}

export interface PrintHotelDetails {
  name: string;
  legalName?: string;
  tagline?: string;
  address: string;
  city?: string;
  state?: string;
  pin?: string;
  phones: string;
  email: string;
  website?: string;
  gstin?: string;
  pan?: string;
  stateCode?: string;
  logoUrl?: string;
  brandColor?: string;
  checkoutTime?: string;
  termsAndConditions?: string;
  footerNote?: string;
}

export interface PrintCustomerDetails {
  name: string;
  companyName?: string;
  mobile?: string;
  email?: string;
  gstin?: string;
  address?: string;
  isMinor?: boolean;
}

export interface PrintStayDetails {
  stayType?: "overnight" | "hourly";
  checkInDate: string; // formatted dd.mm.yyyy or ISO
  checkOutDate: string; // formatted dd.mm.yyyy or ISO
  checkInTime?: string; // e.g. "14:00"
  checkOutTime?: string; // e.g. "17:00"
  hoursBooked?: number;
  nights: number;
  paxCount: number;
  roomsCount: number;
  roomsBreakdown: string; // e.g. "06 Rooms (05 Sea View + 01 Driver)"
}

export interface PrintInvoiceData {
  id?: string;
  documentType: DocumentType;
  documentTitle?: string;
  gstRateMode?: GstRateMode;
  isWithoutGst?: boolean;
  isDuplicate?: boolean;
  invoiceNumber: string;
  invoiceDate: string; // formatted dd.mm.yyyy or ISO
  hotel: PrintHotelDetails;
  customer: PrintCustomerDetails;
  stay?: PrintStayDetails;
  items: PrintInvoiceItem[];
  subtotalPaise: number;
  taxBreakdown: TaxBreakdownLine[];
  guestChargesPaise?: number;
  cancellationChargesPaise?: number;
  advancePaise?: number;
  roundOffPaise?: number;
  totalReceiptPaise: number;
  totalInWords?: string;
  paymentMode?: string;
  upiId?: string;
  tableNumber?: string;
  compositionDisclaimer?: string;
  signatureLabels?: {
    customer?: string;
    manager?: string;
    billSection?: string;
  };
  language?: PrintLanguage;
  compactMode?: boolean;
  groupedSections?: BillSectionGroup[];
  linkedDocumentNumbers?: string[];
  exemptValuePaise?: number;
  nilRatedValuePaise?: number;
  nonGstValuePaise?: number;
  serviceChargePaise?: number;
  tipPaise?: number;
  discountPaise?: number;
  kotNumbers?: string[];
  splitCount?: number;
}

// Translations dictionary for bilingual & Hindi printing
export const PRINT_TRANSLATIONS: Record<string, { en: string; hi: string }> = {
  invoice: { en: "INVOICE", hi: "बिल" },
  gst_invoice: { en: "GST INVOICE", hi: "जीएसटी चालान" },
  tax_invoice: { en: "TAX INVOICE", hi: "कर चालान" },
  bill_of_supply: { en: "BILL OF SUPPLY", hi: "सप्लाई बिल" },
  advance_receipt: { en: "ADVANCE RECEIPT", hi: "अग्रिम रसीद" },
  restaurant_bill: { en: "RESTAURANT BILL", hi: "रेस्टोरेंट बिल" },
  credit_note: { en: "CREDIT NOTE", hi: "क्रेडिट नोट" },
  proforma: { en: "PROFORMA INVOICE", hi: "प्रोफार्मा चालान" },
  customer_name: { en: "Customer Name", hi: "ग्राहक का नाम" },
  invoice_date: { en: "Invoice Date", hi: "चालान तिथि" },
  customer_mobile: { en: "Customer Mobile", hi: "ग्राहक मोबाइल" },
  check_in_date: { en: "Check-In Date", hi: "चेक-इन तिथि" },
  no_of_pax: { en: "No. of Pax", hi: "व्यक्तियों की संख्या" },
  check_out_date: { en: "Check-Out Date", hi: "चेक-आउट तिथि" },
  total_rooms: { en: "Total Rooms", hi: "कुल कमरे" },
  gstin: { en: "GSTIN", hi: "जीएसटीआईएन" },
  customer_gstin: { en: "Customer GSTIN", hi: "ग्राहक जीएसटीआईएन" },
  description: { en: "DESCRIPTION", hi: "विवरण" },
  rate_rs: { en: "RATE (Rs.)", hi: "दर (रु.)" },
  qty: { en: "QTY", hi: "मात्रा" },
  amount_rs: { en: "AMOUNT Rs.", hi: "राशि रु." },
  paise: { en: "P.", hi: "पै." },
  sub_total: { en: "SUB-TOTAL (ACCOMMODATION CHARGES)", hi: "उप-योग (आवास शुल्क)" },
  guest_charges: { en: "GUEST CHARGES (if applicable)", hi: "अतिथि शुल्क (यदि लागू हो)" },
  less_cancellation: { en: "Less : Cancellation Charges", hi: "घटाएं: रद्दीकरण शुल्क" },
  less_advance: { en: "Less : Advance", hi: "घटाएं: अग्रिम" },
  round_off: { en: "Round off", hi: "पूर्णांकन" },
  total_receipt: { en: "TOTAL RECEIPT", hi: "कुल रसीद" },
  words_prefix: { en: "Total Receipt Rupees (in words):", hi: "कुल राशि शब्दों में (रुपये):" },
  customer_sign: { en: "CUSTOMER'S SIGN", hi: "ग्राहक के हस्ताक्षर" },
  manager_sign: { en: "MANAGER", hi: "प्रबंधक" },
  bill_section: { en: "BILL SECTION", hi: "बिल अनुभाग" },
  checkout_time_prefix: { en: "CHECK OUT TIME", hi: "चेक आउट समय" },
  duplicate_copy: { en: "DUPLICATE COPY", hi: "प्रतिलिपि प्रति" },
  not_a_tax_invoice: { en: "NOT A TAX INVOICE", hi: "कर चालान नहीं" }
};
