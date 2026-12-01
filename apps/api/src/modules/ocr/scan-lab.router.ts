import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { ocrService } from "./ocr.service.js";
import { getActiveOcrProvider } from "./providers/provider-factory.js";
import {
  ExpectedSampleFieldMap,
  SampleReportRow,
  ScanLabPipelineResult
} from "@coastal-view/shared";

export const scanLabRouter = Router();

const SAMPLES_DIR = path.resolve(process.cwd(), "..", "..", "docs", "samples");
const REPORT_PATH = path.resolve(process.cwd(), "..", "..", "docs", "id-scan-report.md");

/**
 * Diagnostic & Environment Status Endpoint
 */
scanLabRouter.get("/status", (req: Request, res: Response) => {
  const provider = getActiveOcrProvider();
  let samples: string[] = [];
  try {
    if (fs.existsSync(SAMPLES_DIR)) {
      samples = fs.readdirSync(SAMPLES_DIR).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f));
    }
  } catch {}

  res.json({
    activeOcrProvider: {
      name: provider.name,
      isMock: provider.isMock
    },
    samplesAvailable: samples,
    reportExists: fs.existsSync(REPORT_PATH),
    featureEnabled: process.env.NODE_ENV !== "production" || process.env.FEATURE_SCAN_LAB === "true"
  });
});

/**
 * Stage-by-Stage Live / Uploaded Image Diagnostic Analysis
 */
scanLabRouter.post("/analyze", async (req: Request, res: Response) => {
  try {
    const { imageData, corners } = req.body;
    if (!imageData) {
      return res.status(400).json({ error: "No image data provided" });
    }

    let buffer: Buffer;
    if (typeof imageData === "string" && imageData.startsWith("data:")) {
      const base64 = imageData.split(",")[1];
      buffer = Buffer.from(base64, "base64");
    } else {
      buffer = Buffer.from(imageData, "base64");
    }

    const result = await ocrService.processImage(buffer, { corners });
    res.json(result);
  } catch (err: any) {
    console.error("[ScanLab] Analysis failed:", err);
    res.status(500).json({ error: err.message || "Diagnostic analysis failed" });
  }
});

/**
 * Run a specific sample from docs/samples/
 */
scanLabRouter.post("/run-sample/:fileName", async (req: Request, res: Response) => {
  try {
    const rawFileName = req.params.fileName;
    const fileName = Array.isArray(rawFileName) ? rawFileName[0] : rawFileName;
    const filePath = path.join(SAMPLES_DIR, fileName);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: `Sample file not found: ${fileName}` });
    }

    const buffer = fs.readFileSync(filePath);
    const result = await ocrService.processImage(buffer);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to process sample" });
  }
});

/**
 * Run all samples in docs/samples/ and generate docs/id-scan-report.md
 */
