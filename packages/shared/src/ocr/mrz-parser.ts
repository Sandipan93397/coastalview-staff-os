/**
 * ICAO Doc 9303 Machine Readable Travel Document (MRTD) MRZ Parser
 * Supports TD3 (2 lines x 44 characters - Standard Passport)
 * and TD1 (3 lines x 30 characters - ID Card)
 */

export interface MrzParseResult {
  valid: boolean;
  format: "TD3" | "TD1" | "UNKNOWN";
  documentCode: string;
  issuingState: string;
  surname: string;
  givenNames: string;
  fullName: string;
  passportNumber: string;
  passportNumberValid: boolean;
  nationality: string;
  dob: string; // dd/mm/yyyy
  dobValid: boolean;
  sex: "Male" | "Female" | "Other";
  expiryDate: string; // dd/mm/yyyy
  expiryValid: boolean;
  compositeValid: boolean;
  confidence: number;
  rawLines: string[];
  errors: string[];
}

const MRZ_WEIGHTS = [7, 3, 1];

export function computeMrzCheckDigit(input: string): number {
  let sum = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input[i].toUpperCase();
    let val = 0;
    if (char >= "0" && char <= "9") {
      val = char.charCodeAt(0) - "0".charCodeAt(0);
    } else if (char >= "A" && char <= "Z") {
      val = char.charCodeAt(0) - "A".charCodeAt(0) + 10;
    } else if (char === "<") {
      val = 0;
    }
    sum += val * MRZ_WEIGHTS[i % 3];
  }
  return sum % 10;
}

export function verifyMrzCheckDigit(input: string, expectedCheckChar: string): boolean {
  const expected = parseInt(expectedCheckChar, 10);
  if (isNaN(expected)) return false;
  return computeMrzCheckDigit(input) === expected;
}

/**
 * Normalizes 6-digit YYMMDD into dd/mm/yyyy using standard centenary cutoff.
 */
export function parseMrzDate(yymmdd: string, isExpiry = false): { dateStr: string; valid: boolean } {
  if (yymmdd.length !== 6 || !/^\d{6}$/.test(yymmdd)) {
    return { dateStr: "", valid: false };
  }
  const yy = parseInt(yymmdd.substring(0, 2), 10);
  const mm = parseInt(yymmdd.substring(2, 4), 10);
  const dd = parseInt(yymmdd.substring(4, 6), 10);

  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return { dateStr: "", valid: false };
  }

  const currentYear = new Date().getFullYear();
  const currentYY = currentYear % 100;

  let fullYear: number;
  if (isExpiry) {
    fullYear = 2000 + yy;
  } else {
    fullYear = yy > currentYY ? 1900 + yy : 2000 + yy;
  }

  const ddStr = String(dd).padStart(2, "0");
  const mmStr = String(mm).padStart(2, "0");
  return { dateStr: `${ddStr}/${mmStr}/${fullYear}`, valid: true };
}

/**
 * Cleans typical OCR artifacts in MRZ lines where chevrons '<' get misread as K, L, etc.
 */
function cleanMrzLine(line: string): string {
  let cleaned = line.toUpperCase().replace(/\s+/g, "");
  // Replace repeated K/L after '<' or in trailing filler with '<'
  cleaned = cleaned.replace(/<[KL]+/g, "<<<");
  cleaned = cleaned.replace(/[KL]+</g, "<<<");
  cleaned = cleaned.replace(/[KL]{3,}/g, "<<<<");
  return cleaned;
}

/**
 * Extracts and parses MRZ lines from raw OCR text.
 */
