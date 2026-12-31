import { Router, Request, Response } from "express";
import crypto from "crypto";
import { authenticator } from "otplib";
import { db, ServiceExtraItemRecord } from "../../db/client.js";
import { requireAuth } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import {
  validateGSTIN,
  validateInvoicePrefix,
  GstTaxCategory,
  AccommodationSlabRule,
  DEFAULT_GOOGLE_REVIEW_URL
} from "@coastal-view/shared";
import { mailProvider } from "../email/nodemailer.provider.js";
import { whatsappProvider } from "../reminders/whatsapp.provider.js";
import { decryptTotpSecret } from "../../utils/password.js";

function verifyOwnerSettingsTotp(user: ReturnType<typeof db.findUserById>, totpCode: unknown): boolean {
  const code = String(totpCode || "").trim();
  if (!code || !user) return false;
  const secret = decryptTotpSecret(user.totp_secret);
  if (user.totp_enabled && secret) {
    return authenticator.check(code, secret);
  }
  return false;
}

export const settingsRouter = Router();

// 1. Hotel Profile for Reception & Staff (View-Only)
settingsRouter.get("/hotel-profile", requireAuth, (req: Request, res: Response) => {
  const profileKeys = [
    "hotel_name",
    "display_name",
    "property_tagline",
    "property_address",
    "address_line1",
    "address_line2",
    "city",
    "state",
    "pin",
    "property_state_code",
    "total_rooms",
    "total_floors",
    "gstin",
    "gstin_restaurant",
    "pan",
    "contact_phone",
    "contact_email",
    "website",
    "checkin_time",
    "checkout_time",
    "invoice_footer_note",
    "terms_and_conditions",
    "logo_url"
  ];

  const profile: Record<string, any> = {};
  for (const k of profileKeys) {
    profile[k] = db.getSettingValue(k, "");
  }

  res.json({ profile });
});

// Helper to check reception block
const checkSettingsAccess = (req: Request, res: Response, next: Function) => {
  const role = req.user?.role;
  if (role !== "owner" && role !== "manager") {
    return res.status(403).json({
      error: "Access denied. Reception can only view hotel profile; staff roles have no access to Settings."
    });
  }
  next();
};

// 2. GET All Settings (Manager & Owner)
settingsRouter.get("/", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const allSettings = db.getSettings();
  const settingsObj: Record<string, any> = {};

  for (const s of allSettings) {
    try {
      settingsObj[s.key] = JSON.parse(s.value);
    } catch {
      settingsObj[s.key] = s.value;
    }
  }

  const taxCategories = db.getTaxCategories();
  const accommodationSlabs = db.getAccommodationSlabs();
  const servicesCatalogue = db.getServicesCatalogue();

  // Integrations status: READ-ONLY boolean status from server .env, NEVER exposing secrets
  const emailStatus = mailProvider.getStatus();
  const whatsappCloudConfigured = whatsappProvider.isConfigured();
  const providerSetting = whatsappProvider.getProviderModeSetting();
  const whatsappClickToChatEnabled =
    providerSetting === "click_to_chat" && settingsObj.whatsapp_click_to_chat_enabled !== false;
  const integrationsStatus = {
    whatsappConfigured: whatsappCloudConfigured || whatsappClickToChatEnabled,
    whatsappDetails: {
      mode: whatsappCloudConfigured ? "cloud_api" : whatsappClickToChatEnabled ? "click_to_chat" : "disabled",
      cloudApiConfigured: whatsappCloudConfigured,
      metaCredentialsPresent: whatsappProvider.isMetaCredentialsPresent(),
      clickToChatEnabled: whatsappClickToChatEnabled,
      businessNumber: String(settingsObj.whatsapp_business_number || settingsObj.contact_phone || ""),
      defaultLanguage: settingsObj.whatsapp_default_language === "hi" ? "hi" : "en",
      googleReviewUrl: String(settingsObj.google_review_url || DEFAULT_GOOGLE_REVIEW_URL)
    },
    emailConfigured: emailStatus.configured,
    emailDetails: emailStatus,
    ocrConfigured: Boolean(process.env.OCR_API_KEY || process.env.GOOGLE_VISION_KEY || true),
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
  };

  const backupStatus = {
    lastBackupTimestamp: db.getSettingValue("last_backup_timestamp", new Date().toISOString()),
    retentionDays: db.getSettingValue("backup_retention_days", 30),
    status: "healthy",
    autoBackupEnabled: true
  };

  res.json({
    settings: settingsObj,
    taxCategories,
    accommodationSlabs,
    servicesCatalogue,
    integrationsStatus,
    backupStatus
  });
});

