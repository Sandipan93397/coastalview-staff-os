import { Router, Request, Response } from "express";
import { DEFAULT_GOOGLE_REVIEW_URL } from "@coastal-view/shared";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { whatsappProvider } from "../reminders/whatsapp.provider.js";
import { getGroupBookingDetail } from "../group-bookings/group-bookings.service.js";

function enrichAutofillWithGroupPricing(details: ReturnType<typeof db.getWhatsAppGuestAutofill>, templateKey?: string) {
  if (!details.matchedGroupId) return details;
  try {
    const detail = getGroupBookingDetail(details.matchedGroupId);
    const totalPaise = Number(detail.pricing.grandTotalPaise || 0);
    const formattedAmount = (totalPaise / 100).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    const nextPlaceholders = {
      ...details.placeholders,
      amount: formattedAmount
    };
    let summary = details.summary;
    if (templateKey === "invoice" && details.placeholders.invoice_number) {
      const roomPart = details.placeholders.room_number ? ` · Room ${details.placeholders.room_number}` : "";
      summary = `Proforma Estimate ${details.placeholders.invoice_number}${roomPart} · ₹${formattedAmount}`;
    }
    return {
      ...details,
      summary,
      placeholders: nextPlaceholders
    };
  } catch {
    return details;
  }
}

export const whatsappRouter = Router();

const ALLOWED_ROLES: ("owner" | "manager" | "reception")[] = ["owner", "manager", "reception"];

function renderTemplateText(templateText: string, placeholders: Record<string, string>): string {
  return templateText.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    return placeholders[key] !== undefined ? String(placeholders[key]) : `{{${key}}}`;
  });
}

// 1. GET /api/v1/whatsapp/templates — List all WhatsApp templates
whatsappRouter.get("/templates", requireAuth, requireRole(ALLOWED_ROLES), (_req: Request, res: Response) => {
  const templates = db.getWhatsAppTemplates();
  const whatsappDefaultLang = String(db.getSettingValue("whatsapp_default_language", "en"));
  const whatsappBusinessNumber = String(db.getSettingValue("whatsapp_business_number", ""));
  const hotelName = String(db.getSettingValue("hotel_name", "Coastal View Hotel") || "Coastal View Hotel");
  const reviewUrl = String(db.getSettingValue("google_review_url", DEFAULT_GOOGLE_REVIEW_URL) || DEFAULT_GOOGLE_REVIEW_URL);
  res.json({
    success: true,
    templates,
    provider: {
      name: whatsappProvider.name,
      mode: whatsappProvider.isConfigured() ? "live" : "mock",
      deliveryChannel: whatsappProvider.isConfigured() ? "cloud_api" : "click_to_chat",
      defaultLanguage: whatsappDefaultLang === "hi" ? "hi" : "en",
      businessNumber: whatsappBusinessNumber,
      hotelName,
      reviewUrl
    }
  });
});

// 2. PATCH /api/v1/whatsapp/templates/:id — Edit a template
whatsappRouter.patch("/templates/:id", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = db.getWhatsAppTemplateByIdOrKey(id);
  if (!existing) {
    return res.status(404).json({ error: "WhatsApp template not found." });
  }

  const { name, body_en, body_hi, is_active } = req.body;
  const beforeState = {
    name: existing.name,
    body_en: existing.body_en,
    body_hi: existing.body_hi,
    is_active: existing.is_active
  };

  const updated = db.updateWhatsAppTemplate(id, {
    ...(name !== undefined ? { name: String(name) } : {}),
    ...(body_en !== undefined ? { body_en: String(body_en) } : {}),
    ...(body_hi !== undefined ? { body_hi: String(body_hi) } : {}),
    ...(is_active !== undefined ? { is_active: Boolean(is_active) } : {})
  });

  logAudit({
    userId: req.user?.id,
    action: "whatsapp:template_updated",
    entityType: "whatsapp_template",
    entityId: existing.id,
    beforeState,
    afterState: {
      name: updated?.name,
      body_en: updated?.body_en,
      body_hi: updated?.body_hi,
      is_active: updated?.is_active
    },
    ipAddress: req.ip
  });

  res.json({ success: true, template: updated });
});

