/**
 * Specialized ID Document Parsers & Validators
 * Supports Indian Driving Licence, Voter ID (EPIC), PAN Card, and Aadhaar Detection Gate
 * Multilingual labels in English, Hindi, and Bengali
 */

import { OcrDocumentType, ParsedIdDocument, ParsedField } from "./types.js";
import { parsePassportMrz } from "./mrz-parser.js";

// Common Indian State Codes for Driving Licence
export const DL_STATE_CODES = [
  "AN", "AP", "AR", "AS", "BR", "CH", "CG", "DD", "DL", "DN",
  "GA", "GJ", "HP", "HR", "JH", "JK", "KA", "KL", "LA", "LD",
  "MH", "ML", "MN", "MP", "MZ", "NL", "OD", "PB", "PY", "RJ",
  "SK", "TN", "TR", "TS", "UK", "UP", "WB"
];

/**
 * Normalizes any recognized date string to canonical dd/mm/yyyy.
 * Validates real calendar date and checks that it is not in the future.
 */
export function normalizeDate(rawStr: string): { normalized: string; valid: boolean; error?: string } {
  if (!rawStr) return { normalized: "", valid: false, error: "Empty date string" };

  const cleaned = rawStr.trim().replace(/[.]/g, "/").replace(/[-]/g, "/");

  const dmyMatch = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const ymdMatch = cleaned.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);

  let d = 0, m = 0, y = 0;
  if (dmyMatch) {
    d = parseInt(dmyMatch[1], 10);
    m = parseInt(dmyMatch[2], 10);
    y = parseInt(dmyMatch[3], 10);
  } else if (ymdMatch) {
    y = parseInt(ymdMatch[1], 10);
    m = parseInt(ymdMatch[2], 10);
    d = parseInt(ymdMatch[3], 10);
  } else {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const monthWordsMatch = cleaned.match(/(\d{1,2})\s+([a-zA-Z]{3,9})\s+(\d{4})/);
    if (monthWordsMatch) {
      d = parseInt(monthWordsMatch[1], 10);
      const mStr = monthWordsMatch[2].substring(0, 3).toLowerCase();
      const mIdx = months.indexOf(mStr);
      if (mIdx !== -1) {
        m = mIdx + 1;
        y = parseInt(monthWordsMatch[3], 10);
      }
    }
  }

  if (d === 0 || m === 0 || y === 0) {
    return { normalized: "", valid: false, error: "Unrecognized date format" };
  }

  if (m < 1 || m > 12) return { normalized: "", valid: false, error: "Invalid month" };
  if (d < 1 || d > 31) return { normalized: "", valid: false, error: "Invalid day" };

  const daysInMonth = new Date(y, m, 0).getDate();
  if (d > daysInMonth) return { normalized: "", valid: false, error: `Month ${m} only has ${daysInMonth} days` };

  const parsedDate = new Date(Date.UTC(y, m - 1, d));
  const now = new Date();
  if (parsedDate.getTime() > now.getTime()) {
    return { normalized: "", valid: false, error: "Date cannot be in the future" };
  }

  const ddStr = String(d).padStart(2, "0");
  const mmStr = String(m).padStart(2, "0");
  return { normalized: `${ddStr}/${mmStr}/${y}`, valid: true };
}

/**
 * Calculates exact age on checkInDate (defaults to today in IST).
 */
export function calculateAgeInIst(dobNormalized: string, checkInDateStr?: string): number {
  if (!dobNormalized) return 0;
  const parts = dobNormalized.split("/");
  if (parts.length !== 3) return 0;

  const birthDay = parseInt(parts[0], 10);
  const birthMonth = parseInt(parts[1], 10);
  const birthYear = parseInt(parts[2], 10);

  let targetDate: Date;
  if (checkInDateStr) {
    const ymd = checkInDateStr.split("-");
    if (ymd.length === 3) {
      targetDate = new Date(Date.UTC(parseInt(ymd[0], 10), parseInt(ymd[1], 10) - 1, parseInt(ymd[2], 10)));
    } else {
      targetDate = new Date();
    }
  } else {
    const nowUtc = new Date().getTime();
    targetDate = new Date(nowUtc + 5.5 * 60 * 60 * 1000);
  }

  const targetYear = targetDate.getUTCFullYear();
  const targetMonth = targetDate.getUTCMonth() + 1;
  const targetDay = targetDate.getUTCDate();

  let age = targetYear - birthYear;
  if (targetMonth < birthMonth || (targetMonth === birthMonth && targetDay < birthDay)) {
    age--;
  }
  return Math.max(0, age);
}

/**
 * Checks if document text contains Aadhaar indicators.
 */
