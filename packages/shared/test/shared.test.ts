import { describe, it, expect } from "vitest";
import { formatPaiseToINR, RoleDefaultPermissions, calculateAgeFromDob } from "../src/index.js";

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
});
