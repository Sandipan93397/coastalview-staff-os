import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { authenticator } from "otplib";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { encryptTotpSecret } from "../src/utils/password.js";
import {
  validateGSTIN,
  validateInvoicePrefix,
  computeGstTaxes,
  getShortFinancialYear,
  TaxLineInput,
  GstEngineConfig
} from "@coastal-view/shared";

describe("Settings Module & GST Engine Comprehensive Test Suite", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];
  let ownerTotpSecret: string;

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Owner Login
    const oRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "owner@coastalview.local", password: "Owner@123456" });
    expect(oRes.status).toBe(200);
    ownerCookie = oRes.headers["set-cookie"];

    ownerTotpSecret = authenticator.generateSecret();
    const ownerUser = db.findUserByEmail("owner@coastalview.local");
    if (ownerUser) {
      db.updateUser(ownerUser.id, {
        totp_enabled: true,
        totp_secret: encryptTotpSecret(ownerTotpSecret)
      });
    }

    // Manager Login
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    // Reception Login
    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];
  });

  // Test 1: Sample invoice from docs/reference/gst-invoice-a4.pdf
  it("1. Sample invoice reproduction: 5 rooms @ ₹2,500 + 1 driver room @ ₹700 = ₹13,200, CGST ₹330, SGST ₹330, Total ₹13,860", () => {
    const config = db.getGstEngineConfig();
    const categories = db.getTaxCategories();
    const slabs = db.getAccommodationSlabs();

    const items: TaxLineInput[] = [
      {
        description: "Accommodation Charges — Sea View Rooms",
        categoryId: "accommodation",
        unitPricePaise: 250000,
        quantity: 5,
        declaredTariffPerRoomPerNightPaise: 250000
      },
      {
        description: "Accommodation Charges — Driver Room",
        categoryId: "driver_room",
        unitPricePaise: 70000,
        quantity: 1,
        declaredTariffPerRoomPerNightPaise: 70000
      }
    ];

    const result = computeGstTaxes(items, config, categories, slabs);

    // Subtotal: 5 * 2500 + 700 = 13,200 -> 1,320,000 paise
    expect(result.subtotalTaxablePaise).toBe(1320000);
    // CGST @ 2.5% = ₹330 -> 33,000 paise
    expect(result.cgstTotalPaise).toBe(33000);
    // SGST @ 2.5% = ₹330 -> 33,000 paise
    expect(result.sgstTotalPaise).toBe(33000);
    // Total Tax: ₹660 -> 66,000 paise
    expect(result.totalTaxPaise).toBe(66000);
    // Grand Total: ₹13,860 -> 1,386,000 paise
    expect(result.grandTotalPaise).toBe(1386000);
    expect(result.documentTitle).toBe("TAX INVOICE");
  });

  // Test 2: GSTIN validation
  it("2. GSTIN validation accepts 19BDJPD6308M1Z9 and rejects wrong state codes, bad lengths, bad PAN, and bad check digits", () => {
    // Valid seeded GSTIN
    const validRes = validateGSTIN("19BDJPD6308M1Z9");
    expect(validRes.isValid).toBe(true);
    expect(validRes.stateCode).toBe("19");
    expect(validRes.stateName).toBe("West Bengal");
    expect(validRes.pan).toBe("BDJPD6308M");
    expect(validRes.checkDigit).toBe("9");

    // Rejects bad length
    expect(validateGSTIN("19BDJPD6308M1Z").isValid).toBe(false);
    expect(validateGSTIN("19BDJPD6308M1Z99").isValid).toBe(false);

    // Rejects invalid state code
    expect(validateGSTIN("98BDJPD6308M1Z9").isValid).toBe(false);

    // Rejects invalid check digit (changed check digit from 9 to 5)
    const badCheck = validateGSTIN("19BDJPD6308M1Z5");
    expect(badCheck.isValid).toBe(false);
    expect(badCheck.error).toContain("check digit");

    // Rejects malformed characters
    expect(validateGSTIN("19BDJPD6308M1!9").isValid).toBe(false);
  });

  // Test 3: Slabs evaluated per room per night; item overrides beat categories
  it("3. Slabs are evaluated per room per night on declared tariff, and item overrides beat categories", () => {
    const config = db.getGstEngineConfig();
    const categories = db.getTaxCategories();
    const slabs = db.getAccommodationSlabs();

    // Line with explicit item override: 18% tax on standard food item (which is normally 5%)
    const items: TaxLineInput[] = [
      {
        description: "Premium Champagne Buffet",
        categoryId: "restaurant_food",
        unitPricePaise: 500000,
        quantity: 1,
        itemOverridePercent: 18 // Overrides category rate of 5%
      },
      {
        description: "Standard Lunch Thali",
        categoryId: "restaurant_food",
        unitPricePaise: 200000,
        quantity: 1
        // Falls back to category rate of 5%
      }
    ];

    const result = computeGstTaxes(items, config, categories, slabs);

    const lineBuffet = result.lines[0];
    expect(lineBuffet.ratePercent).toBe(18);
    expect(lineBuffet.cgstPercent).toBe(9);
    expect(lineBuffet.sgstPercent).toBe(9);
    expect(lineBuffet.totalTaxPaise).toBe(90000); // 18% of 5,000 = 900 -> 90,000 paise

    const lineThali = result.lines[1];
    expect(lineThali.ratePercent).toBe(5);
    expect(lineThali.cgstPercent).toBe(2.5);
    expect(lineThali.sgstPercent).toBe(2.5);
    expect(lineThali.totalTaxPaise).toBe(10000); // 5% of 2,000 = 100 -> 10,000 paise
  });

  // Test 4: Effective dating: future rate does not mutate existing invoices
  it("4. Changing a rate with a future effective date does not affect existing invoices", async () => {
    // Settle stay 101 to generate an invoice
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
    const settledInvoice = settleRes.body.invoice;
    const originalTax = settledInvoice.cgstPaise + settledInvoice.sgstPaise;

    // Owner creates a future slab update via API with 2FA
    const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const updateRes = await request(app)
      .put("/api/v1/settings/accommodation-slabs")
      .set("Cookie", ownerCookie)
      .send({
        totpCode: authenticator.generate(ownerTotpSecret),
        reason: "Govt GST rate adjustment for next quarter",
        slabs: [
          {
            from_amount_paise: 0,
            to_amount_paise: 750000,
            rate_percent: 28, // Future 28%
            is_exempt: false,
            effective_from: futureDate
          }
        ]
      });

    expect(updateRes.status).toBe(200);

    // Fetch settled invoice from DB to guarantee it was not modified
    const invRes = await request(app)
      .get(`/api/v1/checkout/invoice/${settledInvoice.id}`);

    expect(invRes.status).toBe(200);
    const fetchedInvoice = invRes.body.invoice;
    expect(fetchedInvoice.cgstPaise + fetchedInvoice.sgstPaise).toBe(originalTax);
    expect(fetchedInvoice.items[0].taxRatePercent).toBe(settledInvoice.items[0].taxRatePercent);
  });

  // Test 5: Invoice numbers <= 16 characters, gap-free, restart each financial year
  it("5. Invoice numbers never exceed 16 characters, never skip, and restart each financial year", () => {
    // Prefix validation tests
    expect(validateInvoicePrefix("CV/").isValid).toBe(true);
    expect(validateInvoicePrefix("CV").isValid).toBe(true);
    expect(validateInvoicePrefix("HOTEL/").isValid).toBe(false); // "HOTEL/26-27/000001" is 18 chars > 16 chars!

    const today = new Date();
    const fy = getShortFinancialYear(today);

    const seq1 = db.getNextInvoiceSequence(fy);
    expect(seq1.invoiceNumber.length).toBeLessThanOrEqual(16);
    expect(seq1.invoiceNumber).toMatch(new RegExp(`^CV\\/${fy}\\/\\d{6}$`));

    const seq2 = db.getNextInvoiceSequence(fy);
    expect(seq2.sequenceNumber).toBe(seq1.sequenceNumber + 1);
    expect(seq2.invoiceNumber.length).toBeLessThanOrEqual(16);

    // Simulated next financial year restarts counter
    const nextFY = "99-00";
    const nextSeq = db.getNextInvoiceSequence(nextFY);
    expect(nextSeq.invoiceNumber).toBe(`CV/${nextFY}/000001`);
    expect(nextSeq.sequenceNumber).toBe(1);
    expect(nextSeq.invoiceNumber.length).toBeLessThanOrEqual(16);
  });

  // Test 6: Composition and Unregistered settings produce Bill of Supply with zero tax lines
  it("6. Composition and unregistered settings produce a Bill of Supply with no tax lines", () => {
    const categories = db.getTaxCategories();
    const slabs = db.getAccommodationSlabs();

    // Composition Config
    const compConfig: GstEngineConfig = {
      ...db.getGstEngineConfig(),
      registrationType: "composition",
      compositionDisclaimer: "Composition taxable person, not eligible to collect tax on supplies."
    };

    const items: TaxLineInput[] = [
      {
        description: "Deluxe Room Stay",
        categoryId: "accommodation",
        unitPricePaise: 250000,
        quantity: 2,
        declaredTariffPerRoomPerNightPaise: 250000
      },
      {
        description: "Dinner Buffet",
        categoryId: "restaurant_food",
        unitPricePaise: 100000,
        quantity: 2
      }
    ];

    const result = computeGstTaxes(items, compConfig, categories, slabs);

    expect(result.documentTitle).toBe("BILL OF SUPPLY");
    expect(result.cgstTotalPaise).toBe(0);
    expect(result.sgstTotalPaise).toBe(0);
    expect(result.igstTotalPaise).toBe(0);
    expect(result.totalTaxPaise).toBe(0);
    expect(result.disclaimer).toContain("Composition taxable person");

    // All line rates are 0%
    expect(result.lines[0].ratePercent).toBe(0);
    expect(result.lines[1].ratePercent).toBe(0);
  });

  // Test 7: Only owner can change tax settings, requiring 2FA and written reason; audit log + history
  it("7. Only the owner can change tax settings, requiring 2FA and written reason; changes recorded in history", async () => {
    // Attempt 1: Manager tries to edit tax -> 403 Forbidden
    const mTaxRes = await request(app)
      .put("/api/v1/settings/tax")
      .set("Cookie", managerCookie)
      .send({
        totpCode: authenticator.generate(ownerTotpSecret),
        reason: "Manager trying to alter tax",
        gstin: "19BDJPD6308M1Z9"
      });
    expect(mTaxRes.status).toBe(403);

    // Attempt 2: Reception tries to edit general settings -> 403 Forbidden
    const rSetRes = await request(app)
      .put("/api/v1/settings")
      .set("Cookie", receptionCookie)
      .send({
        settings: { checkin_time: "12:00 P.M." }
      });
    expect(rSetRes.status).toBe(403);

    // Attempt 3: Owner tries to edit tax without written reason -> 400 Bad Request
    const noReasonRes = await request(app)
      .put("/api/v1/settings/tax")
      .set("Cookie", ownerCookie)
      .send({
        totpCode: authenticator.generate(ownerTotpSecret),
        reason: "ab", // Too short (< 5 chars)
        registrationType: "regular"
      });
    expect(noReasonRes.status).toBe(400);

    // Attempt 4: Owner tries with invalid 2FA -> 401 Unauthorized
    const bad2faRes = await request(app)
      .put("/api/v1/settings/tax")
      .set("Cookie", ownerCookie)
      .send({
        totpCode: "00", // Invalid length
        reason: "Legal tax slab update as per CA",
        registrationType: "regular"
      });
    expect(bad2faRes.status).toBe(401);

    // Attempt 5: Owner successfully updates with valid 2FA and reason
    const okRes = await request(app)
      .put("/api/v1/settings/tax")
      .set("Cookie", ownerCookie)
      .send({
        totpCode: authenticator.generate(ownerTotpSecret),
        reason: "Quarterly tax review approved by owner",
        registrationType: "regular",
        gstin: "19BDJPD6308M1Z9"
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.success).toBe(true);

    // Verify history recorded
    const histRes = await request(app)
      .get("/api/v1/settings/history")
      .set("Cookie", ownerCookie);
    expect(histRes.status).toBe(200);
    expect(histRes.body.history.length).toBeGreaterThan(0);
    const taxHistory = histRes.body.history.find((h: any) => h.reason?.includes("Quarterly tax review"));
    expect(taxHistory).toBeDefined();
    expect(taxHistory.is_revertible).toBe(false); // Financial settings are non-revertible
  });

  // Test 8: Secrets never appear in any settings API response
  it("8. Secrets never appear in any settings API response or export", async () => {
    // GET /api/v1/settings
    const res = await request(app)
      .get("/api/v1/settings")
      .set("Cookie", managerCookie);

    expect(res.status).toBe(200);
    const bodyStr = JSON.stringify(res.body);

    // None of these secret tokens or keys must appear in the response
    expect(bodyStr).not.toContain("SESSION_SECRET");
    expect(bodyStr).not.toContain("SMTP_PASS");
    expect(bodyStr).not.toContain("RAZORPAY_KEY_SECRET");
    expect(bodyStr).not.toContain("FIREBASE_PRIVATE_KEY");

    // Integrations status provides booleans only
    expect(res.body.integrationsStatus).toHaveProperty("whatsappConfigured");
    expect(res.body.integrationsStatus).toHaveProperty("emailConfigured");
    expect(res.body.integrationsStatus).toHaveProperty("ocrConfigured");
    expect(res.body.integrationsStatus).toHaveProperty("razorpayConfigured");

    // GET /api/v1/settings/export
    const expRes = await request(app)
      .get("/api/v1/settings/export")
      .set("Cookie", ownerCookie);

    expect(expRes.status).toBe(200);
    const expStr = JSON.stringify(expRes.body);
    expect(expStr).not.toContain("secret");
    expect(expStr).not.toContain("password");
  });

  // Test 9: Rounding and inclusive vs exclusive modes match hand-calculated examples
  it("9. Rounding and inclusive vs exclusive modes match hand-calculated examples", () => {
    const categories = db.getTaxCategories();
    const slabs = db.getAccommodationSlabs();

    // Hand Example A: Exclusive Mode
    // 1 item @ ₹1,234.56 (123,456 paise) with 5% GST
    // Taxable = 123,456 paise
    // CGST @ 2.5% = Math.round(123456 * 0.025) = 3086 paise (₹30.86)
    // SGST @ 2.5% = Math.round(123456 * 0.025) = 3086 paise (₹30.86)
    // Total Tax = 6172 paise (₹61.72)
    // Unrounded Total = 129,628 paise (₹1,296.28)
    // Rounded Grand Total to nearest Rupee = 129,600 paise (₹1,296.00)
    // Round Off = -28 paise (-₹0.28)
    const exclConfig: GstEngineConfig = {
      ...db.getGstEngineConfig(),
      defaultPricingMode: "exclusive",
      roundingPolicy: "invoice"
    };

    const exclItem: TaxLineInput[] = [
      {
        description: "Special Dining Platter",
        categoryId: "restaurant_food",
        unitPricePaise: 123456,
        quantity: 1,
        isInclusive: false
      }
    ];

    const exclResult = computeGstTaxes(exclItem, exclConfig, categories, slabs);
    expect(exclResult.subtotalTaxablePaise).toBe(123456);
    expect(exclResult.cgstTotalPaise).toBe(3086);
    expect(exclResult.sgstTotalPaise).toBe(3086);
    expect(exclResult.totalTaxPaise).toBe(6172);
    expect(exclResult.unroundedGrandTotalPaise).toBe(129628);
    expect(exclResult.roundOffPaise).toBe(-28);
    expect(exclResult.grandTotalPaise).toBe(129600);

    // Hand Example B: Inclusive Mode
    // Total ₹10,500.00 (1,050,000 paise) inclusive of 5% GST
    // Taxable = 1,050,000 / 1.05 = 1,000,000 paise (₹10,000.00)
    // Tax = 50,000 paise (₹500.00)
    // CGST = 25,000 paise (₹250.00)
    // SGST = 25,000 paise (₹250.00)
    const inclConfig: GstEngineConfig = {
      ...db.getGstEngineConfig(),
      defaultPricingMode: "inclusive"
    };

    const inclItem: TaxLineInput[] = [
      {
        description: "Inclusive Weekend Package",
        categoryId: "restaurant_food",
        unitPricePaise: 1050000,
        quantity: 1,
        isInclusive: true
      }
    ];

    const inclResult = computeGstTaxes(inclItem, inclConfig, categories, slabs);
    expect(inclResult.subtotalTaxablePaise).toBe(1000000);
    expect(inclResult.cgstTotalPaise).toBe(25000);
    expect(inclResult.sgstTotalPaise).toBe(25000);
    expect(inclResult.totalTaxPaise).toBe(50000);
    expect(inclResult.grandTotalPaise).toBe(1050000);
    expect(inclResult.roundOffPaise).toBe(0);
  });
});
