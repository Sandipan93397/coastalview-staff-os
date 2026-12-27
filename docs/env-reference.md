# Environment Variable Reference

All production secrets live exclusively in `/etc/coastalview/*.env` (`chown root:root`, `chmod 600`) and are never committed to git.

| Variable | Secret? | Purpose | Safe Example |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | No | Runtime mode (`production` enforces all startup guards) | `production` |
| `PORT` | No | Local API bind port behind Nginx | `4000` |
| `PUBLIC_WEB_HOST` | No | Bare guest website hostname | `hotelcoastalview.online` |
| `STAFF_HOST` | No | Staff web app hostname | `app.hotelcoastalview.online` |
| `PORTAL_HOST` | No | Guest QR portal hostname (isolated from staff APIs) | `order.hotelcoastalview.online` |
| `API_HOST` | No | Backend API hostname | `api.hotelcoastalview.online` |
| `CLIENT_ORIGIN` | No | Primary allowed browser origin | `https://app.hotelcoastalview.online` |
| `CORS_EXTRA_ORIGINS` | No | Comma-separated additional exact allowed origins | `https://order.hotelcoastalview.online` |
| `SITE_LAUNCHED` | No | `false` shows Coming Soon / `noindex` on bare domain; `true` serves live site | `false` |
| `TRUST_PROXY_HOPS` | No | Number of trusted reverse proxies (`1` = Nginx; `2` = Cloudflare + Nginx) | `1` |
| `COOKIE_SECURE` | No | Enforces `Secure` flag on cookies | `true` |
| `DATABASE_DIALECT` | No | Must be `postgres` in production (startup fails otherwise) | `postgres` |
| `DATABASE_URL` | **Yes** | PostgreSQL 17 connection string (localhost only) | `postgres://coastalview_app:<PASS>@127.0.0.1:5432/coastal_view_db` |
| `ENABLE_PGBOSS` | No | Enables PostgreSQL-backed `pg-boss` job queue | `true` |
| `SESSION_SECRET` | **Yes** | Signs session cookies & tokens (32+ chars) | `<openssl rand -hex 48>` |
| `ENABLE_DEV_ROLE_SWITCHER` | No | Must be `false` in production (startup fails if `true`) | `false` |
| `DATA_FILE` | No | **Must be unset in production** (startup fails if set) | *(unset)* |
| `SMTP_HOST` / `PORT` / `SECURE` | No | Outbound mail server (catchers rejected in production) | `smtp.gmail.com` / `465` / `true` |
| `SMTP_USER` / `SMTP_PASS` | **Yes** | Outbound SMTP credentials | `bookings@hotelcoastalview.online` / `<APP_PASS>` |
| `REPORTS_OWNER_EMAIL` | No | Owner Gmail address receiving Reports unlock OTPs | `owner@gmail.com` |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | **Yes** | Path to Firebase Admin JSON (`/etc/coastalview/...`, `chmod 600`) | `/etc/coastalview/firebase-service-account.json` |
| `RAZORPAY_KEY_ID` / `SECRET` / `WEBHOOK_SECRET` | **Yes** | Payment gateway & webhook signature verification | `<RAZORPAY_LIVE_*>` |
| `SENTRY_DSN` | **Yes** | Error & performance monitoring DSN | `https://<key>@sentry.io/<id>` |
| `ALERT_WEBHOOK_URL` | **Yes** | Backup/monitoring alert destination | `https://hooks.example.com/...` |
| `APP_BUILD_VERSION` | No | Release tag/commit reported by `/health` and `/ready` | `v1.0.0` |
