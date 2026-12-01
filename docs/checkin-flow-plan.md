# Comprehensive Check-In Flow Fix & Redesign Plan

> **Scope:** Fix duplicate room bug, streamline dashboard-to-checkin workflow, consolidate the on-screen guest registration form, implement interactive auto-crop & OCR scanning with under-18 safety alerts, dual checkout pathways (Save vs Bill Now), and lead-guest checkout billing integration.

---

## 1. PART 1: Bug Analysis & Root Cause with Concrete Evidence (Duplicate Room Bug)

### 1.1 Symptom
When a receptionist clicks **Room 104** on the dashboard, the check-in screen opens with **Room 104 listed twice** in the Allocated Rooms table (*"2 Rooms Allocated"*), doubling the room count, nightly tariffs, GST, and group total.

---

### 1.2 Root Cause Evidence

#### Evidence A: React StrictMode Double-Mount with Stale State Closure
- **Files:** `apps/web/src/main.tsx` (lines 6–10) & `apps/web/src/pages/CheckInPage.tsx` (lines 43–72, 74–126)
- In `main.tsx`, `<React.StrictMode>` is enabled. In development mode, React deliberately mounts, unmounts, and remounts components to detect side effects.
- In `CheckInPage.tsx`, `useEffect` executes an asynchronous fetch:
  ```tsx
  useEffect(() => {
    const init = async () => {
      const res = await fetch("/api/v1/rooms");
      const data = await res.json();
      const allRooms = data.rooms || [];
      const navState = location.state as any;
      if (navState?.preSelectedRoomId) {
        const preRoom = allRooms.find(r => r.id === navState.preSelectedRoomId);
        if (preRoom && preRoom.status === "available") {
          addRoomToAllocation(preRoom); // <-- Called on each mount
        }
      }
    };
    init();
  }, [location.state]);
  ```
- Look at `addRoomToAllocation`:
  ```tsx
  const addRoomToAllocation = (room: RoomDTO) => {
    if (allocations.some(a => a.roomId === room.id)) return; // Stale closure!
    const newAlloc = { ... };
    setAllocations(prev => [...prev, newAlloc]);
  };
  ```
- **The Stale Closure Bug:** When both asynchronous runs of `init()` fire in StrictMode, both fetch requests resolve while `allocations` in the initial closure is empty (`[]`). 
  - Execution 1 checks `allocations.some(...)` against `[]` (evaluates `false`) $\rightarrow$ queues `setAllocations(prev => [...prev, Room104])`.
  - Execution 2 also checks `allocations.some(...)` against the closed-over initial `[]` (evaluates `false`) $\rightarrow$ queues `setAllocations(prev => [...prev, Room104])`.
  - When React processes the queue, `prev` already contains Room 104 from run 1, and run 2 appends Room 104 a second time!

#### Evidence B: Array Mutation Without Functional Deduplication
- `setAllocations(prev => [...prev, newAlloc])` performs an unconditional array append.
- Because the deduplication check was performed outside the `setAllocations(prev => ...)` functional updater, concurrent state updates or rapid clicks bypass the check completely.
- In `RoomPickerModal.tsx` (`onConfirm`), it loops over picked rooms:
  ```tsx
  for (const room of pickedRooms) {
    addRoomToAllocation(room);
  }
  ```
  Each iteration reads the same stale `allocations` reference from the parent render.

#### Evidence C: Backend Missing Batch Deduplication & Duplicate Guard
- **File:** `apps/api/src/db/client.ts` (`completeCheckin`, lines 852–870)
- In `completeCheckin(allocations, ...)`:
  ```ts
  for (const alloc of allocations) {
    const room = this.findRoomById(alloc.roomId);
    if (!room) throw new Error(...);
    if (room.status !== "available") throw new Error(...);
    if (!this.isRoomAvailableForStay(room.id, alloc.checkInDate, alloc.checkOutDate)) throw new Error(...);
  }
  ```
- If an array containing duplicate room IDs (e.g. `[ { roomId: 'rm_104' }, { roomId: 'rm_104' } ]`) is submitted:
  - Iteration 1 checks `isRoomAvailableForStay('rm_104')` $\rightarrow$ passes (`true`), because stay records haven't been inserted yet.
  - Iteration 2 checks `isRoomAvailableForStay('rm_104')` $\rightarrow$ also passes (`true`), because the loop hasn't committed stays yet.
  - Both stays are created for Room 104 under the same group booking!
- There was no check for unique `roomId` values across the incoming batch, and no atomic exclusion lock during the batch check.

