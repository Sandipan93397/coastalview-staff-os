/**
 * OCR Provider Engine Interface
 */

export interface OcrEngineWord {
  text: string;
  confidence: number; // 0.0 to 1.0
  bbox?: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };
}

export interface OcrEngineResult {
  text: string;
  words: OcrEngineWord[];
  confidence: number;
  providerName: string;
  rawDurationMs: number;
}

export interface OcrProvider {
  readonly name: string;
  readonly isMock: boolean;
  recognize(imageBuffer: Buffer, mimeType?: string): Promise<OcrEngineResult>;
}
