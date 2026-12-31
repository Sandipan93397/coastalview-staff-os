import { DEFAULT_GOOGLE_REVIEW_URL } from "@coastal-view/shared";

export interface CheckoutEmailVariables {
  guest_name: string;
  hotel_name: string;
  check_in: string;
  check_out: string;
  invoice_number: string;
  total: string;
  website: string;
  phone: string;
  review_url?: string;
  property_address?: string;
}

export function escapeHtml(str: string | number | undefined | null): string {
  if (str === undefined || str === null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export const DEFAULT_CHECKOUT_TEMPLATES = {
  en: {
    subject: "Thank you for staying with us, {guest_name} – Invoice {invoice_number}",
    html: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Tax Invoice from {hotel_name}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.08);">
          
          <!-- Header with Brand Colors -->
          <tr>
            <td style="background-color: #004767; padding: 32px 24px; text-align: center;">
              <div style="display: inline-block; width: 64px; height: 64px; background-color: #ffffff; border-radius: 50%; padding: 4px; box-shadow: 0 2px 6px rgba(0,0,0,0.2); margin-bottom: 12px;">
                <img src="https://hotelcoastalview.online/coastal-view-logo.png" alt="{hotel_name}" width="56" height="56" style="border-radius: 50%; display: block;" onerror="this.style.display='none'">
              </div>
              <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0; letter-spacing: 0.5px;">{hotel_name}</h1>
              <div style="height: 3px; width: 60px; background-color: #E07A5F; margin: 12px auto 0 auto; border-radius: 2px;"></div>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 32px 28px;">
              <h2 style="font-size: 20px; font-weight: 600; color: #004767; margin-top: 0; margin-bottom: 16px;">Dear {guest_name},</h2>
              
              <p style="font-size: 15px; line-height: 1.6; color: #334155; margin-bottom: 24px;">
                Thank you for choosing to stay with us at <strong>{hotel_name}</strong>. It was our absolute pleasure hosting you in Mandarmani, and we hope your stay was memorable and peaceful.
              </p>

              <!-- Stay & Invoice Summary Box -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 16px 20px; border-bottom: 1px solid #e2e8f0;">
                    <span style="font-size: 12px; text-transform: uppercase; font-weight: 700; color: #64748b; letter-spacing: 0.5px;">Invoice Summary</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 16px 20px;">
                    <table width="100%" border="0" cellpadding="4" cellspacing="0" style="font-size: 14px; color: #334155;">
                      <tr>
                        <td style="color: #64748b; width: 40%;">Invoice Number:</td>
                        <td style="font-weight: 600; color: #004767;">{invoice_number}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">Stay Duration:</td>
                        <td style="font-weight: 500;">{check_in} to {check_out}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">Total Amount Paid:</td>
                        <td style="font-weight: 700; color: #0f766e; font-size: 16px;">{total}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Attachment Callout -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ecfdf5; border-left: 4px solid #10b981; border-radius: 4px; margin-bottom: 28px;">
                <tr>
                  <td style="padding: 14px 18px; font-size: 14px; color: #065f46;">
                    <strong>📎 Attached Invoice:</strong> Your official A4 GST Tax Invoice is attached to this email as a PDF (<em>Invoice_{invoice_number}.pdf</em>) for your records and accounts.
                  </td>
                </tr>
              </table>

              <!-- Review & Feedback CTA (Optional) -->
              <div style="text-align: center; margin-bottom: 28px;">
                <p style="font-size: 14px; color: #475569; margin-bottom: 12px;">Your feedback helps us provide even better hospitality.</p>
                <a href="{review_url}" target="_blank" style="display: inline-block; background-color: #004767; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 12px 28px; border-radius: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">Rate Your Experience</a>
              </div>

              <!-- Direct Booking & Hotel Contact -->
              <div style="border-top: 1px solid #e2e8f0; padding-top: 20px; font-size: 13px; color: #64748b; line-height: 1.6;">
                <p style="margin: 0 0 6px 0;"><strong>Plan your next beach getaway:</strong> Book directly on our website <a href="{website}" style="color: #004767; text-decoration: underline;">{website}</a> for best guaranteed rates.</p>
                <p style="margin: 0;"><strong>Front Desk & Reservations:</strong> {phone}</p>
                <p style="margin: 4px 0 0 0;">{property_address}</p>
              </div>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px; text-align: center; font-size: 12px; color: #94a3b8; line-height: 1.5;">
              <p style="margin: 0 0 4px 0;">This is a transactional email concerning your recent checkout and official tax invoice from {hotel_name}.</p>
              <p style="margin: 0;">If you have any questions, please reply directly to this email or contact us at {phone}.</p>
              <!-- TODO: CONFIRM WITH LAWYER (DPDP / email marketing rules) -->
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
    text: `Dear {guest_name},

Thank you for choosing to stay with us at {hotel_name}. It was our absolute pleasure hosting you in Mandarmani.

INVOICE SUMMARY:
- Invoice Number: {invoice_number}
- Stay Dates: {check_in} to {check_out}
- Total Amount Paid: {total}

ATTACHMENT:
Your official A4 GST Tax Invoice is attached to this email as a PDF (Invoice_{invoice_number}.pdf).

RATE YOUR STAY:
{review_url}

PLAN YOUR NEXT VISIT:
Book directly at {website} for the best rates.
Front Desk: {phone}
Address: {property_address}

This is a transactional email concerning your stay at {hotel_name}.`
  },
  hi: {
    subject: "हमारे साथ ठहरने के लिए धन्यवाद, {guest_name} – इनवॉइस {invoice_number}",
    html: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{hotel_name} से आपका इनवॉइस</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.08);">
          
          <!-- Header with Brand Colors -->
          <tr>
            <td style="background-color: #004767; padding: 32px 24px; text-align: center;">
              <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 0; letter-spacing: 0.5px;">{hotel_name}</h1>
              <div style="height: 3px; width: 60px; background-color: #E07A5F; margin: 12px auto 0 auto; border-radius: 2px;"></div>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 32px 28px;">
              <h2 style="font-size: 20px; font-weight: 600; color: #004767; margin-top: 0; margin-bottom: 16px;">प्रिय {guest_name},</h2>
              
              <p style="font-size: 15px; line-height: 1.6; color: #334155; margin-bottom: 24px;">
                <strong>{hotel_name}</strong> में ठहरने के लिए आपका बहुत-बहुत धन्यवाद। मंदारमणि में आपकी सेवा करना हमारे लिए गर्व की बात थी। हमें आशा है कि आपका प्रवास सुखद रहा।
              </p>

              <!-- Stay & Invoice Summary Box -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 16px 20px; border-bottom: 1px solid #e2e8f0;">
                    <span style="font-size: 12px; text-transform: uppercase; font-weight: 700; color: #64748b; letter-spacing: 0.5px;">इनवॉइस सारांश</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 16px 20px;">
                    <table width="100%" border="0" cellpadding="4" cellspacing="0" style="font-size: 14px; color: #334155;">
                      <tr>
                        <td style="color: #64748b; width: 40%;">इनवॉइस संख्या:</td>
                        <td style="font-weight: 600; color: #004767;">{invoice_number}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">ठहरने की अवधि:</td>
                        <td style="font-weight: 500;">{check_in} से {check_out}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">कुल भुगतान:</td>
                        <td style="font-weight: 700; color: #0f766e; font-size: 16px;">{total}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Attachment Callout -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ecfdf5; border-left: 4px solid #10b981; border-radius: 4px; margin-bottom: 28px;">
                <tr>
                  <td style="padding: 14px 18px; font-size: 14px; color: #065f46;">
                    <strong>📎 संलग्न इनवॉइस:</strong> आपका आधिकारिक A4 GST टैक्स इनवॉइस इस ईमेल के साथ PDF के रूप में संलग्न है (<em>Invoice_{invoice_number}.pdf</em>)।
                  </td>
                </tr>
              </table>

              <!-- Feedback CTA -->
              <div style="text-align: center; margin-bottom: 28px;">
                <p style="font-size: 14px; color: #475569; margin-bottom: 12px;">आपकी प्रतिक्रिया हमारे लिए बहुमूल्य है।</p>
                <a href="{review_url}" target="_blank" style="display: inline-block; background-color: #004767; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 12px 28px; border-radius: 6px;">अपनी समीक्षा साझा करें</a>
              </div>

              <!-- Direct Booking -->
              <div style="border-top: 1px solid #e2e8f0; padding-top: 20px; font-size: 13px; color: #64748b; line-height: 1.6;">
                <p style="margin: 0 0 6px 0;"><strong>अगली यात्रा के लिए:</strong> हमारी वेबसाइट <a href="{website}" style="color: #004767; text-decoration: underline;">{website}</a> पर सीधे बुक करें और सर्वोत्तम दरें पाएं।</p>
                <p style="margin: 0;"><strong>रिसेप्शन व पूछताछ:</strong> {phone}</p>
                <p style="margin: 4px 0 0 0;">{property_address}</p>
              </div>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px; text-align: center; font-size: 12px; color: #94a3b8; line-height: 1.5;">
              <p style="margin: 0 0 4px 0;">यह आपके चेक-आउट और कर इनवॉइस से संबंधित एक आवश्यक ईमेल है।</p>
              <p style="margin: 0;">किसी भी सहायता के लिए इस ईमेल का उत्तर दें या {phone} पर संपर्क करें।</p>
              <!-- TODO: CONFIRM WITH LAWYER (DPDP / email marketing rules) -->
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
    text: `प्रिय {guest_name},

{hotel_name} में ठहरने के लिए आपका बहुत-बहुत धन्यवाद।

इनवॉइस सारांश:
- इनवॉइस संख्या: {invoice_number}
- ठहरने की अवधि: {check_in} से {check_out}
- कुल भुगतान: {total}

संलग्न इनवॉइस:
आपका आधिकारिक A4 GST टैक्स इनवॉइस संलग्न PDF (Invoice_{invoice_number}.pdf) में उपलब्ध है।

वेबसाइट: {website}
फ़ोन: {phone}
पता: {property_address}`
  }
};

