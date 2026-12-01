# Coastal View OS — Production Deployment Runbook (Hostinger VPS)

This guide is written **one numbered step at a time** so anyone can follow it safely.
**Never paste passwords, SSH private keys, or API keys into chat, git, or public files.** Only put them inside `/etc/coastalview/api.env` and `/etc/pgbackrest/pgbackrest.conf` on the server itself.

---

## Step 1: Buy and Set Up the Hostinger VPS

1. Log in to **Hostinger hPanel -> VPS**.
2. Choose **KVM 2 or KVM 4** (~4 vCPU, 8 GB RAM, **Ubuntu 24.04 LTS**). Choose **Mumbai / India** datacenter if available for lowest latency to guests and staff.
3. During setup, **paste your SSH public key** (`ssh-ed25519 ...` from `C:\Users\<You>\.ssh\id_ed25519.pub`).
   - *If you don't have an SSH key yet on Windows PowerShell:*
     ```powershell
     ssh-keygen -t ed25519 -C "coastalview-owner"
     Get-Content $HOME\.ssh\id_ed25519.pub
     ```
4. Note your VPS IPv4 address (example: `203.0.113.10` — replace `<VPS_IP>` in all commands below).

- **Expected output:** Hostinger shows VPS status **Running** with an IPv4 address.
- **How to check it worked:** On Windows PowerShell, run:
  ```powershell
  Test-NetConnection -ComputerName <VPS_IP> -Port 22
  ```
  You should see `TcpTestSucceeded : True`.
- **If it fails:** Wait 3–5 minutes for Hostinger provisioning to finish, or check the Hostinger VPS firewall panel to make sure port `22` is open.

---

## Step 2: First Login and Server Hardening (`server-setup.sh`)

1. Connect as `root` for the very first time:
   ```powershell
   ssh root@<VPS_IP>
   ```
2. Clone the repository into `/opt/coastalview/repo` and run the interactive setup script:
   ```bash
   git clone https://github.com/Sandipan93397/HotelCoastalView-Online.git /opt/coastalview/repo
   cd /opt/coastalview/repo
   bash scripts/server-setup.sh
   ```
3. Read the printed list of changes and type `y` then press **Enter**.
4. Log out of `root` and reconnect as the new non-root `deploy` user:
   ```bash
   exit
   ```
   ```powershell
   ssh deploy@<VPS_IP>
   ```

- **Expected output:** `Setup complete! Log out of root and reconnect as 'deploy@<VPS_IP>'.`
- **How to check it worked:**
  - `ssh deploy@<VPS_IP>` succeeds without asking for a password.
  - `ssh root@<VPS_IP>` is now **refused** (`Permission denied`).
  - `sudo ufw status` shows only ports `22/tcp`, `80/tcp`, and `443/tcp` allowed.
- **If it fails:** If `authorized_keys` was empty, the script refused to lock out SSH. Re-add your public key to `/root/.ssh/authorized_keys` via Hostinger's Browser Terminal and re-run `scripts/server-setup.sh`.

---

## Step 3: Install Packages, Database, Roles & Secrets Files

Run these commands as `deploy@<VPS_IP>`:

### 3A. Install Node.js 22 LTS, PostgreSQL 17, Nginx, Certbot & pgBackRest
```bash
# Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# PostgreSQL 17 official repo
sudo apt-get install -y curl ca-certificates
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc --fail https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" | sudo tee /etc/apt/sources.list.d/pgdg.list
sudo apt-get update
sudo apt-get install -y postgresql-17 postgresql-contrib-17 nginx certbot python3-certbot-nginx pgbackrest awscli
```

- **Expected output:** `node -v` prints `v22.x.x` and `psql --version` prints `psql (PostgreSQL) 17.x`.

### 3B. Tune PostgreSQL 17 & Restrict to Localhost
```bash
sudo cp /opt/coastalview/repo/infra/postgres/postgresql.conf.snippet /etc/postgresql/17/main/conf.d/coastalview.conf
sudo cp /opt/coastalview/repo/infra/postgres/pg_hba.conf.snippet /etc/postgresql/17/main/pg_hba.conf
sudo systemctl restart postgresql
```

- **How to check it worked:**
  ```bash
  sudo ss -tlnp | grep 5432
  ```
  Must show `127.0.0.1:5432` (never `0.0.0.0:5432`).

