# Email Deliverability Guide: Hotel Coastal View

This guide explains in plain, non-technical language how to ensure your checkout invoice and thank-you emails reliably land in your guests' inboxes rather than their Spam or Junk folders.

---

## 1. Why Automated Emails from Gmail Often Land in Spam

When Coastal View OS sends automated emails using your standard Gmail address (`coastalviewbyanis@gmail.com`), modern receiving email systems (such as Gmail, Yahoo, Apple Mail, and corporate mailboxes) evaluate several reputation checks:

1. **Shared IP Address & High Volume:** Gmail's consumer SMTP servers (`smtp.gmail.com`) are shared by millions of users. Automated bursts of mail sent from an application can trigger spam heuristics designed to stop bots.
2. **Missing Domain Ownership Proof:** Because you do not own the `gmail.com` domain, you cannot add custom authentication records (like SPF, DKIM, and DMARC) proving that your server is authorized to send on its behalf.
3. **Automated Signature Characteristics:** Receiving servers notice automated patterns (e.g. rapid dispatch, PDF attachments) without a track record of individual human engagement.

---

## 2. Moving to Your Own Domain: `hotelcoastalview.online`

To achieve top-tier email deliverability (99%+ inbox placement), the hotel should transition its sending address to its official domain:
- **Recommended Sending Mailbox:** `bookings@hotelcoastalview.online` or `invoicing@hotelcoastalview.online`
- **Reply-To Mailbox:** Can be your existing Gmail (`coastalviewbyanis@gmail.com`) or `reception@hotelcoastalview.online` so guest responses always reach your staff.

### How to Switch in Coastal View OS
The application is built so that switching mailboxes requires **only updating the server `.env` file**. No code changes or database migrations are required:
```bash
SMTP_HOST=smtp.gmail.com             # Or your domain email provider (e.g. Google Workspace, Zoho, Hostinger)
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=bookings@hotelcoastalview.online
SMTP_PASS=your_app_password
MAIL_FROM_NAME="Hotel Coastal View Manage by Ani's"
MAIL_FROM_ADDRESS=bookings@hotelcoastalview.online
MAIL_REPLY_TO=coastalviewbyanis@gmail.com
```

---

## 3. The Big Three DNS Authentication Records: SPF, DKIM & DMARC

When using your domain (`hotelcoastalview.online`), you must publish three DNS TXT records in your domain registrar (e.g., Hostinger, GoDaddy, Cloudflare, or Namecheap):

### 3.1 SPF (Sender Policy Framework)
**What it does:** SPF is a public guestbook of servers authorized to send emails on behalf of `hotelcoastalview.online`.

- **Record Type:** `TXT`
- **Host / Name:** `@` (or `hotelcoastalview.online`)
- **Value (If using Google Workspace):**
  ```text
  v=spf1 include:_spf.google.com ~all
  ```
- **Value (If using Hostinger Business Mail):**
  ```text
  v=spf1 include:_spf.mail.hostinger.com ~all
  ```
- **What `~all` means:** Soft-fail. If an email comes from an unlisted server, it is scrutinized but not immediately destroyed.

### 3.2 DKIM (DomainKeys Identified Mail)
**What it does:** DKIM acts as a digital cryptographic wax seal. Every outgoing email is signed with a private key by your mail server, and recipient servers use the public key in your DNS to verify the email was not tampered with in transit.

- **How to obtain:** In your email provider's admin console (e.g., Google Workspace Admin $\rightarrow$ Apps $\rightarrow$ Google Workspace $\rightarrow$ Gmail $\rightarrow$ Authenticate email), generate a 2048-bit DKIM key.
- **Record Type:** `TXT`
- **Host / Name:** `google._domainkey` (or selector provided by your host)
- **Value:** Starts with `v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA...`

### 3.3 DMARC (Domain-based Message Authentication, Reporting & Conformance)
**What it does:** DMARC tells receiving mail servers what to do if an email fails both SPF and DKIM checks, preventing scammers from spoofing your hotel's name.

