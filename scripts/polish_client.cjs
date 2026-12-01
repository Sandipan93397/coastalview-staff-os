const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Add [key: string]: any; to all interfaces ending in Record
clientCode = clientCode.replace(/export interface ([A-Za-z0-9]+Record) \{([^}]+)\}/g, (match, name, body) => {
  if (!body.includes('[key: string]: any;')) {
    return `export interface ${name} {${body}\n  [key: string]: any;\n}`;
  }
  return match;
});

// 2. Add reservationId to completeCheckin options
clientCode = clientCode.replace(
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      minorOverrideReason?: string;
      minorGuardianContact?: string;
    }`,
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      reservationId?: string;
      minorOverrideReason?: string;
      minorGuardianContact?: string;
      [key: string]: any;
    }`
);

// 3. Fix discount_type in client.ts
clientCode = clientCode.replace(
  'discount_type: roomDiscountType || "none",',
  'discount_type: (roomDiscountType === "%" ? "percent" : roomDiscountType === "₹" ? "flat" : (roomDiscountType || "none")) as any,'
);

// 4. Fix markOrderDeliveredAndPostFolio
const deliveredTarget = `  markOrderDeliveredAndPostFolio(orderId: string, deliveredBy: string): { order: OrderRecord; folioChargeId?: string } | null {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return null;
    (order as any).status = "delivered";
    order.delivered_at = new Date().toISOString();
    order.updated_at = new Date().toISOString();
    this.persist();
    return { order };
  }`;

const deliveredReplacement = `  persist(): void {
    this.save();
  }

  updateRoomItemCatalogue(id: string, updates: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const item = this.data.roomItemCatalogue.find(i => i.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.save();
    return item;
  }

  markOrderDeliveredAndPostFolio(orderId: string, deliveredBy?: string, staffName?: string, staffRole?: string): { success: boolean; order?: OrderRecord; folioChargeId?: string; error?: string } {
    const order = this.data.orders.find(o => o.id === orderId);
    if (!order) return { success: false, error: "Order not found" };
    (order as any).status = "delivered";
    order.delivered_at = new Date().toISOString();
    order.updated_at = new Date().toISOString();
    this.save();
    return { success: true, order };
  }`;

clientCode = clientCode.replace(deliveredTarget, deliveredReplacement);

// 5. In InvoiceRecord nullish fallbacks in client.ts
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
console.log('Successfully polished client.ts');
