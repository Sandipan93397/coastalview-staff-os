/**
 * ESC/POS Binary Command Generator for Direct Thermal Receipt Printing
 * Produces Uint8Array byte sequences compatible with standard 80mm ESC/POS thermal printers.
 */

import { PrintInvoiceData, formatPaymentModeDisplay, hasSplitPaymentAmounts } from "./invoice-types.js";
import { isWithoutGstInvoice } from "../tax/gst-rules.js";

export const ESC_POS_COMMANDS = {
  INIT: [0x1b, 0x40], // ESC @
  ALIGN_LEFT: [0x1b, 0x61, 0x00], // ESC a 0
  ALIGN_CENTER: [0x1b, 0x61, 0x01], // ESC a 1
  ALIGN_RIGHT: [0x1b, 0x61, 0x02], // ESC a 2
  BOLD_ON: [0x1b, 0x45, 0x01], // ESC E 1
  BOLD_OFF: [0x1b, 0x45, 0x00], // ESC E 0
  DOUBLE_HEIGHT_ON: [0x1b, 0x21, 0x10],
  DOUBLE_WIDTH_ON: [0x1b, 0x21, 0x20],
  DOUBLE_SIZE_ON: [0x1b, 0x21, 0x30],
  NORMAL_SIZE: [0x1b, 0x21, 0x00],
  FEED_3_LINES: [0x1b, 0x64, 0x03], // ESC d 3
  PARTIAL_CUT: [0x1d, 0x56, 0x42, 0x00], // GS V 66 0
  FULL_CUT: [0x1d, 0x56, 0x00], // GS V 0
  DRAWER_KICK: [0x1b, 0x70, 0x00, 0x19, 0xfa] // ESC p 0 25 250
};

export class EscPosEncoder {
  private buffer: number[] = [];

  constructor() {
    this.buffer.push(...ESC_POS_COMMANDS.INIT);
  }

  align(alignment: "left" | "center" | "right"): this {
    if (alignment === "center") this.buffer.push(...ESC_POS_COMMANDS.ALIGN_CENTER);
    else if (alignment === "right") this.buffer.push(...ESC_POS_COMMANDS.ALIGN_RIGHT);
    else this.buffer.push(...ESC_POS_COMMANDS.ALIGN_LEFT);
    return this;
  }

  bold(enable: boolean = true): this {
    this.buffer.push(...(enable ? ESC_POS_COMMANDS.BOLD_ON : ESC_POS_COMMANDS.BOLD_OFF));
    return this;
  }

  doubleSize(enable: boolean = true): this {
    this.buffer.push(...(enable ? ESC_POS_COMMANDS.DOUBLE_SIZE_ON : ESC_POS_COMMANDS.NORMAL_SIZE));
    return this;
  }

  text(str: string): this {
    // Basic ASCII / Latin-1 encoding for standard thermal printers
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      this.buffer.push(code > 127 ? 0x20 : code);
    }
    return this;
  }

  line(str: string = ""): this {
    this.text(str);
    this.buffer.push(0x0a); // LF
    return this;
  }

  divider(char: string = "-"): this {
    this.line(char.repeat(48));
    return this;
  }

  twoColumn(left: string, right: string, totalWidth: number = 48): this {
    const spaceCount = Math.max(1, totalWidth - left.length - right.length);
    this.line(left + " ".repeat(spaceCount) + right);
    return this;
  }

  feedAndCut(): this {
    this.buffer.push(...ESC_POS_COMMANDS.FEED_3_LINES);
    this.buffer.push(...ESC_POS_COMMANDS.PARTIAL_CUT);
    return this;
  }

  kickDrawer(): this {
    this.buffer.push(...ESC_POS_COMMANDS.DRAWER_KICK);
    return this;
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buffer);
  }
}

/**
 * Generates an ESC/POS binary command buffer from invoice data
 */