### 3C. Create Production Database, Extensions & Roles
```bash
sudo -u postgres createdb coastalview_prod
sudo -u postgres psql -d coastalview_prod -c "CREATE EXTENSION IF NOT EXISTS btree_gist;"
sudo -u postgres psql -d coastalview_prod -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"
```
Run the initial schema migration first, then create the least-privilege roles (replace the two passwords inline on the server only):
```bash
sudo -u postgres psql -d coastalview_prod \
  -v app_pw="'REPLACE_WITH_STRONG_APP_PASSWORD'" \
  -v ro_pw="'REPLACE_WITH_STRONG_READONLY_PASSWORD'" \
  -f /opt/coastalview/repo/infra/postgres/roles_and_privileges.sql
```
*(Note: after running `run-migrations.mjs` in Step 6, re-run `roles_and_privileges.sql` once more so table-level `REVOKE UPDATE, DELETE` applies to all newly created tables.)*

### 3D. Create the Production Secrets File (`/etc/coastalview/api.env`)
Generate random 64-char hex keys on the server:
```bash
openssl rand -hex 32   # run 3 times for SESSION_SECRET, MFA_ENCRYPTION_KEY, SETTINGS_ENCRYPTION_KEY
```
Create `/etc/coastalview/api.env` from the template:
```bash
sudo cp /opt/coastalview/repo/.env.production.example /etc/coastalview/api.env
sudo chown root:coastalview /etc/coastalview/api.env
sudo chmod 0640 /etc/coastalview/api.env
sudo nano /etc/coastalview/api.env
```
Fill in `DATABASE_URL` (using `coastalview_app` and its password), the 3 generated secrets, `SITE_LAUNCHED=false`, and your alert webhook URL. Keep live Razorpay/SMTP/WhatsApp disabled or in test mode until Step 8.

- **If it fails:** If `psql` says `permission denied` or `role does not exist`, verify `/etc/postgresql/17/main/pg_hba.conf` matches `pg_hba.conf.snippet` and restart PostgreSQL (`sudo systemctl restart postgresql`).

---

## Step 4: Configure DNS Records & Check Propagation

At your domain registrar / DNS provider (or Cloudflare DNS), create these `A` records pointing to `<VPS_IP>`:

| Host / Name | Type | Value |
| --- | --- | --- |
| `@` (`hotelcoastalview.online`) | `A` | `<VPS_IP>` |
| `www` | `A` | `<VPS_IP>` |
| `app` | `A` | `<VPS_IP>` |
| `order` | `A` | `<VPS_IP>` |
| `api` | `A` | `<VPS_IP>` |

- **How to check it worked:** From your Windows PC or the VPS, run:
  ```bash
  dig +short hotelcoastalview.online app.hotelcoastalview.online order.hotelcoastalview.online api.hotelcoastalview.online
  ```
- **Expected output:** Every domain prints `<VPS_IP>` (or Cloudflare proxy IPs if orange cloud is enabled).
- **If it fails:** DNS changes can take 5–30 minutes. Do not run Certbot (Step 5) until all 5 names resolve to `<VPS_IP>`.

---

## Step 5: Issue HTTPS Certificates (Let's Encrypt)

1. Install the Nginx config and Coming Soon page:
   ```bash
   sudo mkdir -p /var/www/coastalview-coming-soon
   sudo cp /opt/coastalview/repo/infra/nginx/coming-soon.html /var/www/coastalview-coming-soon/index.html
   sudo cp /opt/coastalview/repo/infra/nginx/coastalview.conf /etc/nginx/sites-available/coastalview.conf
   ```
2. Temporarily obtain certificates for all 5 hostnames using Certbot standalone or webroot:
   ```bash
   sudo systemctl stop nginx
   sudo certbot certonly --standalone \
     -d hotelcoastalview.online \
     -d www.hotelcoastalview.online \
     -d app.hotelcoastalview.online \
     -d order.hotelcoastalview.online \
     -d api.hotelcoastalview.online
   sudo ln -sfn /etc/nginx/sites-available/coastalview.conf /etc/nginx/sites-enabled/coastalview.conf
   sudo rm -f /etc/nginx/sites-enabled/default
   sudo nginx -t && sudo systemctl start nginx
   ```

- **Expected output:** `Successfully received certificate.` and `nginx: configuration file /etc/nginx/nginx.conf test is successful`.
- **How to check it worked:** `sudo certbot certificates` lists all 5 domains with an expiry ~90 days in the future.
- **If it fails:** Ensure port `80` is open in UFW and Hostinger's panel, and temporarily turn Cloudflare proxy **OFF (DNS-only)** during initial issuance if Certbot HTTP-01 challenge fails.

---

## Step 6: Migrate Data, Verify Counts & Create Real Staff Accounts

1. Set the environment in your current shell temporarily (only for running the migration):
   ```bash
   set -a; source /etc/coastalview/api.env; set +a
   ```
