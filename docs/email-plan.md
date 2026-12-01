# Checkout Emails Architecture & Implementation Plan: Invoice + Thank-You

## 1. Executive Summary & Goals

The objective of this module is to deliver an automated, reliable, and elegant email dispatch system for **Coastal View OS**. When a guest checks out and their final GST tax invoice is issued, the lead guest (or corporate bill customer) automatically receives a branded thank-you email accompanied by the official immutable **A4 GST Tax Invoice PDF** as an attachment.

The design extends seamlessly to **Restaurant Dining bills** (when a guest email is provided), **Advance Receipts at check-in**, and **Online Booking Confirmations & Pre-Arrival ID links** through a unified mail delivery pipeline.

```mermaid
flowchart TD
    CheckoutAction[Guest Check-Out & Folio Settle] --> SettleFolio[db.settleFolio & Create Invoice]
    SettleFolio --> AtomicOutbox[Outbox Transaction: Store Invoice + Enqueue Email Job]
    AtomicOutbox --> VaultStore[Store Immutable A4 PDF in Vault with SHA-256]
    AtomicOutbox --> JobQueue[pg-boss / Resilient Job Queue]
    
    JobQueue --> RateLimiter[Rate Limiter & Daily Cap Guard]
    RateLimiter --> MailProvider[MailProvider Interface: Nodemailer / SMTP]
    
    MailProvider -->|Success| EmailLogSent[Email Log: SENT + Provider Message-ID]
    MailProvider -->|Transient Error| RetryBackoff[Exponential Backoff: 5 Retries / 24h]
    RetryBackoff --> JobQueue
    MailProvider -->|Permanent Error| EmailLogFailed[Email Log: FAILED]
    EmailLogFailed --> RaiseAlarm[Create Reception Alarm: Delivery Failure]
    
    SettleFolio -.->|No Email on File| SkipLog[Email Log: SKIPPED]
    SkipLog -.-> ReceptionPrompt[Reception UI: No Email on File -> Add & Send]
```

### Key Architectural Tenets
1. **Zero Secret Leakage:** SMTP passwords and credentials reside exclusively in the server `.env`. All logs, API responses, audit entries, database records, and UI displays mask sensitive email credentials.
2. **Crash-Proof Degraded Mode:** If SMTP is not configured, the entire application and checkout process continue without hindrance. Email status displays as "Email not configured", and no errors crash the server.
3. **Transactional Outbox Pattern:** Email jobs are queued in the exact same persistence unit as the invoice. An invoice is never finalized without queuing its email job, and an email is never dispatched if the folio settlement fails.
4. **Strict Idempotency:** Every invoice generates at most one automatic email, even if check-out is retried. Manual resends are explicitly tracked and audit-logged.
5. **Authentic Visual Consistency:** The email template matches the typography, palette (`#004767` deep brand blue, warm gold accents), and layout of the property's golden A4 invoice, with responsive mobile rendering and bilingual support (English & Hindi).

---

## 2. SMTP Configuration & Provider Architecture

### 2.1 Server Environment Variables (`.env`)
SMTP parameters are read strictly at server runtime from environment variables:
```bash
# ==============================================================================
# SMTP & Outbound Email Configuration
# ==============================================================================
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=coastalviewbyanis@gmail.com
SMTP_PASS=masked_app_password
MAIL_FROM_NAME="Hotel Coastal View Manage by Ani's"
MAIL_FROM_ADDRESS=coastalviewbyanis@gmail.com
MAIL_REPLY_TO=bookings@hotelcoastalview.online
EMAIL_DAILY_CAP=500
EMAIL_RATE_PER_SECOND=2
EMAIL_DRY_RUN=false
```

- **Port 587 (STARTTLS):** Default for Gmail and Google Workspace using 16-character App Passwords.
- **Port 465 (SSL/TLS):** Supported when `SMTP_SECURE=true`.
- **Domain Mailbox Migration:** When the hotel activates `bookings@hotelcoastalview.online`, only `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM_ADDRESS` in `.env` need updating. Zero code changes required.