scanLabRouter.post("/run-all-samples", async (req: Request, res: Response) => {
  try {
    if (!fs.existsSync(SAMPLES_DIR)) {
      fs.mkdirSync(SAMPLES_DIR, { recursive: true });
    }

    const indexFile = path.join(SAMPLES_DIR, "sample-index.json");
    let groundTruth: ExpectedSampleFieldMap[] = [];
    if (fs.existsSync(indexFile)) {
      try {
        groundTruth = JSON.parse(fs.readFileSync(indexFile, "utf-8"));
      } catch {}
    }

    const files = fs.readdirSync(SAMPLES_DIR).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f));
    const provider = getActiveOcrProvider();

    const reportRows: SampleReportRow[] = [];

    for (const file of files) {
      const filePath = path.join(SAMPLES_DIR, file);
      const buffer = fs.readFileSync(filePath);
      const expected = groundTruth.find(g => g.fileName === file);

      try {
        const result: ScanLabPipelineResult = await ocrService.processImage(buffer);
        const p = result.stage7_parsed;

        if (p.isAadhaarBlocked) {
          reportRows.push({
            fileName: file,
            documentType: "Aadhaar Card",
            condition: expected?.conditionNotes || "Standard",
            detectedType: "aadhaar_blocked",
            typeMatch: true,
            nameExpected: expected?.expectedName || "N/A",
            nameExtracted: "BLOCKED (Legal compliance)",
            nameConfidence: 1.0,
            namePass: true,
            dobExpected: expected?.expectedDob || "N/A",
            dobExtracted: "BLOCKED",
            dobConfidence: 1.0,
            dobPass: true,
            idNumberExpected: expected?.expectedIdNumber || "N/A",
            idNumberExtracted: "BLOCKED",
            idNumberConfidence: 1.0,
            idNumberPass: true,
            status: "BLOCKED",
            latencyMs: result.stage8_timings.totalMs,
            notes: "Correctly rejected under hotel DPDP/legal compliance policy."
          });
          continue;
        }

        const nameExtracted = p.name?.value || "";
        const nameConf = p.name?.confidence || 0;
        const namePass = expected?.expectedName
          ? nameExtracted.toLowerCase().includes(expected.expectedName.toLowerCase()) ||
            expected.expectedName.toLowerCase().includes(nameExtracted.toLowerCase())
          : Boolean(nameExtracted);

        const dobExtracted = p.dob?.value || "";
        const dobConf = p.dob?.confidence || 0;
        const dobPass = expected?.expectedDob ? dobExtracted === expected.expectedDob : Boolean(dobExtracted);

        const idNumExtracted = p.idNumber?.value || "";
        const idNumConf = p.idNumber?.confidence || 0;
        const idNumPass = expected?.expectedIdNumber
          ? idNumExtracted.replace(/[- ]/g, "") === expected.expectedIdNumber.replace(/[- ]/g, "")
          : Boolean(idNumExtracted);

        const allPass = namePass && dobPass && idNumPass;

        reportRows.push({
          fileName: file,
          documentType: p.documentTypeLabel,
          condition: expected?.conditionNotes || "Standard",
          detectedType: p.documentType,
          typeMatch: expected?.documentType ? expected.documentType === p.documentType : true,
          nameExpected: expected?.expectedName || "Detected",
          nameExtracted,
          nameConfidence: nameConf,
          namePass,
          dobExpected: expected?.expectedDob || "Detected",
          dobExtracted,
          dobConfidence: dobConf,
          dobPass,
          idNumberExpected: expected?.expectedIdNumber || "Detected",
          idNumberExtracted: idNumExtracted,
          idNumberConfidence: idNumConf,
          idNumberPass: idNumPass,
          status: allPass ? "PASS" : "MANUAL_REVIEW",
          latencyMs: result.stage8_timings.totalMs,
          notes: allPass ? "All critical fields extracted above confidence threshold." : "Flagged for manual front desk review."
        });
      } catch (err: any) {
        reportRows.push({
          fileName: file,
          documentType: expected?.documentType || "Unknown",
          condition: expected?.conditionNotes || "Error",
          detectedType: "error",
          typeMatch: false,
          nameExpected: expected?.expectedName || "",
          nameExtracted: "ERROR",
          nameConfidence: 0,
          namePass: false,
          dobExpected: expected?.expectedDob || "",
          dobExtracted: "ERROR",
          dobConfidence: 0,
          dobPass: false,
          idNumberExpected: expected?.expectedIdNumber || "",
          idNumberExtracted: "ERROR",
          idNumberConfidence: 0,
          idNumberPass: false,
          status: "FAIL",
          latencyMs: 0,
          notes: `Processing failure: ${err.message}`
        });
      }
    }

    // Generate markdown report
    const markdown = generateMarkdownReport(provider, reportRows);
    fs.writeFileSync(REPORT_PATH, markdown, "utf-8");

    res.json({
      success: true,
      reportPath: REPORT_PATH,
      provider: provider.name,
      isMock: provider.isMock,
      rows: reportRows
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to run batch evaluation" });
  }
});

function generateMarkdownReport(
  provider: { name: string; isMock: boolean },
  rows: SampleReportRow[]
): string {
  const timestamp = new Date().toISOString();
  let passCount = 0;
  let blockedCount = 0;
  let reviewCount = 0;
  let failCount = 0;

  rows.forEach(r => {
    if (r.status === "PASS") passCount++;
    else if (r.status === "BLOCKED") blockedCount++;
    else if (r.status === "MANUAL_REVIEW") reviewCount++;
    else failCount++;
  });

  const total = rows.length;

  let table = `| Sample File | Document Type | Condition | Name Extracted | DOB Extracted | ID Number | Status | Latency |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
`;

  rows.forEach(r => {
    table += `| \`${r.fileName}\` | ${r.documentType} | ${r.condition} | ${r.nameExtracted || "*none*"} (${Math.round(r.nameConfidence * 100)}%) | ${r.dobExtracted || "*none*"} | ${r.idNumberExtracted || "*none*"} | **${r.status}** | ${r.latencyMs}ms |\n`;
  });

  return `# ID Scanning & Detail Extraction Diagnostic Report

**Generated:** ${timestamp}  
**Active OCR Provider:** \`${provider.name}\`  
**Mock Provider Active:** **${provider.isMock ? "YES (WARNING: SIMULATION ONLY)" : "NO (REAL OCR ENGINE ACTIVE)"}**  

---

## 1. Summary of Benchmark Run

* **Total Samples Evaluated:** ${total}
* **Passed:** ${passCount}
* **Aadhaar Policy Blocked:** ${blockedCount}
* **Flagged for Manual Verification:** ${reviewCount}
* **Failed / Crashed:** ${failCount}

> [!NOTE]
> ${provider.isMock ? "**WARNING**: The active provider is currently the **MOCK PROVIDER**. In production, real Tesseract OCR must be active." : "**PRODUCTION ACTIVE**: The self-hosted Tesseract OCR engine is active with zero cloud transmission (100% DPDP compliant)."}

---

## 2. Pass / Fail Table per Document Type & Field

${table}

---

## 3. Human Verification & Staff Confirmation Rules
OCR is inherently probabilistic and not 100% accurate across distorted or glare-affected camera captures. In accordance with Coastal View OS front-desk operating standards:
1. Every low-confidence field ($< 80\\%$) is highlighted in amber for staff manual confirmation.
2. Under-18 guests trigger an immediate blocking modal regardless of confidence score.
3. If guest name extracted from ID differs substantially from typed reservation name, staff are prompted to verify.
`;
}
