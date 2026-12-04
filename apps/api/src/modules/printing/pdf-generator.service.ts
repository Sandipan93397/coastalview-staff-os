import fs from "fs";
import path from "path";
import crypto from "crypto";
import { chromium, Browser } from "playwright";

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

function htmlToPlainLines(html: string): string[] {
  const withBreaks = html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/(tr|div|p|h1|h2|h3|h4|li|br|hr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, "   ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/₹/g, "Rs.");

  const rawLines = withBreaks.split(/\r?\n/);
  const lines: string[] = [];
  for (const raw of rawLines) {
    const clean = raw.replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
    if (!clean) continue;
    // Wrap long lines at 88 chars for A4/A5 readability
    for (let i = 0; i < clean.length; i += 88) {
      lines.push(clean.slice(i, i + 88));
    }
  }
  return lines.length > 0 ? lines : ["Coastal View Hotel - Document"];
}

function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildFallbackPdfBuffer(html: string, options: PdfGenerationOptions = { format: "A4" }): Buffer {
  const isA5 = options.format === "A5";
  const pageWidth = isA5 ? 420 : 595;
  const pageHeight = isA5 ? 595 : 842;
  const marginX = 36;
  const startY = pageHeight - 44;
  const lineHeight = 14;
  const maxLinesPerPage = Math.max(15, Math.floor((pageHeight - 88) / lineHeight));

  const lines = htmlToPlainLines(html);
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += maxLinesPerPage) {
    pages.push(lines.slice(i, i + maxLinesPerPage));
  }

  // Objects: 1=Catalog, 2=Pages, 3=Font, then per-page [PageObj, ContentObj]
  const objects: string[] = [];
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  const pageIds: number[] = [];
  for (let p = 0; p < pages.length; p++) {
    pageIds.push(4 + p * 2);
  }
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`
  );
  objects.push(
    "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
  );

  for (let p = 0; p < pages.length; p++) {
    const pageObjId = 4 + p * 2;
    const contentObjId = pageObjId + 1;
    const streamLines = ["BT", "/F1 10 Tf", `${marginX} ${startY} Td`, `${lineHeight} TL`];
    for (let idx = 0; idx < pages[p].length; idx++) {
      const txt = escapePdfText(pages[p][idx]);
      streamLines.push(idx === 0 ? `(${txt}) Tj` : `T* (${txt}) Tj`);
    }
    streamLines.push("ET");
    const streamStr = streamLines.join("\n");

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${Buffer.byteLength(streamStr, "utf8")} >>\nstream\n${streamStr}\nendstream\nendobj\n`
    );
  }

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

/**
 * Generate PDF buffer from HTML using headless Playwright Chromium,
 * with pure-JS PDF 1.4 fallback when Chromium is unavailable (e.g. Docker Alpine).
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
    console.warn("[PDF] Chromium unavailable, using pure-JS PDF fallback:", (err as Error)?.message || err);
    return buildFallbackPdfBuffer(html, options);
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
