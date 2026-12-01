import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { MockOcrProvider } from "../src/modules/ocr/providers/mock-ocr.provider.js";
import { TesseractOcrProvider } from "../src/modules/ocr/providers/tesseract-ocr.provider.js";
import { getActiveOcrProvider } from "../src/modules/ocr/providers/provider-factory.js";
import { detectAadhaar, parseIdDocument } from "@coastal-view/shared";

describe("Production OCR Provider Guard & Aadhaar Compliance Gate", () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it("regression guard: fails if MockOcrProvider is instantiated in production", () => {
    process.env.NODE_ENV = "production";

    expect(() => {
      new MockOcrProvider();
    }).toThrowError(/CRITICAL SECURITY \/ AUDIT VIOLATION: MockOcrProvider cannot be activated in production/);
  });

  it("defaults to self-hosted Tesseract OCR engine with zero cloud transmission", () => {
    delete process.env.OCR_PROVIDER;
    const provider = getActiveOcrProvider();
    expect(provider).toBeInstanceOf(TesseractOcrProvider);
    expect(provider.isMock).toBe(false);
  });

  describe("Aadhaar Legal Compliance Rejection Gate", () => {
    it("detects Aadhaar card keywords in English and Indian scripts", () => {
      expect(detectAadhaar("Government of India Unique Identification Authority of India")).toBe(true);
      expect(detectAadhaar("Mera Aadhaar Meri Pehchan")).toBe(true);
      expect(detectAadhaar("भारत सरकार आधार")).toBe(true);
      expect(detectAadhaar("ইউনিক আইডেন্টিফিকেশন")).toBe(true);
      expect(detectAadhaar("5432 1098 7654")).toBe(true); // 12-digit spaced pattern
    });

    it("does NOT trigger Aadhaar detector on Voter ID, DL, or Passport numbers", () => {
      expect(detectAadhaar("DL-WB-0420110001823")).toBe(false);
      expect(detectAadhaar("WBZ1234567")).toBe(false);
      expect(detectAadhaar("Z88991122")).toBe(false);
      expect(detectAadhaar("ABCDE1234F")).toBe(false);
    });

    it("halts processing and returns AADHAAR_BLOCKED policy notice", () => {
      const aadhaarText = "Unique Identification Authority of India 5432 1098 7654 Suresh Kumar";
      const result = parseIdDocument(aadhaarText);

      expect(result.documentType).toBe("aadhaar_blocked");
      expect(result.isAadhaarBlocked).toBe(true);
      expect(result.rejectionReason).toContain("Aadhaar card capture is not accepted under current hotel compliance policy");
      // Never populates PII fields for Aadhaar
      expect(result.idNumber).toBeUndefined();
      expect(result.dob).toBeUndefined();
    });
  });
});
