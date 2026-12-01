# Real Staff Accounts Provisioning & Security Hardening Plan

> **Status:** Awaiting owner approval (`"go"`) before modifying code, creating `db/seeds/staff.local.json`, backing up `apps/api/coastal_view.dev.json`, or creating accounts.  
> **Scope:** Create the 8 real staff accounts in the development JSON database (`apps/api/coastal_view.dev.json`) with PostgreSQL parity, enforce first-login password change + 48h temporary password expiry + TOTP 2FA enrollment + recovery codes + password reset hierarchy + lead-cook routing & permissions + strict RBAC, and soft-disable the existing demo users with a production startup guard. Reuse existing auth, portal login pages, 2FA/otplib, PIN login, smart routing, audit log, and Settings. Never print, log, store in plaintext, or commit any password.

---

## 1. Existing System Reuse & Proven Gaps

| Area | Existing Code Reused | Gaps to Close Before Account Creation |
|---|---|---|
| **Separate Login Portals** | [`auth.router.ts`](apps/api/src/modules/auth/auth.router.ts), [`ManagerLoginPage.tsx`](apps/web/src/pages/ManagerLoginPage.tsx), [`StaffLoginPage.tsx`](apps/web/src/pages/StaffLoginPage.tsx), [`KitchenLoginPage.tsx`](apps/web/src/pages/KitchenLoginPage.tsx), [`LoginPage.tsx`](apps/web/src/pages/LoginPage.tsx) | • Enforce `must_change_password` 48h expiry (`temp_password_expires_at`).<br>• Restrict `must_change_password` sessions exclusively to password change; block PIN login and all other routes/screens until changed.<br>• Unify error message (`"Invalid credentials"`) on unknown username vs bad password.<br>• Add TOTP 2FA enrollment + verification + recovery code endpoints and frontend gate. |
| **User Management & Settings** | [`users.router.ts`](apps/api/src/modules/users/users.router.ts), [`StaffManagementPage.tsx`](apps/web/src/pages/StaffManagementPage.tsx), [`settings.router.ts`](apps/api/src/modules/settings/settings.router.ts), [`RoutingSettingsTab.tsx`](apps/web/src/components/settings/RoutingSettingsTab.tsx) | • Add `lead_cook` flag and editable optional `mobile` field.<br>• Enforce reset hierarchy (manager → cook/waiter/housekeeping only; owner → anyone except owner; nobody resets owner except owner recovery process) and auto-generate random 16-char temporary passwords on reset.<br>• Remove the 6-digit `"123456"` / length-6 TOTP bypass in [`settings.router.ts`](apps/api/src/modules/settings/settings.router.ts) for TOTP-enabled accounts and non-test environments. |
| **Password Hashing & Policy** | [`password.ts`](apps/api/src/utils/password.ts) (`@node-rs/argon2`) | • Reject passwords containing `username`, full name or >= 3-char name tokens, `"coastal"`, `"hotel"`, common passwords, or any previous password hash (`password_history`).<br>• Add CSPRNG 16-char unambiguous temporary password generator (no `0/O/o/1/l/I/|`). |
| **Smart Routing & Lead Cook** | [`routing.service.ts`](apps/api/src/modules/routing/routing.service.ts), [`routing.settings.ts`](apps/api/src/modules/routing/routing.settings.ts), [`kitchen.router.ts`](apps/api/src/modules/kitchen/kitchen.router.ts), [`orders.router.ts`](apps/api/src/modules/orders/orders.router.ts) | • Add `preferLeadCookOnEqualLoad` (default `true`) to `RoutingSettingsDTO` and `RoutingSettingsTab.tsx`.<br>• In `selectCandidate`, break equal-load cook ties in favor of `lead_cook = true` (Gurupada) before falling back to `rakesh`.<br>• Gate menu sold-out toggle (`PATCH /api/v1/orders/menu/:id/toggle-sold-out`) and taking over another cook's KOT (`POST /api/v1/kitchen/kots/:id/take-over`) to `lead_cook` (plus `manager`/`owner`). |
| **RBAC & Data Isolation** | [`auth.ts`](apps/api/src/middleware/auth.ts), [`rooms.router.ts`](apps/api/src/modules/rooms/rooms.router.ts), [`checkout.router.ts`](apps/api/src/modules/checkout/checkout.router.ts), [`printing.router.ts`](apps/api/src/modules/printing/printing.router.ts), [`checkin.router.ts`](apps/api/src/modules/checkin/checkin.router.ts), [`staff.router.ts`](apps/api/src/modules/staff/staff.router.ts), [`housekeeping.router.ts`](apps/api/src/modules/housekeeping/housekeeping.router.ts) | • Add missing role guards on `checkout`, `printing`, `checkin`, `reminders`, and `rooms` rate endpoints.<br>• Strip guest names/mobiles/rates from `/api/v1/rooms` for `housekeeping`, sanitize `/api/v1/orders/kitchen-tickets` for `cook`, scope `/api/v1/orders/waiter-tickets` & `waiting-pickup` for `waiter`, and scope `/api/v1/staff/tasks` by role. |
| **Demo Users & Startup** | [`server.ts`](apps/api/src/server.ts), [`seed.ts`](apps/api/src/db/seed.ts) | • Remove `{ forceSeedUsers: true }` from [`server.ts`](apps/api/src/server.ts) so demo accounts are never re-seeded on normal startup.<br>• Add production startup guard refusing to start if any demo user is active or `ENABLE_DEV_ROLE_SWITCHER` is `true`. |
| **Data & Backup** | [`client.ts`](apps/api/src/db/client.ts), [`backup.js`](scripts/backup.js), [`backup.service.ts`](apps/api/src/services/backup.service.ts) | • Fix [`scripts/backup.js`](scripts/backup.js) (which currently hardcodes `apps/api/coastal_view.json`) so it honors `DATA_FILE` (`apps/api/coastal_view.dev.json`) and never reads/writes the git-tracked `coastal_view.json`. |

