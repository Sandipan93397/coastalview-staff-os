# Coastal View OS: Separate Logins Per Role Architecture & Implementation Plan

## 1. Objectives & Security Principles
- **No Shared Accounts:** Every individual staff member has their own named account with a unique username/mobile number.
- **No Role Switching in Production:** The role switcher pills and demo endpoints are deactivated by default, enclosed strictly behind `ENABLE_DEV_ROLE_SWITCHER=false`.
- **Role-Gated Entry Points:**
  - `/manager`: Restricted strictly to `owner` and `manager` roles (username/password login for now; 2FA TOTP will be added later).
  - `/staff`: Restricted strictly to `reception`, `waiter`, and `housekeeping` roles.
  - `/kitchen`: Dark-themed terminal interface restricted strictly to `cook` role.
  - `/login`: Universal fallback login that validates credentials and redirects to the user's role-specific home screen.
  - Cross-portal rejection: If an account attempts to sign in via the wrong portal (e.g., a cook logging into `/manager`), authentication is denied with: *"This account cannot use this page"*, zero session cookies are issued, and an audit entry is recorded.
- **Server-Side Enforcement:** RBAC permissions are enforced on every API route via Express middleware. Client routing guards prevent unauthorized navigation, rendering an *"Access Denied (403)"* view.
- **Zero Default Passwords:** The system never ships with hardcoded or seeded default passwords. The initial owner account is provisioned via an interactive one-time setup CLI tool (`scripts/setup-owner.js`).

---

## 2. Cryptographic Standards & Account Model

### 2.1 Password & PIN Hashing
- **Argon2id for Passwords:** Passwords will be hashed using `Argon2id` (memory: 64MB, iterations: 3, parallelism: 1) via `@node-rs/argon2` / `argon2`.
- **Strong Password Policy:**
  - Minimum 10 characters.
  - At least one uppercase letter, one lowercase letter, one digit, and one special symbol.
  - Force password change flag: `must_change_password: true` for newly created staff accounts.
- **PIN Hashing for Shared Devices:**
  - 4 to 6 digit numeric PINs for shared floor devices (cook, waiter, housekeeping only).
  - Hashed with Argon2id / HMAC-SHA256 with salt.
  - Never permitted for `owner`, `manager`, or `reception`.

### 2.2 Schema Extensions (`UserRecord`, `DeviceRecord`, `SessionRecord`)
```typescript
export interface UserRecord {
  id: string; // usr_xxxx
  username: string; // unique, e.g. "pooja.sharma" or mobile "9830012345"
  email: string; // unique
  mobile: string;
  full_name: string;
  role_id: string; // Single assigned role (owner, manager, reception, waiter, cook, housekeeping)
  additional_roles?: string[]; // Owners can optionally hold secondary roles
  password_hash: string;
  pin_hash?: string | null; // For shared tablet/device PIN login
  must_change_password: boolean;
  totp_secret?: string | null;
  totp_enabled: boolean;
  is_active: boolean; // false = disabled account (all sessions terminated immediately)
  failed_login_count: number;
  locked_until?: string | null; // Lockout after 5 failed password attempts
  failed_pin_count: number;
  pin_locked_until?: string | null; // Lockout after 3 failed PIN attempts
  created_at: string;
  updated_at: string;
  last_login_at?: string | null;
}

export interface DeviceRecord {
  id: string; // dev_xxxx
  name: string; // e.g. "Kitchen Tablet 1", "Waiter Terminal A"
  device_token_hash: string; // SHA-256 hash of device secret stored in device storage
  registered_by: string; // User ID of manager/owner who approved device
  allowed_roles: RoleName[]; // ["cook"] or ["waiter", "housekeeping"]
  is_revoked: boolean;
  last_seen_at: string;
  created_at: string;
}

export interface UserSessionRecord {
  id: string; // sess_xxxx
  user_id: string;
  token_hash: string;
  device_id?: string | null;
  login_type: "password" | "pin";
  user_agent?: string | null;
  ip_address?: string | null;
  is_revoked: boolean;
  idle_expires_at: string; // Sliding window: 15m for manager/reception, 8h for kitchen
  absolute_expires_at: string; // Hard limit: 8h for manager/reception, 24h for kitchen
  created_at: string;
  last_active_at: string;
}
```

---

## 3. Dedicated Login Pages & UI Architecture

