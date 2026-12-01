const fs = require('fs');

let content = fs.readFileSync('apps/api/src/modules/guest/guest.router.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. Update mapOrderToGuestDTO
const mapOrderTarget = /function mapOrderToGuestDTO\(order: any\): GuestOrderDTO \{[\s\S]*?return \{[\s\S]*?createdAt: order\.created_at,[\s\S]*?updatedAt: order\.updated_at\s*\};/;

const mapOrderReplacement = `function mapOrderToGuestDTO(order: any): GuestOrderDTO {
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
  };`;

content = content.replace(mapOrderTarget, mapOrderReplacement);

// 2. Add GET /room-items if missing
if (!content.includes('guestRouter.get("/room-items"')) {
  const menuTarget = '// 5. F&B Menu Catalog';
  const roomItemsEndpoint = `// 4b. Room Items Catalogue (Public browse, no login required)
guestRouter.get("/room-items", (_req: Request, res: Response) => {
  const items = db.getRoomItemCatalogue().filter(i => i.is_active);
  res.json({
    items: items.map(i => ({
      id: i.id,
      name: i.name,
      photoUrl: i.photo_url || null,
      limitPerRequest: i.limit_per_request || 5,
      isFree: i.is_free,
      pricePaise: i.price_paise || 0,
      taxCategory: i.tax_category || "services",
      isActive: i.is_active
    }))
  });
});

// 5. F&B Menu Catalog`;
  content = content.replace(menuTarget, roomItemsEndpoint);
}

// 3. Add POST /orders/:trackingId/received if missing
if (!content.includes('/orders/:trackingId/received')) {
  const myOrdersTarget = '// 7. "My Orders" scoped to session';
  const receivedEndpoint = `// 6b. Guest Marks Order Received & Leaves Rating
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

// 7. "My Orders" scoped to session`;
  content = content.replace(myOrdersTarget, receivedEndpoint);
}

// 4. Update POST /orders to support both existing session and direct checkout popup
const postOrdersTarget = /guestRouter\.post\("\/orders", requireGuestSession, \(req: GuestSessionRequest, res: Response\) => \{[\s\S]*?const session = req\.guestSession!;[\s\S]*?const \{ items, paymentChoice, paymentMethod, notes, companyFax \} = req\.body \|\| \{\};/;

const postOrdersReplacement = `guestRouter.post("/orders", async (req: GuestSessionRequest, res: Response) => {
  const startMs = Date.now();
  let session = req.guestSession;
  if (!session) {
    const rawToken =
      (req.cookies?.coastal_guest_session as string | undefined) ||
      (req.headers["x-guest-session"] as string | undefined);
    if (rawToken) {
      session = db.findGuestPortalSessionByTokenHash(hashToken(rawToken));
      if (session && !session.revoked_at) {
        req.guestSession = session;
      }
    }
  }

  const { items, paymentChoice, paymentMethod, notes, companyFax, roomNumber, guestName, mobileLast4, turnstileToken, deviceId, type } = req.body || {};
  const orderType: "food" | "room_items" = type === "room_items" ? "room_items" : "food";

  // If no session from cookie/header, verify via popup fields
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

    // Room and stay verification
    const requireMobileLast4 = db.getSettingValue<boolean>("guest_portal_require_mobile_last4", false);
    const room = db.findRoomByNumber(enteredRoom);
    const isOccupied = Boolean(room && room.status === "occupied");
    const activeStay = isOccupied ? db.findActiveStayByRoomNumber(enteredRoom) : undefined;
    const stayGuests = activeStay ? db.getStayGuestsOrdered(activeStay.id) : { leadGuest: null, allGuests: [] };
    const guestsToCheck = stayGuests.allGuests.length > 0 ? stayGuests.allGuests : [DUMMY_GUEST];
    const nameMatch = matchStayGuests(enteredGuestName, guestsToCheck);

    let mobileCheckPassed: boolean | null = null;
    if (requireMobileLast4) {
      const leadMobile = stayGuests.leadGuest?.mobile || "";
      mobileCheckPassed = Boolean(activeStay && checkMobileLast4(mobileLast4, leadMobile));
    }

    const isVerified = Boolean(
      activeStay &&
      nameMatch.matched &&
      (!requireMobileLast4 || mobileCheckPassed === true)
    );

    const rawToken = crypto.randomBytes(32).toString("hex");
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
      session_id: session.id,
      device_hash: deviceHash,
      result: session.verification_status
    });

    res.cookie("coastal_guest_session", rawToken, {
      httpOnly: true,
      secure: req.secure || config.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 3600 * 1000
    });

    req.guestSession = session;
  }`;

content = content.replace(postOrdersTarget, postOrdersReplacement);

fs.writeFileSync('apps/api/src/modules/guest/guest.router.ts', content, 'utf8');
console.log('Successfully updated guest.router.ts');