/**
 * Replace placeholders in template with sanitized values
 */
export function interpolatePlaceholders(template: string, vars: CheckoutEmailVariables, isHtml: boolean = true): string {
  let res = template;
  for (const [key, val] of Object.entries(vars)) {
    const placeholder = `{${key}}`;
    const replacement = isHtml ? escapeHtml(val) : String(val || "");
    res = res.split(placeholder).join(replacement);
  }
  return res;
}

/**
 * Render complete checkout email bundle (subject, html, text)
 */
export function renderCheckoutEmail(
  vars: CheckoutEmailVariables,
  language: "en" | "hi" = "en",
  customTemplate?: { subject?: string; html?: string; text?: string }
): { subject: string; html: string; text: string } {
  const base = DEFAULT_CHECKOUT_TEMPLATES[language] || DEFAULT_CHECKOUT_TEMPLATES.en;
  const rawSubject = customTemplate?.subject || base.subject;
  const rawHtml = customTemplate?.html || base.html;
  const rawText = customTemplate?.text || base.text;

  // Review URL fallback
  const variablesWithDefaults: CheckoutEmailVariables = {
    ...vars,
    review_url: vars.review_url || DEFAULT_GOOGLE_REVIEW_URL,
    property_address: vars.property_address || "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"
  };

  return {
    subject: interpolatePlaceholders(rawSubject, variablesWithDefaults, false),
    html: interpolatePlaceholders(rawHtml, variablesWithDefaults, true),
    text: interpolatePlaceholders(rawText, variablesWithDefaults, false)
  };
}

/**
 * Render a simple test email for verifying SMTP settings
 */
export function renderTestEmail(
  to: string,
  hotelName: string = "Hotel Coastal View Manage by Ani's"
): { subject: string; html: string; text: string } {
  const now = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  const subject = `[Test Email] Verification from ${hotelName}`;
  const html = `<!DOCTYPE html>
<html>
<body style="font-family: sans-serif; padding: 24px; color: #1e293b;">
  <div style="max-width: 500px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; padding: 24px;">
    <h2 style="color: #004767; margin-top: 0;">SMTP Test Successful ✓</h2>
    <p>This is a test email sent from <strong>${escapeHtml(hotelName)}</strong> OS to verify outbound mail delivery.</p>
    <p style="font-size: 13px; color: #64748b;"><strong>Sent to:</strong> ${escapeHtml(to)}<br><strong>Time (IST):</strong> ${escapeHtml(now)}</p>
  </div>
</body>
</html>`;
  const text = `SMTP Test Successful\nThis is a test email sent from ${hotelName} at ${now} to verify outbound mail delivery.`;

  return { subject, html, text };
}
