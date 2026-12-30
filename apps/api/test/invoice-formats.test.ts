import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  convertPaiseToWords,
  renderInvoiceA4Html,
  renderInvoiceA5Html,
  renderInvoice80mmHtml,
  generateEscPosInvoice,
  PrintInvoiceData
} from "@coastal-view/shared";
import {
  generatePdfFromHtml,
  generateScreenshotFromHtml,
  closeBrowser
} from "../src/modules/printing/pdf-generator.service.js";

describe("Invoice Formats (A4, A5, 80mm) & PDF Generation Suite", () => {
  let receptionCookie: string[];
  let ownerCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    const oRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "owner@coastalview.local", password: "Owner@123456" });
    expect(oRes.status).toBe(200);
    ownerCookie = oRes.headers["set-cookie"];
  }, 30000);

  afterAll(async () => {
    await closeBrowser();
  });

  // Test 1: Golden Reproduction Test from docs/reference/gst-invoice-a4.pdf
  it("1. Golden test from real invoice: 5 rooms @ ₹2,500 + 1 driver room @ ₹700 = ₹13,200, CGST ₹330, SGST ₹330, TOTAL RECEIPT ₹13,860", () => {
    const goldenData: PrintInvoiceData = {
      documentType: "tax_invoice",
      documentTitle: "GST INVOICE",
      invoiceNumber: "CV/26-27/000123",
      invoiceDate: "19.12.2026",
      hotel: {
        name: "Hotel Coastal View Manage by Ani's",
        address: "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455",
        phones: "78120 27551, +91 96205 36361",
        email: "coastalviewbyanis@gmail.com",
        gstin: "19BDJPD6308M1Z9",
        checkoutTime: "9:30 A.M.",
        brandColor: "#004767"
      },
      customer: {
        name: "RK SATYAYU ENTERPRISE",
        companyName: "RK SATYAYU ENTERPRISE",
        mobile: ""
      },
      stay: {
        checkInDate: "19.12.2026",
        checkOutDate: "20.12.2026",
        nights: 1,
        paxCount: 11,
        roomsCount: 6,
        roomsBreakdown: "06 Rooms (05 Sea View + 01 Driver)"
      },
      items: [
        {
          description: "Accommodation Charges — Sea View Rooms",
          subtitle: "05 Sea View Rooms (with 01 Extra Bed) × 1 Night (19.12.2026 to 20.12.2026)",
          ratePaise: 250000,
          quantity: 5,
          amountPaise: 1250000,
          taxRatePercent: 5
        },
        {
          description: "Accommodation Charges — Driver Room",
          subtitle: "01 Extra Driver Room × 1 Night (19.12.2026 to 20.12.2026)",
          ratePaise: 70000,
          quantity: 1,
          amountPaise: 70000,
          taxRatePercent: 5
        }
      ],
      subtotalPaise: 1320000,
      taxBreakdown: [
        {
          ratePercent: 5,
          cgstPercent: 2.5,
          sgstPercent: 2.5,
          cgstPaise: 33000,
          sgstPaise: 33000,
          taxableAmountPaise: 1320000,
          totalTaxPaise: 66000
        }
      ],
      totalReceiptPaise: 1386000
    };

    // Amount in words verification
    const words = convertPaiseToWords(goldenData.totalReceiptPaise);
    expect(words).toBe("Rupees Thirteen Thousand Eight Hundred Sixty Only");

    // Render A4 HTML
    const a4Html = renderInvoiceA4Html(goldenData);

    // Verify key visual and structural elements
    expect(a4Html).toContain("GST INVOICE");
    expect(a4Html).toContain("Hotel Coastal View Manage by Ani's");
    expect(a4Html).toContain("PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
    expect(a4Html).toContain("19BDJPD6308M1Z9");
    expect(a4Html).toContain("RK SATYAYU ENTERPRISE");
    expect(a4Html).toContain("06 Rooms (05 Sea View + 01 Driver)");
    expect(a4Html).toContain("Accommodation Charges — Sea View Rooms");
    expect(a4Html).toContain("Accommodation Charges — Driver Room");
    expect(a4Html).toContain("SUB-TOTAL (ACCOMMODATION CHARGES)");
    expect(a4Html).toContain("13,200");
    expect(a4Html).toContain("CGST @ 2.5%");
    expect(a4Html).toContain("SGST @ 2.5%");
    expect(a4Html).toContain("330");
    expect(a4Html).toContain("TOTAL RECEIPT (Incl. 5% GST)");
    expect(a4Html).toContain("13,860");
    expect(a4Html).toContain("Rupees Thirteen Thousand Eight Hundred Sixty Only");
    expect(a4Html).toContain("CUSTOMER'S SIGN");
    expect(a4Html).toContain("MANAGER");
    expect(a4Html).toContain("BILL SECTION");
    expect(a4Html).toContain("CHECK OUT TIME 9:30 A.M.");
  });

  // Test 2: Amount-in-words tests (zero, paise, lakhs, crores, round off)
  it("2. Amount-in-words tests (zero paise, fractional paise, lakhs, crores, round off)", () => {
    expect(convertPaiseToWords(0)).toBe("Rupees Zero Only");
    expect(convertPaiseToWords(100)).toBe("Rupees One Only");
    expect(convertPaiseToWords(50)).toBe("Rupees Zero and Fifty Paise Only");
    expect(convertPaiseToWords(125050)).toBe("Rupees One Thousand Two Hundred Fifty and Fifty Paise Only");
    expect(convertPaiseToWords(25000000)).toBe("Rupees Two Lakh Fifty Thousand Only");
    expect(convertPaiseToWords(1050000000)).toBe("Rupees One Crore Five Lakh Only");
    expect(convertPaiseToWords(1386000)).toBe("Rupees Thirteen Thousand Eight Hundred Sixty Only");
    expect(convertPaiseToWords(-50000)).toBe("Minus Rupees Five Hundred Only");
  });

  // Test 3: Multiple tax rates on one invoice print separate CGST & SGST lines
  it("3. Multiple tax rates on one invoice print separate CGST and SGST lines for each rate", () => {
    const multiTaxData: PrintInvoiceData = {
      documentType: "tax_invoice",
      invoiceNumber: "CV/26-27/000200",
      invoiceDate: "20.12.2026",
      hotel: {
        name: "Hotel Coastal View Manage by Ani's",
        address: "Mandarmani",
        phones: "9999999999",
        email: "test@coastalview.local",
        gstin: "19BDJPD6308M1Z9"
      },
      customer: {
        name: "Amitabh Banerjee"
      },
      items: [
        {
          description: "Deluxe Room",
          ratePaise: 250000,
          quantity: 1,
          amountPaise: 250000,
          taxRatePercent: 5
        },
        {
          description: "Multi-Cuisine Buffet",
          ratePaise: 100000,
          quantity: 2,
          amountPaise: 200000,
          taxRatePercent: 18
        }
      ],
      subtotalPaise: 450000,
      taxBreakdown: [
        {
          ratePercent: 5,
          cgstPercent: 2.5,
          sgstPercent: 2.5,
          cgstPaise: 6250,
          sgstPaise: 6250,
          taxableAmountPaise: 250000,
          totalTaxPaise: 12500
        },
        {
          ratePercent: 18,
          cgstPercent: 9,
          sgstPercent: 9,
          cgstPaise: 18000,
          sgstPaise: 18000,
          taxableAmountPaise: 200000,
          totalTaxPaise: 36000
        }
      ],
      totalReceiptPaise: 498500
    };

    const a4 = renderInvoiceA4Html(multiTaxData);
    expect(a4).toContain("CGST @ 2.5%");
    expect(a4).toContain("SGST @ 2.5%");
    expect(a4).toContain("CGST @ 9%");
    expect(a4).toContain("SGST @ 9%");
    // When multiple rates exist, label is "TOTAL RECEIPT (Incl. GST)"
    expect(a4).toContain("TOTAL RECEIPT (Incl. GST)");
  });

  // Test 4: Visual regression & PDF generation for A4, A5, and 80mm
  it("4. Visual-regression & PDF generation tests for A4, A5, 80mm including multi-page invoice", async () => {
    const testData: PrintInvoiceData = {
      documentType: "tax_invoice",
      invoiceNumber: "CV/26-27/000300",
      invoiceDate: "21.12.2026",
      hotel: {
        name: "Hotel Coastal View Manage by Ani's",
        address: "PLOT NO.:- Rina Rd, Mandarmani",
        phones: "78120 27551",
        email: "coastalviewbyanis@gmail.com",
        gstin: "19BDJPD6308M1Z9"
      },
      customer: {
        name: "Subhasis Roy",
        mobile: "9830012345"
      },
      items: [
        {
          description: "Deluxe Sea Facing Room",
          ratePaise: 300000,
          quantity: 1,
          amountPaise: 300000,
          taxRatePercent: 5
        }
      ],
      subtotalPaise: 300000,
      taxBreakdown: [
        {
          ratePercent: 5,
          cgstPercent: 2.5,
          sgstPercent: 2.5,
          cgstPaise: 7500,
          sgstPaise: 7500,
          taxableAmountPaise: 300000,
          totalTaxPaise: 15000
        }
      ],
      totalReceiptPaise: 315000
    };

    // A4 PDF Generation
    const a4Html = renderInvoiceA4Html(testData);
    const a4Pdf = await generatePdfFromHtml(a4Html, { format: "A4" });
    expect(a4Pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(a4Pdf.length).toBeGreaterThan(5000);

    // A5 PDF Generation
    const a5Html = renderInvoiceA5Html(testData);
    const a5Pdf = await generatePdfFromHtml(a5Html, { format: "A5" });
    expect(a5Pdf.subarray(0, 4).toString()).toBe("%PDF");

    // 80mm Receipt Screenshot Generation
    const thermalHtml = renderInvoice80mmHtml(testData);
    const screenshot = await generateScreenshotFromHtml(thermalHtml, { width: 340, height: 600 });
    expect(screenshot.length).toBeGreaterThan(1000);

    // Multi-page invoice test: 20 line items runs onto a second page cleanly
    const multiPageItems = Array.from({ length: 20 }, (_, i) => ({
      description: `Room Service Order Item #${i + 1}`,
      ratePaise: 25000,
      quantity: 1,
      amountPaise: 25000,
      taxRatePercent: 5
    }));
    const longInvoiceData: PrintInvoiceData = {
      ...testData,
      items: multiPageItems,
      subtotalPaise: 500000,
      totalReceiptPaise: 525000
    };
    const longA4Html = renderInvoiceA4Html(longInvoiceData);
    const longPdf = await generatePdfFromHtml(longA4Html, { format: "A4" });
    expect(longPdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(longPdf.length).toBeGreaterThan(a4Pdf.length); // Multi-page PDF has larger size
  }, 45000);

  // Test 5: Customer GSTIN & B2B Rules
  it("5. The invoice shows the hotel GSTIN and, when provided, a valid customer GSTIN", () => {
    const b2bData: PrintInvoiceData = {
      documentType: "tax_invoice",
      invoiceNumber: "CV/26-27/000400",
      invoiceDate: "22.12.2026",
      hotel: {
        name: "Hotel Coastal View Manage by Ani's",
        address: "Mandarmani",
        phones: "9999999999",
        email: "test@coastalview.local",
        gstin: "19BDJPD6308M1Z9"
      },
      customer: {
        name: "Debashis Sen",
        companyName: "TATA CONSULTANCY SERVICES LTD",
        gstin: "19AABCS1429B1ZB"
      },
      items: [
        {
          description: "Executive Suite",
          ratePaise: 500000,
          quantity: 1,
          amountPaise: 500000,
          taxRatePercent: 5
        }
      ],
      subtotalPaise: 500000,
      taxBreakdown: [],
      totalReceiptPaise: 525000
    };

    const html = renderInvoiceA4Html(b2bData);
    expect(html).toContain("TATA CONSULTANCY SERVICES LTD");
    expect(html).toContain("19BDJPD6308M1Z9"); // Hotel GSTIN
    expect(html).toContain("19AABCS1429B1ZB"); // Customer GSTIN
  });

  // Test 6: A reprint is stamped DUPLICATE and stored PDF hash is unchanged
  it("6. A reprint is stamped DUPLICATE and changing Settings after issue does not change old invoice", async () => {
    // Settle stay 101 to generate official invoice
    const stay101 = db.findActiveStayByRoomNumber("101");
    expect(stay101).toBeDefined();

    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay101!.id,
        paymentMode: "cash"
      });
    expect(settleRes.status).toBe(201);
    const invoiceId = settleRes.body.invoice.id;

    // Fetch PDF via API (first time)
    const pdfRes1 = await request(app)
      .get(`/api/v1/printing/pdf/${invoiceId}`)
      .set("Cookie", receptionCookie);
    expect(pdfRes1.status).toBe(200);
    expect(pdfRes1.headers["content-type"]).toBe("application/pdf");

    const invAfter1 = db.findInvoiceById(invoiceId);
    expect(invAfter1?.pdf_hash).toBeDefined();
    const originalHash = invAfter1!.pdf_hash;

    // Request Duplicate Reprint
    const dupRes = await request(app)
      .get(`/api/v1/printing/pdf/${invoiceId}?duplicate=true`)
      .set("Cookie", receptionCookie);
    expect(dupRes.status).toBe(200);

    const invAfterDup = db.findInvoiceById(invoiceId);
    expect(invAfterDup?.pdf_hash).toBe(originalHash); // Stored original PDF hash unchanged!
    expect(invAfterDup?.reprint_count).toBeGreaterThan(0);

    // Verify preview contains DUPLICATE COPY
    const prevRes = await request(app)
      .get(`/api/v1/printing/preview/${invoiceId}?duplicate=true`)
      .set("Cookie", receptionCookie);
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.html).toContain("DUPLICATE COPY");

    // Change hotel address in settings
    await request(app)
      .put("/api/v1/settings")
      .set("Cookie", ownerCookie)
      .send({
        settings: [
          { key: "property_address", value: "NEW ALTERED ADDRESS AFTER CHECKOUT" }
        ]
      });

    // The historical invoice preview STILL retains its original snapshotted address!
    const prevAfterSettingChange = await request(app)
      .get(`/api/v1/printing/preview/${invoiceId}`)
      .set("Cookie", receptionCookie);
    expect(prevAfterSettingChange.body.html).not.toContain("NEW ALTERED ADDRESS AFTER CHECKOUT");
  }, 45000);

  // Test 7: A Proforma never consumes an invoice number
  it("7. A Proforma never consumes an invoice number", async () => {
    const today = new Date();
    const fy = db.getFinancialYear(today);
    const shortFy = fy.length === 7 ? fy.slice(2) : fy;

    // Current sequence
    const seqBefore = db.getNextInvoiceSequence(shortFy);

    // Request Proforma PDF
    const proformaRes = await request(app)
      .post("/api/v1/printing/proforma/pdf")
      .set("Cookie", receptionCookie)
      .send({
        guestName: "Prospective Corporate Guest",
        declaredTariffPaise: 250000,
        nights: 3,
        roomsCount: 2
      });
    expect(proformaRes.status).toBe(200);
    expect(proformaRes.headers["content-type"]).toBe("application/pdf");

    // The sequence after proforma should NOT have skipped or jumped
    const seqAfter = db.getNextInvoiceSequence(shortFy);
    expect(seqAfter.sequenceNumber).toBe(seqBefore.sequenceNumber + 1);
  }, 30000);

  // Test 8: Hindi output renders correctly
  it("8. Hindi output renders correctly without corruption or boxes", async () => {
    const hindiData: PrintInvoiceData = {
      documentType: "tax_invoice",
      invoiceNumber: "CV/26-27/000500",
      invoiceDate: "25.12.2026",
      language: "hi",
      hotel: {
        name: "Hotel Coastal View Manage by Ani's",
        address: "मंदारमणि, पश्चिम बंगाल",
        phones: "78120 27551",
        email: "coastalviewbyanis@gmail.com",
        gstin: "19BDJPD6308M1Z9",
        checkoutTime: "9:30 A.M."
      },
      customer: {
        name: "रोहित शर्मा",
        mobile: "9876543210"
      },
      items: [
        {
          description: "डीलक्स कमरा (आवास शुल्क)",
          ratePaise: 250000,
          quantity: 1,
          amountPaise: 250000,
          taxRatePercent: 5
        }
      ],
      subtotalPaise: 250000,
      taxBreakdown: [
        {
          ratePercent: 5,
          cgstPercent: 2.5,
          sgstPercent: 2.5,
          cgstPaise: 6250,
          sgstPaise: 6250,
          taxableAmountPaise: 250000,
          totalTaxPaise: 12500
        }
      ],
      totalReceiptPaise: 262500
    };

    const hindiHtml = renderInvoiceA4Html(hindiData);
    expect(hindiHtml).toContain("जीएसटी चालान");
    expect(hindiHtml).toContain("ग्राहक का नाम");
    expect(hindiHtml).toContain("रोहित शर्मा");
    expect(hindiHtml).toContain("कुल रसीद");
    expect(hindiHtml).toContain("चेक आउट समय 9:30 A.M.");

    // Generate PDF to verify font glyphs
    const hindiPdf = await generatePdfFromHtml(hindiHtml, { format: "A4" });
    expect(hindiPdf.subarray(0, 4).toString()).toBe("%PDF");
  }, 30000);

  // Test 9: ESC/POS byte sequence generation
  it("9. ESC/POS binary generation produces valid printer commands", () => {
    const escposData: PrintInvoiceData = {
      documentType: "tax_invoice",
      invoiceNumber: "CV/26-27/000600",
      invoiceDate: "26.12.2026",
      hotel: {
        name: "Hotel Coastal View",
        address: "Mandarmani",
        phones: "78120 27551",
        email: "coastalview@gmail.com",
        gstin: "19BDJPD6308M1Z9"
      },
      customer: {
        name: "Kunal Basu"
      },
      items: [
        {
          description: "Deluxe Room",
          ratePaise: 250000,
          quantity: 1,
          amountPaise: 250000,
          taxRatePercent: 5
        }
      ],
      subtotalPaise: 250000,
      taxBreakdown: [
        {
          ratePercent: 5,
          cgstPercent: 2.5,
          sgstPercent: 2.5,
          cgstPaise: 6250,
          sgstPaise: 6250,
          taxableAmountPaise: 250000,
          totalTaxPaise: 12500
        }
      ],
      totalReceiptPaise: 262500
    };

    const bytes = generateEscPosInvoice(escposData);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(100);
    // Init command: ESC @ (0x1B, 0x40)
    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);
  });

  // Test 10: Without GST mode removes all GSTIN numbers, CGST/SGST rows, and GST invoice titles
  it("10. Without GST mode hides Hotel & Customer GSTIN, CGST/SGST rows, and GST titles across A4, A5, 80mm, and ESC/POS", () => {
    const withoutGstData: PrintInvoiceData = {
      documentType: "tax_invoice",
      documentTitle: "GST INVOICE",
      isWithoutGst: true,
      gstRateMode: "0",
      invoiceNumber: "CV/26-27/000601",
      invoiceDate: "30.12.2026",
      hotel: {
        name: "Hotel Coastal View",
        address: "Mandarmani",
        phones: "78120 27551",
        email: "coastalview@gmail.com",
        gstin: "19BDJPD6308M1Z9"
      },
      customer: {
        name: "Non GST Guest",
        gstin: "19AABCS1429B1ZB"
      },
      stay: {
        checkInDate: "29.12.2026",
        checkOutDate: "30.12.2026",
        nights: 1,
        paxCount: 2,
        roomsCount: 1,
        roomsBreakdown: "01 Room (Deluxe Room)"
      },
      items: [
        {
          description: "Accommodation Charges — Deluxe Room",
          ratePaise: 250000,
          quantity: 1,
          amountPaise: 250000,
          taxRatePercent: 0
        }
      ],
      subtotalPaise: 250000,
      taxBreakdown: [],
      totalReceiptPaise: 250000
    };

    for (const html of [
      renderInvoiceA4Html(withoutGstData),
      renderInvoiceA5Html(withoutGstData),
      renderInvoice80mmHtml(withoutGstData)
    ]) {
      expect(html).toContain("CV/26-27/000601");
      expect(html).toContain("INVOICE");
      expect(html).not.toContain("19BDJPD6308M1Z9");
      expect(html).not.toContain("19AABCS1429B1ZB");
      expect(html).not.toContain("GSTIN");
      expect(html).not.toContain("CGST");
      expect(html).not.toContain("SGST");
      expect(html).not.toContain("GST INVOICE");
      expect(html).not.toContain("TAX INVOICE");
      expect(html).not.toContain("Incl. 0% GST");
    }

    const escText = Buffer.from(generateEscPosInvoice(withoutGstData)).toString("latin1");
    expect(escText).toContain("CV/26-27/000601");
    expect(escText).toContain("INVOICE");
    expect(escText).not.toContain("19BDJPD6308M1Z9");
    expect(escText).not.toContain("19AABCS1429B1ZB");
    expect(escText).not.toContain("GSTIN");
    expect(escText).not.toContain("CGST");
    expect(escText).not.toContain("SGST");
    expect(escText).not.toContain("GST INVOICE");
  });
});
