import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import crypto from "crypto";
import { db } from "../../db/client.js";
import {
  convertPaiseToWords,
  formatPaymentModeDisplay,
  hasSplitPaymentAmounts,
  isWithoutGstInvoice,
  PrintFormat,
  PrintInvoiceData,
  PrintInvoiceItem,
  PrintLanguage,
  renderInvoiceA4Html,
  renderInvoiceA5Html,
  renderInvoice80mmHtml,
  splitGstAmount,
  TaxBreakdownLine
} from "@coastal-view/shared";
import { getGroupBookingDetail } from "./group-bookings.service.js";
import { mapInvoiceRecordToPrintData } from "../printing/invoice-mapper.js";
import { attachGroupedSectionsToInvoicePrintData } from "../printing/tax-treatment-bill.service.js";
import { verifyInvoiceShareToken } from "../printing/invoice-share-token.js";
import { generateInvoicePdfFromData } from "../printing/pdf-generator.service.js";

function fmtRs(paise: number): string {
  return `Rs. ${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function fmtNum(paise: number): string {
  return (Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function pdfSafe(s: unknown): string {
  return String(s ?? "")
    .replace(/→/g, "to")
    .replace(/₹/g, "Rs. ");
}

export interface ImprovedInvoiceOptions {
  invoiceId?: string;
  format?: PrintFormat;
  mode?: "compact" | "detailed";
  lang?: "en" | "hi";
  isDuplicate?: boolean;
  includeRoomingAnnexure?: boolean;
  includeStatementAnnexure?: boolean;
}

function buildPublicHotelSnapshot(hideGst: boolean) {
  return {
    name: String(db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's")),
    address: String(db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455")),
    phones: String(db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361")),
    email: String(db.getSettingValue("contact_email", "coastalviewbyanis@gmail.com")),
    gstin: hideGst ? "" : String(db.getSettingValue("gstin", "19BDJPD6308M1Z9")),
    checkoutTime: String(db.getSettingValue("checkout_time", "9:30 A.M.")),
    brandColor: String(db.getSettingValue("brand_color", "#004767")),
    logoUrl: "/coastal-view-logo.png"
  };
}

function buildPublicInvoiceRecordBundle(
  invoiceIdOrNumber: string,
  shareToken?: string | null,
  opts: { format?: PrintFormat; language?: PrintLanguage } = {}
) {
  const decoded = decodeURIComponent(String(invoiceIdOrNumber || "")).trim();
  const format = opts.format || "a4";
  const language = opts.language || "en";
  const rawInv = (db.data.invoices || []).find(
    i => i.id === decoded || i.invoice_number === decoded
  ) as any;
  const hotelName = String(db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's"));

  if (rawInv) {
    const rawPrintData = mapInvoiceRecordToPrintData(rawInv, { format, language, isDuplicate: false });
    const { printData: fullPrintData } = attachGroupedSectionsToInvoicePrintData(rawInv, rawPrintData, false);
    const fullInvoiceAccess = verifyInvoiceShareToken(rawInv.invoice_number, shareToken);
    const safePrintData: PrintInvoiceData = fullInvoiceAccess
      ? fullPrintData
      : { ...fullPrintData, customer: { name: "Verified Guest" } };
    const grandTotalPaise =
      Number(rawInv.subtotal_paise || 0) +
      Number(rawInv.cgst_paise || 0) +
      Number(rawInv.sgst_paise || 0) +
      Number(rawInv.igst_paise || 0) +
      Number(rawInv.guest_charges_paise || 0) +
      Number(rawInv.cancellation_charges_paise || 0) +
      Number(rawInv.round_off_paise || 0);
    const totalReceiptPaise = Number(rawInv.total_receipt_paise ?? rawInv.total_paise ?? grandTotalPaise);
    const hashPayload = `${rawInv.invoice_number}|${rawInv.invoice_date}|${totalReceiptPaise}`;
    const hash = rawInv.pdf_hash || crypto.createHash("sha256").update(hashPayload).digest("hex");

    return {
      rawInv,
      fullInvoiceAccess,
      summary: {
        verified: true,
        isProforma: false,
        fullInvoiceAccess,
        documentTitle: rawPrintData.documentTitle || "GST INVOICE",
        hotelName: rawInv.hotel_name || hotelName,
        invoiceNumber: rawInv.invoice_number,
        invoiceDate: rawInv.invoice_date,
        checkInDate: rawPrintData.stay?.checkInDate || rawInv.check_in_date,
        checkOutDate: rawPrintData.stay?.checkOutDate || rawInv.check_out_date,
        nights: Number(rawInv.nights || 1),
        roomsLabel: rawInv.total_rooms || rawInv.room_number || "",
        grandTotalPaise,
        advancePaidPaise: Number(rawInv.advance_paise || 0),
        totalReceiptPaise,
        paymentMode: rawInv.payment_mode || "Settled",
        hash,
        printData: safePrintData
      }
    };
  }

  if (decoded.toUpperCase().startsWith("PROFORMA-")) {
    const refCode = decoded.slice("PROFORMA-".length).trim();
    const fullInvoiceAccess = verifyInvoiceShareToken(decoded, shareToken);
    const gb = (db.data.groupBookings || []).find(
      (g: any) => g.group_code === refCode || g.id === refCode
    ) as any;

    if (gb) {
      const detail = getGroupBookingDetail(gb.id);
      const pricing = detail.pricing;
      const activeRooms = detail.rooms.filter((r: any) => r.status !== "cancelled");
      const hideGst = isWithoutGstInvoice(gb) || Number(pricing.cgstPaise + pricing.sgstPaise + pricing.igstPaise) === 0;
      const items: PrintInvoiceItem[] = (pricing.explanationLines || []).map((line: any, idx: number) => ({
        id: `p_item_${idx}`,
        description: line.description,
        subtitle: `${line.date} • ${line.slabLabel}`,
        ratePaise: Number(line.appliedRatePaise || 0),
        quantity: 1,
        amountPaise: Number(line.taxablePaise || 0),
        taxRatePercent: Number(line.taxRatePercent || 0),
        sacCode: line.sacCode || "996311"
      }));
      const taxBreakdown: TaxBreakdownLine[] = (pricing.rateSummaries || []).map((ts) => ({
        ratePercent: Number(ts.ratePercent || 0),
        cgstPercent: Number(ts.ratePercent || 0) / 2,
        sgstPercent: Number(ts.ratePercent || 0) / 2,
        taxableAmountPaise: Number(ts.taxablePaise || 0),
        cgstPaise: Number(ts.cgstPaise || 0),
        sgstPaise: Number(ts.sgstPaise || 0),
        totalTaxPaise: Number(ts.cgstPaise || 0) + Number(ts.sgstPaise || 0)
      }));
      const invDate = db.formatDateDMY(String(gb.updated_at || gb.created_at || "").slice(0, 10));
      const fullPrintData: PrintInvoiceData = {
        documentType: "proforma",
        documentTitle: "PROFORMA INVOICE / ESTIMATE",
        gstRateMode: hideGst ? "0" : "auto",
        isWithoutGst: hideGst,
        invoiceNumber: decoded,
        invoiceDate: invDate,
        hotel: buildPublicHotelSnapshot(hideGst),
        customer: fullInvoiceAccess
          ? {
              name: detail.leadGuest?.fullName || detail.company?.name || gb.group_name || "Guest",
              companyName: detail.company?.name || undefined,
              mobile: detail.leadGuest?.mobile || undefined,
              gstin: hideGst ? undefined : (detail.company?.gstin || undefined)
            }
          : { name: "Verified Guest" },
        stay: {
          stayType: "overnight",
          checkInDate: db.formatDateDMY(String(gb.check_in_at || "").slice(0, 10)),
          checkOutDate: db.formatDateDMY(String(gb.check_out_at || "").slice(0, 10)),
          nights: pricing.nightsCount,
          paxCount: Math.max(1, detail.guestSummary?.totalGuests || 1),
          roomsCount: Math.max(1, activeRooms.length),
          roomsBreakdown: `${activeRooms.length} Room(s) (${activeRooms.map((r: any) => r.room_number).join(", ")})`
        },
        items,
        subtotalPaise: Number(pricing.taxableValuePaise || 0),
        taxBreakdown: hideGst ? [] : taxBreakdown,
        advancePaise: Number(pricing.advancePaidPaise || 0),
        roundOffPaise: Number(pricing.roundOffPaise || 0),
        totalReceiptPaise: Number(pricing.balanceDuePaise || 0),
        totalInWords: convertPaiseToWords(Number(pricing.balanceDuePaise || 0)),
        paymentMode: gb.payment_mode || "Pending Checkout",
        language
      };
      const hash = crypto
        .createHash("sha256")
        .update(`${decoded}|${pricing.grandTotalPaise}|${pricing.balanceDuePaise}`)
        .digest("hex");
      return {
        rawInv: null,
        fullInvoiceAccess,
        summary: {
          verified: true,
          isProforma: true,
          fullInvoiceAccess,
          documentTitle: "PROFORMA INVOICE / ESTIMATE",
          hotelName,
          invoiceNumber: decoded,
          invoiceDate: invDate,
          checkInDate: fullPrintData.stay?.checkInDate || db.formatDateDMY(String(gb.check_in_at || "").slice(0, 10)),
          checkOutDate: fullPrintData.stay?.checkOutDate || db.formatDateDMY(String(gb.check_out_at || "").slice(0, 10)),
          nights: pricing.nightsCount,
          roomsLabel: fullPrintData.stay?.roomsBreakdown || `${activeRooms.length} Room(s)`,
          grandTotalPaise: pricing.grandTotalPaise,
          advancePaidPaise: pricing.advancePaidPaise,
          totalReceiptPaise: pricing.balanceDuePaise,
          paymentMode: fullPrintData.paymentMode,
          hash,
          printData: fullPrintData
        }
      };
    }

    const obr = (db.data.onlineBookingRequests || []).find(
      r => r.reference === refCode || r.id === refCode
    );
    if (obr) {
      const nights =
        obr.check_in_date && obr.check_out_date
          ? Math.max(1, Math.round((new Date(obr.check_out_date).getTime() - new Date(obr.check_in_date).getTime()) / 86400000))
          : 1;
      const baseTotal = Number(obr.quoted_base_rate_paise || 0) * nights;
      const gstPct = Number(obr.quoted_gst_percent || 0);
      const gstSplit = splitGstAmount(baseTotal, gstPct);
      const grandTotalPaise = Number(obr.quoted_total_paise || baseTotal + gstSplit.cgstPaise + gstSplit.sgstPaise);
      const adv = Number(obr.advance_paid_paise || 0);
      const bal = Math.max(0, grandTotalPaise - adv);
      const rt = db.findRoomTypeById(obr.requested_room_type_id);
      const invDate = db.formatDateDMY(String(obr.updated_at || obr.created_at || "").slice(0, 10));
      const fullPrintData: PrintInvoiceData = {
        documentType: "proforma",
        documentTitle: "PROFORMA INVOICE / ESTIMATE",
        gstRateMode: gstPct === 0 ? "0" : "auto",
        isWithoutGst: gstPct === 0,
        invoiceNumber: decoded,
        invoiceDate: invDate,
        hotel: buildPublicHotelSnapshot(gstPct === 0),
        customer: fullInvoiceAccess
          ? { name: obr.guest_name, mobile: obr.guest_mobile }
          : { name: "Verified Guest" },
        stay: {
          stayType: "overnight",
          checkInDate: db.formatDateDMY(obr.check_in_date),
          checkOutDate: db.formatDateDMY(obr.check_out_date),
          nights,
          paxCount: Math.max(1, Number(obr.adults || 1) + Number(obr.children || 0)),
          roomsCount: 1,
          roomsBreakdown: `01 Room (${rt?.name || "Room"})`
        },
        items: [
          {
            id: "obr_1",
            description: `Accommodation Estimate — ${rt?.name || "Room"}`,
            subtitle: `${db.formatDateDMY(obr.check_in_date)} to ${db.formatDateDMY(obr.check_out_date)}`,
            ratePaise: Number(obr.quoted_base_rate_paise || 0),
            quantity: nights,
            amountPaise: baseTotal,
            taxRatePercent: gstPct,
            sacCode: "996311"
          }
        ],
        subtotalPaise: baseTotal,
        taxBreakdown: gstPct > 0 ? [{
          ratePercent: gstPct,
          cgstPercent: gstPct / 2,
          sgstPercent: gstPct / 2,
          taxableAmountPaise: baseTotal,
          cgstPaise: gstSplit.cgstPaise,
          sgstPaise: gstSplit.sgstPaise,
          totalTaxPaise: gstSplit.cgstPaise + gstSplit.sgstPaise
        }] : [],
        advancePaise: adv,
        totalReceiptPaise: bal,
        totalInWords: convertPaiseToWords(bal),
        paymentMode: obr.payment_status === "fully_paid" ? "Online Paid" : obr.payment_status === "advance_paid" ? "Advance Paid" : "Pending Checkout",
        language
      };
      const hash = crypto
        .createHash("sha256")
        .update(`${decoded}|${grandTotalPaise}|${adv}`)
        .digest("hex");
      return {
        rawInv: null,
        fullInvoiceAccess,
        summary: {
          verified: true,
          isProforma: true,
          fullInvoiceAccess,
          documentTitle: "PROFORMA INVOICE / ESTIMATE",
          hotelName,
          invoiceNumber: decoded,
          invoiceDate: invDate,
          checkInDate: fullPrintData.stay?.checkInDate || db.formatDateDMY(obr.check_in_date),
          checkOutDate: fullPrintData.stay?.checkOutDate || db.formatDateDMY(obr.check_out_date),
          nights,
          roomsLabel: fullPrintData.stay?.roomsBreakdown || "01 Room",
          grandTotalPaise,
          advancePaidPaise: adv,
          totalReceiptPaise: bal,
          paymentMode: fullPrintData.paymentMode,
          hash,
          printData: fullPrintData
        }
      };
    }

    const resObj = (db.data.reservations || []).find(
      r => r.booking_reference === refCode || r.id === refCode || r.id.slice(-8) === refCode
    );
    if (resObj) {
      const rRooms = (db.data.reservationRooms || []).filter(
        rr => rr.reservation_id === resObj.id && rr.status !== "cancelled"
      );
      const guest = db.findGuestById(resObj.guest_id);
      const items: PrintInvoiceItem[] = [];
      let subTotal = 0;
      let cgstTotal = 0;
      let sgstTotal = 0;
      const rateSummary = new Map<number, { taxable: number; cgst: number; sgst: number }>();
      const roomLabels: string[] = [];

      for (const rr of rRooms) {
        const rm = db.findRoomById(rr.room_id);
        const rt = rm ? db.findRoomTypeById(rm.room_type_id) : undefined;
        const n =
          rr.check_in_date && rr.check_out_date
            ? Math.max(1, Math.round((new Date(rr.check_out_date).getTime() - new Date(rr.check_in_date).getTime()) / 86400000))
            : 1;
        const rate = Number(rr.rate_per_night_paise || 0);
        const lineAmt = rate * n;
        const pct = Number(rr.gst_rate_percent ?? 0);
        const sp = splitGstAmount(lineAmt, pct);
        subTotal += lineAmt;
        cgstTotal += sp.cgstPaise;
        sgstTotal += sp.sgstPaise;
        const agg = rateSummary.get(pct) || { taxable: 0, cgst: 0, sgst: 0 };
        agg.taxable += lineAmt;
        agg.cgst += sp.cgstPaise;
        agg.sgst += sp.sgstPaise;
        rateSummary.set(pct, agg);
        roomLabels.push(`Room ${rm?.room_number || ""}${rt?.name ? ` (${rt.name})` : ""}`);
        items.push({
          id: `res_${rr.id}`,
          description: `Accommodation — Room ${rm?.room_number || ""} (${rt?.name || "Room"})`,
          subtitle: `${db.formatDateDMY(rr.check_in_date)} to ${db.formatDateDMY(rr.check_out_date)} (${n}N)`,
          ratePaise: rate,
          quantity: n,
          amountPaise: lineAmt,
          taxRatePercent: pct,
          sacCode: "996311"
        });
      }
      const estTotal = subTotal + cgstTotal + sgstTotal;
      const adv = Number((resObj as any).advancePaidPaise ?? (resObj as any).advance_paid_paise ?? 0);
      const bal = Math.max(0, estTotal - adv);
      const hideGst = isWithoutGstInvoice(resObj as any) || (cgstTotal + sgstTotal === 0 && rRooms.every(r => Number(r.gst_rate_percent ?? 0) === 0));
      const invDate = db.formatDateDMY(String(resObj.updated_at || resObj.created_at || "").slice(0, 10));
      const firstRR = rRooms[0];
      const nCount =
        firstRR?.check_in_date && firstRR?.check_out_date
          ? Math.max(1, Math.round((new Date(firstRR.check_out_date).getTime() - new Date(firstRR.check_in_date).getTime()) / 86400000))
          : 1;
      const fullPrintData: PrintInvoiceData = {
        documentType: "proforma",
        documentTitle: "PROFORMA INVOICE / ESTIMATE",
        gstRateMode: hideGst ? "0" : "auto",
        isWithoutGst: hideGst,
        invoiceNumber: decoded,
        invoiceDate: invDate,
        hotel: buildPublicHotelSnapshot(hideGst),
        customer: fullInvoiceAccess
          ? { name: guest?.full_name || "Guest", mobile: guest?.mobile || undefined }
          : { name: "Verified Guest" },
        stay: {
          stayType: "overnight",
          checkInDate: db.formatDateDMY(firstRR?.check_in_date || ""),
          checkOutDate: db.formatDateDMY(firstRR?.check_out_date || ""),
          nights: nCount,
          paxCount: Math.max(1, Number((resObj as any).adults_count || 1) + Number((resObj as any).children_count || 0)),
          roomsCount: Math.max(1, rRooms.length),
          roomsBreakdown: roomLabels.join(", ") || `${Math.max(1, rRooms.length)} Room(s)`
        },
        items,
        subtotalPaise: subTotal,
        taxBreakdown: hideGst
          ? []
          : Array.from(rateSummary.entries())
              .filter(([rate]) => rate > 0)
              .map(([rate, agg]) => ({
                ratePercent: rate,
                cgstPercent: rate / 2,
                sgstPercent: rate / 2,
                taxableAmountPaise: agg.taxable,
                cgstPaise: agg.cgst,
                sgstPaise: agg.sgst,
                totalTaxPaise: agg.cgst + agg.sgst
              })),
        advancePaise: adv,
        totalReceiptPaise: bal,
        totalInWords: convertPaiseToWords(bal),
        paymentMode: (resObj as any).paymentMode || "Pending Checkout",
        language
      };
      const hash = crypto.createHash("sha256").update(`${decoded}|${estTotal}|${adv}`).digest("hex");
      return {
        rawInv: null,
        fullInvoiceAccess,
        summary: {
          verified: true,
          isProforma: true,
          fullInvoiceAccess,
          documentTitle: "PROFORMA INVOICE / ESTIMATE",
          hotelName,
          invoiceNumber: decoded,
          invoiceDate: invDate,
          checkInDate: fullPrintData.stay?.checkInDate || db.formatDateDMY(firstRR?.check_in_date || ""),
          checkOutDate: fullPrintData.stay?.checkOutDate || db.formatDateDMY(firstRR?.check_out_date || ""),
          nights: nCount,
          roomsLabel: fullPrintData.stay?.roomsBreakdown || `${Math.max(1, rRooms.length)} Room(s)`,
          grandTotalPaise: estTotal,
          advancePaidPaise: adv,
          totalReceiptPaise: bal,
          paymentMode: fullPrintData.paymentMode,
          hash,
          printData: fullPrintData
        }
      };
    }

    const activeStay = (db.data.stays || []).find(
      s => s.status === "active" && (s.room_number === refCode || s.id === refCode)
    );
    if (activeStay) {
      const folio = db.getFolioForRoom(activeStay.room_number);
      const subTotal = Number(folio?.subtotalPaise || 0);
      const cgstTotal = Number(folio?.cgstPaise || 0);
      const sgstTotal = Number(folio?.sgstPaise || 0);
      const estTotal = subTotal + cgstTotal + sgstTotal;
      const adv = Number(folio?.advancePaidPaise || 0);
      const bal = Number(folio?.balanceDuePaise ?? Math.max(0, estTotal - adv));
      const hideGst = isWithoutGstInvoice(activeStay as any) || Number(folio?.totalGstPaise || 0) === 0;
      const leadG = folio?.leadGuest || folio?.occupants?.[0]?.guest;
      const invDate = db.formatDateDMY(new Date().toISOString().slice(0, 10));
      const items: PrintInvoiceItem[] = [
        {
          id: "stay_room",
          description: `Accommodation — Room ${activeStay.room_number} (${folio?.roomType?.name || "Room"})`,
          subtitle: `${db.formatDateDMY(activeStay.check_in_date)} to ${db.formatDateDMY(activeStay.check_out_date)}`,
          ratePaise: Number(folio?.perNightRatePaise || 0),
          quantity: Math.max(1, Number(folio?.nights || 1)),
          amountPaise: Number(folio?.roomChargesPaise || 0),
          taxRatePercent: Number(folio?.roomGstPercent || 0),
          sacCode: "996311"
        },
        ...((folio?.foodTotalPaise || 0) > 0
          ? [{
              id: "stay_food",
              description: "Restaurant & Room Service Charges",
              ratePaise: Number(folio?.foodTotalPaise || 0),
              quantity: 1,
              amountPaise: Number(folio?.foodTotalPaise || 0),
              taxRatePercent: Number(folio?.foodGstPercent || 5),
              sacCode: "996331"
            }]
          : [])
      ];
      const fullPrintData: PrintInvoiceData = {
        documentType: "proforma",
        documentTitle: "RUNNING STAY PROFORMA",
        gstRateMode: hideGst ? "0" : "auto",
        isWithoutGst: hideGst,
        invoiceNumber: decoded,
        invoiceDate: invDate,
        hotel: buildPublicHotelSnapshot(hideGst),
        customer: fullInvoiceAccess
          ? { name: leadG?.full_name || "Guest", mobile: leadG?.mobile || undefined }
          : { name: "Verified Guest" },
        stay: {
          stayType: activeStay.stay_type || "overnight",
          checkInDate: db.formatDateDMY(activeStay.check_in_date),
          checkOutDate: db.formatDateDMY(activeStay.check_out_date),
          nights: Number(folio?.nights || 1),
          paxCount: Math.max(1, folio?.occupants?.length || 1),
          roomsCount: 1,
          roomsBreakdown: `Room ${activeStay.room_number}`
        },
        items,
        subtotalPaise: subTotal,
        taxBreakdown: hideGst
          ? []
          : [{
              ratePercent: Number(folio?.roomGstPercent || 5),
              cgstPercent: Number(folio?.roomGstPercent || 5) / 2,
              sgstPercent: Number(folio?.roomGstPercent || 5) / 2,
              taxableAmountPaise: subTotal,
              cgstPaise: cgstTotal,
              sgstPaise: sgstTotal,
              totalTaxPaise: cgstTotal + sgstTotal
            }],
        advancePaise: adv,
        totalReceiptPaise: bal,
        totalInWords: convertPaiseToWords(bal),
        paymentMode: "Running Stay Folio",
        language
      };
      const hash = crypto.createHash("sha256").update(`${decoded}|${estTotal}|${adv}`).digest("hex");
      return {
        rawInv: null,
        fullInvoiceAccess,
        summary: {
          verified: true,
          isProforma: true,
          fullInvoiceAccess,
          documentTitle: "RUNNING STAY PROFORMA",
          hotelName,
          invoiceNumber: decoded,
          invoiceDate: invDate,
          checkInDate: fullPrintData.stay?.checkInDate || db.formatDateDMY(activeStay.check_in_date),
          checkOutDate: fullPrintData.stay?.checkOutDate || db.formatDateDMY(activeStay.check_out_date),
          nights: Number(folio?.nights || 1),
          roomsLabel: `Room ${activeStay.room_number}`,
          grandTotalPaise: estTotal,
          advancePaidPaise: adv,
          totalReceiptPaise: bal,
          paymentMode: "Running Stay Folio",
          hash,
          printData: fullPrintData
        }
      };
    }
  }

  throw new Error("Invoice not found.");
}

export function getPublicInvoiceVerificationData(invoiceIdOrNumber: string, shareToken?: string | null) {
  const bundle = buildPublicInvoiceRecordBundle(invoiceIdOrNumber, shareToken);
  return bundle.summary;
}

export async function generatePublicSharedInvoicePdf(
  invoiceIdOrNumber: string,
  shareToken?: string | null,
  options: { format?: PrintFormat; lang?: PrintLanguage } = {}
): Promise<{ buffer: Buffer; filename: string }> {
  const bundle = buildPublicInvoiceRecordBundle(invoiceIdOrNumber, shareToken, {
    format: options.format || "a4",
    language: options.lang || "en"
  });
  if (!bundle.fullInvoiceAccess) {
    const err: any = new Error("Valid signed share token is required to download official PDF.");
    err.statusCode = 403;
    throw err;
  }

  const fmt = options.format || "a4";
  const lang = options.lang || "en";
  if (bundle.rawInv?.group_booking_id) {
    const out = await generateImprovedGroupInvoicePdf(bundle.rawInv.group_booking_id, {
      invoiceId: bundle.rawInv.id,
      format: fmt,
      lang: lang === "hi" ? "hi" : "en"
    });
    return { buffer: out.buffer, filename: out.filename };
  }

  const pd = bundle.summary.printData;
  const html = fmt === "a5" ? renderInvoiceA5Html(pd) : fmt === "80mm" ? renderInvoice80mmHtml(pd) : renderInvoiceA4Html(pd);
  const buffer = await generateInvoicePdfFromData(pd, html, fmt);
  const cleanNum = bundle.summary.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
  return { buffer, filename: `Invoice_${cleanNum}_${fmt}.pdf` };
}

function classifyInvoiceItem(item: any): "food" | "accommodation" | "services" {
  const sac = String(item.sacCode || "");
  const d = String(item.description || "").toLowerCase();
  if (
    sac === "996331" ||
    sac === "996332" ||
    d.includes("group food") ||
    d.includes("meal") ||
    d.includes("order") ||
    d.includes("restaurant")
  ) {
    return "food";
  }
  if (
    d.startsWith("room ") ||
    d.includes("driver room") ||
    d.includes("extra bed") ||
    d.includes("early check-in") ||
    d.includes("late check-out")
  ) {
    return "accommodation";
  }
  if (
    d.includes("bonfire") ||
    d.includes("service") ||
    d.includes("pickup") ||
    d.includes("decoration") ||
    d.includes("laundry") ||
    d.includes("cake") ||
    sac !== "996311"
  ) {
    return "services";
  }
  return "accommodation";
}

function ensurePageSpace(doc: PDFKit.PDFDocument, neededHeight: number, bottomMargin: number) {
  if (doc.y + neededHeight > doc.page.height - bottomMargin) {
    doc.addPage();
  }
}

export async function generateImprovedGroupInvoicePdf(
  groupId: string,
  options: ImprovedInvoiceOptions = {}
): Promise<{ buffer: Buffer; filename: string; invoiceNumber: string; sha256Hash: string }> {
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const groupInvoices = db.data.invoices.filter(i => i.group_booking_id === groupId) as any[];
  const invoice = options.invoiceId
    ? groupInvoices.find(i => i.id === options.invoiceId) || (db.findInvoiceById(options.invoiceId) as any)
    : groupInvoices.slice(-1)[0];
  if (!invoice) throw new Error("No GST invoice has been issued for this group yet.");

  const format = options.format || "a4";
  const mode = options.mode || "detailed";
  const isDuplicate = options.isDuplicate ?? (invoice.reprint_count || 0) > 0;
  const hideGst = isWithoutGstInvoice(invoice) || isWithoutGstInvoice(gb);
  const resolvedDocTitle = hideGst
    ? (invoice.document_title && !/gst\s*invoice|tax\s*invoice/i.test(invoice.document_title) ? invoice.document_title : "INVOICE")
    : (invoice.document_title || "GST INVOICE");
  const is80mm = format === "80mm";
  const isA5 = format === "a5";

  const upiId = db.getSettingValue("upi_id", "");
  const verifyUrl = `${process.env.PUBLIC_APP_URL || "https://hotelcoastalview.online"}/verify-invoice/${encodeURIComponent(
    invoice.invoice_number
  )}`;
  const verifyQrPng = await QRCode.toBuffer(verifyUrl, { width: 84, margin: 1 });
  const upiQrPng =
    upiId && !is80mm
      ? await QRCode.toBuffer(
          `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
            invoice.hotel_name || "Hotel Coastal View"
          )}&am=${(Math.max(0, invoice.total_receipt_paise || 0) / 100).toFixed(2)}&cu=INR`,
          { width: 84, margin: 1 }
        )
      : null;

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const pageSize: [number, number] | "A4" | "A5" = is80mm ? [226.77, 820] : isA5 ? "A5" : "A4";
    const margin = is80mm ? 10 : isA5 ? 18 : 26;
    const doc = new PDFDocument({ size: pageSize, margin, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const navy = "#14307a";
    const teal = "#004767";
    const slate = "#475569";
    const ink = "#0f172a";
    const borderCol = "#94a3b8";
    const tintBg = "#f0f6fa";
    const totalBg = "#dbeafe";
    const contentW = doc.page.width - margin * 2;
    const bottomReserve = is80mm ? 16 : 36;

    const items: any[] = invoice.items || [];
    const sections = [
      {
        key: "accommodation" as const,
        title: "1. ACCOMMODATION CHARGES",
        items: items.filter(i => classifyInvoiceItem(i) === "accommodation")
      },
      {
        key: "food" as const,
        title: "2. RESTAURANT & GROUP FOOD",
        items: items.filter(i => classifyInvoiceItem(i) === "food")
      },
      {
        key: "services" as const,
        title: "3. SERVICES & EXTRAS",
        items: items.filter(i => classifyInvoiceItem(i) === "services")
      }
    ].filter(s => s.items.length > 0);

    if (is80mm) {
      // ==================== 80MM THERMAL RECEIPT ====================
      if (isDuplicate) {
        doc.fontSize(8).fillColor("#dc2626").font("Helvetica-Bold").text("DUPLICATE COPY", { align: "right" });
      }
      doc
        .fontSize(10.5)
        .fillColor(navy)
        .font("Helvetica-Bold")
        .text(invoice.hotel_name || "Hotel Coastal View Manage by Ani's", { align: "center" });
      doc
        .fontSize(6.5)
        .fillColor(slate)
        .font("Helvetica")
        .text(invoice.hotel_address || "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455", { align: "center" })
        .text(`Ph: ${invoice.hotel_phones || ""}`, { align: "center" });
      if (!hideGst) {
        doc.text(`GSTIN: ${invoice.hotel_gstin || "19BDJPD6308M1Z9"} | State: 19 (WB)`, { align: "center" });
      }

      doc.moveDown(0.3);
      doc.fontSize(6.5).fillColor(borderCol).text("-".repeat(52), { align: "center" });
      doc
        .fontSize(9)
        .fillColor(navy)
        .font("Helvetica-Bold")
        .text(resolvedDocTitle, { align: "center" });
      doc.fontSize(6.5).fillColor(borderCol).text("-".repeat(52), { align: "center" });

      doc.fontSize(7).fillColor(ink).font("Helvetica");
      doc.text(`Invoice No : ${invoice.invoice_number}`);
      doc.text(`Date       : ${invoice.invoice_date}`);
      doc.text(`Group      : ${gb.group_code}${gb.group_name ? ` (${gb.group_name})` : ""}`);
      if (gb.po_number) doc.text(`PO / Ref   : ${gb.po_number}`);
      doc.text(`Bill To    : ${invoice.customer_name}`);
      if (!hideGst && invoice.customer_gstin) doc.text(`Cust GSTIN : ${invoice.customer_gstin}`);
      doc.text(`Stay       : ${invoice.check_in_date} to ${invoice.check_out_date} (${invoice.nights || 1}N)`);
      doc.text(`Rooms/Pax  : ${invoice.total_rooms || "-"} | ${invoice.no_of_pax || "1"}`);
      doc.fontSize(6.5).fillColor(borderCol).text("-".repeat(52), { align: "center" });

      for (const sec of sections) {
        const secTotal = sec.items.reduce((s, i) => s + (i.amountPaise || 0), 0);
        doc.fontSize(7.2).fillColor(navy).font("Helvetica-Bold").text(sec.title);
        doc.font("Helvetica").fillColor(ink).fontSize(6.8);
        if (mode === "compact") {
          doc.text(`  ${sec.items.length} item(s) — ${fmtRs(secTotal)}`);
        } else {
          for (const it of sec.items) {
            doc.text(`  ${it.description}`);
            doc.text(
              hideGst
                ? `   Qty ${it.quantity ?? 1} | ${fmtRs(it.amountPaise || 0)}`
                : `   SAC ${it.sacCode || "996311"} | GST ${it.taxRatePercent ?? 5}% | ${fmtRs(it.amountPaise || 0)}`,
              { align: "right" }
            );
          }
          doc.font("Helvetica-Bold").text(`  Sub-total: ${fmtRs(secTotal)}`, { align: "right" });
        }
        doc.moveDown(0.2);
      }

      doc.fontSize(6.5).fillColor(borderCol).text("-".repeat(52), { align: "center" });
      doc.fontSize(7).fillColor(ink).font("Helvetica");
      doc.text(`${hideGst ? "Sub-total" : "Taxable Sub-total"} : ${fmtRs(invoice.subtotal_paise || 0)}`, { align: "right" });
      if (!hideGst) {
        if ((invoice.igst_paise || 0) > 0) {
          doc.text(`IGST              : ${fmtRs(invoice.igst_paise)}`, { align: "right" });
        } else {
          doc.text(`CGST              : ${fmtRs(invoice.cgst_paise || 0)}`, { align: "right" });
          doc.text(`SGST              : ${fmtRs(invoice.sgst_paise || 0)}`, { align: "right" });
        }
      }
      if ((invoice.round_off_paise || 0) !== 0) {
        doc.text(`Round Off         : ${fmtRs(invoice.round_off_paise)}`, { align: "right" });
      }
      if ((invoice.advance_paise || 0) > 0) {
        doc.text(`Less Advance Paid : -${fmtRs(invoice.advance_paise)}`, { align: "right" });
      }
      doc.fontSize(8.5).font("Helvetica-Bold").fillColor(navy).text(`TOTAL RECEIPT: ${fmtRs(invoice.total_receipt_paise || 0)}`, { align: "right" });
      doc.fontSize(6.5).font("Helvetica").fillColor(ink).text(`Words: ${invoice.total_in_words || ""}`);
      doc.text(
        `Status: ${
          invoice.payment_status === "UNPAID"
            ? `UNPAID CREDIT (Due ${invoice.credit_due_date || "-"})`
            : `PAID (${formatPaymentModeDisplay(invoice.payment_mode || "Settled", invoice.split_payment, { ascii: true })})`
        }`
      );
      if (upiId) doc.text(`UPI ID: ${upiId}`);
      doc.moveDown(0.3);
      const qrX = margin + (contentW - 56) / 2;
      doc.image(verifyQrPng, qrX, doc.y, { width: 56 });
      doc.y += 58;
      doc.fontSize(6).fillColor(slate).text("Scan to Verify Invoice (No PII)", { align: "center" });
      doc.text("Thank you for staying with us!", { align: "center" });
    } else {
      // ==================== A4 & A5 STRUCTURED INVOICE ====================
      const fsBase = isA5 ? 7.5 : 8.5;
      const fsSmall = isA5 ? 6.5 : 7.5;
      const fsHead = isA5 ? 11.5 : 14.5;

      // Top Brand Accent Strip
      doc.rect(margin, margin, contentW, 4).fill(teal);

      // Copy & Payment Status Badges
      const topY = margin + 10;
      const copyLabel = isDuplicate ? "DUPLICATE COPY" : "ORIGINAL FOR RECIPIENT";
      doc
        .fontSize(fsSmall)
        .font("Helvetica-Bold")
        .fillColor(isDuplicate ? "#dc2626" : slate)
        .text(copyLabel, margin, topY, { width: contentW, align: "right" });

      const isUnpaid = invoice.payment_status === "UNPAID";
      doc
        .fontSize(fsSmall)
        .font("Helvetica-Bold")
        .fillColor(isUnpaid ? "#b45309" : "#047857")
        .text(isUnpaid ? "UNPAID (CREDIT)" : "PAID & SETTLED", margin, topY + 11, {
          width: contentW,
          align: "right"
        });

      // Hotel Header
      doc
        .fontSize(fsHead)
        .fillColor(navy)
        .font("Helvetica-Bold")
        .text(invoice.hotel_name || "Hotel Coastal View Manage by Ani's", margin, topY, {
          width: contentW - 110,
          align: "left"
        });
      doc
        .fontSize(fsSmall)
        .fillColor(slate)
        .font("Helvetica")
        .text(invoice.hotel_address || "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455", {
          width: contentW - 110
        })
        .text(`Ph: ${invoice.hotel_phones || ""}  |  Email: ${invoice.hotel_email || ""}`, {
          width: contentW - 110
        });
      if (!hideGst) {
        doc.text(`GSTIN: ${invoice.hotel_gstin || "19BDJPD6308M1Z9"}  |  State: 19 (West Bengal)`, {
          width: contentW - 110
        });
      }

      doc.moveDown(0.5);

      // Title Bar
      const titleBarY = doc.y;
      const titleBarH = isA5 ? 20 : 24;
      doc.rect(margin, titleBarY, contentW, titleBarH).fillAndStroke(tintBg, navy);
      doc
        .fontSize(isA5 ? 9.5 : 11.5)
        .fillColor(navy)
        .font("Helvetica-Bold")
        .text(resolvedDocTitle, margin + 10, titleBarY + (isA5 ? 5 : 6), {
          width: contentW - 20,
          align: "center"
        });
      doc.y = titleBarY + titleBarH + 6;

      // Two-Column Metadata Box
      const metaY = doc.y;
      const colLeftW = Math.floor(contentW * 0.52);
      const colRightW = contentW - colLeftW;

      const leftLines: string[] = [
        `Customer: ${invoice.customer_name || "Valued Guest"}`,
        ...(invoice.company_name && invoice.company_name !== invoice.customer_name
          ? [`Company: ${invoice.company_name}`]
          : []),
        ...(!hideGst && invoice.customer_gstin ? [`Customer GSTIN: ${invoice.customer_gstin}`] : []),
        ...(invoice.customer_mobile ? [`Phone: ${invoice.customer_mobile}`] : []),
        ...(!hideGst ? [`Place of Supply: ${invoice.place_of_supply || "West Bengal"}`] : []),
        ...(invoice.masked_id_summary ? [`Lead Guest ID: ${invoice.masked_id_summary}`] : []),
        ...(gb.po_number ? [`PO / Reference: ${gb.po_number}`] : [])
      ];

      const rightLines: string[] = [
        `Invoice No: ${invoice.invoice_number}`,
        `Invoice Date: ${invoice.invoice_date}`,
        `Group: ${gb.group_code}${gb.group_name ? ` — ${gb.group_name}` : ""}`,
        `Check-In: ${invoice.check_in_date}   |   Check-Out: ${invoice.check_out_date}`,
        `Duration: ${invoice.nights || 1} Night(s)   |   Pax: ${invoice.no_of_pax || "1"}`,
        `Rooms: ${invoice.total_rooms || "-"}`,
        ...(hasSplitPaymentAmounts(invoice.split_payment)
          ? [
              `Payment Mode: SPLIT${invoice.payment_reference ? ` (${invoice.payment_reference})` : ""}`,
              `Split: ${formatPaymentModeDisplay(invoice.payment_mode, invoice.split_payment, { ascii: true }).replace(/^SPLIT \(|\)$/g, "")}`
            ]
          : [
              `Payment Mode: ${invoice.payment_mode || "Cash"}${invoice.payment_reference ? ` (${invoice.payment_reference})` : ""}`
            ])
      ];

      const lineH = isA5 ? 10.5 : 12;
      const metaH = Math.max(leftLines.length, rightLines.length) * lineH + 18;
      doc.rect(margin, metaY, contentW, metaH).stroke(borderCol);
      doc
        .moveTo(margin + colLeftW, metaY)
        .lineTo(margin + colLeftW, metaY + metaH)
        .stroke(borderCol);

      doc.fontSize(fsSmall).font("Helvetica-Bold").fillColor(navy).text("BILLED TO", margin + 8, metaY + 5);
      doc.font("Helvetica").fillColor(ink).fontSize(fsSmall);
      leftLines.forEach((ln, idx) => {
        doc.text(ln, margin + 8, metaY + 16 + idx * lineH, { width: colLeftW - 16, ellipsis: true });
      });

      doc
        .fontSize(fsSmall)
        .font("Helvetica-Bold")
        .fillColor(navy)
        .text("INVOICE & STAY DETAILS", margin + colLeftW + 8, metaY + 5);
      doc.font("Helvetica").fillColor(ink).fontSize(fsSmall);
      rightLines.forEach((ln, idx) => {
        doc.text(ln, margin + colLeftW + 8, metaY + 16 + idx * lineH, { width: colRightW - 16, ellipsis: true });
      });

      doc.y = metaY + metaH + 8;

      // Table Column Geometry
      const cols = hideGst
        ? isA5
          ? {
              num: 20,
              desc: contentW - 20 - 30 - 54 - 66,
              sac: 0,
              qty: 30,
              rate: 54,
              gst: 0,
              amt: 66
            }
          : {
              num: 24,
              desc: contentW - 24 - 36 - 72 - 84,
              sac: 0,
              qty: 36,
              rate: 72,
              gst: 0,
              amt: 84
            }
        : isA5
        ? {
            num: 20,
            desc: contentW - 20 - 38 - 26 - 48 - 32 - 58,
            sac: 38,
            qty: 26,
            rate: 48,
            gst: 32,
            amt: 58
          }
        : {
            num: 24,
            desc: contentW - 24 - 46 - 30 - 62 - 38 - 72,
            sac: 46,
            qty: 30,
            rate: 62,
            gst: 38,
            amt: 72
          };

      const drawTableHeader = () => {
        ensurePageSpace(doc, 24, bottomReserve);
        const hy = doc.y;
        const hh = isA5 ? 16 : 19;
        doc.rect(margin, hy, contentW, hh).fillAndStroke(navy, navy);
        doc.fontSize(fsSmall).font("Helvetica-Bold").fillColor("#ffffff");
        let cx = margin;
        doc.text("#", cx + 3, hy + 5, { width: cols.num - 6, align: "center" });
        cx += cols.num;
        doc.text("Particulars / Description", cx + 4, hy + 5, { width: cols.desc - 8 });
        cx += cols.desc;
        if (!hideGst) {
          doc.text("SAC", cx + 2, hy + 5, { width: cols.sac - 4, align: "center" });
          cx += cols.sac;
        }
        doc.text("Qty", cx + 2, hy + 5, { width: cols.qty - 4, align: "center" });
        cx += cols.qty;
        doc.text("Rate", cx + 2, hy + 5, { width: cols.rate - 6, align: "right" });
        cx += cols.rate;
        if (!hideGst) {
          doc.text("GST%", cx + 2, hy + 5, { width: cols.gst - 4, align: "center" });
          cx += cols.gst;
        }
        doc.text(hideGst ? "Amount" : "Taxable Amt", cx + 2, hy + 5, { width: cols.amt - 6, align: "right" });
        doc.y = hy + hh;
      };

      drawTableHeader();

      let rowIdx = 0;
      for (const sec of sections) {
        const secTotal = sec.items.reduce((s, i) => s + (i.amountPaise || 0), 0);
        ensurePageSpace(doc, 22, bottomReserve);

        // Section Header Row
        const sy = doc.y;
        const sh = isA5 ? 14 : 16;
        doc.rect(margin, sy, contentW, sh).fillAndStroke(tintBg, borderCol);
        doc
          .fontSize(fsSmall)
          .font("Helvetica-Bold")
          .fillColor(navy)
          .text(sec.title, margin + 6, sy + (isA5 ? 3 : 4), { width: contentW - 12 });
        doc.y = sy + sh;

        if (mode === "compact") {
          ensurePageSpace(doc, 18, bottomReserve);
          const ry = doc.y;
          const rh = isA5 ? 15 : 18;
          doc.rect(margin, ry, contentW, rh).stroke(borderCol);
          doc.fontSize(fsSmall).font("Helvetica").fillColor(ink);
          let cx = margin;
          doc.text("1", cx + 3, ry + 4, { width: cols.num - 6, align: "center" });
          cx += cols.num;
          doc.text(`${sec.title.replace(/^\d+\.\s*/, "")} (${sec.items.length} line items)`, cx + 4, ry + 4, {
            width: cols.desc - 8
          });
          cx += cols.desc + cols.sac + cols.qty + cols.rate + cols.gst;
          doc.font("Helvetica-Bold").text(fmtNum(secTotal), cx + 2, ry + 4, { width: cols.amt - 6, align: "right" });
          doc.y = ry + rh;
        } else {
          for (const it of sec.items) {
            rowIdx += 1;
            const hasSub = Boolean(it.subtext);
            const rh = hasSub ? (isA5 ? 23 : 27) : isA5 ? 15 : 17;
            if (doc.y + rh > doc.page.height - bottomReserve) {
              doc.addPage();
              drawTableHeader();
            }
            const ry = doc.y;
            if (rowIdx % 2 === 0) {
              doc.rect(margin, ry, contentW, rh).fill("#f8fafc");
            }
            doc.rect(margin, ry, contentW, rh).stroke(borderCol);

            let cx = margin;
            doc.fontSize(fsSmall).font("Helvetica").fillColor(slate);
            doc.text(String(rowIdx), cx + 3, ry + 4, { width: cols.num - 6, align: "center" });
            cx += cols.num;

            doc.font("Helvetica-Bold").fillColor(ink).text(pdfSafe(it.description), cx + 4, ry + 3.5, {
              width: cols.desc - 8,
              ellipsis: true
            });
            if (hasSub) {
              doc
                .font("Helvetica")
                .fontSize(fsSmall - 1)
                .fillColor(slate)
                .text(pdfSafe(it.subtext), cx + 4, ry + (isA5 ? 12 : 14), {
                  width: cols.desc - 8,
                  ellipsis: true
                });
              doc.fontSize(fsSmall);
            }
            cx += cols.desc;

            doc.font("Helvetica").fillColor(ink);
            if (!hideGst) {
              doc.text(String(it.sacCode || "996311"), cx + 2, ry + 4, { width: cols.sac - 4, align: "center" });
              cx += cols.sac;
            }
            doc.text(String(it.quantity ?? 1), cx + 2, ry + 4, { width: cols.qty - 4, align: "center" });
            cx += cols.qty;
            doc.text(fmtNum(it.ratePaise || it.amountPaise || 0), cx + 2, ry + 4, {
              width: cols.rate - 6,
              align: "right"
            });
            cx += cols.rate;
            if (!hideGst) {
              doc.text(`${it.taxRatePercent ?? 5}%`, cx + 2, ry + 4, { width: cols.gst - 4, align: "center" });
              cx += cols.gst;
            }
            doc.font("Helvetica-Bold").text(fmtNum(it.amountPaise || 0), cx + 2, ry + 4, {
              width: cols.amt - 6,
              align: "right"
            });
            doc.y = ry + rh;
          }

          // Section Subtotal Row
          ensurePageSpace(doc, 16, bottomReserve);
          const subY = doc.y;
          const subH = isA5 ? 14 : 16;
          doc.rect(margin, subY, contentW, subH).fillAndStroke("#f1f5f9", borderCol);
          doc
            .fontSize(fsSmall)
            .font("Helvetica-Bold")
            .fillColor(navy)
            .text("Section Sub-total", margin + 6, subY + 3.5, {
              width: contentW - cols.amt - 12,
              align: "right"
            });
          doc.text(fmtRs(secTotal), margin + contentW - cols.amt + 2, subY + 3.5, {
            width: cols.amt - 6,
            align: "right"
          });
          doc.y = subY + subH;
        }
      }

      doc.y += 8;

      // ==================== TAX BREAKDOWN + TOTALS BOX ====================
      // Compute rate-wise GST breakdown
      const rateMap = new Map<
        number,
        { taxable: number; cgst: number; sgst: number; igst: number }
      >();
      for (const it of items) {
        const rate = Number(it.taxRatePercent ?? 5);
        const cur = rateMap.get(rate) || { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
        cur.taxable += it.amountPaise || 0;
        cur.cgst += it.cgstPaise || 0;
        cur.sgst += it.sgstPaise || 0;
        cur.igst += it.igstPaise || 0;
        rateMap.set(rate, cur);
      }
      if (rateMap.size === 0) {
        rateMap.set(5, {
          taxable: invoice.subtotal_paise || 0,
          cgst: invoice.cgst_paise || 0,
          sgst: invoice.sgst_paise || 0,
          igst: invoice.igst_paise || 0
        });
      }

      const taxRows = Array.from(rateMap.entries()).sort((a, b) => a[0] - b[0]);
      const isInterState = (invoice.igst_paise || 0) > 0;

      const summaryNeededH = Math.max(96, 36 + taxRows.length * 14 + 34);
      ensurePageSpace(doc, summaryNeededH + 85, bottomReserve);

      const sumStartY = doc.y;
      const leftBoxW = Math.floor(contentW * 0.54);
      const rightBoxW = contentW - leftBoxW - 8;
      const rightBoxX = margin + leftBoxW + 8;

      let wordsStartY = sumStartY;
      if (!hideGst) {
        // Left: Tax Slab Table
        doc.fontSize(fsSmall).font("Helvetica-Bold").fillColor(navy).text("GST TAX SUMMARY", margin, sumStartY);
        const taxTblY = sumStartY + 11;
        const taxRowH = 14;
        doc.rect(margin, taxTblY, leftBoxW, taxRowH).fillAndStroke(tintBg, borderCol);
        doc.fontSize(fsSmall - 0.5).font("Helvetica-Bold").fillColor(navy);
        if (isInterState) {
          const w4 = leftBoxW / 4;
          doc.text("Rate", margin + 3, taxTblY + 3.5, { width: w4 - 6 });
          doc.text("Taxable", margin + w4, taxTblY + 3.5, { width: w4 - 4, align: "right" });
          doc.text("IGST", margin + w4 * 2, taxTblY + 3.5, { width: w4 - 4, align: "right" });
          doc.text("Total Tax", margin + w4 * 3, taxTblY + 3.5, { width: w4 - 4, align: "right" });
        } else {
          const w5 = leftBoxW / 5;
          doc.text("Rate", margin + 3, taxTblY + 3.5, { width: w5 - 6 });
          doc.text("Taxable", margin + w5, taxTblY + 3.5, { width: w5 - 4, align: "right" });
          doc.text("CGST", margin + w5 * 2, taxTblY + 3.5, { width: w5 - 4, align: "right" });
          doc.text("SGST", margin + w5 * 3, taxTblY + 3.5, { width: w5 - 4, align: "right" });
          doc.text("Tax", margin + w5 * 4, taxTblY + 3.5, { width: w5 - 4, align: "right" });
        }

        let curTaxY = taxTblY + taxRowH;
        doc.font("Helvetica").fillColor(ink);
        for (const [rate, val] of taxRows) {
          doc.rect(margin, curTaxY, leftBoxW, taxRowH).stroke(borderCol);
          if (isInterState) {
            const w4 = leftBoxW / 4;
            doc.text(`${rate}%`, margin + 3, curTaxY + 3.5, { width: w4 - 6 });
            doc.text(fmtNum(val.taxable), margin + w4, curTaxY + 3.5, { width: w4 - 4, align: "right" });
            doc.text(fmtNum(val.igst), margin + w4 * 2, curTaxY + 3.5, { width: w4 - 4, align: "right" });
            doc.text(fmtNum(val.igst), margin + w4 * 3, curTaxY + 3.5, { width: w4 - 4, align: "right" });
          } else {
            const w5 = leftBoxW / 5;
            doc.text(`${rate}%`, margin + 3, curTaxY + 3.5, { width: w5 - 6 });
            doc.text(fmtNum(val.taxable), margin + w5, curTaxY + 3.5, { width: w5 - 4, align: "right" });
            doc.text(fmtNum(val.cgst), margin + w5 * 2, curTaxY + 3.5, { width: w5 - 4, align: "right" });
            doc.text(fmtNum(val.sgst), margin + w5 * 3, curTaxY + 3.5, { width: w5 - 4, align: "right" });
            doc.text(fmtNum(val.cgst + val.sgst), margin + w5 * 4, curTaxY + 3.5, { width: w5 - 4, align: "right" });
          }
          curTaxY += taxRowH;
        }
        wordsStartY = curTaxY + 6;
      }

      // Amount in Words + Status below tax table
      doc.fontSize(fsSmall).font("Helvetica-Bold").fillColor(navy).text("Amount in Words:", margin, wordsStartY);
      doc
        .font("Helvetica")
        .fillColor(ink)
        .text(invoice.total_in_words || "", margin, wordsStartY + 10, { width: leftBoxW });
      const statusText = isUnpaid
        ? `Status: UNPAID (COMPANY CREDIT — Due ${invoice.credit_due_date || "-"})`
        : `Status: PAID & SETTLED (${formatPaymentModeDisplay(invoice.payment_mode || "Settled", invoice.split_payment, { ascii: true })})`;
      doc
        .font("Helvetica-Bold")
        .fillColor(isUnpaid ? "#b45309" : "#047857")
        .text(statusText, margin, doc.y + 4, { width: leftBoxW });
      const leftEndY = doc.y + 6;

      // Right: Totals Summary Box
      const totalLines: Array<{ label: string; value: string; bold?: boolean }> = [
        { label: hideGst ? "Sub-total" : "Taxable Sub-total", value: fmtRs(invoice.subtotal_paise || 0) }
      ];
      if (!hideGst) {
        if (isInterState) {
          totalLines.push({ label: "IGST", value: fmtRs(invoice.igst_paise || 0) });
        } else {
          totalLines.push({ label: "CGST", value: fmtRs(invoice.cgst_paise || 0) });
          totalLines.push({ label: "SGST", value: fmtRs(invoice.sgst_paise || 0) });
        }
      }
      if ((invoice.round_off_paise || 0) !== 0) {
        totalLines.push({ label: "Round Off", value: fmtRs(invoice.round_off_paise) });
      }
      const grossTotal =
        (invoice.subtotal_paise || 0) +
        (invoice.cgst_paise || 0) +
        (invoice.sgst_paise || 0) +
        (invoice.igst_paise || 0) +
        (invoice.round_off_paise || 0);
      totalLines.push({ label: "Gross Invoice Total", value: fmtRs(grossTotal), bold: true });
      if ((invoice.advance_paise || 0) > 0) {
        totalLines.push({ label: "Less: Advance Paid", value: `-${fmtRs(invoice.advance_paise)}` });
      }

      const totRowH = isA5 ? 14 : 15;
      const netBarH = isA5 ? 19 : 22;
      const totBoxH = totalLines.length * totRowH + netBarH + 6;
      doc.rect(rightBoxX, sumStartY, rightBoxW, totBoxH).stroke(borderCol);

      let ty = sumStartY + 4;
      for (const tl of totalLines) {
        doc
          .fontSize(fsSmall)
          .font(tl.bold ? "Helvetica-Bold" : "Helvetica")
          .fillColor(ink)
          .text(tl.label, rightBoxX + 6, ty + 2, { width: rightBoxW * 0.55 });
        doc.text(tl.value, rightBoxX + rightBoxW * 0.55, ty + 2, {
          width: rightBoxW * 0.45 - 6,
          align: "right"
        });
        ty += totRowH;
      }

      const netBarY = sumStartY + totBoxH - netBarH;
      doc.rect(rightBoxX, netBarY, rightBoxW, netBarH).fillAndStroke(totalBg, navy);
      doc
        .fontSize(isA5 ? 8 : 9)
        .font("Helvetica-Bold")
        .fillColor(navy)
        .text(isUnpaid ? "BALANCE DUE" : "TOTAL RECEIPT", rightBoxX + 6, netBarY + 6, {
          width: rightBoxW * 0.52
        });
      doc.text(fmtRs(invoice.total_receipt_paise || 0), rightBoxX + rightBoxW * 0.48, netBarY + 6, {
        width: rightBoxW * 0.52 - 6,
        align: "right"
      });

      doc.y = Math.max(leftEndY, sumStartY + totBoxH) + 10;

      // ==================== QR CODES & COMPLIANCE FOOTER ====================
      ensurePageSpace(doc, 76, bottomReserve);
      const qrBoxY = doc.y;
      const qrSize = isA5 ? 46 : 54;
      doc.rect(margin, qrBoxY, contentW, qrSize + 18).stroke(borderCol);

      doc.image(verifyQrPng, margin + 8, qrBoxY + 5, { width: qrSize });
      doc
        .fontSize(fsSmall - 0.5)
        .font("Helvetica-Bold")
        .fillColor(navy)
        .text("Verify Invoice", margin + 8, qrBoxY + qrSize + 7, { width: qrSize, align: "center" });

      let infoX = margin + qrSize + 18;
      if (upiQrPng) {
        doc.image(upiQrPng, infoX, qrBoxY + 5, { width: qrSize });
        doc
          .fontSize(fsSmall - 0.5)
          .font("Helvetica-Bold")
          .fillColor(navy)
          .text("Scan UPI Pay", infoX, qrBoxY + qrSize + 7, { width: qrSize, align: "center" });
        infoX += qrSize + 14;
      }

      const infoW = margin + contentW - infoX - 8;
      doc
        .fontSize(fsSmall - 0.5)
        .font("Helvetica")
        .fillColor(slate)
        .text("E-Invoice IRN: [Reserved — TODO: CONFIRM WITH CA: e-invoicing applicability]", infoX, qrBoxY + 8, {
          width: infoW
        })
        .text(`Check-out Time: ${invoice.checkout_time || "9:30 A.M."} | Subject to Mandarmani Jurisdiction`, infoX, qrBoxY + 24, {
          width: infoW
        })
        .text(hideGst ? "This is a computer-generated invoice." : "This is a computer-generated GST invoice.", infoX, qrBoxY + 38, { width: infoW });

      doc.y = qrBoxY + qrSize + 24;
    }

    // ==================== OPTIONAL ANNEXURES (A4 / A5) ====================
    if (options.includeRoomingAnnexure && !is80mm) {
      doc.addPage();
      doc.rect(margin, margin, contentW, 4).fill(teal);
      doc
        .fontSize(isA5 ? 10 : 12)
        .fillColor(navy)
        .font("Helvetica-Bold")
        .text("ANNEXURE A: GROUP ROOMING LIST (NO ID NUMBERS)", margin, margin + 12);
      doc
        .fontSize(isA5 ? 7 : 8)
        .fillColor(slate)
        .font("Helvetica")
        .text(`Invoice: ${invoice.invoice_number}  |  Group: ${gb.group_code} (${gb.group_name || ""})`);
      doc.moveDown(0.5);

      const members = (db.data.groupMembers || []).filter((m: any) => m.group_booking_id === groupId);
      const rCols = { num: 28, name: contentW - 28 - 80 - 40 - 70, cat: 80, age: 40, room: 70 };
      const rHeadY = doc.y;
      doc.rect(margin, rHeadY, contentW, 17).fillAndStroke(navy, navy);
      doc.fontSize(7.5).font("Helvetica-Bold").fillColor("#ffffff");
      doc.text("#", margin + 3, rHeadY + 4.5, { width: rCols.num - 6, align: "center" });
      doc.text("Guest Name", margin + rCols.num + 4, rHeadY + 4.5, { width: rCols.name - 8 });
      doc.text("Category", margin + rCols.num + rCols.name + 4, rHeadY + 4.5, { width: rCols.cat - 8 });
      doc.text("Age", margin + rCols.num + rCols.name + rCols.cat + 2, rHeadY + 4.5, {
        width: rCols.age - 4,
        align: "center"
      });
      doc.text("Room", margin + contentW - rCols.room + 2, rHeadY + 4.5, {
        width: rCols.room - 6,
        align: "center"
      });
      doc.y = rHeadY + 17;

      doc.font("Helvetica").fillColor(ink).fontSize(7.5);
      members.forEach((m: any, idx: number) => {
        ensurePageSpace(doc, 16, bottomReserve);
        const ry = doc.y;
        if (idx % 2 === 1) doc.rect(margin, ry, contentW, 16).fill("#f8fafc");
        doc.rect(margin, ry, contentW, 16).stroke(borderCol);
        doc.fillColor(ink);
        doc.text(String(idx + 1), margin + 3, ry + 4, { width: rCols.num - 6, align: "center" });
        doc.text(String(m.full_name || ""), margin + rCols.num + 4, ry + 4, { width: rCols.name - 8, ellipsis: true });
        doc.text(String(m.guest_category || "adult"), margin + rCols.num + rCols.name + 4, ry + 4, {
          width: rCols.cat - 8
        });
        doc.text(m.age ? String(m.age) : "-", margin + rCols.num + rCols.name + rCols.cat + 2, ry + 4, {
          width: rCols.age - 4,
          align: "center"
        });
        doc.text(String(m.room_number || "Unassigned"), margin + contentW - rCols.room + 2, ry + 4, {
          width: rCols.room - 6,
          align: "center"
        });
        doc.y = ry + 16;
      });
    }

    if (options.includeStatementAnnexure && !is80mm) {
      doc.addPage();
      doc.rect(margin, margin, contentW, 4).fill(teal);
      doc
        .fontSize(isA5 ? 10 : 12)
        .fillColor(navy)
        .font("Helvetica-Bold")
        .text("ANNEXURE B: DAY-BY-DAY MEALS & SERVICES STATEMENT", margin, margin + 12);
      doc
        .fontSize(isA5 ? 7 : 8)
        .fillColor(slate)
        .font("Helvetica")
        .text(`Invoice: ${invoice.invoice_number}  |  Group: ${gb.group_code} (${gb.group_name || ""})`);
      doc.moveDown(0.5);

      const sCols = { date: 86, type: 54, desc: contentW - 86 - 54 - 55 - 70, qty: 55, amt: 70 };
      const sHeadY = doc.y;
      doc.rect(margin, sHeadY, contentW, 17).fillAndStroke(navy, navy);
      doc.fontSize(7.5).font("Helvetica-Bold").fillColor("#ffffff");
      doc.text("Date & Time", margin + 4, sHeadY + 4.5, { width: sCols.date - 8 });
      doc.text("Type", margin + sCols.date + 4, sHeadY + 4.5, { width: sCols.type - 8 });
      doc.text("Details", margin + sCols.date + sCols.type + 4, sHeadY + 4.5, { width: sCols.desc - 8 });
      doc.text("Qty / Pax", margin + contentW - sCols.amt - sCols.qty + 2, sHeadY + 4.5, {
        width: sCols.qty - 4,
        align: "center"
      });
      doc.text("Amount", margin + contentW - sCols.amt + 2, sHeadY + 4.5, {
        width: sCols.amt - 6,
        align: "right"
      });
      doc.y = sHeadY + 17;

      const entries: Array<{ dt: string; type: string; desc: string; qty: string; amt: number }> = [];
      for (const m of (db.data.groupMeals || []).filter(
        (x: any) => x.group_booking_id === groupId && x.status !== "cancelled"
      )) {
        entries.push({
          dt: `${m.meal_date} ${m.meal_time || ""}`,
          type: "Meal",
          desc: `${m.place || "restaurant"} (${m.selection_mode === "a_la_carte" ? "Menu Order" : "Set Menu"})`,
          qty: `${(m.adults_count || 0) + (m.children_count || 0)} Pax`,
          amt: m.total_paise || 0
        });
      }
      for (const s of (db.data.groupServices || []).filter(
        (x: any) => x.group_booking_id === groupId && x.status !== "cancelled"
      )) {
        entries.push({
          dt: `${s.service_date} ${s.service_time || ""}`,
          type: "Service",
          desc: String(s.name || ""),
          qty: `x${s.quantity || 1}`,
          amt: s.total_paise || 0
        });
      }

      doc.font("Helvetica").fillColor(ink).fontSize(7.5);
      entries.forEach((ent, idx) => {
        ensurePageSpace(doc, 16, bottomReserve);
        const ry = doc.y;
        if (idx % 2 === 1) doc.rect(margin, ry, contentW, 16).fill("#f8fafc");
        doc.rect(margin, ry, contentW, 16).stroke(borderCol);
        doc.fillColor(ink);
        doc.text(ent.dt, margin + 4, ry + 4, { width: sCols.date - 8 });
        doc.text(ent.type, margin + sCols.date + 4, ry + 4, { width: sCols.type - 8 });
        doc.text(ent.desc, margin + sCols.date + sCols.type + 4, ry + 4, { width: sCols.desc - 8, ellipsis: true });
        doc.text(ent.qty, margin + contentW - sCols.amt - sCols.qty + 2, ry + 4, {
          width: sCols.qty - 4,
          align: "center"
        });
        doc.font("Helvetica-Bold").text(fmtNum(ent.amt), margin + contentW - sCols.amt + 2, ry + 4, {
          width: sCols.amt - 6,
          align: "right"
        });
        doc.font("Helvetica");
        doc.y = ry + 16;
      });
    }

    // Page x of y footer + Signature row on A4/A5
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (!is80mm) {
        const footerY = doc.page.height - margin - 18;
        doc
          .moveTo(margin, footerY - 4)
          .lineTo(doc.page.width - margin, footerY - 4)
          .stroke(borderCol);
        doc
          .fontSize(7)
          .fillColor(slate)
          .font("Helvetica")
          .text(
            `Page ${i + 1} of ${range.count}   |   Check-out: ${invoice.checkout_time || "9:30 A.M."}   |   Customer's Sign   |   Manager   |   Authorised Signatory`,
            margin,
            footerY,
            { align: "center", width: contentW }
          );
      }
    }

    doc.end();
  });

  const sha256Hash = invoice.pdf_hash || crypto.createHash("sha256").update(buffer).digest("hex");
  if (!invoice.pdf_hash) {
    db.updateInvoice(invoice.id, { pdf_hash: sha256Hash });
  }
  if (isDuplicate) {
    db.updateInvoice(invoice.id, { reprint_count: (invoice.reprint_count || 0) + 1 });
  }

  return {
    buffer,
    filename: `${invoice.invoice_number.replace(/[^a-zA-Z0-9-_]/g, "_")}_${format}.pdf`,
    invoiceNumber: invoice.invoice_number,
    sha256Hash
  };
}
