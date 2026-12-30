import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { db, GuestPortalSessionRecord, GuestRecord } from "../../db/client.js";
import { config } from "../../config/env.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent } from "../alarms/alarms.router.js";
import { enqueueAndDispatchJob } from "../routing/routing.service.js";
import { computeMenuAvailability, dishAvailabilityKey } from "../inventory/inventory.engine.js";
import {
  PermissionCode,
  GuestPortalConfigDTO,
  GuestSessionCreatePayload,
  GuestSessionDTO,
  GuestOrderDTO,
  GuestPaymentChoice,
  RazorpayOrderDTO,
  RazorpayVerifyPayload,
  resolveMenuItemPhotoUrl,
  resolveRoomItemPhotoUrl
} from "@coastal-view/shared";
import {
  normalizeRoomNumber,
  matchStayGuests,
  checkMobileLast4
} from "./name-matcher.js";

export const guestRouter = Router();

export const NEUTRAL_MISMATCH_MESSAGE =
  "We couldn’t confirm these details. You can still send your order and our team will call your room to confirm, or call reception.";

function getReceptionPhoneFromSettings(): string {
  return String(
    db.getSettingValue<string>(
      "reception_phone",
      db.getSettingValue<string>("contact_phone", "+91 78120 27551")
    )
  );
}

export function getNeutralMismatchMessage(): string {
  const phone = getReceptionPhoneFromSettings();
  return `We couldn’t confirm these details. You can still send your order and our team will call your room to confirm, or call reception ${phone}.`;
}

function getNameMatchSettings() {
  return {
    similarityThreshold: Number(db.getSettingValue<number>("guest_portal_name_similarity_threshold", 0.65)),
    maxEditDistanceShort: Number(db.getSettingValue<number>("guest_portal_max_edit_distance_short", 1)),
    maxEditDistanceLong: Number(db.getSettingValue<number>("guest_portal_max_edit_distance_long", 2))
  };
}

const MIN_VERIFY_DURATION_MS = 60;
const DUMMY_GUEST: GuestRecord = {
  id: "gst_dummy",
  full_name: "Placeholder Guest",
  mobile: "0000000000",
  visits_count: 0,
  created_at: "2026-01-01T00:00:00.000Z"
};

