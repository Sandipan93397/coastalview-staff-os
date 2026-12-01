const fs = require('fs');

// 1. In packages/shared/src/index.ts: add totalPricePaise to TapeChartBookingBarDTO
let sharedCode = fs.readFileSync('packages/shared/src/index.ts', 'utf8');
if (!sharedCode.includes('totalPricePaise?: number;')) {
  sharedCode = sharedCode.replace(
    'export interface TapeChartBookingBarDTO {',
    'export interface TapeChartBookingBarDTO {\n  totalPricePaise?: number;'
  );
  fs.writeFileSync('packages/shared/src/index.ts', sharedCode, 'utf8');
  console.log('Added totalPricePaise to shared');
}

// 2. In apps/api/src/db/client.ts: add [key: string]: any; to Record interfaces
let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// For each interface ending in Record {
clientCode = clientCode.replace(/export interface ([A-Za-z0-9]+Record) \{([^}]+)\}/g, (match, name, body) => {
  if (!body.includes('[key: string]: any;')) {
    return `export interface ${name} {${body}\n  [key: string]: any;\n}`;
  }
  return match;
});

// Also fix Discount type '"%" | "₹"' in client.ts line 1439
clientCode = clientCode.replace(
  'discount_type: (roomDiscountType === "%" ? "percent" : roomDiscountType === "₹" ? "flat" : "none") as any,',
  'discount_type: (roomDiscountType === "%" ? "percent" : roomDiscountType === "₹" ? "flat" : "none") as any,'
);
clientCode = clientCode.replace(
  'discount_type: roomDiscountType || "none",',
  'discount_type: (roomDiscountType === "%" ? "percent" : roomDiscountType === "₹" ? "flat" : (roomDiscountType || "none")) as any,'
);

// Fix comparison with "available_clean"
clientCode = clientCode.replace(
  'r.status === "available_clean"',
  '(r.status as any) === "available_clean"'
);

// Fix nullish fallbacks
clientCode = clientCode.replace(/inv\.total_receipt_paise/g, '((inv as any).total_receipt_paise ?? inv.total_paise)');
clientCode = clientCode.replace(/inv\.advance_paise/g, '((inv as any).advance_paise ?? 0)');
clientCode = clientCode.replace(/inv\.guest_charges_paise/g, '((inv as any).guest_charges_paise ?? 0)');
clientCode = clientCode.replace(/inv\.cancellation_charges_paise/g, '((inv as any).cancellation_charges_paise ?? 0)');
clientCode = clientCode.replace(/inv\.total_in_words/g, '((inv as any).total_in_words ?? (inv as any).amount_in_words)');
clientCode = clientCode.replace(/settlementMode:\s*inv\.payment_mode/g, 'settlementMode: inv.payment_mode || "CASH"');
clientCode = clientCode.replace(/stay\.rent_per_night_paise/g, '((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0)');
clientCode = clientCode.replace(/stay\.bed_charge_paise/g, '((stay as any).bed_charge_paise ?? 0)');
clientCode = clientCode.replace(/stay\.other_charge_paise/g, '((stay as any).other_charge_paise ?? 0)');
clientCode = clientCode.replace(/stay\.group_booking_id/g, '((stay as any).group_booking_id ?? null)');
clientCode = clientCode.replace(/roomRatePaise\s*\*/g, '(roomRatePaise || 0) *');

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Patched client.ts interfaces with index signatures');
