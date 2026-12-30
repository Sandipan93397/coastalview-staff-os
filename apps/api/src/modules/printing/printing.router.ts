import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import {
  renderInvoiceA4Html,
  renderInvoiceA5Html,
  renderInvoice80mmHtml,
  generateEscPosInvoice,
  isWithoutGstMode,
  PrintInvoiceData,
  PrintLanguage,
  PrintFormat
} from "@coastal-view/shared";
import {
  generatePdfFromHtml,
  generateInvoicePdfFromData,
  storeInvoicePdfInVault
} from "./pdf-generator.service.js";
import { mapInvoiceRecordToPrintData } from "./invoice-mapper.js";
import {
  attachGroupedSectionsToInvoicePrintData,
  buildRestaurantBillBundle
} from "./tax-treatment-bill.service.js";

export const printingRouter = Router();

// Helper to choose HTML generator based on format
export function getHtmlForFormat(data: PrintInvoiceData, format: PrintFormat = "a4"): string {
  if (format === "a5") return renderInvoiceA5Html(data);
  if (format === "80mm") return renderInvoice80mmHtml(data);
  return renderInvoiceA4Html(data);
}

/**
 * GET /api/v1/printing/preview/:id
 * Generate standalone HTML and data for preview modal in web UI
 */
printingRouter.get("/preview/:id", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  try {
    const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
    const invoice = db.findInvoiceById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: "Invoice not found" });
    }

    const format = (req.query.format as PrintFormat) || "a4";
    const language = (req.query.lang as PrintLanguage) || "en";
    const compactMode = req.query.compact === "true";
    const isDuplicate = req.query.duplicate === "true" || ((invoice.reprint_count || 0) > 0);

    const rawPrintData = mapInvoiceRecordToPrintData(invoice, { format, language, isDuplicate });
    const { printData, taxResult } = attachGroupedSectionsToInvoicePrintData(invoice, rawPrintData, compactMode);
    const html = getHtmlForFormat(printData, format);

    return res.json({
      success: true,
      format,
      language,
      compactMode,
      html,
      invoice: printData,
      explanation: taxResult.explanation,
      warnings: taxResult.warnings
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to generate preview" });
  }
});

/**
 * GET /api/v1/printing/restaurant-bill/:orderId
 * Grouped Restaurant Bill preview (with optional Separate Packaged Goods Bill + How Tax Was Calculated)
 */
printingRouter.get("/restaurant-bill/:orderId", requireAuth, requireRole(["owner", "manager", "reception", "waiter"]), (req: Request, res: Response) => {
  try {
    const order = db.findOrderById(String(req.params.orderId));
    if (!order) return res.status(404).json({ error: "Order not found." });
    const format = (req.query.format as PrintFormat) || "80mm";
    const language = (req.query.lang as PrintLanguage) || "en";
    const compactMode = req.query.compact === "true";
    const requireClassified = req.query.requireClassified === "true";

    const bundle = buildRestaurantBillBundle(order, {
      compactMode,
      requireClassified,
      language
    });

    return res.json({
      success: true,
      format,
      compactMode,
      primary: bundle.primary,
      secondary: bundle.secondary || null,
      htmlPrimary: getHtmlForFormat(bundle.primary, format),
      htmlSecondary: bundle.secondary ? getHtmlForFormat(bundle.secondary, format) : null,
      warnings: bundle.warnings,
      explanation: bundle.taxResult.explanation
    });
  } catch (err: any) {
    const status = String(err?.message || "").startsWith("UNCLASSIFIED_TAX_ITEM") ? 400 : 500;
    return res.status(status).json({ error: err.message || "Failed to generate restaurant bill" });
  }
});

/**
 * GET /api/v1/printing/pdf/:id
 * Generate or return binary PDF from vault, with optional DUPLICATE stamp
 */
