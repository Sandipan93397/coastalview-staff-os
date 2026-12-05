# Server Downtime Root-Cause Evidence & Fix Plan

> **Status:** Evidence & Plan ready for review. **No code has been changed.** Waiting for your **`go`** before applying Step 2–4 fixes.  
> **Git Baseline:** `43a8e2d` (`master`).  
> **Security:** Zero passwords, keys, tokens, or connection strings are printed or stored in this plan.

---

## Step 1: Observed Evidence & Ranked Root Causes

### 1.1 Ranked Cause Table (Ordered by Outage Impact)

| Rank | Outage / Symptom | Proven Cause | Concrete Evidence / Proof |
|---|---|---|---|
| **1** | **Repeated full-site outages (`502` / `530` / connection refused on `dev-app` & `dev-api`)** | **Windows PC Sleep Timer (3 min) + Unsupervised Dev Processes + No OS Service** | `powercfg /q SCHEME_CURRENT SUB_SLEEP` returned `Current AC Power Setting Index: 0x000000b4` (**180 seconds / 3 minutes**). `Get-Service *cloudflared* *coastal*` returned **0 installed services**. Processes were running as ephemeral child tasks (`node dist/server.js`, `vite`) rather than a supervised Windows Service; any PC sleep, reboot, or terminal/IDE restart stops both servers immediately (observed directly via `[Notice] All your background tasks have been stopped due to server restart`). |
| **2** | **Server freezes in broken state or exits fatally on transient errors** | **Swallowed `uncaughtException`/`unhandledRejection` + Zero DB Startup Retry + Missing Express Error Middleware** | `apps/api/src/server.ts` (L10–15) logs `uncaughtException` and `unhandledRejection` **without shutting down cleanly**, leaving corrupted sockets/handles alive. `main()` (L18–23) calls `initPostgresRuntimeStore(db)` with **no retry/backoff**, exiting (`process.exit(1)`) on any transient DB cold-start/network blip. `apps/api/src/app.ts` has **no global 4-arg Express error handler** `(err, req, res, next)`. |
| **3** | **Event-loop stalls, high CPU/I/O, & risk of truncated/corrupt JSON state** | **Synchronous `fs.writeFileSync` on every `db.save()` + 14 Frontend Polling Loops** | `apps/api/src/db/client.ts` (L1744–1752) calls `fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2))` **synchronously on the main thread** on every mutation (`coastal_view.dev.json` is `215,624` bytes and growing), without atomic temp-file + `rename`. `apps/web/src/` runs **14 `setInterval` pollers** (`WaiterPage` 3.5s, `GuestOrdersPage` 4s, `GuestPortalPage` 4s, `HousekeepingPage` 4s, `TeamBoardPage` 4s, `DashboardPage` 3×5s, `StaffMobilePage` 6s, `AppShell` 10s, `OnlineBookingsPage` 15s) alongside SSE. |
| **4** | **Duplicate background job execution & memory growth** | **Both `server.ts` & `worker.ts` start `routingDispatcher` + Unbounded Singleton Chromium** | Both `apps/api/src/server.ts` (L22–23) and `apps/api/src/worker.ts` (L22–23) invoke `recoverDispatcherOnStartup` and `routingDispatcher.start(...)` with no PostgreSQL advisory lock. `apps/api/src/modules/printing/pdf-generator.service.ts` (L8) keeps a singleton Playwright Chromium `browserInstance` in RAM indefinitely with no idle-close or memory cap. |
| **5** | **Platform incompatibility if deployed on Hostinger Shared Web/Node.js Hosting** | **120s Request Timeout, Single Process, Shared RAM, No Always-On Worker** | Hostinger shared Web/Node.js hosting stops requests at **120 seconds** (killing long-lived SSE `/api/v1/alarms/stream`), disallows separate always-on background worker processes, and enforces tight shared memory limits that Chromium PDF generation (`pdf-generator.service.ts`) + Node API can exceed. |

