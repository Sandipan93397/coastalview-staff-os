const fs = require('fs');

// 1. client.ts
let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// InvoiceRecord properties non-optional
client = client.replace(
  `export interface InvoiceRecord {
  [key: string]: any;
  id?: string;
  invoice_number: string;
  financial_year: string;
  sequence_number: number;
  stay_id: string;
  group_booking_id?: string | null;
  customer_name: string;
  customer_mobile: string;
  customer_gstin?: string | null;
  customer_email?: string | null;
  no_of_pax: string;
  total_rooms: string;
  invoice_date: string;
  check_in_date: string;
  check_out_date: string;
  nights: number;
  items?: InvoiceItemDTO[];
  subtotal_paise?: number;
  discount_paise?: number;
  cgst_paise?: number;
  sgst_paise?: number;
  igst_paise?: number;
  tax_paise?: number;
  total_paise?: number;
  round_off_paise?: number;
  amount_in_words?: string;
  payment_mode?: string;
  payment_status?: "paid" | "partially_paid" | "pending";
  paid_amount_paise?: number;
  qr_code_data?: string;`,
  `export interface InvoiceRecord {
  [key: string]: any;
  id: string;
  invoice_number: string;
  financial_year: string;
  sequence_number: number;
  stay_id: string;
  group_booking_id?: string | null;
  customer_name: string;
  customer_mobile: string;
  customer_gstin?: string | null;
  customer_email?: string | null;
  no_of_pax: string;
  total_rooms: string;
  invoice_date: string;
  check_in_date: string;
  check_out_date: string;
  nights: number;
  items: InvoiceItemDTO[];
  subtotal_paise: number;
  discount_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  tax_paise: number;
  total_paise: number;
  round_off_paise: number;
  amount_in_words: string;
  payment_mode: string;
  payment_status: "paid" | "partially_paid" | "pending";
  paid_amount_paise: number;
  qr_code_data: string;`
);

// CalendarAlertDTO mapping
client = client.replace(
  'getCalendarAlerts(status?: CalendarAlertStatus): CalendarAlertDTO[] {',
  'getCalendarAlerts(status?: CalendarAlertStatus): any[] {'
);

// a.start_date check
client = client.replace(
  'a => a.status === "open" && a.start_date <= dayDate && a.end_date >= dayDate',
  'a => a.status === "open" && a.start_date && a.end_date && a.start_date <= dayDate && a.end_date >= dayDate'
);

// guest push
client = client.replace('this.data.guests.push(guest);', 'this.data.guests.push(guest as any);');

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
console.log('client.ts patched');

// 2. menu-settings.router.ts
let msr = fs.readFileSync('apps/api/src/modules/menu/menu-settings.router.ts', 'utf8');
msr = msr.replace('res.json({ ...result, item: formatItemDTO', 'res.json({ ...(result as any), item: formatItemDTO');
fs.writeFileSync('apps/api/src/modules/menu/menu-settings.router.ts', msr, 'utf8');
console.log('menu-settings.router.ts patched');
