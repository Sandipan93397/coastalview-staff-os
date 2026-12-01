import { Router, Request, Response } from "express";
import crypto from "crypto";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { db } from "../../db/client.js";
import { mailProvider } from "./nodemailer.provider.js";
import { renderTestEmail, DEFAULT_CHECKOUT_TEMPLATES } from "./email-template.service.js";
import { validateAndDetectEmailTypo } from "./typo-detector.util.js";
import { maskEmail, sanitizeErrorSummary } from "./masking.util.js";
import { EmailLogRecord, EmailLogDTO } from "./email.types.js";

export const emailRouter = Router();

/**
 * GET /api/v1/email/status
 * Get SMTP configuration status (Owner & Manager only)
 * Never displays password
 */
emailRouter.get("/status", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const status = mailProvider.getStatus();
  res.json({
    success: true,
    status
  });
});

/**
 * POST /api/v1/email/test
 * Send a test email to a typed address (Owner & Manager only)
 */
emailRouter.post("/test", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const { to } = req.body;
  if (!to || typeof to !== "string") {
    return res.status(400).json({ error: "Recipient email address is required" });
  }

  const valRes = validateAndDetectEmailTypo(to);
  if (!valRes.isValid) {
    return res.status(400).json({ error: valRes.error || "Invalid email address format" });
  }

  const cleanRecipient = valRes.cleanedEmail;
  const staffUserId = req.user?.id || "usr_manager";

  // Check if SMTP is configured
  if (!mailProvider.isConfigured()) {
    return res.status(400).json({
      error: "Email not configured",
      message: "SMTP is not configured in server environment. Please set SMTP_HOST and credentials in .env."
    });
  }

  const hotelName = db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's");
  const testEmail = renderTestEmail(cleanRecipient, hotelName);

  const emailLogId = "eml_" + crypto.randomUUID();
  const logRecord: EmailLogRecord = {
    id: emailLogId,
    type: "test_email",
    related_id: null,
    recipient: cleanRecipient,
    recipient_masked: maskEmail(cleanRecipient),
    subject: testEmail.subject,
    status: "queued",
    attempts: 1,
    queued_at: new Date().toISOString(),
    created_at: new Date().toISOString()
  };

  db.insertEmailLog(logRecord);

  // Audit log
  db.insertAuditLog({
    id: "aud_" + crypto.randomUUID(),
    user_id: staffUserId,
    action: "email:test_sent",
    entity_type: "email",
    entity_id: emailLogId,
    reason: `Test email sent to ${maskEmail(cleanRecipient)}`,
    created_at: new Date().toISOString()
  });

  const sendResult = await mailProvider.sendMail({
    to: cleanRecipient,
    subject: testEmail.subject,
    html: testEmail.html,
    text: testEmail.text
  });

  if (sendResult.success) {
    db.updateEmailLog(emailLogId, {
      status: "sent",
      provider_message_id: sendResult.messageId,
      sent_at: new Date().toISOString()
    });

    return res.json({
      success: true,
      message: `Test email successfully sent to ${maskEmail(cleanRecipient)}`,
      messageId: sendResult.messageId
    });
  } else {
    const sanitizedError = sanitizeErrorSummary(sendResult.error);
    db.updateEmailLog(emailLogId, {
      status: "failed",
      error_summary: sanitizedError
    });

    return res.status(502).json({
      success: false,
      error: "Failed to send test email",
      details: sanitizedError
    });
  }
});

/**
 * GET /api/v1/email/logs
 * List email dispatch logs with masked recipients (Reception, Manager, Owner)
 */
emailRouter.get("/logs", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const relatedId = req.query.relatedId as string | undefined;
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));

  let logs = relatedId
    ? db.getEmailLogsForRelatedId(relatedId)
    : db.getAllEmailLogs();

  // Sort newest first
  logs = [...logs].reverse().slice(0, limit);

  const dtoArray: EmailLogDTO[] = logs.map((l: any) => ({
    id: l.id,
    type: l.type,
    relatedId: l.related_id,
    recipientMasked: l.recipient_masked || maskEmail(l.recipient),
    subject: l.subject,
    status: l.status,
    attempts: l.attempts,
    providerMessageId: l.provider_message_id,
    errorSummary: l.error_summary,
    queuedAt: l.queued_at,
    sentAt: l.sent_at,
    createdAt: l.created_at
  }));

  res.json({
    success: true,
    logs: dtoArray
  });
});

