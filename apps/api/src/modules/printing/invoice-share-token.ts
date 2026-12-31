import crypto from "crypto";
import { config } from "../../config/env.js";

const TOKEN_CONTEXT = "coastalview-public-invoice-share-v1";

/**
 * Generates an HMAC-SHA256 verification token allowing a guest holding a shared link
 * to open their full original invoice HTML & PDF without exposing unauthenticated endpoints to enumeration.
 */
export function signInvoiceShareToken(invoiceIdOrNumber: string): string {
  const normalized = decodeURIComponent(String(invoiceIdOrNumber || "")).trim();
  return crypto
    .createHmac("sha256", `${config.SESSION_SECRET}:${TOKEN_CONTEXT}`)
    .update(normalized)
    .digest("base64url")
    .slice(0, 24);
}

export function verifyInvoiceShareToken(invoiceIdOrNumber: string, token?: string | null): boolean {
  const candidate = String(token || "").trim();
  if (!candidate) return false;
  const expected = signInvoiceShareToken(invoiceIdOrNumber);
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
