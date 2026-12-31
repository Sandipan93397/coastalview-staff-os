import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { buildWhatsAppClickToChatUrl, normalizeWhatsAppPhone } from "@coastal-view/shared";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 5: WhatsApp Templates, Message Log, Consent & Manual Send Tests", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let housekeeperCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    expect(hRes.status).toBe(200);
    housekeeperCookie = hRes.headers["set-cookie"];
  });

  describe("1. RBAC & Authentication Guards", () => {
    it("blocks unauthenticated requests with 401", async () => {
      const res = await request(app).get("/api/v1/whatsapp/templates");
      expect(res.status).toBe(401);
    });

    it("blocks housekeeping role from WhatsApp endpoints with 403", async () => {
      const res = await request(app)
        .get("/api/v1/whatsapp/logs")
        .set("Cookie", housekeeperCookie);
      expect(res.status).toBe(403);
    });

    it("blocks reception from editing templates (manager/owner only) with 403", async () => {
      const res = await request(app)
        .patch("/api/v1/whatsapp/templates/welcome")
        .set("Cookie", receptionCookie)
        .send({ body_en: "Tampered body" });
      expect(res.status).toBe(403);
    });
  });

  describe("2. Templates Management", () => {
    it("lists the 4 core templates (welcome, booking_confirmation, invoice, checkout_thanks)", async () => {
      const res = await request(app)
        .get("/api/v1/whatsapp/templates")
        .set("Cookie", receptionCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.provider.mode).toBe("mock");

      const keys = res.body.templates.map((t: any) => t.key);
      expect(keys).toContain("welcome");
      expect(keys).toContain("booking_confirmation");
      expect(keys).toContain("invoice");
      expect(keys).toContain("checkout_thanks");
    });

    it("allows manager to edit a template and writes an audit log", async () => {
      const res = await request(app)
        .patch("/api/v1/whatsapp/templates/welcome")
        .set("Cookie", managerCookie)
        .send({
          body_en: "Namaste {{guest_name}}, warm welcome to {{hotel_name}}! Room {{room_number}} is ready."
        });

      expect(res.status).toBe(200);
      expect(res.body.template.body_en).toContain("warm welcome");

      const audits = db.getAuditLogs().filter(a => a.action === "whatsapp:template_updated");
      expect(audits.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("3. Manual Send & Template Rendering", () => {
    it("sends a welcome template in English and logs it with clickToChatUrl", async () => {
      const res = await request(app)
        .post("/api/v1/whatsapp/send")
        .set("Cookie", receptionCookie)
        .send({
          recipientMobile: "9876543210",
          recipientName: "Aarav Sharma",
          templateKey: "welcome",
          language: "en",
          placeholders: {
            room_number: "104"
          }
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.log.status).toBe("sent");
      expect(res.body.log.message_text).toContain("Aarav Sharma");
      expect(res.body.log.message_text).toContain("104");
      expect(res.body.clickToChatUrl).toContain("https://wa.me/919876543210");
    });

    it("sends an invoice template in Hindi", async () => {
      const res = await request(app)
        .post("/api/v1/whatsapp/send")
        .set("Cookie", managerCookie)
        .send({
          recipientMobile: "9876500001",
          recipientName: "Priya Verma",
          templateKey: "invoice",
          language: "hi",
          placeholders: {
            invoice_number: "INV-2026-009",
            amount: "13860",
            invoice_link: "https://coastalview.local/inv/9"
          }
        });

      expect(res.status).toBe(200);
      expect(res.body.log.language).toBe("hi");
      expect(res.body.log.message_text).toContain("INV-2026-009");
      expect(res.body.log.message_text).toContain("13860");
    });
  });

  describe("4. Consent Enforcement & Message Log Filtering", () => {
    it("blocks sending when guest has opted out and logs blocked_no_consent", async () => {
      const optOutRes = await request(app)
        .patch("/api/v1/whatsapp/consents")
        .set("Cookie", receptionCookie)
        .send({
          mobile: "9876543210",
          guestName: "Aarav Sharma",
          optedIn: false,
          source: "opt_out_reply"
        });

      expect(optOutRes.status).toBe(200);
      expect(optOutRes.body.consent.opted_in).toBe(false);

      const sendRes = await request(app)
        .post("/api/v1/whatsapp/send")
        .set("Cookie", receptionCookie)
        .send({
          recipientMobile: "9876543210",
          recipientName: "Aarav Sharma",
          templateKey: "checkout_thanks",
          language: "en",
          placeholders: { room_number: "104" }
        });

      expect(sendRes.status).toBe(403);
      expect(sendRes.body.log.status).toBe("blocked_no_consent");
    });

    it("allows sending again after guest opts back in", async () => {
      await request(app)
        .patch("/api/v1/whatsapp/consents")
        .set("Cookie", receptionCookie)
        .send({
          mobile: "9876543210",
          guestName: "Aarav Sharma",
          optedIn: true,
          source: "manual"
        });

      const sendRes = await request(app)
        .post("/api/v1/whatsapp/send")
        .set("Cookie", receptionCookie)
        .send({
          recipientMobile: "9876543210",
          recipientName: "Aarav Sharma",
          templateKey: "checkout_thanks",
          language: "en",
          placeholders: { room_number: "104" }
        });

      expect(sendRes.status).toBe(200);
      expect(sendRes.body.log.status).toBe("sent");
    });

    it("lists message logs with status filter and accurate summary stats", async () => {
      const res = await request(app)
        .get("/api/v1/whatsapp/logs?status=blocked_no_consent")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.logs.length).toBeGreaterThanOrEqual(1);
      expect(res.body.logs.every((l: any) => l.status === "blocked_no_consent")).toBe(true);
      expect(res.body.stats.totalSent).toBeGreaterThanOrEqual(3);
      expect(res.body.stats.blockedCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe("5. Free 1-Click WhatsApp Web Helpers & Integrations Status", () => {
    it("normalizes Indian 0-prefixed, 10-digit, +91 numbers and invalid strings safely", () => {
      expect(normalizeWhatsAppPhone("9876543210")).toBe("919876543210");
      expect(normalizeWhatsAppPhone("09876543210")).toBe("919876543210");
      expect(normalizeWhatsAppPhone("+91 98765-43210")).toBe("919876543210");
      expect(normalizeWhatsAppPhone("RECEPTION BOOKING")).toBe("");

      expect(buildWhatsAppClickToChatUrl("09876543210", "Hello")).toBe("https://wa.me/919876543210?text=Hello");
      expect(buildWhatsAppClickToChatUrl("RECEPTION BOOKING", "Hello")).toBe("https://wa.me/?text=Hello");
    });

    it("reports free click_to_chat mode as ready in Settings and WhatsApp APIs", async () => {
      const tplRes = await request(app)
        .get("/api/v1/whatsapp/templates")
        .set("Cookie", receptionCookie);
      expect(tplRes.status).toBe(200);
      expect(tplRes.body.provider.deliveryChannel).toBe("click_to_chat");

      const settingsRes = await request(app)
        .get("/api/v1/settings")
        .set("Cookie", managerCookie);
      expect(settingsRes.status).toBe(200);
      expect(settingsRes.body.integrationsStatus.whatsappConfigured).toBe(true);
      expect(settingsRes.body.integrationsStatus.whatsappDetails?.mode).toBe("click_to_chat");
      expect(settingsRes.body.integrationsStatus.whatsappDetails?.googleReviewUrl).toBe("https://maps.app.goo.gl/xgaDe7bycUQSDMvt9");
    });

    it("includes Google review link in checkout_thanks template and auto-fetches stay room details by mobile", async () => {
      const tplRes = await request(app)
        .get("/api/v1/whatsapp/templates")
        .set("Cookie", receptionCookie);
      expect(tplRes.status).toBe(200);
      expect(tplRes.body.provider.reviewUrl).toBe("https://maps.app.goo.gl/xgaDe7bycUQSDMvt9");
      const checkoutTpl = tplRes.body.templates.find((t: any) => t.key === "checkout_thanks");
      expect(checkoutTpl.variables).toContain("review_link");
      expect(checkoutTpl.body_en).toContain("{{review_link}}");
      expect(checkoutTpl.body_hi).toContain("{{review_link}}");

      const firstStay = db.getStays()[0];
      expect(firstStay).toBeDefined();
      const occ = (db as any).data.stayOccupants.find((o: any) => o.stay_id === firstStay.id);
      const guest = occ ? db.findGuestById(occ.guest_id) : undefined;
      expect(guest?.mobile).toBeTruthy();

      const lookupRes = await request(app)
        .get(`/api/v1/whatsapp/guest-details?mobile=${encodeURIComponent(guest!.mobile)}`)
        .set("Cookie", receptionCookie);
      expect(lookupRes.status).toBe(200);
      expect(lookupRes.body.found).toBe(true);
      expect(lookupRes.body.guestName).toBe(guest!.full_name);
      expect(lookupRes.body.placeholders.room_number).toBe(firstStay.room_number);
      expect(lookupRes.body.placeholders.review_link).toBe("https://maps.app.goo.gl/xgaDe7bycUQSDMvt9");

      const sendRes = await request(app)
        .post("/api/v1/whatsapp/send")
        .set("Cookie", receptionCookie)
        .send({
          recipientMobile: guest!.mobile,
          templateKey: "checkout_thanks",
          language: "en"
        });
      expect(sendRes.status).toBe(200);
      expect(sendRes.body.log.message_text).toContain(firstStay.room_number);
      expect(sendRes.body.log.message_text).toContain("https://maps.app.goo.gl/xgaDe7bycUQSDMvt9");
    });

    it("prioritizes upcoming reservation details for booking_confirmation and lists quick-pick bookings", async () => {
      const room = db.getRooms()[db.getRooms().length - 1];
      const guest = db.resolveOrCreateGuest({ fullName: "Kiran Verma", mobile: "9811122334" });
      const created = db.createReservation(
        guest.id,
        room.id,
        "2027-02-10",
        "2027-02-12",
        250000
      );
      created.reservation.booking_reference = "RES-2027-KV";
      db.save();

      const bookingsRes = await request(app)
        .get("/api/v1/whatsapp/bookings")
        .set("Cookie", receptionCookie);
      expect(bookingsRes.status).toBe(200);
      const matchBooking = bookingsRes.body.bookings.find((b: any) => b.id === created.reservation.id);
      expect(matchBooking).toBeDefined();
      expect(matchBooking.bookingRef).toBe("RES-2027-KV");
      expect(matchBooking.checkInDate).toBe("2027-02-10");
      expect(matchBooking.checkOutDate).toBe("2027-02-12");
      expect(matchBooking.roomNumber).toBe(room.room_number);

      const lookupRes = await request(app)
        .get("/api/v1/whatsapp/guest-details?mobile=9811122334&templateKey=booking_confirmation")
        .set("Cookie", receptionCookie);
      expect(lookupRes.status).toBe(200);
      expect(lookupRes.body.found).toBe(true);
      expect(lookupRes.body.placeholders.booking_ref).toBe("RES-2027-KV");
      expect(lookupRes.body.placeholders.check_in_date).toBe("2027-02-10");
      expect(lookupRes.body.placeholders.check_out_date).toBe("2027-02-12");
      expect(lookupRes.body.placeholders.room_type).toContain(`Room ${room.room_number}`);

      const sendRes = await request(app)
        .post("/api/v1/whatsapp/send")
        .set("Cookie", receptionCookie)
        .send({
          recipientMobile: "9811122334",
          templateKey: "booking_confirmation",
          language: "en"
        });
      expect(sendRes.status).toBe(200);
      expect(sendRes.body.log.message_text).toContain("RES-2027-KV");
      expect(sendRes.body.log.message_text).toContain("2027-02-10");
      expect(sendRes.body.log.message_text).toContain("2027-02-12");
      expect(sendRes.body.log.message_text).toContain(`Room ${room.room_number}`);
    });

    it("auto-fetches proforma for uninvoiced bookings and issued invoice for checked-out stays, both verifiable publicly without PII", async () => {
      // 1) Confirmed uninvoiced booking -> Proforma estimate autofill & public verification
      const profLookup = await request(app)
        .get("/api/v1/whatsapp/guest-details?mobile=9811122334&templateKey=invoice")
        .set("Cookie", receptionCookie);
      expect(profLookup.status).toBe(200);
      expect(profLookup.body.hasIssuedInvoice).toBe(false);
      expect(profLookup.body.placeholders.invoice_number).toBe("PROFORMA-RES-2027-KV");
      expect(Number(String(profLookup.body.placeholders.amount).replace(/,/g, ""))).toBeGreaterThan(0);
      expect(profLookup.body.placeholders.invoice_link).toContain("/verify-invoice/PROFORMA-RES-2027-KV");

      const profSend = await request(app)
        .post("/api/v1/whatsapp/send")
        .set("Cookie", receptionCookie)
        .send({ recipientMobile: "9811122334", templateKey: "invoice", language: "en" });
      expect(profSend.status).toBe(200);
      expect(profSend.body.log.message_text).toContain("PROFORMA-RES-2027-KV");
      expect(profSend.body.log.message_text).toContain(profLookup.body.placeholders.amount);

      const profVerifyUrl = new URL(profLookup.body.placeholders.invoice_link);
      const profToken = profVerifyUrl.searchParams.get("t");
      expect(profToken).toBeTruthy();

      const pubProfRes = await request(app).get("/api/v1/public/verify-invoice/PROFORMA-RES-2027-KV");
      expect(pubProfRes.status).toBe(200);
      expect(pubProfRes.body.verified).toBe(true);
      expect(pubProfRes.body.isProforma).toBe(true);
      expect(pubProfRes.body.fullInvoiceAccess).toBe(false);
      expect(pubProfRes.body.printData?.customer?.name).toBe("Verified Guest");
      expect(pubProfRes.body.printData?.items?.length).toBeGreaterThan(0);
      expect(JSON.stringify(pubProfRes.body)).not.toContain("9811122334");
      expect(JSON.stringify(pubProfRes.body)).not.toContain("Kiran Verma");

      const signedProfRes = await request(app).get(
        `/api/v1/public/verify-invoice/PROFORMA-RES-2027-KV?t=${encodeURIComponent(profToken!)}`
      );
      expect(signedProfRes.status).toBe(200);
      expect(signedProfRes.body.fullInvoiceAccess).toBe(true);
      expect(signedProfRes.body.printData?.customer?.name).toBe("Kiran Verma");
      expect(signedProfRes.body.printData?.items?.length).toBeGreaterThan(0);

      const unsignedProfPdf = await request(app).get("/api/v1/public/verify-invoice/pdf?ref=PROFORMA-RES-2027-KV");
      expect(unsignedProfPdf.status).toBe(403);

      const signedProfPdf = await request(app).get(
        `/api/v1/public/verify-invoice/pdf?ref=PROFORMA-RES-2027-KV&t=${encodeURIComponent(profToken!)}&format=a4`
      );
      expect(signedProfPdf.status).toBe(200);
      expect(String(signedProfPdf.headers["content-type"] || "")).toContain("application/pdf");

      // 2) Checked-out stay with issued invoice -> real invoice number, amount & public verification
      db.data.invoices.push({
        id: "inv_wa_test_1",
        invoice_number: "CV/2026-27/000999",
        financial_year: "2026-27",
        sequence_number: 999,
        stay_id: "stay_wa_999",
        customer_name: "Meera Sen",
        customer_mobile: "9830011223",
        no_of_pax: "2 Persons",
        total_rooms: "01 Room (Deluxe Room)",
        invoice_date: "31.12.2026",
        check_in_date: "30.12.2026",
        check_out_date: "31.12.2026",
        nights: 1,
        items: [
          {
            description: "Accommodation Charges — Deluxe Room",
            subtext: "01 Deluxe Room × 1 Night (30.12.2026 to 31.12.2026)",
            ratePaise: 300000,
            quantity: 1,
            amountPaise: 300000,
            taxRatePercent: 5,
            sacCode: "996311"
          }
        ],
        subtotal_paise: 300000,
        cgst_paise: 7500,
        sgst_paise: 7500,
        igst_paise: 0,
        total_receipt_paise: 315000,
        created_by: "usr_manager",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      db.save();

      const invLookup = await request(app)
        .get("/api/v1/whatsapp/guest-details?mobile=9830011223&templateKey=invoice")
        .set("Cookie", receptionCookie);
      expect(invLookup.status).toBe(200);
      expect(invLookup.body.hasIssuedInvoice).toBe(true);
      expect(invLookup.body.placeholders.invoice_number).toBe("CV/2026-27/000999");
      expect(invLookup.body.placeholders.amount).toBe("3,150.00");
      expect(invLookup.body.placeholders.invoice_link).toContain("/verify-invoice/CV%2F2026-27%2F000999");
      const invVerifyUrl = new URL(invLookup.body.placeholders.invoice_link);
      const invToken = invVerifyUrl.searchParams.get("t");
      expect(invToken).toBeTruthy();

      const pubInvRes = await request(app).get("/api/v1/public/verify-invoice/CV%2F2026-27%2F000999");
      expect(pubInvRes.status).toBe(200);
      expect(pubInvRes.body.verified).toBe(true);
      expect(pubInvRes.body.isProforma).toBe(false);
      expect(pubInvRes.body.fullInvoiceAccess).toBe(false);
      expect(pubInvRes.body.invoiceNumber).toBe("CV/2026-27/000999");
      expect(pubInvRes.body.grandTotalPaise).toBe(315000);
      expect(pubInvRes.body.printData?.customer?.name).toBe("Verified Guest");
      expect(pubInvRes.body.printData?.items?.length).toBeGreaterThan(0);
      expect(JSON.stringify(pubInvRes.body)).not.toContain("Meera Sen");
      expect(JSON.stringify(pubInvRes.body)).not.toContain("9830011223");

      const signedInvRes = await request(app).get(
        `/api/v1/public/verify-invoice/CV%2F2026-27%2F000999?t=${encodeURIComponent(invToken!)}`
      );
      expect(signedInvRes.status).toBe(200);
      expect(signedInvRes.body.fullInvoiceAccess).toBe(true);
      expect(signedInvRes.body.printData?.customer?.name).toBe("Meera Sen");
      expect(signedInvRes.body.printData?.customer?.mobile).toBe("9830011223");
      expect(signedInvRes.body.printData?.items?.length).toBeGreaterThan(0);

      const unsignedInvPdf = await request(app).get("/api/v1/public/verify-invoice/pdf?ref=CV%2F2026-27%2F000999");
      expect(unsignedInvPdf.status).toBe(403);

      const signedInvPdf = await request(app).get(
        `/api/v1/public/verify-invoice/pdf?ref=CV%2F2026-27%2F000999&t=${encodeURIComponent(invToken!)}&format=a4`
      );
      expect(signedInvPdf.status).toBe(200);
      expect(String(signedInvPdf.headers["content-type"] || "")).toContain("application/pdf");
    });
  });
});
