import { db, InvoiceRecord } from "../../db/client.js";
import {
  PrintInvoiceData,
  PrintInvoiceItem,
  TaxBreakdownLine,
  DocumentType,
  GstRateMode,
  isWithoutGstInvoice
} from "@coastal-view/shared";

/**
 * Maps an InvoiceRecord from the database into the structured PrintInvoiceData contract
 */
export function mapInvoiceRecordToPrintData(
  invoice: InvoiceRecord,
  options: {
    isDuplicate?: boolean;
    format?: "a4" | "a5" | "80mm";
    language?: "en" | "hi" | "both";
  } = {}
): PrintInvoiceData {
  // Determine registration type & document type
  let docType: DocumentType = "tax_invoice";
  if (invoice.registration_type === "composition" || invoice.registration_type === "unregistered") {
    docType = "bill_of_supply";
  }
  const linkedStay = invoice.stay_id ? db.data.stays.find(s => s.id === invoice.stay_id) : undefined;
  const linkedRes = linkedStay && (linkedStay as any).reservation_id
    ? db.findReservationById((linkedStay as any).reservation_id)
    : undefined;
  const linkedRR = linkedStay && (linkedStay as any).reservation_id
    ? (db.data.reservationRooms || []).find(
        rr => rr.reservation_id === (linkedStay as any).reservation_id && rr.room_id === linkedStay.room_id
      )
    : undefined;
  const linkedGroup = (invoice.group_booking_id || (linkedStay as any)?.group_booking_id)
    ? db.data.groupBookings.find(g => g.id === (invoice.group_booking_id || (linkedStay as any)?.group_booking_id))
    : undefined;
  const totalTax = Number(invoice.cgst_paise || 0) + Number(invoice.sgst_paise || 0) + Number(invoice.igst_paise || 0);
  const linkedWithoutGst =
    totalTax === 0 &&
    (isWithoutGstInvoice(linkedStay as any) ||
      isWithoutGstInvoice(linkedRes as any) ||
      isWithoutGstInvoice(linkedRR as any) ||
      isWithoutGstInvoice(linkedGroup as any));
  const withoutGst = isWithoutGstInvoice(invoice) || linkedWithoutGst;
  const gstRateMode: GstRateMode = ((invoice as any).gst_rate_mode as GstRateMode) || (withoutGst ? "0" : "auto");

  // Derive tax breakdown per unique tax rate
  const rateMap = new Map<number, { taxablePaise: number; cgstPaise: number; sgstPaise: number }>();
  
  if (invoice.items && invoice.items.length > 0) {
    for (const item of invoice.items) {
      const rate = item.taxRatePercent || 0;
      const existing = rateMap.get(rate) || { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0 };
      existing.taxablePaise += item.amountPaise || (item as any).taxableAmountPaise || 0;
      existing.cgstPaise += item.cgstPaise || 0;
      existing.sgstPaise += item.sgstPaise || 0;
      rateMap.set(rate, existing);
    }
  }

  const taxBreakdown: TaxBreakdownLine[] = [];
  if (docType !== "bill_of_supply" && !withoutGst) {
    for (const [rate, val] of rateMap.entries()) {
      taxBreakdown.push({
        ratePercent: rate,
        cgstPercent: rate / 2,
        sgstPercent: rate / 2,
        cgstPaise: val.cgstPaise,
        sgstPaise: val.sgstPaise,
        taxableAmountPaise: val.taxablePaise,
        totalTaxPaise: val.cgstPaise + val.sgstPaise
      });
    }
    // If no item tax breakdown was computed but invoice has overall tax
    if (taxBreakdown.length === 0 && ((invoice.cgst_paise || 0) > 0 || (invoice.sgst_paise || 0) > 0)) {
      const totalTax = (invoice.cgst_paise || 0) + (invoice.sgst_paise || 0);
      const rate = (invoice.subtotal_paise || 0) > 0 ? Math.round((totalTax / (invoice.subtotal_paise || 0)) * 100) : 5;
      taxBreakdown.push({
        ratePercent: rate,
        cgstPercent: rate / 2,
        sgstPercent: rate / 2,
        cgstPaise: (invoice.cgst_paise || 0),
        sgstPaise: (invoice.sgst_paise || 0),
        taxableAmountPaise: (invoice.subtotal_paise || 0),
        totalTaxPaise: totalTax
      });
    }
  }

  // Map Items
  const items: PrintInvoiceItem[] = (invoice.items || []).map((i, idx) => ({
    id: `item_${idx}`,
    description: i.description,
    subtitle: i.subtext || (i as any).subtitle || undefined,
    ratePaise: i.ratePaise || (i as any).unitPricePaise || 0,
    quantity: i.quantity,
    amountPaise: i.amountPaise || (i as any).taxableAmountPaise || 0,
    taxRatePercent: i.taxRatePercent ?? 5,
    sacCode: i.sacCode
  }));

  // Sourced from immutable invoice snapshot first, fallback to DB setting
  const hotelName = invoice.hotel_name || db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's");
  const hotelAddress = invoice.hotel_address || db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
  const hotelPhones = invoice.hotel_phones || db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361");
  const hotelEmail = invoice.hotel_email || db.getSettingValue("contact_email", "coastalviewbyanis@gmail.com");
  const hotelGstin = withoutGst
    ? ""
    : (typeof invoice.hotel_gstin === "string" && invoice.hotel_gstin.trim().length > 0
        ? invoice.hotel_gstin
        : db.getSettingValue("gstin", "19BDJPD6308M1Z9"));
  const checkoutTime = invoice.checkout_time || db.getSettingValue("checkout_time", "9:30 A.M.");
  const brandColor = db.getSettingValue("brand_color", "#004767");
  const resolvedDocTitle = withoutGst
    ? (invoice.document_title && !/gst\s*invoice|tax\s*invoice/i.test(invoice.document_title) ? invoice.document_title : "INVOICE")
    : (invoice.document_title || (docType === "bill_of_supply" ? "BILL OF SUPPLY" : "GST INVOICE"));

  return {
    id: invoice.id,
    documentType: docType,
    documentTitle: resolvedDocTitle,
    gstRateMode,
    isWithoutGst: withoutGst,
    isDuplicate: options.isDuplicate ?? ((invoice.reprint_count || 0) > 0),
    invoiceNumber: invoice.invoice_number,
    invoiceDate: db.formatDateDMY(invoice.invoice_date) || invoice.invoice_date,
    hotel: {
      name: hotelName,
      address: hotelAddress,
      phones: hotelPhones,
      email: hotelEmail,
      gstin: hotelGstin,
      checkoutTime,
      brandColor,
      logoUrl: "/coastal-view-logo.png"
    },
    customer: {
      name: invoice.customer_name,
      companyName: invoice.company_name || undefined,
      mobile: invoice.customer_mobile,
      gstin: withoutGst ? undefined : (invoice.customer_gstin || undefined)
    },
    stay: {
      stayType: invoice.stay_type || "overnight",
      checkInDate: db.formatDateDMY(invoice.check_in_date) || invoice.check_in_date,
      checkOutDate: db.formatDateDMY(invoice.check_out_date) || invoice.check_out_date,
      checkInTime: invoice.check_in_time || undefined,
      checkOutTime: invoice.check_out_time || undefined,
      hoursBooked: invoice.hours_booked || undefined,
      nights: invoice.nights,
      paxCount: parseInt(invoice.no_of_pax) || 1,
      roomsCount: parseInt(invoice.total_rooms) || 1,
      roomsBreakdown: invoice.total_rooms
    },
    items,
    subtotalPaise: (invoice.subtotal_paise || 0),
    taxBreakdown,
    guestChargesPaise: invoice.guest_charges_paise,
    cancellationChargesPaise: invoice.cancellation_charges_paise,
    advancePaise: invoice.advance_paise,
    roundOffPaise: invoice.round_off_paise,
    totalReceiptPaise: invoice.total_receipt_paise,
    totalInWords: invoice.total_in_words,
    paymentMode: invoice.payment_mode,
    splitPayment: invoice.split_payment || undefined,
    compositionDisclaimer: invoice.disclaimer || "Composition taxable person, not eligible to collect tax on supplies.",
    language: options.language || "en"
  };
}
