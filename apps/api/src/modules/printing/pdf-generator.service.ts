import fs from "fs";
import path from "path";
import crypto from "crypto";
import { chromium, Browser } from "playwright";

let browserInstance: Browser | null = null;

function findChromiumExecutable(): string | undefined {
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

/**
 * Generate PDF buffer from HTML using headless Playwright Chromium
 */
export async function generatePdfFromHtml(
  html: string,
  options: PdfGenerationOptions = { format: "A4" }
): Promise<Buffer> {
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
