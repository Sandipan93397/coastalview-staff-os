# Sentry Error & Performance Monitoring Setup

1. Create two projects in Sentry:
   - `coastalview-api` (Node.js / Express)
   - `coastalview-web` (React / Vite)

2. Store DSNs ONLY in `/etc/coastalview/api.env` on the server (never in git):
   ```env
   SENTRY_DSN=https://REPLACE_WITH_SENTRY_KEY@o0.ingest.sentry.io/0
   SENTRY_ENVIRONMENT=production
   ```

3. Recommended Sentry Alert Rules:
   - **API Unhandled Exception / 5xx Spike:** Alert immediately on any unhandled exception or `> 5` HTTP 500 responses in 5 minutes.
   - **Webhook / Email / Alarm Failure:** Alert on any error tagged `module:razorpay`, `module:smtp`, or `module:alarm-routing`.
   - **Release Tracking:** Tag releases using `APP_BUILD_VERSION` (stamped in `dist-meta.json` by `scripts/build-prod.mjs`).

4. PII Scrubbing:
   - Ensure Sentry `sendDefaultPii` remains `false`.
   - Scrub `Authorization`, `Cookie`, `x-razorpay-signature`, and guest Aadhaar/Passport photo URLs before sending events.