### 3.1 Portal Specifications
| Route | Allowed Roles | Theme & Aesthetics | Requirements |
| :--- | :--- | :--- | :--- |
| `/manager` | `owner`, `manager` | Elegant Coastal Sand & Deep Bay Navy (`#14307a`), executive badge | Password only (TOTP 2FA deferred to later stage) |
| `/staff` | `reception`, `waiter`, `housekeeping` | Clean Seaside warm beige, quick shift identifier | Password (or registered device PIN option) |
| `/kitchen` | `cook` | High-contrast Dark Kitchen theme (`bg-gray-950 text-white`), grease/steam-friendly large touch buttons | Password or Quick Cook PIN |
| `/login` | All roles | Universal fallback login with auto-detection | Redirects to role home screen |

### 3.2 Portal Gatekeeper Logic
```typescript
function validatePortalAccess(role: RoleName, portal: "manager" | "staff" | "kitchen"): boolean {
  if (portal === "manager") return role === "owner" || role === "manager";
  if (portal === "staff") return ["reception", "waiter", "housekeeping"].includes(role);
  if (portal === "kitchen") return role === "cook";
  return true;
}
```
If `validatePortalAccess` returns `false`:
- HTTP 403 Forbidden with `{ error: "This account cannot use this page" }`.
- Session cookie is NOT issued.
- Audit log records `auth:portal_mismatch`.

### 3.3 Header & Profile Menu Redesign
- Remove the top header role pills (`Role: Owner`, `Role: Manager`, etc.).
- Dev switcher wrapped inside `if (import.meta.env.VITE_ENABLE_DEV_ROLE_SWITCHER === "true")`.
- Add **Profile Dropdown**:
  - Displays logged-in staff name, username, and role badge.
  - Action: **Change Password** (opens modal).
  - Action: **Sign Out** (revokes server session and clears cookie).

---

## 4. Role-Based Routing & Screen Segmentation

### 4.1 Home Screen Redirection Matrix
After successful login, the frontend routes the user automatically:
- `owner`, `manager` $\rightarrow$ `/` (Command Center / Executive Dashboard)
- `reception` $\rightarrow$ `/` (Floor View & Reservations Desk)
- `waiter` $\rightarrow$ `/pos` (Restaurant POS & Table Order Delivery)
- `cook` $\rightarrow$ `/kitchen-kds` (Kitchen Display System with acoustic bells)
- `housekeeping` $\rightarrow$ `/housekeeping` (Room Cleaning & Maintenance Tasks)

### 4.2 Route Guards & Boundary Protection
- Client-side `<RequireRole allowedRoles={[...]}>` wrapper on every internal route:
  - If role does not match, renders `<AccessDeniedPage />` explaining that this section is restricted, with a link to their authorized work station.
- Server-side `requirePermission(...)` on every API route:
  - `/api/v1/billing/*` $\rightarrow$ 403 Forbidden for `cook`, `waiter`, `housekeeping`.
  - `/api/v1/reports/*` $\rightarrow$ 403 Forbidden for `reception`, `cook`, `waiter`, `housekeeping`.
  - `/api/v1/guests/*` $\rightarrow$ 403 Forbidden for `cook`, `housekeeping`.
  - `/api/v1/users/*` $\rightarrow$ 403 Forbidden for anyone except `owner` and `manager`.

---

## 5. Session Timeouts & Shared Device PIN System

### 5.1 Per-Role Session Timeouts
- **Executive & Reception (`owner`, `manager`, `reception`):**
  - Idle timeout: 15 minutes of inactivity.
  - Absolute timeout: 12 hours.
- **Floor & Production (`waiter`, `housekeeping`):**
  - Idle timeout: 45 minutes.
  - Absolute timeout: 14 hours.
- **Kitchen KDS (`cook`):**
  - Idle timeout: 8 hours (prevents kitchen screen turning off during active dinner service).
  - Absolute timeout: 24 hours.

### 5.2 Device Registration & PIN Login (Shared Tablets/Phones)
1. **Device Registration:**
   - Manager navigates to `/settings/devices`.
   - Clicks *"Register Shared Device"* (e.g. "Kitchen Tablet Main").
   - System generates a secure one-time pairing key or QR code.
   - Device stores `device_token` in persistent local storage.
2. **PIN Authentication (`POST /api/v1/auth/pin-login`):**
   - Device presents `device_token` along with staff `username` and 4-6 digit numeric `pin`.
   - Backend verifies:
     - Device is active and not revoked.
     - User role is permitted on this device (`cook`, `waiter`, or `housekeeping`).
     - Rejects immediately if user is `owner`, `manager`, or `reception` (*"PIN login not permitted for management or front desk"*).
     - Verifies PIN hash. 3 consecutive failed PIN attempts locks the user's PIN for 30 minutes.
   - Issues a device-bound session.