// 3. GET /api/v1/whatsapp/logs — List message logs with optional filters & stats
whatsappRouter.get("/logs", requireAuth, requireRole(ALLOWED_ROLES), (req: Request, res: Response) => {
  const statusFilter = typeof req.query.status === "string" ? req.query.status : undefined;
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  const limit = req.query.limit ? Math.min(200, Math.max(1, Number(req.query.limit))) : 100;

  let logs = db.getWhatsAppLogs(limit);
  const allLogs = db.getWhatsAppLogs(500);
  const consents = db.getWhatsAppConsents();

  if (statusFilter && statusFilter !== "all") {
    logs = logs.filter(l => l.status === statusFilter);
  }
  if (search) {
    logs = logs.filter(l =>
      l.recipient_mobile.toLowerCase().includes(search) ||
      (l.recipient_name || "").toLowerCase().includes(search) ||
      l.message_text.toLowerCase().includes(search) ||
      l.template_key.toLowerCase().includes(search)
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const stats = {
    totalSent: allLogs.filter(l => ["sent", "delivered", "read"].includes(l.status)).length,
    sentToday: allLogs.filter(l => l.created_at.startsWith(today) && ["sent", "delivered", "read"].includes(l.status)).length,
    blockedCount: allLogs.filter(l => l.status === "blocked_no_consent").length,
    failedCount: allLogs.filter(l => l.status === "failed").length,
    optedInCount: consents.filter(c => c.opted_in).length,
    optedOutCount: consents.filter(c => !c.opted_in).length,
    providerMode: whatsappProvider.isConfigured() ? "live" : "mock",
    deliveryChannel: whatsappProvider.isConfigured() ? "cloud_api" : "click_to_chat"
  };

  res.json({ success: true, logs, stats });
});

// 4. GET /api/v1/whatsapp/consents — List guest consent statuses
whatsappRouter.get("/consents", requireAuth, requireRole(ALLOWED_ROLES), (req: Request, res: Response) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  let consents = db.getWhatsAppConsents();
  if (search) {
    consents = consents.filter(c =>
      c.mobile.toLowerCase().includes(search) ||
      c.guest_name.toLowerCase().includes(search)
    );
  }
  res.json({ success: true, consents });
});

// 4b. GET /api/v1/whatsapp/bookings — List active/upcoming Reservations, Online Bookings & Group Bookings for quick-pick
whatsappRouter.get("/bookings", requireAuth, requireRole(ALLOWED_ROLES), (_req: Request, res: Response) => {
  const bookings = db.getWhatsAppUpcomingAndRecentBookings();
  res.json({ success: true, bookings });
});

// 4c. GET /api/v1/whatsapp/guest-details — Auto-fetch stay, reservation & invoice details for template placeholders
whatsappRouter.get("/guest-details", requireAuth, requireRole(ALLOWED_ROLES), (req: Request, res: Response) => {
  const mobile = typeof req.query.mobile === "string" ? req.query.mobile : "";
  const templateKey = typeof req.query.templateKey === "string" ? req.query.templateKey : undefined;
  const reservationId = typeof req.query.bookingId === "string" ? req.query.bookingId : undefined;
  const origin = `${req.protocol}://${req.get("host") || ""}`;
  const rawDetails = db.getWhatsAppGuestAutofill(mobile, origin.endsWith("://") ? "" : origin, {
    templateKey,
    reservationId
  });
  const details = enrichAutofillWithGroupPricing(rawDetails, templateKey);
  res.json({
    success: true,
    ...details
  });
});

// 5. PATCH /api/v1/whatsapp/consents — Update or add guest consent status
whatsappRouter.patch("/consents", requireAuth, requireRole(ALLOWED_ROLES), (req: Request, res: Response) => {
  const { mobile, guestName, optedIn, source, guestId } = req.body;
  if (!mobile || typeof optedIn !== "boolean") {
    return res.status(400).json({ error: "mobile and boolean optedIn are required." });
  }

  const existing = db.getWhatsAppConsentByMobile(String(mobile));
  const record = db.upsertWhatsAppConsent(
    String(mobile),
    String(guestName || existing?.guest_name || "Guest"),
    optedIn,
    source || "manual",
    req.user?.id,
    guestId ? String(guestId) : existing?.guest_id
  );

  logAudit({
    userId: req.user?.id,
    action: "whatsapp:consent_updated",
    entityType: "whatsapp_consent",
    entityId: record.id,
    beforeState: existing ? { opted_in: existing.opted_in } : null,
    afterState: { mobile: record.mobile, opted_in: record.opted_in, source: record.source },
    ipAddress: req.ip
  });

  res.json({ success: true, consent: record });
});

// 6. POST /api/v1/whatsapp/send — Send a template or custom WhatsApp message
whatsappRouter.post("/send", requireAuth, requireRole(ALLOWED_ROLES), async (req: Request, res: Response) => {
  const {
    recipientMobile,
    recipientName,
    guestId,
    templateKey,
    language = "en",
    placeholders = {},
    messageText
  } = req.body;

  if (!recipientMobile || String(recipientMobile).replace(/\D/g, "").length < 10) {
    return res.status(400).json({ error: "Valid recipientMobile (at least 10 digits) is required." });
  }

  const cleanMobile = String(recipientMobile).trim();
  const lang: "en" | "hi" = language === "hi" ? "hi" : "en";

  // Resolve message text from template or custom text
  let finalMessage = typeof messageText === "string" ? messageText.trim() : "";
  const tplKey = templateKey ? String(templateKey) : "custom";

  const hotelNameSetting = db.getSettings().find((s: any) => s.key === "hotel_name")?.value || "Coastal View Hotel";
  let parsedHotelName = String(hotelNameSetting);
  try { parsedHotelName = JSON.parse(parsedHotelName); } catch {}
  const origin = `${req.protocol}://${req.get("host") || ""}`;
  const rawAutofill = db.getWhatsAppGuestAutofill(cleanMobile, origin.endsWith("://") ? "" : origin, {
    templateKey: tplKey,
    reservationId: typeof req.body.bookingId === "string" ? req.body.bookingId : undefined
  });
  const autofill = enrichAutofillWithGroupPricing(rawAutofill, tplKey);
  const nonEmptyPlaceholders: Record<string, string> = {};
  for (const [k, v] of Object.entries(autofill.placeholders || {})) {
    if (v) nonEmptyPlaceholders[k] = String(v);
  }
  for (const [k, v] of Object.entries(placeholders || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      nonEmptyPlaceholders[k] = String(v);
    }
  }
  const mergedPlaceholders: Record<string, string> = {
    hotel_name: parsedHotelName,
    review_link: String(db.getSettingValue("google_review_url", DEFAULT_GOOGLE_REVIEW_URL) || DEFAULT_GOOGLE_REVIEW_URL),
    guest_name: String(recipientName || autofill.guestName || "Guest"),
    ...nonEmptyPlaceholders
  };

  if (!finalMessage && tplKey !== "custom") {
    const tpl = db.getWhatsAppTemplateByIdOrKey(tplKey);
    if (!tpl) {
      return res.status(404).json({ error: `WhatsApp template '${tplKey}' not found.` });
    }
    if (!tpl.is_active) {
      return res.status(400).json({ error: `WhatsApp template '${tpl.name}' is currently disabled.` });
    }
    const rawBody = lang === "hi" ? tpl.body_hi : tpl.body_en;
    finalMessage = renderTemplateText(rawBody, mergedPlaceholders);
  } else if (finalMessage && Object.keys(mergedPlaceholders).length > 0) {
    finalMessage = renderTemplateText(finalMessage, mergedPlaceholders);
  }

  if (!finalMessage) {
    return res.status(400).json({ error: "messageText or a valid templateKey is required." });
  }

  // Enforce Guest Consent
  const consent = db.getWhatsAppConsentByMobile(cleanMobile);
  if (consent && consent.opted_in === false) {
    const blockedLog = db.insertWhatsAppLog({
      recipient_mobile: cleanMobile,
      recipient_name: recipientName || consent.guest_name,
      guest_id: guestId || consent.guest_id,
      template_key: tplKey,
      message_text: finalMessage,
      language: lang,
      status: "blocked_no_consent",
      sent_by: req.user?.id,
      sent_by_name: req.user?.fullName,
      error: "Guest has opted out of WhatsApp messages."
    });

    logAudit({
      userId: req.user?.id,
      action: "whatsapp:send_blocked_no_consent",
      entityType: "whatsapp_log",
      entityId: blockedLog.id,
      afterState: { mobile: cleanMobile, templateKey: tplKey },
      ipAddress: req.ip
    });

    return res.status(403).json({
      error: "Guest has opted out of WhatsApp communications. Update consent status to send.",
      log: blockedLog
    });
  }

  // Auto-create default consent record if none existed yet
  if (!consent) {
    db.upsertWhatsAppConsent(cleanMobile, String(recipientName || "Guest"), true, "manual", req.user?.id, guestId);
  }

  const sendResult = await whatsappProvider.sendMessage({
    recipientMobile: cleanMobile,
    templateName: tplKey,
    languageCode: lang,
    placeholders: mergedPlaceholders,
    messageText: finalMessage
  });

  const logEntry = db.insertWhatsAppLog({
    recipient_mobile: cleanMobile,
    recipient_name: recipientName || consent?.guest_name,
    guest_id: guestId || consent?.guest_id,
    template_key: tplKey,
    message_text: finalMessage,
    language: lang,
    status: sendResult.success ? "sent" : "failed",
    provider_message_id: sendResult.messageId,
    click_to_chat_url: sendResult.clickToChatUrl,
    sent_by: req.user?.id,
    sent_by_name: req.user?.fullName,
    error: sendResult.error
  });

  logAudit({
    userId: req.user?.id,
    action: sendResult.success ? "whatsapp:message_sent" : "whatsapp:message_failed",
    entityType: "whatsapp_log",
    entityId: logEntry.id,
    afterState: {
      mobile: cleanMobile,
      templateKey: tplKey,
      language: lang,
      status: logEntry.status,
      providerMessageId: sendResult.messageId
    },
    ipAddress: req.ip
  });

  res.status(sendResult.success ? 200 : 502).json({
    success: sendResult.success,
    log: logEntry,
    clickToChatUrl: sendResult.clickToChatUrl,
    providerMode: whatsappProvider.isConfigured() ? "live" : "mock",
    deliveryChannel: whatsappProvider.isConfigured() ? "cloud_api" : "click_to_chat",
    error: sendResult.error
  });
});