### 1.2 Audit Across All 8 Dimensions
1. **Timeline & Entry (`dev-app` / `dev-api`):** Both `https://dev-app.hotelcoastalview.online` and `https://dev-api.hotelcoastalview.online/health` returned `200` once local ports `5173` and `4000` were restarted; earlier outages correspond to PC sleep (`180s` AC timeout), stale API uptime (`9970s` before rebuild), and background task termination on server restart. *(If you have specific Cloudflare Analytics `520`–`530` timestamps, paste them anytime and we can correlate them 1:1.)*
2. **Crash Causes:** `server.ts` swallows `uncaughtException`/`unhandledRejection` without graceful exit; no Express error middleware; `initPostgresRuntimeStore` fails fast on boot without backoff.
3. **Resources:** `alarms.router.ts` (L93–140) cleans up SSE listeners on `req.on("close")` / `res.on("error")`, but lacks an open-connection cap, `Last-Event-ID` resume, and `res.on("close")` fallback; `pdf-generator.service.ts` never closes idle Chromium instances; `client.ts` blocks the event loop with synchronous `JSON.stringify(..., null, 2)` + `writeFileSync`.
4. **Database:** Current `.env` uses `DATABASE_DIALECT=sqlite` + `DATA_FILE=./coastal_view.dev.json` (`215 KB`). In Postgres mode, `pg-store.ts` sets `max: 15`, `statement_timeout: 8_000`, `query_timeout: 8_000`, and runs `JSON.stringify` across all collections every `5s` (`periodicTimer`) plus on every `db.save()`.
5. **Request Load:** 14 frontend `setInterval` pollers generate continuous background load even when SSE is connected or browser tabs are hidden (`document.hidden`).
6. **Platform Limits:** Shared Node.js hosting (120s timeout, 1 process, no worker) **cannot** carry this app reliably in production; a KVM VPS or managed container host + Managed Postgres is required for production.
7. **Background Work:** `routingDispatcher` runs in both API and Worker without a DB lock; no worker heartbeat table/check exists in `/ready`.
8. **Network & Tunnel:** `cloudflared` was not installed as a Windows service (`Get-Service` returned none), and Windows AC sleep was set to `180s` (`0x000000b4`).

---

## Step 2: Fix Plan (Strictly Evidence-Backed)

### 2.1 Stop Crashes & Make Startup Resilient (`server.ts`, `worker.ts`, `app.ts`, `env.ts`)
- **Clean Crash Handling:** On `uncaughtException` / `unhandledRejection`, log structured fatal error, increment restart-reason state, flush pending writes (with a 3s timeout), and exit `1` so the process supervisor restarts cleanly instead of limping in a corrupted state.
- **Global Express Error Middleware:** Add a 4-argument `(err, req, res, _next)` handler in `apps/api/src/app.ts` returning safe JSON `500` without crashing the process, and wrap async routes.
- **Database Startup Retry with Exponential Backoff:** Update `initPostgresRuntimeStore` / `server.ts` / `worker.ts` to retry DB connection up to 10 times with jittered backoff (`1s → 2s → 4s … max 30s`) before failing, plus `pg-health` transient retry.
- **Safe Migrations & Startup Validation:** Validate required env vars at boot with clear error messages; guard migration execution with a PostgreSQL advisory lock (`pg_advisory_lock`) so concurrent API + Worker boots never race.

### 2.2 Stop Leaks, Event-Loop Stalls & File Corruption (`client.ts`, `alarms.router.ts`, `pdf-generator.service.ts`)
- **Atomic Debounced JSON Persistence:** Replace raw synchronous `fs.writeFileSync(this.filePath, ...)` in `MemoryDbClient.save()` with:
  - Coalesced/debounced async writes (e.g., `150ms` batching + compact JSON) via atomic write-to-temp (`filePath.tmp`) + `fs.renameSync` (and synchronous flush on `SIGTERM`/`SIGINT` exit) — eliminating event-loop stalls and preventing partial-write file corruption.
- **SSE Hardening & Leak Prevention:**
  - Track `sseClients` in a bounded `Map` (cap e.g. `200` connections), attach `res.on("close")` alongside `req.on("close")`, add `Last-Event-ID` ring buffer (last `100` alarm events) so reconnecting clients resume without full-table polls, and return `503` with `Retry-After` if overloaded.
- **Chromium Memory Cap & Idle Reclaim:** Automatically close `browserInstance` in `pdf-generator.service.ts` after `5 minutes` of inactivity, and add a configurable `MAX_HEAP_MB` watchdog that logs and triggers a graceful restart before OS OOM kill.

### 2.3 Database Pool, Timeouts & Transient Retries (`pg-store.ts`)
- Make pool size configurable (`PG_POOL_MAX`, default `10` for API, `5` for Worker so total stays well below Neon/Postgres plan limits), add `pool.on("error")` handler (never crash on idle client drop), retry transient `ECONNRESET` / `57P01` / `53300` errors with backoff, and add a `30s` keep-alive `SELECT 1` option if using a pausing DB.

### 2.4 Reduce Request Load (`apps/web/src/`)
- **Visibility-Aware Polling + SSE Push:** Pause/slow `setInterval` pollers when `document.hidden === true` and rely on SSE + `Last-Event-ID` with jittered reconnect backoff (`1s–30s` + random jitter) to prevent post-restart reconnect storms.
- **Request Deduplication:** Add a lightweight in-flight GET deduplicator for identical concurrent `/api/v1/*` requests.

