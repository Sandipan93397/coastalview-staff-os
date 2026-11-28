# Stage 8 Plan (Revised): Connecting the Existing Hotel Website to Coastal View OS

## Step 1: Inspection Report (`external/mandarmoniproject`) — Read-Only Findings

An inspection of `C:\mandarmaniproject` was conducted in strictly read-only mode. No files were modified.

### 1. Tech Stack
- **Runtime & Framework:** Node.js (>=22.0.0), Express 5 (`express@^5.3.0`).
- **Frontend:** Server-served static HTML5/CSS3/Vanilla JS (`index.html`, `rooms-and-rates.html`, `menu.html`, `gallery.html`, etc.).
- **Data Persistence:** Local JSON file-based database (`data/db.json` with synchronous atomic file write wrappers `readDB()` / `writeDB()`), alongside an SQLite database `data/admin_staff.sqlite` for admin credentials.
- **Concurrency Control:** In-process custom promise mutex (`bookingMutex.acquire(...)`).
- **Communication & Assets:** `nodemailer` for email dispatch, `pdfkit` for sequential invoice generation, `argon2` / `bcryptjs` for password hashing, `sharp` for image compression.

### 2. How the Booking Form Works
- The guest submits dates and room selection via the web booking interface.
- Frontend submits `POST /api/bookings` with payload:
  - `roomId`, `checkIn`, `checkOut`, `adults`, `children`, `roomsCount`, `guestName`, `guestPhone`, `guestEmail`, add-ons (`breakfast`, `needCar`, `candlelightDinner`).
- The backend acquires `bookingMutex`, validates check-in/out dates, verifies closed dates (`checkStayClosure`), checks capacity, checks quantity availability against `db.bookings`, recalculates prices authoritatively (ignoring client totals), generates sequential `bookingId` (`CV-YYYY-XXXXXX`), sets status to `'Pending Advance'`, writes to `data/db.json`, generates a PDF invoice, and attempts to send an email via SMTP.

### 3. Where Booking Data Goes Today
- **Database:** Appended to the `bookings` array in `C:\mandarmaniproject\data\db.json`.
- **Invoices:** Saved as PDF to `C:\mandarmaniproject\data\invoices/`.
- **Email:** Dispatched via SMTP to guest and hotel management.
- **WhatsApp / Google Sheets / External PMS:** Not integrated. No external API forwarding exists today.

### 4. Online Payment Integration
- **Status:** **Takes NO online payment today.**
- **Details:** The booking form creates reservations with status `'Pending Advance'`. Payments are handled manually by hotel staff via admin portal `POST /api/bookings/:bookingId/payments` (recording payment type `advance` or `balance`, and mode `cash`, `upi`, `card`). No payment gateway SDK (Razorpay, Stripe, Paytm, Cashfree, or PhonePe) is integrated.

### 5. Room Types & Prices on the Website Today
- `cosy-deluxe-room`: Cosy Deluxe Room — ₹1,800/night (Capacity: 2 adults, 1 child)
- `pool-haven-room`: The Pool Haven Room — ₹2,200/night (Capacity: 2 adults, 1 child)
- `ocean-whisper-room`: The Ocean Whisper Room — ₹2,500/night (Capacity: 2 adults, 1 child)
- `palm-grove-family-suite`: The Palm Grove Family Suite — ₹2,700/night (Capacity: 4 adults, 2 children)

*Note on Inventory Alignment:* Coastal View OS has the authentic physical inventory of exactly **16 rooms across 2 floors** (Floor 1: Rooms 101–108 Deluxe Room @ ₹2,500/night; Floor 2: Rooms 201–208 Executive Suite @ ₹3,000/night). Connecting the website will allow mapping the website's room selections dynamically to our live physical room inventory and CA GST tax table without hard-coding.

### 6. Secrets & Key Security Advisory
- `.env` in `C:\mandarmaniproject` contains environment keys including `SESSION_SECRET`, `SETTINGS_ENCRYPTION_KEY`, `SMTP_PASS`, and Cloudflare `TURNSTILE_SECRET_KEY`.
- **Zero Exposure Guarantee:** In accordance with instructions, **no secrets or keys have been printed or logged**.
- **Rotation Recommendation:** If this repository was ever shared, cloned across developer machines, or stored in unencrypted form, the `SESSION_SECRET`, `SETTINGS_ENCRYPTION_KEY`, and `SMTP_PASS` **should be rotated** before production go-live.

---

## Step 2: Connection Architecture (The Safest, Simplest Method)

We will provide a dedicated integration layer on Coastal View OS (`apps/api/src/modules/integrations/website.router.ts`) tailored specifically to fit `mandarmaniproject`:

```mermaid
sequenceDiagram
    autonumber
    actor Guest as Website Guest
    participant Web as Existing Website (mandarmaniproject)
    participant OS as Coastal View OS API
    participant DB as PMS DB (16 Rooms / Concurrency Guard)
    actor Staff as Reception Dashboard

    Guest->>Web: Opens Booking Form (Selects Dates)
    Web->>OS: GET /api/v1/integrations/website/availability (checkIn, checkOut)
    OS->>DB: Query 16 Rooms & Tax Rates
    DB-->>OS: Live Availability & GST Calculation
    OS-->>Web: Dynamic Room Types, Available Counts & Prices
    Web-->>Guest: Displays Available Rooms & Accurate Prices

    Guest->>Web: Submits Booking (Name, Mobile, Dates, Room)
    Web->>OS: POST /api/v1/integrations/website/bookings (HMAC + Timestamp + Idempotency)
    OS->>OS: Verify Signature (Secret), Timestamp (<300s), Idempotency Key
    OS->>DB: Atomic Reservation via Exclusion Guard (Same as Reception)
    alt Room Available
        DB-->>OS: Room Allocated (e.g. Room 104)
        OS-->>Web: 201 Created (BK-YYYYMMDD-XXXX, Status: Pending Confirmation)
        OS->>Staff: Emit Notification & Show on Reception "Reservations" with [Website] Badge
        Web-->>Guest: Shows Booking Reference & Confirmation Voucher
    else Race Condition (Reception booked last room at same instant)
        DB-->>OS: Exclusion Rejection (Conflict)
        OS-->>Web: 409 Conflict ("Room not available, alternate rooms suggested")
        Web-->>Guest: Friendly prompt with alternate dates/rooms
    end
```

