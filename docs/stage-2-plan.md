# Stage 2: Guests, Camera ID Scan and Check-in — Plan

Per the build guide:
> *"STAGE 2: Guests, camera scan, ID vault and check-in. Plan first, then wait for 'go'."*

---

## 1. Overview & Workflow

The Guest Check-in flow replicates the prototype design from `coastal-view-reception.html`:
1. **Top Control Bar:**
   - Guest search by mobile no. or name with **"Get Data"** button to auto-populate returning guest profiles.
   - **"Choose / Add Rooms"** button to pick from available rooms among the 16 rooms across 2 floors.
   - **"Close Window"** button to reset and return to the main dashboard.
2. **4-Step Checklist Strip:**
   - `[✔/○] 1. Scan ID`
   - `[✔/○] 2. Verify details`
   - `[✔/○] 3. Advance entered`
   - `[✔/○] 4. Complete check-in`
3. **Multi-Room Group Allocation Table:**
   - Columns: `ROOM`, `RENT/NIGHT`, `DISCOUNT`, `FINAL RENT`, `GST`, `LEAD GUEST`, `GUESTS`, `CHECK-IN`, `CHECKOUT`, `NIGHTS`, `ID PROOF`, `EXTRA`, `ACTION`.
   - Per-room action buttons:
     - **Setup**: Opens room allocation modal to configure rent, discount (% or ₹), GST mode (inclusive/exclusive), dates, extra bed charges, and occupants.
     - **Change Room**: Switch room with another available room on either floor.
     - **DEL**: Remove room from allocation.
   - Group Total yellow bar: summaries of room counts, net rent, extra charges, GST, and bold **GROUP TOTAL**.
4. **Finalize Check-in & Payment (Right Panel):**
   - Charge breakdowns (Room charges, extra charges, GST, Total Amount).
   - Advance / Paid input with **"Full"** button.
   - Payment mode selector (**Cash**, **UPI**, **Card**).
   - Balance Due indicator.
   - Action buttons:
     - **✔ Complete Check-in & Bill**
     - **Preview Bill**
     - **Print GRC** (Guest Registration Card)
     - **WhatsApp Welcome** button

---

## 2. Live Camera ID Scanner & ID Vault

### Scanner Behaviour (`getUserMedia`)
- **Direct Camera Activation:** Clicking **Scan** opens the device camera immediately on both desktop webcam and mobile browsers using `navigator.mediaDevices.getUserMedia`.
- **Hardware Selection:** Uses `facingMode: 'environment'` (rear camera) on mobile devices and default webcam on desktop, with a camera flip button.
- **Framing Guide & Live Preview:** Displays overlay guidelines for ID cards / passport documents.
- **Capture & Compression:** Captures frame to HTML Canvas, compresses client-side to JPEG.
- **Fallbacks:** Handles camera permission denied, non-HTTPS environments, and devices without cameras cleanly with an immediate file-upload fallback (`<input type="file" accept="image/*">`).

### Private ID Vault & OCR Provider
- Captured images uploaded to private ID vault with structured path:
  `ID-Vault/{YYYY-MM-DD}/Room{roomNumber}_{GuestName}_{timestamp}.jpg`.
- **Pluggable OCR Interface:** Analyzes document and extracts `name`, `age`, `gender`, `idNumber`.
  - If `idNumber` matches an existing guest in database: flags as **Returning Guest** (with past visit count) and auto-fills profile.
  - If new: auto-fills fields with a badge: *"New guest – details read from ID (staff must verify)"*.
