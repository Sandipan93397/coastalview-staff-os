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

export interface NameMatchSettings {
  similarityThreshold?: number;
  maxEditDistanceShort?: number;
  maxEditDistanceLong?: number;
}

const DEVA_VOWELS: Record<string, string> = {
  "\u0905": "a", "\u0906": "a", "\u0907": "i", "\u0908": "i", "\u0909": "u", "\u090a": "u",
  "\u090b": "ri", "\u090f": "e", "\u0910": "ai", "\u0913": "o", "\u0914": "au"
};
const DEVA_MATRAS: Record<string, string> = {
  "\u093e": "a", "\u093f": "i", "\u0940": "i", "\u0941": "u", "\u0942": "u",
  "\u0943": "ri", "\u0947": "e", "\u0948": "ai", "\u094b": "o", "\u094c": "au",
  "\u0902": "n", "\u0901": "n", "\u0903": "h"
};
const DEVA_CONSONANTS: Record<string, string> = {
  "\u0915": "k", "\u0916": "kh", "\u0917": "g", "\u0918": "gh", "\u0919": "ng",
  "\u091a": "ch", "\u091b": "chh", "\u091c": "j", "\u091d": "jh", "\u091e": "ny",
  "\u091f": "t", "\u0920": "th", "\u0921": "d", "\u0922": "dh", "\u0923": "n",
  "\u0924": "t", "\u0925": "th", "\u0926": "d", "\u0927": "dh", "\u0928": "n",
  "\u092a": "p", "\u092b": "ph", "\u092c": "b", "\u092d": "bh", "\u092e": "m",
  "\u092f": "y", "\u0930": "r", "\u0932": "l", "\u0935": "v",
  "\u0936": "sh", "\u0937": "sh", "\u0938": "s", "\u0939": "h",
  "\u0958": "q", "\u0959": "kh", "\u095a": "gh", "\u095b": "z", "\u095c": "d", "\u095d": "dh", "\u095e": "f"
};

const BENG_VOWELS: Record<string, string> = {
  "\u0985": "a", "\u0986": "a", "\u0987": "i", "\u0988": "i", "\u0989": "u", "\u098a": "u",
  "\u098b": "ri", "\u098f": "e", "\u0990": "ai", "\u0993": "o", "\u0994": "au"
};
const BENG_MATRAS: Record<string, string> = {
  "\u09be": "a", "\u09bf": "i", "\u09c0": "i", "\u09c1": "u", "\u09c2": "u",
  "\u09c3": "ri", "\u09c7": "e", "\u09c8": "ai", "\u09cb": "o", "\u09cc": "au",
  "\u0982": "ng", "\u0981": "n", "\u0983": "h"
};
const BENG_CONSONANTS: Record<string, string> = {
  "\u0995": "k", "\u0996": "kh", "\u0997": "g", "\u0998": "gh", "\u0999": "ng",
  "\u099a": "ch", "\u099b": "chh", "\u099c": "j", "\u099d": "jh", "\u099e": "ny",
  "\u099f": "t", "\u09a0": "th", "\u09a1": "d", "\u09a2": "dh", "\u09a3": "n",
  "\u09a4": "t", "\u09a5": "th", "\u09a6": "d", "\u09a7": "dh", "\u09a8": "n",
  "\u09aa": "p", "\u09ab": "ph", "\u09ac": "b", "\u09ad": "bh", "\u09ae": "m",
  "\u09af": "y", "\u09b0": "r", "\u09b2": "l",
  "\u09b6": "sh", "\u09b7": "sh", "\u09b8": "s", "\u09b9": "h",
  "\u09dc": "r", "\u09dd": "rh", "\u09df": "y", "\u09ce": "t"
};

