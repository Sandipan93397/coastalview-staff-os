import { createWorker, Worker } from "tesseract.js";
import { OcrProvider, OcrEngineResult, OcrEngineWord } from "./ocr-provider.interface.js";

/**
 * Self-Hosted Tesseract OCR Provider
 * 100% On-Premise, zero external cloud transmission.
 * Fully compliant with DPDP Act 2023.
 */
export class TesseractOcrProvider implements OcrProvider {
  readonly name = "Tesseract OCR (Self-Hosted)";
  readonly isMock = false;

  private languages: string;

  constructor(languages = "eng") {
    this.languages = languages;
  }

  async recognize(imageBuffer: Buffer, mimeType = "image/jpeg"): Promise<OcrEngineResult> {
    const start = Date.now();
    let worker: Worker | null = null;

    try {
      worker = await createWorker(this.languages);
      const ret = await worker.recognize(imageBuffer);
      const duration = Date.now() - start;

      const words: OcrEngineWord[] = ((ret.data as any).words || []).map((w: any) => ({
        text: w.text,
        confidence: Math.round(((w.confidence || 0) / 100) * 100) / 100,
        bbox: w.bbox ? {
          x0: w.bbox.x0,
          y0: w.bbox.y0,
          x1: w.bbox.x1,
          y1: w.bbox.y1
        } : undefined
      }));

      const overallConfidence =
        Math.round(((ret.data.confidence || 0) / 100) * 100) / 100;

      return {
        text: ret.data.text || "",
        words,
        confidence: overallConfidence,
        providerName: `${this.name} [langs: ${this.languages}]`,
        rawDurationMs: duration
      };
    } catch (err: any) {
      console.error("[TesseractOcrProvider] Recognition failed:", err);
      throw new Error(`Tesseract OCR processing failed: ${err.message || String(err)}`);
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {
          // ignore cleanup errors
        }
      }
    }
  }
}
