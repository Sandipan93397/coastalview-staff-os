import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { convertPaiseToWords } from "@coastal-view/shared";

describe("Stage 6: Checkout, Folio Settlement & Tax Invoicing Tests", () => {
  let receptionCookie: string[];
  let stay101Id: string;
  let stay102Id: string;

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Reception staff login
    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });

    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    const stay101 = db.findActiveStayByRoomNumber("101");
    expect(stay101).toBeDefined();
    stay101Id = stay101!.id;

    const stay102 = db.findActiveStayByRoomNumber("102");
    expect(stay102).toBeDefined();
    stay102Id = stay102!.id;
  });

  it("Indian currency words converter produces authentic format", () => {
    expect(convertPaiseToWords(1386000)).toBe("Rupees Thirteen Thousand Eight Hundred Sixty Only");
    expect(convertPaiseToWords(250000)).toBe("Rupees Two Thousand Five Hundred Only");
    expect(convertPaiseToWords(10050)).toBe("Rupees One Hundred and Fifty Paise Only");
    expect(convertPaiseToWords(0)).toBe("Rupees Zero Only");
  });

  it("GET /api/v1/checkout/folio/101 retrieves consolidated stay folio and charges", async () => {
    const res = await request(app)
      .get("/api/v1/checkout/folio/101")
      .set("Cookie", receptionCookie);

    expect(res.status).toBe(200);
    expect(res.body.roomNumber).toBe("101");
    expect(res.body.stayId).toBe(stay101Id);
    expect(res.body.subtotalPaise).toBeGreaterThan(0);
    expect(res.body.cgstPaise).toBeDefined();
    expect(res.body.sgstPaise).toBeDefined();
    expect(res.body.totalGstPaise).toBe(res.body.cgstPaise + res.body.sgstPaise);
  });

  it("GET /api/v1/checkout/folio/999 returns 404 for unassigned room", async () => {
    const res = await request(app)
      .get("/api/v1/checkout/folio/999")
      .set("Cookie", receptionCookie);

    expect(res.status).toBe(404);
    expect(res.body.error).toContain("No active stay found");
  });

  it("POST /api/v1/checkout/settle generates first gap-free sequential invoice (CV/YYYY-YY/000001)", async () => {
    const res = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay101Id,
        paymentMode: "cash",
        customerName: "RK SATYAYU ENTERPRISE",
        customerMobile: "9876543210",
        advanceDeductedPaise: 0,
        extraCharges: [
          {
            description: "Accommodation Charges — Driver Room",
            subtext: "01 Extra Driver Room × 1 Night",
            ratePaise: 70000,
            quantity: 1
          }
        ]
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);

    const inv = res.body.invoice;
    expect(inv).toBeDefined();
    // Must match Indian Financial Year gap-free sequence
    expect(inv.invoiceNumber).toMatch(/^CV\/\d{2,4}-\d{2}\/000001$/);
    expect(inv.hotelName).toBe("Hotel Coastal View Manage by Ani's");
    expect(inv.hotelGstin).toBe("19BDJPD6308M1Z9");
    expect(inv.hotelAddress).toContain("Mandarmani");
    expect(inv.checkoutTime).toBe("9:30 A.M.");
    expect(inv.customerName).toBe("RK SATYAYU ENTERPRISE");
    expect(inv.totalInWords).toContain("Rupees");
    expect(inv.cgstPaise).toBe(Math.round(inv.subtotalPaise * 0.025));
    expect(inv.sgstPaise).toBe(Math.round(inv.subtotalPaise * 0.025));

    // Room 101 must now be in dirty status
    const room101 = db.findRoomByNumber("101");
    expect(room101?.status).toBe("dirty");

    // Stay 101 must be checked_out
    const stay = db.data.stays.find(s => s.id === stay101Id);
    expect(stay?.status).toBe("checked_out");
  });

  it("POST /api/v1/checkout/settle generates strictly sequential invoice (CV/YYYY-YY/000002) with zero gap", async () => {
    const res = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay102Id,
        paymentMode: "upi",
        advanceDeductedPaise: 50000
      });

    expect(res.status).toBe(201);
    const inv = res.body.invoice;
    expect(inv.invoiceNumber).toMatch(/^CV\/\d{2,4}-\d{2}\/000002$/);
    expect(inv.advancePaise).toBe(50000);

    // Room 102 must now be dirty
    const room102 = db.findRoomByNumber("102");
    expect(room102?.status).toBe("dirty");
  });

  it("GET /api/v1/checkout/invoice/:id retrieves settled invoice by ID or Invoice Number", async () => {
    const invoices = db.getInvoices();
    expect(invoices.length).toBeGreaterThanOrEqual(2);

    const first = invoices[0];
    const res = await request(app)
      .get(`/api/v1/checkout/invoice/${first.id}`);

    expect(res.status).toBe(200);
    expect(res.body.invoice.invoiceNumber).toBe(first.invoice_number);
    expect(res.body.invoice.customerName).toBe(first.customer_name);
  });
});