---

## 2. The 8 Real Accounts & Roles

The one-time command (`npm run staff:create`) reads a gitignored seed file `db/seeds/staff.local.json` (plus a non-personal template `db/seeds/staff.example.json`) containing:

| Name | Username | Role | Login Page | Home Route | Special Flags / Settings | Mobile |
|---|---|---|---|---|---|---|
| Anirban | `anirban` | `owner` | `/manager` | `/` | TOTP 2FA required at first login; owner recovery codes | Optional (`null`, editable later) |
| Pooja | `pooja` | `manager` | `/manager` | `/` | `"Manager has reception permissions"` ON; TOTP 2FA required at first login | Optional (`null`, editable later) |
| Gurupada | `gurupada` | `cook` | `/kitchen` | `/kitchen-kds` | `lead_cook = true` (main cook); Settings tie-breaker ON | Optional (`null`, editable later) |
| Rakesh | `rakesh` | `cook` | `/kitchen` | `/kitchen-kds` | `lead_cook = false` | Optional (`null`, editable later) |
| Tarun | `tarun` | `waiter` | `/staff` | `/pos` | Single role `waiter` | Optional (`null`, editable later) |
| Milon | `milon` | `waiter` | `/staff` | `/pos` | Single role `waiter` | Optional (`null`, editable later) |
| Soumodip | `soumodip` | `housekeeping` | `/staff` | `/housekeeping` | Single role `housekeeping` | Optional (`null`, editable later) |
| Souvik | `souvik` | `housekeeping` | `/staff` | `/housekeeping` | Single role `housekeeping` | Optional (`null`, editable later) |