function transliterateWord(
  word: string,
  vowels: Record<string, string>,
  matras: Record<string, string>,
  consonants: Record<string, string>,
  virama: string
): string {
  let out = "";
  const chars = Array.from(word);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (vowels[ch]) {
      out += vowels[ch];
    } else if (matras[ch]) {
      out += matras[ch];
    } else if (ch === virama) {
      // suppresses inherent vowel
    } else if (consonants[ch]) {
      out += consonants[ch];
      const hasExplicitVowelOrVirama = Boolean(next && (matras[next] || next === virama));
      const isWordFinal = i === chars.length - 1;
      if (!hasExplicitVowelOrVirama && !isWordFinal) {
        out += "a";
      }
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Transliterates Devanagari (Hindi) and Bengali script words into Latin phonetic approximations.
 */
export function transliterateIndicToLatin(input: string): string {
  return String(input || "")
    .split(/(\s+)/)
    .map(part => {
      if (/[\u0900-\u097F]/.test(part)) {
        return transliterateWord(part, DEVA_VOWELS, DEVA_MATRAS, DEVA_CONSONANTS, "\u094d");
      }
      if (/[\u0980-\u09FF]/.test(part)) {
        return transliterateWord(part, BENG_VOWELS, BENG_MATRAS, BENG_CONSONANTS, "\u09cd");
      }
      return part;
    })
    .join("");
}

/**
 * Normalises a guest-entered room number:
 * trims whitespace, strips leading "room" / "rm" / "no" / "#", collapses spaces, uppercases.
 */
export function normalizeRoomNumber(roomNumber: string | number): string {
  return String(roomNumber ?? "")
    .trim()
    .replace(/^(?:room|rm)\s*(?:no\.?|#)?\s*/i, "")
    .replace(/^#\s*/, "")
    .replace(/\s+/g, "")
    .toUpperCase();
}

export function tokenizeName(rawName: string): string[] {
  const transliterated = transliterateIndicToLatin(String(rawName || ""));
  const cleaned = transliterated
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

export function tokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if ((a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b))) return 0.9;
  const dist = levenshtein(a, b);
  const maxLen = Math.max(a.length, b.length);
  return Math.max(0, Math.round((1 - dist / maxLen) * 100) / 100);
}

function phoneticKey(token: string): string {
  return token
    .replace(/ph/g, "f")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ai|ae|ay/g, "e")
    .replace(/(.)\1+/g, "$1");
}

function tokensMatch(typed: string, target: string, settings?: NameMatchSettings): boolean {
  if (typed === target) return true;

  // Phonetic equivalence for common Indian surname/name spelling variants (e.g. "Sain" <-> "Sen")
  if (typed.length >= 3 && target.length >= 3 && phoneticKey(typed) === phoneticKey(target)) {
    return true;
  }

  // Initial tolerance (e.g. "R" matches "Rahul")
  if (typed.length === 1 && target.startsWith(typed)) return true;
  if (target.length === 1 && typed.startsWith(target)) return true;

  // Small typo tolerance via bounded Levenshtein distance + similarity threshold
  if (typed.length >= 3 && target.length >= 3) {
    const minLen = Math.min(typed.length, target.length);
    const shortMax = settings?.maxEditDistanceShort ?? 1;
    const longMax = settings?.maxEditDistanceLong ?? 2;
    const maxDist = minLen >= 6 ? longMax : shortMax;
    const minSim = settings?.similarityThreshold ?? 0.65;
    if (Math.abs(typed.length - target.length) <= maxDist) {
      return levenshtein(typed, target) <= maxDist && tokenSimilarity(typed, target) >= minSim;
    }
  }

  return false;
}

/**
 * Fuzzy-matches a guest-entered name against an in-house guest full name:
 * - case-insensitive
 * - strips common titles (Mr, Mrs, Dr, Shri, Smt, etc.)
 * - transliterates Hindi (Devanagari) and Bengali scripts to Latin
 * - supports any word order & initials ("R Sen", "Sen Rahul")
 * - tolerant of small typos
 */
export function fuzzyMatchGuestName(
  typedName: string,
  guestFullName: string,
  settings?: NameMatchSettings
): boolean {
  const typedTokens = tokenizeName(typedName);
  const targetTokens = tokenizeName(guestFullName);

  if (typedTokens.length === 0 || targetTokens.length === 0) return false;

  if (typedTokens.length === 1) {
    const t = typedTokens[0];
    if (t.length < 2) return false;
    return targetTokens.some(target => tokensMatch(t, target, settings));
  }

  if (typedTokens.length > targetTokens.length) {
    return false;
  }

  const used = new Array<boolean>(targetTokens.length).fill(false);

  const assign = (idx: number, nonInitialMatched: number): boolean => {
    if (idx === typedTokens.length) {
      return nonInitialMatched >= 1 || typedTokens.length === targetTokens.length;
    }

    const typed = typedTokens[idx];
    for (let j = 0; j < targetTokens.length; j++) {
      if (used[j]) continue;
      if (tokensMatch(typed, targetTokens[j], settings)) {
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

  return assign(0, 0);
}

/**
 * Detailed stay guest matching evaluation (used by /dev/verify-lab diagnostics).
 */
export function evaluateStayGuests(
  typedName: string,
  guestsOrderedLeadFirst: GuestRecord[],
  settings?: NameMatchSettings
): { matched: boolean; matchedGuestId: string | null; isSingleToken: boolean; matchedCount: number } {
  const typedTokens = tokenizeName(typedName);
  const isSingleToken = typedTokens.length === 1;
  const matchingGuests = guestsOrderedLeadFirst.filter(g =>
    fuzzyMatchGuestName(typedName, g.full_name, settings)
  );

  if (isSingleToken) {
    // Single word accepted ONLY if it uniquely identifies one guest in the stay
    if (matchingGuests.length === 1) {
      return {
        matched: true,
        matchedGuestId: matchingGuests[0].id,
        isSingleToken: true,
        matchedCount: 1
      };
    }
    return {
      matched: false,
      matchedGuestId: null,
      isSingleToken: true,
      matchedCount: matchingGuests.length
    };
  }

  return {
    matched: matchingGuests.length > 0,
    matchedGuestId: matchingGuests[0]?.id ?? null,
    isSingleToken: false,
    matchedCount: matchingGuests.length
  };
}

/**
 * Matches typed name against EVERY guest of the active stay.
 * Single-word names (first name only) are accepted ONLY if unique within the stay.
 */
export function matchStayGuests(
  typedName: string,
  guestsOrderedLeadFirst: GuestRecord[],
  settings?: NameMatchSettings
): { matched: boolean; matchedGuestId: string | null } {
  const res = evaluateStayGuests(typedName, guestsOrderedLeadFirst, settings);
  return { matched: res.matched, matchedGuestId: res.matchedGuestId };
}

export function checkMobileLast4(typedLast4: string | undefined, guestMobile: string | undefined): boolean {
  const typedDigits = String(typedLast4 || "").replace(/\D/g, "");
  const mobileDigits = String(guestMobile || "").replace(/\D/g, "");
  if (typedDigits.length !== 4 || mobileDigits.length < 4) return false;
  return mobileDigits.endsWith(typedDigits);
}