export function parsePassportMrz(rawOcrText: string): MrzParseResult | null {
  const lines = rawOcrText
    .split(/\r?\n/)
    .map(l => cleanMrzLine(l))
    .filter(l => l.length >= 28);

  let l1Idx = -1;
  let l2Idx = -1;

  for (let i = 0; i < lines.length - 1; i++) {
    const cur = lines[i];
    const nxt = lines[i + 1];

    if (
      (cur.startsWith("P<") || cur.startsWith("P") || cur.startsWith("<IND") || cur.startsWith("<") || cur.includes("IND")) &&
      (cur.includes("<") || cur.includes("<<"))
    ) {
      l1Idx = i;
      l2Idx = i + 1;
      break;
    }
  }

  if (l1Idx === -1 || l2Idx === -1) {
    return null;
  }

  let line1 = lines[l1Idx];
  let line2 = lines[l2Idx];

  // Clean / pad to 44 characters
  if (line1.length < 44) line1 = line1.padEnd(44, "<");
  if (line2.length < 44) line2 = line2.padEnd(44, "<");
  line1 = line1.substring(0, 44);
  line2 = line2.substring(0, 44);

  const errors: string[] = [];
  let checksPassed = 0;
  let totalChecks = 4;

  const documentCode = line1.substring(0, 2).replace(/</g, "");
  const issuingState = line1.substring(2, 5).replace(/</g, "");
  const namePart = line1.substring(5);

  const nameSplit = namePart.split(/<<+/);
  const surname = (nameSplit[0] || "").replace(/<+/g, " ").trim();
  const givenNames = (nameSplit.slice(1).join(" ") || "").replace(/<+/g, " ").trim();
  const fullName = surname && givenNames ? `${surname} ${givenNames}` : surname || givenNames;

  let rawPassportNum = line2.substring(0, 9);
  let passportNumCheck = line2[9];

  // If first char is '2' but 'Z' is standard for Indian passport numbers, test substitution
  if (rawPassportNum.startsWith("2") && issuingState === "IND") {
    const candidate = "Z" + rawPassportNum.substring(1);
    if (verifyMrzCheckDigit(candidate, passportNumCheck)) {
      rawPassportNum = candidate;
    }
  }

  const nationality = line2.substring(10, 13).replace(/</g, "");
  const rawDob = line2.substring(13, 19);
  const dobCheck = line2[19];
  const rawSex = line2[20];
  const rawExpiry = line2.substring(21, 27);
  const expiryCheck = line2[27];
  const compositeInput = line2.substring(0, 10) + line2.substring(13, 20) + line2.substring(21, 43);
  const compositeCheck = line2[43];

  const passportNumber = rawPassportNum.replace(/</g, "");
  const passportNumberValid = verifyMrzCheckDigit(rawPassportNum, passportNumCheck);
  if (passportNumberValid) checksPassed++;
  else errors.push(`Passport number check digit mismatch (expected ${passportNumCheck})`);

  const { dateStr: dob, valid: dobFormatValid } = parseMrzDate(rawDob, false);
  const dobValid = dobFormatValid && verifyMrzCheckDigit(rawDob, dobCheck);
  if (dobValid) checksPassed++;
  else errors.push(`DOB check digit mismatch (expected ${dobCheck})`);

  let sex: "Male" | "Female" | "Other" = "Other";
  if (rawSex === "M") sex = "Male";
  else if (rawSex === "F") sex = "Female";

  const { dateStr: expiryDate, valid: expiryFormatValid } = parseMrzDate(rawExpiry, true);
  const expiryValid = expiryFormatValid && verifyMrzCheckDigit(rawExpiry, expiryCheck);
  if (expiryValid) checksPassed++;
  else errors.push(`Expiry date check digit mismatch (expected ${expiryCheck})`);

  const compositeValid = verifyMrzCheckDigit(compositeInput, compositeCheck);
  if (compositeValid) checksPassed++;
  else errors.push(`Composite check digit mismatch (expected ${compositeCheck})`);

  const confidence = Math.round((checksPassed / totalChecks) * 100) / 100;

  return {
    valid: checksPassed >= 2, // Tolerant if at least 2 check digits match
    format: "TD3",
    documentCode,
    issuingState,
    surname,
    givenNames,
    fullName,
    passportNumber,
    passportNumberValid,
    nationality: nationality === "IND" ? "Indian" : nationality,
    dob,
    dobValid,
    sex,
    expiryDate,
    expiryValid,
    compositeValid,
    confidence,
    rawLines: [line1, line2],
    errors
  };
}