Rules enforced on all accounts:
- **Usernames:** Lowercase (`^[a-z0-9._-]+$`), trimmed, globally unique case-insensitively across active and inactive users (`db.insertUser` and `usersRouter` updated to reject case-insensitive collisions).
- **Single role per person:** Only `role_id` is assigned (`additional_roles` disallowed/omitted).
- **Optional mobile field:** Stored as `mobile: string | null`. Add `PATCH /api/v1/users/:id` (and an "Edit Mobile / Details" modal in `StaffManagementPage.tsx`) so Owner/Manager can add mobile numbers later for voice-call fallback and Android push notifications. Uniqueness check ignores `null`/empty strings.
- **No receptionist exists:** Active routing pool consists strictly of 2 waiters, 2 cooks, 2 housekeepers, 1 manager (`pooja`, primary guest order approver), and 1 owner (`anirban`, fallback). `"Manager has reception permissions"` (`manager_has_reception_permissions = "true"` and `routing_settings.managerHasReceptionPermissions = true`) stays ON.

---

## 3. Password Policy, Temporary Passwords & Onboarding Flow

### 3.1 Random 16-Character Temporary Password Generation
- Generated via Node `crypto.randomInt()` using an unambiguous alphabet without look-alike characters (`0`, `O`, `o`, `1`, `l`, `I`, `|`, quotes, backslashes excluded):
  - Uppercase: `ABCDEFGHJKLMNPQRSTUVWXYZ`
  - Lowercase: `abcdefghijkmnpqrstuvwxyz`
  - Digits: `23456789`
  - Symbols: `!@#$%^&*-_=+?`
- Guarantees at least 2 characters from each class, fills to 16 chars, Fisher-Yates shuffles with `crypto.randomInt()`, and verifies against `validateStrongPassword` (so generated temp passwords never accidentally include a forbidden substring).
- Hashed immediately with **Argon2id** (`@node-rs/argon2`, `memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`). Plaintext is **never** written to JSON, PostgreSQL, audit logs, error logs, or reports.

### 3.2 Strong Password Policy (Every User)
Extend `validateStrongPassword(password, context)` in [`apps/api/src/utils/password.ts`](apps/api/src/utils/password.ts):
1. Minimum **10 characters**, plus >= 1 uppercase, >= 1 lowercase, >= 1 digit, >= 1 special symbol.
2. Must **not** contain `username` (case-insensitive substring).
3. Must **not** contain the person's `full_name` (spaces stripped) or any token of length >= 3 from `full_name` (case-insensitive).
4. Must **not** contain `"coastal"` or `"hotel"` (case-insensitive — rejects `anirban@Coastal1`, `Pooja@Coastal2026`, `Tarun@Hotel99`, etc.).
5. Must **not** match a curated common-password denylist (normalizing case and common suffixes/leetspeak like `password`, `password123`, `qwerty1234`, `admin@1234`, `welcome@123`, `staff@123456`, `owner@123456`, `manager@123456`, `changeme123`, etc.).
6. Must **not** equal the current password or any hash in `user.password_history` (verified via `verifyPassword`).

