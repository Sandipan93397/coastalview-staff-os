# Guest Portal UI Redesign & Room + Name Verification Fix Plan

**Status:** Awaiting owner `"go"` before any code changes.  
**Pre-plan snapshot:** Committed on `master` at `ecdddd9`.  
**Core invariants:** Reuse existing guest portal (`/api/v1/guest/*`), menu, cart, orders, Settings, guest sessions, alarm & routing engine, and tests. **Never** use IP addresses to identify guests. Keep the menu-first browsing flow (ask for room number and guest name only in the Place Order popup).

---

## Part 1: Room + Name Verification Diagnosis & Fix

### 1.1 Diagnostic Step First (`/dev/verify-lab` — Dev-Only, Flagged, Owner/Manager Only)
Before changing any verification logic, build a dev-only diagnostic route and UI (`/dev/verify-lab`):
- Gated behind `NODE_ENV !== "production"` (or explicit `ENABLE_DEV_VERIFY_LAB === "true"` in non-production) and `requireAuth` + `requireRole(["owner", "manager"])`.
- Input: `roomNumber`, `guestName`, optional `mobileLast4`.
- Output step-by-step trace:
  1. **Room Lookup:** Raw input, normalised room string/number, matched `rooms` row (`id`, `room_number`, `status`, type/format).
  2. **Active Stay Lookup:** Matched `stays` row (`id`, `status`, `room_id`, `room_number` type & format) or reason none found.
  3. **Stay Guests List:** Ordered guests (`leadGuest` + all `stayOccupants`, masked in logs as `R*** S**`).
  4. **Name Normalisation & Matching:** Raw vs normalised tokens for typed input and each stay guest, transliteration output (Devanagari/Bengali -> Latin), per-token edit distance / similarity scores, active Settings thresholds.
  5. **Mobile Last-4 & Cookie/Session Check:** Whether `guest_portal_require_mobile_last4` is on, last-4 match result, and cookie/session persistence state.
  6. **Final Verdict & Cause Report:** Run against current data and prove which of `(a)`–`(i)` failed before applying the fix.

### 1.2 Verification Fix Rules (Post-Diagnosis)
- **Room Normalisation:** Trim whitespace, strip leading `"room"` / `"rm"` / `"#"` prefixes, and resolve to the room's canonical `room.id` / `room.room_number` (checking both `room_id` and `room_number` on active stays so type/format mismatches never occur).
- **Name Normalisation:** Lowercase, strip honorifics/titles (`mr`, `mrs`, `ms`, `miss`, `dr`, `shri`, `smt`, `prof`, `sir`), strip punctuation and collapse extra spaces, transliterate common Hindi (Devanagari) and Bengali script characters to Latin phonetics, and support any word order + initials (`R Sen` <-> `Rahul Sen`).
- **Multi-Guest Stay Matching:** Match against **every** guest on the active stay (lead guest + co-occupants), not only the lead guest.
- **Token-Based Fuzzy Matching + Settings Thresholds:**
  - Every token typed by the guest must match a token in one stay guest's name within configurable edit-distance/similarity tolerance (from Settings).
  - Single-token (first-name-only) input is accepted **only** if that token is unique among all guests of the active stay **and** the optional last-4-digits mobile check passes when `guest_portal_require_mobile_last4` is enabled.
- **Identical Neutral Responses & Non-Silent UI:**
  - Unknown room, unoccupied room, and name mismatch return identical HTTP status, response shape, neutral message (`"We couldn’t confirm these details. You can still send your order and our team will call your room to confirm, or call reception <phone>."`), and constant-time padded latency — never revealing guest names or occupancy.
  - UI always shows `"Checking…"` -> `"Details confirmed"` or the neutral message above. Mismatch orders still submit to staff flagged `NAME MISMATCH`.
- **Abuse Limits & Persistent Verified Session:**
  - Keep per-session and per-room rate/failure limits (5-failed-attempts pause for unverified sessions, never by IP) and optional last-4 mobile check.
  - Persist verified state in `HttpOnly`, `Secure` (over HTTPS), `SameSite=Lax` host-only cookie + IndexedDB mirror so the guest stays verified across orders until checkout.
  - Store `verificationStatus` and `enteredName` on every order for staff visibility.

---

## Part 2: Mobile-First Guest Portal Redesign (360px First, Tablet & Desktop)