export function detectAadhaar(text: string): boolean {
  const normalized = text.toLowerCase();
  
  if (
    normalized.includes("aadhaar") ||
    normalized.includes("aadhar") ||
    normalized.includes("uidai") ||
    normalized.includes("unique identification authority") ||
    text.includes("आधार") ||
    text.includes("ইউনিক") ||
    text.includes("আধার")
  ) {
    return true;
  }

  if (/\b[2-9]\d{3}\s\d{4}\s\d{4}\b/.test(text)) {
    return true;
  }

  return false;
}

/**
 * Detects document type from OCR text keywords.
 */
export function detectDocumentType(text: string): OcrDocumentType {
  if (detectAadhaar(text)) {
    return "aadhaar_blocked";
  }

  const upper = text.toUpperCase();

  // Passport detection
  if (
    upper.includes("PASSPORT") ||
    upper.includes("REPUBLIC OF INDIA") ||
    upper.includes("P<IND") ||
    upper.includes("<<<") ||
    /P<[A-Z]{3}/.test(upper)
  ) {
    return "passport";
  }

  // Driving Licence detection
  if (
    upper.includes("DRIVING LICENCE") ||
    upper.includes("DRIVING LICENSE") ||
    upper.includes("UNION OF INDIA DRIVING") ||
    upper.includes("MOTOR VEHICLES") ||
    upper.includes("FORM 7") ||
    upper.includes("TRANSPORT DEPARTMENT") ||
    text.includes("लाइसेंस") ||
    text.includes("লাইসেন্স") ||
    /\bDL[- ]?[A-Z]{2}[- ]?\d{2}/i.test(upper)
  ) {
    return "driving_licence";
  }

  // Voter ID (EPIC) detection
  if (
    upper.includes("ELECTION COMMISSION OF INDIA") ||
    upper.includes("ELECTOR PHOTO IDENTITY CARD") ||
    upper.includes("EPIC NO") ||
    upper.includes("IDENTITY CARD") ||
    text.includes("निर्वाचन आयोग") ||
    text.includes("নির্বাচন কমিশন") ||
    /\b[A-Z]{3}[0-9]{7}\b/.test(upper)
  ) {
    return "voter_id";
  }

  // PAN Card detection
  if (
    upper.includes("INCOME TAX DEPARTMENT") ||
    upper.includes("PERMANENT ACCOUNT NUMBER") ||
    upper.includes("GOVT. OF INDIA") ||
    text.includes("आयकर विभाग") ||
    /\b[A-Z]{5}[0-9]{4}[A-Z]\b/.test(upper)
  ) {
    return "pan";
  }

  return "unknown";
}

/**
 * Indian Driving Licence parser
 */
export function parseDrivingLicence(text: string): Partial<ParsedIdDocument> {
  const result: Partial<ParsedIdDocument> = {
    documentType: "driving_licence",
    documentTypeLabel: "Driving Licence"
  };

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // 1. DL Number Regex
  const dlNumRegex = /\b([A-Z]{2}[- ]?[0-9]{2}[- ]?[0-9]{4}[- ]?[0-9]{7}|[A-Z]{2}[- ]?[0-9]{2}[- ]?[0-9]{11}|DL[- ][A-Z0-9]{10,16})\b/i;
  const dlMatch = text.match(dlNumRegex);
  if (dlMatch) {
    const rawId = dlMatch[1].replace(/[- ]/g, "").toUpperCase();
    result.idNumber = {
      value: rawId,
      confidence: 0.94,
      source: "from ID",
      isLowConfidence: false,
      rawText: dlMatch[0]
    };
    result.idNumberMasked = rawId.slice(-4).padStart(rawId.length, "•");
  }

  // 2. Name extraction
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/(?:Name|Holder'?s\s*Name|नाम|নাম)/i.test(line)) {
      const nameMatch = line.match(/(?:Name|Holder'?s\s*Name|नाम|নাম)[\s:/]+([A-Za-z\s.]{3,35})/i);
      if (nameMatch && nameMatch[1].trim().length >= 3) {
        result.name = {
          value: nameMatch[1].trim(),
          confidence: 0.92,
          source: "from ID",
          isLowConfidence: false
        };
        break;
      }
      if (i + 1 < lines.length) {
        let nextClean = lines[i + 1].replace(/^(?:FRIIS\)?|ATH|PHOTO|SIGNATURE|HOLDER)\s*/i, "").replace(/^[^A-Za-z]+/, "").trim();
        if (/^[A-Za-z\s.]{3,35}$/.test(nextClean)) {
          result.name = {
            value: nextClean,
            confidence: 0.94,
            source: "from ID",
            isLowConfidence: false
          };
          break;
        }
      }
    }
  }

  // 3. DOB extraction
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/(?:DOB|Date of Birth|जन्म तिथि|जन्मতারিখ)/i.test(line)) {
      const candidateStr = `${line} ${lines[i + 1] || ""}`;
      const dobMatch = candidateStr.match(/([0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{4})/);
      if (dobMatch) {
        const { normalized, valid } = normalizeDate(dobMatch[1]);
        if (valid) {
          result.dob = {
            value: normalized,
            confidence: 0.95,
            source: "from ID",
            isLowConfidence: false
          };
          result.age = {
            value: calculateAgeInIst(normalized),
            confidence: 0.95,
            source: "from ID",
            isLowConfidence: false
          };
          break;
        }
      }
    }
  }

  result.nationality = {
    value: "Indian",
    confidence: 0.98,
    source: "from ID",
    isLowConfidence: false
  };

  return result;
}

