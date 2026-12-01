import sharp from "sharp";
import {
  ScanLabPipelineResult,
  QuadCorners,
  parseIdDocument,
  ParsedIdDocument
} from "@coastal-view/shared";
import {
  analyzeImageQuality,
  detectDocumentOutline,
  cropAndRectify,
  preprocessForOcr
} from "./image-preprocessor.js";
import { getActiveOcrProvider } from "./providers/provider-factory.js";

export interface ScanPipelineOptions {
  corners?: QuadCorners;
  forceMock?: boolean;
}

export class OcrService {
  /**
   * Executes the complete multi-stage ID scanning pipeline and returns
   * side-by-side diagnostic details with per-stage timing breakdown.
   */
  async processImage(
    rawBuffer: Buffer,
    options: ScanPipelineOptions = {}
  ): Promise<ScanLabPipelineResult> {
    const totalStart = Date.now();

    // 1. Raw Image Stage
    const metadata = await sharp(rawBuffer).metadata();
    const width = metadata.width || 0;
    const height = metadata.height || 0;
    const sizeBytes = rawBuffer.length;
    const mimeType = `image/${metadata.format || "jpeg"}`;
    const rawPreviewDataUrl = `data:${mimeType};base64,${rawBuffer.toString("base64")}`;

    // 2. Stage 2: Quality Check
    const qualityStart = Date.now();
    const qualityResult = await analyzeImageQuality(rawBuffer);
    const qualityMs = Date.now() - qualityStart;

    // 3. Stage 3: Outline & Contour Detection
    const outlineStart = Date.now();
    const outlineResult = await detectDocumentOutline(rawBuffer);
    const corners = options.corners || outlineResult.corners;
    const outlineMs = Date.now() - outlineStart;

    // 4. Stage 4: Crop & Perspective Rectification
    const cropStart = Date.now();
    const cropResult = await cropAndRectify(rawBuffer, corners);
    const cropMs = Date.now() - cropStart;

    // 5. Stage 5: Pre-processing for OCR
    const preprocStart = Date.now();
    const preprocResult = await preprocessForOcr(cropResult.croppedBuffer);
    const preprocMs = Date.now() - preprocStart;

    // 6. Stage 6: OCR Engine Recognition
    const ocrStart = Date.now();
    const ocrProvider = getActiveOcrProvider();
    const ocrOutput = await ocrProvider.recognize(preprocResult.preprocessedBuffer, "image/jpeg");
    const ocrMs = Date.now() - ocrStart;

    // 7. Stage 7: Specialized Document Parsing & Aadhaar Rejection
    const parseStart = Date.now();
    const parsedDocument: ParsedIdDocument = parseIdDocument(ocrOutput.text);
    const parseMs = Date.now() - parseStart;

    const totalMs = Date.now() - totalStart;

    return {
      stage1_raw: {
        width,
        height,
        sizeBytes,
        mimeType,
        previewDataUrl: rawPreviewDataUrl
      },
      stage2_quality: qualityResult,
      stage3_outline: {
        corners,
        detected: outlineResult.detected,
        confidence: outlineResult.confidence
      },
      stage4_cropped: {
        width: cropResult.width,
        height: cropResult.height,
        previewDataUrl: cropResult.previewDataUrl
      },
      stage5_preprocessed: {
        filtersApplied: preprocResult.filtersApplied,
        previewDataUrl: preprocResult.previewDataUrl
      },
      stage6_raw_ocr: {
        text: ocrOutput.text,
        wordCount: ocrOutput.words.length,
        words: ocrOutput.words.map(w => ({ text: w.text, confidence: w.confidence }))
      },
      stage7_parsed: parsedDocument,
      stage8_timings: {
        qualityMs,
        outlineMs,
        cropMs,
        preprocMs,
        ocrMs,
        parseMs,
        totalMs
      },
      activeOcrProvider: {
        name: ocrProvider.name,
        isMock: ocrProvider.isMock
      }
    };
  }
}

export const ocrService = new OcrService();