2. Run forward-only SQL migrations:
   ```bash
   cd /opt/coastalview/repo
   node scripts/run-migrations.mjs
   sudo -u postgres psql -d coastalview_prod \
     -v app_pw="'REPLACE_WITH_STRONG_APP_PASSWORD'" \
     -v ro_pw="'REPLACE_WITH_STRONG_READONLY_PASSWORD'" \
     -f /opt/coastalview/repo/infra/postgres/roles_and_privileges.sql
   ```
3. *(If migrating existing JSON data)* Run a **dry run** first, inspect the counts and checksums, then apply:
   ```bash
   node scripts/migrate-json-to-pg.mjs --source /path/to/data.json --dry-run
   node scripts/migrate-json-to-pg.mjs --source /path/to/data.json --apply
   ```
4. Create the real staff accounts (you run this yourself and write each temporary password on paper for the staff member):
   ```bash
   npm run staff:create
   ```

- **Expected output:** Migration prints matching source/target row counts and `0` checksum mismatches; `staff:create` prints each created username and one-time temporary password.
- **How to check it worked:**
  ```bash
  sudo -u postgres psql -d coastalview_prod -c "SELECT username, role_id, is_demo, is_active FROM users ORDER BY username;"
  ```
  Verify all `is_demo = true` rows have `is_active = false` and your real staff rows have `is_active = true`.
- **If it fails:** Do not proceed. Check `/opt/coastalview/repo/docs/postgres-migration-plan.md` for rollback/re-run steps.

---

## Step 7: Deploy App, Enable Backups & Monitoring, Run First Restore Drill

1. Install the systemd services:
   ```bash
   sudo cp /opt/coastalview/repo/infra/systemd/coastalview-api.service /etc/systemd/system/
   sudo cp /opt/coastalview/repo/infra/systemd/coastalview-worker.service /etc/systemd/system/
   sudo cp /opt/coastalview/repo/infra/monitoring/coastalview-monitor.service /etc/systemd/system/
   sudo cp /opt/coastalview/repo/infra/monitoring/coastalview-monitor.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable coastalview-api coastalview-worker coastalview-monitor.timer
   ```
2. Deploy the tagged release (example tag `v1.0.0`):
   ```bash
   cd /opt/coastalview/repo
   ./scripts/deploy.sh v1.0.0
   ```
3. Run the smoke test suite:
   ```bash
   ./scripts/smoke-test.sh --env production
   ```
4. Configure `/etc/pgbackrest/pgbackrest.conf` from `infra/backups/pgbackrest.conf.example` (`postgres:postgres`, `0640`), initialize the stanza, and schedule the daily backup cron:
   ```bash
   sudo -u postgres pgbackrest --stanza=coastalview stanza-create
   sudo -u postgres pgbackrest --stanza=coastalview check
   sudo bash /opt/coastalview/current/infra/backups/backup-cron.sh
   ```
   Add to `sudo crontab -e`:
   ```cron
   0 2 * * * /opt/coastalview/current/infra/backups/backup-cron.sh >> /var/log/coastalview/backup.log 2>&1
   ```
5. Start the health monitor timer:
   ```bash
   sudo systemctl start coastalview-monitor.timer
   ```
6. Run your **first restore drill** into an isolated test directory on port `5433`:
   ```bash
   sudo bash /opt/coastalview/current/scripts/restore.sh --latest --pgdata /var/lib/postgresql/17/restore_test --port 5433
   ```
   Verify row counts, then stop and clean up `/var/lib/postgresql/17/restore_test`.

- **Expected output:** `deploy.sh` prints `Deployment of v1.0.0 succeeded and passed /health + /ready!`; `restore.sh` prints matching row counts for `reservations`, `invoices`, `external_payments`, and `audit_logs`.
- **If it fails:** Check `sudo journalctl -u coastalview-api -n 100 --no-pager` and `sudo journalctl -u coastalview-worker -n 100 --no-pager`.

---

## Step 8: Enable Live Payments (Razorpay), SMTP, WhatsApp & OCR

Only switch these from test/disabled to **live** after each provider's test passes on staging:

1. **Razorpay:**
   - Test a ₹10 payment + webhook signature verification in **Test Mode** first.
   - Replace `RAZORPAY_KEY_ID` (`rzp_live_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `/etc/coastalview/api.env`.
   - Set Razorpay Dashboard webhook URL to `https://api.hotelcoastalview.online/api/v1/payments/razorpay/webhook`.
2. **SMTP (Email):**
   - Add live SMTP host/port/credentials in `/etc/coastalview/api.env`, restart services, and trigger a test checkout invoice email to your own inbox.
3. **WhatsApp & OCR Providers:**
   - Add live provider keys in `/etc/coastalview/api.env` or Owner Settings UI, then test one WhatsApp receipt and one sample ID card scan.
4. Restart services to apply env changes:
   ```bash
   sudo systemctl restart coastalview-api coastalview-worker
   ```

- **How to check it worked:** `curl -fsS https://api.hotelcoastalview.online/ready` returns `{"status":"ready",...}` and a ₹10 live test transaction reconciles cleanly.
- **If it fails:** Check `journalctl -u coastalview-api` for webhook signature or SMTP auth errors; revert to previous env values if needed.

---

## Step 9: Publish the Website & Flip `SITE_LAUNCHED=true`

1. Keep `SITE_LAUNCHED=false` (shows the Coming Soon page with `noindex`) until ready to open bookings.
2. Copy your built public website (`external/mandarmoniproject` or `C:\mandarmaniproject` static/dist output) to `/var/www/coastalview-website/` on the VPS.
3. In `/etc/nginx/sites-available/coastalview.conf`, switch the `hotelcoastalview.online` server block from `/var/www/coastalview-coming-soon` to `/var/www/coastalview-website` (removing the `noindex` header on the apex domain).
4. In `/etc/coastalview/api.env`, set:
   ```env
   SITE_LAUNCHED=true
   ```
5. Reload Nginx and restart API:
   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   sudo systemctl restart coastalview-api
   ```

- **Expected output:** `https://hotelcoastalview.online` loads the live resort website without `X-Robots-Tag: noindex`.

---

## Step 10: Android Staff App (Signed Release APK)

1. In `apps/staff-android`, set the production API/app URL to `https://app.hotelcoastalview.online` and ensure **cleartext HTTP traffic is disabled** (`android:usesCleartextTraffic="false"`).
2. Generate your release keystore **once** and back it up in **two offline encrypted locations** (e.g., password manager + encrypted USB).
   > **WHY THIS MATTERS:** Android rejects APK updates signed with a different key. If you lose your release keystore, you must uninstall the app from every single staff phone and reinstall from scratch.
3. Build the signed release APK:
   ```powershell
   cd C:\Hotelstaffmanagment\apps\staff-android
   .\gradlew assembleRelease
   ```
4. Host the signed APK behind the staff login-protected download endpoint (`/download/staff.apk`) — never on a public unauthenticated URL.
5. Install the APK on **every staff phone**, log in with each staff member's real account + 2FA, disable battery optimization for the app, and run:
   - The in-app **Readiness Check**
   - A **Locked-Phone Alarm Test** (lock the phone screen, trigger a room/kitchen order from staging or test room, confirm full-volume alarm rings through the lock screen).

---

## Step 11: Print Room QR Cards & Test Every Room

1. Generate/print the room QR cards pointing to `https://order.hotelcoastalview.online?token=<room_qr_token>` for each room.
2. Walk into **every room**, scan the QR code with a guest phone on resort Wi-Fi:
   - Confirm the room menu loads cleanly.
   - Confirm navigating to any `/staff` or `/api/v1/staff/*` URL returns `403`.
   - Confirm placing a test item triggers the manager/kitchen alarm.

---

## Step 12: Day-to-Day Operations

| Task | Exact Command |
| --- | --- |
| **Deploy a new tagged update** | `cd /opt/coastalview/repo && ./scripts/deploy.sh v1.0.1` |
| **Roll back immediately** | `cd /opt/coastalview/repo && ./scripts/rollback.sh` |
| **Read live API logs** | `sudo journalctl -u coastalview-api -f` |
| **Read worker / alarm logs** | `sudo journalctl -u coastalview-worker -f` |
| **Restart API & Worker** | `sudo systemctl restart coastalview-api coastalview-worker` |
| **Renew HTTPS certificates** | Automatic via Certbot timer; test with `sudo certbot renew --dry-run` |
| **Check backup status** | `sudo -u postgres pgbackrest --stanza=coastalview info` and `tail -n 30 /var/log/coastalview/backup.log` |
| **Check monitor timer** | `sudo systemctl status coastalview-monitor.timer` |
| **Resize Hostinger VPS** | Upgrade plan in Hostinger hPanel -> reboot VPS -> confirm `coastalview-api`, `coastalview-worker`, `postgresql`, and `nginx` are `active` -> adjust `shared_buffers`/`effective_cache_size` in `/etc/postgresql/17/main/conf.d/coastalview.conf` if RAM increased. |
