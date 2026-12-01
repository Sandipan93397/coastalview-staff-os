/**
 * Mask an email address for display in UI, logs, and audit entries.
 * Example: "rahul.sharma@example.com" -> "r***a@example.com"
 * Example: "a@b.com" -> "a***a@b.com"
 */
export function maskEmail(email?: string | null): string {
  if (!email || typeof email !== "string") return "";
  const parts = email.trim().split("@");
  if (parts.length !== 2) return "***";
  const [local, domain] = parts;
  if (!local) return `***@${domain}`;
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  const first = local[0];
  const last = local[local.length - 1];
  return `${first}***${last}@${domain}`;
}

/**
 * Mask any secret or password string so it never appears in raw text.
 */
export function maskSecret(secret?: string | null): string {
  if (!secret) return "";
  return "••••••••••••";
}

/**
 * Sanitize an error object or message so that secrets (like SMTP_PASS, SESSION_SECRET, etc.)
 * are never leaked into logs, DB tables, or API responses.
 */
export function sanitizeErrorSummary(error: any): string {
  if (!error) return "";
  let message = typeof error === "string" ? error : error.message || String(error);

  // If there are specific secrets in process.env, ensure they are masked
  const knownSecrets = [
    process.env.SMTP_PASS,
    process.env.SESSION_SECRET,
    process.env.JWT_SECRET,
    process.env.BACKUP_ENCRYPTION_KEY,
    process.env.RAZORPAY_KEY_SECRET,
    process.env.COASTAL_VIEW_OS_API_SECRET
  ].filter((s): s is string => Boolean(s && s.length > 2));

  for (const s of knownSecrets) {
    message = message.split(s).join("[REDACTED_SECRET]");
  }

  // Strip password= or pass= or auth= patterns
  message = message.replace(/(password|pass|auth|secret|bearer)\s*[:=]\s*['"]?[^\s,'"]+/gi, "$1=[REDACTED]");

  return message.slice(0, 500); // cap length
}