---

## 6. Staff Management Screen (Owner & Manager)
Located at `/settings/users`:
1. **Staff Directory:**
   - List of all staff with Name, Username, Mobile, Role, Status (`Active` / `Disabled`), Last Login IST, and Active Sessions count.
2. **Account Actions:**
   - **Create Staff Member:** Input full name, username, mobile, role, and temporary password. Checkbox: *Force password change on first login*.
   - **Configure PIN:** Option to assign 4-6 digit PIN for kitchen/waiter staff.
   - **Reset Password:** Generates a secure temporary password and flags `must_change_password: true`.
   - **Disable / Terminate Account:** Instantly flips `is_active: false` and revokes all active database sessions in real time. The user's next request receives HTTP 401.
   - **Registered Devices Tab:** View active tablets, last seen timestamp, and one-click *Revoke Device* button.

---

## 7. Interactive One-Time Setup CLI (`scripts/setup-owner.js`)
- Completely removes seeded default owner passwords from code repository and seed files.
- Command: `npm run setup:owner`
- Prompts administrator in terminal:
  - Full Name
  - Username / Mobile
  - Email
  - Secure Password (verified against password complexity rules)
  - Sets up initial owner account (TOTP 2FA can be enabled in a later phase).
- Commits initial owner to database with zero default credentials in git history.

---

## 8. Audit Logging & Security Hardening
- Audit every sensitive authentication event with timestamp, actor, entity, and action:
  - `auth:login:success`, `auth:login:failed`
  - `auth:portal_mismatch`
  - `auth:lockout`
  - `auth:pin:success`, `auth:pin:failed`, `auth:pin:lockout`
  - `auth:logout`
  - `auth:password_change`, `auth:password_reset`
  - `device:register`, `device:revoke`
  - `user:create`, `user:update_role`, `user:disable`, `user:terminate`
- Strict rate limiting:
  - `/api/v1/auth/login`: max 5 attempts per IP / account per 15 minutes.
  - Generic error messages: Always return *"Invalid credentials"* (never disclose whether username or password was incorrect).
  - Never use IP addresses to identify staff.

---

## 9. Comprehensive Test Plan

1. **Portal Role Guard Tests:**
   - Manager logs in via `/manager` with username/password $\rightarrow$ 200 OK, redirects to `/`.
   - Cook logs in via `/manager` $\rightarrow$ 403 Forbidden with *"This account cannot use this page"*.
   - Reception logs in via `/staff` $\rightarrow$ 200 OK, redirects to `/`.
   - Cook logs in via `/kitchen` $\rightarrow$ 200 OK, redirects to `/kitchen-kds`.
   - Any user logs in via `/login` $\rightarrow$ 200 OK, redirects to their respective home screen.

2. **API Permission Matrix Tests:**
   - Cook token makes direct request to `GET /api/v1/billing/folios` $\rightarrow$ 403 Forbidden.
   - Waiter token makes direct request to `GET /api/v1/reports/pnl` $\rightarrow$ 403 Forbidden.
   - Housekeeping token makes direct request to `GET /api/v1/guests` $\rightarrow$ 403 Forbidden.
   - Reception token makes direct request to `POST /api/v1/users` $\rightarrow$ 403 Forbidden.
   - Manager token succeeds on all above operations.

3. **Session Termination & Account Deactivation Tests:**
   - Staff member logs in and obtains active cookie.
   - Manager calls `PATCH /api/v1/users/:id/disable`.
   - Staff member makes immediate subsequent call $\rightarrow$ 401 Unauthorized, session revoked.

4. **Lockout & PIN Security Tests:**
   - 5 failed password attempts triggers account lockout and creates `auth:lockout` audit entry.
   - PIN login on unregistered device is rejected (403).
   - Manager attempt to use PIN login is rejected (400/403).
   - 3 failed PIN attempts locks PIN for 30 minutes.

5. **Dev Flag Integrity Test:**
   - When `ENABLE_DEV_ROLE_SWITCHER=false`, `/api/v1/auth/demo-switch` returns 404/disabled, and no role pills render in UI.

6. **Zero Seeded Password Test:**
   - Scan codebase to guarantee no hardcoded passwords exist in repo.