### 2.2 MailProvider Interface (Provider Agnostic)
To enable switching to transactional providers (e.g., Resend, SendGrid, Amazon SES, Postmark) without modifying business logic:

```typescript
export interface EmailAttachment {
  filename: string;
  content?: Buffer | string;
  path?: string;
  contentType?: string;
}

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
  headers?: Record<string, string>;
  tags?: Record<string, string>;
}

export interface SendMailResult {
  success: boolean;
  messageId?: string;
  error?: string;
  isTransient?: boolean;
}

export interface MailProvider {
  name: string;
  isConfigured(): boolean;
  sendMail(options: SendMailOptions): Promise<SendMailResult>;
  verifyConnection(): Promise<{ ok: boolean; error?: string }>;
}
```

Implementation will default to `NodemailerProvider` backed by `nodemailer`.

### 2.3 Secret Masking & Sanitization Engine
All outputs exposed to logs, API endpoints, the Settings screen, or error messages pass through a masking utility:
- **Email masking:** `coastalviewbyanis@gmail.com` $\rightarrow$ `c***s@gmail.com`
- **Password masking:** Always masked as `••••••••••••` or omitted entirely.
- **Error sanitization:** Strips authorization strings, tokens, and credentials from provider error messages before logging or returning to clients.

---

## 3. Email Trigger Lifecycle & Outbox Pattern

### 3.1 Bill Customer Email Resolution
During checkout and folio settlement (`db.settleFolio`):
1. **Primary Recipient:** Evaluated from `payload.customerEmail`. If omitted, retrieved from `leadGuest.email` for the active stay's group booking.
2. **Corporate Invoices:** If `payload.customerGstin` or corporate billing is set, `payload.customerEmail` takes precedence.
3. **Under-18 Protection:** Minor occupants are never designated as billing customers and their details are never used for dispatch.
4. **No Email on File:**
   - If no valid email exists, the invoice is issued successfully.
   - An email log entry is created with status `skipped` and reason `"No email on file"`.
   - The API response and Checkout UI notify reception: `"Invoice generated. No guest email on file."`
   - Reception is presented with an input to enter the guest's email and an optional consent checkbox: `"Save email to guest profile for future stays"`.

### 3.2 Outbox Pattern & Idempotency
- When `db.settleFolio` executes, it persists the invoice record and simultaneously inserts an `EmailJob` record in the database outbox.
- **Idempotency Key:** `invoice_email:${invoice.id}`. If settlement is retried or repeated, the system checks whether an email job already exists for that `invoice.id`. Automatic duplicate jobs are rejected.
- **Proforma & Draft Guard:** Proforma estimates and draft folios never trigger email jobs.
- **Manual Resend:** A dedicated endpoint `POST /api/v1/checkout/invoice/:id/resend-email` allows reception or managers to trigger a resend. Each manual resend logs an audit event (`invoice:email_resent`) and records a new entry in `email_logs` with type `manual_resend`.

---

## 4. Email Content, Bilingual Templates & Branding

### 4.1 Responsive Email Template Design
The checkout email template adopts table-based HTML with inline styles for universal client compatibility (Gmail, Outlook, iOS Mail, Android Mail):
- **Header:** Deep Coastal Blue (`#004767`) header featuring the authentic Hotel Coastal View circular logo and a warm golden-orange accent bar (`#E07A5F`).
- **Personalized Salutation:** Warm greeting addressed specifically to the bill customer (`{guest_name}`).
- **Stay & Bill Summary Card:**
  - Check-in & Check-out dates (`{check_in}` to `{check_out}`)
  - Number of nights & room details
  - Final Tax Invoice Number (`{invoice_number}`)
  - Net Amount Paid in INR (`₹{total}`)
  - Payment Mode (`Cash`, `UPI`, `Card`, etc.)