printingRouter.get("/pdf/:id", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  try {
    const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
    const invoice = db.findInvoiceById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: "Invoice not found" });
    }

    const format = (req.query.format as PrintFormat) || "a4";
    const language = (req.query.lang as PrintLanguage) || "en";
    const isDuplicate = req.query.duplicate === "true" || ((invoice.reprint_count || 0) > 0);

    const printData = mapInvoiceRecordToPrintData(invoice, { format, language, isDuplicate });
    const html = getHtmlForFormat(printData, format);

    const pdfBuffer = await generateInvoicePdfFromData(printData, html, format);

    // If first time generated and not duplicate, save in vault
    if (!invoice.pdf_hash && !isDuplicate) {
      const { filePath, sha256Hash } = storeInvoicePdfInVault((invoice.id || ""), pdfBuffer);
      db.updateInvoice((invoice.id || ""), {
        pdf_path: filePath,
        pdf_hash: sha256Hash
      });
    }

    // Increment reprint count if requested as duplicate
    if (isDuplicate) {
      db.updateInvoice((invoice.id || ""), {
        reprint_count: (invoice.reprint_count || 0) + 1
      });
    }

    const sanitizedInvNumber = invoice.invoice_number.replace(/[^a-zA-Z0-9-_]/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="Invoice-${sanitizedInvNumber}.pdf"`);
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.end(pdfBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to generate PDF" });
  }
});

/**
 * POST /api/v1/printing/proforma/pdf
 * Generate Proforma / Booking Quote PDF (marked NOT A TAX INVOICE, consumes ZERO invoice numbers)
 */
printingRouter.post("/proforma/pdf", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  try {
    const {
      guestName,
      customerMobile,
      checkInDate,
      checkOutDate,
      nights,
      paxCount,
      roomType,
      declaredTariffPaise,
      roomsCount,
      advancePaise,
      gstRateMode,
      gstOverridePercent,
      isWithoutGst
    } = req.body;

    const nightsVal = Number(nights) || 1;
    const roomsCountVal = Number(roomsCount) || 1;
    const tariff = Number(declaredTariffPaise) || 250000;
    const subtotalPaise = tariff * roomsCountVal * nightsVal;
    const hideGst = Boolean(isWithoutGst) || isWithoutGstMode(gstRateMode, gstOverridePercent);

    // Evaluate GST rate via accommodation slabs unless Without GST
    const slabs = db.getAccommodationSlabs();
    const activeSlabs = slabs.filter(s => !s.effective_to);
    let gstPercent = hideGst ? 0 : 5;
    if (!hideGst) {
      for (const slab of activeSlabs) {
        const minP = slab.from_amount_paise || 0;
        const maxP = slab.to_amount_paise;
        if (tariff >= minP && (maxP === null || tariff <= maxP)) {
          gstPercent = slab.rate_percent;
          break;
        }
      }
    }

    const totalTaxPaise = hideGst ? 0 : Math.round((subtotalPaise * gstPercent) / 100);
    const cgstPaise = Math.round(totalTaxPaise / 2);
    const sgstPaise = totalTaxPaise - cgstPaise;
    const grandTotalPaise = subtotalPaise + totalTaxPaise;

    const proformaData: PrintInvoiceData = {
      documentType: "proforma",
      documentTitle: "PROFORMA INVOICE / BOOKING QUOTE",
      isWithoutGst: hideGst,
      gstRateMode: hideGst ? "0" : (gstRateMode || "auto"),
      invoiceNumber: "PROFORMA-QUOTE",
      invoiceDate: db.formatDateDMY(new Date().toISOString()),
      hotel: {
        name: db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's"),
        address: db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"),
        phones: db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361"),
        email: db.getSettingValue("contact_email", "coastalviewbyanis@gmail.com"),
        gstin: hideGst ? "" : db.getSettingValue("gstin", "19BDJPD6308M1Z9"),
        checkoutTime: db.getSettingValue("checkout_time", "9:30 A.M."),
        brandColor: db.getSettingValue("brand_color", "#004767")
      },
      customer: {
        name: guestName || "Prospective Guest",
        mobile: customerMobile || ""
      },
      stay: {
        checkInDate: checkInDate || db.formatDateDMY(new Date().toISOString()),
        checkOutDate: checkOutDate || db.formatDateDMY(new Date(Date.now() + 86400000).toISOString()),
        nights: nightsVal,
        paxCount: Number(paxCount) || 2,
        roomsCount: roomsCountVal,
        roomsBreakdown: `${String(roomsCountVal).padStart(2, "0")} Rooms (${roomType || "Standard"})`
      },
      items: [
        {
          description: `Accommodation Charges — ${roomType || "Deluxe Rooms"}`,
          subtitle: `${String(roomsCountVal).padStart(2, "0")} Rooms × ${nightsVal} Night(s) (${checkInDate} to ${checkOutDate})`,
          ratePaise: tariff,
          quantity: roomsCountVal * nightsVal,
          amountPaise: subtotalPaise,
          taxRatePercent: gstPercent
        }
      ],
      subtotalPaise,
      taxBreakdown: hideGst
        ? []
        : [
            {
              ratePercent: gstPercent,
              cgstPercent: gstPercent / 2,
              sgstPercent: gstPercent / 2,
              cgstPaise,
              sgstPaise,
              taxableAmountPaise: subtotalPaise,
              totalTaxPaise
            }
          ],
      advancePaise: Number(advancePaise) || 0,
      totalReceiptPaise: grandTotalPaise
    };

    const format = (req.query.format as PrintFormat) || "a4";
    const html = getHtmlForFormat(proformaData, format);
    const pdfBuffer = await generateInvoicePdfFromData(proformaData, html, format);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="Proforma-Quote.pdf"`);
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.end(pdfBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to generate proforma quote" });
  }
});

/**
 * GET /api/v1/printing/escpos/:id
 * Generate ESC/POS byte-array stream for direct thermal printer connection
 */
printingRouter.get("/escpos/:id", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  try {
    const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
    const invoice = db.findInvoiceById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: "Invoice not found" });
    }

    const printData = mapInvoiceRecordToPrintData(invoice, { format: "80mm" });
    const escposBytes = generateEscPosInvoice(printData);

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="receipt-${invoice.invoice_number}.bin"`);
    res.setHeader("Content-Length", escposBytes.length);
    return res.end(Buffer.from(escposBytes));
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to generate ESC/POS stream" });
  }
});

/**
 * POST /api/v1/printing/render-pdf
 * Render any bill/GRC HTML snippet to downloadable PDF
 */
printingRouter.post("/render-pdf", requireAuth, async (req: Request, res: Response) => {
  try {
    const { html, invoiceData, filename = "CoastalView-Bill.pdf", format = "A4" } = req.body || {};
    if ((!html || typeof html !== "string") && !invoiceData) {
      return res.status(400).json({ error: "HTML content or invoiceData is required" });
    }
    const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, "_") || "CoastalView-Bill.pdf";
    const normFormat: PrintFormat =
      String(format).toLowerCase() === "80mm"
        ? "80mm"
        : String(format).toLowerCase() === "a5"
        ? "a5"
        : "a4";
    let pdfBuffer: Buffer;
    if (invoiceData) {
      pdfBuffer = await generateInvoicePdfFromData(invoiceData as PrintInvoiceData, html || "", normFormat);
    } else {
      const pdfOpts =
        normFormat === "80mm"
          ? { width: "80mm", height: "297mm" }
          : normFormat === "a5"
          ? { format: "A5" as const }
          : { format: "A4" as const };
      pdfBuffer = await generatePdfFromHtml(html, pdfOpts);
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.end(pdfBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to generate PDF" });
  }
});