- **Data Protection & Legal Compliance:**
  - ID numbers are encrypted at rest and masked in UI (e.g. `DL-WB-••••••0001`).
  - *No Aadhaar capture* (marked pending legal advice per guideline rule #10).
  - Short-lived signed links for viewing document images; all document views are audit-logged.
  - Foreign guests require passport & visa details and automatically spawn a **Form C pending compliance task**.

---

## 3. Database Entities & Models (Stage 2)

1. **`guest_profiles`**:
   - `id`: PK
   - `full_name`: varchar(100)
   - `mobile`: varchar(15) INDEX
   - `age`: integer
   - `gender`: `Male` | `Female` | `Other`
   - `nationality`: `Indian` | `Foreign`
   - `id_type`: `Driving License` | `Voter ID` | `Passport`
   - `id_number_encrypted`: text
   - `id_number_masked`: varchar(50)
   - `visits_count`: integer (default 1)
   - `created_at`, `updated_at`: timestamps

2. **`guest_documents`**:
   - `id`: PK
   - `guest_id`: FK `guest_profiles.id`
   - `file_path`: varchar(255)
   - `doc_type`: `id_front` | `id_back` | `passport` | `visa`
   - `uploaded_by`: FK `users.id`
   - `retention_until`: timestamptz
   - `created_at`: timestamptz

3. **`group_bookings`**:
   - `id`: PK (`GRP-YYYYMMDD-XXXX`)
   - `lead_guest_id`: FK `guest_profiles.id`
   - `advance_paid_paise`: integer
   - `payment_mode`: `Cash` | `UPI` | `Card`
   - `created_at`: timestamptz

4. **`stays`**:
   - `id`: PK (`STY-YYYYMMDD-XXXX`)
   - `group_booking_id`: FK `group_bookings.id`
   - `room_id`: FK `rooms.id`
   - `room_number`: varchar(10)
   - `rent_per_night_paise`: integer
   - `discount_value`: integer
   - `discount_type`: `%` | `₹`
   - `gst_inclusive`: boolean
   - `gst_percent`: integer
   - `check_in_date`: date
   - `check_out_date`: date
   - `bed_charge_paise`: integer
   - `bed_charge_mode`: `fixed` | `daily`
   - `status`: `active` | `checked_out`

5. **`stay_occupants`**:
   - `id`: PK
   - `stay_id`: FK `stays.id`
   - `guest_profile_id`: FK `guest_profiles.id`
   - `role`: `Lead` | `Adult` | `Child`

6. **`compliance_tasks`**:
   - `id`: PK
   - `type`: `form_c` | `document_verification`
   - `stay_id`: FK `stays.id`
   - `guest_id`: FK `guest_profiles.id`
   - `status`: `pending` | `completed`
   - `notes`: text

---

## 4. API Endpoints (`apps/api`)

- `GET /api/v1/guests/search?query=...` — Search returning guests by mobile or name.
- `POST /api/v1/guests/ocr-scan` — Upload document image, store in private ID vault, perform OCR extraction, and return parsed fields with returning guest check.
- `POST /api/v1/checkin/complete` — Transactional multi-room group check-in:
  - Validates all occupants, stay dates, and ID attachments.
  - Updates room statuses to `occupied` atomically.
  - Saves advance payment into group booking ledger.
  - Automatically creates Form C task for foreign guests.
  - Returns check-in summary and invoice/GRC snapshot document.
- `GET /api/v1/checkin/receipt/:id` — Generates formatted printable GRC and Advance Receipt.

---

## 5. Printing & Receipts (80mm POS, A5, A4, English & Hindi)

- **Formats supported:**
  - **80mm Thermal POS slip:** Compact receipt for counter thermal printers.
  - **A5:** Half-page slip.
  - **A4:** Full-page hotel letterhead format.
- **Bilingual Support:** Language toggle for English (`EN`) and Hindi (`हिं`).
- **Documents:**
  1. **Guest Registration Card (GRC):** Hotel details, booking number, date, all room occupants with ID numbers, check-in/out dates, guest signature line.
  2. **Guest Advance Receipt:** Breakdown of room tariffs, extra charges, GST, advance amount paid, and balance due.
  3. **WhatsApp Welcome:** Generates click-to-chat WhatsApp link with personalized greeting and booking confirmation.

---

## 6. Testing Suite (Vitest)
1. **Atomic Check-in Test:** If any room in a multi-room booking fails, the entire transaction rolls back and room statuses remain unchanged.
2. **Returning Guest Auto-Match:** Booking a guest with a known mobile/ID increases their visit count and auto-fills their profile.
3. **ID Encryption & Masking:** Direct DB lookup confirms ID number is encrypted, and API returns masked string.
4. **Foreign Guest Form C Creation:** Checking in a foreign guest automatically generates a Form C compliance task.
5. **Receipt & Tax Calculation:** Calculation matches paise precision with GST inclusive/exclusive logic.

---

*Awaiting your review and **`go`** to begin building Stage 2.*