- **Record Type:** `TXT`
- **Host / Name:** `_dmarc` (or `_dmarc.hotelcoastalview.online`)
- **Step 1 (Monitoring Mode - First 30 Days):**
  ```text
  v=DMARC1; p=none; rua=mailto:dmarc-reports@hotelcoastalview.online; pct=100
  ```
  *This collects delivery reports without blocking legitimate emails.*
- **Step 2 (Enforcement Mode - Once Verified):**
  ```text
  v=DMARC1; p=quarantine; rua=mailto:dmarc-reports@hotelcoastalview.online; pct=100
  ```
  *This sends failing emails to Spam, protecting your domain reputation.*

---

## 4. Setting Up Reply-To and Contact Headers

In transactional emails, the sender address (`From:`) can be a dedicated sending mailbox, but guests should be able to simply click "Reply" to ask questions or reach front desk staff.

Coastal View OS automatically includes the `Reply-To` header:
- `From: Hotel Coastal View Manage by Ani's <bookings@hotelcoastalview.online>`
- `Reply-To: coastalviewbyanis@gmail.com`

When a guest clicks "Reply" in Gmail or on their phone, the recipient defaults to your primary hotel inbox.

---

## 5. Technical Email Headers Applied by Coastal View OS

Our mail dispatcher automatically attaches standardized RFC headers:
1. `Auto-Submitted: auto-generated`:
   - Informs receiving mail systems (like Microsoft Exchange and Gmail) that this email was machine-generated in response to a business event (checkout).
   - Suppresses automated "Out of Office" auto-responders so your inbox doesn't fill with vacation notices.
2. `Message-ID: <unique-uuid@hotelcoastalview.online>`:
   - Provides a globally unique cryptographic identifier preventing duplicate processing.
3. `X-Mailer: CoastalViewOS/1.0`:
   - Identifies the originating hotel operating system.
4. `List-Unsubscribe` (Omitted for Transactional):
   - **Crucial Rule:** `List-Unsubscribe` headers are **only** used for marketing broadcasts and newsletters. For transactional tax invoices and check-out receipts, unsubscribe links are intentionally omitted because guests cannot opt out of receiving their legal tax invoice.

---

## 6. How to Test Your Score with Mail-Tester.com

Before enabling production checkout email dispatches:
1. Open [https://www.mail-tester.com](https://www.mail-tester.com) in your web browser.
2. It will display a temporary test address (e.g. `test-xxxx@srv1.mail-tester.com`).
3. Log into Coastal View OS as **Manager** or **Owner** and navigate to **Settings** $\rightarrow$ **Integrations** tab.
4. In the **Send Test Email** section, paste the mail-tester address into the recipient box and click **Send Test Email**.
5. Return to mail-tester.com and click **Check Your Score**.
6. **Goal:** Achieve a **10/10** score:
   - SPF valid: $\checkmark$
   - DKIM valid: $\checkmark$
   - DMARC valid: $\checkmark$
   - SpamAssassin penalty: 0 points
   - Clean HTML structure: $\checkmark$

---

## 7. Monitoring Bounces & Protecting Domain Reputation

1. **Permanent Bounces (Hard Bounces):**
   - Occurs when an address is mistyped (`user@gmial.com` or `nonexistent@example.com`).
   - Coastal View OS detects permanent `550` errors, logs them as `failed`, halts further retry attempts, and raises an alert for reception staff to verify the guest's contact info.
2. **Typo Prevention at Check-in / Checkout:**
   - The UI includes domain typo detection alerting staff immediately if they enter `gmial.com`, `yaho.com`, or `hotmial.com`.
3. **Daily Cap Safeguard:**
   - Gmail restricts free accounts to 500 messages per 24 hours.
   - Coastal View OS monitors daily volume and fires a proactive warning to the Manager at 80% capacity (400 emails), ensuring your account is never suspended.
