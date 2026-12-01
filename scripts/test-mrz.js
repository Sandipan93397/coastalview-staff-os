import fs from "fs";
import { ocrService } from "../apps/api/dist/modules/ocr/ocr.service.js";

async function test() {
  const buf = fs.readFileSync("docs/samples/passport_front_good.jpg");
  const res = await ocrService.processImage(buf);
  console.log("Stage 6 OCR text:\n", res.stage6_raw_ocr.text);
  console.log("Stage 7 Doc Type:\n", res.stage7_parsed.documentTypeLabel);
  console.log("Stage 7 Parsed Name:\n", res.stage7_parsed.name);
  console.log("Stage 7 Parsed Passport:\n", res.stage7_parsed.passportNumber);
  console.log("Stage 7 Parsed DOB:\n", res.stage7_parsed.dob);
}

test();
