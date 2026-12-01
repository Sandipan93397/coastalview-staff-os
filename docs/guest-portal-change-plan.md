# Guest Portal Change Plan: Food Ordering Only with Room Number + Name Confirmation

> **Status:** Drafted for Approval — Waiting for User `"go"`  
> **Scope:** Replaces the Stage 5 QR-token access rules and non-food service requests in the Guest Portal.  
> **Preserved from Stage 5:** Manager approval workflow, Kitchen Display System (Cook), Waiter delivery workflow, Alarm Engine, Live Order Tracker, and Payment Choice (Add to room bill / Pay now).

---

## 1. Scope & Bilingual Portal UI (Food & Beverage Only)

### 1.1 Included in `/order`
- **Food & Beverage ordering only:** browse menu (categories, veg/non-veg indicators, prices, 5% Food GST), manage cart, choose payment method (`Add to room bill` or `Pay now`), place order, and track order progress (`My orders` + live stepper tracker).
- **Reception help line:** Small footer/header line — **“Need help? Call reception”** displaying the reception phone number read dynamically from `system_settings` (`reception_phone`, falling back to `contact_phone`, e.g., `+91 78120 27551`) as a clickable `tel:` link.
- **English / Hindi (`EN` / `हिन्दी`) toggle:** Persistent language selector in the portal header translating all entry prompts, neutral mismatch wording, privacy notice, cart/payment labels, order tracker stages, empty states, and reception help line.
- **Short privacy notice:** Shown on the entry screen and checkout tray explaining that entered room number, typed name, order items, and a browser session cookie are used solely to confirm and deliver food orders (`// TODO: CONFIRM WITH LAWYER (DPDP)`).

### 1.2 Removed from Guest Portal
- Remove all non-food service requests from the portal UI and API: **water, towels/linen, room cleaning, maintenance, luggage, call reception button, and emergency requests**.
- Delete `POST /api/v1/guest/service-request` from `apps/api/src/modules/guest/guest.router.ts` (requests to it will return `404`).
- Remove the `1-Tap Room Assistance` card and all service-request handlers from `apps/web/src/pages/GuestPortalPage.tsx`.
- Keep existing staff-side housekeeping turnover (dirty rooms after checkout) untouched.

---

## 2. Public Access (`/order`) & Fuzzy Name Verification (No QR Tokens)

### 2.1 Single Public Page & QR-Token Removal
- **Route:** One public page at **`/order`** (identical URL for every room). Printed QR codes may point to `/order` with **zero room or guest information** in the URL.
- **Legacy `/guest` route:** Redirects cleanly to `/order`, stripping any `?token=` query parameter so legacy QR tokens cannot authenticate or leak into URLs.
- **Remove `room_qr_tokens` / `guestPortalTokens` dependency:**
  - Remove all `guestPortalTokens` lookup/creation calls from `apps/api/src/modules/guest/guest.router.ts`, `apps/api/src/db/seed.ts`, and `apps/api/src/db/client.ts` (`settleFolio` revokes `guest_portal_sessions` instead).
  - Update the Manager Room Modal preview link in `apps/web/src/pages/DashboardPage.tsx` from `/guest` to `/order`.

### 2.2 Entry Flow
1. **Step 1 — Room Number:** Guest types their room number (e.g., `101`).
2. **Step 2 — Name:** Guest types their name (submitted strictly in POST body; **never** placed in URLs or query strings).
3. **Step 3 — Lead Guest Mobile Last 4 Digits (Optional Setting):** Controlled by `system_settings` key `guest_portal_require_mobile_last4` (**default `false` / OFF, recommended `true` / ON**). Exposed via `GET /api/v1/guest/config` so `/order` shows the 4-digit field only when enabled.
4. **Anti-bot Honeypot & Turnstile:** Includes a hidden honeypot input (ignored by humans, catches bots) and conditional Cloudflare Turnstile widget triggered after repeated failed attempts from the same session/device.

