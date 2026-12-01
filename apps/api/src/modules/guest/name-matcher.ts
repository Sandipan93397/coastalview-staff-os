import type { GuestRecord } from "../../db/client.js";

const HONORIFIC_TITLES = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "prof",
  "shri",
  "smt",
  "sri",
  "shree",
  "kumari",
  "master",
  "mx"
]);

export function normalizeRoomNumber(roomNumber: string): string {
  return String(roomNumber || "").trim().replace(/\s+/g, "").toUpperCase();
}

export function tokenizeName(rawName: string): string[] {
  const cleaned = String(rawName || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[.,\-_'’"/\\()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return [];

  return cleaned
    .split(" ")
    .map(t => t.trim())
    .filter(t => t.length > 0 && !HONORIFIC_TITLES.has(t));
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = Math.min(prev, dp[j], dp[j - 1]) + 1;
      }
      prev = temp;
    }
  }
  return dp[b.length];
}

function tokensMatch(typed: string, target: string): boolean {
  if (typed === target) return true;

  // Initial tolerance (e.g. "R" matches "Rahul")
  if (typed.length === 1 && target.startsWith(typed)) return true;
  if (target.length === 1 && typed.startsWith(target)) return true;

  // Small typo tolerance via bounded Levenshtein distance
  if (typed.length >= 3 && target.length >= 3) {
    const minLen = Math.min(typed.length, target.length);
    const maxDist = minLen >= 6 ? 2 : 1;
    if (Math.abs(typed.length - target.length) <= maxDist) {
      return levenshtein(typed, target) <= maxDist;
    }
  }

  return false;
}

/**
 * Fuzzy-matches a guest-entered name against an in-house guest full name:
 * - case-insensitive
 * - ignores common titles (Mr, Mrs, Dr, Shri, etc.)
 * - any word order
 * - tolerant of initials ("R Sen", "R. Sen", "R S")
 * - tolerant of small typos
 */
export function fuzzyMatchGuestName(typedName: string, guestFullName: string): boolean {
  const typedTokens = tokenizeName(typedName);
  const targetTokens = tokenizeName(guestFullName);

  if (typedTokens.length === 0 || targetTokens.length === 0) return false;

  // Single-character input alone is too ambiguous to verify a room
  if (typedTokens.length === 1) {
    const t = typedTokens[0];
    if (t.length < 2) return false;
    return targetTokens.some(target => tokensMatch(t, target));
  }

  // Every typed token must match a distinct target token (any order)
  const used = new Array<boolean>(targetTokens.length).fill(false);

  const assign = (idx: number, nonInitialMatched: number): boolean => {
    if (idx === typedTokens.length) {
      // Allow all-initials only when matching the full set of target tokens (e.g. "R S" for "Rahul Sen")
      return nonInitialMatched >= 1 || typedTokens.length === targetTokens.length;
    }

    const typed = typedTokens[idx];
    for (let j = 0; j < targetTokens.length; j++) {
      if (used[j]) continue;
      if (tokensMatch(typed, targetTokens[j])) {
        used[j] = true;
        const isNonInitial = typed.length >= 2 && targetTokens[j].length >= 2 ? 1 : 0;
        if (assign(idx + 1, nonInitialMatched + isNonInitial)) {
          return true;
        }
        used[j] = false;
      }
    }
    return false;
  };

  // Can't match more typed tokens than available target tokens without repeating
  if (typedTokens.length > targetTokens.length) {
    return false;
  }

  return assign(0, 0);
}

export function matchStayGuests(
  typedName: string,
  guestsOrderedLeadFirst: GuestRecord[]
): { matched: boolean; matchedGuestId: string | null } {
  for (const guest of guestsOrderedLeadFirst) {
    if (fuzzyMatchGuestName(typedName, guest.full_name)) {
      return { matched: true, matchedGuestId: guest.id };
    }
  }
  return { matched: false, matchedGuestId: null };
}

export function checkMobileLast4(typedLast4: string | undefined, leadGuestMobile: string | undefined): boolean {
  const typedDigits = String(typedLast4 || "").replace(/\D/g, "");
  const mobileDigits = String(leadGuestMobile || "").replace(/\D/g, "");
  if (typedDigits.length !== 4 || mobileDigits.length < 4) return false;
  return mobileDigits.endsWith(typedDigits);
}
