import { describe, it, expect } from "vitest";
import {
  fuzzyMatchGuestName,
  matchStayGuests,
  checkMobileLast4,
  normalizeRoomNumber
} from "../src/modules/guest/name-matcher.js";
import type { GuestRecord } from "../src/db/client.js";

describe("Guest Portal Fuzzy Name Matcher", () => {
  it("normalizes room numbers consistently", () => {
    expect(normalizeRoomNumber(" 101 ")).toBe("101");
    expect(normalizeRoomNumber("Room 101")).toBe("101");
    expect(normalizeRoomNumber("room no. 101")).toBe("101");
    expect(normalizeRoomNumber("a 202")).toBe("A202");
  });

  it("matches exact, case-insensitive, any word order, and ignores titles", () => {
    expect(fuzzyMatchGuestName("Rahul Sen", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("rahul sen", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("Sen Rahul", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("Mr. Rahul Sen", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("Shri Sen, Rahul", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("Dr. Meera Das", "Meera Das")).toBe(true);
  });

  it("tolerates initials and small typos", () => {
    expect(fuzzyMatchGuestName("R Sen", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("R. Sen", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("R S", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("Raul Sen", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("Rahul Sain", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("Rahull Senn", "Rahul Sen")).toBe(true);
  });

  it("transliterates Hindi (Devanagari) and Bengali script names", () => {
    expect(fuzzyMatchGuestName("राहुल सेन", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("রাহুল সেন", "Rahul Sen")).toBe(true);
    expect(fuzzyMatchGuestName("অনন্যা সেন", "Ananya Sen")).toBe(true);
  });

  it("accepts single first name ONLY when unique within the stay", () => {
    const g1: GuestRecord = { id: "g1", full_name: "Rahul Sen", mobile: "9876543210", visits_count: 1, created_at: "" };
    const g2: GuestRecord = { id: "g2", full_name: "Ananya Sen", mobile: "9876543219", visits_count: 1, created_at: "" };
    const g3: GuestRecord = { id: "g3", full_name: "Rahul Das", mobile: "9876543299", visits_count: 1, created_at: "" };

    expect(matchStayGuests("Rahul", [g1, g2])).toEqual({ matched: true, matchedGuestId: "g1" });
    expect(matchStayGuests("Rahul", [g1, g3])).toEqual({ matched: false, matchedGuestId: null });
    expect(matchStayGuests("Sen", [g1, g2])).toEqual({ matched: false, matchedGuestId: null });
  });

  it("rejects mismatched names and single-letter ambiguity", () => {
    expect(fuzzyMatchGuestName("Vikram Roy", "Rahul Sen")).toBe(false);
    expect(fuzzyMatchGuestName("R", "Rahul Sen")).toBe(false);
    expect(fuzzyMatchGuestName("R X", "Rahul Sen")).toBe(false);
    expect(fuzzyMatchGuestName("", "Rahul Sen")).toBe(false);
  });

  it("matches stay guests with lead guest first, then secondary occupants", () => {
    const lead: GuestRecord = {
      id: "g1",
      full_name: "Rahul Sen",
      mobile: "9876543210",
      visits_count: 1,
      created_at: ""
    };
    const other: GuestRecord = {
      id: "g2",
      full_name: "Ananya Sen",
      mobile: "9876543219",
      visits_count: 1,
      created_at: ""
    };

    expect(matchStayGuests("Rahul Sen", [lead, other])).toEqual({
      matched: true,
      matchedGuestId: "g1"
    });
    expect(matchStayGuests("Mrs Ananya Sen", [lead, other])).toEqual({
      matched: true,
      matchedGuestId: "g2"
    });
    expect(matchStayGuests("Stranger Name", [lead, other])).toEqual({
      matched: false,
      matchedGuestId: null
    });
  });

  it("checks last 4 digits of lead guest mobile accurately", () => {
    expect(checkMobileLast4("3210", "+91 98765-43210")).toBe(true);
    expect(checkMobileLast4("9999", "9876543210")).toBe(false);
    expect(checkMobileLast4("210", "9876543210")).toBe(false);
  });
});
