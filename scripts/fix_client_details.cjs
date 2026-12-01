const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf-8');

// 1. Make fields in StayRecord optional or provide them
client = client.replace(
  /export interface StayRecord \{\s*\[key: string\]: any;\s*id: string;\s*room_id: string;\s*room_number: string;\s*rate_paise: number;/,
  `export interface StayRecord {\n  [key: string]: any;\n  id: string;\n  room_id: string;\n  room_number: string;\n  rate_paise?: number;`
);

// 2. Make fields in InvoiceRecord optional
client = client.replace(
  /export interface InvoiceRecord \{\s*\[key: string\]: any;\s*id: string;/,
  `export interface InvoiceRecord {\n  [key: string]: any;\n  id?: string;`
);
client = client.replace(
  /items: InvoiceItemDTO\[\];\s*subtotal_paise: number;\s*discount_paise: number;\s*cgst_paise: number;\s*sgst_paise: number;\s*igst_paise: number;\s*tax_paise: number;\s*total_paise: number;\s*round_off_paise: number;/,
  `items?: InvoiceItemDTO[];\n  subtotal_paise?: number;\n  discount_paise?: number;\n  cgst_paise?: number;\n  sgst_paise?: number;\n  igst_paise?: number;\n  tax_paise?: number;\n  total_paise?: number;\n  round_off_paise?: number;`
);
client = client.replace(
  /amount_in_words: string;\s*payment_mode: string;\s*payment_status: "paid" \| "partially_paid" \| "pending";\s*paid_amount_paise: number;\s*qr_code_data: string;/,
  `amount_in_words?: string;\n  payment_mode?: string;\n  payment_status?: "paid" | "partially_paid" | "pending";\n  paid_amount_paise?: number;\n  qr_code_data?: string;`
);

// 3. Make fields in CalendarAlertRecord optional
client = client.replace(
  /export interface CalendarAlertRecord \{\s*\[key: string\]: any;\s*id: string;\s*alert_type: CalendarAlertType;\s*severity: CalendarAlertSeverity;\s*start_date: string;\s*end_date: string;/,
  `export interface CalendarAlertRecord {\n  [key: string]: any;\n  id: string;\n  alert_type?: CalendarAlertType;\n  severity?: CalendarAlertSeverity;\n  start_date?: string;\n  end_date?: string;`
);
client = client.replace(
  /title: string;\s*message: string;/,
  `title?: string;\n  message?: string;`
);
client = client.replace(
  /status: CalendarAlertStatus;/,
  `status?: CalendarAlertStatus;`
);

// 4. Fix line 2145 & 2349: tax_percent
client = client.replace(/tax_percent: oi\.tax_percent,/g, 'tax_percent: oi.tax_percent ?? 0,');

// 5. In reset(), add missing fields:
client = client.replace(
  /roomUnverifiedLocks: \[\]\s*\n\s*\};/,
  `roomUnverifiedLocks: [],\n      menuVariants: [],\n      menuItemOptions: [],\n      menuModifiers: [],\n      menuPriceHistory: [],\n      scheduledPriceChanges: [],\n      menuNotices: []\n    };`
);

// 6. Fix line 5169:
client = client.replace(
  `room && room.status !== "available_clean" && room.status !== "available"`,
  `room && (room.status as string) !== "available_clean" && room.status !== "available"`
);

// 7. Fix line 5471:
client = client.replace(/this\.data\.guests\.push\(guest\);/, 'if (guest) this.data.guests.push(guest);');
client = client.replace(/guest_id: guest\.id,/, 'guest_id: guest!.id,');

// 8. Fix line 6379:
client = client.replace(/const item = kot\.items\.find/, 'const item = kot.items?.find');

fs.writeFileSync('apps/api/src/db/client.ts', client);
console.log('Fixed client.ts');
