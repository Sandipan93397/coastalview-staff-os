# Stage 1: Rooms, Rates, Reservations and Manager/Reception Dashboard — Plan

Per the build guide:
> *"STAGE 1: Rooms, rates, reservations and the manager/reception dashboard. Plan first, then wait for 'go'."*

---

## 1. Property Layout (16 Rooms Across 2 Floors)
- **1st Floor:** Rooms 101, 102, 103, 104, 105, 106, 107, 108 (Deluxe Rooms, Base Rate ₹2,500/night = 250,000 paise).
- **2nd Floor:** Rooms 201, 202, 203, 204, 205, 206, 207, 208 (Executive Suite, Base Rate ₹3,000/night = 300,000 paise).

---

## 2. Database Entities & Models

1. **`room_types`**:
   - `id`: PK (e.g. `rt_deluxe`, `rt_suite`)
   - `name`: `Deluxe Room`, `Executive Suite`
   - `base_rate_paise`: integer (e.g. 250000, 300000)
   - `base_occupancy`: integer (default 2)
   - `max_occupancy`: integer (default 3)
   - `extra_bed_rate_paise`: integer (default 50000)

2. **`rooms`**:
   - `id`: PK (e.g. `rm_101`)
   - `room_number`: varchar(10) UNIQUE (`101`..`108`, `201`..`208`)
   - `floor`: integer (1 or 2)
   - `room_type_id`: FK `room_types.id`
   - `status`: enum (`available`, `occupied`, `dirty`, `maintenance`, `blocked`)
   - `created_at`, `updated_at`: timestamps

3. **`room_status_history`**:
   - `id`: PK
   - `room_id`: FK `rooms.id`
   - `from_status`: string
   - `to_status`: string
   - `changed_by`: FK `users.id`
   - `reason`: string
   - `created_at`: timestamptz

4. **`rate_plans`**:
   - `id`: PK (`ep_standard`, `cp_breakfast`)
   - `name`: e.g. "European Plan (Room Only)", "Continental Plan (Breakfast)"
   - `code`: varchar(20)
   - `is_active`: boolean

5. **`tax_rates`** (Effective-dated, never hard-coded, marked `"CONFIRM WITH CA"`):
   - `id`: PK
   - `category`: `room_accommodation`
   - `slab_min_paise`: integer (e.g. 0)
   - `slab_max_paise`: integer (e.g. 750000)
   - `rate_percent`: numeric/integer (12% below ₹7,500, 18% above — *CONFIRM WITH CA*)
   - `effective_from`: timestamptz
   - `effective_to`: timestamptz nullable

6. **`guests`** (Minimal for booking):
   - `id`: PK
   - `full_name`: varchar(100)
   - `mobile`: varchar(15)
   - `email`: varchar(100) nullable

7. **`reservations`**:
   - `id`: PK (e.g. `RES-20261128-001`)
   - `guest_id`: FK `guests.id`
   - `status`: enum (`held`, `confirmed`, `checked_in`, `checked_out`, `cancelled`)
   - `booked_by`: FK `users.id` (reception or online booking)
   - `created_at`, `updated_at`: timestamptz

8. **`reservation_rooms`**:
   - `id`: PK
   - `reservation_id`: FK `reservations.id`
   - `room_id`: FK `rooms.id`
   - `check_in_date`: date (YYYY-MM-DD)
   - `check_out_date`: date (YYYY-MM-DD)
   - `rate_per_night_paise`: integer
   - `gst_rate_percent`: integer
   - `status`: enum (`held`, `confirmed`, `checked_in`, `checked_out`, `cancelled`)
   - *Double Booking Prevention:* In Postgres, `EXCLUDE USING gist (room_id WITH =, daterange(check_in_date, check_out_date, '[)') WITH &&) WHERE (status IN ('held', 'confirmed', 'checked_in'))`. In the local dev client, transactional interval-overlap validation enforces the exact same rule.

