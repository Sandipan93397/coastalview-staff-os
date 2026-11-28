# Coastal View OS — Master Plan

## 1. Executive Summary & Understanding
**Coastal View OS** is an integrated, production-grade Hotel Management System (PMS) and Restaurant Point of Sale (POS) engineered specifically for Indian hotel hospitality operations. It combines:
1. **Staff Web App (PWA):** Desktop, tablet, and mobile-optimized interfaces customized for 5 staff roles (Owner/Manager, Reception, Waiter, Cook, Housekeeping).
2. **Guest Room Portal:** Instant QR-activated web portal (zero app install, zero password) with fuzzy guest-name verification against current room occupants, digital food ordering, room bill charging or online payment, live status tracker, and guest service requests.
3. **Persistent Alarm & Alert System:** Multi-device escalation engine ringing continuously like an incoming call until claimed by staff, with web-audio station mode and a dedicated native Android lock-screen alarm app.

---

## 2. Non-Negotiable Technical Rules & Architecture Standards
1. **Monetary Precision:** All amounts stored as integer **paise** (`bigint` or `integer`), never floats.
2. **Immutable Historical Records:** Orders, folios, and invoices maintain point-in-time snapshots of item prices and effective tax rates. Invoices, payments, and audit logs are append-only.
3. **Transactional Integrity:** Booking creation, check-in allocation, order charging to folio, check-out settlement, and invoice sequence generation execute inside database transactions.
4. **Double-Booking Prevention:** Enforced at database level using PostgreSQL `EXCLUDE USING gist (room_id WITH =, stay_range WITH &&)` for active reservation states.
5. **Effective-Dated Tax Tables:** GST rates are loaded from an effective-dated tax table (`tax_rates`), never hardcoded in application logic. Placeholder rates explicitly marked `"CONFIRM WITH CA"`.
6. **Gap-Free Sequential Invoicing:** Financial-year reset sequence formatted as `CV/2026-27/000123`, protected by row-level locking on invoice sequence counters.
7. **Strict Server-Side Authorization:** Every endpoint checks role-based permissions on the server.
8. **Tamper-Evident Audit Logging:** Sensitive modifications record `who`, `action`, `before`, `after`, and `reason`.
9. **Guest Data Privacy:** Government IDs encrypted at rest and masked in UI. Temporary pre-signed URLs for document viewing. No Aadhaar storage (flagged pending legal review). Form C workflow for foreign guests.
10. **Wi-Fi-Safe Guest Identification:** No IP-based guest tracking or authentication. Sessions use secure HttpOnly cryptographically signed cookies tied to active stay tokens.
11. **Time Standard:** Database stores UTC (`timestamptz`); presentation layer displays Indian Standard Time (IST, UTC+05:30).

---

## 3. High-Level Data Model Overview

```mermaid
erDiagram
    USERS ||--o{ USER_SESSIONS : has
    USERS ||--o{ AUDIT_LOGS : performs
    ROLES ||--o{ ROLE_PERMISSIONS : defines
    USERS }|--|| ROLES : assigned

    ROOM_TYPES ||--o{ ROOMS : classifies
    ROOMS ||--o{ RESERVATION_ROOMS : allocated
    RESERVATIONS ||--o{ RESERVATION_ROOMS : contains
    RESERVATIONS ||--o{ GUESTS : includes
    RESERVATIONS ||--o{ FOLIOS : bills_to

    FOLIOS ||--o{ FOLIO_ITEMS : contains
    FOLIOS ||--o{ PAYMENTS : settles
    FOLIOS ||--o{ INVOICES : generates

    ROOMS ||--o{ GUEST_PORTAL_SESSIONS : opens
    GUEST_PORTAL_SESSIONS ||--o{ ORDERS : places
    ORDERS ||--o{ ORDER_ITEMS : contains
    ORDERS ||--o{ KOTS : dispatches

    ALARMS ||--o{ ALARM_DELIVERIES : tracks
    ALARMS }|--o| USERS : claimed_by
```