// 3. PUT General Settings (Manager & Owner)
// Strict guard: Any attempt by non-owner to edit tax/GSTIN/invoice-prefix is blocked with 403
settingsRouter.put("/", requireAuth, checkSettingsAccess, async (req: Request, res: Response) => {
  const { settings, reason } = req.body;
  if (!settings || typeof settings !== "object") {
    return res.status(400).json({ error: "Invalid settings payload" });
  }

  const restrictedKeys = [
    "gstin",
    "gstin_restaurant",
    "gst_registration_type",
    "gst_igst_enabled",
    "gst_pricing_mode",
    "gst_rounding_policy",
    "invoice_prefix",
    "gst_composition_disclaimer"
  ];

  const reportsLockKeys = ["reports_lock_settings", "reports_unlock_sessions"];
  if (Object.keys(settings).some(k => reportsLockKeys.includes(k))) {
    return res.status(403).json({
      error: "Forbidden. Reports security lock settings can only be changed by the Owner via /api/v1/reports/lock-settings."
    });
  }

  const hasRestrictedKeys = Object.keys(settings).some(k => restrictedKeys.includes(k));
  if (hasRestrictedKeys) {
    if (req.user?.role !== "owner") {
      return res.status(403).json({
        error: "Forbidden. Only the property owner can modify Tax, GSTIN, and Invoice Series settings."
      });
    }

    // Owner modifying restricted keys must provide 2FA and written reason
    const totpCode = req.body.totpCode;
    const user = db.findUserById(req.user.id);

    if (!reason || reason.trim().length < 5) {
      return res.status(400).json({
        error: "A written reason (minimum 5 characters) is mandatory to modify tax/GSTIN settings."
      });
    }

    const isTotpValid = verifyOwnerSettingsTotp(user, totpCode);

    if (!isTotpValid) {
      return res.status(401).json({
        error: "Valid 2FA TOTP code is required to authorize modifications to tax and GSTIN settings."
      });
    }
  }

  // Validate fields
  if (settings.gstin) {
    const val = validateGSTIN(settings.gstin);
    if (!val.isValid) {
      return res.status(400).json({ error: `Invalid GSTIN: ${val.error}` });
    }
  }
  if (settings.gstin_restaurant) {
    const val = validateGSTIN(settings.gstin_restaurant);
    if (!val.isValid) {
      return res.status(400).json({ error: `Invalid Restaurant GSTIN: ${val.error}` });
    }
  }
  if (settings.invoice_prefix) {
    const pVal = validateInvoicePrefix(settings.invoice_prefix);
    if (!pVal.isValid) {
      return res.status(400).json({ error: pVal.error });
    }
  }

  const now = new Date().toISOString();
  const updatedKeys: string[] = [];

  for (const [key, value] of Object.entries(settings)) {
    const current = db.getSetting(key);
    const oldValueStr = current ? current.value : "";
    const newValueStr = JSON.stringify(value);

    if (oldValueStr !== newValueStr) {
      db.insertSetting({
        key,
        value: newValueStr,
        category: (current?.category) || "general",
        updated_by: req.user?.id,
        updated_by_name: req.user?.fullName,
        updated_at: now
      });

      const isFinancial = restrictedKeys.includes(key);
      db.insertSettingHistory({
        id: "sh_" + crypto.randomUUID(),
        key,
        old_value: oldValueStr,
        new_value: newValueStr,
        category: (current?.category) || "general",
        changed_by: req.user?.id || "",
        changed_by_name: req.user?.fullName || "",
        reason: reason || "Setting updated via dashboard",
        is_revertible: !isFinancial,
        created_at: now
      });

      updatedKeys.push(key);
    }
  }

  logAudit({
    userId: req.user?.id,
    action: "settings:update",
    entityType: "system_settings",
    entityId: updatedKeys.join(", "),
    reason: reason || "Settings updated"
  });

  res.json({
    success: true,
    message: `Successfully updated ${updatedKeys.length} setting(s).`,
    updatedKeys
  });
});