### 3.3 Mandatory First-Login Flow (`must_change_password` + 48h Expiry + 2FA)
```
Login (username + temp password)
  ├─ Unknown user OR bad password ──► 401 "Invalid credentials" (after 5 fails -> 15m lock + audit auth:lockout)
  ├─ must_change_password && temp_password_expires_at < now ──► 403 "Temporary password expired" + audit auth:temp_password_expired
  └─ Valid credentials
       ├─ Issue restricted session (mustChangePassword = true)
       ├─ Block PIN login & ALL non-onboarding endpoints with 403 MUST_CHANGE_PASSWORD
       ├─ User submits POST /api/v1/auth/change-password (checked against full password policy + history)
       │    └─ Clears must_change_password & temp_password_expires_at, audits auth:password_change
       ├─ If role is waiter / cook / housekeeping ──► Full access to their role screen
       └─ If role is owner / manager AND !totp_enabled:
            ├─ Session stays restricted (mustEnroll2FA = true; all non-2FA endpoints return 403 MUST_ENROLL_2FA)
            ├─ UI forces 2FA Enrollment screen:
            │    1. POST /api/v1/auth/2fa/setup -> returns local SVG/data-URL QR code + Base32 manual key
            │    2. User scans/enters key in authenticator app and submits 6-digit code to POST /api/v1/auth/2fa/verify-setup
            │    3. Server encrypts totp_secret (AES-256-GCM), sets totp_enabled = true, generates 10 one-time recovery codes
            │       (Argon2id-hashed in totp_recovery_codes), audits auth:2fa_enrolled, returns plaintext recovery codes ONCE
            └─ User confirms saved recovery codes ──► Full access to /manager dashboard
```
- **Subsequent Owner/Manager logins (`totp_enabled === true`):**
  - Password verification returns `{ require2FA: true, twoFactorToken }` (or accepts `totpCode` / `recoveryCode` inline if provided) and completes session creation only after `POST /api/v1/auth/2fa/verify-login` succeeds (counted toward lockout on failure).
  - Note on test compatibility: Add `require_2fa_setup?: boolean` on `UserRecord` (`true` for all real accounts and all non-test environments; `false` only for legacy `NODE_ENV=test` fixture accounts in `seed.ts` that already rely on `totp_enabled: false`).
  - Note on QR generation: Add `qrcode` to `apps/api` (or render SVG locally) so `otpauth://` secrets are **never** sent to any third-party QR image URL.

### 3.4 Password Reset Hierarchy & Owner Recovery Process
- **`POST /api/v1/users/:id/reset-password`:**
  - `manager` may reset ONLY `cook`, `waiter`, or `housekeeping` (`403` for `owner`, `manager`, `reception`).
  - `owner` may reset `manager`, `cook`, `waiter`, `housekeeping`, or `reception` (`403` for `owner`).
  - **Nobody** can reset `owner` via user management (`403`).
  - Always generates a new random 16-char temporary password, sets `must_change_password = true`, `temp_password_expires_at = now + 48h`, resets `failed_login_count = 0` and `locked_until = null`, revokes **all** sessions and device credentials for that user, audits `user:password_reset` (zero secrets), and returns `{ temporaryPassword, tempPasswordExpiresAt }` **once** to the caller.
  - Update `StaffManagementPage.tsx` so "Reset Pass" triggers one-click random generation and displays the one-time temporary password in a copy modal with expiry notice, plus disable/hide Reset/Disable buttons when a manager views an `owner` or `manager` row.
- **Owner Recovery Process:**
  - `POST /api/v1/auth/owner-recovery` (linked from `/manager` login page as "Owner Recovery"):
    - Accepts `identifier` (`anirban`), an unused one-time `recoveryCode`, an optional `totpCode` (required if 2FA is active unless `reset2FA` with a second distinct unused recovery code is presented — subject to the 5-attempt account lockout!), and `newPassword` (enforced by full strong password policy + history check).
    - Consumes the recovery code (`used_at = now`), revokes all existing owner sessions, updates password, optionally forces 2FA re-enrollment if 2FA was reset, and audits `owner:recovery_completed`.
  - Plus offline emergency CLI `npm run owner:recover` for physical server recovery if all codes/devices are lost.

---

## 4. Role Details, Devices & Routing Rules

1. **Lead Cook (`gurupada`, `lead_cook: true`):**
   - `RoutingSettingsDTO`: add `preferLeadCookOnEqualLoad: boolean` (default `true`), exposed in `Settings > Routing` (`RoutingSettingsTab.tsx`).
   - `routing.service.ts` (`selectCandidate`): for `target_role === "cook"`, lowest `effectiveLoad` still takes precedence; when two cooks have equal load (`Math.abs(a.load - b.load) <= 1e-6`) and `preferLeadCookOnEqualLoad` is `true`, `lead_cook` is offered first. If Gurupada rejects or times out, it offers to Rakesh.
   - Only `lead_cook === true`, `manager`, or `owner` can toggle menu sold-out (`PATCH /api/v1/orders/menu/:id/toggle-sold-out` and KDS Sold-Out drawer on `CookKDSPage.tsx`) or take over another cook's ticket (`POST /api/v1/kitchen/kots/:id/take-over`); a non-lead cook receives `403`. (Regular cooks can still reject an item as out-of-stock on their own active KOT via `/api/v1/kitchen/kots/:id/reject-item`.)