- **Attachment Callout:** Visual banner notifying the guest that their official A4 GST Tax Invoice (`Invoice_{invoice_number}.pdf`) is securely attached.
- **Feedback & Review Invitation:** Optional Google Review button driven by the `review_url` setting.
- **Direct Booking Benefit:** Reminder to book directly at `{website}` for exclusive rates on future beach visits.
- **Hotel Contact Card:** Phone numbers (`{phone}`), property address, and reception contact.
- **Footer & Legal Compliance:** Clear transactional notification explaining the origin of the message, with a note: `TODO: CONFIRM WITH LAWYER (DPDP / email marketing rules)`.

### 4.2 Multi-Language Templates (English & Hindi)
Managed through the Settings module (`SystemSettingRecord`):
- `email_template_checkout_en`: Standard English transactional template.
- `email_template_checkout_hi`: Hindi transactional template for domestic guests desiring communications in Hindi.
- Plain-text alternative auto-generated for every dispatch, ensuring optimal deliverability scores.
- Variable interpolation supports:
  - `{guest_name}`
  - `{hotel_name}`
  - `{check_in}`
  - `{check_out}`
  - `{invoice_number}`
  - `{total}`
  - `{website}`
  - `{phone}`

### 4.3 Template Preview in Settings
The Manager & Owner Settings UI includes an interactive live preview:
- Switcher for **English** and **Hindi**.
- Toggle between **HTML view** (responsive mobile/desktop viewport) and **Plain-text view**.
- Sample placeholder data rendered in real-time.

---

## 5. Attachment Handling: Immutable Golden A4 PDF

- **Attachment File:** Stored immutable PDF located at `apps/api/vault/invoices/${invoice.id}.pdf`.
- **Generation:** If the PDF is not already present in the vault upon checkout, the system generates it using the existing Playwright-based `generatePdfFromHtml(html, { format: "A4" })` with the authentic golden layout (`renderInvoiceA4Html`), computes its SHA-256 checksum, and saves it to the vault.
- **Sanitized Filename:** Slashing characters replaced for cross-platform filesystem safety:
  `Invoice_${invoice.invoice_number.replace(/[/\\?%*:|"<>]/g, '_')}.pdf` (e.g. `Invoice_CV_2026-27_000001.pdf`).
- **Immutability Guarantee:** The attachment is loaded directly from the vault file. It is never dynamically regenerated from current settings, guaranteeing that historical tax rates, company names, and dates remain legally binding.

---

## 6. Reliability, Rate Limits & Queue Engineering

### 6.1 Job Queue (pg-boss + In-Memory Fallback)
1. **Production (PostgreSQL):** Uses `pg-boss` queue connected to `DATABASE_URL`.
   - Job queue table managed automatically by pg-boss in schema `pgboss`.
   - Retries: 5 attempts.
   - Exponential backoff schedule: 1m, 5m, 30m, 2h, 10h (spanning ~24 hours).
2. **Development / Test / Memory Mode:** When running in memory database mode (`NODE_ENV === "test"` or SQLite/memory), an internal asynchronous queue executes with identical retry and timer semantics, ensuring all automated tests run rapidly without external dependencies.

### 6.2 Gmail Quota & Rate Limit Protection
- **Burst Rate Limiting:** Enforces a configurable dispatch rate (default: maximum 2 emails/second) using a token bucket or leak queue.
- **Daily Quota Ceiling:** Standard Gmail accounts allow 500 emails/day; Google Workspace accounts allow 2,000/day. The queue tracks 24-hour dispatch volume in settings:
  - At **80% threshold** (e.g., 400/500), an alarm is raised for the Manager: `email_quota_warning` ("Gmail daily send limit at 80% capacity").
  - If the daily ceiling is reached, pending emails are paused in the queue until the 24-hour reset window, preventing mailbox account suspension.