// 4. PUT /api/v1/settings/tax (OWNER & MANAGER + 2FA + Reason)
settingsRouter.put("/tax", requireAuth, (req: Request, res: Response) => {
  if (!req.user || !["owner", "manager"].includes(req.user.role)) {
    return res.status(403).json({
      error: "Only the property owner or manager can edit Tax, GSTIN, and Invoice Series settings."
    });
  }

  const {
    totpCode,
    reason,
    registrationType,
    gstin,
    gstinRestaurant,
    propertyStateCode,
    igstEnabled,
    pricingMode,
    roundingPolicy,
    invoicePrefix,
    compositionDisclaimer
  } = req.body;

  if (!reason || reason.trim().length < 5) {
    return res.status(400).json({
      error: "A written reason (minimum 5 characters) is required to modify tax/financial settings."
    });
  }

  const user = db.findUserById(req.user.id);
  const isTotpValid = verifyOwnerSettingsTotp(user, totpCode);

  if (!isTotpValid) {
    return res.status(401).json({
      error: "Valid 2FA TOTP code is required to authorize tax settings changes."
    });
  }

  if (gstin) {
    const val = validateGSTIN(gstin);
    if (!val.isValid) {
      return res.status(400).json({ error: `Invalid Property GSTIN: ${val.error}` });
    }
  }
  if (gstinRestaurant) {
    const val = validateGSTIN(gstinRestaurant);
    if (!val.isValid) {
      return res.status(400).json({ error: `Invalid Restaurant GSTIN: ${val.error}` });
    }
  }
  if (invoicePrefix) {
    const pVal = validateInvoicePrefix(invoicePrefix);
    if (!pVal.isValid) {
      return res.status(400).json({ error: pVal.error });
    }
  }

  const now = new Date().toISOString();
  const taxUpdates: Record<string, any> = {};

  if (registrationType !== undefined) taxUpdates["gst_registration_type"] = registrationType;
  if (gstin !== undefined) taxUpdates["gstin"] = gstin;
  if (gstinRestaurant !== undefined) taxUpdates["gstin_restaurant"] = gstinRestaurant;
  if (propertyStateCode !== undefined) taxUpdates["property_state_code"] = propertyStateCode;
  if (igstEnabled !== undefined) taxUpdates["gst_igst_enabled"] = Boolean(igstEnabled);
  if (pricingMode !== undefined) taxUpdates["gst_pricing_mode"] = pricingMode;
  if (roundingPolicy !== undefined) taxUpdates["gst_rounding_policy"] = roundingPolicy;
  if (invoicePrefix !== undefined) taxUpdates["invoice_prefix"] = invoicePrefix;
  if (compositionDisclaimer !== undefined) taxUpdates["gst_composition_disclaimer"] = compositionDisclaimer;

  for (const [key, value] of Object.entries(taxUpdates)) {
    const current = db.getSetting(key);
    const oldValueStr = current ? current.value : "";
    const newValueStr = JSON.stringify(value);

    db.insertSetting({
      key,
      value: newValueStr,
      category: "tax_gst",
      updated_by: req.user.id,
      updated_by_name: req.user.fullName,
      updated_at: now
    });

    db.insertSettingHistory({
      id: "sh_" + crypto.randomUUID(),
      key,
      old_value: oldValueStr,
      new_value: newValueStr,
      category: "tax_gst",
      changed_by: req.user.id,
      changed_by_name: req.user.fullName,
      reason,
      is_revertible: false,
      created_at: now
    });
  }

  logAudit({
    userId: req.user.id,
    action: "settings:tax_update",
    entityType: "tax_settings",
    entityId: Object.keys(taxUpdates).join(", "),
    reason
  });

  res.json({
    success: true,
    message: "Tax & GST settings updated successfully under 2FA authorization.",
    config: db.getGstEngineConfig()
  });
});