### 2.3 Server-Side Fuzzy Name Matcher (`apps/api/src/modules/guest/name-matcher.ts`)
When `POST /api/v1/guest/session` runs:
1. Normalize entered room number (trimmed, case-insensitive).
2. Look up room (`status === "occupied"`) and active stay (`stay.status === "active"`).
3. Gather **ALL guests of that stay**, ordered **lead guest first** (`groupBookings.lead_guest_id` and `stayOccupants` with `role === "Lead"`), followed by all other `stayOccupants` for that `stay_id`.
4. Fuzzy-match the typed name against each stay guest in order:
   - Case-insensitive, punctuation-stripped, whitespace-normalized.
   - Ignores common titles/honorifics: `mr`, `mrs`, `ms`, `miss`, `dr`, `prof`, `shri`, `smt`, `sri`, `kumari`, `master`, `mx`.
   - **Any word order:** `"Sen Rahul"` matches `"Rahul Sen"`.
   - **Initials tolerant:** `"R Sen"`, `"R. Sen"`, `"R S"` match `"Rahul Sen"` (requiring at least one non-initial token or full initial sequence matching all tokens).
   - **Small typo tolerant:** Bounded Levenshtein distance (distance `<= 1` for tokens of length 3–5; distance `<= 2` for tokens of length `>= 6`). Rejects empty input or single-character gibberish.
5. If `guest_portal_require_mobile_last4` is `true`, also verify the entered 4 digits equal the last 4 digits of the **lead guest's** normalized mobile number (`mobile_check_passed: true | false`; `null` when setting is OFF).
6. Output strictly binary verification result: **`verified`** or **`mismatch`** (returned to client as `verificationStatus: "verified" | "not_verified"`).

---

## 3. Privacy of the Check (Zero Information Leak)

### 3.1 Identical Response Contract
The following three failure cases MUST produce the **exact same HTTP status (`200 OK`), exact same JSON shape, exact same neutral message, and padded constant-time response latency**:
1. Room does not exist (e.g., `999`)
2. Room exists but is not occupied (e.g., `103` available, `105` dirty, `204` maintenance)
3. Room is occupied, but name (or mobile last-4 when enabled) does not match

**Neutral message (EN / HI):**
- EN: `"We couldn’t confirm these details. You can still send your order and our team will call your room to confirm, or call reception."`
- HI: `"हम इन विवरणों की पुष्टि नहीं कर सके। आप फिर भी अपना ऑर्डर भेज सकते हैं और हमारी टीम पुष्टि के लिए आपके कमरे में कॉल करेगी, या रिसेप्शन पर कॉल करें।"`

**Constant-Time Padding:**
- `POST /api/v1/guest/session` executes the same normalization and dummy fuzzy-match work even when no room/stay exists, then pads execution time to a minimum floor (e.g., `60ms` with `setTimeout`) so timing side-channels cannot distinguish occupied vs. unoccupied vs. nonexistent rooms.

### 3.2 Strict Non-Disclosure Rules
- Never reveal whether a room is occupied, who is staying, check-in/check-out dates, room type, folio balance, or any character of a real guest's name or mobile number in any `/api/v1/guest/*` endpoint or frontend DOM.
- Remove `GET /api/v1/guest/stay` (which previously returned real `guestName`, stay dates, and `folioChargesPaise`) and replace with `GET /api/v1/guest/session` returning ONLY `{ sessionId, roomNumberEntered, enteredName, verificationStatus, message, receptionPhone }`.
- Never show other guests' orders or details.
- Never place guest names, mobile numbers, or tokens in any URL.

---

## 4. Sessions (Shared Hotel WiFi — NEVER Use IP)