### 6.3 Email Syntax & Typo Validation
- Input validation incorporates RFC 5322 compliance.
- Common domain typo detector catches frequent mistyped domains:
  - `gmial.com`, `gamil.com`, `gmaill.com` $\rightarrow$ Suggests `gmail.com`
  - `yaho.com`, `yafoo.com` $\rightarrow$ Suggests `yahoo.com`
  - `hotmial.com`, `hotmaill.com` $\rightarrow$ Suggests `hotmail.com`
  - `rediffmial.com` $\rightarrow$ Suggests `rediffmail.com`
- In the Reception UI, typing a recognized typo provides a non-blocking prompt: *"Did you mean @gmail.com?"*.

### 6.4 Permanent vs. Transient Error Handling
- **Transient Failures (Retry):**
  - SMTP 421 (service temporarily unavailable)
  - SMTP 450 / 451 (mailbox busy, greylisting)
  - Network timeout / socket disconnect
  $\rightarrow$ Enqueue for exponential retry.
- **Permanent Failures (Abort & Alert):**
  - SMTP 550 / 551 / 553 (mailbox does not exist, invalid recipient)
  - 501 (syntax error in parameters)
  - Unresolvable recipient domain
  $\rightarrow$ Immediately stop retrying, mark status as `failed`, and trigger a reception alarm:
  `createAlarm({ title: "Invoice email delivery failed", description: "Invoice email for ${invoice.invoice_number} could not be delivered to ${maskedEmail}", category: "front_desk", urgency: "medium", targetRoles: ["reception", "manager"] })`.

### 6.5 Email Log Data Model (`email_logs`)
Stored in database and viewable by Reception and Manager:

| Field | Type | Description |
|---|---|---|
| `id` | `TEXT PRIMARY KEY` | Prefix `eml_` + UUID |
| `type` | `TEXT` | `checkout_invoice`, `restaurant_bill`, `advance_receipt`, `booking_confirmation`, `test_email` |
| `related_id` | `TEXT` | `invoice_id` or `booking_id` |
| `recipient_masked` | `TEXT` | Masked recipient for UI display (e.g. `r***l@example.com`) |
| `recipient_hash` | `TEXT` | SHA-256 hash of recipient email for searching without exposing plaintext |
| `subject` | `TEXT` | Email subject line |
| `status` | `TEXT` | `queued`, `sent`, `failed`, `skipped` |
| `attempts` | `INTEGER` | Number of dispatch attempts made |
| `provider_message_id` | `TEXT` | SMTP Message-ID header returned on success |
| `error_summary` | `TEXT` | Sanitized error description (strictly zero secrets) |
| `queued_at` | `TEXT` | ISO 8601 timestamp when job entered queue |
| `sent_at` | `TEXT` | ISO 8601 timestamp when dispatch succeeded |
| `created_at` | `TEXT` | ISO 8601 timestamp |

Retention is configurable via Settings (default: 90 days), with automatic periodic cleanup of logs older than retention limit.

---

## 7. Deliverability & Anti-Spam (RFC Compliance)

Outlined in detail in `docs/email-deliverability.md`:
1. **Sensible RFC Headers:**
   - `Message-ID: <unique-uuid@hotelcoastalview.online>`
   - `Auto-Submitted: auto-generated` (identifies transactional nature, suppresses auto-replies)
   - `X-Mailer: CoastalViewOS/1.0`
   - `Reply-To: {MAIL_REPLY_TO}`
2. **DNS Authentication Guidelines (hotelcoastalview.online):**
   - **SPF:** `v=spf1 include:_spf.google.com ~all`
   - **DKIM:** 2048-bit key configured in Google Workspace or DNS host.
   - **DMARC:** `v=DMARC1; p=quarantine; rua=mailto:dmarc-reports@hotelcoastalview.online`
3. **Mail-Tester & Bounce Tracking:**
   - Pre-deployment deliverability scoring using mail-tester.com to achieve 10/10 score.
   - Bounce-handling guidelines and recipient address hygiene.