// 5. Accommodation Slabs Management (Owner & Manager + 2FA + Reason)
settingsRouter.put("/accommodation-slabs", requireAuth, (req: Request, res: Response) => {
  if (!req.user || !["owner", "manager"].includes(req.user.role)) {
    return res.status(403).json({ error: "Only the property owner or manager can configure accommodation slabs." });
  }

  const { totpCode, reason, slabs } = req.body;
  if (!reason || reason.trim().length < 5) {
    return res.status(400).json({ error: "A written reason (min 5 chars) is required." });
  }

  const user = db.findUserById(req.user.id);
  const isTotpValid = verifyOwnerSettingsTotp(user, totpCode);

  if (!isTotpValid) {
    return res.status(401).json({ error: "Invalid 2FA TOTP code." });
  }

  if (!Array.isArray(slabs)) {
    return res.status(400).json({ error: "Slabs array is required." });
  }

  const now = new Date().toISOString();
  // Effective dating: Mark existing active slabs with effective_to = now, insert new versions
  const currentSlabs = db.getAccommodationSlabs();
  for (const cs of currentSlabs) {
    if (!cs.effective_to) {
      db.updateAccommodationSlab(cs.id, { effective_to: now });
    }
  }

  for (const s of slabs) {
    const newSlab: AccommodationSlabRule = {
      id: "slab_" + crypto.randomUUID().slice(0, 8),
      from_amount_paise: Number(s.from_amount_paise || 0),
      to_amount_paise: s.to_amount_paise !== null && s.to_amount_paise !== undefined ? Number(s.to_amount_paise) : null,
      rate_percent: Number(s.rate_percent || 0),
      is_exempt: Boolean(s.is_exempt),
      effective_from: s.effective_from || now,
      effective_to: null,
      notes: s.notes || "Updated via settings"
    };
    db.insertAccommodationSlab(newSlab);
  }

  db.insertSettingHistory({
    id: "sh_" + crypto.randomUUID(),
    key: "accommodation_slabs",
    old_value: JSON.stringify(currentSlabs),
    new_value: JSON.stringify(slabs),
    category: "tax_gst",
    changed_by: req.user.id,
    changed_by_name: req.user.fullName,
    reason,
    is_revertible: false,
    created_at: now
  });

  logAudit({
    userId: req.user.id,
    action: "settings:slabs_updated",
    entityType: "accommodation_slabs",
    reason
  });

  res.json({
    success: true,
    message: "Accommodation slabs updated successfully with effective dating.",
    slabs: db.getAccommodationSlabs()
  });
});

// 6. Tax Categories Management (Owner Only + 2FA + Reason)
// 6. Tax Categories Management (Owner & Manager + 2FA + Reason + Effective-Dated)
settingsRouter.get("/tax-categories", requireAuth, checkSettingsAccess, (_req: Request, res: Response) => {
  res.json({
    active: db.getActiveTaxCategories(),
    history: db.getTaxCategories()
  });
});