/**
 * GET /api/v1/email/logs/invoice/:id
 * Retrieve email history for a specific invoice (Reception, Manager, Owner)
 */
emailRouter.get("/logs/invoice/:id", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const logs = db.getEmailLogsForRelatedId(invoiceId);

  const dtoArray: EmailLogDTO[] = logs.map((l: any) => ({
    id: l.id,
    type: l.type,
    relatedId: l.related_id,
    recipientMasked: l.recipient_masked || maskEmail(l.recipient),
    subject: l.subject,
    status: l.status,
    attempts: l.attempts,
    providerMessageId: l.provider_message_id,
    errorSummary: l.error_summary,
    queuedAt: l.queued_at,
    sentAt: l.sent_at,
    createdAt: l.created_at
  }));

  res.json({
    success: true,
    invoiceId,
    logs: dtoArray
  });
});

/**
 * POST /api/v1/email/resend/invoice/:id
 * Manually trigger invoice email resend (Reception, Manager, Owner)
 */
emailRouter.post("/resend/invoice/:id", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const { recipient } = req.body;
  const staffUserId = req.user?.id || "usr_reception";

  try {
    const result = db.resendInvoiceEmail(invoiceId, recipient, staffUserId);
    res.json({
      ...result
    });
  } catch (err: any) {
    res.status(400).json({
      success: false,
      error: err.message || "Failed to resend invoice email"
    });
  }
});

/**
 * POST /api/v1/email/validate-address
 * Check email format and detect typos with suggestions (Any authenticated staff)
 */
emailRouter.post("/validate-address", requireAuth, (req: Request, res: Response) => {
  const { email } = req.body;
  const result = validateAndDetectEmailTypo(email);
  res.json(result);
});

/**
 * GET /api/v1/email/templates
 * Retrieve email templates for checkout, billing, etc. (Owner & Manager only)
 */
emailRouter.get("/templates", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const enCustom = db.getSettingValue("email_template_checkout_en", null);
  const hiCustom = db.getSettingValue("email_template_checkout_hi", null);

  res.json({
    success: true,
    templates: {
      checkout: {
        en: enCustom ? (typeof enCustom === "string" ? JSON.parse(enCustom) : enCustom) : DEFAULT_CHECKOUT_TEMPLATES.en,
        hi: hiCustom ? (typeof hiCustom === "string" ? JSON.parse(hiCustom) : hiCustom) : DEFAULT_CHECKOUT_TEMPLATES.hi
      }
    }
  });
});

/**
 * PUT /api/v1/email/templates
 * Save customized email templates (Owner & Manager only)
 */
emailRouter.put("/templates", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const { templateKey, language, subject, html, text } = req.body;
  if (!templateKey || !language || !subject || !html || !text) {
    return res.status(400).json({ error: "templateKey, language, subject, html, and text are required" });
  }

  const staffUserId = req.user?.id || "usr_manager";
  const settingKey = `email_template_${templateKey}_${language}`;
  const payloadToStore = JSON.stringify({ subject, html, text });

  db.insertSetting({
    key: settingKey,
    value: payloadToStore,
    category: "email",
    description: `Custom email template for ${templateKey} (${language})`,
    updated_by: staffUserId,
    updated_by_name: req.user?.fullName || "Manager",
    updated_at: new Date().toISOString()
  });

  db.insertAuditLog({
    id: "aud_" + crypto.randomUUID(),
    user_id: staffUserId,
    action: "email:template_updated",
    entity_type: "setting",
    entity_id: settingKey,
    reason: `Updated email template for ${templateKey} in ${language}`,
    created_at: new Date().toISOString()
  });

  res.json({
    success: true,
    message: `Template ${settingKey} updated successfully`
  });
});
