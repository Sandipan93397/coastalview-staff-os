/**
 * Core OCR & Document Scanning Type Definitions
 * Coastal View OS — Stage 2 / Check-in & Pre-arrival
 */

export type OcrDocumentType =
  | "passport"
  | "driving_licence"
  | "voter_id"
  | "pan"
  | "aadhaar_blocked"
  | "unknown";

export interface Point2D {
  x: number;
  y: number;
}

export type QuadCorners = [Point2D, Point2D, Point2D, Point2D]; // [TL, TR, BR, BL]

export interface QualityCheckResult {
  passed: boolean;
  blurScore: number;
  isBlurry: boolean;
  meanLuminance: number;
  isTooDark: boolean;
  isTooBright: boolean;
  glareRatio: number;
  hasGlare: boolean;
  frameFillRatio: number;
  isTooSmall: boolean;
  messages: string[];
}

export interface ParsedField<T = string> {
  value: T;
  confidence: number; // 0.0 to 1.0
  source: "from ID" | "typed";
  isLowConfidence: boolean;
  rawText?: string;
}

export interface ParsedIdDocument {
  documentType: OcrDocumentType;
  documentTypeLabel: string;
  name?: ParsedField<string>;
  dob?: ParsedField<string>; // dd/mm/yyyy
  age?: ParsedField<number>;
  sex?: ParsedField<"Male" | "Female" | "Other">;
  nationality?: ParsedField<string>;
  idNumber?: ParsedField<string>;
  idNumberMasked?: string;
  address?: ParsedField<string>;
  expiryDate?: ParsedField<string>;
  fatherOrSpouseName?: ParsedField<string>;
  
  // Specific to Passports
  passportNumber?: ParsedField<string>;
  mrzValid?: boolean;
  mrzLines?: string[];

  // Aadhaar rejection notice
  isAadhaarBlocked?: boolean;
  rejectionReason?: string;

  // General audit
  rawText: string;
  overallConfidence: number;
  lowConfidenceFields: string[];
}

export interface ScanLabPipelineResult {
  stage1_raw: {
    width: number;
    height: number;
    sizeBytes: number;
    mimeType: string;
    previewDataUrl?: string;
  };
  stage2_quality: QualityCheckResult;
  stage3_outline: {
    corners: QuadCorners;
    detected: boolean;
    confidence: number;
  };
  stage4_cropped: {
    width: number;
    height: number;
    previewDataUrl?: string;
  };
  stage5_preprocessed: {
    filtersApplied: string[];
    previewDataUrl?: string;
  };
  stage6_raw_ocr: {
    text: string;
    wordCount: number;
    words: {
      text: string;
      confidence: number;
    }[];
  };
  stage7_parsed: ParsedIdDocument;
  stage8_timings: {
    qualityMs: number;
    outlineMs: number;
    cropMs: number;
    preprocMs: number;
    ocrMs: number;
    parseMs: number;
    totalMs: number;
  };
  activeOcrProvider: {
    name: string;
    isMock: boolean;
    version?: string;
  };
}

export interface ExpectedSampleFieldMap {
  fileName: string;
  documentType: OcrDocumentType;
  expectedName?: string;
  expectedDob?: string; // dd/mm/yyyy
  expectedIdNumber?: string;
  expectedNationality?: string;
  expectedSex?: "Male" | "Female" | "Other";
  shouldBlockAadhaar?: boolean;
  conditionNotes?: string; // e.g. "poor lighting", "good lighting", "glare"
}

export interface SampleReportRow {
  fileName: string;
  documentType: string;
  condition: string;
  detectedType: string;
  typeMatch: boolean;
  nameExpected: string;
  nameExtracted: string;
  nameConfidence: number;
  namePass: boolean;
  dobExpected: string;
  dobExtracted: string;
  dobConfidence: number;
  dobPass: boolean;
  idNumberExpected: string;
  idNumberExtracted: string;
  idNumberConfidence: number;
  idNumberPass: boolean;
  status: "PASS" | "FAIL" | "BLOCKED" | "MANUAL_REVIEW";
  latencyMs: number;
  notes: string;
}