### 2.5 Background Jobs & Single-Leader Worker (`worker.ts`, `routing.pgboss.ts`)
- Add `DISABLE_IN_PROCESS_WORKER=true` option on the API server when running a dedicated `worker.js` process, plus a PostgreSQL advisory lock (`pg_try_advisory_lock`) so **only one** dispatcher runs across processes.
- Add per-job timeout (`30s`), max retry limit (`3`), dead-letter recording, and a `worker_heartbeat` timestamp checked by `/ready` and monitoring.

### 2.6 Health, Readiness, Safe Mode & Graceful Degradation (`app.ts`, `status` page)
- **`GET /health`:** Fast liveness check (process alive, uptime, heap MB, event-loop lag ms, last restart reason).
- **`GET /ready`:** Checks DB reachability, vault storage writability, worker heartbeat freshness, and safe-mode status.
- **Safe Mode (`SAFE_MODE=true` or auto-triggered on high heap/lag):** Disables heavy background reports/dashboard auto-refresh while keeping check-in, orders, payments, and **alarm sound path** operational, showing a non-intrusive banner to staff.
- **Outage / Status Page (`/status`):** Public/internal system status page showing live service state, last restart reason, and incident log table.

### 2.7 Process Supervision & Hosting Options
- **Immediate Windows PC Reliability (Zero-Cost):**
  - Provide `scripts/windows/install-services.ps1` (using `nssm` / Windows Task Scheduler `AtStartup` + auto-restart on failure) for `CoastalViewAPI`, `CoastalViewWorker`, and `cloudflared` tunnel, PLUS a PowerShell command to disable Windows AC sleep (`powercfg /change standby-timeout-ac 0`) and a UPS checklist.
- **Production Hosting Options (Explicit Approval Needed Before Any Migration):**
  - **Option A (Recommended — ~\$6–\$12/month):** Small Linux KVM VPS (e.g. Hetzner CX22 ~\$4.50/mo or Hostinger KVM 1 ~\$5–\$8/mo + optional Managed Postgres ~\$15/mo or local Postgres container in `deploy/docker-compose.prod.yml`) running Docker Compose (`postgres`, `api`, `worker`, `web`, `cloudflared`) with `restart: unless-stopped`, memory limits, and healthchecks.
  - **Option B (Managed Cloud — ~\$20–\$45/month):** Managed container platform (Railway / Render / Fly.io) with separate `api` + `worker` services + Managed PostgreSQL (Neon Launch ~\$19/mo, no auto-pause).
  - **Rollback Plan:** Keep current Windows PC + JSON/Postgres snapshot backup (`npm run db:backup`); DNS/Tunnel switch back takes `< 2 minutes` by pointing the Cloudflare Tunnel route back to the previous origin.

---

## Step 3: Monitoring, Alerts & Incident Log

- **Internal Uptime & Watchdog Monitor:** Checks `/health` and `/ready` every `30s`; alerts Owner via existing Email/WhatsApp provider (rate-limited, 1 alert per outage + recovery notification) within 1 minute of failure, worker stop, memory > 85%, or certificate/tunnel drop.
- **Metrics Endpoint (`/api/v1/monitoring/metrics` — Owner/Manager):** Exposes memory RSS/heap, CPU, event-loop lag (`monitorEventLoopDelay`), active SSE clients, DB pool stats, RPM, `5xx` & `429` counts, queue depth, worker heartbeat, and an **Incident Log** table (`startedAt`, `endedAt`, `cause`, `fix`).
- **Optional Error Tracking:** Wire optional `SENTRY_DSN` hook (disabled when unset, zero secrets stored).

---

## Step 4: Verification (Soak, Chaos & Regression Tests)

1. **Regression & Chaos Test Suite (`apps/api/test/resilience.test.ts`):**
   - Atomic `db.save()` survives simulated mid-write interruption without corrupting JSON.
   - `uncaughtException` / DB outage triggers clean degraded/retry behaviour and `/ready` returns `503` while `/health` remains `200` (or recovers automatically when DB returns).
   - SSE disconnects (`res.close`) cleanly release client slots and cap overflow (`503` + `Retry-After`) during 1,000-reconnect burst simulation.
   - `SAFE_MODE=true` sheds heavy endpoints while preserving orders, payments, and alarms.
2. **8-Hour Soak Test Script (`scripts/soak-test.mjs`):** Simulates 10 staff devices, 5 PCs, 30 guest sessions, meal-time bursts, and SSE reconnects against a staging/local instance, logging RSS/heap/event-loop lag/5xx rate to verify flat memory and zero crashes.

---

### Reply **`go`** to begin implementing Step 2–4 (and let me know if you also have any specific Cloudflare error timestamps you want added to the evidence table).
