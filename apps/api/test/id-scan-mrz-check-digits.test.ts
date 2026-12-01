import { describe, it, expect } from "vitest";
import {
  computeMrzCheckDigit,
  verifyMrzCheckDigit,
  parseMrzDate,
  parsePassportMrz
} from "@coastal-view/shared";

describe("Passport MRZ Check-Digit & Corruption Detection (ICAO 9303)", () => {
  it("computes correct check digits for known passport numbers", () => {
    // Check digit calculation: weights 7, 3, 1 repeating modulo 10
    // Z88991122:
    // Z(35)*7 + 8*3 + 8*1 + 9*7 + 9*3 + 1*1 + 1*7 + 2*3 + 2*1
    // = 245 + 24 + 8 + 63 + 27 + 1 + 7 + 6 + 2 = 383 % 10 = 3
    expect(computeMrzCheckDigit("Z88991122")).toBe(3);
    expect(verifyMrzCheckDigit("Z88991122", "3")).toBe(true);

    // L898902C3:
    expect(computeMrzCheckDigit("L898902C3")).toBe(6);
    expect(verifyMrzCheckDigit("L898902C3", "6")).toBe(true);
  });

  it("detects corrupted passport number check digits", () => {
    // If check digit is 4 instead of 3, must fail
    expect(verifyMrzCheckDigit("Z88991122", "4")).toBe(false);
    expect(verifyMrzCheckDigit("Z88991122", "X")).toBe(false);
  });

  it("correctly computes and verifies DOB check digits", () => {
    // 820211 (11 Feb 1982)
    // 8*7 + 2*3 + 0*1 + 2*7 + 1*3 + 1*1 = 56 + 6 + 0 + 14 + 3 + 1 = 80 % 10 = 0
    expect(computeMrzCheckDigit("820211")).toBe(0);
    expect(verifyMrzCheckDigit("820211", "0")).toBe(true);
    expect(verifyMrzCheckDigit("820211", "9")).toBe(false); // corrupted
  });

  it("parses valid TD3 two-line passport MRZ", () => {
    const rawMrz = `
P<INDMILLER<<DAVID<<<<<<<<<<<<<<<<<<<<<<<<<<
Z889911223IND8202110M3202115<<<<<<<<<<<<<<3
    `.trim();

    const result = parsePassportMrz(rawMrz);
    expect(result).not.toBeNull();
    expect(result?.documentCode).toBe("P");
    expect(result?.issuingState).toBe("IND");
    expect(result?.fullName).toBe("MILLER DAVID");
    expect(result?.passportNumber).toBe("Z88991122");
    expect(result?.passportNumberValid).toBe(true);
    expect(result?.dob).toBe("11/02/1982");
    expect(result?.dobValid).toBe(true);
    expect(result?.sex).toBe("Male");
    expect(result?.expiryDate).toBe("11/02/2032");
    expect(result?.expiryValid).toBe(true);
    expect(result?.valid).toBe(true);
  });

  it("handles corrupted check digits gracefully without crashing", () => {
    // Corrupted check digit in passport number (9 instead of 3) and DOB (7 instead of 0)
    const corruptedMrz = `
P<INDMILLER<<DAVID<<<<<<<<<<<<<<<<<<<<<<<<<<
Z889911229IND8202117M3202115<<<<<<<<<<<<<<3
    `.trim();

    const result = parsePassportMrz(corruptedMrz);
    expect(result).not.toBeNull();
    expect(result?.passportNumberValid).toBe(false);
    expect(result?.dobValid).toBe(false);
    expect(result?.errors.length).toBeGreaterThan(0);
  });

  it("returns null on truncated or completely unreadable text", () => {
    expect(parsePassportMrz("Random non-mrz line text here")).toBeNull();
    expect(parsePassportMrz("")).toBeNull();
  });
});