2. **Waiter & Housekeeping & Cook Visibility / Endpoint RBAC Hardening:**
   - **Cooks:** Zero billing, reports, or guest data (`/api/v1/orders/kitchen-tickets` sanitized to strip `guestName`, `subtotalPaise`, `taxPaise`, `totalPaise`; `/api/v1/checkout/*`, `/api/v1/printing/*`, `/api/v1/checkin/*`, `/api/v1/reports/*`, `/api/v1/reminders/*` return `403`).
   - **Waiters:** `/api/v1/orders/my-orders` and `/api/v1/orders/waiter-tickets` and `/api/v1/orders/waiting-pickup` scoped for `waiter` role to orders placed by, assigned to, or routed/escalated to that waiter; `/api/v1/orders/:id/waiter-accept`, `waiter-pickup`, `delivered`, `status` require explicit authorized roles.
   - **Housekeepers:** `/api/v1/rooms` omits `currentStay` guest names/mobiles and pricing for `housekeeping`; `/api/v1/housekeeping/tasks` returns tasks offered/assigned to that housekeeper or unassigned `to_do` tasks (with no guest names/IDs/billing).
   - **Device Limits & Shared PIN Login:**
     - Persist push devices in `db.data.staffPushDevices` (instead of volatile RAM only).
     - Enforce **max 3 active devices per user** across registered push devices and active distinct device sessions (tracking `device_id` across cookie/device login; on a 4th distinct device when 3 active devices already exist, reject with `403` `"Device limit of 3 reached. Sign out or revoke an existing device first."` or allow management to revoke from `/settings/users`).
     - Shared device PIN login (`/api/v1/auth/pin-login`): requires a registered unrevoked `deviceToken` + user's own `identifier` + 4-6 digit PIN; forbidden for `owner`, `manager`, `reception`, and users with `must_change_password === true`.

---

## 5. One-Time CLI (`npm run staff:create`), Demo Users, Backup & PostgreSQL

### 5.1 Backup & Git Hygiene (First Execution Step)
- Update `.gitignore` to ignore `db/seeds/staff.local.json` and `db/seeds/*.local.json`.
- Update [`scripts/backup.js`](scripts/backup.js) so it reads `DATA_FILE` from `.env` / environment (resolving relative to `apps/api`, defaulting to `apps/api/coastal_view.dev.json` in dev) and **explicitly refuses** to read or overwrite git-tracked `coastal_view.json` unless `--allow-tracked` is passed.
- Run backup of `apps/api/coastal_view.dev.json` into `backups/` before creating any accounts.

### 5.2 One-Time Account Creation Command (`npm run staff:create`)
- Script: `scripts/create-staff-accounts.mjs` (invoked via root `npm run staff:create` or `npm --prefix apps/api run staff:create`).
- Reads `db/seeds/staff.local.json` (gitignored). Validates lowercase unique usernames, single valid role, optional `mobile`, `lead_cook` flag.
- **Data target guard:**
  - JSON mode (default): resolves `DATA_FILE` relative to `apps/api` (writing ONLY to `apps/api/coastal_view.dev.json` in development) and **aborts with error** if the resolved path points to git-tracked `apps/api/coastal_view.json` or root `coastal_view.json`.
  - PostgreSQL mode (`--pg` or `DATABASE_DIALECT=postgres`): connects via `pg.Pool` (`DATABASE_URL`), ensures schema (`infra/migrations/002_staff_accounts_auth.sql`), upserts/inserts roles, users, settings (`manager_has_reception_permissions = 'true'`, `routing_settings` with `preferLeadCookOnEqualLoad: true`), and audit logs inside a transaction.