---

## 8. Development, Testing & Local Mail Catcher

### 8.1 Docker Compose Mail Catcher
Add `mailpit` (lightweight, zero-config mail catcher) to `infra/docker-compose.yml`:
```yaml
  mailpit:
    image: axllent/mailpit:latest
    container_name: coastal_view_mailpit
    restart: unless-stopped
    ports:
      - "1025:1025" # SMTP port
      - "8025:8025" # Web UI
```
- In `development`, the default `.env` sets `SMTP_HOST=localhost` and `SMTP_PORT=1025`.
- Developers view all dispatched emails and PDF attachments in the browser at `http://localhost:8025`.

### 8.2 Production Anti-Leak Fail-Safe
In `apps/api/src/config/env.ts`, when `NODE_ENV === "production"`, server startup asserts:
- `SMTP_HOST` must not match `localhost`, `127.0.0.1`, `mailpit`, or `mailhog`.
- Startup terminates with an explicit fatal error if development mail catcher settings are detected in production.

### 8.3 Dry Run Mode
When `EMAIL_DRY_RUN=true` or enabled in Settings:
- The full template rendering, attachment compilation, and database logging execute normally.
- The mail provider logs dispatch details to the debug console without initiating an external network connection.

---

## 9. Web UI & Settings Integration

### 9.1 Settings Page (`Integrations` Tab)
Visible to **Owner** and **Manager** roles:
1. **SMTP Service Status:**
   - Status Indicator: `Configured (Green)` or `Not Configured (Amber)`.
   - Host & Port display (e.g. `smtp.gmail.com:587`).
   - From Name & Address (e.g. `Hotel Coastal View Manage by Ani's <coastalviewbyanis@gmail.com>`).
   - Reply-To address.
   - Password status: `Installed in server environment` (actual secret never sent to browser).
   - Last successful dispatch timestamp & last failure timestamp.
2. **Interactive "Send Test Email":**
   - Recipient input with validation.
   - "Send Test Email" action button.
   - Live result modal showing connection status and provider response.
3. **Email Template Editor:**
   - Tabs for **Check-out Thank You & Invoice**, **Restaurant Bill**, **Advance Receipt**.
   - Language selector: **English** / **Hindi**.
   - Variable chips (`{guest_name}`, `{invoice_number}`, etc.) with click-to-insert.
   - Live Split Preview (Editor on left, Rendered Mobile/Desktop view on right).
   - "Reset to Default" button.

### 9.2 Reception & Checkout UI Enhancements
1. **Checkout Settlement Dialog:**
   - Shows guest email on file. If empty, provides input field with consent checkbox: *"Save to guest profile"*.
   - Domain typo auto-suggestion pill if typo detected.
2. **Invoice Details & History Screen:**
   - Shows email status badge: `Sent (with timestamp)`, `Queued`, `Skipped (No email)`, or `Failed`.
   - "Resend Email" button (reception role authorized, audit-logged).
   - "Edit Address & Resend" modal for corrected email addresses.
   - Slide-over drawer listing email history for that invoice.

---

## 10. Comprehensive Test Matrix

A dedicated test suite `apps/api/test/checkout-emails.test.ts` will verify:

1. **Automatic Checkout Email Dispatch:**
   - Checkout with guest email queues exactly 1 email job in the same transaction as invoice creation.
   - A4 PDF attachment is present, matches stored vault file hash, and has sanitized filename.
   - Subject and body correctly populate `{guest_name}`, `{invoice_number}`, and amounts.
   - Only bill customer's name appears (no other occupant names, no minor names, no card details).
2. **Idempotency & Retry Protection:**
   - Retrying checkout or re-invoking settlement does not enqueue duplicate automatic emails.
   - Manual resend creates a separate, audit-logged manual entry.
