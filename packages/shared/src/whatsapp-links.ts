/**
 * Shared WhatsApp phone normalization and 1-click Click-to-Chat (wa.me) helpers.
 * Enables zero-cost, Meta-App-free dispatch directly through WhatsApp Web / Business App.
 */

export const DEFAULT_GOOGLE_REVIEW_URL = "https://maps.app.goo.gl/xgaDe7bycUQSDMvt9";

export function normalizeWhatsAppPhone(
  mobile?: string | null,
  defaultCountryCode = "91"
): string {
  let digits = String(mobile || "").replace(/\D/g, "");
  if (!digits) return "";

  // Strip international dialing prefix "00" when present
  if (digits.startsWith("00") && digits.length > 10) {
    digits = digits.slice(2);
  }
  // Strip Indian domestic trunk "0" prefix (e.g. 09876543210 -> 9876543210)
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  if (digits.length < 10) return "";
  if (digits.length === 10) return `${defaultCountryCode}${digits}`;
  return digits;
}

export function buildWhatsAppClickToChatUrl(
  mobile: string | null | undefined,
  text: string,
  defaultCountryCode = "91"
): string {
  const formatted = normalizeWhatsAppPhone(mobile, defaultCountryCode);
  const encodedText = encodeURIComponent(text || "");
  return formatted
    ? `https://wa.me/${formatted}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}