9. **`booking_holds`**:
   - `id`: PK
   - `room_id`: FK `rooms.id`
   - `stay_start`: date
   - `stay_end`: date
   - `expires_at`: timestamptz (default 15 minutes for checkout/reception reservation locks)

---

## 3. Room Status Transition Rules (Server-Enforced & Logged)
- **`available`**: Click allows **"Start Check-in"**, or manual status changes to `dirty`, `maintenance`, `blocked`.
- **`occupied`**: **LOCKED**. Cannot be manually changed to clean/dirty/blocked! Only allowed actions:
  - Check-out & Settle Bill
  - Order Food (POS)
  - Request Housekeeping Cleaning
- **`dirty`**: Shows status buttons (`available` / `maintenance` / `blocked`). Marking clean transitions it back to `available`.
- **`maintenance` & `blocked`**: Shows unblock or mark clean buttons.
- Every status change logs to `room_status_history` and `audit_logs` with who, before, after, and reason.

---

## 4. API Endpoints (`apps/api`)

### Rooms & Inventory
- `GET /api/v1/rooms` — Lists all 16 rooms with floor grouping, current status, rate, active guest if occupied.
- `PATCH /api/v1/rooms/:id/status` — Server-enforced state transition with validation.
- `GET /api/v1/rooms/dashboard-summary` — Occupancy %, pending check-ins, pending departures, revenue today.

### Availability & Rates
- `POST /api/v1/reservations/quote` — Input: check-in, check-out, room count, room type. Calculates nights, base price, tax from `tax_rates`, and total paise.
- `POST /api/v1/reservations/search-availability` — Returns all free rooms for a date range without overlaps.
- `POST /api/v1/reservations` — Transactional reservation creation with concurrency check.
- `POST /api/v1/reservations/:id/cancel` — Cancels a reservation and frees room dates.

---

## 5. Frontend Dashboard (`apps/web`)

Recreates the reference prototype UI with Coastal View design system:
1. **Operational Overview Cards:**
   - Occupancy % (e.g. `2/16 = 12%`)
   - Pending Check-ins
   - Pending Departures
   - Revenue Today (formatted in Indian currency `₹X,XXX.XX`)
2. **Gradient Module Action Tiles:**
   - Check-in, Check-out, Reservations, Housekeeping, Restaurant POS, WhatsApp, Rooms, Staff, Floors, Reports, Settings, Expenses.
3. **Interactive Floor View (16 Rooms across 2 Floors):**
   - 1st Floor: Rooms 101-108
   - 2nd Floor: Rooms 201-208
   - Room color chips: Available (Green `#17583a`), Occupied (Blue `#2f6fc9`), Dirty (Red `#d4343a`), Maintenance (Orange `#d97a14`), Blocked (Muted `#7a808a`).
   - Filter buttons: `All 16`, `Available`, `Occupied`, `Dirty`, `Maintenance`, `Blocked`.
4. **Room Action Dialog:**
   - Clicking an available room opens Quick Actions / Check-in.
   - Clicking an occupied room displays current guest summary, room tariff, and locked guard message with action buttons: *Check Out Guest*, *Order Food*, *Request Cleaning*.
5. **Going to Vacate Rooms Widget:**
   - Shows active departures scheduled for today with quick checkout button.
6. **Quick Room Status Changer:**
   - Select room dropdown with quick-action status updater.

---

## 6. Testing & Quality Verification Suite
1. **Concurrency Test:** Simulating 20 simultaneous bookings for the last remaining room guarantees exactly 1 success and 19 failures.
2. **Double Booking Rejection:** Overlapping stay dates fail validation.
3. **Same-day Turnover:** Checkout on date X allows check-in on date X (standard `[)` half-open interval).
4. **Manual Status Lockout:** Attempting to manually change an occupied room to available/dirty returns a 400 Bad Request error.
5. **Audit Logging:** Room status transitions write to `room_status_history` and `audit_logs`.

---

*Awaiting your review and **`go`** to begin building Stage 1.*
