# Stage E: Go-Live Checklist, Failure Drills, Load Test & Hypercare Plan

Complete every item below on **staging** first, then on **production** before welcoming guests with live data.

---

## 1. Automated & Manual Verification Sign-Off

| Check | Command / Action | Owner Sign-Off |
| --- | --- | --- |
| **Staging Smoke Tests Pass** | `./scripts/smoke-test.sh --env staging` (0 failures) | `[ ]` |
| **Production Smoke Tests Pass** | `./scripts/smoke-test.sh --env production --vps-ip <VPS_IP>` (0 failures) | `[ ]` |
| **Role Login & 2FA** | Log in as Owner, Manager, Receptionist, Waiter, Cook, Housekeeper on `app.`; verify first-login password change + 2FA enrolment; verify wrong-role access is refused (`403`). | `[ ]` |
| **Full Guest Journey** | Guest scans room QR on `order.` -> places order -> Manager confirms -> Waiter accepts -> Cook prepares -> Pickup -> Delivered -> **Locked Android phone rings** -> Check-out creates GST invoice & thank-you email. | `[ ]` |
| **Razorpay Test & Live Webhook** | Verify invalid signature rejected (`400`/`401`), valid test webhook processed once, duplicate webhook idempotently ignored. | `[ ]` |
| **Restore Drill** | Run `scripts/restore.sh --target-time "<YYYY-MM-DD HH:MM:SS+00>" --pgdata /var/lib/postgresql/17/restore_test --port 5433`, verify row counts, run app smoke tests against port `5433`. | `[ ]` |

---

## 2. Realistic Load Test Targets *(Confirm Targets Before Running)*

Simulate concurrent resort traffic (example baseline using `k6` or `autocannon` against **staging**):
- **Target Concurrency:** `___` concurrent guest QR sessions on `order-staging.` + `___` concurrent staff SSE/API connections on `app-staging.` *(fill in your agreed targets, e.g. 50 guests + 20 staff)*.
- **Target Latency & Error Rate:** p95 API latency `< ___ ms` (suggested `< 300 ms`), `0%` HTTP 5xx errors, `0` dropped alarm events.
- **Verify:** Check `htop`, `free -h`, and `pg_stat_statements` during the run.

---

## 3. Failure Drills (Run in Staging / Pre-Launch Window)

| Drill | Exact Command | Expected Result | Sign-Off |
| --- | --- | --- | --- |
| **1. API Crash & Auto-Restart** | `sudo systemctl kill -s SIGKILL coastalview-api` | `systemd` restarts `coastalview-api` within 5s; `coastalview-monitor` fires alert if `/ready` dips. | `[ ]` |
| **2. Worker / Alarm Kill** | `sudo systemctl stop coastalview-worker && sudo /opt/coastalview/current/infra/monitoring/healthcheck-monitor.sh` | Monitor exits non-zero and sends `coastalview-worker.service is NOT active (alarm routing halted)` to `ALERT_WEBHOOK_URL`. Restart with `sudo systemctl start coastalview-worker`. | `[ ]` |
| **3. Disk 85% Alert (Staging Only)** | `sudo fallocate -l <SIZE_TO_85%> /tmp/disk-drill.bin && sudo /opt/coastalview/current/infra/monitoring/healthcheck-monitor.sh && sudo rm -f /tmp/disk-drill.bin` | Monitor fires `Root disk usage is 85% (threshold 80%)` alert immediately; space freed right after with `rm`. | `[ ]` |

---

## 4. Rollback Plan

If any critical issue occurs after go-live:
1. Run instant code rollback:
   ```bash
   cd /opt/coastalview/repo && ./scripts/rollback.sh
   ```
2. If a database restore is required, use `scripts/restore.sh` to recover to the exact minute before the incident and switch `coastalview-api` to the restored database.

---

## 5. Owner & Escalation Contact List

| Role | Name | Phone / WhatsApp | Notes |
| --- | --- | --- | --- |
| **Hotel Owner / Primary** | *(Fill in)* | *(Fill in)* | Holds `/etc/coastalview/api.env`, S3 & DNS access |
| **Technical / VPS Admin** | *(Fill in)* | *(Fill in)* | Hostinger VPS & SSH deploy key holder |
| **Front Desk Manager** | *(Fill in)* | *(Fill in)* | Staff password paper custodian & downtime lead |

---

## 6. Paper Downtime Procedure (If Internet / Power / VPS Is Down)

Keep a printed binder at Reception and Kitchen with:
1. **Paper Check-In Register:** Guest Name, Mobile, Room Number, Check-in Time, ID Type/Last 4 Digits, Advance Paid (₹), Signature.
2. **Pre-numbered Paper KOT / Order Slips:** Room/Table Number, Items, Qty, Time, Waiter Name, Kitchen Copy + Reception Copy.
3. **Offline UPI / Cash Receipt Book:** Record transaction reference ID and amount in ₹.
4. **Recovery:** As soon as Coastal View OS is back online, Reception enters the paper check-ins, KOT charges, and payments in chronological order and verifies cash/UPI totals match.

---

## 7. Two-Week Hypercare Schedule

- **Days 1–3 (Launch Intensive):**
  - Check `journalctl -u coastalview-api` and `coastalview-worker` every morning and evening.
  - Confirm daily `backup-cron.sh` succeeded (`last_success.epoch` < 24h) and test 1 guest checkout invoice + alarm per shift.
- **Days 4–7 (Stability Review):**
  - Review `pg_stat_statements` top slow queries, RAM/disk trends, and Sentry errors.
  - Verify SSL auto-renewal dry run (`sudo certbot renew --dry-run`).
- **Days 8–14 (Handoff to Normal Ops):**
  - Run a scheduled PITR restore drill from the previous night's S3 backup.
  - Archive hypercare notes and confirm `coastalview-monitor.timer` alerts are quiet.