export interface GuestSessionRequest extends Request {
  guestSession?: GuestPortalSessionRecord;
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function hashDeviceId(deviceId?: string): string {
  const clean = (deviceId || "").trim() || "anon_" + crypto.randomUUID();
  return crypto.createHash("sha256").update(`${config.SESSION_SECRET}:dev:${clean}`).digest("hex");
}

// TODO: CONFIRM WITH LAWYER (DPDP) — Public IP is logged ONLY when ip_logging_enabled is ON (default OFF, 30-day retention),
// and is NEVER used for lookup, identification, rate limiting, or access control.
function getOptionalAuditIp(req: Request): string | null {
  const enabled = db.getSettingValue<boolean>("ip_logging_enabled", false);
  if (!enabled) return null;
  return req.ip || null;
}

async function verifyTurnstileToken(token: string, secret: string): Promise<boolean> {
  if (!token) return false;
  if (config.NODE_ENV === "test") {
    return token === "test_turnstile_pass";
  }
  try {
    const body = new URLSearchParams({ secret, response: token });
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
    const data: any = await res.json();
    return Boolean(data?.success);
  } catch {
    return false;
  }
}

function mapOrderToGuestDTO(order: any): GuestOrderDTO {
  const items = db.getOrderItems(order.id).map(oi => ({
    menuItemId: oi.menu_item_id,
    name: oi.item_name,
    quantity: oi.quantity,
    unitPricePaise: oi.unit_price_paise,
    totalPaise: oi.total_paise
  }));

  return {
    id: order.id,
    trackingId: order.tracking_id || order.id,
    orderNumber: order.order_number,
    roomNumber: order.room_number || "",
    type: (order.type || "food") as "food" | "room_items",
    status: order.status,
    approvalStatus: order.approval_status || null,
    paymentChoice: (order.payment_choice || (order.payment_status === "charged_to_room" ? "room_bill" : "pay_now")) as GuestPaymentChoice,
    paymentStatus: order.payment_status,
    subtotalPaise: order.subtotal_paise,
    taxPaise: order.tax_paise,
    totalPaise: order.total_paise,
    rejectionReason: order.rejection_reason || null,
    holdReason: order.hold_tell_guest !== false ? (order.hold_reason || null) : null,
    cancelTellGuest: order.cancel_tell_guest !== false ? (order.cancel_reason || null) : null,
    assignedWaiterName: order.assigned_waiter_name || null,
    etaMinutes: order.eta_minutes || 15,
    guestRating: order.guest_rating || null,
    guestFeedback: order.guest_feedback || null,
    items,
    createdAt: order.created_at,
    updatedAt: order.updated_at
  };
}

// Guest session authentication middleware (HttpOnly cookie or IndexedDB fallback header)
export function requireGuestSession(req: GuestSessionRequest, res: Response, next: NextFunction) {
  const rawToken =
    (req.cookies?.coastal_guest_session as string | undefined) ||
    (req.headers["x-guest-session"] as string | undefined);

  if (!rawToken) {
    return res.status(401).json({ error: "Please enter your room number and name to continue." });
  }

  const session = db.findGuestPortalSessionByTokenHash(hashToken(rawToken));
  if (!session || session.revoked_at) {
    res.clearCookie("coastal_guest_session", { path: "/" });
    return res.status(401).json({ error: "Your session has ended. Please enter your room number and name again." });
  }

  // Verified sessions must stop working immediately on check-out or when room leaves occupied
  if (session?.verification_status === "verified") {
    const stay = session?.stay_id
      ? db.data.stays.find(s => s.id === session?.stay_id && s.status === "active")
      : undefined;
    const room = db.findRoomByNumber(session.room_number_entered);

    if (!stay || !room || room.status !== "occupied") {
      db.revokeGuestPortalSession(session?.id);
      res.clearCookie("coastal_guest_session", { path: "/" });
      return res.status(401).json({ error: "Your room stay has ended. Please call reception if you need help." });
    }
  }

  db.touchGuestPortalSession(session?.id);
  (req as any).guestSession = session;
  return next();
}

// 1. Public non-sensitive portal config
guestRouter.get("/config", (_req: Request, res: Response) => {
  const requireMobileLast4 = db.getSettingValue<boolean>("guest_portal_require_mobile_last4", false);
  const receptionPhone = db.getSettingValue<string>(
    "reception_phone",
    db.getSettingValue<string>("contact_phone", "+91 78120 27551")
  );
  const highValueThresholdPaise = db.getSettingValue<number>("guest_portal_high_value_paise", 300000);
  const maxItemsPerOrder = db.getSettingValue<number>("guest_portal_max_items_per_order", 20);
  const maxOrderValuePaise = db.getSettingValue<number>("guest_portal_max_order_value_paise", 1500000);
  const portalEnabled = db.getSettingValue<boolean>("guest_portal_enabled", true);
  const onlinePaymentsEnabled = db.getSettingValue<boolean>("ONLINE_PAYMENTS_ENABLED", false);
  const orderingStart = db.getSettingValue<string>("guest_portal_ordering_start", "07:00");
  const orderingEnd = db.getSettingValue<string>("guest_portal_ordering_end", "23:00");
  const hotelName = db.getSettingValue<string>("hotel_name", "Hotel Coastal View");
  const hotelAddress = db.getSettingValue<string>("hotel_address", "Mandarmani Beach Road, Purba Medinipur, West Bengal");
  const logoUrl = db.getSettingValue<string>("logo_url", "/logo.png");
  const tagline = db.getSettingValue<string>("guest_portal_tagline", "In-room dining and guest services");
  const gstPricingMode = db.getSettingValue<"inclusive" | "exclusive">("gst_pricing_mode", "exclusive");
  const notices = db.getMenuNotices();
  const hookahNoticeEnabled = notices.some(n => n.enabled && /hookah/i.test(`${n.id} ${n.title} ${n.body}`));

  const cfg: GuestPortalConfigDTO = {
    requireMobileLast4: Boolean(requireMobileLast4),
    receptionPhone: String(receptionPhone),
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || null,
    highValueThresholdPaise: Number(highValueThresholdPaise),
    maxItemsPerOrder: Number(maxItemsPerOrder),
    maxOrderValuePaise: Number(maxOrderValuePaise),
    portalEnabled: Boolean(portalEnabled),
    onlinePaymentsEnabled: Boolean(onlinePaymentsEnabled),
    orderingHours: { start: String(orderingStart), end: String(orderingEnd) },
    hotelName: String(hotelName),
    hotelAddress: String(hotelAddress),
    logoUrl: logoUrl ? String(logoUrl) : null,
    tagline: String(tagline),
    gstPricingMode: gstPricingMode === "inclusive" ? "inclusive" : "exclusive",
    hookahNoticeEnabled
  };

  res.json({ config: cfg });
});

// 1b. Public Dish WebP Photos (cached)
guestRouter.get("/menu-photos/:fileName", (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.fileName || ""));
  if (!/^[a-zA-Z0-9_-]+\.webp$/.test(safeName)) {
    return res.status(400).json({ error: "Invalid photo filename." });
  }
  const fullPath = path.resolve(process.cwd(), "vault", "menu-photos", safeName);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: "Photo not found." });
  }
  res.setHeader("Content-Type", "image/webp");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.sendFile(fullPath);
});

