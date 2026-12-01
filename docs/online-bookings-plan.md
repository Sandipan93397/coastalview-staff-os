# Coastal View OS — Online Bookings Architecture & Implementation Plan

> **Feature Scope:** Dedicated "Online Bookings" Module for coastal-view PMS  
> **Status:** Drafted for Approval — Awaiting User "GO"  
> **Author:** Antigravity Agent  
> **Target Date:** November 2026  

---

## 1. Executive Summary & Purpose

Online booking requests—originating from the hotel website (`mandarmaniproject`) via signed integration webhooks or manually entered by front-desk staff—live in their **own dedicated section** of Coastal View OS. They are strictly decoupled from walk-in check-in and the guest food/service portal.

**Fundamental Invariant:**  
> **Nothing becomes a confirmed room booking until hotel staff review and accept it.**  
> All room allocation decisions go through the **exact same booking engine** that governs front desk reservations. The PostgreSQL exclusion constraint (or in-memory interval collision detector `isRoomAvailableForStay`) serves as the uncompromising final guard, ensuring that a website booking request and a reception walk-in can **never double-book the same room**.

---

## 2. Architecture Overview & Lifecycle Flow

```mermaid
flowchart TD
    subgraph Intake["1. Request Intake"]
        Web[Website Integration Endpoint] -->|HMAC Signed + Idempotent| IntakeHandler[Intake Service]
        Manual[Manual Staff Entry] --> IntakeHandler
        IntakeHandler -->|status: new| ReqDB[(online_booking_requests)]
        IntakeHandler -->|Normal Notification| RecNotif[Reception Bell + Toast]
        IntakeHandler -->|Timer Started| AlarmSLA[Alarm Engine: 15m SLA]
    end

    subgraph InboxReview["2. Inbox & Review"]
        ReqDB --> Inbox[Online Bookings Inbox Screen]
        Inbox -->|Click Review| ReviewScreen[3-Panel Review & Accept Screen]
        ReviewScreen -->|Check Grid Availability| RoomGrid[Floor-Grouped Room Grid]
        ReviewScreen -->|Decision: Reject| Rejected[Status: rejected + Reason + Refund Flag]
        ReviewScreen -->|Decision: Accept| ConcurrencyGuard{Atomic Room Check & Exclusion Guard}
    end

    subgraph AcceptHold["3. Room Assignment & Reservation"]
        ConcurrencyGuard -->|Win| ResHold[Status: accepted -> id_pending]
        ConcurrencyGuard -->|Conflict: 409| ConflictUI["Already handled / Room taken"]
        ResHold --> CreateRes[Create Held/Confirmed Reservation in DB]
        ResHold --> SendVoucher[Send Confirmation Voucher: Email + WhatsApp]
        ResHold --> GenToken[Generate Secure Pre-Arrival Token]
    end

    subgraph IDFlow["4. Guest ID Verification"]
        GenToken --> PreArrivalLink["Pre-Arrival Link: /pre-arrival/:token"]
        PreArrivalLink --> CameraOCR[Camera Capture + Auto-crop + Pluggable OCR]
        CameraOCR --> Vault[Private ID Vault Storage: Encrypted]
        Vault --> StaffPanel[Staff ID Verification Panel]
        StaffPanel -->|Staff Confirms IDs| Ready[Status: ready_for_arrival]
        StaffPanel -->|Exceptions Documented| Ready
    end

    subgraph CheckinExec["5. Ready for Arrival & Check-In"]
        Ready --> ArrivalsToday["Arrivals Today / Pending Check-Ins"]
        ArrivalsToday -->|Click Check-In This Booking| CheckinScreen[Existing Check-In Page Pre-filled]
        CheckinScreen --> CompleteStay[Complete Check-In -> Stay Active]
        CompleteStay --> Closed[Status: checked_in]
    end
```

---

## 3. Navigation, Access Control & Alarm Escalation

