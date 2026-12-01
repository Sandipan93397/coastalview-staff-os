# Coastal View OS — Production Deployment Plan (Hostinger VPS)

**Target OS:** Ubuntu 24.04 LTS (Hostinger VPS, ~4 vCPU / 8 GB RAM)  
**Runtime Stack:** Node.js 22 LTS, PostgreSQL 17 (localhost only), Nginx, Certbot (Let's Encrypt), systemd, UFW, fail2ban, unattended-upgrades, chrony  
**Baseline Commit:** `9553b8a` (`chore: snapshot current state before Hostinger VPS deployment prep`)

---

## 0. Non-Negotiable Rules & Security Boundaries

1. **Zero Secret Exposure:** The assistant never receives, asks for, stores, or prints any server password, SSH key, API key, database password, or token, and never connects directly to the VPS. All server commands are executed by the owner over SSH.
2. **No Secrets in Git:** Production secrets live solely on the VPS in `/etc/coastalview/*.env` (`chown root:root`, `chmod 0600`). Only `.env.production.example` (placeholders only) is committed to git.
3. **Gate Enforcement:** Nothing goes live with real guest data until **every Gate in Stage A passes**.
4. **Reuse Existing Modules:**
   - **Settings & GST Engine:** `apps/api/src/modules/settings/settings.router.ts`, `apps/web/src/pages/SettingsPage.tsx`, `packages/shared/src/tax/gst-engine.ts`
   - **Backup & Restore:** `scripts/backup.js`, `scripts/restore.js`
   - **Alarm & Routing Engine:** `apps/api/src/modules/alarms/`, `apps/api/src/modules/routing/routing.service.ts`, `apps/api/src/modules/routing/routing.pgboss.ts`
   - **Android Staff App:** `apps/staff-android/` (`config.properties` driven, `USAGE_ALARM`, foreground service, readiness check)
   - **Automated Tests:** `apps/api/test/*.test.ts`, `packages/shared/test/*.test.ts`, `tests/*.spec.ts`
   - **Existing Infra:** `infra/docker-compose.yml`, `infra/migrations/`

---

## 1. Target Host & Process Architecture

| Hostname | Role | Indexing | Session Cookie |
| :--- | :--- | :--- | :--- |
| `hotelcoastalview.online` / `www.` | Public website (`mandarmaniproject`) or Coming Soon page (`SITE_LAUNCHED=false`) | `noindex` until `SITE_LAUNCHED=true` | None / site-only |
| `app.hotelcoastalview.online` | Staff Web App (`apps/web` SPA) | `X-Robots-Tag: noindex, nofollow` | `coastal_session` (Host-only, `Secure`, `HttpOnly`) |
| `order.hotelcoastalview.online` | Guest QR Portal (isolated from staff routes) | `X-Robots-Tag: noindex, nofollow` | `guest_portal_session` (Host-only, `Secure`, `HttpOnly`) |
| `api.hotelcoastalview.online` | Backend REST/SSE API (`apps/api`) | `X-Robots-Tag: noindex, nofollow` | Exact CORS allowlist |

### Systemd Services (Non-root dedicated user `coastalview`)
- `coastalview-api.service`: Express API (`apps/api/dist/server.js`) bound to `127.0.0.1:4000`
- `coastalview-worker.service`: Background `pg-boss` worker (alarm escalation, routing ticks, checkout reminders, email queue, reconciliation)
- `coastalview-web.service` (or Nginx static root for `apps/web/dist` + website proxy): Static/SSR web serving with zero-downtime symlink release switching (`/opt/coastalview/current` → `/opt/coastalview/releases/<tag>`, keeping last 5 releases)

---

## 2. Staged Execution Plan

### STAGE A: Read-Only Gate Check (STOP & Report)
Inspect the codebase and git history without modifying runtime behavior, and report **PASS** or **FAIL** with concrete file/command evidence for all 6 gates:
1. **PostgreSQL Storage & Migrations:** Confirm data is stored in PostgreSQL with migrations, JSON store (`DATA_FILE` / `MemoryDbClient`) is not used in production, and production startup refuses to boot if `DATA_FILE` or any JSON store is configured.
   - *Failure Action:* **STOP immediately** and write `docs/postgres-migration-plan.md` (full blueprint schema with `btree_gist` exclusion constraint against double booking, append-only `payments`/`invoices`/`audit_logs`, JSON→PostgreSQL migration script with `--dry-run`, row counts, checksums, and rollback) and wait for `"go"`.
2. **Production Auth & Demo Safety:** Confirm all demo users are inactive, `ENABLE_DEV_ROLE_SWITCHER` is `false`, no `123456` TOTP bypass exists, and production startup guard refuses to start otherwise.
3. **HTTPS, Cookies, CORS & `noindex`:** Confirm all hosts enforce HTTPS, cookies are host-only and `Secure` (`HttpOnly`), CORS is exact, and `noindex` is set on staff, portal, and API hosts.
4. **Repository & Git History Secret Scan:** Scan repo and git history for hard-coded domains, `localhost` URLs, keys, or passwords (including the old Gmail app password previously in `.env.example`) and list everything found for rotation.
5. **Fresh-DB Test, Lint & Type-Check:** Run full test suite, lint, and type-check on a fresh database.
6. **PostgreSQL Job Execution:** Confirm reconciliation, alarm, and routing jobs execute on PostgreSQL (not JSON store).

---

### STAGE B: Production Build & Infrastructure Files (`infra/`, `scripts/`, `docs/`)
Deliver after Stage A passes (and any required PostgreSQL migration is approved & completed):
1. **Production Build & Readiness:** Build scripts for API, web app, and guest portal; build version stamp; `/health` (liveness) and `/ready` (PostgreSQL + queue + storage checks).
2. **Systemd Units:** `coastalview-api.service`, `coastalview-worker.service`, and web serving config under non-root `coastalview` user, `Restart=on-failure`, `MemoryMax`, and `journald` logging.
3. **Nginx Server Blocks:** `hotelcoastalview.online` / `www`, `app.`, `order.`, and `api.` with Let's Encrypt HTTPS, HTTP→HTTPS and `www` redirects, HSTS (without `preload`), gzip, security headers, upload size limits (ID photos), per-host rate limits, `proxy_buffering off` + long timeouts for SSE/WebSocket, `X-Forwarded-*` headers, deny rules for dotfiles and `.map` source maps, and host-level isolation between guest portal and staff endpoints.
4. **Idempotent Server Setup (`scripts/server-setup.sh`):** Creates `deploy` user, SSH key-only auth, disables root/password login, configures UFW (`22`, `80`, `443`), `fail2ban`, `unattended-upgrades`, swap, UTC timezone (IST UI display), `logrotate`. Prints every planned change and prompts for confirmation before applying.
5. **Release & Rollback (`scripts/deploy.sh`, `scripts/rollback.sh`):** Tagged git commit deployment, pre-deploy `pg_dump`, forward-only migrations, symlink switch (retaining last 5 releases), service reload, automated smoke-test check with automatic rollback on failure.
6. **PostgreSQL 17 Hardening:** Least-privilege app role (no superuser; `INSERT`-only on `audit_logs`; no `UPDATE`/`DELETE` on `payments`, `invoices`, `refunds`), separate read-only reporting role, `pg_hba.conf` localhost-only, VPS tuning (`shared_buffers`, `effective_cache_size`, `work_mem`), `pg_stat_statements` enabled.
7. **Backups & PITR (`scripts/restore.sh`):** Continuous WAL archiving (`pgBackRest` or `WAL-G`) to private Mumbai S3 bucket (write-only, no delete credentials), daily full base backup + daily encrypted `pg_dump` (30 daily / 12 monthly retention), ID document bucket versioning + secondary copy, `scripts/restore.sh` for point-in-time restore on a separate test server, and alert if backup fails or is >26 hours old.
8. **Monitoring & Alerts:** Uptime checks per host, SSL expiry alerts, Sentry integration, CPU/RAM/disk/DB-connection alerts, queue depth, failed webhook/email alerts, and alarm-heartbeat-stopped alert.
9. **Optional Cloudflare Notes:** DNS, proxy, WAF, Turnstile, Access for dev addresses, and Nginx `real_ip` config (never identifying guests by IP).
10. **Env Reference (`docs/env-reference.md` + `.env.production.example`):** Every variable documented with purpose, secret flag, and safe placeholder example.

---

### STAGE C: Staging First
- Config & guide for staging (`staging.`, `app-staging.`, `order-staging.`, `api-staging.`) with isolated DB, test Firebase project, Razorpay TEST keys, test mail catcher, `noindex`, and data-masking script for any copied data.
- Owner deploys to staging, runs `scripts/smoke-test.sh` and Android debug build against staging, and reports results before touching production.

---

### STAGE D: Non-Technical Production Runbook (`docs/deployment-runbook.md`)
Step-by-step numbered guide (exact copy-paste command, expected output, verification check, and failure recovery) covering:
1. VPS purchase, IP, SSH key setup.
2. First SSH login & running `scripts/server-setup.sh`.
3. Package installation, PostgreSQL 17 & roles, `/etc/coastalview/*.env` (`chmod 600`).
4. DNS records & propagation verification.
5. Certbot HTTPS certificates.
6. Data migration/restore, count verification, and `npm run staff:create` (paper password handoff).
7. Deploy, smoke tests, backups, monitoring, and first restore drill.
8. Live Razorpay, SMTP, WhatsApp, and OCR activation only after individual test passes.
9. Guest website launch (`SITE_LAUNCHED=true` toggle when ready).
10. Signed Release Android APK (`https://app.hotelcoastalview.online`, cleartext disabled), keystore backup warning, private APK hosting, per-phone readiness & locked-screen alarm tests.
11. Room QR card printing (`order.hotelcoastalview.online`) and per-room verification.
12. Day-to-day operations (updates, rollback, logs, restarts, certs, backup checks, VPS resizing).

---

### STAGE E: Smoke Tests & Go-Live Checks (`scripts/smoke-test.sh`)
- HTTPS/TLS, HTTP→HTTPS, `www` redirect, HSTS, security headers, `noindex` checks (including website before `SITE_LAUNCHED`).
- Cookie flags (`Secure`, `HttpOnly`, host-only, distinct staff vs portal names), strict CORS, portal-to-staff endpoint isolation.
- External port scan verification (only `22`, `80`, `443` open).
- Role-based login, first-login password change, 2FA enrolment, cross-role refusal.
- End-to-end guest order → manager confirm → waiter accept → cook prepare → pickup → delivery → locked Android alarm → checkout invoice & thank-you email.
- Razorpay webhook signature verification & idempotency (test mode first).
- Point-in-time restore drill on separate test machine + smoke test pass.
- Load test against agreed concurrency/latency targets (to be confirmed with owner).
- Failure drills: API stop (alert + auto-restart), 85% disk fill in staging (alert), worker kill (alert).
- Sign-off checklist, rollback plan, owner contact list, paper downtime procedure, and 2-week hypercare schedule.

---

## 3. Current Status & Next Action

- **Completed:** Current repository state committed at `9553b8a`; `docs/deployment-plan.md` created.
- **Waiting for:** Your **"go"** to begin **Stage A: Gate Check (read-only)**.