1. **Brand & Visual System:** Coastal View sea-and-sand palette (warm sand background, deep navy/teal headings & text, saffron/orange primary CTA), original inline SVG illustrations (wave, shell, palm, sun), logo/text from Settings, 16–20px rounded cards, soft shadows, tabular price figures (`₹1,250`), 150–200ms motion respecting `prefers-reduced-motion`, WCAG AA contrast, never color-only indicators.
2. **Header:** Compact branded hero with Settings logo, tagline `"In-room dining and guest services"`, English/Hindi toggle, and live Settings status line (`"Kitchen open until 11:00 PM"` / `"Breakfast served 7 to 11 AM"` / `"Kitchen closed, opens at …"` disabling ordering when closed).
3. **Search:** Prominent instant search input with clear (`×`) button.
4. **Sticky Category Bar:** Horizontal scrolling category chips (hidden scrollbar, edge fade hints, active category synced on scroll, tap-to-jump).
5. **Diet & Quick Filter Chips:** `Veg`, `Egg`, `Non-veg` + optional `Under ₹100` / `Quick to prepare` combining cleanly with search.
6. **Grouped Menu List:** Ordered by menu categories (`Breakfast`, `Vegetable / Dal`, `Rice / Roti / Chowmin`, `Non Veg`, `Snacks`, `Mocktail`, `Salad & Raita / Papad`, `Thali`). Cards show image or illustrated SVG placeholder, name, description/note, Indian-formatted price (`from ₹80` for variants), square-letter diet badge (`V`, `E`, `N` + accessible label), spice level icons, prep time, allergen icons, `"Popular"` / `"Chef's pick"` tags (Settings), and greyed `"Back soon"` non-orderable sold-out state.
7. **Add & Variant Sheet:** `"+ ADD"` morphs into `− 1 +` stepper after first tap. Items with variants, options, or modifiers open a bottom sheet (large radio options with prices, kitchen notes input, quantity stepper, live-total `"Add to cart"` button).
8. **Sticky Bottom Cart Bar & Cart Drawer:** Always visible (`item count`, `total`, `"View cart"`); drawer shows steppers, remove, kitchen notes, tax breakdown per Settings (inclusive/exclusive), ETA, and `"Place order"`.
9. **Place Order Popup:** Bottom sheet on phones / dialog on desktop (cart remains visible behind): numeric keypad room input, guest name, conditional last-4 mobile digits, payment option (`Add to room bill`, `Pay now` when `ONLINE_PAYMENTS_ENABLED`), inline field errors, privacy line, `"Checking…"` + result states from Part 1.
10. **Order Tracker (`My Orders` Tab):** Vertical stepper (`Received`, `On hold`, `Confirmed`, `Waiter assigned`, `Preparing`, `Ready`, `On the way`, `Delivered`) with timestamps, live ETA, calm guest-friendly hold/cancel reasons, `"Call reception"` button, post-delivery rating, active-only tab badge, and 1-tap re-order.
11. **Room Items Tab:** Clean grid (towel, soap, shampoo, water bottle, pillow, blanket, slippers, iron, hairdryer) with icons/photos, free/charged labels, item limits, and shared cart + Place Order popup.
12. **Empty, Loading & Error States:** Skeleton loaders, offline banner, retry buttons, and browser-persisted cart (no personal data) surviving reloads.
13. **Footer:** Reception phone, Settings menu notices (hookah notice shown only if enabled in Settings), privacy notice link, and hotel address.
14. **Responsive Layout:** Single column + sticky bars at `360px`; centered 2-column menu grid + side cart panel on tablet/desktop (`768px` / `1280px+`), zero horizontal scroll.
15. **Performance & Accessibility:** Lazy-loaded WebP/sized images, small bundle, short-TTL menu cache, 48px touch targets, visible focus rings, screen-reader labels on diet badges/steppers, and complete English + Hindi translations (including errors). All copy/prices/hours/notices driven by Settings & DB.

---

## Part 3: Verification & Test Plan

1. **Verification Lab & Unit Tests (`vitest`):**
   - Document `/dev/verify-lab` output showing exact cause(s).
   - Unit tests covering `"Mr. Rahul Sen"`, `"Sen Rahul"`, `"rahul sen"`, `"R Sen"`, `"Rahul Sain"` (typo accepted), 2nd stay guest, wrong name (mismatch), unique first name + last-4 check, `"Room 101"` vs `"101"`, Hindi & Bengali script names, identical neutral responses, session persistence until checkout, and per-session/per-room (never IP) rate limits.
2. **UI & E2E Tests (`Playwright` at `360px`, `768px`, `1280px`):**
   - Zero horizontal overflow at all 3 viewports; sticky category bar scroll-sync; stepper, variant sheet, cart persistence, Place Order popup, sold-out & kitchen-closed blocks, lettered diet badges, and live tracker updates.
   - Full phone (`360px`) E2E journey (browse -> search -> filter -> variant add -> cart -> place order -> room/name verify -> tracker) + mismatch order path.
3. **Accessibility & Performance:**
   - Automated a11y audit (`axe` / Playwright accessibility check) with 0 serious violations + WCAG AA contrast verification.
   - Slow-network throttled load check against performance budget.
4. **Final Report:** Proven cause with lab output, before/after `360px` and desktop screenshots, file change list, items needing owner decision (hero text, photos, opening hours, tags), and full test results.