- Sets `must_change_password = true`, `temp_password_expires_at = now + 48h`, `require_2fa_setup = true` (for `owner`/`manager`), `totp_enabled = false`, `is_active = true`.
- Audits `user:create` (zero secrets) and sets `staffShifts` / `staffStatuses` `on_duty: false` initially.
- Prints the generated temporary passwords **ONCE** to stdout as a terminal table (`Name`, `Username`, `Role`, `Temp Password`, `Expires (IST)`). Supports `--dry-run` (validates without mutating DB or printing passwords).

### 5.3 Existing Development Demo Users (Found in `apps/api/coastal_view.dev.json`)
Inspection of `apps/api/coastal_view.dev.json` confirms **9 active demo users**:

| ID | Username | Email | Full Name | Role | Existing History in `coastal_view.dev.json` | Planned Action |
|---|---|---|---|---|---|---|
| `usr_owner` | `owner` | `owner@coastalview.local` | Anirban Banerjee | `owner` | 0 orders, 0 audits | Soft-disable (`is_active: false`) |
| `usr_manager` | `manager` | `manager@coastalview.local` | Pooja Sharma | `manager` | 4 orders, 11 audits, 10 alarms | Soft-disable (`is_active: false`) — **keep record** |
| `usr_reception` | `reception` | `reception@coastalview.local` | Siddharth Roy | `reception` | Referenced in seed reservations | Soft-disable (`is_active: false`) — **keep record** |
| `usr_waiter` | `waiter` | `waiter@coastalview.local` | Amit Halder | `waiter` | 18 audits | Soft-disable (`is_active: false`) — **keep record** |
| `usr_cook` | `cook` | `cook@coastalview.local` | Chef Suresh Das | `cook` | 10 audits, 1 alarm | Soft-disable (`is_active: false`) — **keep record** |
| `usr_housekeeping` | `housekeeping` | `housekeeping@coastalview.local` | Rina Mondal | `housekeeping` | 0 orders, 0 audits | Soft-disable (`is_active: false`) |
| `usr_waiter2` | `waiter2` | `waiter2@coastalview.local` | Rohan Jana | `waiter` | 0 orders, 0 audits | Soft-disable (`is_active: false`) |
| `usr_cook2` | `cook2` | `cook2@coastalview.local` | Chef Bikram Roy | `cook` | 0 orders, 0 audits | Soft-disable (`is_active: false`) |
| `usr_housekeeping2` | `housekeeping2` | `housekeeping2@coastalview.local` | Mina Patra | `housekeeping` | 0 orders, 0 audits | Soft-disable (`is_active: false`) |

- **None are deleted** (preserving all order, alarm, reservation, and audit history).
- **Order of operations:** Create & verify all 8 real accounts first -> verify login/routing/tests -> soft-disable all 9 demo users (`is_active: false`, revoke sessions, set `OFF_DUTY`, audit `user:disabled` with reason `"Deactivated development demo account after real staff provisioning"`).
- **Production startup guard (`apps/api/src/server.ts`):**
  - Remove `{ forceSeedUsers: true }` from `server.ts`.
  - When `NODE_ENV === "production"`, check for any active demo account (`DEMO_USER_IDS` / `@coastalview.local` demo accounts) or `ENABLE_DEV_ROLE_SWITCHER === true`; if found, log fatal error and exit (`process.exit(1)`) before listening.
  - Role switcher stays OFF (`ENABLE_DEV_ROLE_SWITCHER=false`, `VITE_ENABLE_DEV_ROLE_SWITCHER=false`).

---

## 6. Audit Logging & Automated Test Plan