### 3.1 Navigation & Front-End Elements
1. **Sidebar Item & Dashboard Tile:**
   - **Label:** `Online Bookings`
   - **Route:** `/online-bookings`
   - **Badge Indicator:** Live counter showing the count of requests currently in `new` status.
   - **Access Visibility:** Strictly restricted to `owner`, `manager`, and `reception`. Hidden in UI for `waiter`, `cook`, and `housekeeping`.
2. **Server-Side RBAC Enforcement:**
   - Permission code: `PermissionCode.ONLINE_BOOKINGS_VIEW = "online_bookings:view"`
   - Permission code: `PermissionCode.ONLINE_BOOKINGS_MANAGE = "online_bookings:manage"`
   - Assigned to: `owner`, `manager`, `reception`.
   - Any API request from roles `waiter`, `cook`, or `housekeeping` receives a strict `403 Forbidden`.

### 3.2 Notification & Alarm SLA Engine
1. **New Request Arrival:**
   - When a booking arrives with status `new`, an instant notification is emitted via SSE (`alarmsRouter.broadcastAlarmEvent`) targeting `["reception", "manager", "owner"]`.
   - Desktop and tablet reception interfaces update the bell icon badge count immediately.
2. **SLA Timeout & Alarm Escalation:**
   - **Default SLA:** 15 minutes (configurable via `system_settings: online_booking_sla_minutes`).
   - If a request remains in `new` after 15 minutes, the Alarm Engine automatically creates an active alarm:
     - **Title:** `Online Booking SLA Breached: BK-YYYYMMDD-XXXX`
     - **Urgency:** `high` (flashes amber, then red upon manager escalation).
     - **Initial Target:** `reception`.
     - **Escalation (e.g. at 30 minutes):** Escalates to `manager` and `owner`.
     - Clicking the alarm notification navigates directly to `/online-bookings/review/:id`.
3. **Auto-Expiry Engine:**
   - If an unaccepted request reaches 24 hours (configurable via `online_booking_expiry_hours`), a background cron/worker marks it `expired`.
   - Guest receives automated cancellation/expiry notification with reason: *"Request expired due to lack of confirmation within 24 hours"*.

---

## 4. State Machine & Status History

### 4.1 Server-Enforced States
Every online booking request progresses through a deterministic finite state machine:

```
new ──> under_review ──> accepted ──> id_pending ──> ready_for_arrival ──> checked_in
 │            │              │
 ├──> rejected ├──> rejected  ├──> cancelled
 └──> expired  └──> expired   └──> no_show
```

| Status | Meaning | Permitted Next States | Triggered By |
|---|---|---|---|
| `new` | Intake recorded, pending staff inspection | `under_review`, `rejected`, `expired` | Website webhook or manual form |
| `under_review` | Staff opened the review screen (locked for review) | `accepted`, `rejected`, `new` (if released) | Staff clicks "Review" |
| `accepted` | Room assigned, reservation created, voucher sent | `id_pending`, `ready_for_arrival`, `cancelled` | Staff clicks "Accept" |
| `id_pending` | Waiting for guest or staff to upload and verify IDs | `ready_for_arrival`, `cancelled`, `no_show` | Automatic on Accept if IDs missing |
| `ready_for_arrival` | Room assigned & IDs verified (or documented exception) | `checked_in`, `cancelled`, `no_show` | Staff marks verified or bypass exception |
| `checked_in` | Guest has arrived and checked into room | *Terminal state* (active stay in PMS) | Check-in service completion only |
| `rejected` | Request declined with mandatory reason | *Terminal state* | Staff action (notifies guest, refund flagged) |
| `expired` | SLA timeout without staff acceptance (24h) | *Terminal state* | Background scheduler |
| `cancelled` | Cancelled by guest or staff prior to check-in | *Terminal state* | Guest / Staff action under cancellation policy |
| `no_show` | Guest did not arrive on arrival date | *Terminal state* | Staff end-of-day audit |

### 4.2 Append-Only Status History (`booking_status_history`)
Every single status change is recorded with an immutable record:
- `id`: Unique UUID
- `booking_request_id`: FK to `online_booking_requests`
- `from_status`: Previous state
- `to_status`: New state
- `changed_by_user_id`: Staff ID or `system`
- `reason`: Required for `rejected`, `cancelled`, and exceptions
- `created_at`: IST timestamp

