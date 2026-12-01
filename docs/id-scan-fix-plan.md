# ID Scanning, Auto-Crop, and Detail Extraction Fix Plan

**Document:** `docs/id-scan-fix-plan.md`  
**Status:** DRAFT — AWAITING USER "GO" BEFORE EXECUTION  
**Target System:** Coastal View OS (Front Desk Check-in, Guest Portal & Staff Android Mobile)  
**Author:** AI Engineering Team  
**Date:** 2026-11-28  

---

## 1. Executive Summary & Root Cause Analysis

The current ID scanning and detail extraction pipeline fails to function in real-world scenarios. A complete code audit was conducted across `apps/api`, `apps/web`, and `packages/shared`. Below is the root cause analysis with concrete codebase evidence for each failure:

### 1.1 Root Cause of Detail Extraction & Auto-Fetching Failure
* **Hardcoded Mock Backend**: In [apps/api/src/modules/checkin/checkin.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/checkin/checkin.router.ts#L43-L115), the endpoint `POST /api/v1/checkin/scan-id` completely ignores the incoming image payload (`imageData` and `croppedImageData`). It selects a random hardcoded mock profile (`mockOCRProfiles`: "Rahul Sen", "Anita Roy", "David Miller", "Imran Khan") and returns it.
* **Client-side Mock in Guest Portal**: In [apps/web/src/pages/PreArrivalGuestPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/PreArrivalGuestPage.tsx#L97-L106), `handleCapture()` assigns static mock profiles based on array index (`mockOCRProfiles[index % mockOCRProfiles.length]`), completely bypassing any actual OCR engine or image processing.
* **Synthetic DB Keys**: In [apps/api/src/db/client.ts](file:///c:/Hotelstaffmanagment/apps/api/src/db/client.ts#L4793-L4819), `submitPreArrivalGuestData()` assigns a random synthetic ID (`"WB" + Math.floor(...)`) and hardcodes `ocr_confidence: 0.95`.
* **Zero Real OCR Engine**: There is currently no OCR provider (neither Tesseract, PaddleOCR, nor Cloud Vision) installed or wired into the application.

### 1.2 Root Cause of Auto-Crop Failure
* **Static Hardcoded Corners**: In [apps/web/src/components/ui/CameraScanner.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/components/ui/CameraScanner.tsx#L41-L46), the corner handles are hardcoded to static relative coordinates:
  ```ts
  const [corners, setCorners] = useState<Point[]>([
    { x: 0.1, y: 0.15 }, // Top-Left
    { x: 0.9, y: 0.15 }, // Top-Right
    { x: 0.9, y: 0.85 }, // Bottom-Right
    { x: 0.1, y: 0.85 }  // Bottom-Left
  ]);
  ```
  There is **zero edge detection, contour finding, Canny filtering, or quadrilateral detection**.
* **No Deskew or Orientation Correction**: The crop logic does not check or correct for card tilt, skew, or 90°/180° rotation. If a user holds a card vertically or upside-down, it is neither detected nor rotated.
* **No Computer Vision Engine**: Neither OpenCV.js nor any server-side CV module is currently loaded or utilized.

### 1.3 Root Cause of Camera Capture Failure
* **No Pre-Capture Quality Gate**: In [apps/web/src/components/ui/CameraScanner.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/components/ui/CameraScanner.tsx#L126-L143), `captureFrame()` simply captures whatever pixels are in the `<video>` element on click. There are no checks for:
  - Blur (Laplacian variance)
  - Glare / overexposure (high specular saturation)
  - Darkness / underexposure (low luma mean)
  - Card bounding box fill ratio (< 60% of frame)
* **No Auto-Capture**: Users are forced to manually press "Capture Document" while holding an ID card with one hand and their device with the other. There is no document stability detection.
* **Sub-optimal Camera Constraints**: Camera stream requests basic ideal dimensions without requesting continuous focus mode (`focusMode: "continuous"`) or handling photo capabilities via modern `ImageCapture` APIs.
* **Missing EXIF Orientation Handling**: File uploads from iOS/Android camera rolls can be rotated by 90° or 270° due to EXIF metadata, which is not normalized before processing.

---

## 2. OCR Provider Options & Legal Analysis

To replace the mock OCR engine while adhering to privacy and Indian data protection regulations:

| Provider | Type | Cost (per 1,000 scans) | Expected Accuracy | Latency | Privacy & DPDP Compliance | Multilingual Support |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tesseract.js / Tesseract v5 (Self-Hosted)** | Local / Serverless Node/WASM | **\$0.00** (Free, Open Source) | 85% – 92% (High with pre-processing) | 800ms – 1800ms | **100% On-Premise**; Zero external transmission. Fully compliant with DPDP Act 2023. | Excellent (eng + hin + ben traineddata) |
| **PaddleOCR (Self-Hosted Python Service)** | Local / Container | **\$0.00** (Free, Open Source) | 92% – 96% | 500ms – 1200ms | **100% On-Premise**; Zero external transmission. Requires Python runtime container. | High accuracy across Indian scripts & orientation angles |
| **Google Cloud Vision API** | Cloud API | **\$1.50** | 96% – 99% | 400ms – 800ms | **Third-party transfer**: PII sent to Google cloud endpoints. Requires explicit guest consent under DPDP. `TODO: CONFIRM WITH LAWYER` | Full multilingual script recognition |
| **Azure Document Intelligence** | Cloud API | **\$10.00 – \$50.00** | 95% – 98% | 800ms – 1500ms | **Third-party transfer**: Requires guest consent and DPDP compliance review. `TODO: CONFIRM WITH LAWYER` | Standard prebuilt ID models (optimized for US/EU, partial India) |

### Provider Strategy:
1. **Default & Primary**: Self-hosted Tesseract with pre-processing pipeline (grayscale, CLAHE contrast, bilateral denoise, unsharp mask, and 1600px normalization) and language packs for `eng`, `hin`, and `ben`.
2. **Architecture**: Implement a strict `OcrProvider` interface in `apps/api/src/modules/ocr/providers/`:
   ```ts
   export interface OcrProvider {
     readonly name: string;
     readonly isMock: boolean;
     recognize(imageBuffer: Buffer, mimeType: string): Promise<OcrEngineResult>;
   }
   ```
3. **Legal Compliance Notice**:
   > [!IMPORTANT]
   > `TODO: CONFIRM WITH LAWYER` — Transmission of government-issued identification cards (Passports, Driving Licences, Voter IDs) to third-party cloud APIs (Google Cloud Vision / Azure) requires explicit, informed guest consent and a Data Processing Agreement under the Digital Personal Data Protection (DPDP) Act 2023. Coastal View OS defaults to the **self-hosted local OCR engine** to ensure zero PII leaves the on-premise hotel server.

---

## 3. Step 1: Scan Lab Diagnostic Tool (`/dev/scan-lab`)

### 3.1 Purpose & Feature Flag
Build a dedicated diagnostic page `/dev/scan-lab` enabled only when:
`process.env.FEATURE_SCAN_LAB === "true"` or `import.meta.env.DEV === true`. In production builds with the flag disabled, it redirects to `/` or returns 404.

### 3.2 UI & Diagnostic Pipeline Layout
The Scan Lab will allow uploading any test image or capturing directly from the camera and will render an 8-column side-by-side diagnostic workbench:

1. **Stage 1: Raw Image**: Original capture with dimensions, file size, and EXIF orientation metadata.
2. **Stage 2: Quality Gate Metrics**:
   - Laplacian Variance (Blur score): e.g., `Score: 142.5` (`Threshold >= 100` -> PASS).
   - Mean Luminance / Exposure: e.g., `Mean: 138` (`Range 50–220` -> PASS).
   - Glare Saturation Ratio: e.g., `Glare: 1.2%` (`Threshold < 5%` -> PASS).
   - Card Aspect Ratio & Frame Fill: e.g., `Aspect: 1.58, Fill: 68%` -> PASS.
3. **Stage 3: Card Outline & Corner Detection**:
   - Visual canvas overlay showing detected quadrilateral contours and corner coordinates `[(x0,y0), (x1,y1), (x2,y2), (x3,y3)]`.
4. **Stage 4: Cropped & Straightened (Rectified)**:
   - Deskewed perspective-corrected 4-point warp output (calibrated to 856x540 ID-1 standard or 3:2 passport).
5. **Stage 5: Pre-processed Image**:
   - Contrast-enhanced (CLAHE), thresholded/grayscale, sharpened image passed to OCR.
6. **Stage 6: Raw OCR Text & Word Confidences**:
   - Line-by-line OCR output with word-level confidence tags and bounding boxes.
7. **Stage 7: Parsed Fields & Confidence**:
   - Document Type detected (Passport / Driving Licence / Voter ID / PAN / Aadhaar-Rejected).
   - Extracted Name (Confidence %, Source: "from ID").
   - Extracted Date of Birth (Confidence %, Source: "from ID").
   - Computed Age as of IST Check-in Date.
   - Extracted ID Number (Confidence %, Masked display).
   - Document-specific fields (e.g. Passport MRZ check-digit validity, expiry, nationality).
8. **Stage 8: Performance Benchmarks**:
   - Stage-by-stage execution latency (Quality check: X ms, Auto-crop: Y ms, Pre-processing: Z ms, OCR: W ms, Parser: K ms, Total: T ms).
   - **Active Provider Status**: Prominently displays `Provider: Tesseract.js (Local)` or `Provider: Mock (SIMULATION ONLY - NOT FOR PROD)`.

### 3.3 Sample Evaluation & Test Report Generation
* Create directory `docs/samples/` with ground-truth schema `docs/samples/sample-index.json`.
* The user will provide sample images (Driving Licence, Voter ID, Passport, PAN, front & back, good & poor lighting).
* Scan Lab will provide a "Run All Samples" diagnostic runner that executes the entire batch through the pipeline and writes `docs/id-scan-report.md` containing a Pass/Fail accuracy table by document type and field.

---

## 4. Step 2: Camera Capture & Real-Time Quality Gate

### 4.1 Camera Initialization & Mobile Optimization
* **Immediate Startup**: Automatically start the camera upon modal open.
* **Default Facing Mode**: `facingMode: { ideal: "environment" }` (rear camera on mobile devices).
* **Resolution Request**: `{ width: { ideal: 1920, min: 1280 }, height: { ideal: 1080, min: 720 } }`.
* **Focus Constraints**: Request `{ advanced: [{ focusMode: "continuous" }] }` where supported.
* **Controls**:
  - Camera switch button (Rear / Front).
  - Torch toggle (where `track.getCapabilities().torch` is supported).
  - Manual capture button (always available).
  - File upload / Gallery picker fallback (with `accept="image/*"`).
* **Clear User Notifications**: Handle `NotAllowedError` ("Camera permission denied. Please allow camera access in browser settings or upload a photo."), `NotFoundError` ("No camera found."), and non-HTTPS insecure context warnings.

### 4.2 Real-Time Quality Gate Pipeline
Before capturing or accepting an upload, run the frame through a lightweight HTML5 Canvas quality analyzer:

```
[Camera Stream Frame] ──> [Downscale to 640x360 Analysis Canvas]
                                  │
      ┌───────────────────────────┼───────────────────────────┐
      ▼                           ▼                           ▼
[Laplacian Blur Check]   [Luminance / Glare Check]   [Contour Fill Check]
  Var(Laplacian) < 80       Mean Luma < 45 (Dark)       Contour Area < 40%
  -> "Too blurry.           Mean Luma > 230 (Bright)    -> "Move closer."
      Hold steady."         Sat Pixels > 6% (Glare)
                            -> "Glare. Tilt card."
```

* **Blur Detection**: Convert frame to grayscale, compute discrete 3x3 Laplacian kernel, calculate variance $\sigma^2 = \frac{1}{N}\sum(L_i - \mu)^2$. Reject if $\sigma^2 < 80$.
* **Exposure & Glare Check**:
  - Too dark: Mean luma $< 45$.
  - Too bright: Mean luma $> 230$.
  - Glare: Saturated highlight pixels ($RGB > 250$) clustering in $> 6\%$ of the card area.
* **Actionable On-Screen Feedback**: Show clear, direct pill alerts:
  - *"Too blurry. Hold steady."*
  - *"Glare detected. Tilt the card slightly."*
  - *"Too dark. Move to better light or turn on torch."*
  - *"Move closer. Document must fill framing guide."*

### 4.3 Auto-Capture Logic
* When all quality gate metrics pass AND a valid rectangular document contour is detected consistently within the framing guide for **1.0 second (approx. 15 consecutive frames)**, trigger automatic capture with an audio/visual shutter indicator.
* Provide an immediate "Manual Capture" button so the user is never blocked if auto-capture does not trigger.
* **EXIF Orientation Normalization**: On file upload, read EXIF tags (tag `0x0112`) using HTML canvas transformations to rotate 90°/180°/270° before entering the pipeline.

---

## 5. Step 3: Auto-Crop & Perspective Rectification

### 5.1 Document Outline Detection
* **Technology**: Utilize OpenCV.js in the browser (using a dedicated Web Worker to prevent UI thread freezing) with a pure server-side fallback (`sharp` + contour detection) if client-side WASM is unsupported:
  1. Downsample image to 800px width for fast edge detection.
  2. Convert to grayscale & apply Gaussian blur (5x5, $\sigma=1.2$).
  3. Apply Canny edge detection (thresholds 50, 150) followed by morphological dilation.
  4. Find external contours (`cv.findContours`).
  5. Approximate contours with polygon curves (`cv.approxPolyDP` with $\epsilon = 0.02 \times \text{perimeter}$).
  6. Filter for convex quadrilaterals (4 vertices) with an aspect ratio matching ID cards (1.4 – 1.6) or Passports (1.3 – 1.5) occupying at least 30% of the image area.
  7. Sort corner vertices: Top-Left, Top-Right, Bottom-Right, Bottom-Left.

### 5.2 Interactive Draggable Corner Handles
* **Never Block the User**: The 4 detected corners are immediately rendered onto an interactive canvas overlay with 4 large, touch-friendly draggable handles (TL, TR, BR, BL).
* If auto-detection fails or confidence is low, initialize default corners to the framing guide (10% margin) and display: *"Adjust corners to fit your card, then tap Confirm."*
* The user can freely drag any handle to correct the quadrilateral.
* Live preview thumbnail shows the rectified crop updated on handle movement.

### 5.3 Perspective Rectification & Deskew
* Apply 4-point perspective warp (`cv.warpPerspective` or Canvas 2D bilinear subdivision):
  - Map the selected polygon $[TL, TR, BR, BL]$ to a canonical destination rectangle:
    - ID-1 Cards (DL, Voter ID, PAN): $856 \times 540$ pixels.
    - Passports: $1000 \times 700$ pixels.
* **Orientation Detection**: Check text orientation (0°, 90°, 180°, 270°) by evaluating horizontal vs vertical projection profiles or OCR confidence pass. Rotate if necessary.

### 5.4 Dual Storage in Private ID Vault
* Both the **unaltered original capture** and the **rectified cropped document** are saved to the secure private vault:
  - Original: `vault/stays/{date}/{room}_{guestId}_raw.jpg`
  - Cropped: `vault/stays/{date}/{room}_{guestId}_cropped.jpg`
* OCR is executed exclusively on the **cropped and straightened image**.

---

## 6. Step 4: Text Extraction & Document Parsers

### 6.1 Image Pre-Processing Pipeline
Before feeding the cropped image into the OCR engine:
1. **Grayscale Conversion**: Eliminate color noise and background hologram interference.
2. **Upscale**: Rescale image so the longer dimension is approx. 1600 pixels (optimal resolution for Tesseract text height: 30–35 pixels per character).
3. **Contrast Adjustment (CLAHE)**: Contrast Limited Adaptive Histogram Equalization to balance dark and light card regions.
4. **Sharpening & Bilateral Filter**: Remove high-frequency camera noise while preserving sharp font edges.
5. **Otsu Binarization (selective)**: For MRZ line extraction at the bottom of passports.

### 6.2 Document Type Classification
Classify document type using keyword clustering and structural layout:
* **Passport**: Detect MRZ chevron patterns (`P<IND`, `P<`, `<<<`) in bottom 20% of image.
* **Driving Licence**: Detect keywords ("DRIVING LICENCE", "UNION OF INDIA", "DL No", "TRANSPORT", "FORM 7", "लाइसेंस", "লাইসেন্স").
* **Voter ID (EPIC)**: Detect keywords ("ELECTION COMMISSION OF INDIA", "ELECTOR PHOTO IDENTITY CARD", "EPIC", "निर्वाचन आयोग", "নির্বাচন কমিশন").
* **PAN Card**: Detect keywords ("INCOME TAX DEPARTMENT", "GOVT. OF INDIA", "Permanent Account Number Card", "आयकर विभाग").
* **Aadhaar Rejection Gate**:
  > [!WARNING]
  > If keywords "Aadhaar", "UIDAI", "Unique Identification", "आधार", "ইউনিক", or a 12-digit spaced number pattern (`\d{4}\s\d{4}\s\d{4}`) are detected, **HALT OCR PROCESSING IMMEDIATELY**.
  > Return status: `AADHAAR_REJECTED`.
  > User message: *"Aadhaar card capture is not accepted under current hotel compliance policy (pending legal advice). Please request a Driving Licence, Voter ID, or Passport from the guest."*

### 6.3 Specialized Parsers

#### A. Passport Parser (ICAO Doc 9303 MRZ Engine)
* Extract bottom two 44-character lines (TD3) or three 30-character lines (TD1).
* Parse:
  - Document Code (e.g. `P` or `P<`)
  - Issuing State / Nationality (e.g. `IND`)
  - Name: `SURNAME<<GIVEN<NAMES<<<`
  - Passport Number (9 alphanumeric characters) + Check Digit
  - Date of Birth (`YYMMDD`) + Check Digit + Centenary resolution
  - Sex (`M`, `F`, `<`)
  - Expiration Date (`YYMMDD`) + Check Digit
* **ICAO 9303 Check Digit Algorithm**:
  - Weight sequence: `7, 3, 1, 7, 3, 1...`
  - Modulo 10 verification. If check digit fails, mark field as `low_confidence` and flag for staff manual review.

#### B. Driving Licence Parser
* **ID Number Regex**: Matches all Indian state formats:
  - Standard: `^[A-Z]{2}[0-9]{2}[ -]?[0-9]{4}[ -]?[0-9]{7}$`
  - Legacy/State formats: `^[A-Z]{2}[- /]?[0-9]{13,15}$`
* **Label Matching** (Multilingual):
  - Name: `(?:Name|Holder's Name|नाम|নাম)[\s:]+([A-Z\s.]{3,40})`
  - DOB: `(?:DOB|Date of Birth|जन्म तिथि|জন্মতারিখ)[\s:]+([0-9]{2}[/-][0-9]{2}[/-][0-9]{4})`
  - Father's/Husband's Name: `(?:S/D/W of|Father's Name|पिता का नाम)[\s:]+([A-Z\s.]{3,40})`

#### C. Voter ID (EPIC) Parser
* **ID Number Regex**: Standard 3-letter alphanumeric prefix followed by 7 digits:
  - `^[A-Z]{3}[0-9]{7}$` (e.g., `WB/01/001/000123` or `WBF1234567`, `XCG1234567`)
* **Label Matching**:
  - Name: `(?:Elector's Name|Name|नाम|নাম)[\s:]+([A-Z\s.]{3,40})`
  - DOB/Age: `(?:DOB|Date of Birth|Age as on|आयु|বয়স)[\s:]+([0-9]{2}[/-][0-9]{2}[/-][0-9]{4}|\d{2})`

#### D. PAN Card Parser
* **ID Number Regex**: Strict 10-character alphanumeric syntax:
  - `^[A-Z]{5}[0-9]{4}[A-Z]$` (4th character must be 'P' for individual).
* **Label Matching**:
  - Name: Line immediately below "INCOME TAX DEPARTMENT" or preceding Father's Name.
  - Father's Name: Line preceding DOB.
  - Date of Birth: Strict `DD/MM/YYYY`.

### 6.4 Date Normalization & IST Age Calculation
* Convert any extracted date representation (`DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`, `YYYY-MM-DD`, `DD Mon YYYY`) into canonical `DD/MM/YYYY`.
* **Validation**:
  - Date must be a real calendar day (e.g. reject Feb 30).
  - Date cannot be in the future.
  - Calculated age must be plausible (between 1 and 120 years).
* **Age Calculation**: Calculated relative to check-in date in Indian Standard Time (IST, UTC+5:30), accounting for same-day birthdays.

### 6.5 Confidence Scoring & Staff Review Policy
* Every extracted field returns:
  ```ts
  {
    value: string;
    confidence: number; // 0.0 to 1.0
    source: "from ID" | "typed";
    isLowConfidence: boolean;
  }
  ```
* **Threshold**: Any field with confidence $< 0.80$ is flagged as `isLowConfidence: true`.
* **Zero Invention**: If a field cannot be matched with confidence, it is left empty or marked unverified. The system never invents fake names or dates.
* **Name Mismatch Warning**: If guest name was already typed (e.g., "Suman Chatterjee") and OCR extracts a significantly different name (Levenshtein distance similarity $< 0.65$), show a dialog asking staff:
  - *Keep typed name: "Suman Chatterjee"*
  - *Use scanned ID name: "Soumen Chatterjee"*

---

## 7. Step 5: UI Integration & Staff Workflows

### 7.1 Check-In Page & Guest Row Updates
* **Visual Thumbnail**: Display the rectified cropped ID photo thumbnail next to each guest occupant row.
* **Field Badging**: Show a green badge `[✓ from ID]` beside fields successfully populated by OCR.
* **Low Confidence Highlighting**: Fields below confidence threshold are outlined in amber with an `[Unconfirmed]` tag.
* **Quick Actions**:
  - `[Re-scan]`: Re-opens CameraScanner modal for this specific occupant.
  - `[Verify]`: Staff marks the document verified with one click.
  - `[View Original / Cropped]`: Modal to compare the raw capture against the cropped image and inspect raw OCR text for debugging.

### 7.2 Security & DPDP Compliance Controls
* **Masking**: ID numbers are displayed masked by default (e.g. `••••••••1823` or `DL•••••••001`). Staff can toggle reveal with audit logging.
* **Vault Access**: Images in the vault are accessed exclusively via short-lived signed URLs (15-minute expiry).
* **Audit Trail**: Every scan, crop modification, reveal, and verification action writes an immutable audit log entry in the database.
* **Under-18 Blocking Integration**: If the parsed date of birth produces an age $< 18$, immediately trigger the existing `Under18Modal` blocking alert requiring linked adult assignment.

---

## 8. Step 6: Test Strategy & Verification Plan

| Test Category | Test File | Target Coverage & Assertions |
| :--- | :--- | :--- |
| **Pipeline Samples** | `test/id-scan-pipeline.test.ts` | Runs every sample image in `docs/samples/` against expected fields in `sample-index.json`. Asserts name, DOB, ID number, and doc type match. |
| **Passport MRZ** | `test/mrz-parser.test.ts` | TD3 & TD1 parsing; valid check digits; corrupted check digit detection; OCR character substitution fixes (`O` vs `0`, `I` vs `1`). |
| **Date & Age Logic** | `test/date-age-ist.test.ts` | Validates multiple date formats, leap year dates, future date rejection, and exact birthday-today edge cases in IST. |
| **Crop & Quality** | `test/auto-crop-quality.test.ts` | Evaluates Laplacian blur threshold, glare detection on overexposed images, and ensures no crashes on skewed or cut-off cards. |
| **End-to-End Mobile** | `test/camera-scanner.spec.ts` | Playwright test on mobile viewport (390x844 iPhone 14) using a simulated virtual camera stream (`--use-fake-device-for-media-stream`). |
| **Production Guard** | `test/ocr-provider-guard.test.ts` | Regression test asserting that `MockOcrProvider` throws an exception if instantiated when `NODE_ENV === "production"`. |

---

## 9. Step-by-Step Implementation Roadmap

```mermaid
flowchart TD
    A["Step 1: Diagnostic Scan Lab (/dev/scan-lab) & Samples Directory"] --> B["Step 2: Camera Capture, Quality Gate & Auto-Capture"]
    B --> C["Step 3: Auto-Crop, Contour Detection & Perspective Warp"]
    C --> D["Step 4: OCR Engine (Tesseract/Paddle) & Specialized Parsers"]
    D --> E["Step 5: UI Integration (CheckInPage, GuestPortal, ID Vault)"]
    E --> F["Step 6: Automated Test Suite & docs/id-scan-report.md"]
```

### Phase 1: Diagnostic Scan Lab (`/dev/scan-lab`) & Benchmark Report
1. Initialize `docs/samples/` folder with sample index schema.
2. Build `/dev/scan-lab` page with 8-stage side-by-side diagnostic cards.
3. Add backend endpoint `/api/v1/dev/scan-lab/analyze` supporting single-image and batch sample processing.
4. Generate baseline `docs/id-scan-report.md` with active provider status (`Mock` vs `Real`).

### Phase 2: Camera Capture & Quality Gate Engine
1. Upgrade `CameraScanner.tsx` to request 1080p stream, continuous focus, and back camera by default.
2. Implement Canvas-based real-time quality analyzer (Laplacian blur, mean luminance, glare saturation ratio, frame fill ratio).
3. Add 1-second auto-capture trigger on detection stability.
4. Implement EXIF orientation normalizer for gallery uploads.

### Phase 3: Auto-Crop & Perspective Straightening
1. Implement OpenCV.js contour detection worker for ID card quadrilateral discovery.
2. Connect detected corners to the 4 draggable handles (`TL`, `TR`, `BR`, `BL`).
3. Implement perspective warp rectification to $856 \times 540$ ID-1 and passport dimensions.
4. Implement dual saving of original and cropped photos in the private ID vault.

### Phase 4: OCR Engine & Specialized Document Parsers
1. Create `apps/api/src/modules/ocr/` architecture with `OcrProvider` interface and self-hosted `TesseractOcrProvider` (eng + hin + ben).
2. Build image pre-processing pipeline (CLAHE, upscale, bilateral denoise, sharpen).
3. Implement document classifier (Passport, DL, Voter ID, PAN, Aadhaar-Blocked).
4. Build ICAO 9303 MRZ parser with check-digit validation.
5. Build regex/heuristic parsers for Indian DL, Voter ID, and PAN.
6. Build date normalizer and IST age calculator.

### Phase 5: UI & Security Hardening
1. Wire real OCR results into `CheckInPage.tsx`, `PreArrivalGuestPage.tsx`, and `OnlineBookingDetailPage.tsx`.
2. Add "from ID" badges, low-confidence amber warning indicators, and name mismatch modal.
3. Protect private vault with 15-minute signed URLs and audit logging.

### Phase 6: Automated Verification & Documentation
1. Write and execute all unit and integration tests (`vitest run`).
2. Run mobile Playwright test with fake media stream.
3. Execute batch run over `docs/samples/` and finalize `docs/id-scan-report.md`.

---

## 10. Waiting for User Confirmation

Per instructions, **no application code has been modified yet**. Please review this plan and reply with **"go"** to proceed with execution starting with **Step 1: Scan Lab**.
