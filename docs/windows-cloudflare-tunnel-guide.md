# Option 2 Guide: Run Coastal View OS on Your Reception Windows PC + Free Cloudflare Tunnel (₹0/month)

This setup runs the full Coastal View OS (**PostgreSQL 17 + API + Alarm Worker + Staff Web App + Guest QR Portal**) on your Reception Windows PC at **₹0/month**, with free HTTPS on:
- `https://app.hotelcoastalview.online` (Staff Web App)
- `https://order.hotelcoastalview.online` (Guest QR Portal)
- `https://api.hotelcoastalview.online` (Backend API)

Your public website (`hotelcoastalview.online`) can stay on your existing Hostinger Websites plan or Cloudflare Pages.

---

## Step 1: Install PostgreSQL 17 on Windows (Free)

1. Download **PostgreSQL 17** for Windows from `https://www.postgresql.org/download/windows/`.
2. Run the installer, choose a strong `postgres` password (save it in your password manager), keep port `5432`.
3. Open **pgAdmin 4** or PowerShell (`psql -U postgres`) and create the database:
   ```sql
   CREATE DATABASE coastalview_prod;
   \c coastalview_prod
   CREATE EXTENSION IF NOT EXISTS btree_gist;
   CREATE ROLE coastalview_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD 'CHOOSE_A_STRONG_APP_PASSWORD';
   ```
4. *(Alternative if you don't want to install PostgreSQL on Windows)*: Create a free **Neon** database at `https://neon.tech` and use its `DATABASE_URL` instead.

---

## Step 2: Create `.env.windows.local` (Secrets Stay Only on Your PC)

1. Copy `.env.production.example` to `.env.windows.local` (never commit `.env.windows.local` to git):
   ```powershell
   cd C:\Hotelstaffmanagment
   Copy-Item .env.production.example .env.windows.local
   ```
2. Generate 3 random secrets in PowerShell:
   ```powershell
   1..3 | ForEach-Object { -join ((48..57 + 97..102) | Get-Random -Count 64 | ForEach-Object {[char]$_}) }
   ```
3. Edit `.env.windows.local` and set:
   - `DATABASE_URL=postgres://coastalview_app:YOUR_APP_PASSWORD@127.0.0.1:5432/coastalview_prod`
   - `DATA_FILE=` *(leave empty)*
   - `PORT=4000`
   - `SERVE_WEB_DIST=true`
   - `SESSION_SECRET`, `MFA_ENCRYPTION_KEY`, `SETTINGS_ENCRYPTION_KEY` (the 3 random strings above)
4. Run database migrations & create your real staff accounts:
   ```powershell
   # Load .env.windows.local temporarily, then run:
   node scripts\run-migrations.mjs
   npm.cmd run staff:create
   ```

---

## Step 3: Set Up Free Cloudflare Tunnel (`cloudflared`)

1. Add `hotelcoastalview.online` to a **free Cloudflare account** (`https://dash.cloudflare.com`) and update your domain's nameservers to Cloudflare's two nameservers.
2. Install `cloudflared` on your Reception Windows PC:
   ```powershell
   winget install Cloudflare.cloudflared
   ```
3. Log in and create the tunnel:
   ```powershell
   cloudflared tunnel login
   cloudflared tunnel create coastalview
   ```
4. Route your 3 subdomains to the tunnel:
   ```powershell
   cloudflared tunnel route dns coastalview app.hotelcoastalview.online
   cloudflared tunnel route dns coastalview order.hotelcoastalview.online
   cloudflared tunnel route dns coastalview api.hotelcoastalview.online
   ```
5. Create `C:\Users\<YOUR_USER>\.cloudflared\config.yml` (replace `<TUNNEL_ID>` and `<YOUR_USER>` with the ID printed in step 3):
   ```yaml
   tunnel: <TUNNEL_ID>
   credentials-file: C:\Users\<YOUR_USER>\.cloudflared\<TUNNEL_ID>.json

   ingress:
     - hostname: app.hotelcoastalview.online
       service: http://127.0.0.1:4000
     - hostname: order.hotelcoastalview.online
       service: http://127.0.0.1:4000
     - hostname: api.hotelcoastalview.online
       service: http://127.0.0.1:4000
     - service: http_status:404
   ```

---

## Step 4: Start Everything with One Command

```powershell
cd C:\Hotelstaffmanagment
powershell -ExecutionPolicy Bypass -File scripts\windows\start-coastalview.ps1
```

- Keep this window open (or add it to Windows Task Scheduler **At startup**) and keep Windows Sleep/Hibernate **OFF** in Power Settings.
- Test from any phone:
  - Staff App: `https://app.hotelcoastalview.online`
  - Guest Portal: `https://order.hotelcoastalview.online`
  - Health check: `https://api.hotelcoastalview.online/ready`
