import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { broadcastAlarmEvent } from "../alarms/alarms.router.js";
import {
  GuestAccessPayload,
  GuestStayInfoDTO,
  GuestServiceRequestPayload,
  CreateOrderPayload,
  RazorpayOrderDTO,
  RazorpayVerifyPayload
} from "@coastal-view/shared";

export const guestRouter = Router();

// Guest request augmentation
export interface GuestRequest extends Request {
  guestStay?: {
    stayId: string;
    roomNumber: string;
    guestName: string;
  };
}

// Guest authentication middleware (using HttpOnly cookie or x-guest-token header)
export function requireGuestAuth(req: GuestRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.coastal_guest_session || (req.headers["x-guest-token"] as string);

  if (!token) {
    return res.status(401).json({ error: "Guest authentication required. Please scan your room QR code." });
  }

  // Verify token in DB
  const portalToken = db.findGuestPortalToken(token);
  if (portalToken) {
    req.guestStay = {
      stayId: portalToken.stay_id,
      roomNumber: portalToken.room_number,
      guestName: portalToken.guest_name
    };
    return next();
  }

  // Token might be encoded session payload
  try {
    const raw = Buffer.from(token, "base64").toString("utf-8");
    const parsed = JSON.parse(raw);
    if (parsed.stayId && parsed.roomNumber) {
      req.guestStay = parsed;
      return next();
    }
  } catch {
    // invalid
  }

  return res.status(401).json({ error: "Invalid or expired guest session. Please scan your room QR code." });
}

// 1. Guest Access / Verification Endpoint
guestRouter.post("/access", (req: Request, res: Response) => {
  const { token, roomNumber, verificationKey }: GuestAccessPayload = req.body;

  // Direct QR token access
  if (token) {
    const portalToken = db.findGuestPortalToken(token);
    if (portalToken) {
      const sessionPayload = Buffer.from(
        JSON.stringify({
          stayId: portalToken.stay_id,
          roomNumber: portalToken.room_number,
          guestName: portalToken.guest_name
        })
      ).toString("base64");

      res.cookie("coastal_guest_session", portalToken.token, {
        httpOnly: true,
        secure: false, // development localhost
        sameSite: "lax",
        maxAge: 7 * 24 * 3600 * 1000
      });

      return res.json({
        success: true,
        token: portalToken.token,
        stay: {
          stayId: portalToken.stay_id,
          roomNumber: portalToken.room_number,
          guestName: portalToken.guest_name
        }
      });
    }
  }

  // Manual Room Number + Fuzzy Last Name or Phone check
  if (roomNumber && verificationKey) {
    const activeStay = db.findActiveStayByRoomNumber(roomNumber);
    if (!activeStay) {
      return res.status(404).json({ error: "No active check-in found for this room number." });
    }

    const existingToken = db.findGuestPortalTokenByRoom(roomNumber);
    let guestName = existingToken?.guest_name || "Guest";
    let guestMobile = existingToken?.mobile || "";

    if (!existingToken) {
      const occupant = db.data.stayOccupants.find(o => o.stay_id === activeStay.id);
      if (occupant) {
        const guest = db.findGuestById(occupant.guest_id);
        if (guest) {
          guestName = guest.full_name;
          guestMobile = guest.mobile;
        }
      }
    }

    const vKeyLower = verificationKey.trim().toLowerCase();
    const nameMatch = guestName.toLowerCase().includes(vKeyLower);
    const mobileMatch = guestMobile.endsWith(vKeyLower) || guestMobile.includes(vKeyLower);

    if (!nameMatch && !mobileMatch) {
      return res.status(401).json({
        error: "Verification failed. Please enter the primary guest's last name or last 4 digits of mobile."
      });
    }

    // Create or retrieve portal token
    const portalToken = db.createGuestPortalToken(activeStay.id, roomNumber, guestName, guestMobile);

    res.cookie("coastal_guest_session", portalToken.token, {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      maxAge: 7 * 24 * 3600 * 1000
    });

    return res.json({
      success: true,
      token: portalToken.token,
      stay: {
        stayId: activeStay.id,
        roomNumber: activeStay.room_number,
        guestName
      }
    });
  }

  return res.status(400).json({ error: "Please provide your room QR token or Room Number with verification details." });
});

// 2. Stay Details for Authenticated Guest
guestRouter.get("/stay", requireGuestAuth, (req: GuestRequest, res: Response) => {
  const { stayId, roomNumber, guestName } = req.guestStay!;

  const room = db.findRoomByNumber(roomNumber);
  const roomType = room ? db.findRoomTypeById(room.room_type_id) : null;
  const stay = db.data.stays.find(s => s.id === stayId);
  const folioCharges = db.data.folioCharges.filter(fc => fc.stay_id === stayId);
  const totalFolioPaise = folioCharges.reduce((sum, fc) => sum + fc.total_paise, 0);

  const stayInfo: GuestStayInfoDTO = {
    stayId,
    roomNumber,
    roomTypeName: roomType?.name || "Deluxe Room",
    guestName,
    checkInDate: stay?.check_in_date || "Today",
    checkOutDate: stay?.check_out_date || "Tomorrow",
    folioChargesPaise: totalFolioPaise
  };

  res.json({ stay: stayInfo });
});

