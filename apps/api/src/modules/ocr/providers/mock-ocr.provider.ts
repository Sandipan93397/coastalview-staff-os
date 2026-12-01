import { OcrProvider, OcrEngineResult } from "./ocr-provider.interface.js";

/**
 * Mock OCR Provider for tests and offline development only.
 * Throws an explicit error if activated in production.
 */
export class MockOcrProvider implements OcrProvider {
  readonly name = "Mock OCR Provider (SIMULATED - DEV ONLY)";
  readonly isMock = true;

  constructor() {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "CRITICAL SECURITY / AUDIT VIOLATION: MockOcrProvider cannot be activated in production environment."
      );
    }
  }

  async recognize(imageBuffer: Buffer, mimeType?: string): Promise<OcrEngineResult> {
    const start = Date.now();
    
    // Check if buffer contains recognizable text or fallback
    const textSample = `
REPUBLIC OF INDIA PASSPORT
P<INDMILLER<<DAVID<<<<<<<<<<<<<<<<<<<<<<<<<<
Z889911224IND8202118M3202115<<<<<<<<<<<<<<06
    `.trim();

    return {
      text: textSample,
      words: textSample.split(/\s+/).map(w => ({
        text: w,
        confidence: 0.99
      })),
      confidence: 0.99,
      providerName: this.name,
      rawDurationMs: Date.now() - start
    };
  }
}