// 2. Room Number + Name (+ optional mobile last 4) check & session creation
guestRouter.post("/session", async (req: Request, res: Response) => {
  const startMs = Date.now();
  const payload: GuestSessionCreatePayload = req.body || {};

  const normalizedRoom = normalizeRoomNumber(payload.roomNumber || "");
  const enteredName = String(payload.guestName || "").trim();

  if (!normalizedRoom || !enteredName) {
    return res.status(400).json({ error: "Please enter both your room number and name." });
  }

  const deviceHash = hashDeviceId(payload.deviceId);
  const userAgent = String(req.headers["user-agent"] || "").slice(0, 300) || null;

  // Honeypot check: silently return neutral response without recording alarms/attempts
  if (payload.companyFax && String(payload.companyFax).trim().length > 0) {
    const remaining = Math.max(0, MIN_VERIFY_DURATION_MS - (Date.now() - startMs));
    if (remaining > 0) await new Promise(r => setTimeout(r, remaining));
    const neutral: GuestSessionDTO = {
      sessionId: "gps_honeypot_" + crypto.randomUUID(),
      sessionFallbackToken: "",
      roomNumberEntered: normalizedRoom,
      enteredName,
      verificationStatus: "not_verified",
      message: NEUTRAL_MISMATCH_MESSAGE,
      turnstileRequired: false
    };
    return res.status(200).json(neutral);
  }

  // Conditional Cloudflare Turnstile after repeated failures from this device
  const windowMinutes = db.getSettingValue<number>("guest_portal_failed_attempts_window_minutes", 15);
  const recentAttempts = db.getRecentVerificationAttempts(windowMinutes);
  const deviceFailures = recentAttempts.filter(
    a => a.device_hash === deviceHash && a.result === "mismatch"
  ).length;
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY || "";
  const turnstileEnabled = Boolean(turnstileSecret) || db.getSettingValue<boolean>("guest_portal_turnstile_enabled", false);

  if (turnstileEnabled && deviceFailures >= 3) {
    const validTurnstile = await verifyTurnstileToken(payload.turnstileToken || "", turnstileSecret || "test_secret");
    if (!validTurnstile) {
      return res.status(403).json({
        error: "Please complete the verification check and try again.",
        turnstileRequired: true
      });
    }
  }

  // Constant-time verification work regardless of room existence or occupancy
  const requireMobileLast4 = db.getSettingValue<boolean>("guest_portal_require_mobile_last4", false);
  const room = db.findRoomByNumber(normalizedRoom);
  const isOccupied = Boolean(room && room.status === "occupied");
  const activeStay =
    isOccupied && room
      ? db.findActiveStayByRoomId(room.id) || db.findActiveStayByRoomNumber(room.room_number)
      : undefined;
  const stayGuests = activeStay ? db.getStayGuestsOrdered(activeStay.id) : { leadGuest: null, allGuests: [] };

  // Always execute matcher work to prevent timing differences
  const guestsToCheck = stayGuests.allGuests.length > 0 ? stayGuests.allGuests : [DUMMY_GUEST];
  const nameMatch = matchStayGuests(enteredName, guestsToCheck, getNameMatchSettings());

  let mobileCheckPassed: boolean | null = null;
  if (requireMobileLast4) {
    const candidateMobiles = [
      stayGuests.leadGuest?.mobile,
      ...(stayGuests.allGuests || []).map((g: any) => g.mobile)
    ].filter(Boolean);
    mobileCheckPassed = Boolean(
      activeStay && candidateMobiles.some(mob => checkMobileLast4(payload.mobileLast4, mob))
    );
  }

  const isVerified = Boolean(
    activeStay &&
      nameMatch.matched &&
      (!requireMobileLast4 || mobileCheckPassed === true)
  );

  const rawToken = crypto.randomBytes(32).toString("hex");
  const session = db.createGuestPortalSession({
    session_token_hash: hashToken(rawToken),
    room_number_entered: normalizedRoom,
    stay_id: isVerified && activeStay ? activeStay.id : null,
    entered_name: enteredName,
    mobile_check_passed: mobileCheckPassed,
    verification_status: isVerified ? "verified" : "mismatch",
    device_hash: deviceHash,
    user_agent: userAgent
  });

  db.recordVerificationAttempt({
    room_number: normalizedRoom,
    session_id: session?.id,
    device_hash: deviceHash,
    result: session?.verification_status
  });

  // Track room-scoped failed attempts (5 failed attempts / 15m pauses ONLY unverified sessions for that room)
  if (!isVerified) {
    const maxFailed = db.getSettingValue<number>("guest_portal_max_failed_attempts_per_room", 5);
    const lastUnlockMs = Number(db.getLastRoomUnlockTime(normalizedRoom)) || 0;
    const roomFailedCount = db
      .getRecentVerificationAttempts(windowMinutes)
      .filter(
        a =>
          a.room_number === normalizedRoom &&
          a.result === "mismatch" &&
          new Date(a.attempted_at).getTime() > lastUnlockMs
      ).length;

    if (roomFailedCount >= maxFailed && !db.isRoomUnverifiedPaused(normalizedRoom)) {
      db.pauseRoomUnverified(
        normalizedRoom,
        `Paused unverified sessions after ${roomFailedCount} failed verification attempts in ${windowMinutes} minutes`
      );

      const alarm = db.createAlarm({
        title: `Room ${normalizedRoom}: Unverified Portal Paused`,
        description: `${roomFailedCount} failed name/mobile attempts in ${windowMinutes} min. Unverified sessions paused (verified guests unaffected).`,
        category: "front_desk",
        urgency: "medium",
        targetRoles: ["reception", "manager"],
        roomNumber: normalizedRoom
      });
      const mgrRecIds = db.getUsers()
        .filter(u => u.is_active !== false && ["manager", "reception"].includes(db.findRoleById(u.role_id)?.name || ""))
        .map(u => u.id);
      if (mgrRecIds.length > 0) {
        broadcastAlarmEvent({
          type: "alarm_created",
          alarm: {
            id: alarm.id,
            title: alarm.title,
            description: alarm.description,
            category: alarm.category,
            urgency: alarm.urgency,
            targetRoles: alarm.target_roles,
            roomNumber: normalizedRoom,
            status: alarm.status,
            escalationLevel: alarm.escalation_level,
            createdAt: alarm.created_at
          },
          targetUserIds: mgrRecIds,
          message: alarm.title
        });
      }
    }
  }

  res.cookie("coastal_guest_session", rawToken, {
    httpOnly: true,
    secure: req.secure || config.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 3600 * 1000
  });

  const remaining = Math.max(0, MIN_VERIFY_DURATION_MS - (Date.now() - startMs));
  if (remaining > 0) {
    await new Promise(resolve => setTimeout(resolve, remaining));
  }

  // Strict identical response shape and neutral wording for nonexistent, unoccupied, and wrong-name
  const responseBody: GuestSessionDTO = {
    sessionId: session?.id,
    sessionFallbackToken: rawToken,
    roomNumberEntered: session.room_number_entered,
    enteredName: session.entered_name,
    verificationStatus: isVerified ? "verified" : "not_verified",
    message: isVerified ? null : getNeutralMismatchMessage(),
    turnstileRequired: false
  };

  return res.status(200).json(responseBody);
});

// 3. Validate current guest session (never discloses real guest name or occupancy)
guestRouter.get("/session", requireGuestSession, (req: GuestSessionRequest, res: Response) => {
  const s = (req as any).guestSession!;
  const isVerified = s.verification_status === "verified";
  const paused = !isVerified && Boolean(db.isRoomUnverifiedPaused(s.room_number_entered));

  const sessionDto: GuestSessionDTO = {
    sessionId: s.id,
    roomNumberEntered: s.room_number_entered,
    enteredName: s.entered_name,
    verificationStatus: isVerified ? "verified" : "not_verified",
    message: isVerified ? null : NEUTRAL_MISMATCH_MESSAGE,
    paused
  };

  res.json({ session: sessionDto });
});