3. **No Guest Email Handling:**
   - Checkout succeeds smoothly; email status is recorded as `skipped`.
   - Reception UI receives `no_email_on_file` flag.
   - Subsequent call to add email and send succeeds.
4. **Retry & Backoff Semantics:**
   - Simulated 4xx SMTP failure triggers exponential backoff retry.
   - Simulated 5xx permanent failure stops retries, marks log as `failed`, and creates reception alarm.
5. **Template Rendering & Security:**
   - English and Hindi templates render with proper placeholder replacements.
   - Plain-text alternative generated for each.
   - HTML sanitization prevents script/markup injection from guest names.
6. **Zero Secret Leakage Scanner:**
   - Automated scanner parses server logs, API responses, Settings endpoints, and `email_logs` table to assert that `SMTP_PASS` or raw credentials never appear anywhere.
7. **Unconfigured SMTP Graceful Degraded Mode:**
   - Starting app and settling checkout with SMTP empty succeeds without crashes.
8. **Gmail Rate Limit & Daily Cap:**
   - Mocking daily quota triggers Manager warning alarm at 80% capacity.
   - Queue pauses further dispatches when 100% is reached.
9. **Role-Based Access Control (RBAC):**
   - `PUT /settings/email-templates` and `POST /settings/test-email`: Allowed for Owner/Manager; 403 Forbidden for Reception, Cook, Waiter, Housekeeping.
   - `POST /checkout/invoice/:id/resend-email`: Allowed for Reception, Manager, Owner.
   - `GET /checkout/invoice/:id/email-log`: Allowed for Reception, Manager, Owner.

---

## 11. Implementation File Plan

### Files to Create:
1. `apps/api/src/modules/email/email.types.ts` — Mail interfaces, provider contracts, job payload types.
2. `apps/api/src/modules/email/mail-provider.interface.ts` — Abstract provider interface.
3. `apps/api/src/modules/email/nodemailer.provider.ts` — Nodemailer implementation with STARTTLS / SSL support.
4. `apps/api/src/modules/email/email-template.service.ts` — Template compilation, placeholders, i18n (EN/HI), plain-text generator, HTML sanitizer.
5. `apps/api/src/modules/email/email-queue.service.ts` — Queue manager, exponential backoff, rate limiter, daily cap guard.
6. `apps/api/src/modules/email/email.router.ts` — Endpoints for test email, template updates, invoice email history, and resend.
7. `apps/api/test/checkout-emails.test.ts` — Complete Vitest test suite covering all 9 test categories.
8. `docs/email-deliverability.md` — Plain-language deliverability, SPF, DKIM, DMARC, and bounce guide.

### Files to Update:
1. `apps/api/src/config/env.ts` — Add SMTP environment variables with production catcher guard.
2. `.env.example` & `.env.production.example` — Add SMTP placeholders.
3. `infra/docker-compose.yml` — Add `mailpit` container for local dev mail inspection.
4. `apps/api/src/db/client.ts` — Add `EmailLogRecord`, `emailLogs` table in MemoryDbClient, outbox queuing in `settleFolio`, email history query methods.
5. `apps/api/src/modules/checkout/checkout.router.ts` — Add resend email endpoint and integrate email dispatch info in invoice response.
6. `apps/api/src/modules/settings/settings.router.ts` — Add SMTP status reporting and test email dispatch endpoint.
7. `apps/api/src/app.ts` — Mount email router.
8. `apps/web/src/pages/SettingsPage.tsx` — Add SMTP status, test email sender, and template preview editor to Integrations tab.
9. `apps/web/src/components/ui/InvoicePreviewModal.tsx` — Connect "Email" button to real resend endpoint and display email status badge.
10. `apps/web/src/components/ui/CheckOutModal.tsx` — Add email input prompt and save-to-profile option when guest has no email.

---

## 12. Verification and Approval Sign-Off

This plan satisfies every technical and legal constraint specified in the requirements. Implementation will proceed upon your explicit **"go"**.