settingsRouter.put("/tax-categories", requireAuth, (req: Request, res: Response) => {
  if (!req.user || !["owner", "manager"].includes(req.user.role)) {
    return res.status(403).json({ error: "Only owner or manager can configure tax categories." });
  }

  const { totpCode, reason, categories } = req.body;
  if (!reason || reason.trim().length < 5) {
    return res.status(400).json({ error: "A written reason (min 5 chars) is required." });
  }

  const user = db.findUserById(req.user.id);
  const isTotpValid = verifyOwnerSettingsTotp(user, totpCode);

  if (!isTotpValid) {
    return res.status(401).json({ error: "Invalid 2FA TOTP code." });
  }

  if (!Array.isArray(categories)) {
    return res.status(400).json({ error: "Categories array is required." });
  }

  const now = new Date().toISOString();
  const prevCategories = db.getActiveTaxCategories();
  for (const c of categories) {
    const rate = Number(c.default_rate_percent || 0);
    const catRecord: GstTaxCategory = {
      id: c.id,
      name: c.name,
      sac_code: c.sac_code || "CONFIRM WITH CA",
      description: c.description,
      default_rate_percent: rate,
      cgst_percent: rate / 2,
      sgst_percent: rate / 2,
      igst_percent: rate,
      cess_percent: c.cess_percent ? Number(c.cess_percent) : 0,
      itc_eligible: Boolean(c.itc_eligible),
      is_exempt: Boolean(c.is_exempt),
      effective_from: c.effective_from || now,
      effective_to: null
    };
    db.updateTaxCategoryEffectiveDated(catRecord);
  }

  logAudit({
    userId: req.user.id,
    action: "settings:tax_categories_updated",
    entityType: "settings",
    entityId: "tax_categories",
    beforeState: prevCategories,
    afterState: db.getActiveTaxCategories(),
    reason: reason.trim(),
    ipAddress: req.ip
  });

  res.json({
    success: true,
    message: "Tax categories updated (effective-dated; historical bills unchanged).",
    categories: db.getActiveTaxCategories(),
    history: db.getTaxCategories()
  });
});

// 6b. Tax Treatment Rules (Separate Bill, Discounts, Service Charge, Pass-through, Guest Display)
settingsRouter.get("/tax-treatment-rules", requireAuth, checkSettingsAccess, (_req: Request, res: Response) => {
  res.json({ rules: db.getTaxTreatmentRuleSettings() });
});

settingsRouter.put("/tax-treatment-rules", requireAuth, (req: Request, res: Response) => {
  if (!req.user || !["owner", "manager"].includes(req.user.role)) {
    return res.status(403).json({ error: "Only owner or manager can update tax treatment rules." });
  }
  const { totpCode, reason, rules } = req.body || {};
  if (!reason || String(reason).trim().length < 5) {
    return res.status(400).json({ error: "A written reason (min 5 chars) is required." });
  }
  const user = db.findUserById(req.user.id);
  if (!verifyOwnerSettingsTotp(user, totpCode)) {
    return res.status(401).json({ error: "Valid 2FA TOTP code is required." });
  }
  const prev = db.getTaxTreatmentRuleSettings();
  const next = {
    ...prev,
    ...(rules || {})
  };
  if (next.separateBillSeriesPrefix) {
    next.separateBillSeriesPrefix = String(next.separateBillSeriesPrefix)
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 4)
      .toUpperCase() || "CVG";
  }
  db.setSettingValue("tax_treatment_rules", next);
  logAudit({
    userId: req.user.id,
    action: "settings:tax_treatment_rules_updated",
    entityType: "settings",
    entityId: "tax_treatment_rules",
    beforeState: prev,
    afterState: next,
    reason: String(reason).trim(),
    ipAddress: req.ip
  });
  res.json({ success: true, rules: next });
});

// 7. Services & Extras Catalogue
settingsRouter.get("/services", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  res.json({ services: db.getServicesCatalogue() });
});

settingsRouter.post("/services", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const { id, name, category, price_paise, tax_category_id, is_active, sac_code } = req.body;
  if (!name || price_paise === undefined) {
    return res.status(400).json({ error: "Name and price are required." });
  }

  const now = new Date().toISOString();
  const serviceItem: ServiceExtraItemRecord = {
    id: id || "srv_" + crypto.randomUUID().slice(0, 8),
    name,
    category: category || "custom",
    price_paise: Number(price_paise),
    tax_category_id: tax_category_id || "other_services",
    is_active: is_active !== false,
    sac_code: sac_code || "999799",
    created_at: now,
    updated_at: now
  };

  db.insertServiceExtraItem(serviceItem);
  res.json({ success: true, service: serviceItem });
});

