# Coastal View OS — Decisions & Property Configuration

## 1. Property Details
- **Hotel Name:** Coastal View Luxury Stay & Dining
- **Tagline:** Coastal Hospitality, Effortless Operations
- **Address:** Beach Road, Marine Drive, Digha, West Bengal 721428, India
- **GSTIN:** 19AAACC1265B1ZB (Placeholder — *CONFIRM WITH CA*)
- **Contact Phone:** +91 98765 43210
- **Contact Email:** stay@coastalview.in
- **Domain Name:** coastalview.in / app.coastalview.in

## 2. Rooms & Inventory (22 Rooms across 4 Floors)
- **1st Floor (10 rooms):** 101 to 110 (Deluxe Room, Base Rate: ₹2,500/night)
- **2nd Floor (4 rooms):** 111 to 114 (Executive Suite, Base Rate: ₹2,500/night)
- **3rd Floor (4 rooms):** 115 to 118 (Sea View Premium, Base Rate: ₹3,000/night)
- **4th Floor (4 rooms):** 119 to 122 (Penthouse / Panorama Suite, Base Rate: ₹3,000/night)
- **Extra Bed Rate:** ₹500/night or fixed (configurable)
- **GST on Room Tariff:** Effective-dated rate table (below ₹7,500 = 12%, above = 18%, *CONFIRM WITH CA*)

## 3. Restaurant & Dining POS Menu (Base Items)
| Item Name | Category | Base Price (Paise) | Tax Rate (%) |
|---|---|---|---|
| Masala Chai | Beverages | ₹30.00 (3000) | 5% |
| Filter Coffee | Beverages | ₹50.00 (5000) | 5% |
| Fresh Lime Soda | Beverages | ₹70.00 (7000) | 5% |
| Mineral Water (1L) | Beverages | ₹30.00 (3000) | 5% |
| Bread Omelette / Toast | Breakfast | ₹100.00 (10000) | 5% |
| Aloo Paratha with Curd | Breakfast | ₹120.00 (12000) | 5% |
| Veg Sandwich | Snacks | ₹90.00 (9000) | 5% |
| French Fries | Snacks | ₹110.00 (11000) | 5% |
| Paneer Butter Masala | Main Course | ₹240.00 (24000) | 5% |
| Dal Tadka & Rice | Main Course | ₹180.00 (18000) | 5% |
| Gulab Jamun (2) | Dessert | ₹80.00 (8000) | 5% |
| Ice Cream | Dessert | ₹70.00 (7000) | 5% |

## 4. Staff Roles & Initial Roster
1. **Owner / Manager:** Full system administrative dashboard, approvals, reports, user control, financial audit, TOTP 2FA required.
2. **Reception:** Front-desk booking, guest check-in, camera scan ID, room allocation, checkout & settlement, invoice generation.
3. **Waiter:** Mobile POS for dining & room service orders, KOT dispatch, order delivery tracking.
4. **Cook (Kitchen):** Kitchen Display System (KDS) dark screen, ticket acceptance, preparation timing, ready signaling.
5. **Housekeeping:** Room status manager, cleaning tasks, turn-down, maintenance status updates.
6. **Guest (Public QR / Web):** Room QR scanner portal, live menu, cart, room-bill or pay-now ordering, live order progress tracker.

## 5. Security & Technical Defaults
- Financial precision: Integer paise (`bigint` or `integer`). No floats.
- Timezone: Storage in UTC, Display/Input in Asia/Kolkata (IST).
- Invoice sequence format: `CV/{FY}/{000001}` (e.g., `CV/2026-27/000001`), atomic gap-free numbering per FY.
- Guest sessions: Secure HttpOnly cookie linked to active stay ID and rotating room QR token.
- Passwords & Auth: Argon2id hashing, TOTP 2FA for privileged roles.