### 4.1 Session Storage & Fallback
- `POST /api/v1/guest/session` creates a `guest_portal_sessions` record linked to `room_number_entered` and (only when `verification_status === "verified"`) `stay_id`.
- Sets cookie `coastal_guest_session` with **`HttpOnly: true`**, **`Secure: req.secure || config.NODE_ENV === "production"`**, **`SameSite: "lax"`**, containing a cryptographically random opaque token (stored SHA-256 hashed in DB as `session_token_hash`).
- **IndexedDB fallback copy:** Because JS cannot read an `HttpOnly` cookie, the response also provides a fallback session token saved in browser **IndexedDB** (`coastal_guest_portal_db` → `session` object store) and sent via `X-Guest-Session` header only when the cookie is absent (e.g., hotel captive-portal WebViews).
- **`device_hash`:** Generated from a random client UUID stored in IndexedDB/localStorage and salted+hashed server-side (`SHA-256`). **Never** derived from IP address.

### 4.2 "My Orders" & Order Tracker Scoping
- `GET /api/v1/guest/orders` and `GET /api/v1/guest/orders/track/:trackingId`:
  - **Verified session:** Returns orders belonging to this session AND active orders for the linked `stay_id` (guest-portal orders for that stay). If the guest clears cookies/IndexedDB and re-enters the **correct** room number + name, the new verified session automatically restores the stay's active orders.
  - **Mismatch session:** Returns **only** orders created within that exact `guest_session_id`. If the guest clears cookies and re-enters a wrong name, a brand-new mismatch session is issued and shows **nothing (`[]`)**.
- Neither verified nor mismatch sessions can ever read orders of another stay, room, or unverified session.

### 4.3 Check-Out & Occupancy Revocation
- **At check-out (`db.settleFolio`):** All `guest_portal_sessions` with `stay_id === stay.id` are immediately revoked (`revoked_at = now`).
- **On room status change away from `occupied`:** Any active verified sessions for that room/stay are revoked.
- **Live check on every guest request (`requireGuestSession`):**
  - Rejects with `401` if `session.revoked_at !== null`.
  - If `session.verification_status === "verified"`, live-checks that `stay.status === "active"` AND `room.status === "occupied"`. If either is false, sets `revoked_at = now`, clears cookie, and returns `401`.

---

## 5. Fraud Rules, Unoccupied-Room Routing & Rate Limits

### 5.1 Order Routing & Approval Matrix

| Case | Payment Choice | Queue | Alarm | Room Bill Rule |
|---|---|---|---|---|
| **Verified** (≤ ₹3,000) | Add to room bill / Pay now | Manager Pending Approvals | Standard manager/reception order alarm | May be accepted directly by manager (posts to folio if `room_bill`) |
| **Verified High-Value** (> ₹3,000, configurable) | Add to room bill / Pay now | Manager Pending Approvals (High-Value banner) | High-urgency manager/reception alarm | **Blocked** from Accept until manager records **“Confirmed by phone”** |
| **Mismatch (occupied room)** | Add to room bill | Manager Pending Approvals (red **`NAME MISMATCH. Call the room to confirm`** banner) | **`name_mismatch`** alarm (high urgency, targets manager & reception) | **Hard-blocked** from posting to room bill until manager records **“Confirmed by phone”** (name + time); otherwise manager may reject |
| **Mismatch (occupied room)** | Pay now (Razorpay) | Manager Pending Approvals (red **`NAME MISMATCH. Call the room to confirm`** banner) | **`name_mismatch`** alarm | Payment verified, **still requires manager Accept** (or Reject with reason) |
| **Unoccupied or Nonexistent Room** | Any | Quiet **“Unverified requests”** list for reception (NOT manager alarm queue) | **NO alarm triggered** | Cannot post to any folio; **auto-deleted** after configurable retention (default **24 hours**) |

### 5.2 Non-IP Rate Limits & Protections (All Configurable via `system_settings`)
1. **Per-order caps:**
   - Max total item quantity per order: `guest_portal_max_items_per_order` (default `20`).
   - Max total value per order: `guest_portal_max_order_value_paise` (default `1500000` = ₹15,000).
