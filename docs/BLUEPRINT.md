# Coastal View OS — System Blueprint v2

## 1. System Architecture Overview
Coastal View OS is an integrated, resilient property management system (PMS) and food-and-beverage point-of-sale (POS) tailored for boutique luxury hotel operations in India.

The architecture comprises three core pillars unified by a single PostgreSQL database:
1. **Staff Web App (PWA):** Responsive desktop and mobile application providing customized role-based interfaces for Owner, Manager, Receptionist, Waiter, Kitchen Cook, and Housekeeping.
2. **Guest Self-Service Portal:** Zero-login mobile web application accessed via room-specific cryptographic QR codes with fuzzy name verification, live food ordering, tracking, and housekeeping requests.
3. **Android Staff Alarm App (apps/staff-android):** Foreground service with high-priority FCM notifications ringing persistently on locked screens until accepted or rejected.

## 2. Core Architectural Principles & Non-Negotiable Rules
1. **Paise Integrity:** All currency values are stored as integer paise (1 INR = 100 paise). Floating-point math for currency is strictly prohibited.
2. **Immutable Audit & Snapshotting:** Order items, folio line items, and invoice entries snapshot their unit price, tax rate, and tax amounts at the instant of creation. Invoices and payments are strictly append-only; adjustments require reversals or credit notes.
3. **Concurrency Control & Exclusion Constraints:** PostgreSQL `btree_gist` extension with `daterange` exclusion constraints prevents double booking on room allocations.
4. **Gap-Free Invoicing:** Sequential invoice numbers formatted as `CV/YYYY-YY/NNNNNN` generated within strict row locks per financial year.
5. **No IP Identification:** Hotel guests share public NAT IP addresses across hotel Wi-Fi; guests are uniquely authenticated via cryptographically signed `guest_portal_session` cookies tied to their room stay.
6. **Statutory Tax & Compliance:** Tax rates are stored in an effective-dated database table. Sensitive ID documents stored encrypted with short-lived pre-signed URLs. Form C tasks generated automatically for foreign nationals.
7. **Temporal Standards:** All database timestamps stored in UTC (`timestamptz`), presented in Indian Standard Time (`Asia/Kolkata`).
