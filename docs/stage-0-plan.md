# Stage 0: Foundation — Implementation Plan

Per the project build guide rules, this plan details every database table, endpoint, security measure, design system component, test suite, and seed strategy for **Stage 0: Foundation**. Once approved with `"go"`, we will execute this stage.

---

## 1. Monorepo Structure & Tooling
```text
coastal-view-os/
├── apps/
│   ├── api/                     # Node 22 + Express + TypeScript + Drizzle ORM
│   │   ├── src/
│   │   │   ├── config/          # Zod-validated environment config
│   │   │   ├── db/              # Drizzle schema, client, migrations
│   │   │   ├── middleware/      # Auth, RBAC, rate-limiting, audit, error handling, security
│   │   │   ├── modules/
│   │   │   │   ├── auth/        # Login, logout, TOTP 2FA, password reset, session management
│   │   │   │   ├── users/       # Staff user management & roles
│   │   │   │   ├── audit/       # Tamper-evident audit log querying
│   │   │   │   └── settings/    # System settings repository
│   │   │   ├── server.ts
│   │   │   └── app.ts
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── web/                     # React 19 / Vite + TypeScript + TailwindCSS / Custom Theme PWA
│       ├── src/
│       │   ├── components/ui/   # Design system components: Card, StatTile, ColourTile, Button,
│       │   │                    # ProgressRing, Badge, Table, Dialog, Toast, BottomSheet,
│       │   │                    # BottomTabBar, AlarmBanner
│       │   │   ├── layout/      # AppShell (top bar, IST clock, role badge, notifications)
│       │   │   ├── pages/       # Role-specific empty home screens, /login, /design-preview
│       │   │   ├── context/     # AuthContext, ToastContext
│       │   │   └── App.tsx
│       ├── package.json
│       ├── vite.config.ts
│       └── tsconfig.json
├── packages/
│   └── shared/                  # Common TypeScript types, Zod schemas, permissions, DTOs
│       ├── src/
│       └── package.json
├── db/
│   ├── migrations/              # SQL migrations executed via Drizzle Migrator
│   └── seeds/                   # Seed script: one dev user per role, default roles/permissions
├── infra/
│   └── docker-compose.yml       # Local PostgreSQL 16 container with healthcheck
├── package.json                 # pnpm / npm workspace root
└── tsconfig.base.json
```

---

## 2. Database Tables (PostgreSQL & Drizzle ORM)

All primary keys use UUIDv7 or `nanoid`/CUID, and timestamps are in UTC (`timestamptz`).

1. **`roles`**:
   - `id` (text/uuid, PK)
   - `name` (varchar(50), UNIQUE) — `owner`, `manager`, `reception`, `waiter`, `cook`, `housekeeping`
   - `description` (text)
   - `created_at` (timestamptz)

2. **`permissions`**:
   - `id` (text/uuid, PK)
   - `code` (varchar(100), UNIQUE) — e.g. `users:manage`, `audit:read`, `dashboard:view`, `pos:order`, `kitchen:view`, `housekeeping:view`
   - `description` (text)

3. **`role_permissions`**:
   - `role_id` (FK `roles.id`)
   - `permission_id` (FK `permissions.id`)
   - Composite PK (`role_id`, `permission_id`)

4. **`users`**:
   - `id` (text/uuid, PK)
   - `email` (varchar(255), UNIQUE)
   - `full_name` (varchar(100))
   - `role_id` (FK `roles.id`)
   - `password_hash` (text, Argon2id)
   - `totp_secret` (text, encrypted, for owner & manager)
   - `totp_enabled` (boolean, default false)
   - `is_active` (boolean, default true)
   - `locked_until` (timestamptz, nullable)
   - `failed_login_count` (integer, default 0)
   - `created_at`, `updated_at` (timestamptz)

5. **`user_sessions`**:
   - `id` (text/uuid, PK)
   - `user_id` (FK `users.id` ON DELETE CASCADE)
   - `token_hash` (text, sha256 of session cookie token)
   - `user_agent` (text)
   - `ip_address` (text)
   - `is_revoked` (boolean, default false)
   - `expires_at` (timestamptz)
   - `created_at`, `last_active_at` (timestamptz)