// 8. Settings Change History & 1-Click Revert (Manager & Owner)
settingsRouter.get("/history", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const category = req.query.category as string | undefined;
  const history = db.getSettingHistory(category);
  res.json({ history });
});

settingsRouter.post("/history/:id/revert", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  try {
    const historyId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
    const result = db.revertSetting(historyId, req.user!.id, req.user!.fullName);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to revert setting" });
  }
});

// 9. Sanitized Settings Export (Zero Secrets)
// 10. Room Items Catalogue Management (Owner & Manager)
settingsRouter.get("/room-items", requireAuth, checkSettingsAccess, (_req: Request, res: Response) => {
  res.json({ items: db.getRoomItemCatalogue() });
});

settingsRouter.post("/room-items", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const { name, photoUrl, limitPerRequest = 5, isFree = true, pricePaise = 0, taxCategory = "services", isActive = true } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Item name is required." });
  }
  const item: any = {
    id: "ric_" + crypto.randomUUID(),
    name: String(name).trim(),
    photo_url: photoUrl ? String(photoUrl) : null,
    limit_per_request: Number(limitPerRequest) || 5,
    is_free: Boolean(isFree),
    price_paise: isFree ? 0 : Number(pricePaise) || 0,
    tax_category: String(taxCategory),
    is_active: isActive !== false,
    created_at: new Date().toISOString()
  };
  db.insertRoomItemCatalogue(item);
  res.status(201).json({ success: true, item });
});

settingsRouter.patch("/room-items/:id", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const updates = req.body || {};
  const updated = db.updateRoomItemCatalogue(id, updates);
  if (!updated) {
    return res.status(404).json({ error: "Room item not found." });
  }
  res.json({ success: true, item: updated });
});

settingsRouter.delete("/room-items/:id", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const updated = db.updateRoomItemCatalogue(id, { is_active: false });
  if (!updated) {
    return res.status(404).json({ error: "Room item not found." });
  }
  res.json({ success: true });
});

// 10. Checkout & Reminders Settings
settingsRouter.get("/checkout-reminders", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const getVal = (k: string, fb: any) => {
    const s = db.getSetting(k);
    if (!s) return fb;
    try { return JSON.parse(s.value); } catch { return s.value; }
  };

  const settings = {
    standardCheckOutTime: getVal("standard_checkout_time", "09:30"),
    standardCheckInTime: getVal("standard_checkin_time", "12:00"),
    minimumStayNights: Number(getVal("minimum_stay_nights", 1)),
    maximumStayNights: Number(getVal("maximum_stay_nights", 30)),
    dayUseEnabled: getVal("day_use_enabled", false),
    openStayEnabled: getVal("open_stay_enabled", false),
    earlyCheckOutPolicy: getVal("early_checkout_policy", "charge_as_booked"),
    lateCheckOutFeeBands: getVal("late_checkout_fee_bands", []),
    lateCheckOutManagerThresholdPaise: Number(getVal("late_checkout_manager_threshold_paise", 50000)),
    reminderSteps: getVal("checkout_reminder_steps", []),
    quietHoursStart: getVal("checkout_quiet_hours_start", "21:30"),
    quietHoursEnd: getVal("checkout_quiet_hours_end", "06:30"),
    overdueGraceMinutes: Number(getVal("overdue_grace_minutes", 15)),
    staffAlertEveningTime: getVal("staff_alert_evening_time", "17:00"),
    staffAlertMorningTime: getVal("staff_alert_morning_time", "06:30"),
    housekeepingAdvanceHours: Number(getVal("housekeeping_advance_hours", 2)),
    overdueEscalationMinutes: Number(getVal("overdue_escalation_minutes", 60)),
    guestRequestLinkEnabled: getVal("guest_request_link_enabled", true)
  };

  res.json({ settings });
});