---

## 5. Screen Specifications

### 5.1 Inbox Screen (`/online-bookings`)
- **Tabs:**
  1. **New** (with red/amber badge count)
  2. **Under review**
  3. **Accepted**
  4. **ID pending**
  5. **Ready for arrival**
  6. **Closed** (Holds `checked_in`, `rejected`, `expired`, `cancelled`, `no_show`)
- **Table Columns:**
  - **Reference:** `BK-YYYYMMDD-XXXX` (clickable to details)
  - **Guest Name & Pax:** Lead guest name, mobile, adults/children
  - **Dates & Nights:** Check-in, check-out, duration (e.g., `24 Dec – 26 Dec (2N)`)
  - **Room Type:** Requested room category (e.g., *Deluxe Room*)
  - **Amount & Payment:** Total quoted ₹ (with GST), advance paid, status (*Paid online*, *Pay at hotel*, *Partial*)
  - **Source:** Badge for *Website*, *Phone*, *Manual*
  - **Time Waiting & SLA Timer:** 
    - `< 10 min`: Green (`Normal`)
    - `10 – 15 min`: Amber (`Nearing SLA`)
    - `> 15 min`: Flashing Red (`SLA Breached`)
  - **Status Badge:** Visual badge matching system palette
  - **Actions:** Quick "Review" button
- **Filters & Search:** Real-time search by Reference, Guest Name, Mobile, and Date Range.

### 5.2 Review & Accept Screen (`/online-bookings/review/:id`)
Organized into three dedicated, synchronized panels:

```
┌─────────────────────────┬───────────────────────────────┬───────────────────────────┐
│ Panel A: Request Info   │ Panel B: Live Room Grid       │ Panel C: Staff Decision   │
│ - Guest Contact & Pax   │ - Floor 1 (101-108) Grid      │ - Action Buttons:         │
│ - Dates & Nights        │ - Floor 2 (201-208) Grid      │   [Accept & Allocate]     │
│ - Quoted Price & GST    │ - Clean, Free rooms active    │   [Reject Request]        │
│ - Payment / Advance Ref │ - Booked/Dirty rooms disabled │   [Suggest Alternatives]  │
│ - Special Requests      │ - Auto-Assign Best Room btn   │ - Concurrency Collision   │
│ - Policy Snapshot       │ - Upgrade/Downgrade workflow  │   detection ("Handled by")│
└─────────────────────────┴───────────────────────────────┴───────────────────────────┘
```

#### Panel A: Request Details
- Guest name, mobile, email, number of adults and children.
- Requested check-in and check-out dates.
- Requested room type.
- Quoted price snapshot: Base rent, CA-compliant GST breakdown (12% / 18%), and Grand Total.
- Payment details: Mode (*Pay at hotel* vs *Online Gateway*), Transaction ID, Advance amount paid.
- Special requests (e.g., *Late check-in*, *High floor*).
- Snapshot of applicable cancellation policy.

#### Panel B: Room Availability Grid
- Real-time floor plan grid specifically filtered for the request's exact dates:
  - **Floor 1 (Rooms 101–108):** Deluxe Rooms
  - **Floor 2 (Rooms 201–208):** Executive Suites
- **Selectable Rooms:** Only rooms that are free of reservations, active stays, and maintenance blocks for the full requested date range.
- **Disabled/Greyed Rooms:** Clear tooltip and label indicating reason: *Booked (Guest Name)*, *Blocked for maintenance*, *Dirty/Cleaning*.
- **Controls:**
  - **Button:** `Auto-assign best room` (picks lowest available clean room of the requested type).
  - **Button:** `Choose different type` (Upgrade to Suite or Downgrade):
    - Requires a documented reason.
    - Requires manager approval / override PIN.
    - Automatically recalculates rate and GST.
  - **Zero Free-Text Room Input:** Staff cannot type room numbers manually; must click an authentic room tile from the grid.
  - **If No Room is Available:** System surfaces alternative date suggestions or other available room types, with a one-click `Reject with Alternative Offer` action.