### 6.1 Audit Events (Zero Secrets Logged)
- `user:create`, `user:updated` (mobile / `lead_cook`), `user:disabled`
- `auth:login` (with `firstLogin: true` flag on initial login), `auth:temp_password_expired`
- `auth:password_change`, `user:password_reset`, `owner:recovery_completed`
- `auth:2fa_enrolled`, `auth:2fa_verified`, `auth:recovery_code_used`
- `auth:lockout`, `auth:portal_mismatch`, `auth:pin_lockout`, `auth:pin_rejected_role`

### 6.2 Test Suite (`apps/api/test/staff-accounts.test.ts` + Full Workspace Run)
1. **Provisioning & Account Integrity:** All 8 real accounts exist with exact lowercase usernames (case-insensitive login works, duplicate case variants rejected), single roles, `gurupada.lead_cook === true`, `manager_has_reception_permissions === true`, optional `mobile` editable via API, zero plaintext passwords in JSON/audit/logs.
2. **Portal Isolation:** Each person logs in ONLY on their assigned page (`/manager` for `anirban` & `pooja`, `/kitchen` for `gurupada` & `rakesh`, `/staff` for `tarun`, `milon`, `soumodip`, `souvik`); wrong portal returns `403` and sets no cookie.
3. **First-Login Forced Password Change & 48h Expiry:** Fresh account has `must_change_password: true`; login cookie is blocked (`403`) on all operational endpoints and PIN login until password is changed; expired (> 48h) temporary password returns `403` and logs `auth:temp_password_expired`.
4. **Owner & Manager 2FA Enrollment + Recovery:** After password change, `anirban` and `pooja` receive `403 MUST_ENROLL_2FA` on all operational routes until `/auth/2fa/setup` (QR + manual key) and `/auth/2fa/verify-setup` succeed; returns 10 single-use recovery codes once; subsequent login requires TOTP or recovery code (consumed after 1 use).
5. **Password Policy:** Rejects `< 10` chars, username, full name / token, `"coastal"`, `"hotel"`, `name@Coastal` style passwords (e.g., `Anirban@Coastal1`, `Pooja@Coastal2026`, `Gurupada@Coastal9`), common passwords, and reusing the current/previous password.
6. **Reset Hierarchy & Session Revocation:** Manager resets cook/waiter/housekeeping (`200`, generates random 16-char password, terminates active sessions) and gets `403` attempting to reset `pooja` or `anirban`; Owner resets `pooja` (`200`, terminates sessions) and gets `403` on `/users/:id/reset-password` for `anirban`; Owner recovery works via `/auth/owner-recovery` with recovery code.
7. **Lead Cook Routing & Permissions:** With equal loads, tickets offer to `gurupada` first (toggled by `preferLeadCookOnEqualLoad`), fall back to `rakesh` on reject/timeout; unequal lower load goes to `rakesh`; `gurupada` can mark items sold out & take over `rakesh`'s ticket, while `rakesh` receives `403`.
8. **3-Device Limit & Shared PIN Login:** 4th distinct device session/push registration is rejected (`403`); registered-device PIN works for cook/waiter/housekeeping after password change and always returns `403` for `anirban` and `pooja`.
9. **Demo User Deactivation & Production Startup Guard:** All 9 demo users are `is_active: false`, fail login (`403`), preserve history; `assertProductionSafeStartup()` throws when any demo user is active in `production`.
10. **Strict RBAC 403 Matrix & Zero Data Leaks:** Cooks get `403` on billing/reports/guest/POS/settings/users and see no guest names or amounts on KDS; waiters see only POS, own orders & delivery (`403` on kitchen/reports/billing/users); housekeepers see only their tasks & room numbers (`403` on kitchen/POS/reports/billing/users, no guest names in `/rooms`).

---

## 7. Final Report & Password Handoff Format (After `"go"`)
After execution completes, the report will contain:
- Verification summary (demo user deactivation list + test results + git/secret cleanliness check).
- A status table with **only**: `Name`, `Username`, `Role`, `Flags`, `2FA Status`, `Account Status` (never passwords).
- Clear step-by-step instructions for handing each one-time temporary password safely to its owner.