### Key Entities:
- **Auth & Access:** `users`, `roles`, `permissions`, `role_permissions`, `user_sessions`, `login_attempts`, `audit_logs`, `system_settings`.
- **Property & Inventory:** `floors`, `room_types`, `rooms`, `room_status_history`, `rate_plans`, `tax_rates`, `cancellation_policies`.
- **Bookings & Stay:** `guests`, `guest_documents`, `reservations`, `reservation_rooms`, `stays`, `stay_occupants`, `booking_holds`.
- **F&B POS:** `menu_categories`, `menu_items`, `menu_variants`, `orders`, `order_items`, `kots`, `kot_items`, `tables`.
- **Alarms & Notifications:** `alarms`, `alarm_policies`, `alarm_deliveries`, `devices`, `outbox_events`.
- **Folio & Invoicing:** `folios`, `folio_items`, `payments`, `invoice_series`, `invoices`, `credit_notes`, `cash_shifts`.

---

## 4. Development Stages Roadmap

| Stage | Name | Key Deliverables |
|---|---|---|
| **Stage 0** | **Foundation** | Monorepo structure, Docker Compose (PostgreSQL), config schema, base migrations (auth, roles, sessions, audit, settings), security middleware, design system component library (`/design-preview`), role home screens. |
| **Stage 1** | **Rooms, Rates & Dashboard** | Room & rate migrations, exclusion constraint double-booking prevention, availability search, pricing quote engine with GST, manager/reception interactive floor plan dashboard, status transition engine. |
| **Stage 2** | **Guests, Camera ID Scan & Check-in** | Multi-room group check-in, live camera scanner (`getUserMedia`) with framing and desktop/mobile fallbacks, encrypted ID vault, auto-fill profile matcher, GRC & Advance receipts (80mm POS, A5, A4, bilingual EN/HI). |
| **Stage 3** | **Restaurant, POS & Kitchen** | Menu management, mobile-friendly Waiter POS, category filters, KOT generation, direct room-bill posting, dark Kitchen Display System (KDS) with one-touch state flow. |
| **Stage 4** | **Notifications & Web Alarm Engine** | Atomic claim alarm engine, WebSocket fan-out, persistent audio alarm looping, wake-lock station mode, escalation timers, mock voice-call integration. |
| **Stage 5** | **Guest Portal & Manager Approval** | QR-token guest access, fuzzy guest verification, digital room service ordering, Razorpay integration (TEST mode) vs room-bill charging, real-time order tracker, manager approval triage. |
| **Stage 6** | **Housekeeping, Check-out & Billing** | Housekeeping task dispatch, group folio consolidation, extra services, gap-free financial year tax invoice engine (`CV/2026-27/000123`), bilingual invoice templates, WhatsApp invoice share. |
| **Stage 7** | **Android Staff Alarm App** | Native/React Native Android app with high-priority FCM, full-screen lock-screen alert, audio override (`USAGE_ALARM`), one-swipe atomic claim. |
| **Stage 8** | **Online Booking & Payments** | Public-facing mobile-first hotel booking website integration, real-time inventory sync, HMAC authentication, idempotency and exclusion guard. |
| **Stage 9** | **Reports, Backups, Security & Production Go-Live** | Financial & occupancy reporting, automated WAL/pg_dump backup automation, end-to-end security audit, production deployment scripts for Hostinger VPS. |

---

## 5. Current Action
Stage 9 (Reports & Analytics, Daily Flash Report, GSTR-1 CSV Export, AES-256-GCM Backup/Disaster Recovery, Security Hardening & Hostinger VPS Production Deployment) is **COMPLETED & COMMITTED**.
All 10 project stages (Stage 0 through Stage 9) are fully built, tested (64/64 passing vitest tests), and verified ready for production go-live on the Hostinger VPS.