2. **Per-room order rate limit:**
   - Max orders per room per rolling hour: `guest_portal_max_orders_per_room_per_hour` (default `5`). Applies per room number, never by IP.
3. **Failed verification lockout (room-scoped, unverified-only):**
   - Tracked in `verification_attempts` (`room_number`, `session_id`, `device_hash`, `result`, `attempted_at`).
   - Threshold: `5` failed name/mobile attempts per room per `15` minutes (`guest_portal_max_failed_attempts_per_room`, `guest_portal_failed_attempts_window_minutes`).
   - When reached:
     - Pauses **ONLY unverified sessions** for that room (`room_unverified_locks`), blocking new unverified order placements for that room and emitting a reception notification (`"Room X unverified ordering paused after 5 failed attempts"`).
     - **A verified session in that same room is NEVER blocked** by other people's failed attempts.
     - Reception/Manager has an **Unlock** button (`POST /api/v1/guest/admin/rooms/:roomNumber/unlock`) that lifts the pause and logs an audit entry.
     - Two guests on the same hotel WiFi IP in different rooms never affect each other.
4. **Cloudflare Turnstile & Honeypot:**
   - **Honeypot:** Hidden form field (`companyFax`). If populated, silently returns neutral response without recording an order or alarm.
   - **Cloudflare Turnstile:** Required after repeated failures from the same session/device (`>= 3` failures in 15 min) when `TURNSTILE_SECRET_KEY` is configured (verified server-side via Turnstile siteverify API; deterministic test hook supported in `NODE_ENV=test`).
5. **High per-IP DDoS ceiling ONLY:**
   - Exempt `/api/v1/guest` from the low `300/15m` global limiter in `apps/api/src/app.ts` and attach a dedicated very high safety-net limiter (e.g., `3000` req / 15 min per IP) exclusively as a flood safety net for shared hotel WiFi.
6. **Manager Fraud Flags:**
   - **`multi_room_probe`:** Same `device_hash` attempts `>= 3` distinct room numbers within 15 minutes.
   - **`repeated_room_mismatch`:** `>= 3` mismatch attempts for the same room number within 15 minutes.
   - Attached to `order.fraud_flags` and highlighted on Manager order cards.

---

## 6. Manager View Enhancements (`apps/web/src/pages/DashboardPage.tsx`)

### 6.1 Pending Guest Order Cards
Each card in the Manager/Reception approval panel displays:
- **Room Number** badge + **Order Number** + **Live waiting timer** (e.g., `01:42`, ticking every second).
- **Badge:** green `VERIFIED` or red `NAME MISMATCH`.
- **Red Banner (if mismatch):** `NAME MISMATCH. Call the room to confirm`.
- **High-Value Banner (if total > ₹3,000):** `HIGH-VALUE ORDER — Call confirmation required`.
- **Fraud Flag pills** (if triggered): e.g., `Same device tried multiple rooms`, `Multiple mismatches on room`.
- **Guest Name Comparison (Manager/Reception ONLY):**
  - `Typed by guest:` `<typedName>`
  - `In-house lead guest:` `<realLeadGuestName>` (never exposed to guest portal).
- **Items breakdown** (qty × item, subtotal, 5% GST, total) and **Payment choice** (`Add to Room Bill` vs `Pay Now (UPI)` + paid status).
- **Phone confirmation stamp** (once recorded): `Confirmed by phone: <Manager Name> at <HH:MM>`.
- **Action Buttons:**
  1. **`Accept`** — dispatches to kitchen & posts to room folio (if `room_bill`). Disabled (and server-enforced with `400`) until phone confirmation is recorded for mismatch room-bill orders and all high-value orders.
  2. **`Reject with reason`** — opens inline/modal reason prompt (required), declines order (`status = "cancelled"`, `approval_status = "declined"`, stores `rejection_reason`), updates guest tracker.
  3. **`Edit`** — opens quick edit modal to adjust quantities, remove/add menu items, or edit notes before accepting; recalculates subtotal, 5% GST, total, and high-value flag server-side via `PATCH /api/v1/orders/:id/edit`.
  4. **`Call room`** — reveals/opens a quick call drawer with the in-house lead guest's real name, room intercom number (`Room <N>`), and clickable mobile number (`tel:`).
  5. **`Confirmed by phone`** — calls `POST /api/v1/orders/:id/confirm-call`, saving `call_confirmed_by`, `call_confirmed_by_id`, and `call_confirmed_at`, logging an audit entry, and unlocking `Accept`.