#### Panel C: Decision Panel
- **Accept Action:**
  - Assigns selected room.
  - Creates the reservation record and reservation-room link inside an atomic database transaction.
  - Marks request status as `accepted` (and immediately transitions to `id_pending` if guest IDs are not yet uploaded).
  - Generates confirmation voucher and triggers provider notification dispatch (Email and WhatsApp).
  - Appears on the main front-desk Reservations list tagged with a `[Website]` badge.
- **Reject Action:**
  - Mandatory reason modal (e.g. *Full occupancy*, *Guest request infeasible*, *Payment declined*).
  - Emits notification to guest explaining reason.
  - If advance payment was captured, automatically creates an append-only refund approval request for manager review.
- **Staff Concurrency Guard:**
  - If Receptionist B clicks "Accept" a fraction of a second after Receptionist A:
    - Receptionist B immediately receives an alert: *"Already handled by [Staff Name] at [Time]"*.
    - Prevents double processing and avoids conflicting room assignments.

---

## 6. Guest ID Verification & DPDP Compliance

### 6.1 Secure Pre-Arrival Guest Link
- **Token Design:** Cryptographically secure 256-bit random URL-safe token stored as a SHA-256 hash in `pre_arrival_links`.
- **Properties:**
  - Single-booking scope only.
  - Never uses or identifies guests by IP address.
  - Configurable expiration (default: Check-in date + 1 day).
  - Invalidated/closed immediately upon stay check-in or cancellation.
- **Security & Rate Limiting:**
  - Public route: `/pre-arrival/:token`
  - Strict IP rate limiting (max 10 submissions/minute) and anti-automation CSRF protection.
- **DPDP Privacy & Consent Notice:**
  - Prominent banner compliant with India's Digital Personal Data Protection (DPDP) Act:
    > *"Your identification documents are collected strictly for mandatory hospitality regulatory compliance, encrypted in our secure digital vault, and accessible only to authorized staff. They will never be shared for marketing purposes."*
  - Explicit checkbox consent: `[x] I consent to the storage and verification of my identity document for hotel stay compliance.`
  - Code tagged: `// TODO: CONFIRM WITH LAWYER - DPDP Act Compliance & Consent Retention`
- **Aadhaar Policy:**
  - **No Aadhaar capture allowed:** The system specifically instructs guests to upload Voter ID, Passport, or Driving License.
  - Code tagged: `// TODO: Aadhaar capture pending legal advice and UIDAI compliance approval.`

### 6.2 Guest Experience (Mobile & Desktop)
- Direct camera trigger utilizing HTML5 `getUserMedia` and file fallback.
- Client-side auto-crop bounding guide for ID cards and passports.
- Pluggable OCR interface extracting:
  - Full Name
  - Date of Birth (DOB)
  - ID Number & ID Type
- Guest is prompted to review and correct any misrecognized fields before submission.
- Multi-guest support:
  - Lead Guest (mandatory ID + photo)
  - Additional Adults (mandatory ID + photo)
  - Children (DOB + linked adult required; ID photo skipped if under configurable age, e.g., 12 years).

