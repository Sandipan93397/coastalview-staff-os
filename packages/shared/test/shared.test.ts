import { describe, it, expect } from "vitest";
import { formatPaiseToINR, RoleDefaultPermissions } from "../src/index.js";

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
});