// 4. Logout / Switch room
guestRouter.post("/logout", requireGuestSession, (req: GuestSessionRequest, res: Response) => {
  if ((req as any).guestSession) {
    db.revokeGuestPortalSession((req as any).guestSession.id);
  }
  res.clearCookie("coastal_guest_session", { path: "/" });
  res.json({ success: true });
});

// 4b. Room Items Catalogue (Public browse, no login required)
guestRouter.get("/room-items", (_req: Request, res: Response) => {
  const items = db.getRoomItemCatalogue().filter(i => i.is_active);
  res.json({
    items: items.map(i => ({
      id: i.id,
      name: i.name,
      photoUrl: resolveRoomItemPhotoUrl({ id: i.id, name: i.name, photoUrl: i.photo_url }),
      limitPerRequest: i.limit_per_request || 5,
      isFree: i.is_free,
      pricePaise: i.price_paise || 0,
      taxCategory: i.tax_category || "services",
      isActive: i.is_active
    }))
  });
});

// 5. F&B Menu Catalog
guestRouter.get("/menu", (_req: Request, res: Response) => {
  const items = db.getMenuItems(false, false).filter(i => i.show_in_portal !== false);
  const categories = db.getMenuCategories(false);
  const catMap = new Map(categories.map(c => [c.id, c]));
  const availability = computeMenuAvailability(db);

  const result = items.map(m => {
    const cat = catMap.get(m.category_id);
    const taxRate = db.getMenuItemEffectiveTaxRate(m, m.price_paise);
    const itemAvail = availability.byKey.get(dishAvailabilityKey(m.id, null, null));
    const variants = db.getMenuVariants(m.id).filter(v => v.is_active !== false).map(v => {
      const vAvail = availability.byKey.get(dishAvailabilityKey(m.id, v.id, null));
      return {
        id: v.id,
        itemId: v.item_id,
        code: v.code,
        name: v.name,
        pricePaise: v.price_paise,
        diet: v.diet,
        isActive: true,
        sortOrder: v.sort_order ?? 1,
        isSoldOut: vAvail ? vAvail.effectiveSoldOut : Boolean(m.is_sold_out),
        guestAvailabilityBadge: vAvail ? vAvail.guestStatusText ?? null : null
      };
    });
    const options = db.getMenuItemOptions(m.id).filter(o => o.is_active !== false).map(o => ({
      id: o.id,
      itemId: o.item_id,
      code: o.code,
      name: o.name,
      extraPricePaise: o.extra_price_paise ?? 0,
      isActive: true,
      sortOrder: o.sort_order ?? 1
    }));

    return {
      id: m.id,
      code: m.code || m.id,
      categoryId: m.category_id,
      categoryName: cat?.name || "Other",
      name: m.name,
      nameHi: m.name_hi,
      diet: m.diet || (m.is_veg ? "V" : "N"),
      isVeg: m.diet === "V" || m.is_veg,
      pricePaise: m.price_paise,
      taxPercent: taxRate,
      isSoldOut: itemAvail ? itemAvail.effectiveSoldOut : Boolean(m.is_sold_out),
      guestAvailabilityBadge: itemAvail ? itemAvail.guestStatusText ?? null : null,
      prepTimeMinutes: m.prep_time_minutes ?? 10,
      note: m.note,
      description: (m as any).description || m.note || undefined,
      photoUrl:
        resolveMenuItemPhotoUrl({
          name: m.name,
          categoryName: cat?.name,
          diet: m.diet || (m.is_veg ? "V" : "N"),
          photoUrl: (m as any).photo_url
        }) || undefined,
      spiceLevel: (m as any).spice_level ?? undefined,
      allergens: (m as any).allergens ?? [],
      isPopular: Boolean((m as any).is_popular),
      isChefsPick: Boolean((m as any).is_chefs_pick),
      variants,
      options,
      modifiers: (m as any).modifiers || [],
      finalPricePaise: Math.round(m.price_paise * (1 + taxRate / 100))
    };
  });

  // Notices for guest portal: ONLY show enabled notices (hookah hidden unless enabled)
  const notices = db.getMenuNotices().filter(n => n.enabled);

  res.json({ categories, items: result, notices });
});