### 6.2 Quiet "Unverified Requests" & Paused Rooms Panel (Reception / Manager)
- Collapsible quiet section on the dashboard showing:
  - **Unverified Requests** (orders submitted with unoccupied/nonexistent room numbers): room entered, typed name, items, total, time remaining until auto-delete, and manual `Dismiss` button. No alarm banners or audio chimes.
  - **Paused Rooms** (rooms where unverified sessions were paused after 5 failed attempts): room number, failure count, paused time, and one-click **`Unlock Room`** button.

---

## 7. Evidence, Retention & Privacy (DPDP)

### 7.1 Evidence Saved Per Guest Order
Every guest portal order persists:
- `room_number` (entered room)
- `stay_id` (nullable — set only when matched)
- `typed_name`
- `verification_status` (`"verified" | "mismatch"`)
- `guest_session_id`
- `tracking_id`
- `device_hash`
- `user_agent`
- `created_at` (ISO timestamp)
- `payment_choice` (`"room_bill" | "pay_now"`) & `payment_status`
- `call_confirmed_by`, `call_confirmed_at`, `approved_by`, `approved_at`
- `public_ip`: **`null` by default**. Logged **ONLY** when `system_settings.ip_logging_enabled === true` (**default OFF**). Auto-purged after 30 days (`ip_logging_retention_days = 30`). **Never** used for lookup, identification, rate-limit scoping, or access control.

### 7.2 Legal / Compliance Marker
- Add `// TODO: CONFIRM WITH LAWYER (DPDP)` in:
  - Guest portal privacy notice component (`apps/web/src/pages/GuestPortalPage.tsx`)
  - Evidence & optional IP logging logic (`apps/api/src/modules/guest/guest.router.ts`, `apps/api/src/db/client.ts`)
  - Retention & IP logging default settings (`apps/api/src/db/seed.ts`)

---

## 8. Data Model, Settings & API Changes

### 8.1 Database Records (`apps/api/src/db/client.ts`)
- **Add `guestPortalSessions: GuestPortalSessionRecord[]`** (`guest_portal_sessions`):
  - `id`, `session_token_hash`, `room_number_entered`, `stay_id` (nullable), `entered_name`, `mobile_check_passed` (nullable), `verification_status` (`"verified" | "mismatch"`), `device_hash`, `user_agent`, `created_at`, `last_seen_at`, `revoked_at` (nullable).
- **Add `verificationAttempts: VerificationAttemptRecord[]`** (`verification_attempts`):
  - `id`, `room_number`, `session_id` (nullable), `device_hash`, `result` (`"verified" | "mismatch"`), `attempted_at`.
- **Add `roomUnverifiedLocks: RoomUnverifiedLockRecord[]`** (`room_unverified_locks`):
  - `room_number`, `paused_at`, `reason`, `unlocked_by` (nullable), `unlocked_at` (nullable).
- **Extend `OrderRecord`** (`orders`):
  - `verification_status?: "verified" | "mismatch" | null`
  - `typed_name?: string | null`
  - `call_confirmed_by?: string | null`
  - `call_confirmed_by_id?: string | null`
  - `call_confirmed_at?: string | null`
  - `guest_session_id?: string | null`
  - `tracking_id?: string | null`
  - `device_hash?: string | null`
  - `user_agent?: string | null`
  - `payment_choice?: "room_bill" | "pay_now" | null`
  - `high_value_flag?: boolean`
  - `fraud_flags?: string[]`
  - `is_unoccupied_room_request?: boolean`
  - `expires_at?: string | null`
  - `public_ip?: string | null`
  - `rejection_reason?: string | null`
