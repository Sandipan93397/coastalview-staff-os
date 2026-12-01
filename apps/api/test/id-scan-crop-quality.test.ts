import { describe, it, expect } from "vitest";
import sharp from "sharp";
import {
  analyzeImageQuality,
  computeLaplacianVariance,
  cropAndRectify,
  preprocessForOcr
} from "../src/modules/ocr/image-preprocessor.js";

describe("Image Quality Gate & Auto-Crop Robustness", () => {
  it("detects blurry images via Laplacian variance threshold", async () => {
    // Generate a completely flat/smooth blurred image (zero variance)
    const smoothBuf = await sharp({
      create: {
        width: 600,
        height: 400,
        channels: 3,
        background: { r: 128, g: 128, b: 128 }
      }
    })
      .jpeg()
      .toBuffer();

    const result = await analyzeImageQuality(smoothBuf);
    expect(result.isBlurry).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.messages).toContain("Too blurry. Hold steady.");
  });

  it("detects underexposed / dark images", async () => {
    // Very dark image: RGB (20, 20, 20)
    const darkBuf = await sharp({
      create: {
        width: 600,
        height: 400,
        channels: 3,
        background: { r: 20, g: 20, b: 20 }
      }
    })
      .jpeg()
      .toBuffer();

    const result = await analyzeImageQuality(darkBuf);
    expect(result.isTooDark).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.messages).toContain("Too dark. Move to better light.");
  });

  it("detects severe specular glare over card body", async () => {
    // White saturated highlight block occupying 15% of the image
    const glareSvg = `
      <svg width="600" height="400">
        <rect width="600" height="400" fill="#334155"/>
        <rect x="200" y="100" width="200" height="150" fill="#ffffff"/>
      </svg>
    `;
    const glareBuf = await sharp(Buffer.from(glareSvg)).jpeg().toBuffer();

    const result = await analyzeImageQuality(glareBuf);
    expect(result.hasGlare).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.messages).toContain("Glare detected. Tilt the card slightly.");
  });

  it("handles skewed, rotated, or cut-off images without crashing", async () => {
    // Create an arbitrary rotated image
    const skewedBuf = await sharp({
      create: {
        width: 500,
        height: 350,
        channels: 3,
        background: { r: 180, g: 190, b: 200 }
      }
    })
      .rotate(45, { background: "#000000" })
      .jpeg()
      .toBuffer();

    // 1. Quality check must not crash
    const quality = await analyzeImageQuality(skewedBuf);
    expect(quality).toBeDefined();

    // 2. Crop & rectify must not crash
    const crop = await cropAndRectify(skewedBuf);
    expect(crop.width).toBe(856);
    expect(crop.height).toBe(540);
    expect(crop.croppedBuffer.length).toBeGreaterThan(0);

    // 3. Preprocessing must not crash
    const preproc = await preprocessForOcr(crop.croppedBuffer);
    expect(preproc.preprocessedBuffer.length).toBeGreaterThan(0);
    expect(preproc.filtersApplied.length).toBeGreaterThan(0);
  });
});