/**
 * Indian Voter ID (EPIC) parser
 */
export function parseVoterId(text: string): Partial<ParsedIdDocument> {
  const result: Partial<ParsedIdDocument> = {
    documentType: "voter_id",
    documentTypeLabel: "Voter ID (EPIC)"
  };

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // 1. EPIC Number: 3 capital letters + 7 digits
  const epicRegex = /\b([A-Z]{3}[0-9]{7})\b/;
  const epicMatch = text.match(epicRegex);
  if (epicMatch) {
    const epic = epicMatch[1].toUpperCase();
    result.idNumber = {
      value: epic,
      confidence: 0.96,
      source: "from ID",
      isLowConfidence: false,
      rawText: epic
    };
    result.idNumberMasked = epic.slice(-4).padStart(epic.length, "•");
  }

  // 2. Name extraction
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/(?:Elector'?s\s*Name|Name|नाम|নাম)/i.test(line)) {
      const nameMatch = line.match(/(?:Elector'?s\s*Name|Name|नाम|নাম)[\s:/]+([A-Za-z\s.]{3,35})/i);
      if (nameMatch && nameMatch[1].trim().length >= 3) {
        result.name = {
          value: nameMatch[1].trim(),
          confidence: 0.91,
          source: "from ID",
          isLowConfidence: false
        };
        break;
      }
      if (i + 1 < lines.length) {
        let nextClean = lines[i + 1].replace(/^(?:PHOTO|fRafas|FRAIS|SIGNATURE)\s*/i, "").replace(/^[^A-Za-z]+/, "").trim();
        if (/^[A-Za-z\s.]{3,35}$/.test(nextClean)) {
          result.name = {
            value: nextClean,
            confidence: 0.93,
            source: "from ID",
            isLowConfidence: false
          };
          break;
        }
      }
    }
  }

  // 3. DOB or Age extraction
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/(?:DOB|Date of Birth|जन्म तिथि|जन्मতারিখ)/i.test(line)) {
      const candidateStr = `${line} ${lines[i + 1] || ""}`;
      const dobMatch = candidateStr.match(/([0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{4})/);
      if (dobMatch) {
        const { normalized, valid } = normalizeDate(dobMatch[1]);
        if (valid) {
          result.dob = {
            value: normalized,
            confidence: 0.93,
            source: "from ID",
            isLowConfidence: false
          };
          result.age = {
            value: calculateAgeInIst(normalized),
            confidence: 0.93,
            source: "from ID",
            isLowConfidence: false
          };
          break;
        }
      }
    }
  }

  result.nationality = {
    value: "Indian",
    confidence: 0.98,
    source: "from ID",
    isLowConfidence: false
  };

  return result;
}

/**
 * Indian PAN Card parser
 */
