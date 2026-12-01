import { describe, it, expect } from "vitest";
import { normalizeDate, calculateAgeInIst } from "@coastal-view/shared";

describe("Date Normalization & IST Age Calculations", () => {
  it("normalizes diverse date representations to strict dd/mm/yyyy", () => {
    expect(normalizeDate("14/05/1990").normalized).toBe("14/05/1990");
    expect(normalizeDate("14-05-1990").normalized).toBe("14/05/1990");
    expect(normalizeDate("14.05.1990").normalized).toBe("14/05/1990");
    expect(normalizeDate("1990/05/14").normalized).toBe("14/05/1990");
    expect(normalizeDate("1990-05-14").normalized).toBe("14/05/1990");
    expect(normalizeDate("14 May 1990").normalized).toBe("14/05/1990");
    expect(normalizeDate("02 Aug 1995").normalized).toBe("02/08/1995");
  });

  it("validates real calendar dates and rejects invalid ones", () => {
    // Feb 30 does not exist
    expect(normalizeDate("30/02/1990").valid).toBe(false);
    // Month 13 does not exist
    expect(normalizeDate("14/13/1990").valid).toBe(false);
    // Leap year Feb 29 2000 is valid
    expect(normalizeDate("29/02/2000").valid).toBe(true);
    // Non-leap year Feb 29 1999 is invalid
    expect(normalizeDate("29/02/1999").valid).toBe(false);
  });

  it("rejects future dates", () => {
    const futureYear = new Date().getFullYear() + 2;
    expect(normalizeDate(`15/10/${futureYear}`).valid).toBe(false);
  });

  describe("Exact Same-Day Birthday & IST Age Calculations", () => {
    it("evaluates exact 18th birthday on check-in date as age 18", () => {
      // Born on 14/05/2006, checking in on 2024-05-14 (18th birthday)
      const age = calculateAgeInIst("14/05/2006", "2024-05-14");
      expect(age).toBe(18);
    });

    it("evaluates one day before 18th birthday as age 17", () => {
      // Born on 14/05/2006, checking in on 2024-05-13 (day before 18th birthday)
      const age = calculateAgeInIst("14/05/2006", "2024-05-13");
      expect(age).toBe(17);
    });

    it("evaluates one day after birthday correctly", () => {
      // Born on 14/05/2006, checking in on 2024-05-15 (day after 18th birthday)
      const age = calculateAgeInIst("14/05/2006", "2024-05-15");
      expect(age).toBe(18);
    });

    it("handles leap day birthday on leap years and non-leap years", () => {
      // Born on 29/02/2004
      // Checking in on 2022-02-28 (before leap day anniversary): age 17
      expect(calculateAgeInIst("29/02/2004", "2022-02-28")).toBe(17);
      // Checking in on 2022-03-01 (after leap day anniversary): age 18
      expect(calculateAgeInIst("29/02/2004", "2022-03-01")).toBe(18);
    });
  });
});