- **Extend `AlarmCategory`** in `packages/shared/src/index.ts` and `apps/api/src/db/client.ts` to include `"name_mismatch"`.
- **Seed fix (`apps/api/src/db/seed.ts`):**
  - Ensure seeded stays `sty_seed_101` (Room 101) and `sty_seed_102` (Room 102) have corresponding `groupBookings` and `stayOccupants` linking `gst_101` (`Rahul Sen`, `9876543210`) + secondary occupant (`Ananya Sen`) for Room 101, and `gst_102` (`Meera Das`, `9123456780`) for Room 102.
  - Seed new default settings: `reception_phone`, `guest_portal_require_mobile_last4` (`false`), `guest_portal_high_value_paise` (`300000`), `guest_portal_unverified_retention_hours` (`24`), `guest_portal_max_items_per_order` (`20`), `guest_portal_max_order_value_paise` (`1500000`), `guest_portal_max_orders_per_room_per_hour` (`5`), `guest_portal_max_failed_attempts_per_room` (`5`), `guest_portal_failed_attempts_window_minutes` (`15`), `ip_logging_enabled` (`false`), `ip_logging_retention_days` (`30`).

### 8.2 API Endpoints

| Method & Path | Access | Behavior |
|---|---|---|
| `GET /api/v1/guest/config` | Public | Returns non-sensitive portal config (`requireMobileLast4`, `receptionPhone`, `turnstileSiteKey`, order limits, `highValueThresholdPaise`). |
| `POST /api/v1/guest/session` | Public | Room number + typed name (+ optional mobile last-4, honeypot, Turnstile token). Constant-time check, creates `guest_portal_session`, sets `HttpOnly; Secure; SameSite=Lax` cookie + fallback token, returns identical neutral response for nonexistent/unoccupied/wrong-name. |
| `GET /api/v1/guest/session` | Guest Session | Validates active, non-revoked session (and live occupancy for verified sessions). Returns session summary only (never real guest name or stay folio). |
| `POST /api/v1/guest/logout` | Guest Session | Revokes current session and clears cookie (used for "Change Room / Sign Out"). |
| `GET /api/v1/guest/menu` | Public / Guest | Returns available F&B categories and non-sold-out items. |
| `POST /api/v1/guest/orders` | Guest Session | Enforces per-order & per-room limits, unverified room pause check, fraud flags, high-value flag, unoccupied-room quiet routing, and evidence capture (no IP unless `ip_logging_enabled`). |
| `GET /api/v1/guest/orders` | Guest Session | Returns "My orders": stay's active orders for verified sessions; current session's orders only for mismatch sessions. |
| `GET /api/v1/guest/orders/track/:trackingId` | Guest Session | Scoped order tracker verifying session/stay ownership. |
| `POST /api/v1/guest/razorpay/create-order` | Guest Session | Unchanged TEST-mode Razorpay order creation. |
| `POST /api/v1/guest/razorpay/verify-payment` | Guest Session | Verifies HMAC signature, marks `payment_status = "paid_upi"`; keeps order in `pending_approval` so manager still reviews/accepts (especially mismatch and high-value orders). |
| ~~`POST /api/v1/guest/service-request`~~ | **Removed** | Deleted (`404`). |
| ~~`POST /api/v1/guest/access`~~ | **Removed** | Replaced by `POST /api/v1/guest/session` (no QR tokens). |
| `GET /api/v1/orders/pending-approvals` | Manager / Reception / Owner | Returns pending guest orders enriched with `typedName`, `realLeadGuestName`, `inHouseMobile`, `verificationStatus`, `highValueFlag`, `fraudFlags`, `callConfirmedBy`, `callConfirmedAt`, `paymentChoice`, `paymentStatus`, `createdAt`. |
| `POST /api/v1/orders/:id/confirm-call` | Manager / Reception / Owner | Records `call_confirmed_by` (manager name), `call_confirmed_by_id`, `call_confirmed_at`, and audit log. |
| `PATCH /api/v1/orders/:id/edit` | Manager / Reception / Owner | Edits items/quantities/notes on a pending order, recalculates subtotal/GST/total/high-value flag, logs audit entry. |
| `PATCH /api/v1/orders/:id/approve` | Manager / Reception / Owner | Enforces phone confirmation gate for mismatch `room_bill` orders and high-value orders; approves order, posts to folio if `room_bill`, dispatches to kitchen. |
| `PATCH /api/v1/orders/:id/decline` | Manager / Reception / Owner | Requires non-empty `reason`; cancels/declines order and records reason. |
| `GET /api/v1/orders/unverified-requests` | Manager / Reception / Owner | Purges expired unoccupied-room requests and returns active quiet unverified requests. |
| `DELETE /api/v1/orders/unverified-requests/:id` | Manager / Reception / Owner | Dismisses/deletes an unverified request. |
| `GET /api/v1/guest/admin/paused-rooms` | Manager / Reception / Owner | Lists rooms currently paused for unverified sessions. |
| `POST /api/v1/guest/admin/rooms/:roomNumber/unlock` | Manager / Reception / Owner | Unlocks unverified sessions for a paused room and logs audit entry. |
| `PATCH /api/v1/guest/admin/settings` | Manager / Owner | Updates guest portal settings (e.g., `guest_portal_require_mobile_last4`, `guest_portal_high_value_paise`, `ip_logging_enabled`) with audit logging. |

