import type { OnlineBookingSource } from "@coastal-view/shared";

export interface ParsedOtaBooking {
  source: OnlineBookingSource;
  externalReference: string;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  checkInDate: string;
  checkOutDate: string;
  roomTypeId: string;
  roomTypeName: string;
  adults: number;
  children: number;
  roomsCount: number;
  amountRupees: number;
  notes: string;
}

const MONTHS: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12"
};

function normalizeDateToken(raw: string): string | null {
  const s = raw.trim();
  // YYYY-MM-DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  // DD MMM YYYY or DD MMM, YYYY
  m = s.match(/^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon) return `${m[3]}-${mon}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

function extractDatesFromText(text: string): { checkInDate: string; checkOutDate: string } {
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const checkInMatch = text.match(
    /(?:check[\s-]?in(?:\s*date)?|arrival)\s*[:\-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}\s+[A-Za-z]+,?\s+\d{4})/i
  );
  const checkOutMatch = text.match(
    /(?:check[\s-]?out(?:\s*date)?|departure)\s*[:\-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}\s+[A-Za-z]+,?\s+\d{4})/i
  );

  let checkInDate = checkInMatch ? normalizeDateToken(checkInMatch[1]) : null;
  let checkOutDate = checkOutMatch ? normalizeDateToken(checkOutMatch[1]) : null;

  if (!checkInDate || !checkOutDate) {
    const genericMatches =
      text.match(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4})\b/g) ||
      [];
    const normalized = genericMatches.map(normalizeDateToken).filter((d): d is string => Boolean(d));
    if (!checkInDate && normalized[0]) checkInDate = normalized[0];
    if (!checkOutDate && normalized[1]) checkOutDate = normalized[1];
  }

  return {
    checkInDate: checkInDate || today,
    checkOutDate: checkOutDate || tomorrow
  };
}

export function parseOtaBookingText(
  rawText: string,
  roomTypes: Array<{ id: string; name: string }>
): ParsedOtaBooking {
  const text = String(rawText || "");

  // 1. Detect OTA Source
  let source: OnlineBookingSource = "goibibo";
  if (/makemytrip|\bmmt\b|\bnh[a-z0-9]{6,}/i.test(text) && !/goibibo/i.test(text)) {
    source = "makemytrip";
  } else if (/goibibo|\bgoi\b|\bgh[a-z0-9]{6,}/i.test(text)) {
    source = "goibibo";
  } else if (/booking\.com|agoda|yatra|cleartrip|easemytrip|expedia/i.test(text)) {
    source = "ota";
  }

  // 2. Booking Reference / PNR
  const refMatch =
    text.match(/(?:booking\s*(?:id|ref(?:erence)?|no\.?|#)|pnr|confirmation\s*(?:id|no\.?))\s*[:\-#]*\s*([A-Z0-9-]{6,24})/i) ||
    text.match(/\b((?:NH|GH|GOI|MMT)[A-Z0-9]{6,20})\b/i);
  const externalReference = refMatch ? refMatch[1].trim().toUpperCase() : `GOI-${Date.now().toString().slice(-6)}`;

  // 3. Guest Name
  const nameMatch = text.match(
    /(?:primary\s*guest|guest\s*name|customer\s*name|booked\s*by|name)\s*[:\-]\s*([A-Za-z][A-Za-z .]{1,50})/i
  );
  const guestName = nameMatch ? nameMatch[1].trim().replace(/\s+/g, " ") : "";

  // 4. Phone & Email
  const phoneMatch = text.match(/(?:\+?91[\s-]?)?([6-9]\d{9})\b/);
  const guestPhone = phoneMatch ? phoneMatch[1] : "";

  const emailMatch = text.match(/\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/i);
  const guestEmail = emailMatch ? emailMatch[1].trim() : "";

  // 5. Dates
  const { checkInDate, checkOutDate } = extractDatesFromText(text);

  // 6. Room Type Match
  const lower = text.toLowerCase();
  const matchedRt =
    roomTypes.find(rt => lower.includes(rt.name.toLowerCase())) ||
    roomTypes.find(rt => lower.includes(rt.name.toLowerCase().replace(/\s*room\s*/i, "").trim())) ||
    roomTypes[0];

  // 7. Guests & Rooms Count
  const adultsMatch = text.match(/(\d+)\s*(?:adult|adults|pax|guest)/i) || text.match(/adults?\s*[:\-]\s*(\d+)/i);
  const childrenMatch = text.match(/(\d+)\s*(?:child|children|kid|kids)/i) || text.match(/children?\s*[:\-]\s*(\d+)/i);
  const roomsMatch = text.match(/(\d+)\s*rooms?\b/i) || text.match(/rooms?\s*[:\-]\s*(\d+)/i);

  const adults = Math.max(1, Number(adultsMatch?.[1] || 2));
  const children = Math.max(0, Number(childrenMatch?.[1] || 0));
  const roomsCount = Math.max(1, Number(roomsMatch?.[1] || 1));

  // 8. Total / Net Amount
  const amtMatch =
    text.match(/(?:total\s*(?:amount|tariff|price|payable)|net\s*payable|amount|tariff|paid)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i) ||
    text.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const amountRupees = amtMatch ? Math.round(Number(amtMatch[1].replace(/,/g, "")) || 0) : 0;

  return {
    source,
    externalReference,
    guestName,
    guestPhone,
    guestEmail,
    checkInDate,
    checkOutDate,
    roomTypeId: matchedRt?.id || "rt_sea_view",
    roomTypeName: matchedRt?.name || "Sea View Room",
    adults,
    children,
    roomsCount,
    amountRupees,
    notes: `Imported from ${source.toUpperCase()} (${externalReference})`
  };
}