### A. Availability & Quote Endpoint
- `GET /api/v1/integrations/website/availability?checkIn&checkOut&guests`
- **Read-only, rate-limited** (e.g. max 60 req/min per IP).
- Returns room types, what is free from our 16 physical rooms, and the exact price with GST from our `tax_rates` table.
- **Zero hard-coding:** Room count, room names, and base rates are dynamically queried from `db.getRoomTypes()` and `db.getRooms()`.

### B. Booking Intake Endpoint
- `POST /api/v1/integrations/website/bookings`
- **Server-to-server authenticated:**
  - Header `X-Api-Key`: Stored securely as a hash on our backend.
  - Header `X-Timestamp`: Unix epoch in seconds. Requests with timestamp drift > 300 seconds are rejected (prevents replay attacks).
  - Header `X-Signature`: HMAC-SHA256 signature calculated over `${timestamp}.${rawBody}` using a pre-shared webhook secret.
  - Header `X-Idempotency-Key`: Unique UUID generated by the website. If double-submitted, our backend returns the already created booking record without duplicating.
- **Single Source of Truth:** Creates the reservation through the **SAME** reservation booking service used by the Reception PMS.
- **Exclusion Constraint Concurrency:** The atomic reservation exclusion check decides. If a website booking and a front-desk walk-in attempt to grab the last room at the exact same millisecond, exactly one wins.
- **Response:** Returns `bookingReference` (`BK-YYYYMMDD-XXXX`), allocated room type/number, breakdown, and status (`pending_confirmation`).

### C. Payments
- Since the website takes no online payment, bookings are recorded as `pending_confirmation` with `advancePaidPaise = 0`.
- If an online payment is enabled later, our endpoint accepts an external payment record (`gatewayReference`, `amount`, `paymentMode`) **only from a signed, verified server callback**, never directly from the browser.

### D. Fallback Mechanism (Website Requests Inbox)
- In the event that the website cannot reach Coastal View OS via API (e.g. network partition), our system provides:
  1. A **Website Requests Inbox** in the PMS Reception UI where staff can review, confirm, and assign rooms from incoming webhook retries or CSV/email intake.
  2. The website stores unacknowledged bookings in an offline outbox queue to retry forwarding automatically.

---

## Step 3: Our Side (Coastal View OS Enhancements)

1. **Dashboard Integration (`apps/web/src/pages/DashboardPage.tsx`):**
   - Bookings originating from the website appear on the Reception Dashboard under **Reservations (Pending Check-in)** with a prominent blue **`[Website]`** badge.
   - Triggers a standard/normal-priority notification in the notification bell and alarm stream.
2. **Booking Confirmation Voucher:**
   - Generated using the official Coastal View branding (*"Hotel Coastal View Manage by Ani's"*, Mandarmani address, GSTIN `19BDJPD6308M1Z9`, circular logo).
   - Printable PDF voucher download + WhatsApp sharing link.
3. **Manager Governance:**
   - Cancellations and modifications remain restricted to Manager/Owner roles.
4. **Security Hardening:**
   - API keys stored hashed (`argon2` / `sha256`).
   - Supports key rotation via settings.
   - CORS locked strictly to the website domain.
   - Rate limiting on every endpoint.
   - Full audit logging for every integration request (`logAudit`).
   - Guest identity is never determined by IP address.

---

## Step 4: The Website Side Documentation & Safe Code Application

1. **Documentation (`docs/website-integration.md`):**
   - Documents the exact API schema, sample requests, sample responses, and HMAC calculation code snippet in Node.js.
2. **Safe Code Application Protocol:**
   - In accordance with the prompt's instructions: **The existing website in `C:\mandarmaniproject` will NOT be touched directly.**
   - All website integration scripts will be prepared and tested in an isolated copy or git branch, and applied only after your explicit review and approval.

---

## Automated Verification & Vitest Test Suite

We will create `apps/api/test/stage8-website-integration.test.ts` covering:
1. **Dynamic Availability Query:** Correct available room counts and CA GST slab calculations with overlapping dates.
2. **Concurrency Exclusion Test:** Simultaneous website booking and reception booking for the last available room — exactly one wins (200), the other is rejected (409).
3. **Idempotency Test:** Identical request with same `X-Idempotency-Key` submitted twice results in exactly 1 booking.
4. **Replay & Tamper Rejection Test:** Stale timestamp (>300s) or invalid HMAC signature returns 401/403.
5. **Payment Recording Test:** External payment callback recorded once and linked to reservation.
6. **Dashboard Visibility Test:** Reservation appears with `source = 'website'` and triggers reception notification.

---

## Next Step
Please review this plan. Upon your reply with **`go`**, we will create `docs/website-integration.md` and implement the integration endpoints, dashboard badges, and automated test suite.
