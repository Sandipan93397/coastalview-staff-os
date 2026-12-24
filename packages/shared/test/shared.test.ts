import { describe, it, expect } from "vitest";
import {
  formatPaiseToINR,
  RoleDefaultPermissions,
  calculateAgeFromDob,
  LONG_WEEKEND_2027_CLUSTERS,
  LONG_WEEKEND_2027_DAY_MAP,
  getSpecialCalendarDay
} from "../src/index.js";

describe("Shared Package Utilities", () => {
  it("formats paise to INR currency strings correctly with commas and decimals", () => {
    expect(formatPaiseToINR(250000)).toBe("₹2,500.00");
    expect(formatPaiseToINR(300000)).toBe("₹3,000.00");
    expect(formatPaiseToINR(4500000)).toBe("₹45,000.00");
    expect(formatPaiseToINR(0)).toBe("₹0.00");
  });

  it("ensures all 6 roles have appropriate default permissions", () => {
    expect(RoleDefaultPermissions.owner.length).toBeGreaterThan(15);
    expect(RoleDefaultPermissions.manager.length).toBeGreaterThan(15);
    expect(RoleDefaultPermissions.cook).toContain("kitchen:view");
    expect(RoleDefaultPermissions.waiter).toContain("pos:order:create");
    expect(RoleDefaultPermissions.housekeeping).toContain("housekeeping:view");
  });

  it("calculates age accurately from DOB in IST, including birthday-today edge cases", () => {
    const refCheckin = "2026-11-28";

    // 1. Birthday is today: exactly turns 18 on check-in date
    expect(calculateAgeFromDob("28/11/2008", refCheckin)).toBe(18);

    // 2. Birthday is tomorrow: 17 years and 364 days old (must be 17, not 18)
    expect(calculateAgeFromDob("29/11/2008", refCheckin)).toBe(17);

    // 3. Birthday was yesterday: 18 years and 1 day old
    expect(calculateAgeFromDob("27/11/2008", refCheckin)).toBe(18);

    // 4. Born in 1990: 36 years old
    expect(calculateAgeFromDob("14/05/1990", refCheckin)).toBe(36);

    // 5. Child born in 2018: 8 years old
    expect(calculateAgeFromDob("10/05/2018", refCheckin)).toBe(8);

    // 6. ISO date format fallback
    expect(calculateAgeFromDob("2008-11-28", refCheckin)).toBe(18);
    expect(calculateAgeFromDob("2008-11-29", refCheckin)).toBe(17);
  });

  it("includes all 14 long-weekend entries and 57 unique highlighted dates for 2027", () => {
    expect(LONG_WEEKEND_2027_CLUSTERS).toHaveLength(14);
    expect(LONG_WEEKEND_2027_DAY_MAP.size).toBe(57);

    expect(getSpecialCalendarDay("2027-01-01")).toMatchObject({ label: "New Year's", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-01-14")).toMatchObject({ label: "Makar Sankranti", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-01-15")).toMatchObject({ label: "Take Leave", kind: "leave" });
    expect(getSpecialCalendarDay("2027-01-26")).toMatchObject({ label: "Republic Day", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-03-22")).toMatchObject({ label: "Holi", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-03-26")).toMatchObject({ label: "Good Friday", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-04-07")).toMatchObject({ label: "Ugadi", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-04-15")).toMatchObject({ label: "Rama Navami", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-05-17")).toMatchObject({ label: "Bakrid", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-05-20")).toMatchObject({ label: "Buddha Purnima", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-06-16")).toMatchObject({ label: "Muharram", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-08-15")).toMatchObject({ label: "Independence Day", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-08-17")).toMatchObject({ label: "Raksha Bandhan", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-08-25")).toMatchObject({ label: "Janmashtami", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-10-29")).toMatchObject({ label: "Diwali", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-11-01")).toMatchObject({ label: "Karnataka Rajyotsav", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-12-24")).toMatchObject({ label: "Take Leave", kind: "leave" });
    expect(getSpecialCalendarDay("2027-12-25")).toMatchObject({ label: "Christmas", kind: "holiday" });
    expect(getSpecialCalendarDay("2027-12-26")).toMatchObject({ label: "Sunday", kind: "weekend" });
    expect(getSpecialCalendarDay("2027-02-10")).toBeUndefined();

    // Verify all Saturday/Sunday entries match their actual UTC day of week
    for (const day of LONG_WEEKEND_2027_DAY_MAP.values()) {
      const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
      if (day.label === "Saturday") expect(dow).toBe(6);
      if (day.label === "Sunday") expect(dow).toBe(0);
    }
  });
});
