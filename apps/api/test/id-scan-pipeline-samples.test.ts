import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { ocrService } from "../src/modules/ocr/ocr.service.js";

const candidates = [
  path.resolve(process.cwd(), "docs", "samples"),
  path.resolve(process.cwd(), "..", "..", "docs", "samples")
];
const SAMPLES_DIR = candidates.find(c => fs.existsSync(c)) || candidates[0];

describe("Pipeline Evaluation on docs/samples/", () => {
  it("processes Aadhaar card sample and triggers policy blocking gate", async () => {
    const file = path.join(SAMPLES_DIR, "aadhaar_card_front.jpg");
    expect(fs.existsSync(file)).toBe(true);

    const buf = fs.readFileSync(file);
    const result = await ocrService.processImage(buf);

    expect(result.stage7_parsed.documentType).toBe("aadhaar_blocked");
    expect(result.stage7_parsed.isAadhaarBlocked).toBe(true);
    expect(result.stage7_parsed.rejectionReason).toContain("Aadhaar card capture is not accepted");
  });

  it("processes Indian PAN Card sample and extracts verified fields", async () => {
    const file = path.join(SAMPLES_DIR, "pan_card_front_good.jpg");
    expect(fs.existsSync(file)).toBe(true);

    const buf = fs.readFileSync(file);
    const result = await ocrService.processImage(buf);

    expect(result.stage7_parsed.documentType).toBe("pan");
    expect(result.stage7_parsed.idNumber?.value).toBe("ABCDE1234F");
    expect(result.stage7_parsed.dob?.value).toBe("03/11/1983");
  });

  it("processes Indian Driving Licence sample and extracts DL number and DOB", async () => {
    const file = path.join(SAMPLES_DIR, "driving_licence_front_good.jpg");
    expect(fs.existsSync(file)).toBe(true);

    const buf = fs.readFileSync(file);
    const result = await ocrService.processImage(buf);

    expect(result.stage7_parsed.documentType).toBe("driving_licence");
    expect(result.stage7_parsed.idNumber?.value).toContain("WB0420110001823");
    expect(result.stage7_parsed.dob?.value).toBe("14/05/1990");
    expect(result.stage7_parsed.age?.value).toBeGreaterThan(18);
  });

  it("processes Voter ID (EPIC) sample and extracts EPIC number and DOB", async () => {
    const file = path.join(SAMPLES_DIR, "voter_id_front_good.jpg");
    expect(fs.existsSync(file)).toBe(true);

    const buf = fs.readFileSync(file);
    const result = await ocrService.processImage(buf);

    expect(result.stage7_parsed.documentType).toBe("voter_id");
    expect(result.stage7_parsed.idNumber?.value).toBe("WBZ1234567");
    expect(result.stage7_parsed.dob?.value).toBe("22/08/1995");
  });
});