---

## 9. Planned Files & Comprehensive Verification Matrix

### 9.1 Files to Create / Modify
- `packages/shared/src/index.ts` — Add guest session, order verification/evidence, manager approval DTOs, and `"name_mismatch"` alarm category; remove guest service-request dependency.
- `apps/api/src/modules/guest/name-matcher.ts` *(new)* — Pure fuzzy name matcher + mobile last-4 helper.
- `apps/api/src/modules/guest/guest.router.ts` — Rewrite for `/order` session verification, privacy constant-time check, fraud limits, Turnstile/honeypot, quiet unoccupied routing, and admin unlock/settings endpoints; remove QR tokens & service requests.
- `apps/api/src/modules/orders/orders.router.ts` — Add `confirm-call`, `edit`, `unverified-requests`, mandatory rejection reason, and manager-only real guest name enrichment.
- `apps/api/src/db/client.ts` — Add `guestPortalSessions`, `verificationAttempts`, `roomUnverifiedLocks`, new `OrderRecord` columns, checkout session revocation, retention purge helpers, and edit/confirm-call methods.
- `apps/api/src/db/seed.ts` — Seed `groupBookings` + `stayOccupants` for rooms 101 & 102, remove `guestPortalTokens` seed, add guest portal settings defaults.
- `apps/api/src/app.ts` — Exempt `/api/v1/guest` from `300/15m` global IP limiter and apply high safety-net IP ceiling (`3000/15m`).
- `apps/web/src/App.tsx` — Register public `/order` route and redirect `/guest` → `/order` (stripping query params).
- `apps/web/src/utils/guestSessionStore.ts` *(new)* — IndexedDB fallback store for guest session token & random device UUID.
- `apps/web/src/pages/GuestPortalPage.tsx` — Rebuild as `/order` food-only bilingual (EN/HI) portal with Room + Name (+ optional mobile last-4), honeypot, Turnstile hook, neutral mismatch notice, privacy notice, reception phone help line, menu/cart/payment choice, "My orders", and live tracker (zero non-food service requests).
- `apps/web/src/pages/DashboardPage.tsx` — Upgrade Manager Approval cards (typed vs. real lead guest name, VERIFIED/NAME MISMATCH badges, red mismatch banner, high-value banner, fraud flags, live timer, Accept, Reject with reason, Edit modal, Call room drawer, Confirmed by phone) + Quiet Unverified Requests & Paused Rooms Unlock panels.
- `apps/api/test/guest-name-matcher.test.ts` *(new)* — Unit tests for fuzzy name matching (case, word order, titles, initials, typos, non-matches).
- `apps/api/test/stage5-guest-portal.test.ts` — Full integration test suite covering every requirement below.
- `scripts/e2e-guest-order-flow.ts` *(new)* — Playwright E2E test at phone viewport (`390×844`).