export function parsePanCard(text: string): Partial<ParsedIdDocument> {
  const result: Partial<ParsedIdDocument> = {
    documentType: "pan",
    documentTypeLabel: "PAN Card"
  };

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // 1. PAN Number regex
  const panRegex = /\b([A-Z]{5}[0-9]{4}[A-Z])\b/;
  const panMatch = text.match(panRegex);
  if (panMatch) {
    const pan = panMatch[1].toUpperCase();
    result.idNumber = {
      value: pan,
      confidence: 0.98,
      source: "from ID",
      isLowConfidence: false,
      rawText: pan
    };
    result.idNumberMasked = pan.slice(-4).padStart(pan.length, "•");
  }

  // 2. DOB in PAN: typically DD/MM/YYYY
  const dobRegex = /\b([0-9]{2}[/-][0-9]{2}[/-][0-9]{4})\b/;
  const dobMatch = text.match(dobRegex);
  if (dobMatch) {
    const { normalized, valid } = normalizeDate(dobMatch[1]);
    if (valid) {
      result.dob = {
        value: normalized,
        confidence: 0.96,
        source: "from ID",
        isLowConfidence: false
      };
      result.age = {
        value: calculateAgeInIst(normalized),
        confidence: 0.96,
        source: "from ID",
        isLowConfidence: false
      };
    }
  }

  // 3. Name on PAN
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/(?:Name|नाम)/i.test(line)) {
      const nameMatch = line.match(/(?:Name|नाम)[\s:/]+([A-Za-z\s.]{3,35})/i);
      if (nameMatch && nameMatch[1].trim().length >= 3) {
        result.name = {
          value: nameMatch[1].trim(),
          confidence: 0.90,
          source: "from ID",
          isLowConfidence: false
        };
        break;
      }
      if (i + 1 < lines.length) {
        let nextClean = lines[i + 1].replace(/^(?:PHOTO|REIL|SIGNATURE)\s*/i, "").replace(/^[^A-Za-z]+/, "").trim();
        if (/^[A-Za-z\s.]{3,35}$/.test(nextClean)) {
          result.name = {
            value: nextClean,
            confidence: 0.92,
            source: "from ID",
            isLowConfidence: false
          };
          break;
        }
      }
    }
  }

  result.nationality = {
    value: "Indian",
    confidence: 0.98,
    source: "from ID",
    isLowConfidence: false
  };

  return result;
}

/**
 * Passport Visual Inspection Zone Parser (Fallback when MRZ is missing or unclear)
 */
