# Stage 9 Plan: Reports, Backups, Security Hardening & Production VPS Go-Live

## Objective
Deliver the final operational and production infrastructure layer for Coastal View OS, equipping hotel owners and managers with deep financial & GST intelligence, automated database disaster recovery, zero-compromise security hardening, and turn-key deployment scripts for a Hostinger VPS.

---

## 1. Manager & Owner Reporting Intelligence
Develop analytical reporting dashboards and exportable spreadsheets/PDFs for hotel operations:

### A. Daily Manager Flash Report
- **Occupancy & Inventory:** Total rooms (16), occupied count, available, dirty/maintenance, occupancy rate (%).
- **Key Metrics:** ADR (Average Daily Rate), RevPAR (Revenue Per Available Room).
- **Revenue Breakdown (in integer paise):** Room tariff revenue, Restaurant & F&B sales (dining vs room service), Extra charges (extra beds, driver rooms), Advance deposits received.
- **Folio Settlements:** Cash vs UPI vs Card breakdown with shift cashier accountability.

### B. GST & Tax Compliance Report (Monthly / Quarterly)
- **GSTR-1 & GSTR-3B Ready:** Summary table of all sequential tax invoices issued (`CV/YYYY-YY/XXXXXX`).
- **CA Slabs Separation:**
  - Room Accommodation at 12% (Rooms > ₹1,000 and <= ₹7,500/night).
  - Restaurant & Dining Food at 5% (CGST 2.5% + SGST 2.5%).
  - Taxable Value, CGST Amount, SGST Amount, Total Invoice Value.
- **Export Formats:** CSV spreadsheet export and printable A4 report for the chartered accountant.

### C. Kitchen & Restaurant POS Analytics
- Best-selling menu items (volume and revenue contribution).
- Order turnaround time (placed to ready to delivered).
- Revenue per room from room service vs direct dining.

---

## 2. Automated Database Backup & Disaster Recovery

### A. Automated Backup Automation
- **Backup Engine:** Script utilizing `pg_dump` to create compressed, timestamped database dumps.
- **Encrypted Archives:** Sensitive guest data and ID documents encrypted at rest using AES-256-GCM before storage.
- **Retention Schedule:**
  - Hourly snapshots for the past 24 hours.
  - Daily backups retained for 30 days.
  - Monthly archives retained for 1 year.
- **Disaster Recovery Restore Script:** One-command database restoration (`npm run db:restore <backup_file>`) with schema validation and data integrity checks.

---

## 3. End-to-End Security Hardening & Audit

### A. Zero Secrets Exposure & Credential Hardening
- Audit every `.env` and configuration file across all workspaces. Ensure zero hard-coded secrets or credentials.
- Rotation guidelines and automated secret generation helpers (`openssl rand -hex 32`).

### B. Network, Headers & Application Hardening
- **Helmet & CSP:** Content Security Policy restricting script execution, frame injection, and XSS.
- **CORS Lock:** Strictly restrict origins to the production domain and authenticated mobile client.
- **Rate Limiting:** Granular rate limits for sensitive routes (`/auth/login`, `/integrations/website/bookings`, `/checkout`).
- **Audit Log Immutability:** Enforce append-only write permissions on audit log records (`audit_logs` table).

---

## 4. Production Hostinger Ubuntu VPS Deployment

### A. Production Topology
- **Server:** Hostinger Ubuntu 22.04 / 24.04 LTS VPS.
- **Containerization & Orchestration:** Docker Compose multi-container stack:
  1. `coastal-view-api`: Node.js Express production server with clustering.
  2. `coastal-view-web`: High-performance Nginx static web server serving the SPA.
  3. `coastal-view-db`: PostgreSQL 16 Alpine container with persistent volume and tuned connection pool.
- **Reverse Proxy & SSL:** Host Nginx with automatic Let's Encrypt SSL certificates (Certbot), HTTP/2, and gzip/brotli compression.
- **Process Supervisor & Health Monitoring:** Systemd service unit + Docker health checks with auto-restart policies.

### B. Turn-Key Deployment Scripts
- `deploy/setup-vps.sh`: Installs Docker, Docker Compose, Nginx, UFW firewall, fail2ban, and sets up swap space.
- `deploy/deploy.sh`: Zero-downtime pull, build, run database migrations, and hot-reload containers.
- `deploy/nginx.conf`: Production SSL reverse proxy configuration.

---

## 5. Verification & Test Plan
1. **Reporting Integrity Test:** Verify that daily revenue and GST breakdowns calculate with exact paise-precision matching CA slabs.
2. **Backup & Restore Test:** Run automated backup script, wipe test database, restore from archive, and verify zero data loss.
3. **Security Audit Check:** Automated scan verifying CORS headers, rate limiting, and replay prevention.
4. **Docker Production Build:** Verify that production Dockerfiles build and start cleanly with production environment flags.

---

*Ready for your review and approval. Reply with **"go"** to begin Stage 9 implementation.*
