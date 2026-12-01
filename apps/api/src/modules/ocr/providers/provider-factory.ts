import { OcrProvider } from "./ocr-provider.interface.js";
import { TesseractOcrProvider } from "./tesseract-ocr.provider.js";
import { MockOcrProvider } from "./mock-ocr.provider.js";

let cachedProvider: OcrProvider | null = null;

export function getActiveOcrProvider(): OcrProvider {
  if (cachedProvider) return cachedProvider;

  const providerType = (process.env.OCR_PROVIDER || "tesseract").toLowerCase();

  if (providerType === "mock") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Cannot activate Mock OCR provider in production!");
    }
    cachedProvider = new MockOcrProvider();
  } else {
    // Default to self-hosted Tesseract with configurable language packs
    const langs = process.env.OCR_LANGUAGES || "eng";
    cachedProvider = new TesseractOcrProvider(langs);
  }

  return cachedProvider;
}

export function setActiveOcrProviderForTesting(provider: OcrProvider | null) {
  cachedProvider = provider;
}
