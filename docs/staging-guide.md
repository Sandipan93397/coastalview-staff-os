# Stage C: Staging Environment Guide

Deploy and verify every release on **staging** before touching production. Staging can run either on the same Hostinger VPS (isolated on port `4100` with its own database and directory `/opt/coastalview-staging`) or on a small second VPS.

---

## 1. Staging Architecture & Isolation

| Component | Staging Value |
| --- | --- |
| **Hosts (all `noindex`)** | `staging.hotelcoastalview.online`, `app-staging.hotelcoastalview.online`, `order-staging.hotelcoastalview.online`, `api-staging.hotelcoastalview.online` |
| **API Port (localhost)** | `127.0.0.1:4100` |
| **Release Directory** | `/opt/coastalview-staging/{releases,current}` |
| **Uploads Directory** | `/var/lib/coastalview-staging/uploads` |
| **PostgreSQL Database** | `coastalview_staging` (role: `coastalview_staging_app`) |
| **Secrets File** | `/etc/coastalview/staging-api.env` (`root:coastalview`, `chmod 0640`) |
| **Payment Keys** | Razorpay **TEST** keys (`rzp_test_*`) only |
| **Firebase** | Dedicated test Firebase project (`coastalview-staging-test`) |
| **Mailbox Catcher** | **Mailpit** (`127.0.0.1:1025` SMTP, `127.0.0.1:8025` Web UI) |

---

## 2. Create Staging Database & Role

On the VPS as `postgres`:

```bash
sudo -u postgres createdb coastalview_staging
sudo -u postgres psql -d coastalview_staging -c "CREATE EXTENSION IF NOT EXISTS btree_gist;"
sudo -u postgres psql -d coastalview_staging \
  -c "CREATE ROLE coastalview_staging_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD 'REPLACE_WITH_STAGING_DB_PASSWORD';"
```

Run migrations against staging:

```bash
set -a; source /etc/coastalview/staging-api.env; set +a
node /opt/coastalview-staging/current/scripts/run-migrations.mjs
```

---

## 3. Install Mailpit (Test Mailbox Catcher)

Mailpit captures all outgoing guest thank-you emails, booking confirmations, and password resets without sending real emails to guests:

```bash
sudo sh -c 'curl -sL https://raw.githubusercontent.com/axllent/mailpit/develop/install.sh | bash'
sudo cp /opt/coastalview-staging/current/infra/systemd/coastalview-mailpit.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now coastalview-mailpit
```

To view caught emails from your laptop safely without exposing port `8025` publicly:

```bash
ssh -L 8025:127.0.0.1:8025 deploy@<VPS_IP>
# Then open http://localhost:8025 in your local browser
```

---

## 4. Configure Nginx, Certbot & Staging systemd Units

```bash
sudo mkdir -p /opt/coastalview-staging/releases /var/lib/coastalview-staging/uploads
sudo chown -R deploy:coastalview /opt/coastalview-staging
sudo chown -R coastalview:coastalview /var/lib/coastalview-staging

# Copy env template and fill staging secrets
sudo cp /opt/coastalview-staging/current/.env.staging.example /etc/coastalview/staging-api.env
sudo chown root:coastalview /etc/coastalview/staging-api.env
sudo chmod 0640 /etc/coastalview/staging-api.env

# Install systemd units
sudo cp /opt/coastalview-staging/current/infra/systemd/coastalview-staging-api.service /etc/systemd/system/
sudo cp /opt/coastalview-staging/current/infra/systemd/coastalview-staging-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now coastalview-staging-api coastalview-staging-worker

# Issue Let's Encrypt certificates for staging hosts
sudo certbot --nginx \
  -d staging.hotelcoastalview.online \
  -d app-staging.hotelcoastalview.online \
  -d order-staging.hotelcoastalview.online \
  -d api-staging.hotelcoastalview.online

# Enable Nginx staging config
sudo cp /opt/coastalview-staging/current/infra/nginx/coastalview-staging.conf /etc/nginx/sites-available/
sudo ln -sfn /etc/nginx/sites-available/coastalview-staging.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

---

## 5. Masking Real Data (If Ever Copied to Staging)

If you ever restore a production backup into `coastalview_staging` for debugging, **immediately** run the masking script before starting `coastalview-staging-api`:

```bash
./scripts/mask-staging-data.sh coastalview_staging
```

This anonymizes guest names, mobiles, emails, ID numbers, booking payloads, email logs, and clears production `user_sessions`, `devices`, and `staff_push_devices` tokens (while refusing to run on `coastalview_prod`).

---

## 6. Smoke Test & Android Debug Build Verification

1. Run the Stage E smoke test script against staging:
   ```bash
   ./scripts/smoke-test.sh --env staging
   ```
2. Build the Android **debug** APK pointing at `https://app-staging.hotelcoastalview.online`:
   - Configure `API_BASE_URL=https://app-staging.hotelcoastalview.online` in `apps/staff-android`.
   - Install on a test staff phone, log in, lock the phone screen, place a test order from `https://order-staging.hotelcoastalview.online`, and verify the full alarm ring + Mailpit invoice email.
