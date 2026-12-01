const ts = require('typescript');
const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');
let sf = ts.createSourceFile('client.ts', content, ts.ScriptTarget.Latest, true);

// 1. Remove duplicate lines for getRoomTypes and getReservations
content = content.replace('  getRoomTypes(): RoomTypeRecord[] { return [...this.data.roomTypes]; }\n', '');
content = content.replace('  getReservations(): ReservationRecord[] { return [...this.data.reservations]; }\n', '');

// 2. Remove the stub block lines 5720-5741
const stubBlock = `  revokeGuestPortalSession(id: string): void {
    const s = this.data.guestPortalTokens.find(t => t.id === id);
    if (s) {
      s.revoked_at = new Date().toISOString();
      (s as any).status = "revoked";
      this.save();
    }
  }

  touchGuestPortalSession(tokenHash: string): void {
    const session = this.data.guestPortalTokens.find(t => (t as any).token_hash === tokenHash || (t as any).tokenHash === tokenHash);
    if (session) {
      (session as any).updated_at = new Date().toISOString();
      this.save();
    }
  }

  isRoomUnverifiedPaused(roomNumber: string): boolean {
    return false;
  }
  pauseRoomUnverified(roomNumber: string): void {}
  unlockRoomUnverified(roomNumber: string): boolean { return true; }
  getActivePausedRooms(): any[] { return []; }
  purgeExpiredOrderIps(): void {}`;

if (content.includes('isRoomUnverifiedPaused(roomNumber: string): boolean {\n    return false;\n  }')) {
  content = content.replace(stubBlock, '');
  console.log('Removed portal stubs block');
}

// 3. Remove stub resendInvoiceEmail if present around 5760
const stubResend = `  resendInvoiceEmail(invoiceId: string, recipient?: string, staffUserId?: string) {
    const inv = this.data.invoices.find(i => i.id === invoiceId || i.invoice_number === invoiceId);
    if (!inv) throw new Error("Invoice not found");
    return { success: true, message: "Invoice sent to " + (recipient || inv.customer_email || inv.customer_mobile) };
  }`;
if (content.includes(stubResend)) {
  content = content.replace(stubResend, '');
  console.log('Removed stub resendInvoiceEmail');
}

// 4. Save and re-parse
fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Saved deduped client.ts');