#### Evidence D: Dual Status Banners & Missing Inline Field Errors
- **File:** `apps/web/src/pages/CheckInPage.tsx` (lines 353–362)
  ```tsx
  {errorMsg && <div className="bg-[#fde8e8] text-[#b42323] p-3 ...">{errorMsg}</div>}
  {successMsg && <div className="bg-[#e3f7ec] text-[#0a7a3d] p-3 ...">{successMsg}</div>}
  ```
- If a success message was set upon room pre-selection, and then validation fails upon check-in attempt, both banners could render simultaneously.
- Validation errors like *"Room 104: Guest full name and mobile are required"* appeared as a detached top banner instead of highlighting the exact input field with an inline red border, assistive error text, automatic scroll-into-view, and keyboard focus.

---

### 1.3 Fix Architecture for Part 1
1. **Frontend Allocation List Idempotency:**
   - Store allocations keyed by `roomId` (or ensure functional deduplication in `setAllocations`):
     ```tsx
     setAllocations(prev => {
       const exists = prev.some(a => a.roomId === room.id);
       if (exists) {
         setHighlightedRoomId(room.id); // Highlight existing row
         return prev;
       }
       return [...prev, newAlloc];
     });
     ```
   - If a room already exists in the allocation list, adding it again will not duplicate it; it will smoothly scroll to that room's section and trigger a momentary highlight animation (`ring-2 ring-[#14307a]`).
2. **Server-Side Batch Deduplication & Exclusion Enforcement:**
   - In `apps/api/src/modules/checkin/checkin.router.ts` & `apps/api/src/db/client.ts`:
     - Validate that all `roomId`s in `allocations` are distinct:
       ```ts
       const roomIds = allocations.map(a => a.roomId);
       if (new Set(roomIds).size !== roomIds.length) {
         throw new Error("Duplicate room in check-in request: each room can only be allocated once.");
       }
       ```
     - Enforce active stay exclusion constraint: verify room is available and not currently active in another stay. Return HTTP 409 Conflict with descriptive message.
3. **Single Status Banner & Inline Field Validation:**
   - Manage status messages as a single mutually-exclusive state:
     `statusMessage: { type: 'success' | 'error'; text: string } | null`.
   - Remove the generic top banner for field errors.
   - Implement field-level validation errors:
     - Full Name input: `nameError` ("Full name is required").
     - Mobile input: `mobileError` ("Enter a valid 10-digit mobile number").
     - On submit failure, find first invalid input element via `ref`, call `element.scrollIntoView({ behavior: 'smooth', block: 'center' })` and `element.focus()`.

---

## 2. PART 2: Clicking a Room Starts Check-In

### 2.1 Dashboard Interaction Logic
- In `DashboardPage.tsx`:
  - When an receptionist clicks an **`available`** room (e.g. Room 104):
    - Navigates immediately to `/checkin` with `{ state: { preSelectedRoomId: room.id, preSelectedRoomNumber: room.roomNumber } }`.
    - No intermediate status modal is required for available rooms; check-in starts immediately.
  - When an **`occupied`** room is clicked:
    - Stays locked: opens Room Details / Check-out / POS action modal. Cannot start check-in.
  - When a **`dirty`**, **`maintenance`**, or **`blocked`** room is clicked:
    - Check-in cannot be selected.
    - Displays status modal with contextual actions (e.g. "Mark Clean & Ready" for dirty rooms, "View Maintenance Status").
- In `CheckInPage.tsx`:
  - The pre-selected room is added exactly once on mount.
  - Extra rooms can only be added using the **unified visual room picker** (`RoomPickerModal`).
  - No free-text room number inputs anywhere in the application.

---

## 3. PART 3: Registration Form (Unified On The Same Screen)

### 3.1 Single-Screen Layout Hierarchy
Instead of burying occupant details inside a secondary "Setup" modal dialog, the Check-In page will feature a unified, streamlined registration form directly on the screen:

```
┌────────────────────────────────────────────────────────────────────────┐
│  Guest Check-in                                   [ Choose / Add Rooms ]│
├────────────────────────────────────────────────────────────────────────┤
│  [1. Scan ID] ── [2. Verify Details] ── [3. Advance Entered] ── [4. Done] │
├────────────────────────────────────────────────────────────────────────┤
│  ROOM ALLOCATION & TARIFF                                              │
│  Room 104 (Deluxe) · Base Tariff: ₹2,500/night                         │
│  Rent per Night: [ ₹ 2,500 ] (Rate Plan: Standard) [Override Tariff 🔒] │
│  Dates: [ 28/11/2026 ] to [ 29/11/2026 ] (1 Night)                     │
│  Pax: Adults [ 2 ▼ ]  Children [ 1 ▼ ]  Total: 3 Guests               │
├────────────────────────────────────────────────────────────────────────┤
│  LEAD GUEST (Bill Customer)                                            │
│  Full Name *: [ Rahul Sen            ]  Mobile *: [ 9830012345        ]│
│  Email:       [ rahul@example.com    ]  Standard Rate: ₹2,500/night    │
│  [🔍 Search Returning Guest: Mobile / Name / ID]                       │
├────────────────────────────────────────────────────────────────────────┤
│  GUESTS TABLE (3 Guests)                                               │
│  #  Role   Name        DOB (dd/mm/yyyy) Age Gender Nationality ID Photo ID Type ID Number Actions│
│  1  Lead   Rahul Sen   14/05/1990        36  Male   Indian      [IMG]   DL      •••0001   [Scan] │
│  2  Adult  Priya Sen   22/08/1992        34  Female Indian      [IMG]   Voter   •••9871   [Scan] │
│  3  Child  Aarav Sen   10/11/2018         8  Male   Indian      —       —       —         [Link] │
├────────────────────────────────────────────────────────────────────────┤
│  SUMMARY & PAYMENT                                                     │
│  Room Charges: ₹2,500 · GST (12%): ₹300 · Total: ₹2,800                │
│  Advance Paid: [ ₹ 1,000 ]  Mode: [ Cash | UPI | Card ]  Balance: ₹1,800│
│  [ 💾 Save Check-in (Bill Later) ]      [ 🧾 Check-in & Bill Now ]     │
└────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Lead Guest & Tariff Override Rules
1. **Lead Guest Details:**
   - Full Name (required, trimmed, min 2 chars).
   - Mobile (required, Indian format: `/^[6-9]\d{9}$/` or standard E.164 international format).
   - Email (optional, validated with email regex).
   - Number of Adults (min 1) and Children (min 0).
2. **Rent Per Night & Override Controls:**
   - Sourced automatically from the Room Type's active rate plan.
   - Display the room's standard rate next to the input field (`Standard Tariff: ₹X,XXX`).
   - Editing the rent requires manager permission.
   - If changed, a modal prompt requires a mandatory override reason (e.g. "Corporate discount approved by owner").
   - Changes are audit-logged (`action: "room_rate:override"`) recording user ID, old rate, new rate, and reason.
3. **Guests Table Generation:**
   - Rows are dynamically managed based on the selected Adults and Children counts:
     - Row 1 is always the **Lead Guest** (Adult).
     - Extra adult rows: `Adult`.
     - Extra children rows: `Child`.
   - Each row fields:
     - `role`: "Lead" | "Adult" | "Child"
     - `fullName`: text
     - `dob`: date of birth (`dd/mm/yyyy`)
     - `age`: auto-computed (read-only)
     - `gender`: "Male" | "Female" | "Other"
     - `nationality`: "Indian" | "Foreign"
     - `idType`: "Driving License" | "Voter ID" | "Passport" | "Other" (No Aadhaar)
     - `idNumber`: masked representation
     - `idPhotoCropped`: thumbnail preview
     - `linkedAdult`: required for minors
   - Manager can reassign the Lead Guest to another adult occupant before check-out with an audit-logged reason.
4. **Returning Guest Auto-Fill:**
   - Search by mobile, name, or ID number (existing `/api/v1/checkin/search-guest` endpoint).
   - Selecting a returning guest populates Lead Guest fields and Row 1 instantly.

---

## 4. PART 4: ID Scan with Auto-Fill and Auto-Crop

### 4.1 Camera Capture Component (`CameraScanner.tsx`)
- Immediate camera activation using `navigator.mediaDevices.getUserMedia`:
  - `facingMode: { ideal: "environment" }` on mobile devices; `facingMode: "user"` on PC/desktop.
  - Video resolution: ideal 1920x1080 / 1280x720.
  - Camera switch toggle button (Flip front/back).
  - Torch toggle button (using `track.applyConstraints({ advanced: [{ torch: true }] })` where supported).
  - High-contrast visual framing guide overlay with card aspect ratio (85.6mm x 53.98mm, ID-1 standard ~1.586).
  - Manual shutter button and live preview retake.
  - File upload fallback button with drag-and-drop / file selector.
  - HTTPS enforcement: display clear instructional warning if loaded over insecure HTTP where `getUserMedia` is blocked by modern browsers.

### 4.2 Auto-Crop & Perspective Correction
1. **Edge Detection & Corner Quadrangle:**
   - When a photo is snapped or uploaded, document edge detection identifies the four corners of the ID card.
   - An interactive canvas overlay renders the 4 detected corners with draggable touch/mouse handles ($P_0$: Top-Left, $P_1$: Top-Right, $P_2$: Bottom-Right, $P_3$: Bottom-Left).
   - Staff can fine-tune the corner handles if edge detection misses slightly.
2. **Perspective Warp & Straightening:**
   - Using standard 2D projective transformation (homography matrix / quadrilateral perspective warp onto a clean rectified canvas of $856 \times 540$ px).
   - Produces a crisp, straightened, high-contrast document card.
3. **Storage & ID Vault:**
   - Both the **original raw capture** and the **cropped rectified image** are preserved.
   - Sent to server endpoint `POST /api/v1/checkin/scan-id`.
   - Stored in server's private ID vault (`apps/api/vault/stays/YYYY-MM-DD/...`).
   - Only the cropped image URL is referenced in the UI.

### 4.3 OCR Auto-Fill & Confidence Handling
1. **OCR Data Extraction (Pluggable Mock/Provider):**
   - Extracts:
     - `name`: string, confidence: $0.0 - 1.0$
     - `dob`: string (`dd/mm/yyyy`), confidence: $0.0 - 1.0$
     - `idType`: string, confidence: $0.0 - 1.0$
     - `idNumber`: string, confidence: $0.0 - 1.0$
     - `gender`: "Male" | "Female" | "Other"
     - `address`: string (if present)
2. **Confidence Enforcement:**
   - Auto-fills the corresponding guest row and marks each field with a green `"from ID"` badge.
   - If confidence $< 0.8$ or any field is unreadable:
     - The field is highlighted with an amber border: *"Low confidence — please verify and type"*.
     - Staff must manually confirm or correct the field. System never silently accepts low-confidence fields.
3. **Date of Birth & Age Computation:**
   - Date format: strict `dd/mm/yyyy`.
   - Age is **always** computed from the Date of Birth relative to the **check-in date in Indian Standard Time (IST, UTC+5:30)**.
   - Birthday-today edge case handled accurately:
     $$\text{Age} = \text{CheckInYear} - \text{DOBYear} - (\text{CheckInMonth, Day} < \text{DOBMonth, Day} \;?\; 1 : 0)$$
   - Staff cannot manually type an arbitrary age to bypass date calculation.
4. **Name Mismatch Guard:**
   - Compare OCR name with typed name using token similarity / Levenshtein distance.
   - If difference $> 40\%$, display a warning modal:
     *"Scanned ID Name ('Rahul Kumar Sen') differs from Typed Name ('Rahul Sen'). Which would you like to keep?"*
     [ Keep Typed Name ] [ Use ID Name ]
5. **Security & Privacy:**
   - ID numbers encrypted on server (AES-256) and masked in all UI responses (`••••••••1234`).
   - Aadhaar capture is explicitly disabled (`// TODO: Aadhaar capture disabled pending legal advice`).

