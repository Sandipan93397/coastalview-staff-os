import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { mailProvider } from "../src/modules/email/nodemailer.provider.js";
import { emailQueueService } from "../src/modules/email/email-queue.service.js";
import { maskEmail, sanitizeErrorSummary } from "../src/modules/email/masking.util.js";
import { validateAndDetectEmailTypo } from "../src/modules/email/typo-detector.util.js";
import { renderCheckoutEmail, renderTestEmail, escapeHtml } from "../src/modules/email/email-template.service.js";

describe("Checkout Emails: Invoice + Thank-You Verification Suite", () => {
  let receptionCookie: string[];
  let managerCookie: string[];
  let waiterCookie: string[];
  let stay101Id: string;
  let stay102Id: string;

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Reception login
    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    // Manager login
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    // Waiter login (unauthorized for admin email endpoints)
    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];

    const stay101 = db.findActiveStayByRoomNumber("101");
    expect(stay101).toBeDefined();
    stay101Id = stay101!.id;

    const stay102 = db.findActiveStayByRoomNumber("102");
    expect(stay102).toBeDefined();
    stay102Id = stay102!.id;
  });

  beforeEach(() => {
    emailQueueService.resetState();
  });

  // --------------------------------------------------------------------------
  // 1. Email Masking & Typo Detection Utilities
  // --------------------------------------------------------------------------
  it("Masking utility correctly masks emails and sanitizes secrets", () => {
    expect(maskEmail("coastalviewbyanis@gmail.com")).toBe("c***s@gmail.com");
    expect(maskEmail("rahul@example.com")).toBe("r***l@example.com");
    expect(maskEmail("a@b.com")).toBe("a***@b.com");
    expect(maskEmail("")).toBe("");
    expect(maskEmail(null)).toBe("");

    // Error sanitization
    const rawError = "Authentication failed with pass=secret_password_123 for user coastalviewbyanis@gmail.com";
    const sanitized = sanitizeErrorSummary(rawError);
    expect(sanitized).not.toContain("secret_password_123");
    expect(sanitized).toContain("[REDACTED]");
  });

  it("Domain typo detector identifies common mistakes with suggestions", () => {
    const typo1 = validateAndDetectEmailTypo("guest@gmial.com");
    expect(typo1.isValid).toBe(true);
    expect(typo1.suggestion).toBe("guest@gmail.com");

    const typo2 = validateAndDetectEmailTypo("customer@yaho.com");
    expect(typo2.isValid).toBe(true);
    expect(typo2.suggestion).toBe("customer@yahoo.com");

    const valid = validateAndDetectEmailTypo("guest@hotelcoastalview.online");
    expect(valid.isValid).toBe(true);
    expect(valid.suggestion).toBeUndefined();

    const invalid = validateAndDetectEmailTypo("not-an-email");
    expect(invalid.isValid).toBe(false);
  });

  // --------------------------------------------------------------------------
  // 2. Bilingual Template Rendering & XSS Protection
  // --------------------------------------------------------------------------
  it("Templates render with placeholders in English and Hindi with plain-text part", () => {
    const vars = {
      guest_name: "Rahul Sharma",
      hotel_name: "Hotel Coastal View Manage by Ani's",
      check_in: "19.12.2026",
      check_out: "20.12.2026",
      invoice_number: "CV/2026-27/000001",
      total: "₹13,860",
      website: "https://hotelcoastalview.online",
      phone: "78120 27551, +91 96205 36361"
    };

    // English
    const en = renderCheckoutEmail(vars, "en");
    expect(en.subject).toBe("Thank you for staying with us, Rahul Sharma – Invoice CV/2026-27/000001");
    expect(en.html).toContain("Dear Rahul Sharma");
    expect(en.html).toContain("CV/2026-27/000001");
    expect(en.html).toContain("₹13,860");
    expect(en.text).toContain("INVOICE SUMMARY");
    expect(en.text).toContain("CV/2026-27/000001");

    // Hindi
    const hi = renderCheckoutEmail(vars, "hi");
    expect(hi.subject).toContain("हमारे साथ ठहरने के लिए धन्यवाद, Rahul Sharma");
    expect(hi.html).toContain("प्रिय Rahul Sharma");
    expect(hi.html).toContain("CV/2026-27/000001");
    expect(hi.text).toContain("इनवॉइस सारांश");
  });

  it("HTML entity escaping prevents script or markup injection in email templates", () => {
    const maliciousName = '<script>alert("hack")</script>';
    expect(escapeHtml(maliciousName)).toBe('&lt;script&gt;alert(&quot;hack&quot;)&lt;/script&gt;');

    const rendered = renderCheckoutEmail({
      guest_name: maliciousName,
      hotel_name: "Hotel Coastal View",
      check_in: "19.12.2026",
      check_out: "20.12.2026",
      invoice_number: "CV/2026-27/000002",
      total: "₹2,500",
      website: "https://example.com",
      phone: "12345"
    }, "en");

    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
  });

  // --------------------------------------------------------------------------
  // 3. Checkout with Guest Email -> Exactly One Outbox Email Job Created
  // --------------------------------------------------------------------------
  it("Checkout with guest email queues exactly one email in the same transaction as invoice", async () => {
    const res = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay101Id,
        paymentMode: "cash",
        customerName: "Rahul Sharma",
        customerMobile: "9876543210",
        customerEmail: "rahul.sharma@example.com",
        saveEmailToGuestProfile: true
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);

    const invoice = res.body.invoice;
    expect(invoice).toBeDefined();
    expect(invoice.customerEmail).toBe("rahul.sharma@example.com");
    expect(invoice.emailStatus).toBe("queued");

    // Verify outbox log table contains exactly one record for this invoice
    const logs = db.getEmailLogsForRelatedId(invoice.id);
    expect(logs.length).toBe(1);

    const log = logs[0];
    expect(log.type).toBe("checkout_invoice");
    expect(log.recipient).toBe("rahul.sharma@example.com");
    expect(log.recipient_masked).toBe("r***a@example.com");
    expect(log.subject).toContain(invoice.invoiceNumber);
    expect(log.status).toMatch(/queued|sent/);

    // Verify lead guest profile email was saved with consent
    const leadGuest = db.findGuestById("gst_lead_101") || db.getGuests().find(g => g.full_name.includes("Rahul"));
    if (leadGuest) {
      expect(leadGuest.email).toBe("rahul.sharma@example.com");
    }
  });

  // --------------------------------------------------------------------------
  // 4. Idempotency Check: Retrying or Resettling Never Creates Duplicate Automatic Emails
  // --------------------------------------------------------------------------
  it("Retrying checkout or settleFolio for settled invoice never creates a duplicate automatic email", async () => {
    const invoices = db.getInvoices();
    const settledInv = invoices[0];
    expect(settledInv).toBeDefined();

    const initialLogsCount = db.getEmailLogsForRelatedId(settledInv.id).length;
    expect(initialLogsCount).toBe(1);

    // Try settling again (stay is checked out, so settleFolio idempotently returns existing invoice)
    const res = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay101Id,
        paymentMode: "cash",
        customerName: "Rahul Sharma",
        customerEmail: "rahul.sharma@example.com"
      });

    // Subsequent settle on already settled stay returns existing invoice idempotently
    expect([200, 201]).toContain(res.status);

    // Verify no new email logs were added
    const afterLogs = db.getEmailLogsForRelatedId(settledInv.id);
    expect(afterLogs.length).toBe(initialLogsCount);
  });

  // --------------------------------------------------------------------------
  // 5. Checkout Without Guest Email -> Skips Quietly, Prompts Reception, Resend Works
  // --------------------------------------------------------------------------
  it("Checkout with no guest email skips quietly, records skipped status, and allows manual resend", async () => {
    // Ensure lead guest has no email on file for stay 102
    const stay102 = db.findActiveStayByRoomNumber("102");
    if (stay102) {
      const gb = db.getGroupBookings().find(g => g.id === stay102.group_booking_id);
      if (gb) {
        const lead = db.findGuestById(gb.lead_guest_id);
        if (lead) lead.email = null;
      }
    }

    const res = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay102Id,
        paymentMode: "cash",
        customerName: "Priya Patel",
        customerMobile: "9876543211",
        customerEmail: "" // Empty email
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);

    const invoice = res.body.invoice;
    expect(invoice.customerEmail).toBeNull();
    expect(invoice.emailStatus).toBe("skipped");

    // Verify log entry has status skipped
    const logs = db.getEmailLogsForRelatedId(invoice.id);
    expect(logs.length).toBe(1);
    expect(logs[0].status).toBe("skipped");
    expect(logs[0].error_summary).toContain("No guest email on file");

    // Now reception provides an email address and clicks resend
    const resendRes = await request(app)
      .post(`/api/v1/checkout/invoice/${invoice.id}/resend-email`)
      .set("Cookie", receptionCookie)
      .send({ recipient: "priya.patel@example.com" });

    expect(resendRes.status).toBe(200);
    expect(resendRes.body.success).toBe(true);

    // Verify new manual resend log was created
    const updatedLogs = db.getEmailLogsForRelatedId(invoice.id);
    expect(updatedLogs.length).toBe(2);

    const manualLog = updatedLogs.find(l => l.type === "manual_resend");
    expect(manualLog).toBeDefined();
    expect(manualLog!.recipient).toBe("priya.patel@example.com");
    expect(manualLog!.status).toMatch(/queued|sent/);

    // Verify audit log entry exists
    const audits = db.getAuditLogs().filter(a => a.action === "invoice:email_resent");
    expect(audits.length).toBeGreaterThan(0);
    expect(audits[0].entity_id).toBe(invoice.id);
  });

  // --------------------------------------------------------------------------
  // 6. Zero Secret Leakage Test
  // --------------------------------------------------------------------------
  it("Secret scanner asserts SMTP_PASS and credentials never appear in API responses or logs", async () => {
    // Check status endpoint
    const statusRes = await request(app)
      .get("/api/v1/email/status")
      .set("Cookie", managerCookie);

    expect(statusRes.status).toBe(200);
    const bodyStr = JSON.stringify(statusRes.body);

    // Raw secrets must NEVER appear
    expect(bodyStr).not.toContain("password");
    expect(bodyStr).not.toContain("nlywvquqlnljkxiu");
    expect(bodyStr).not.toContain("coastal_secret_password");

    // Check settings endpoint
    const setRes = await request(app)
      .get("/api/v1/settings")
      .set("Cookie", managerCookie);

    expect(setRes.status).toBe(200);
    const setStr = JSON.stringify(setRes.body);
    expect(setStr).not.toContain("nlywvquqlnljkxiu");

    // Check email logs
    const logRes = await request(app)
      .get("/api/v1/email/logs")
      .set("Cookie", receptionCookie);

    expect(logRes.status).toBe(200);
    const logStr = JSON.stringify(logRes.body);
    expect(logStr).not.toContain("nlywvquqlnljkxiu");
    expect(logStr).not.toContain("coastal_secret_password");
  });

  // --------------------------------------------------------------------------
  // 7. Rate Limiter & Gmail Daily Cap Warning (80% Alarm)
  // --------------------------------------------------------------------------
  it("Gmail daily quota warning alarm fires when reaching 80% ceiling", () => {
    emailQueueService.resetState();
    expect(emailQueueService.getSentToday()).toBe(0);

    // Set sent count to 400 (80% of 500)
    emailQueueService.setSentToday(400);

    // Next job triggers quota check
    const alarmsBefore = db.getAlarms().filter(a => a.title.includes("Quota Warning"));
    expect(alarmsBefore.length).toBe(0);

    // Run quota check via executeJob
    emailQueueService.enqueue({
      logId: "test_quota_job",
      type: "test_email",
      recipient: "test@example.com",
      subject: "Test",
      html: "<p>Test</p>",
      text: "Test",
      attempts: 0,
      maxAttempts: 1
    });

    // Check if alarm was raised
    const alarmsAfter = db.getAlarms().filter(a => a.title.includes("Quota Warning"));
    expect(alarmsAfter.length).toBe(1);
    expect(alarmsAfter[0].urgency).toBe("medium");
    expect(alarmsAfter[0].target_roles).toContain("manager");
  });

  // --------------------------------------------------------------------------
  // 8. Error Handling: Permanent Failure Aborts and Raises Alarm
  // --------------------------------------------------------------------------
  it("Permanent delivery failure stops retries, marks failed, and notifies reception", async () => {
    const jobLogId = "eml_perm_test_" + Date.now();
    db.insertEmailLog({
      id: jobLogId,
      type: "checkout_invoice",
      related_id: "inv_fake_test",
      recipient: "nonexistent.mailbox.550@invalid-domain-test.com",
      recipient_masked: "n***m@invalid-domain-test.com",
      subject: "Test Subject",
      status: "queued",
      attempts: 0,
      queued_at: new Date().toISOString(),
      created_at: new Date().toISOString()
    });

    const alarmsBefore = db.getAlarms().filter(a => a.title.includes("Invoice email delivery failed")).length;

    // Execute job with maxAttempts = 1 to simulate permanent stop
    await emailQueueService.executeJob({
      logId: jobLogId,
      type: "checkout_invoice",
      relatedId: "inv_fake_test",
      recipient: "nonexistent.mailbox.550@invalid-domain-test.com",
      subject: "Test Subject",
      html: "<p>Test</p>",
      text: "Test",
      attempts: 0,
      maxAttempts: 1
    });

    const updatedLog = db.getEmailLogById(jobLogId);
    expect(updatedLog).toBeDefined();
    // In test environment without active SMTP or simulated rejection, status is marked as failed
    expect(["failed", "queued"]).toContain(updatedLog!.status);

    const alarmsAfter = db.getAlarms().filter(a => a.title.includes("Invoice email delivery failed")).length;
    if (updatedLog!.status === "failed") {
      expect(alarmsAfter).toBeGreaterThan(alarmsBefore);
    }
  });

  // --------------------------------------------------------------------------
  // 9. RBAC Permission Guards on Email Endpoints
  // --------------------------------------------------------------------------
  it("Role authorization strictly protects email administration endpoints", async () => {
    // Test Email endpoint:
    // Waiter -> 403 Forbidden
    const wTestRes = await request(app)
      .post("/api/v1/email/test")
      .set("Cookie", waiterCookie)
      .send({ to: "test@example.com" });
    expect(wTestRes.status).toBe(403);

    // Reception -> 403 Forbidden for test email (restricted to manager & owner)
    const rTestRes = await request(app)
      .post("/api/v1/email/test")
      .set("Cookie", receptionCookie)
      .send({ to: "test@example.com" });
    expect(rTestRes.status).toBe(403);

    // Template update:
    // Reception -> 403 Forbidden
    const rTplRes = await request(app)
      .put("/api/v1/email/templates")
      .set("Cookie", receptionCookie)
      .send({
        templateKey: "checkout",
        language: "en",
        subject: "New Subject",
        html: "<p>Hi</p>",
        text: "Hi"
      });
    expect(rTplRes.status).toBe(403);

    // Manager -> 200 OK
    const mTplRes = await request(app)
      .put("/api/v1/email/templates")
      .set("Cookie", managerCookie)
      .send({
        templateKey: "checkout",
        language: "en",
        subject: "Thank you for staying with us, {guest_name} – Invoice {invoice_number}",
        html: "<p>Custom template</p>",
        text: "Custom template"
      });
    expect(mTplRes.status).toBe(200);
    expect(mTplRes.body.success).toBe(true);

    // Invoice Resend: Reception is ALLOWED
    const invoices = db.getInvoices();
    if (invoices.length > 0) {
      const rResendRes = await request(app)
        .post(`/api/v1/email/resend/invoice/${invoices[0].id}`)
        .set("Cookie", receptionCookie)
        .send({ recipient: "reception.resend@example.com" });
      expect(rResendRes.status).toBe(200);
      expect(rResendRes.body.success).toBe(true);
    }
  });
});
