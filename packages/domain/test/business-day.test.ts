import { describe, expect, it } from "vitest";
import { holidayGreeting, isBusinessDay, nextBusinessDay } from "../src/business-day";

describe("Magyar ünnepnapok", () => {
  it.each([
    "2026-01-01",
    "2026-03-15",
    "2026-04-03",
    "2026-04-05",
    "2026-04-06",
    "2026-05-01",
    "2026-05-24",
    "2026-05-25",
    "2026-08-20",
    "2026-10-23",
    "2026-11-01",
    "2026-12-24",
    "2026-12-25",
    "2026-12-26",
    "2027-03-26",
    "2027-03-28",
    "2027-03-29",
    "2027-05-16",
    "2027-05-17",
  ])("%s: üdvözlet jár, automatikus utánkövetés nem", (day) => {
    expect(holidayGreeting(day)).toBeTruthy();
    expect(isBusinessDay(day)).toBe(false);
  });
  it("a szombati munkanapot is kihagyja, a sima hétvégére nincs üdvözlet", () => {
    expect(isBusinessDay("2026-12-12")).toBe(false);
    expect(holidayGreeting("2026-12-12")).toBeNull();
    expect(holidayGreeting("2026-12-13")).toBeNull();
    expect(isBusinessDay("2026-12-14")).toBe(true);
  });
  it("a december 24-i állandó ünnepnap 2026-tól érvényes", () => {
    expect(holidayGreeting("2025-12-24")).toBeNull();
    expect(holidayGreeting("2026-12-24")).toBeTruthy();
  });
  it("az ünnep utáni pénteket nem kezeli automatikusan szabadnapként", () => {
    expect(nextBusinessDay("2026-08-19")).toBe("2026-08-21");
  });
  it.each(["nem dátum", "2026-02-30", "2026-13-01", ""])("hibás dátum: %s", (day) => {
    expect(() => nextBusinessDay(day)).toThrow(RangeError);
  });
});
