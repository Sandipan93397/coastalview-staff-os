import fs from "fs";
import path from "path";
import crypto from "crypto";
import PDFDocument from "pdfkit";
import { chromium, Browser } from "playwright";
import { PrintFormat, PrintInvoiceData } from "@coastal-view/shared";

let browserInstance: Browser | null = null;

function findChromiumExecutable(): string | undefined {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;

  const linuxCandidates = [
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable"
  ];
  for (const c of linuxCandidates) {
    if (fs.existsSync(c)) return c;
  }

  const localAppData = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || "C:\\Users\\Suman chatterjee", "AppData", "Local");
  const msPlaywright = path.join(localAppData, "ms-playwright");
  if (fs.existsSync(msPlaywright)) {
    const entries = fs.readdirSync(msPlaywright);
    for (const entry of entries) {
      if (entry.startsWith("chromium-")) {
        const candidate = path.join(msPlaywright, entry, "chrome-win64", "chrome.exe");
        if (fs.existsSync(candidate)) return candidate;
      }
    }
    for (const entry of entries) {
      if (entry.startsWith("chromium_headless_shell-")) {
        const candidate = path.join(msPlaywright, entry, "chrome-headless-shell-win64", "chrome-headless-shell.exe");
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

async function getBrowser(): Promise<Browser> {
  if (!browserInstance || !browserInstance.isConnected()) {
    const execPath = findChromiumExecutable();
    browserInstance = await chromium.launch({
      executablePath: execPath,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
    });
  }
  return browserInstance;
}

export interface PdfGenerationOptions {
  format?: "A4" | "A5";
  width?: string;
  height?: string;
}

function fmtRs(paise: number): string {
  const val = (Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `Rs. ${val}`;
}

export async function generateInvoicePdfWithPdfKit(
  data: PrintInvoiceData,
  format: PrintFormat = "a4"
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const is80mm = format === "80mm";
    const isA5 = format === "a5";
    const pageSize: [number, number] | "A4" | "A5" = is80mm ? [226.77, 680] : isA5 ? "A5" : "A4";
    const margin = is80mm ? 12 : isA5 ? 22 : 30;

    const doc = new PDFDocument({ size: pageSize, margin, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageW = doc.page.width - margin * 2;
    const navy = data.hotel.brandColor || "#14307a";
    const borderClr = "#cbd5e1";
    const lightBg = "#f8fafc";

    const docTitle =
      data.documentTitle ||
      (data.documentType === "proforma"
        ? "PROFORMA INVOICE"
        : data.documentType === "restaurant_bill"
        ? "RESTAURANT BILL"
        : data.documentType === "credit_note"
        ? "CREDIT NOTE"
        : data.documentType === "advance_receipt"
        ? "ADVANCE RECEIPT"
        : "GST INVOICE");

    // 1. Header Banner
    doc.rect(margin, margin, pageW, is80mm ? 54 : 62).fill(navy);
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(is80mm ? 10 : 14);
    doc.text(data.hotel.name || "Hotel Coastal View", margin + 8, margin + 8, {
      width: pageW - (is80mm ? 16 : 130)
    });
    doc.font("Helvetica").fontSize(is80mm ? 6.5 : 8);
    doc.text(
      [data.hotel.address, data.hotel.phones ? `Ph: ${data.hotel.phones}` : "", data.hotel.email || ""]
        .filter(Boolean)
        .join(" | "),
      margin + 8,
      margin + (is80mm ? 22 : 27),
      { width: pageW - (is80mm ? 16 : 130) }
    );
    if (data.hotel.gstin) {
      doc.text(`GSTIN: ${data.hotel.gstin}`, margin + 8, margin + (is80mm ? 38 : 44), {
        width: pageW - 16
      });
    }

    if (!is80mm) {
      doc.font("Helvetica-Bold").fontSize(11).text(docTitle, margin + pageW - 130, margin + 10, {
        width: 122,
        align: "right"
      });
      doc.font("Helvetica").fontSize(8.5).text(`No: ${data.invoiceNumber}`, margin + pageW - 130, margin + 26, {
        width: 122,
        align: "right"
      });
      if (data.isDuplicate) {
        doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#fde047").text("DUPLICATE COPY", margin + pageW - 130, margin + 40, {
          width: 122,
          align: "right"
        });
      }
    }

    let y = margin + (is80mm ? 60 : 70);

    // 2. Customer & Stay Box
    const infoH = is80mm ? 68 : 66;
    doc.rect(margin, y, pageW, infoH).fillAndStroke(lightBg, borderClr);
    doc.fillColor("#0f172a").font("Helvetica").fontSize(is80mm ? 7 : 8.5);
    const colMid = margin + pageW / 2;
    const padX = 8;

    if (is80mm) {
      doc.font("Helvetica-Bold").text(`${docTitle} · ${data.invoiceNumber}`, margin + 6, y + 5, { width: pageW - 12 });
      doc.font("Helvetica").text(`Guest: ${data.customer.name} (${data.customer.mobile || "-"})`, margin + 6, y + 17, { width: pageW - 12 });
      doc.text(`Date: ${data.invoiceDate}${data.stay ? ` | ${data.stay.roomsBreakdown}` : ""}`, margin + 6, y + 29, { width: pageW - 12 });
      if (data.stay) {
        doc.text(`In: ${data.stay.checkInDate}  Out: ${data.stay.checkOutDate} (${data.stay.nights}N)`, margin + 6, y + 41, { width: pageW - 12 });
      }
    } else {
      const leftW = pageW / 2 - 14;
      const rightW = pageW / 2 - 14;
      doc.font("Helvetica-Bold").text("Customer Name: ", margin + padX, y + 7, { continued: true }).font("Helvetica").text(data.customer.name || "-", { width: leftW });
      doc.font("Helvetica-Bold").text("Mobile: ", margin + padX, y + 21, { continued: true }).font("Helvetica").text(data.customer.mobile || "-", { width: leftW });
      if (data.stay) {
        doc.font("Helvetica-Bold").text("Check-In: ", margin + padX, y + 35, { continued: true }).font("Helvetica").text(`${data.stay.checkInDate} | Pax: ${data.stay.paxCount}`, { width: leftW });
        doc.font("Helvetica-Bold").text("Rooms: ", margin + padX, y + 49, { continued: true }).font("Helvetica").text(data.stay.roomsBreakdown || "-", { width: leftW });
      }

      doc.font("Helvetica-Bold").text("Invoice Date: ", colMid + padX, y + 7, { continued: true }).font("Helvetica").text(data.invoiceDate, { width: rightW });
      doc.font("Helvetica-Bold").text("Customer GSTIN: ", colMid + padX, y + 21, { continued: true }).font("Helvetica").text(data.customer.gstin || "N/A", { width: rightW });
      if (data.stay) {
        doc.font("Helvetica-Bold").text("Check-Out: ", colMid + padX, y + 35, { continued: true }).font("Helvetica").text(`${data.stay.checkOutDate} (${data.stay.nights} Night${data.stay.nights === 1 ? "" : "s"})`, { width: rightW });
      }
      if (data.paymentMode) {
        doc.font("Helvetica-Bold").text("Payment: ", colMid + padX, y + 49, { continued: true }).font("Helvetica").text(data.paymentMode.toUpperCase(), { width: rightW });
      }
    }

    y += infoH + 10;

    // 3. Items Table Header
    const descW = is80mm ? pageW * 0.48 : pageW * 0.54;
    const rateW = is80mm ? pageW * 0.22 : pageW * 0.16;
    const qtyW = is80mm ? pageW * 0.1 : pageW * 0.1;
    const amtW = pageW - descW - rateW - qtyW;
    const rowH = is80mm ? 18 : 22;

    doc.rect(margin, y, pageW, rowH).fill(navy);
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(is80mm ? 7 : 8.5);
    doc.text("DESCRIPTION", margin + 6, y + 6, { width: descW - 8 });
    doc.text("RATE", margin + descW, y + 6, { width: rateW - 4, align: "right" });
    doc.text("QTY", margin + descW + rateW, y + 6, { width: qtyW - 4, align: "center" });
    doc.text("AMOUNT", margin + descW + rateW + qtyW, y + 6, { width: amtW - 6, align: "right" });
    y += rowH;

    // 4. Items Rows
    doc.font("Helvetica").fontSize(is80mm ? 7 : 8.5);
    data.items.forEach((item, idx) => {
      const descText = item.subtitle ? `${item.description}\n${item.subtitle}` : item.description;
      const textHeight = doc.heightOfString(descText, { width: descW - 10 });
      const thisRowH = Math.max(rowH, textHeight + 10);

      if (y + thisRowH > doc.page.height - margin - 110) {
        doc.addPage();
        y = margin;
      }

      if (idx % 2 === 1) {
        doc.rect(margin, y, pageW, thisRowH).fill(lightBg);
      }
      doc.rect(margin, y, pageW, thisRowH).stroke(borderClr);
      doc.fillColor("#0f172a");
      doc.text(descText, margin + 6, y + 5, { width: descW - 10 });
      doc.text(fmtRs(item.ratePaise), margin + descW, y + 5, { width: rateW - 4, align: "right" });
      doc.text(String(item.quantity).padStart(2, "0"), margin + descW + rateW, y + 5, { width: qtyW - 4, align: "center" });
      doc.font("Helvetica-Bold").text(fmtRs(item.amountPaise), margin + descW + rateW + qtyW, y + 5, { width: amtW - 6, align: "right" });
      doc.font("Helvetica");
      y += thisRowH;
    });

    y += 8;

    // 5. Totals & Tax Summary Box
    const summaryLines: Array<{ label: string; value: string; bold?: boolean }> = [
      { label: "SUB-TOTAL", value: fmtRs(data.subtotalPaise) }
    ];
    for (const tb of data.taxBreakdown || []) {
      summaryLines.push({ label: `CGST @ ${tb.cgstPercent}%`, value: fmtRs(tb.cgstPaise) });
      summaryLines.push({ label: `SGST @ ${tb.sgstPercent}%`, value: fmtRs(tb.sgstPaise) });
    }
    if (data.guestChargesPaise && data.guestChargesPaise > 0) {
      summaryLines.push({ label: "GUEST CHARGES", value: fmtRs(data.guestChargesPaise) });
    }
    if (data.cancellationChargesPaise && data.cancellationChargesPaise > 0) {
      summaryLines.push({ label: "Less : Cancellation Charges", value: `- ${fmtRs(data.cancellationChargesPaise)}` });
    }
    if (data.advancePaise && data.advancePaise > 0) {
      summaryLines.push({ label: "Less : Advance", value: `- ${fmtRs(data.advancePaise)}` });
    }
    if (data.roundOffPaise) {
      summaryLines.push({ label: "Round off", value: fmtRs(data.roundOffPaise) });
    }
    summaryLines.push({ label: "TOTAL RECEIPT", value: fmtRs(data.totalReceiptPaise), bold: true });

    const sumLineH = is80mm ? 14 : 17;
    const sumBoxW = is80mm ? pageW : Math.min(260, pageW * 0.55);
    const sumBoxX = margin + pageW - sumBoxW;
    const sumBoxH = summaryLines.length * sumLineH + 10;

    doc.rect(sumBoxX, y, sumBoxW, sumBoxH).fillAndStroke(lightBg, borderClr);
    let sy = y + 6;
    for (const sl of summaryLines) {
      if (sl.bold) {
        doc.rect(sumBoxX, sy - 2, sumBoxW, sumLineH + 2).fill(navy);
        doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(is80mm ? 8 : 9.5);
      } else {
        doc.fillColor("#1e293b").font("Helvetica").fontSize(is80mm ? 7 : 8.5);
      }
      doc.text(sl.label, sumBoxX + 8, sy + 1, { width: sumBoxW * 0.58 });
      doc.text(sl.value, sumBoxX + sumBoxW * 0.58, sy + 1, { width: sumBoxW * 0.42 - 8, align: "right" });
      sy += sumLineH;
    }

    y += sumBoxH + 10;

    // 6. Total in words
    if (data.totalInWords) {
      doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(is80mm ? 7 : 8.5)
        .text("Total Receipt Rupees (in words): ", margin, y, { continued: true })
        .font("Helvetica").text(data.totalInWords, { width: pageW });
      y += 22;
    }

    // 7. Signatures & Footer
    if (!is80mm) {
      const signY = Math.max(y + 16, doc.page.height - margin - 65);
      doc.moveTo(margin, signY).lineTo(margin + pageW, signY).stroke(borderClr);
      doc.fillColor("#475569").font("Helvetica-Bold").fontSize(8);
      doc.text(data.signatureLabels?.customer || "CUSTOMER'S SIGN", margin, signY + 24, { width: pageW / 3 });
      doc.text(data.signatureLabels?.manager || "MANAGER", margin + pageW / 3, signY + 24, { width: pageW / 3, align: "center" });
      doc.text(data.signatureLabels?.billSection || "BILL SECTION", margin + (pageW * 2) / 3, signY + 24, { width: pageW / 3, align: "right" });
      doc.font("Helvetica").fontSize(7.5).text(
        `CHECK OUT TIME ${data.hotel.checkoutTime || "9:30 A.M."} · ${data.hotel.name} · Page 1 of 1`,
        margin,
        signY + 42,
        { width: pageW, align: "center" }
      );
    }

    doc.end();
  });
}

async function buildFallbackPdfBuffer(html: string, options: PdfGenerationOptions = { format: "A4" }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const is80mm = options.width === "80mm";
    const isA5 = options.format === "A5";
    const pageSize: [number, number] | "A4" | "A5" = is80mm ? [226.77, 680] : isA5 ? "A5" : "A4";
    const margin = is80mm ? 12 : 30;
    const doc = new PDFDocument({ size: pageSize, margin, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageW = doc.page.width - margin * 2;
    const cleanText = (s: string) =>
      s
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/₹/g, "Rs.")
        .replace(/[^\x20-\x7E]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Parse <tr> rows cleanly so tabular bills keep left/right columns
    const tokens = html
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .split(/(<tr[\s\S]*?<\/tr>|<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>|<hr\s*\/?>)/gi);

    let y = margin;
    const ensureSpace = (h: number) => {
      if (y + h > doc.page.height - margin) {
        doc.addPage();
        y = margin;
      }
    };

    for (const tok of tokens) {
      if (!tok || !tok.trim()) continue;
      if (/^<hr/i.test(tok)) {
        ensureSpace(8);
        doc.moveTo(margin, y + 3).lineTo(margin + pageW, y + 3).stroke("#cbd5e1");
        y += 8;
      } else if (/^<h[1-3]/i.test(tok)) {
        const txt = cleanText(tok);
        if (!txt) continue;
        ensureSpace(20);
        doc.fillColor("#14307a").font("Helvetica-Bold").fontSize(is80mm ? 9 : 12).text(txt, margin, y, { width: pageW });
        y = doc.y + 4;
      } else if (/^<tr/i.test(tok)) {
        const cells = Array.from(tok.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map(m => cleanText(m[1]));
        if (cells.length === 0 || cells.every(c => !c)) continue;
        ensureSpace(16);
        doc.fillColor("#0f172a").font(/^<th/i.test(tok.replace(/<tr[^>]*>/i, "").trim()) ? "Helvetica-Bold" : "Helvetica").fontSize(is80mm ? 7.5 : 9);
        if (cells.length === 2) {
          doc.text(cells[0], margin, y, { width: pageW * 0.65 });
          doc.text(cells[1], margin + pageW * 0.65, y, { width: pageW * 0.35, align: "right" });
          y = Math.max(doc.y, y + 14);
        } else {
          const colW = pageW / cells.length;
          let maxY = y + 14;
          cells.forEach((cell, i) => {
            doc.text(cell, margin + i * colW, y, { width: colW - 4, align: i === cells.length - 1 ? "right" : "left" });
            maxY = Math.max(maxY, doc.y);
          });
          y = maxY;
        }
        doc.moveTo(margin, y).lineTo(margin + pageW, y).stroke("#e2e8f0");
        y += 3;
      } else {
        const lines = tok
          .replace(/<\/(div|p|li|br)>/gi, "\n")
          .replace(/<br\s*\/?>/gi, "\n")
          .split(/\r?\n/)
          .map(cleanText)
          .filter(Boolean);
        for (const line of lines) {
          ensureSpace(14);
          doc.fillColor("#1e293b").font("Helvetica").fontSize(is80mm ? 7.5 : 9).text(line, margin, y, { width: pageW });
          y = doc.y + 2;
        }
      }
    }

    doc.end();
  });
}

export async function generateInvoicePdfFromData(
  data: PrintInvoiceData,
  html: string,
  format: PrintFormat = "a4"
): Promise<Buffer> {
  const pdfOptions: PdfGenerationOptions =
    format === "80mm"
      ? { width: "80mm", height: "297mm" }
      : { format: format === "a5" ? "A5" : "A4" };
  try {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      await page.setContent(html, { waitUntil: "load" });
      const pdfBuffer = await page.pdf({
        printBackground: true,
        margin: { top: "0", bottom: "0", left: "0", right: "0" },
        ...(pdfOptions.format ? { format: pdfOptions.format } : { width: pdfOptions.width, height: pdfOptions.height })
      });
      return Buffer.from(pdfBuffer);
    } finally {
      await page.close();
    }
  } catch (err) {
    console.warn("[PDF] Chromium unavailable, using PdfKit invoice layout:", (err as Error)?.message || err);
    return generateInvoicePdfWithPdfKit(data, format);
  }
}

/**
 * Generate PDF buffer from HTML using headless Playwright Chromium,
 * with PdfKit structured layout fallback when Chromium is unavailable.
 */
export async function generatePdfFromHtml(
  html: string,
  options: PdfGenerationOptions = { format: "A4" }
): Promise<Buffer> {
  try {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      await page.setContent(html, { waitUntil: "load" });

      const pdfOptions: any = {
        printBackground: true,
        margin: { top: "0", bottom: "0", left: "0", right: "0" }
      };

      if (options.format === "A4" || options.format === "A5") {
        pdfOptions.format = options.format;
      } else if (options.width) {
        pdfOptions.width = options.width;
        pdfOptions.height = options.height || "297mm";
      } else {
        pdfOptions.format = "A4";
      }

      const pdfBuffer = await page.pdf(pdfOptions);
      return Buffer.from(pdfBuffer);
    } finally {
      await page.close();
    }
  } catch (err) {
    console.warn("[PDF] Chromium unavailable, using PdfKit fallback:", (err as Error)?.message || err);
    return await buildFallbackPdfBuffer(html, options);
  }
}

/**
 * Capture full-page screenshot from HTML for visual testing
 */
export async function generateScreenshotFromHtml(
  html: string,
  viewport: { width: number; height: number } = { width: 800, height: 1130 }
): Promise<Buffer> {
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport });
  try {
    await page.setContent(html, { waitUntil: "load" });
    const screenshot = await page.screenshot({ fullPage: true });
    return Buffer.from(screenshot);
  } finally {
    await page.close();
  }
}

/**
 * Vault helper to store generated invoice PDF immutably with SHA-256 hash
 */
export function storeInvoicePdfInVault(
  invoiceId: string,
  pdfBuffer: Buffer,
  vaultDir: string = path.resolve(process.cwd(), "apps/api/vault/invoices")
): { filePath: string; sha256Hash: string } {
  if (!fs.existsSync(vaultDir)) {
    fs.mkdirSync(vaultDir, { recursive: true });
  }

  const filePath = path.join(vaultDir, `${invoiceId}.pdf`);
  fs.writeFileSync(filePath, pdfBuffer);

  const sha256Hash = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
  return { filePath, sha256Hash };
}

/**
 * Clean up browser on shutdown
 */
export async function closeBrowser(): Promise<void> {
  if (browserInstance && browserInstance.isConnected()) {
    await browserInstance.close();
    browserInstance = null;
  }
}