6. **`login_attempts`**:
   - `id` (text/uuid, PK)
   - `email` (varchar(255))
   - `ip_address` (varchar(64))
   - `success` (boolean)
   - `failure_reason` (text, nullable)
   - `attempted_at` (timestamptz)

7. **`audit_logs`** (Append-only; DB grants revoke UPDATE/DELETE from application role):
   - `id` (text/uuid, PK)
   - `user_id` (FK `users.id`, nullable for system actions)
   - `action` (varchar(100)) — e.g. `auth:login`, `auth:logout`, `user:create`, `user:lockout`, `session:revoke`
   - `entity_type` (varchar(50))
   - `entity_id` (varchar(100), nullable)
   - `before_state` (jsonb, nullable)
   - `after_state` (jsonb, nullable)
   - `reason` (text, nullable)
   - `ip_address` (varchar(64), nullable)
   - `created_at` (timestamptz, default now())

8. **`system_settings`**:
   - `key` (varchar(100), PK)
   - `value` (jsonb)
   - `description` (text)
   - `updated_by` (FK `users.id`, nullable)
   - `updated_at` (timestamptz)

9. **`idempotency_keys`**:
   - `key` (varchar(255), PK)
   - `user_id` (FK `users.id`, nullable)
   - `response_code` (integer)
   - `response_body` (jsonb)
   - `created_at`, `expires_at` (timestamptz)

10. **`outbox_events`**:
    - `id` (text/uuid, PK)
    - `topic` (varchar(100))
    - `payload` (jsonb)
    - `status` (`pending`, `published`, `failed`)
    - `retry_count` (integer, default 0)
    - `created_at`, `processed_at` (timestamptz)

---

## 3. API Endpoints (`apps/api`)

### Health & System
- `GET /health` — Returns DB status, uptime, server time (UTC + IST string).
- `GET /api/v1/settings/public` — Returns property branding name, logo, currency format, default timezone.

### Authentication (`/api/v1/auth`)
- `POST /login` — Rate-limited. Validates email + Argon2id password. Locks account after 5 failed attempts (logs to `login_attempts` & `audit_logs`). If user has TOTP enabled (Owner/Manager), returns `{ require2FA: true, tempToken }`. Otherwise sets HttpOnly secure session cookie and returns user profile.
- `POST /totp/verify` — Validates TOTP code using `speakeasy`/`otplib` against user's encrypted `totp_secret`. Sets session cookie.
- `POST /logout` — Revokes active session in `user_sessions`, clears cookie.
- `GET /me` — Returns current authenticated user and permissions.
- `POST /password-reset` — Manager/Owner can reset passwords for staff (creates audit log row).
- `POST /sessions/:id/revoke` — Instantly terminates staff session.

### Users & Permissions (`/api/v1/users`)
- `GET /` — List staff users (Manager/Owner only).
- `POST /` — Create staff user with assigned role (Manager/Owner only).
- `PATCH /:id/status` — Deactivate / activate staff user (instant session revocation if deactivated).

---

## 4. Security Middleware
- **Helmet & CSP:** Comprehensive security headers, restricting script sources and frame embedding.
- **CSRF Protection:** Cookie-to-header / Double Submit validation for state-mutating requests.
- **Strict HttpOnly Cookies:** Cookie attributes `HttpOnly; Secure; SameSite=Lax; Path=/`.
- **Rate Limiting:** `express-rate-limit` with stricter windows on `/auth/login` (5 per 5 minutes per IP/account).
- **Request Size Limits:** Maximum 1MB payload limits on JSON bodies.
- **Structured JSON Logging:** Pino / Winston logger with request ID propagation.

---

## 5. Design System & Frontend (`apps/web`)