// 6. Place Guest Food Order
guestRouter.post("/orders", async (req: GuestSessionRequest, res: Response) => {
  const startMs = Date.now();
  let session = (req as any).guestSession;
  if (!session) {
    const rawToken =
      (req.cookies?.coastal_guest_session as string | undefined) ||
      (req.headers["x-guest-session"] as string | undefined);
    if (rawToken) {
      session = db.findGuestPortalSessionByTokenHash(hashToken(rawToken));
      if (session && !session.revoked_at) {
        (req as any).guestSession = session;
      }
    }
  }

  const { items, paymentChoice, paymentMethod, notes, companyFax, roomNumber, guestName, mobileLast4, turnstileToken, deviceId, type } = req.body || {};
  const orderType: "food" | "room_items" = type === "room_items" ? "room_items" : "food";

  // If no session from cookie/header, verify via popup fields
  let createdFallbackToken: string | undefined;
  if (!session) {
    const enteredRoom = normalizeRoomNumber(roomNumber || "");
    const enteredGuestName = String(guestName || "").trim();

    if (!enteredRoom || !enteredGuestName) {
      return res.status(401).json({ error: "Please enter your room number and name to place your order." });
    }

    const deviceHash = hashDeviceId(deviceId);
    const userAgent = String(req.headers["user-agent"] || "").slice(0, 300) || null;

    // Honeypot check
    if (companyFax && String(companyFax).trim().length > 0) {
      return res.status(201).json({
        success: true,
        order: {
          id: "ord_hp_" + crypto.randomUUID(),
          trackingId: "trk_hp_" + crypto.randomUUID(),
          orderNumber: "KOT-000",
          roomNumber: enteredRoom,
          status: "pending_approval",
          approvalStatus: "pending",
          paymentChoice: "room_bill",
          paymentStatus: "pending",
          subtotalPaise: 0,
          taxPaise: 0,
          totalPaise: 0,
          items: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      });
    }

    // Room and stay verification (canonical room.id lookup + all stay guests + Settings thresholds)
    const requireMobileLast4 = db.getSettingValue<boolean>("guest_portal_require_mobile_last4", false);
    const room = db.findRoomByNumber(enteredRoom);
    const isOccupied = Boolean(room && room.status === "occupied");
    const activeStay =
      isOccupied && room
        ? db.findActiveStayByRoomId(room.id) || db.findActiveStayByRoomNumber(room.room_number)
        : undefined;
    const stayGuests = activeStay ? db.getStayGuestsOrdered(activeStay.id) : { leadGuest: null, allGuests: [] };
    const guestsToCheck = stayGuests.allGuests.length > 0 ? stayGuests.allGuests : [DUMMY_GUEST];
    const nameMatch = matchStayGuests(enteredGuestName, guestsToCheck, getNameMatchSettings());

    let mobileCheckPassed: boolean | null = null;
    if (requireMobileLast4) {
      const candidateMobiles = [
        stayGuests.leadGuest?.mobile,
        ...(stayGuests.allGuests || []).map((g: any) => g.mobile)
      ].filter(Boolean);
      mobileCheckPassed = Boolean(
        activeStay && candidateMobiles.some(mob => checkMobileLast4(mobileLast4, mob))
      );
    }

    const isVerified = Boolean(
      activeStay &&
      nameMatch.matched &&
      (!requireMobileLast4 || mobileCheckPassed === true)
    );

    const rawToken = crypto.randomBytes(32).toString("hex");
    createdFallbackToken = rawToken;
    session = db.createGuestPortalSession({
      session_token_hash: hashToken(rawToken),
      room_number_entered: enteredRoom,
      stay_id: isVerified && activeStay ? activeStay.id : null,
      entered_name: enteredGuestName,
      mobile_check_passed: mobileCheckPassed,
      verification_status: isVerified ? "verified" : "mismatch",
      device_hash: deviceHash,
      user_agent: userAgent
    });

    db.recordVerificationAttempt({
      room_number: enteredRoom,
      session_id: session?.id,
      device_hash: deviceHash,
      result: session?.verification_status
    });

    const windowMinutes = db.getSettingValue<number>("guest_portal_failed_attempts_window_minutes", 15);
    const maxFailed = db.getSettingValue<number>("guest_portal_max_failed_attempts_per_room", 5);
    if (!isVerified) {
      const lastUnlockMs = Number(db.getLastRoomUnlockTime(enteredRoom)) || 0;
      const roomFailedCount = db
        .getRecentVerificationAttempts(windowMinutes)
        .filter(
          a =>
            a.room_number === enteredRoom &&
            a.result === "mismatch" &&
            new Date(a.attempted_at).getTime() > lastUnlockMs
        ).length;
      if (roomFailedCount >= maxFailed && !db.isRoomUnverifiedPaused(enteredRoom)) {
        db.pauseRoomUnverified(
          enteredRoom,
          `Paused unverified sessions after ${roomFailedCount} failed verification attempts in ${windowMinutes} minutes`
        );
      }
    }

    res.cookie("coastal_guest_session", rawToken, {
      httpOnly: true,
      secure: req.secure || config.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600 * 1000
    });

    (req as any).guestSession = session;

    const remaining = Math.max(0, MIN_VERIFY_DURATION_MS - (Date.now() - startMs));
    if (remaining > 0) {
      await new Promise(resolve => setTimeout(resolve, remaining));
    }
  }

  // Honeypot silent drop
  if (companyFax && String(companyFax).trim().length > 0) {
    return res.status(201).json({
      success: true,
      order: {
        id: "ord_hp_" + crypto.randomUUID(),
        trackingId: "trk_hp_" + crypto.randomUUID(),
        orderNumber: "KOT-000",
        roomNumber: session.room_number_entered,
        status: "pending_approval",
        approvalStatus: "pending",
        paymentChoice: "room_bill",
        paymentStatus: "pending",
        subtotalPaise: 0,
        taxPaise: 0,
        totalPaise: 0,
        items: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Order must contain at least one item." });
  }

  // If this room's UNVERIFIED sessions are paused, block unverified orders only.
  // Verified sessions in the same room are NEVER blocked by other people's failed attempts.
  if (session?.verification_status === "mismatch" && db.isRoomUnverifiedPaused(session.room_number_entered)) {
    return res.status(429).json({
      error: "Ordering without confirmed details is temporarily paused for this room. Please call reception for assistance.",
      paused: true
    });
  }

  // Per-order quantity cap
  const maxItemsPerOrder = db.getSettingValue<number>("guest_portal_max_items_per_order", 20);
  const totalQty = items.reduce((sum: number, it: any) => sum + Math.max(0, Math.floor(Number(it.quantity) || 0)), 0);
  if (totalQty <= 0) {
    return res.status(400).json({ error: "Order must contain valid item quantities." });
  }
  if (totalQty > maxItemsPerOrder) {
    return res.status(400).json({
      error: `Maximum ${maxItemsPerOrder} items allowed per order. Please split into smaller orders or call reception.`
    });
  }

  // Pre-compute order value cap before inserting
  const maxOrderValuePaise = db.getSettingValue<number>("guest_portal_max_order_value_paise", 1500000);
  let estimatedSubtotal = 0;
  if (orderType === "room_items") {
    const catalogue = db.getRoomItemCatalogue();
    for (const it of items) {
      const roomItem = catalogue.find(i => i.id === String(it.menuItemId || it.roomItemId || ""));
      if (!roomItem) {
        return res.status(400).json({ error: `Room item ${it.menuItemId || it.roomItemId} does not exist.` });
      }
      const price = roomItem.is_free ? 0 : (roomItem.price_paise || 0);
      estimatedSubtotal += price * Math.floor(Number(it.quantity) || 1);
    }
  } else {
    let hasPriceChange = false;
    let estimatedTax = 0;
    const priceReviewItems: any[] = [];

    for (const it of items) {
      const menuItem = db.findMenuItemById(String(it.menuItemId || ""));
      if (!menuItem) {
        return res.status(400).json({ error: `Menu item ${it.menuItemId} does not exist.` });
      }
      if (menuItem.is_sold_out || menuItem.is_deleted || menuItem.is_active === false) {
        return res.status(409).json({
          code: "ITEM_SOLD_OUT",
          error: `Item "${menuItem.name}" is currently sold out.`,
          itemId: menuItem.id
        });
      }

      let currentUnitPaise = menuItem.price_paise;
      let variantName = it.variantName;
      if (it.variantId) {
        const v = db.findMenuVariantById(it.variantId);
        if (v && v.item_id === menuItem.id) {
          currentUnitPaise = v.price_paise;
          variantName = v.name;
        }
      }

      const qty = Math.floor(Number(it.quantity) || 1);
      const lineSubtotal = currentUnitPaise * qty;
      estimatedSubtotal += lineSubtotal;

      const rate = db.getMenuItemEffectiveTaxRate(menuItem, currentUnitPaise);
      estimatedTax += Math.round((lineSubtotal * rate) / 100);

      const expectedPrice = it.cartPricePaise !== undefined ? Number(it.cartPricePaise) : (it.expectedPricePaise !== undefined ? Number(it.expectedPricePaise) : undefined);
      if (expectedPrice !== undefined && expectedPrice !== currentUnitPaise) {
        hasPriceChange = true;
      }
      priceReviewItems.push({
        menuItemId: menuItem.id,
        name: menuItem.name,
        variantName,
        currentUnitPricePaise: currentUnitPaise,
        quantity: qty,
        lineTotalPaise: lineSubtotal
      });
    }

    if (hasPriceChange && req.body.acceptPriceVersion !== true) {
      const oldSubtotal = items.reduce((sum: number, it: any) => {
        const p = it.cartPricePaise !== undefined ? Number(it.cartPricePaise) : (it.expectedPricePaise !== undefined ? Number(it.expectedPricePaise) : 0);
        return sum + p * Math.floor(Number(it.quantity) || 1);
      }, 0);

      return res.status(409).json({
        code: "PRICE_CHANGED",
        error: "PRICE_CHANGED",
        message: "Prices have updated since you added items to your cart. Please review the updated total and confirm.",
        oldTotalPaise: oldSubtotal,
        newSubtotalPaise: estimatedSubtotal,
        newTaxPaise: estimatedTax,
        newTotalPaise: estimatedSubtotal + estimatedTax,
        items: priceReviewItems
      });
    }
  }
  // Check live recipe-based availability (never exposes raw ingredient stock to guests)
  if (orderType === "food") {
    const availability = computeMenuAvailability(db);
    for (const it of items) {
      const mi = db.findMenuItemById(String(it.menuItemId || ""));
      if (!mi) continue;
      const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
      const avail = availability.byKey.get(dishAvailabilityKey(mi.id, it.variantId || null, it.optionId || null))
        || availability.byKey.get(dishAvailabilityKey(mi.id, null, null));
      if (avail?.effectiveSoldOut) {
        return res.status(409).json({
          code: "ITEM_SOLD_OUT",
          error: `${mi.name} is currently unavailable (Back soon).`
        });
      }
      if (avail?.hasRecipe && avail.portionsAvailable !== null && avail.portionsAvailable < qty) {
        return res.status(409).json({
          code: "PARTIAL_AVAILABILITY",
          error: `Only ${avail.portionsAvailable} portion(s) available for ${mi.name}. Please reduce quantity.`,
          availablePortions: avail.portionsAvailable,
          menuItemId: mi.id
        });
      }
    }
  }

  const estimatedTaxPaise = orderType === "room_items" ? Math.round(estimatedSubtotal * 0.18) : Math.round(items.reduce((acc, it) => {
    const mi = db.findMenuItemById(String(it.menuItemId || ""));
    const rate = mi ? db.getMenuItemEffectiveTaxRate(mi) : 5;
    return acc + Math.round((((mi?.price_paise || 0) * (Number(it.quantity) || 1)) * rate) / 100);
  }, 0));
  const estimatedTotal = estimatedSubtotal + estimatedTaxPaise;
  if (estimatedTotal > maxOrderValuePaise) {
    return res.status(400).json({
      error: `Maximum order value is ₹${Math.round(maxOrderValuePaise / 100).toLocaleString("en-IN")}. Please call reception for larger orders.`
    });
  }

  // Per-room hourly order rate limit (never by IP)
  const maxOrdersPerRoomPerHour = db.getSettingValue<number>("guest_portal_max_orders_per_room_per_hour", 5);
  const oneHourAgoMs = Date.now() - 3600 * 1000;
  const recentRoomOrders = db.getOrders().filter(
    o =>
      o.source === "guest_portal" &&
      normalizeRoomNumber(o.room_number || "") === session.room_number_entered &&
      o.status !== "cancelled" &&
      new Date(o.created_at).getTime() >= oneHourAgoMs
  );
  if (recentRoomOrders.length >= maxOrdersPerRoomPerHour) {
    return res.status(429).json({
      error: `Order limit reached for Room ${session.room_number_entered} (max ${maxOrdersPerRoomPerHour} per hour). Please call reception.`
    });
  }

  // Fraud signals (never by IP)
  const windowMinutes = db.getSettingValue<number>("guest_portal_failed_attempts_window_minutes", 15);
  const recentAttempts = db.getRecentVerificationAttempts(windowMinutes);
  const distinctRoomsByDevice = new Set(
    recentAttempts.filter((a: any) => a.device_hash === session.device_hash).map((a: any) => a.room_number)
  );
  const roomMismatchCount = recentAttempts.filter(
    a => a.room_number === session.room_number_entered && a.result === "mismatch"
  ).length;

  const fraudFlags: string[] = [];
  if (distinctRoomsByDevice.size >= 3) {
    fraudFlags.push("multi_room_probe");
  }
  if (roomMismatchCount >= 3) {
    fraudFlags.push("repeated_room_mismatch");
  }

  const normalizedPaymentChoice: GuestPaymentChoice =
    paymentChoice === "pay_now" || paymentMethod === "upi" ? "pay_now" : "room_bill";

  const room = db.findRoomByNumber(session.room_number_entered);
  const activeStay = room && room.status === "occupied"
    ? db.findActiveStayByRoomNumber(session.room_number_entered)
    : undefined;

  try {
    const { order } = db.createGuestPortalOrder({
      session,
      items,
      paymentChoice: normalizedPaymentChoice,
      type: orderType,
      notes: notes ? String(notes).slice(0, 500) : undefined,
      activeStay,
      room,
      fraudFlags,
      publicIp: getOptionalAuditIp(req)
    });

    // Routing & Alarms:
    // 1. Unoccupied / nonexistent room -> quiet Unverified Requests list ONLY (NO alarms)
    if (order.is_unoccupied_room_request) {
      return res.status(201).json({
        success: true,
        order: mapOrderToGuestDTO(order)
      });
    }

    // 2. Occupied room with NAME MISMATCH -> red alert + name_mismatch alarm
    if (order.verification_status === "mismatch") {
      const alarm = db.createAlarm({
        title: `NAME MISMATCH · Room ${session.room_number_entered} Order ${order.order_number}`,
        description: `NAME MISMATCH. Typed "${session.entered_name}" does not match in-house guest. Call the room to confirm (₹${(order.total_paise / 100).toFixed(2)}).`,
        category: "name_mismatch",
        urgency: "high",
        targetRoles: ["manager", "reception"],
        roomNumber: session.room_number_entered,
        orderId: order.id,
        decisionReason: "name_mismatch_guest_order"
      });
      const mgrRecIds = db.getUsers()
        .filter(u => u.is_active !== false && ["manager", "reception"].includes(db.findRoleById(u.role_id)?.name || ""))
        .map(u => u.id);
      broadcastAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: alarm.id,
          title: alarm.title,
          description: alarm.description,
          category: alarm.category,
          urgency: alarm.urgency,
          targetRoles: alarm.target_roles,
          roomNumber: session.room_number_entered,
          orderId: order.id,
          status: alarm.status,
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        targetUserIds: mgrRecIds,
        message: `NAME MISMATCH order from Room ${session.room_number_entered}`
      });
    } else {
      // 3. Verified occupied room order -> Route Manager Approval (Manager 60s -> Owner -> Voice fallback 3m)
      const hvLabel = order.high_value_flag ? " [HIGH-VALUE — Call Confirm Required]" : "";
      await enqueueAndDispatchJob({
        jobType: "manager_approval",
        targetRole: "manager",
        subjectType: "order",
        subjectId: order.id,
        weight: 0,
        priority: order.high_value_flag ? "priority" : "normal",
        metadata: {
          title: `Room ${session.room_number_entered} Food Order${hvLabel}`,
          description: `Verified guest ${session.entered_name} placed ${order.order_number} (₹${(order.total_paise / 100).toFixed(2)}).`,
          category: "order",
          alarmType: "new_guest_order",
          roomNumber: session.room_number_entered,
          orderId: order.id,
          urgent: Boolean(order.high_value_flag)
        }
      }, db);
    }

    const isVerifiedSession = session.verification_status === "verified";
    return res.status(201).json({
      success: true,
      verificationStatus: isVerifiedSession ? "verified" : "not_verified",
      verificationMessage: isVerifiedSession ? "Details confirmed" : getNeutralMismatchMessage(),
      sessionFallbackToken: createdFallbackToken,
      roomNumber: session.room_number_entered,
      order: mapOrderToGuestDTO(order)
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message || "Could not place order." });
  }
});

// 6b. Guest Marks Order Received & Leaves Rating
guestRouter.post("/orders/:trackingId/received", (req: Request, res: Response) => {
  const trackingId = String(req.params.trackingId);
  const { rating, feedback } = req.body || {};
  const order = db.getOrders().find(o => o.tracking_id === trackingId || o.id === trackingId);
  if (!order) {
    return res.status(404).json({ error: "Order not found." });
  }
  const now = new Date().toISOString();
  (order as any).guest_received_at = now;
  if (rating) {
    (order as any).guest_rating = Math.max(1, Math.min(5, Number(rating)));
  }
  if (feedback) {
    (order as any).guest_feedback = String(feedback).slice(0, 500);
  }
  order.updated_at = now;
  db.save();
  return res.json({ success: true, order: mapOrderToGuestDTO(order) });
});

// 7. "My Orders" scoped to session (or active stay orders when verified)
guestRouter.get("/orders", requireGuestSession, (req: GuestSessionRequest, res: Response) => {
  db.purgeExpiredUnverifiedRequests();
  const session = (req as any).guestSession!;
  const allOrders = db.getOrders();

  const matching = allOrders
    .filter(o => {
      if (o.source !== "guest_portal") return false;
      if (session?.verification_status === "verified" && session?.stay_id) {
        return o.stay_id === session?.stay_id && !o.is_unoccupied_room_request;
      }
      return o.guest_session_id === session?.id;
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map(mapOrderToGuestDTO);

  res.json({ orders: matching });
});

// 8. Scoped Order Tracker
guestRouter.get("/orders/track/:trackingId", requireGuestSession, (req: GuestSessionRequest, res: Response) => {
  db.purgeExpiredUnverifiedRequests();
  const session = (req as any).guestSession!;
  const trackingId = String(req.params.trackingId);

  const order = db.data.orders.find(o => o.tracking_id === trackingId || o.id === trackingId);
  if (!order) {
    return res.status(404).json({ error: "Order not found." });
  }

  const ownsOrder =
    order.guest_session_id === session?.id ||
    (session?.verification_status === "verified" &&
      Boolean(session?.stay_id) &&
      order.stay_id === session?.stay_id &&
      !order.is_unoccupied_room_request);

  if (!ownsOrder) {
    return res.status(404).json({ error: "Order not found." });
  }

  res.json({ order: mapOrderToGuestDTO(order) });
});

// 9. Razorpay TEST Mode - Create Order
guestRouter.post("/razorpay/create-order", requireGuestSession, (req: GuestSessionRequest, res: Response) => {
  const { amountPaise } = req.body || {};

  if (!amountPaise || Number(amountPaise) <= 0) {
    return res.status(400).json({ error: "Invalid order amount." });
  }

  const razorpayOrderId = "order_test_" + crypto.randomUUID().substring(0, 14);
  const rzpOrder: RazorpayOrderDTO = {
    id: razorpayOrderId,
    amountPaise: Number(amountPaise),
    currency: "INR",
    receipt: "rcpt_" + Math.random().toString(36).substring(2, 9),
    status: "created",
    keyId: "rzp_test_coastalview123"
  };

  res.json({ success: true, order: rzpOrder });
});

// 10. Razorpay TEST Mode - Verify Signature & Record Payment (still awaits Manager Accept)
guestRouter.post("/razorpay/verify-payment", requireGuestSession, (req: GuestSessionRequest, res: Response) => {
  const session = (req as any).guestSession!;
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature, orderId }: RazorpayVerifyPayload = req.body || {};

  if (!razorpayOrderId || !razorpayPaymentId) {
    return res.status(400).json({ error: "Missing Razorpay payment identifiers." });
  }

  const testSecret = "rzp_test_secret_12345";
  const expectedSignature = crypto
    .createHmac("sha256", testSecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  const isValid = razorpaySignature === expectedSignature || razorpaySignature === "test_mock_signature";
  if (!isValid) {
    return res.status(400).json({ error: "Payment verification failed: invalid HMAC signature." });
  }

  if (orderId) {
    const order = db.data.orders.find(o => o.id === orderId);
    if (order && (order.guest_session_id === session?.id || (session?.stay_id && order.stay_id === session?.stay_id))) {
      order.payment_status = "paid_upi";
      order.payment_choice = "pay_now";
      order.razorpay_order_id = razorpayOrderId;
      order.razorpay_payment_id = razorpayPaymentId;
      order.updated_at = new Date().toISOString();
      // Remains pending_approval so Manager reviews & accepts (especially mismatch / high-value)
      db.save();
    }
  }

  res.json({ success: true, verified: true, paymentId: razorpayPaymentId });
});

// 11. Reception / Manager Admin Endpoints: Paused Rooms, Unlock, Settings
guestRouter.get(
  "/admin/paused-rooms",
  requireAuth,
  requirePermission(PermissionCode.ORDER_APPROVE),
  (_req: Request, res: Response) => {
    res.json({ pausedRooms: db.getActivePausedRooms() });
  }
);

guestRouter.post(
  "/admin/rooms/:roomNumber/unlock",
  requireAuth,
  requirePermission(PermissionCode.ORDER_APPROVE),
  (req: Request, res: Response) => {
    const roomNumber = normalizeRoomNumber(String(req.params.roomNumber));
    const unlocked = db.unlockRoomUnverified(roomNumber, req.user!.fullName);
    if (!unlocked) {
      return res.status(404).json({ error: `No paused unverified lock found for Room ${roomNumber}.` });
    }

    logAudit({
      userId: req.user?.id,
      action: "guest_portal:room_unlocked",
      entityType: "room",
      entityId: roomNumber,
      afterState: { unlockedBy: req.user?.fullName },
      ipAddress: req.ip
    });

    res.json({ success: true, roomNumber });
  }
);

const ALLOWED_GUEST_SETTING_KEYS = new Set([
  "reception_phone",
  "guest_portal_require_mobile_last4",
  "guest_portal_high_value_paise",
  "guest_portal_unverified_retention_hours",
  "guest_portal_max_items_per_order",
  "guest_portal_max_order_value_paise",
  "guest_portal_max_orders_per_room_per_hour",
  "guest_portal_max_failed_attempts_per_room",
  "guest_portal_failed_attempts_window_minutes",
  "guest_portal_turnstile_enabled",
  "ip_logging_enabled",
  "ip_logging_retention_days"
]);

guestRouter.patch(
  "/admin/settings",
  requireAuth,
  requirePermission(PermissionCode.SETTINGS_MANAGE),
  (req: Request, res: Response) => {
    const updates = req.body || {};
    const now = new Date().toISOString();
    const applied: Record<string, any> = {};

    for (const [key, value] of Object.entries(updates)) {
      if (!ALLOWED_GUEST_SETTING_KEYS.has(key)) continue;
      db.insertSetting({
        key,
        value: JSON.stringify(value),
        updated_by: req.user?.id || null,
        updated_at: now
      });
      applied[key] = value;
    }

    logAudit({
      userId: req.user?.id,
      action: "guest_portal:settings_updated",
      entityType: "system_settings",
      afterState: applied,
      ipAddress: req.ip
    });

    res.json({ success: true, applied });
  }
);

// Background cleanup every 5 minutes for expired unoccupied-room requests and optional IP retention
const cleanupTimer = setInterval(() => {
  try {
    db.purgeExpiredUnverifiedRequests();
    db.purgeExpiredOrderIps();
  } catch {
    // silent background cleanup
  }
}, 5 * 60 * 1000);
cleanupTimer.unref();
