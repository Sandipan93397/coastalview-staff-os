# ID Scanning & Detail Extraction Diagnostic Report

**Generated:** 2026-11-28T18:01:05.720Z  
**Active OCR Provider:** `Tesseract OCR (Self-Hosted)`  
**Mock Provider Active:** **NO (REAL OCR ENGINE ACTIVE)**  

---

## 1. Summary of Benchmark Run

* **Total Samples Evaluated:** 8
* **Passed (High Confidence):** 1
* **Aadhaar Policy Blocked:** 1
* **Flagged for Manual Verification:** 6
* **Failed / Crashed:** 0

> [!NOTE]
> **PRODUCTION ENGINE ACTIVE**: Self-hosted Tesseract OCR is running locally on the hotel server with zero cloud transmission (100% DPDP compliant).

---

## 2. Pass / Fail Table per Document Type & Field

| Sample File | Document Type | Condition | Name Extracted | DOB (dd/mm/yyyy) | ID Number | Status | Latency |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `aadhaar_card_front.jpg` | Aadhaar Card | Aadhaar Card (must be blocked by policy) | BLOCKED (Policy) (100%) | BLOCKED | BLOCKED | **BLOCKED** | 1009ms |
| `driving_licence_back_good.jpg` | UNKNOWN | Rotated 90 degrees back side | *unverified* (0%) | *unverified* | *unverified* | **MANUAL_REVIEW** | 2538ms |
| `driving_licence_front_good.jpg` | Driving Licence | Standard lighting, front side | ATH (92%) | 14/05/1990 | •••••••••••1823 | **MANUAL_REVIEW** | 1050ms |
| `pan_card_front_glare.jpg` | PAN Card | High specular glare over card body | IMRAN KHAN (92%) | 03/11/1983 | *unverified* | **MANUAL_REVIEW** | 814ms |
| `pan_card_front_good.jpg` | PAN Card | Standard lighting, front side | IMRAN KHAN (92%) | 03/11/1983 | ••••••234F | **PASS** | 835ms |
| `passport_front_good.jpg` | Passport | Standard lighting, high resolution | ILLER DAVID (0%) | *unverified* | •••••T12A | **MANUAL_REVIEW** | 1375ms |
| `passport_front_poor_lighting.jpg` | Passport | Simulated low-contrast lighting | ILLER DAVID (0%) | *unverified* | •••••0QT1 | **MANUAL_REVIEW** | 1427ms |
| `voter_id_front_good.jpg` | Voter ID (EPIC) | Standard lighting, front side | fRafas (91%) | 22/08/1995 | ••••••4567 | **MANUAL_REVIEW** | 962ms |


---

## 3. Human Verification & Staff Confirmation Rules
OCR is probabilistic and not 100% accurate across tilted, low-light, or glare-affected camera captures. In accordance with Coastal View OS front-desk operating standards:
1. Every low-confidence field ($< 80\%$) is highlighted in amber for staff manual confirmation.
2. Under-18 guests trigger an immediate blocking modal regardless of confidence score.
3. If guest name extracted from ID differs substantially from typed reservation name, staff are prompted to verify.