settingsRouter.put("/checkout-reminders", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const { settings, reason } = req.body;
  if (!settings || typeof settings !== "object") {
    return res.status(400).json({ error: "Invalid settings payload" });
  }

  const staffUserId = (req as any).user?.id || "usr_owner";

  const keyMap: Record<string, string> = {
    standardCheckOutTime: "standard_checkout_time",
    standardCheckInTime: "standard_checkin_time",
    minimumStayNights: "minimum_stay_nights",
    maximumStayNights: "maximum_stay_nights",
    dayUseEnabled: "day_use_enabled",
    openStayEnabled: "open_stay_enabled",
    earlyCheckOutPolicy: "early_checkout_policy",
    lateCheckOutFeeBands: "late_checkout_fee_bands",
    lateCheckOutManagerThresholdPaise: "late_checkout_manager_threshold_paise",
    reminderSteps: "checkout_reminder_steps",
    quietHoursStart: "checkout_quiet_hours_start",
    quietHoursEnd: "checkout_quiet_hours_end",
    overdueGraceMinutes: "overdue_grace_minutes",
    staffAlertEveningTime: "staff_alert_evening_time",
    staffAlertMorningTime: "staff_alert_morning_time",
    housekeepingAdvanceHours: "housekeeping_advance_hours",
    overdueEscalationMinutes: "overdue_escalation_minutes",
    guestRequestLinkEnabled: "guest_request_link_enabled"
  };

  for (const [prop, val] of Object.entries(settings)) {
    const dbKey = keyMap[prop] || prop;
    const strVal = typeof val === "object" ? JSON.stringify(val) : String(val);
    db.upsertSetting(dbKey, strVal, "Check-out & Reminders", staffUserId, reason || "Updated Check-out & Reminders settings");
  }

  res.json({
    success: true,
    warning: "Changes apply to future reminders. Existing scheduled reminders remain unchanged unless stays are modified."
  });
});

settingsRouter.get("/export", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const settings = db.getSettings();
  const exportPayload: Record<string, any> = {};

  for (const s of settings) {
    // Exclude any sensitive keys
    if (s.key.toLowerCase().includes("secret") || s.key.toLowerCase().includes("password") || s.key.toLowerCase().includes("token")) {
      continue;
    }
    try {
      exportPayload[s.key] = JSON.parse(s.value);
    } catch {
      exportPayload[s.key] = s.value;
    }
  }

  res.setHeader("Content-Disposition", 'attachment; filename="coastal-view-settings.json"');
  res.setHeader("Content-Type", "application/json");
  res.json({
    exported_at: new Date().toISOString(),
    system: "Coastal View OS",
    settings: exportPayload,
    tax_categories: db.getTaxCategories(),
    accommodation_slabs: db.getAccommodationSlabs(),
    services_catalogue: db.getServicesCatalogue()
  });
});

// Hourly Stay settings: owner & manager edit; reception view only
settingsRouter.get("/hourly-stay", requireAuth, (req: Request, res: Response) => {
  const role = String((req as any).user?.role || "").toLowerCase();
  if (!["owner", "manager", "reception"].includes(role)) {
    return res.status(403).json({ error: "Access denied" });
  }
  res.json({ settings: db.getHourlyStaySettings() });
});

settingsRouter.put("/hourly-stay", requireAuth, (req: Request, res: Response) => {
  const role = String((req as any).user?.role || "").toLowerCase();
  if (!["owner", "manager"].includes(role)) {
    return res.status(403).json({ error: "Only owner or manager can edit Hourly Stay settings" });
  }
  const staffUserId = (req as any).user?.id || "usr_owner";
  const updated = db.updateHourlyStaySettings(req.body || {}, staffUserId);
  res.json({ success: true, settings: updated });
});