---

## 5. PART 5: Under-18 Alert & Minor Protection Policy

### 5.1 Blocking Alert Dialog
When a guest's computed age from DOB is $< 18$:
- Instantly trigger a modal dialog (blocking user interaction until resolved):
  ```
  ┌──────────────────────────────────────────────────────────────┐
  │  ⚠️ Minor Guest Detected (Age: 16 · Born: 14/10/2010)       │
  ├──────────────────────────────────────────────────────────────┤
  │  This guest is under 18 years of age.                        │
  │  Please select how you wish to proceed:                      │
  │                                                              │
  │  (a) [ Mark as Child & Link to Adult in Room 104 ]           │
  │  (b) [ Re-scan / Correct Date of Birth           ]           │
  │  (c) [ Cancel Guest                              ]           │
  └──────────────────────────────────────────────────────────────┘
  ```

### 5.2 Minor Rules Enforcement
> *Marked in code: `// TODO: CONFIRM WITH LAWYER / local police rules`*

1. **Lead Guest Restriction:** A minor can **never** be the Lead Guest. If user attempts to set a minor as lead guest, the form blocks submission with: *"A minor cannot be the primary/lead guest on a stay."*
2. **Adult Accompaniment Rule:** Every room containing a minor must have at least one adult with a verified, scanned ID.
3. **All-Minor Booking Block:**
   - A check-in where all guests in the room or booking are under 18 is strictly blocked by default.
   - Manager Override: Can only be unlocked by a user with manager/owner role entering:
     - Written justification reason
     - Verified guardian contact name and phone number
     - Audit logged with flag: `minor_unaccompanied_override`.
