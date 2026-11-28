# Stage 8 Plan: Online Booking & Public Guest Booking Engine

## Goal
Deliver the public-facing hotel booking website and online reservations engine for Hotel Coastal View Mandarmani, allowing prospective guests to check real-time availability across the 16 rooms, calculate CA GST slabs, pay advance deposits via Razorpay, and receive automated booking confirmation vouchers.

## Key Capabilities & Architecture

1. **Public Booking Portal (`/book`):**
   - **Hero & Branding:** Authentic Mandarmani beachfront imagery, property amenities, room showcase.
   - **Availability Search Engine:** Date picker (check-in, check-out), pax count, room type filter (Deluxe Room @ ₹2,500/night vs Executive Suite @ ₹3,000/night).
   - **Live Inventory Guard:** Queries actual room availability across the 16 rooms, preventing overbooking.

2. **Transparent Price & GST Calculator:**
   - Real-time quote breakdown: Base rent × nights + applicable GST according to CA slabs.
   - Mandatory advance deposit requirement (e.g. 50% or 1st night rent).

3. **Secure Razorpay Payment Integration (TEST Mode):**
   - Public checkout initiates server-side Razorpay Order generation.
   - Client-side Razorpay modal with test cards / UPI mock.
   - Cryptographic HMAC-SHA256 signature verification upon payment completion.

4. **Instant Confirmed Reservation & Voucher:**
   - Sequential booking reference: `BK-YYYYMMDD-XXXX`.
   - Generates downloadable/printable digital booking confirmation voucher.
   - Automatically appears on the Front Desk / Reception Dashboard under "Reservations (Pending Check-in)" tile.

5. **Automated Vitest Test Suite:**
   - Public availability query with overlapping dates.
   - Razorpay signature verification and booking creation.
   - Overbooking prevention when all 16 rooms are reserved.
