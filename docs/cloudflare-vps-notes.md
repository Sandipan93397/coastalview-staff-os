# Optional Cloudflare Setup Notes (DNS, Proxy, WAF, Turnstile, Access)

Cloudflare is **optional** in front of the Hostinger VPS. If enabled, follow these exact settings to keep SSE/WebSocket live alarms reliable and avoid breaking guest QR sessions.

---

## 1. DNS Records
Point all hosts to your Hostinger VPS IPv4 (`<VPS_IP>`):

| Type | Name | Target | Proxy Status | Notes |
| --- | --- | --- | --- | --- |
| `A` | `@` (`hotelcoastalview.online`) | `<VPS_IP>` | Proxied or DNS-only | Public hotel website / Coming Soon |
| `A` | `www` | `<VPS_IP>` | Proxied or DNS-only | Redirects to apex |
| `A` | `app` | `<VPS_IP>` | Proxied or DNS-only | Staff web app |
| `A` | `order` | `<VPS_IP>` | Proxied or DNS-only | Guest QR portal |
| `A` | `api` | `<VPS_IP>` | Proxied or DNS-only | Backend API + SSE/WS |

> [!IMPORTANT]
> If you use **Proxied (orange cloud)** mode, set SSL/TLS encryption mode to **Full (Strict)** after Certbot issues Let's Encrypt certificates on the VPS. Never use "Flexible" (it breaks `COOKIE_SECURE=true` and causes redirect loops).

---

## 2. Real-IP Configuration in Nginx
When Cloudflare Proxy is ON, Nginx receives TCP connections from Cloudflare edge IPs rather than the client's IP.
1. Enable the already-created Nginx snippet in `/etc/nginx/conf.d/cloudflare-realip.conf` (copied from [cloudflare-realip.conf](file:///c:/Hotelstaffmanagment/infra/nginx/cloudflare-realip.conf)).
2. Keep `real_ip_header CF-Connecting-IP;` active so Nginx rate limits and staff audit logs see the true client IP.
3. Periodically refresh Cloudflare IPv4/IPv6 ranges from `https://www.cloudflare.com/ips-v4` and `ips-v6`.

### Guest Privacy & Shared Wi-Fi Rule
- **Never identify guests by IP address.** Hotel guests share the property's Wi-Fi NAT IP.
- Guest QR sessions (`order.hotelcoastalview.online`) are bound to signed room QR tokens and HTTP-only host-only session cookies, never IP-pinned.
- Rate limits on `order.` and `api.` are tuned high enough to allow multiple guests on the same resort Wi-Fi NAT IP while still blocking floods.

---

## 3. WAF & Caching Rules
- **Cache Bypass:** Add a Cache Rule for `api.hotelcoastalview.online/*`, `app.hotelcoastalview.online/api/*`, and `order.hotelcoastalview.online/api/*` -> **Bypass cache**.
- **WebSockets & SSE:** Ensure **WebSockets** is **ON** in Cloudflare Network settings. Do **not** enable Rocket Loader or Auto Minify on `app.` or `order.` (they can break Vite bundles and SSE streams).
- **WAF:** Enable Cloudflare Managed Ruleset, but allow `/api/v1/payments/razorpay/webhook` (skip bot challenge on server-to-server Razorpay webhooks).

---

## 4. Cloudflare Turnstile
- Used on public guest inquiry/booking forms and optionally staff login.
- Configure in `/etc/coastalview/api.env`:
  - `TURNSTILE_SITE_KEY=<public site key>`
  - `TURNSTILE_SECRET_KEY=<secret key from Cloudflare Turnstile dashboard>`
  - `CAPTCHA_POLICY=strict` (or `off` only in local dev)

---

## 5. Cloudflare Access (Optional Zero-Trust for Dev/Staging)
If you expose staging (`staging.`, `app-staging.`, `order-staging.`, `api-staging.`) on the public internet:
- Put a **Cloudflare Access** policy in front of `*-staging.hotelcoastalview.online` allowing only your owner/developer email addresses via one-time PIN or Google SSO.
- Keep `order.` and `hotelcoastalview.online` open to guests without Cloudflare Access.
