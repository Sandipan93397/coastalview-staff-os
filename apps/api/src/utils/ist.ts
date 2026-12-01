const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * Returns YYYYMMDD in Asia/Kolkata (IST, UTC+05:30).
 */
export function formatIstDateCompact(input: Date | number | string = Date.now()): string {
  const ms = typeof input === "number" ? input : new Date(input).getTime();
  const safeMs = Number.isNaN(ms) ? Date.now() : ms;
  const ist = new Date(safeMs + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (IST, UTC+05:30).
 */
export function formatIstDateIso(input: Date | number | string = Date.now()): string {
  const ms = typeof input === "number" ? input : new Date(input).getTime();
  const safeMs = Number.isNaN(ms) ? Date.now() : ms;
  const ist = new Date(safeMs + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns human-readable IST timestamp: YYYY-MM-DD HH:mm:ss IST.
 */
export function formatIstDateTime(input: Date | number | string | null | undefined): string | null {
  if (!input) return null;
  const ms = typeof input === "number" ? input : new Date(input).getTime();
  if (Number.isNaN(ms)) return null;
  const ist = new Date(ms + IST_OFFSET_MS);
  const iso = ist.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} IST`;
}

/**
 * Returns UTC ms for midnight (00:00:00.000) of the current IST day.
 */
export function getIstDayStartMs(nowMs: number = Date.now()): number {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const istMidnight = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 0, 0, 0, 0);
  return istMidnight - IST_OFFSET_MS;
}
