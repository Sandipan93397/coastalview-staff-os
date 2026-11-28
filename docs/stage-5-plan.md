# Stage 5 Plan: Guest Portal & Manager Approval

## 1. Goal
Build the mobile-first Guest Portal and Manager Approval workflow. Guests scanning the unique QR code in their room (101–108 or 201–208) access the hotel portal without installing an app or relying on unsafe IP-based identification. Guests can view their stay details, order food & beverages, choose payment method (Room Bill with Manager Approval vs. Online Razorpay TEST Mode), track preparation and delivery progress in real-time, and submit instant service requests (extra towels, mineral water, cleaning, luggage assistance).

---

## 2. Architecture & Design Principles

### A. Room QR Token & Security Contract
- **No IP-Based Identification:** Strict adherence to Non-Negotiable #7.
- **Room Stay Token:** Each active stay generates a cryptographically signed or random URL stay token (e.g., `POST /api/v1/guest/verify-room` or direct QR link `/guest?token=stk_...`).
- **Fuzzy Name / Phone Check:** On first access, the guest enters their last name or last 4 digits of phone number to verify identity before granting access to room folio or ordering.
- **Session Cookie:** Sets an HttpOnly, secure `coastal_guest_session` tied exclusively to the active stay and room.

### B. Payment Choice & Manager Approval Triage
- **Option 1: Charge to Room Bill:**
  - Posts order to stay folio upon Manager / Receptionist one-click approval.
  - Prevents guest fraud or runaway room charges.
  - Auto-approved if under property credit limit (e.g. ₹1,000) or flagged for review.
- **Option 2: Pay Online via Razorpay (TEST Mode):**
  - Instant order confirmation upon successful payment.
  - Server-side HMAC-SHA256 signature verification (`razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`).

### C. Live Order Progress Tracker
- Guest sees interactive visual stage progression:
  1. `Order Placed` (sent to staff)
  2. `Accepted by Kitchen` (Cook started cooking)
  3. `Preparing` (In kitchen)
  4. `Out for Delivery` (Waiter dispatched)
  5. `Delivered & Enjoy` (Order complete)
- Updates live via SSE stream without page refresh.

### D. Digital Service Requests
- One-tap buttons for:
  - 💧 Extra Mineral Water Bottles (500ml / 1L)
  - 🧹 Request Room Cleaning
  - 🛏️ Extra Pillows / Towels / Toiletries
  - 🚪 Luggage / Checkout Bell Assistance
- Instantly triggers an operational alarm on staff stations via Stage 4 Alarm Engine.

---

## 3. Database & Data Model

### `guest_portal_tokens`
- `id`: `gpt_...`
- `stay_id`: string
- `room_number`: string
- `token`: string (unique)
- `expires_at`: ISO timestamp
- `created_at`: ISO timestamp

### `portal_service_requests`
- `id`: `psr_...`
- `stay_id`: string
- `room_number`: string
- `request_type`: `"water" | "cleaning" | "linen" | "luggage" | "other"`
- `notes`: string | null
- `status`: `"pending" | "acknowledged" | "completed"`
- `created_at`: ISO timestamp

---

## 4. API Endpoints

1. `POST /api/v1/guest/access`: Verify QR token or Room + Name check; returns session and stay info.
2. `GET /api/v1/guest/stay`: Returns current room details, guest name, stay dates, and active orders.
3. `GET /api/v1/guest/menu`: Returns active F&B menu with categories, veg/non-veg tags, and descriptions.
4. `POST /api/v1/guest/orders`: Place food order from portal.
5. `POST /api/v1/guest/razorpay/create-order`: Generates Razorpay Test Order ID.
6. `POST /api/v1/guest/razorpay/verify-payment`: Verifies payment signature and completes order.
7. `POST /api/v1/guest/service-request`: Trigger service call (water, cleaning, assistance).
8. `GET /api/v1/guest/orders/track/:id`: Live tracking status of guest's order.
9. `PATCH /api/v1/orders/:id/approve`: Manager/Reception approval for room charge orders.

---

## 5. Web Frontend Deliverables

1. **Guest Portal Page (`/guest`):**
   - Clean, elegant mobile UI adhering to Coastal View warm beige `#f3ece0` and navy `#14307a`.
   - Welcomes guest by name (*"Welcome to Room 108, Madhav"*).
   - F&B Menu with search, category tabs, cart drawer, and dietary chips.
   - Payment modal: "Add to Room Bill" vs "Pay via UPI / Card (Razorpay)".
   - Real-time Order Tracker with animated status dots.
   - One-tap Service Request buttons.
2. **Manager Approval Card on Staff Dashboard:**
   - Shows pending guest room-charge orders awaiting approval.
   - One-click "Approve & Send to Kitchen" or "Decline".

---

## 6. Verification & Automated Tests

1. **Token Access & Verification:** Valid room stay token authenticates; expired or wrong token rejected with 401.
2. **Order Placement & Alarm Dispatch:** Guest placing an order triggers both order creation and a Stage 4 staff alarm.
3. **Manager Approval Flow:** Room bill order enters pending status; manager approval transitions to `placed` and sends to KDS.
4. **Razorpay Test Signature Verification:** Valid HMAC signature verifies; tampered signature rejected with 400.
5. **Service Request Alarm:** Guest water or cleaning request generates active alarm for housekeeping.

---

## 7. User Action Required
Please review this Stage 5 plan and reply with **"go"** to proceed with execution.