### Visual Identity
- **Background:** Warm beige `#f3ece0`
- **Surfaces:** Clean white `#ffffff` cards with subtle border `#e1d8c6` and `border-radius: 12px`
- **Palette:**
  - Primary Green: `#1f7a4d`
  - Secondary Orange: `#d97a14`
  - Destructive Red: `#d4343a`
  - Deep Navy Table Headers: `#14307a`
  - Subtle Muted Text: `#6b7468`
  - Indian currency formatting (`₹2,500.00` with lakh/crore commas, integer paise internally)
- **Typography:** `Inter`, tabular numerals (`font-feature-settings: 'tnum'`).

### Component Library
1. `Card`: Standard rounded container with soft border.
2. `StatTile`: Metric display (title, large figure, subtitle).
3. `ColourTile`: Soft gradient clickable quick-action tile with icon.
4. `ProgressRing`: Circular indicator for occupancy and preparation status.
5. `Button`: Variants (`primary`, `secondary`, `destructive`, `ghost`, `pill`), with loading spinner and 44px min touch target.
6. `Badge`: Status tags (`available`, `occupied`, `dirty`, `maintenance`, `blocked`).
7. `Table`: Striped, rounded with navy header `#14307a`.
8. `Dialog`: Accessible modal popup.
9. `Toast`: Bottom-center notification system.
10. `BottomSheet`: Mobile-optimized slide-up drawer.
11. `BottomTabBar`: Responsive navigation bar on mobile screens (< 768px).
12. `AlarmBanner`: High-visibility flashing alert strip for critical actions.

### Preview & Verification Screen: `/design-preview`
Interactive showcase demonstrating all components in light/dark modes, Indian numeral formatting, buttons, badges, modals, and responsive mobile viewport test at 360px.

### App Shell & Role-Based Routing
- Persistent top bar: Hotel name **"🌊 Coastal View Luxury Stay & Dining"**, quick search bar, live IST digital clock, role badge, notification bell, user profile & logout.
- Dedicated role home screens:
  - **Owner/Manager:** Full PMS dashboard placeholder.
  - **Reception:** Front-desk check-in/out & room grid placeholder.
  - **Waiter:** Mobile POS & order list placeholder.
  - **Cook:** High-contrast dark Kitchen Display System (KDS) placeholder.
  - **Housekeeping:** Room cleaning tasks checklist placeholder.

---

## 6. Seed Data (Development Users)
One active development user per role with known credentials for local testing:
- **Owner:** `owner@coastalview.local` / `Owner@123456` (TOTP enabled demo)
- **Manager:** `manager@coastalview.local` / `Manager@123456` (TOTP enabled demo)
- **Reception:** `reception@coastalview.local` / `Staff@123456`
- **Waiter:** `waiter@coastalview.local` / `Staff@123456`
- **Cook:** `cook@coastalview.local` / `Staff@123456`
- **Housekeeping:** `housekeeping@coastalview.local` / `Staff@123456`

---

## 7. Testing & Quality Verification Suite (Vitest)
1. **RBAC Endpoint Tests:** Direct API checks verifying each role can only access endpoints matching its permissions (e.g. Waiter cannot query audit logs; Cook cannot access user management).
2. **Account Lockout Test:** Attempting 5 consecutive bad passwords locks the account and creates an audit entry.
3. **Session Revocation Test:** Once a session or user is revoked/deactivated, subsequent requests with the session cookie immediately return 401 Unauthorized.
4. **Audit Immutability Verification:** Attempting direct `UPDATE` or `DELETE` on `audit_logs` fails.
5. **Typecheck & Lint:** Zero TypeScript errors across monorepo packages.

---

## 8. Definition of Done for Stage 0
- Docker Compose brings up PostgreSQL cleanly.
- Database migrations execute without errors.
- Seed script populates roles, permissions, system settings, and 6 staff users.
- Backend API server runs and passes all security and RBAC tests.
- Frontend web app runs, allows login with each of the 6 roles, and routes to their respective home screen.
- Navigating to `/design-preview` renders all design system components matching Coastal View branding.

---
*Awaiting your review and **`go`** to begin building Stage 0.*