export function parsePassportVisualZone(text: string): Partial<ParsedIdDocument> {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const result: Partial<ParsedIdDocument> = {
    documentType: "passport",
    documentTypeLabel: "Passport"
  };

  // Passport Number in Visual Zone
  for (let i = 0; i < lines.length; i++) {
    if (/Passport\s*No/i.test(lines[i])) {
      const candidate = `${lines[i]} ${lines[i + 1] || ""}`;
      const numMatch = candidate.match(/\b([A-Z][0-9]{7,8}|[0-9]{8,9}|2[0-9]{8})\b/i);
      if (numMatch) {
        let pNum = numMatch[1].toUpperCase();
        if (pNum.startsWith("2")) pNum = "Z" + pNum.substring(1);
        result.passportNumber = {
          value: pNum,
          confidence: 0.92,
          source: "from ID",
          isLowConfidence: false
        };
        result.idNumber = result.passportNumber;
        result.idNumberMasked = pNum.slice(-4).padStart(pNum.length, "•");
        break;
      }
    }
  }

  // Name extraction from Given Name & Surname
  let given = "";
  let surname = "";
  for (let i = 0; i < lines.length; i++) {
    if (/Given\s*Name/i.test(lines[i])) {
      const nextClean = (lines[i + 1] || "").replace(/\[GUEST PHOTO\]/i, "").replace(/^[^A-Za-z]+/, "").trim();
      if (/^[A-Za-z\s.]{2,30}$/.test(nextClean)) given = nextClean;
    }
    if (/Surname/i.test(lines[i])) {
      const nextClean = (lines[i + 1] || "").replace(/^[^A-Za-z]+/, "").trim();
      if (/^[A-Za-z\s.]{2,30}$/.test(nextClean)) surname = nextClean;
    }
  }
  if (given || surname) {
    const full = given && surname ? `${given} ${surname}` : given || surname;
    result.name = {
      value: full,
      confidence: 0.93,
      source: "from ID",
      isLowConfidence: false
    };
  }

  // DOB
  for (let i = 0; i < lines.length; i++) {
    if (/Date\s*of\s*Birth|DOB/i.test(lines[i])) {
      const candidate = `${lines[i]} ${lines[i + 1] || ""}`;
      const dobMatch = candidate.match(/([0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{4})/);
      if (dobMatch) {
        const { normalized, valid } = normalizeDate(dobMatch[1]);
        if (valid) {
          result.dob = {
            value: normalized,
            confidence: 0.95,
            source: "from ID",
            isLowConfidence: false
          };
          result.age = {
            value: calculateAgeInIst(normalized),
            confidence: 0.95,
            source: "from ID",
            isLowConfidence: false
          };
          break;
        }
      }
    }
  }

  result.nationality = {
    value: "Indian",
    confidence: 0.95,
    source: "from ID",
    isLowConfidence: false
  };

  return result;
}

/**
 * Master parser orchestrator
 */
export function parseIdDocument(rawOcrText: string): ParsedIdDocument {
  const docType = detectDocumentType(rawOcrText);

  if (docType === "aadhaar_blocked") {
    return {
      documentType: "aadhaar_blocked",
      documentTypeLabel: "Aadhaar Card (Blocked)",
      isAadhaarBlocked: true,
      rejectionReason: "Aadhaar card capture is not accepted under current hotel compliance policy (pending legal advice). Please request a Driving Licence, Voter ID, or Passport from the guest.",
      rawText: rawOcrText,
      overallConfidence: 1.0,
      lowConfidenceFields: []
    };
  }

  let parsed: Partial<ParsedIdDocument> = {
    documentType: docType,
    documentTypeLabel: docType.replace(/_/g, " ").toUpperCase(),
    rawText: rawOcrText,
    lowConfidenceFields: []
  };

  if (docType === "passport") {
    const mrz = parsePassportMrz(rawOcrText);
    if (mrz && mrz.fullName && mrz.passportNumber) {
      parsed.documentTypeLabel = "Passport";
      parsed.name = {
        value: mrz.fullName,
        confidence: mrz.confidence,
        source: "from ID",
        isLowConfidence: mrz.confidence < 0.8
      };
      parsed.dob = {
        value: mrz.dob,
        confidence: mrz.dobValid ? 0.98 : 0.65,
        source: "from ID",
        isLowConfidence: !mrz.dobValid
      };
      parsed.age = {
        value: calculateAgeInIst(mrz.dob),
        confidence: mrz.dobValid ? 0.98 : 0.65,
        source: "from ID",
        isLowConfidence: !mrz.dobValid
      };
      parsed.sex = {
        value: mrz.sex,
        confidence: 0.95,
        source: "from ID",
        isLowConfidence: false
      };
      parsed.nationality = {
        value: mrz.nationality,
        confidence: 0.95,
        source: "from ID",
        isLowConfidence: false
      };
      parsed.passportNumber = {
        value: mrz.passportNumber,
        confidence: mrz.passportNumberValid ? 0.99 : 0.60,
        source: "from ID",
        isLowConfidence: !mrz.passportNumberValid
      };
      parsed.idNumber = parsed.passportNumber;
      parsed.idNumberMasked = mrz.passportNumber.slice(-4).padStart(mrz.passportNumber.length, "•");
      parsed.expiryDate = {
        value: mrz.expiryDate,
        confidence: mrz.expiryValid ? 0.98 : 0.60,
        source: "from ID",
        isLowConfidence: !mrz.expiryValid
      };
      parsed.mrzValid = mrz.valid;
      parsed.mrzLines = mrz.rawLines;
    } else {
      // Visual Zone Fallback
      const visual = parsePassportVisualZone(rawOcrText);
      parsed = { ...parsed, ...visual };
      if (!parsed.documentTypeLabel) parsed.documentTypeLabel = "Passport";
    }
  } else if (docType === "driving_licence") {
    parsed = { ...parsed, ...parseDrivingLicence(rawOcrText) };
  } else if (docType === "voter_id") {
    parsed = { ...parsed, ...parseVoterId(rawOcrText) };
  } else if (docType === "pan") {
    parsed = { ...parsed, ...parsePanCard(rawOcrText) };
  }

  // Determine low-confidence fields
  const lowConf: string[] = [];
  let scoreSum = 0;
  let scoreCount = 0;

  const checkField = (name: string, f?: ParsedField<any>) => {
    if (f && f.value) {
      scoreSum += f.confidence;
      scoreCount++;
      if (f.confidence < 0.8) {
        f.isLowConfidence = true;
        lowConf.push(name);
      }
    } else {
      lowConf.push(name);
    }
  };

  checkField("name", parsed.name);
  checkField("dob", parsed.dob);
  checkField("idNumber", parsed.idNumber);

  const overallConfidence = scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 100) / 100 : 0.2;

  return {
    documentType: parsed.documentType || "unknown",
    documentTypeLabel: parsed.documentTypeLabel || "Unknown Document",
    name: parsed.name,
    dob: parsed.dob,
    age: parsed.age,
    sex: parsed.sex,
    nationality: parsed.nationality,
    idNumber: parsed.idNumber,
    idNumberMasked: parsed.idNumberMasked,
    address: parsed.address,
    expiryDate: parsed.expiryDate,
    fatherOrSpouseName: parsed.fatherOrSpouseName,
    passportNumber: parsed.passportNumber,
    mrzValid: parsed.mrzValid,
    mrzLines: parsed.mrzLines,
    isAadhaarBlocked: false,
    rawText: rawOcrText,
    overallConfidence,
    lowConfidenceFields: lowConf
  };
}