### 9.2 Automated Test Coverage Checklist
1. **Verified flow:** Correct room & name (exact, fuzzy word order, title, initial, typo, secondary stay guest) → `verified`, menu opens, order reaches manager as `verified`.
2. **Zero information leak:** Wrong name, unoccupied room, and nonexistent room return the **exact same** HTTP status, message, JSON shape, and padded timing (verified via automated timing-delta check).
3. **Mismatch fraud gate:** Mismatch order is flagged, emits `name_mismatch` alarm, **cannot** be approved onto room bill until `Confirmed by phone` is recorded (with manager name + timestamp), can be rejected with reason; mismatch `Pay now` still requires manager acceptance.
4. **Unoccupied room quiet queue & retention:** Unoccupied/nonexistent room order triggers **zero alarms**, does not enter manager pending approvals, appears in reception's `"Unverified requests"`, and is auto-deleted after retention expires.
5. **5-attempt room pause & shared-WiFi isolation:** 5 failed attempts pause unverified sessions for that room and notify reception, **never** block an already-verified session in that room, and reception can unlock; two guests on the same IP in Room 101 and Room 102 order simultaneously without interfering.
6. **High-value threshold:** Order above ₹3,000 requires phone confirmation even when `verified`.
7. **Cookie clear recovery:** Clearing cookies and re-entering correct room + name restores the stay's active orders; entering a wrong name returns empty orders (`[]`).
8. **Check-out & occupancy revocation:** All sessions for a stay stop working (`401`) immediately after check-out; verified sessions also stop working if room status leaves `occupied`.
9. **Optional mobile last-4 check:** Enabling `guest_portal_require_mobile_last4` rejects missing/wrong last-4 digits with the same neutral mismatch response and verifies when lead guest's last 4 digits match.
10. **Food-only scope:** `POST /api/v1/guest/service-request` returns `404`; `/order` UI contains zero cleaning, maintenance, water, linen, luggage, or emergency request controls.
11. **No IP-based guest identification:** Static & runtime verification that guest lookup/session/throttling never reads IP, and `public_ip` is `null` when `ip_logging_enabled` is OFF (default).
12. **Playwright mobile E2E (`390×844`):** Guest opens `/order`, toggles EN/HI, enters room + name, places food order → Manager accepts → Cook prepares & marks ready → Waiter delivers → Guest tracker updates to `Delivered`.

### 9.3 Verification Commands (After Approval)
- `npm run lint` (and add/verify lint scripts if missing in workspaces)
- `npm run build` (TypeScript type-check & production build across `shared`, `api`, `web`)
- `npm test` (full Vitest suite across all stages)
- `npx tsx scripts/e2e-guest-order-flow.ts` (Playwright mobile viewport E2E test)

---

## 10. Optional Clarification Note
Two Coastal View Food Menu photos were attached alongside this request (matching the hotel's reception phone `+91 78120 27551`). Because your prompt says *"Do only this"*, this plan keeps the existing seeded F&B menu catalog unchanged and focuses strictly on the Guest Portal change. If you would also like the seeded menu items updated to match the two Coastal View Food Menu cards, mention that when you reply **`go`**.

---

**Ready when you are — reply `"go"` to start implementation.**