// 3. F&B Menu Catalog for Guest
guestRouter.get("/menu", (req: Request, res: Response) => {
  const items = db.getMenuItems().filter(i => !i.is_sold_out);
  const categories = db.getMenuCategories();
  const catMap = new Map(categories.map(c => [c.id, c.name]));

  const result = items.map(m => ({
    id: m.id,
    categoryId: m.category_id,
    categoryName: catMap.get(m.category_id) || "Other",
    name: m.name,
    pricePaise: m.price_paise,
    taxPercent: m.tax_percent,
    isVeg: m.is_veg,
    isSoldOut: m.is_sold_out,
    prepTimeMinutes: m.prep_time_minutes
  }));

  res.json({ categories, items: result });
});

// 4. Guest Food & Beverage Ordering
guestRouter.post("/orders", requireGuestAuth, (req: GuestRequest, res: Response) => {
  const { stayId, roomNumber, guestName } = req.guestStay!;
  const payload: CreateOrderPayload = req.body;

  // Enforce room target type and room number from verified guest session
  payload.targetType = "room";
  payload.roomNumber = roomNumber;

  if (!payload.items || payload.items.length === 0) {
    return res.status(400).json({ error: "Order must contain at least one item." });
  }

  try {
    const { order, items } = db.createOrder(payload, undefined, "guest_portal");

    // Operational Alarms based on payment method:
    if (order.status === "pending_approval") {
      // Alarm for Reception & Manager: Room Bill Order Requires Approval
      const alarm = db.createAlarm({
        title: `Room ${roomNumber} Food Order (Awaiting Approval)`,
        description: `Guest ${guestName} ordered ${items.length} items (Total: ₹${(order.total_paise / 100).toFixed(2)}) charged to Room Bill.`,
        category: "order",
        urgency: "high",
        targetRoles: ["reception", "manager"],
        roomNumber
      });
      broadcastAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: alarm.id,
          title: alarm.title,
          description: alarm.description,
          category: alarm.category,
          urgency: alarm.urgency,
          targetRoles: alarm.target_roles,
          roomNumber,
          status: alarm.status,
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        message: `Order ${order.order_number} awaiting approval`
      });
    } else {
      // Direct order sent to Kitchen and Waiter
      const alarm = db.createAlarm({
        title: `Room ${roomNumber} Food Order`,
        description: `Guest ordered ${items.length} items. Total: ₹${(order.total_paise / 100).toFixed(2)}`,
        category: "order",
        urgency: "medium",
        targetRoles: ["cook", "waiter"],
        roomNumber
      });
      broadcastAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: alarm.id,
          title: alarm.title,
          description: alarm.description,
          category: alarm.category,
          urgency: alarm.urgency,
          targetRoles: alarm.target_roles,
          roomNumber,
          status: alarm.status,
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        message: `New food order from Room ${roomNumber}`
      });
    }

    res.status(201).json({
      success: true,
      order: {
        id: order.id,
        orderNumber: order.order_number,
        status: order.status,
        approvalStatus: order.approval_status,
        totalPaise: order.total_paise,
        roomNumber: order.room_number
      },
      items
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 5. Razorpay TEST Mode - Create Order
guestRouter.post("/razorpay/create-order", requireGuestAuth, (req: GuestRequest, res: Response) => {
  const { amountPaise } = req.body;

  if (!amountPaise || amountPaise <= 0) {
    return res.status(400).json({ error: "Invalid order amount." });
  }

  // Simulated Razorpay Order ID for TEST mode
  const razorpayOrderId = "order_test_" + crypto.randomUUID().substring(0, 14);

  const rzpOrder: RazorpayOrderDTO = {
    id: razorpayOrderId,
    amountPaise,
    currency: "INR",
    receipt: "rcpt_" + Math.random().toString(36).substring(2, 9),
    status: "created",
    keyId: "rzp_test_coastalview123"
  };

  res.json({ success: true, order: rzpOrder });
});

// 6. Razorpay TEST Mode - Verify Signature & Confirm Order
guestRouter.post("/razorpay/verify-payment", requireGuestAuth, (req: GuestRequest, res: Response) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature, orderId }: RazorpayVerifyPayload = req.body;

  if (!razorpayOrderId || !razorpayPaymentId) {
    return res.status(400).json({ error: "Missing Razorpay payment identifiers." });
  }

  // Verify HMAC signature in test mode (or allow test simulated signature)
  const testSecret = "rzp_test_secret_12345";
  const expectedSignature = crypto
    .createHmac("sha256", testSecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  // Allow either exact HMAC or "test_mock_signature"
  const isValid = razorpaySignature === expectedSignature || razorpaySignature === "test_mock_signature";

  if (!isValid) {
    return res.status(400).json({ error: "Payment verification failed: invalid HMAC signature." });
  }

  // Update order status if orderId provided
  if (orderId) {
    const order = db.data.orders.find(o => o.id === orderId);
    if (order) {
      order.status = "placed";
      order.approval_status = "approved";
      order.payment_status = "paid_upi";
      order.razorpay_order_id = razorpayOrderId;
      order.razorpay_payment_id = razorpayPaymentId;
      order.updated_at = new Date().toISOString();
      db.save();

      // Trigger kitchen KDS alarm
      const alarm = db.createAlarm({
        title: `Room ${order.room_number} Paid Food Order`,
        description: `Paid via Online UPI. Order ${order.order_number}`,
        category: "order",
        urgency: "medium",
        targetRoles: ["cook", "waiter"],
        roomNumber: order.room_number || undefined
      });
      broadcastAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: alarm.id,
          title: alarm.title,
          description: alarm.description,
          category: alarm.category,
          urgency: alarm.urgency,
          targetRoles: alarm.target_roles,
          roomNumber: order.room_number || undefined,
          status: alarm.status,
          escalationLevel: alarm.escalation_level,
          createdAt: alarm.created_at
        },
        message: `Order ${order.order_number} confirmed & paid`
      });
    }
  }

  res.json({ success: true, verified: true, paymentId: razorpayPaymentId });
});