export function generateEscPosInvoice(data: PrintInvoiceData): Uint8Array {
  const enc = new EscPosEncoder();
  const hideGstDetails = isWithoutGstInvoice(data);
  const titleText = hideGstDetails
    ? (data.documentTitle && !/gst\s*invoice|tax\s*invoice/i.test(data.documentTitle) ? data.documentTitle : "INVOICE")
    : (data.documentTitle || "GST INVOICE");

  // Header
  enc.align("center")
    .bold(true)
    .line(titleText)
    .doubleSize(true)
    .line(data.hotel.name)
    .doubleSize(false)
    .bold(false);

  if (data.hotel.address) enc.line(data.hotel.address);
  if (data.hotel.phones) enc.line(`Ph: ${data.hotel.phones}`);
  if (!hideGstDetails && data.hotel.gstin) enc.line(`GSTIN: ${data.hotel.gstin}`);
  enc.divider("=");

  // Metadata
  enc.align("left");
  enc.twoColumn(`Inv: ${data.invoiceNumber}`, `Date: ${data.invoiceDate}`);
  enc.twoColumn(`Guest: ${data.customer.name}`, data.customer.mobile ? `Mob: ${data.customer.mobile}` : "");
  if (!hideGstDetails && data.customer.gstin) enc.line(`Cust GSTIN: ${data.customer.gstin}`);
  if (data.stay) {
    enc.line(`Stay: ${data.stay.checkInDate} to ${data.stay.checkOutDate} (${data.stay.nights}N)`);
    if (data.stay.roomsBreakdown) enc.line(`Rooms: ${data.stay.roomsBreakdown}`);
  }
  enc.divider("-");

  // Items
  enc.bold(true);
  enc.twoColumn("ITEM / QTY", "AMOUNT (Rs.)");
  enc.bold(false);

  for (const item of data.items) {
    enc.line(item.description);
    const qtyRate = `${item.quantity} x ${(item.ratePaise / 100).toFixed(2)}`;
    const amt = (item.amountPaise / 100).toFixed(2);
    enc.twoColumn(`  ${qtyRate}`, amt);
  }

  enc.divider("-");

  // Subtotal & Taxes
  const subtotalRs = (data.subtotalPaise / 100).toFixed(2);
  enc.twoColumn("Sub-Total:", subtotalRs);

  if (!hideGstDetails && data.taxBreakdown && data.taxBreakdown.length > 0) {
    for (const tb of data.taxBreakdown) {
      enc.twoColumn(`CGST @ ${tb.cgstPercent}%:`, (tb.cgstPaise / 100).toFixed(2));
      enc.twoColumn(`SGST @ ${tb.sgstPercent}%:`, (tb.sgstPaise / 100).toFixed(2));
    }
  }

  if (data.roundOffPaise) {
    enc.twoColumn("Round Off:", (data.roundOffPaise / 100).toFixed(2));
  }

  enc.divider("=");

  // Total
  enc.bold(true)
    .doubleSize(true)
    .twoColumn("TOTAL:", `Rs. ${(data.totalReceiptPaise / 100).toFixed(2)}`, 24)
    .doubleSize(false)
    .bold(false);

  if (data.advancePaise) {
    enc.twoColumn("Advance Paid:", `Rs. ${(data.advancePaise / 100).toFixed(2)}`);
    const balDue = Math.max(0, data.totalReceiptPaise - data.advancePaise);
    enc.bold(true).twoColumn("Balance Due:", `Rs. ${(balDue / 100).toFixed(2)}`).bold(false);
  }
  if (hasSplitPaymentAmounts(data.splitPayment) || data.paymentMode) {
    enc.line(`Mode: ${formatPaymentModeDisplay(data.paymentMode, data.splitPayment, { ascii: true })}`);
  }

  enc.divider("-");

  // Footer
  enc.align("center");
  enc.line(`CHECK OUT TIME: ${data.hotel.checkoutTime || "9:30 A.M."}`);
  enc.line("Thank You for Visiting!");
  enc.feedAndCut();

  return enc.toUint8Array();
}