4. **Under-12 ID Exemption:**
   - Children under 12 (configurable setting: `minor_id_exemption_age = 12`):
     - No ID card photo or ID number required.
     - Date of birth and linked adult are still mandatory.
5. **Visual Indicators:**
   - Display an amber/red **"Under 18"** badge next to the guest's name in the table and on the checkout guest list.

---

## 6. PART 6: Save Check-In vs Check-In & Bill Now

### 6.1 Two Final Action Buttons

```
┌────────────────────────────────────────────────────────────────────────┐
│  [ 💾 Save Check-in (Bill Later) ]       [ 🧾 Check-in & Bill Now ]    │
└────────────────────────────────────────────────────────────────────────┘
```

#### Button 1: "Save Check-in" (Bill Later)
- Validates all guest details, ID attachments, and room availability.
- Executes check-in transaction in **one atomic operation**:
  - Creates `GroupBookingRecord`
  - Creates `StayRecord` for each allocated room
  - Creates `StayOccupantRecord` for each guest
  - Updates Room status to `occupied`
  - Initializes the Room Folio for recurring food, beverage, and service charges.
- Payment: No immediate payment required (advance is optional; if entered, recorded as credit on folio).
- Navigation: Displays clear success toast/modal with Stay Number (e.g. `STY-20261128-104-412`) and returns to the Dashboard with room shown as `occupied`.

#### Button 2: "Check-in & Bill Now"
- Executes the identical atomic transaction as Button 1.
- Takes the advance or full payment (Cash, UPI, Card).
- Records the payment transaction in the ledger.
- Generates and launches:
  - Advance Payment Receipt
  - Guest Registration Card (GRC) print sheet.
- Navigation: Displays success banner with Stay Number and returns to Dashboard with room shown as `occupied`.

### 6.2 4-Step Checklist Strip Live Sync
The top checklist strip updates dynamically in real-time as fields are filled:
1. `Step 1: Scan ID` $\rightarrow$ Turns green with ✔ when all required adults have scanned IDs attached.
2. `Step 2: Verify details` $\rightarrow$ Turns green with ✔ when all guests have valid names, mobiles, DOBs, and roles.
3. `Step 3: Advance entered` $\rightarrow$ Turns green with ✔ if advance amount is entered (optional if Save Check-in).
4. `Step 4: Complete check-in` $\rightarrow$ Active upon final confirmation.

---

## 7. PART 7: Check-Out Bill Shows The Lead Guest

### 7.1 "Bill To" Customer Rules
- On the Check-Out screen, Folio, and Final GST Tax Invoice:
  - **"Bill To" Customer:** Exactly **ONE** customer name: the **Lead Guest** (the primary guest from the stay).
  - Under-18 guests are **never** selected or selectable as the Bill To customer.
- **"Also Staying" Section:**
  - Lists the names of all accompanying guests in that room/group without exposing their private ID numbers.
- **Itemized Folio Aggregation:**
  - Room charges (nights $\times$ net rate)
  - Restaurant & KOT items charged to the room
  - Extra amenities & services
  - Less advance paid
  - Net balance payable.
- **Corporate / Company Billing:**
  - Manager can toggle "Bill to Company" before checkout, specifying Company Name and Company GSTIN.
  - The change is audit-logged (`action: "invoice_bill_to:company_override"`).

---

## 8. Comprehensive Test Suite Plan

### 8.1 API & Unit Tests (`apps/api/test/stage2-checkin.test.ts` & new test files)
1. **Idempotency & Duplicate Room Prevention:**
   - Submitting an allocation payload with duplicate `roomId` (e.g. `[104, 104]`) is rejected with HTTP 409 / 400.
   - Concurrent check-in requests for Room 104: exactly 1 succeeds (201), the second receives 409 Conflict.
2. **Age Calculation & Edge Cases:**
   - Test DOB on check-in date (birthday today) in IST timezone $\rightarrow$ exact integer age computed.
   - Test guest aged 17 years 364 days $\rightarrow$ returns age 17 and triggers minor rule.
   - Test guest aged 18 years 0 days $\rightarrow$ returns age 18 and classified as adult.