### 6.3 Staff ID Verification Panel
Inside `/online-bookings/review/:id` (and visible on check-in):
- Shows each guest card:
  - Cropped ID image preview (stored in private vault, loaded via signed short-lived URL).
  - Extracted fields tagged with confidence markers (`from ID`, low-confidence fields highlighted in amber).
  - Three staff actions per guest:
    1. **Verify** (Staff clicks to confirm matches)
    2. **Request Re-upload** (prompts reason: *blurry image*, *cut-off number*; sends guest an updated upload link)
    3. **Scan Here** (Staff uses front-desk camera to capture directly if guest didn't upload)
- **Age & Minor Safety Enforcement:**
  - Age computed automatically based on Date of Birth on the exact arrival date (IST).
  - Any guest under 18 displays a prominent warning badge.
  - **Lead Guest Minor Prohibition:** Lead guest cannot be under 18.
  - **All-Minors Block:** A booking containing only minors is hard-blocked from check-in unless an explicit manager override with written reason is submitted.
- **Foreign Guests & Form C:**
  - Foreign guests require Passport Number, Visa Number, Expiry Date, and Country of Origin.
  - Submitting creates a linked `Form C Pending` compliance task in the staff task list.
- **Automated Reminder:**
  - If IDs remain unverified 24 hours prior to arrival, system dispatches an automated SMS/WhatsApp reminder with the pre-arrival link.
  - If still unverified on arrival day, booking displays an amber *Unverified IDs* badge, allowing front-desk staff to scan IDs at the desk.

---

## 7. Ready for Arrival & Check-In Integration

### 7.1 Transition to `ready_for_arrival`
A booking automatically reaches `ready_for_arrival` when:
1. Room is assigned and confirmed.
2. All required guest IDs have been marked `verified` by staff (or a manager records an override exception).

### 7.2 Check-In Handoff
- "Arrivals Today" dashboard widget includes all `ready_for_arrival` bookings for the current date.
- Staff click **"Check-in this booking"**:
  - Navigates seamlessly to `/checkin`.
  - Automatically pre-populates:
    - Lead guest name, mobile, email, and nationality.
    - Additional guests and verified ID documents.
    - Assigned room number, room type, and rate.
    - Quoted rent, GST configuration, and advance payment amount.
  - Front-desk staff verify details, collect any remaining balance, and click either:
    - **Save Check-in** (creates active stay)
    - **Check-in & Bill Now** (creates active stay and opens instant billing modal)
- **Room Change on Arrival:**
  - If the guest requests a different room upon arrival, staff can change rooms using the visual room picker modal.
  - A mandatory room-change reason is prompted and logged to `room_status_history` and `audit_logs`.
- **Customer on Final Invoice:**
  - The check-out invoice automatically lists the lead guest as the customer.

---

## 8. Payments, Gateway Callbacks & Cancellations

### 8.1 Payment Handling
- **Pay at Hotel:** If no payment was collected on the website, booking status records `advance_paid_paise = 0` and payment status `Pay at hotel`.
- **Online Advance:** If paid on the website, payments are accepted **only via server-to-server verified signed webhooks/callbacks** (`requireWebsiteAuth` with HMAC-SHA256).
- Stored in `external_payments` table with:
  - `gateway_reference` / `transaction_id`
  - `amount_paise`
  - `payment_mode` (`UPI`, `Card`, `NetBanking`)
  - `verified`: `true`

### 8.2 Cancellation & Refund Architecture
- Every booking request records a snapshot of the hotel's cancellation policy at intake.
- When cancelled by guest or staff:
  - Status moves to `cancelled`.
  - Assigned room is immediately freed in the reservation engine.
  - Any captured advance payment is marked as `refund_pending`.
  - Refunds require explicit **Manager Approval** and create append-only audit records. No automatic unapproved debits.

---

## 9. Data Model & Database Schema

```sql
-- 1. Online Booking Requests
CREATE TABLE online_booking_requests (
    id TEXT PRIMARY KEY,                       -- req_uuid
    reference TEXT UNIQUE NOT NULL,            -- BK-YYYYMMDD-XXXX
    external_reference TEXT,                   -- CV-2026-XXXX from website
    source TEXT NOT NULL,                      -- 'website', 'phone', 'manual'
    status TEXT NOT NULL DEFAULT 'new',        -- 'new', 'under_review', 'accepted', 'id_pending', 'ready_for_arrival', 'checked_in', 'rejected', 'expired', 'cancelled', 'no_show'
    guest_name TEXT NOT NULL,
    guest_mobile TEXT NOT NULL,
    guest_email TEXT,
    check_in_date DATE NOT NULL,
    check_out_date DATE NOT NULL,
    requested_room_type_id TEXT NOT NULL,
    assigned_room_id TEXT,                     -- Set on accept
    assigned_reservation_id TEXT,              -- FK to reservations
    adults INTEGER NOT NULL DEFAULT 1,
    children INTEGER NOT NULL DEFAULT 0,
    special_requests TEXT,
    quoted_base_rate_paise INTEGER NOT NULL,
    quoted_gst_percent NUMERIC(5,2) NOT NULL,
    quoted_total_paise INTEGER NOT NULL,
    advance_paid_paise INTEGER NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT 'pay_at_hotel', -- 'pay_at_hotel', 'advance_paid', 'fully_paid', 'refund_pending', 'refunded'
    cancellation_policy_snapshot TEXT,
    rejection_reason TEXT,
    handled_by_user_id TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Status History (Append-only audit trail)
CREATE TABLE booking_status_history (
    id TEXT PRIMARY KEY,
    booking_request_id TEXT NOT NULL REFERENCES online_booking_requests(id) ON DELETE CASCADE,
    from_status TEXT NOT NULL,
    to_status TEXT NOT NULL,
    changed_by TEXT NOT NULL,                  -- User ID or 'system'
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Booking Guests
CREATE TABLE booking_guests (
    id TEXT PRIMARY KEY,                       -- bg_uuid
    booking_request_id TEXT NOT NULL REFERENCES online_booking_requests(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'Adult',        -- 'Lead', 'Adult', 'Child'
    name TEXT NOT NULL,
    date_of_birth DATE,
    age INTEGER,
    gender TEXT,                               -- 'Male', 'Female', 'Other'
    nationality TEXT NOT NULL DEFAULT 'Indian',
    passport_number TEXT,                      -- Encrypted for foreign guests
    visa_number TEXT,                          -- Encrypted for foreign guests
    visa_expiry_date DATE,
    id_status TEXT NOT NULL DEFAULT 'missing', -- 'missing', 'uploaded', 'verified', 'rejected'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Booking ID Documents (Private Vault Links & Pluggable OCR)
CREATE TABLE booking_id_documents (
    id TEXT PRIMARY KEY,                       -- doc_uuid
    booking_guest_id TEXT NOT NULL REFERENCES booking_guests(id) ON DELETE CASCADE,
    id_type TEXT NOT NULL,                     -- 'Driving License', 'Voter ID', 'Passport'
    id_number_masked TEXT NOT NULL,            -- e.g. '••••••••1234'
    id_number_encrypted TEXT NOT NULL,         -- AES-256 encrypted
    vault_original_key TEXT NOT NULL,          -- Private object vault key
    vault_cropped_key TEXT NOT NULL,           -- Auto-cropped document key
    ocr_confidence NUMERIC(5,2),
    ocr_raw_data JSONB,
    verified_by TEXT,                          -- Staff User ID
    verified_at TIMESTAMPTZ,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Secure Pre-Arrival Guest Links
CREATE TABLE pre_arrival_links (
    id TEXT PRIMARY KEY,
    booking_request_id TEXT NOT NULL REFERENCES online_booking_requests(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,           -- SHA-256 of raw URL token
    consent_obtained BOOLEAN NOT NULL DEFAULT FALSE,
    consent_timestamp TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Booking Messages (WhatsApp & Email Outbox)
CREATE TABLE booking_messages (
    id TEXT PRIMARY KEY,
    booking_request_id TEXT NOT NULL REFERENCES online_booking_requests(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,                     -- 'email', 'whatsapp', 'sms'
    template_name TEXT NOT NULL,
    recipient TEXT NOT NULL,
    payload JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',    -- 'pending', 'sent', 'failed'
    sent_at TIMESTAMPTZ,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 10. Security, Privacy & File Purging

1. **Vault Access & Encryption:**
   - ID numbers stored with AES-256 encryption. Only masked values (`••••••••1234`) displayed in general UI.
   - Files stored in private vault storage. Never exposed via public static URLs.
   - Staff preview images loaded via signed, short-lived URLs (expiring in 5 minutes).
2. **Audit Logging:**
   - Every view, download, verification, accept, reject, and room reassignment logged to `audit_logs` with User ID, IP, and timestamp.
3. **Automated Purging:**
   - Unverified ID files belonging to `rejected` or `expired` requests are automatically deleted after a configurable period (default: 7 days) via scheduled purge task.

---

## 11. Comprehensive Test Plan

We will write automated tests as we build, verifying:

1. **Intake & Notifications:**
   - New website booking request creates record in `online_booking_requests` with status `new`.
   - Reception receives notification and bell badge count updates.
2. **Room Picker & Exclusion Constraint:**
   - Room picker displays only free, clean-able rooms of the requested room type for those dates.
   - Booked, blocked, or maintenance rooms are greyed out and cannot be selected.
3. **Concurrency Exclusion:**
   - Two staff attempting to accept the same booking request simultaneously: exactly one succeeds; the second receives *"Already handled by [Staff Name]"*.
   - Walk-in reception check-in taking the last room at the exact same moment a website request is accepted: PostgreSQL exclusion guard allows exactly one, rejecting the other with a clear concurrency conflict.
4. **Accept & Reservations List Integration:**
   - Accepting creates the held/confirmed reservation atomically, dispatches confirmation voucher once, and displays the booking on the front-desk Reservations list with a `[Website]` badge.
5. **Rejection & SLA Expiry:**
   - Rejection requires a mandatory reason, notifies guest, and flags any payment for refund approval.
   - SLA expiry runs under fake timers; unaccepted requests expire after 24 hours.
6. **Pre-Arrival Token Security:**
   - Pre-arrival token valid only for its matching booking, expires on schedule, and cannot be reused once checked in or closed.
7. **Age & Minor Verification Rules:**
   - Age accurately computed from Date of Birth on arrival date (IST).
   - Under-18 lead guest blocked.
   - All-minors booking blocked without manager override.
   - Child under threshold requires DOB and linked adult, but no photo ID.
8. **Ready for Arrival & Pre-Filled Check-In:**
   - Verified IDs move booking to `ready_for_arrival`.
   - "Check-in this booking" launches `/checkin` with all guest details, room, advance, and charges pre-filled.
   - Completing check-in creates exactly one active stay and marks request `checked_in`.
9. **Idempotency Guard:**
   - Duplicate website requests bearing identical `X-Idempotency-Key` create exactly one record and return the original intake response.
10. **RBAC Endpoint Security:**
    - Every endpoint tested across all roles (`owner`, `manager`, `reception`, `waiter`, `cook`, `housekeeping`).
    - Cook, waiter, and housekeeping strictly receive `403 Forbidden`.
11. **Playwright E2E Verification:**
    - Run at desktop (1280x800) and mobile (390x844) viewport sizes, completing the end-to-end journey from intake to accepted, ID upload, staff verification, and final check-in.

---

## 12. Implementation Phases

| Phase | Description | Key Deliverables |
|---|---|---|
| **Phase 1: Backend Foundation & Data Model** | Database state expansion, tables/collections, repository methods, and atomic room check integration | Updated `db/client.ts`, models, seed data |
| **Phase 2: Router & Lifecycle APIs** | REST API for Online Bookings: list, review, accept, reject, SLA alarms, and pre-arrival token endpoints | `apps/api/src/modules/online-bookings/` router, RBAC guards |
| **Phase 3: Pre-Arrival Guest Link & OCR** | Public portal for guest ID upload, DPDP consent, camera auto-crop, pluggable OCR, private vault storage | `/pre-arrival/:token` page, guest upload API |
| **Phase 4: Staff UI (Inbox & Review Screen)** | Front-desk dashboard tile, sidebar badge, tabbed inbox, 3-panel review screen with live floor availability grid | `OnlineBookingsPage.tsx`, `OnlineBookingDetailPage.tsx`, AppShell updates |
| **Phase 5: Check-in Integration & Handoff** | Wire `ready_for_arrival` to CheckInPage pre-filling, lead guest billing, and room change on arrival | `CheckInPage.tsx` integration, Arrivals list |
| **Phase 6: Testing & Verification** | Unit tests, concurrency tests, RBAC tests, lint, TypeScript check, and Playwright E2E suite | Vitest test suite, Playwright specs |

---

## 13. Awaiting Approval

This document outlines the entire architecture, data model, security controls, and UX workflows for the **Online Bookings** feature.  
No code or migrations have been executed.

**Please reply with "go" to proceed with the implementation.**
