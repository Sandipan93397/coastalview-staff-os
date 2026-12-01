# Dev access over a Cloudflare Tunnel

Goal: reach the staff app and API from any network (mobile data included) while your PC runs the dev servers.

| Address | Points to | Protected by |
|---|---|---|
| `https://dev-app.hotelcoastalview.online` | `http://localhost:5173` (web + `/api` proxy) | Cloudflare Access (email one-time PIN) |
| `https://dev-api.hotelcoastalview.online` | `http://localhost:4000` (API) | Cloudflare Access (same emails + service token for the Android app) |
| `app.` / `api.` | reserved for the VPS later | |

The web app calls `/api` on its own address, so browsers and the WebView only ever talk to `dev-app`. `dev-api` exists for native Android calls and external callers (website integration, webhooks).

## 1. Move the domain to Cloudflare (DNS only; registrar stays the same)
1. Create/sign in at <https://dash.cloudflare.com> > **Add a domain** > `hotelcoastalview.online` > **Free** plan.
2. When Cloudflare scans DNS, **write down every existing record** (website A/CNAME, MX, SPF/DKIM/DMARC TXT). Confirm each is present in Cloudflare. Mail records must be set to **DNS only (grey cloud)**. Missing MX/TXT records will break your email (booking mails send from this domain).
3. At your registrar, change the nameservers to the two Cloudflare gives you.
4. Wait until Cloudflare shows the domain **Active** (minutes to 24 h). The existing website keeps working throughout if records were copied correctly.

## 2. Install cloudflared and create the tunnel
```
winget install --id Cloudflare.cloudflared
cloudflared tunnel login                         # browser: pick hotelcoastalview.online
cloudflared tunnel create coastalview-dev        # prints a tunnel UUID and writes a credentials json
```

Create `C:\Users\<you>\.cloudflared\config.yml` (use your UUID and the credentials path printed above):
```yaml
tunnel: coastalview-dev
credentials-file: C:\Users\<you>\.cloudflared\<UUID>.json
ingress:
  - hostname: dev-app.hotelcoastalview.online
    service: http://localhost:5173
  - hostname: dev-api.hotelcoastalview.online
    service: http://localhost:4000
  - service: http_status:404
```
Create the DNS records and run it:
```
cloudflared tunnel route dns coastalview-dev dev-app.hotelcoastalview.online
cloudflared tunnel route dns coastalview-dev dev-api.hotelcoastalview.online
cloudflared tunnel run coastalview-dev
```
Optional: `cloudflared service install` to start it with Windows.

## 3. Put Cloudflare Access in front (do this BEFORE sharing the URLs)
Zero Trust dashboard (<https://one.dash.cloudflare.com>, free up to 50 users):
1. **Settings > Authentication**: keep **One-time PIN** only. Do not add Google/other social login; Google blocks sign-in inside Android WebViews.
2. **Access > Applications > Add > Self-hosted**, create two apps:
   - `dev-app.hotelcoastalview.online` with policy *Allow* > Emails: your staff/test emails. Session duration 24 h or longer.
   - `dev-api.hotelcoastalview.online` with the same *Allow* policy **plus** a second policy *Service Auth* (action **Service Auth**, include your service token).
3. **Access > Service Auth > Create Service Token** `android-dev`. Copy the Client ID and Secret now (the secret is shown once).
4. Do not bypass Access for any path. For external callers (website integration) give each its own service token.

## 4. Configure the dev servers (test data only)
In `.env` (copy from `.env.example`, which now carries these values):
```
ENABLE_DEV_ROLE_SWITCHER=false
VITE_ENABLE_DEV_ROLE_SWITCHER=false
DATA_FILE=./coastal_view.dev.json
CORS_EXTRA_ORIGINS=https://dev-app.hotelcoastalview.online,https://dev-api.hotelcoastalview.online
TRUST_PROXY_HOPS=2
COOKIE_SECURE=true
VITE_ALLOWED_HOSTS=dev-app.hotelcoastalview.online
SESSION_SECRET=<fresh random value, not the example one>
SMTP_HOST=localhost      # mailpit, not a real mailbox
```
Test keys only: use a **separate Firebase test project** (its `google-services.json` for the app and its service-account json in `secrets/`) and Razorpay test-mode keys. Never real guest data in the dev data file.

Run (stable, built web app instead of the hot-reload server):
```
npm.cmd --prefix apps/web run build
npm.cmd --prefix apps/web run preview
npm.cmd --prefix apps/api run dev
```

## 5. Android debug build from config (no URLs in code)
1. Copy `apps/staff-android/config.properties.example` to `config.properties` and fill in `DEBUG_BASE_URL`, `DEBUG_API_URL`, and the service token (`DEBUG_CF_ACCESS_CLIENT_ID` / `DEBUG_CF_ACCESS_CLIENT_SECRET`). The file is gitignored.
2. Build: `gradlew.bat assembleDebug`. The debug build is named "Coastal Staff (Dev)". Release builds never include the service token.
3. First launch: Access shows its login page inside the app; enter your email, then the PIN. The session then persists for the Access session duration.

## 6. Verify
- `https://dev-app.hotelcoastalview.online` in a private window asks for the Access PIN (proves Access is active).
- `curl -H "CF-Access-Client-Id: ..." -H "CF-Access-Client-Secret: ..." https://dev-api.hotelcoastalview.online/health` returns `healthy`.
- Phone on mobile data: app opens, login works, test alarm rings.

## Security notes
- A service token embedded in a debug APK can be extracted; keep debug APKs private and rotate the token if one leaks.
- When the VPS is ready, repeat with `app.` / `api.`, a production `.env`, real keys and `ENABLE_DEV_ROLE_SWITCHER=false`.
- `.env.example` previously contained a real-looking Gmail app password. It has been removed from the file, but it is still in git history if the repo was ever shared: **revoke that app password in your Google account**.