// 7. Digital Service Requests (Water, Cleaning, Linen, Assistance)
guestRouter.post("/service-request", requireGuestAuth, (req: GuestRequest, res: Response) => {
  const { stayId, roomNumber, guestName } = req.guestStay!;
  const { requestType, notes }: GuestServiceRequestPayload = req.body;

  if (!requestType) {
    return res.status(400).json({ error: "Request type is required." });
  }

  const reqRecord = db.createServiceRequest(stayId, roomNumber, requestType, notes);

  // Friendly titles for operational alarms
  const typeLabels: Record<string, string> = {
    water: "💧 Extra Mineral Water Request",
    cleaning: "🧹 Room Cleaning Requested",
    linen: "🛏️ Fresh Towels & Linen Request",
    luggage: "🚪 Bell Desk / Luggage Assistance",
    other: "🛎️ Guest Assistance Call"
  };

  const targetRole = ["water", "cleaning", "linen"].includes(requestType) ? "housekeeping" : "reception";

  const alarm = db.createAlarm({
    title: `Room ${roomNumber} · ${typeLabels[requestType] || "Service Call"}`,
    description: `Guest ${guestName}: ${notes || "Assistance requested from Room " + roomNumber}`,
    category: requestType === "cleaning" || requestType === "linen" || requestType === "water" ? "housekeeping" : "front_desk",
    urgency: requestType === "water" || requestType === "cleaning" ? "medium" : "high",
    targetRoles: [targetRole],
    roomNumber
  });

  broadcastAlarmEvent({
    type: "alarm_created",
    alarm: {
      id: alarm.id,
      title: alarm.title,
      description: alarm.description,
      category: alarm.category,
      urgency: alarm.urgency,
      targetRoles: alarm.target_roles,
      roomNumber,
      status: alarm.status,
      escalationLevel: alarm.escalation_level,
      createdAt: alarm.created_at
    },
    message: `Service request from Room ${roomNumber}`
  });

  res.status(201).json({
    success: true,
    request: reqRecord,
    message: "Your request has been dispatched to hotel staff. An attendant is on the way!"
  });
});

// 8. Order Tracking for Guest
guestRouter.get("/orders/track/:id", requireGuestAuth, (req: GuestRequest, res: Response) => {
  const orderId = req.params.id;
  const order = db.data.orders.find(o => o.id === orderId);

  if (!order) {
    return res.status(404).json({ error: "Order not found." });
  }

  const items = db.getOrderItems(order.id).map(oi => ({
    name: oi.item_name,
    quantity: oi.quantity,
    totalPaise: oi.total_paise
  }));

  res.json({
    order: {
      id: order.id,
      orderNumber: order.order_number,
      roomNumber: order.room_number,
      status: order.status,
      approvalStatus: order.approval_status,
      totalPaise: order.total_paise,
      paymentStatus: order.payment_status,
      items,
      createdAt: order.created_at,
      updatedAt: order.updated_at
    }
  });
});