3. **Minor Policy Enforcement:**
   - Attempting to check in a minor as Lead Guest $\rightarrow$ rejected.
   - Room with all minors without manager override $\rightarrow$ rejected.
   - Room with all minors with manager override and guardian contact $\rightarrow$ succeeds, audit log verified.
   - Child under 12 without ID photo $\rightarrow$ allowed.
4. **Save Check-in vs Check-in & Bill Now:**
   - "Save Check-in" creates stay with 0 payment, folio initialized.
   - "Check-in & Bill Now" creates stay and records payment in ledger.
5. **Checkout Folio & Lead Guest Billing:**
   - Folio for stay with multiple occupants shows Lead Guest as `customerName`, other guests under occupants.
   - Final invoice renders Lead Guest name and excludes minor names from "Bill To".

### 8.2 Frontend Component & E2E Playwright Tests
1. **Frontend Unit Tests:**
   - Room 104 clicked on floor plan $\rightarrow$ pre-selected in CheckInPage exactly once.
   - Adding Room 104 again via picker $\rightarrow$ does not duplicate row; triggers highlight.
   - Validation failure $\rightarrow$ focuses and scrolls to exact input field; no dual error/success banners.
2. **Playwright Mobile E2E Test (`tests/e2e/checkin-flow.spec.ts`):**
   - Configured at phone viewport (`390x844`, iPhone 12/13/14 size).
   - Steps:
     1. Login as reception staff.
     2. Click Room 104 on dashboard.
     3. Verify Check-in page opens with Room 104 allocated once.
     4. Enter lead guest name and mobile.
     5. Perform mock ID scan $\rightarrow$ verify cropped preview and auto-filled details.
     6. Set guest DOB to minor $\rightarrow$ verify blocking dialog appears.
     7. Select "Mark as Child & Link to Adult".
     8. Click "Save Check-in" $\rightarrow$ verify success toast and return to dashboard with Room 104 now marked `occupied`.

---

## 9. Implementation Roadmap & Affected Files

| Step | File / Component | Changes to Make |
|------|------------------|-----------------|
| 1 | `packages/shared/src/index.ts` | Update `GuestOccupantInput`, `CheckinRoomAllocation`, add `idPhotoCroppedUrl`, `dob`, `linkedAdultGuestId`, `isUnder18`, confidence types. |
| 2 | `apps/api/src/db/client.ts` | Enforce duplicate room batch rejection, atomic exclusion constraint, age derivation from check-in date IST, minor lead rejection, manager minor override logging. |
| 3 | `apps/api/src/modules/checkin/checkin.router.ts` | Add OCR mock provider with confidence scores, document edge detection mock, vault storage for original & cropped images. |
| 4 | `apps/web/src/pages/DashboardPage.tsx` | Clicking an available room navigates directly to `/checkin` with `preSelectedRoomId`; locked rooms remain guarded. |
| 5 | `apps/web/src/pages/CheckInPage.tsx` | Fix double-mount stale closure with functional updater and room-keyed idempotency; embed single-screen registration form; field-level inline error scroll & focus; Save Check-in vs Check-in & Bill Now actions. |
| 6 | `apps/web/src/components/ui/CameraScanner.tsx` | Add auto-crop quadrilateral canvas with draggable 4 corners, facingMode switch, torch, framing guide, upload fallback, HTTPS detection. |
| 7 | `apps/web/src/components/ui/Under18Modal.tsx` | New blocking alert dialog for minor guests with three choice actions. |
| 8 | `apps/web/src/components/ui/CheckOutModal.tsx` & `FinalInvoiceModal.tsx` | Ensure "Bill To" displays exclusively the Lead Guest; "Also staying" lists other occupants without ID numbers; company billing support. |
| 9 | `apps/api/test/stage2-checkin.test.ts` & `apps/api/test/checkin-flow.test.ts` | Unit & API tests for all Part 1–7 requirements. |
| 10 | `tests/e2e/checkin-mobile.spec.ts` | Phone-sized Playwright E2E test verifying full flow. |

---

## 10. Summary of Plan Readiness
This plan completely solves the duplicate-room symptom with concrete root-cause evidence, implements strict room idempotency on both client and server, redesigns the check-in form into a clean single screen, equips ID scanning with interactive auto-cropping and OCR confidence checks, secures minor guests with blocking alerts, provides dual completion pathways, and enforces lead-guest bill attribution at checkout.

*Awaiting your "go" to proceed with implementation.*
