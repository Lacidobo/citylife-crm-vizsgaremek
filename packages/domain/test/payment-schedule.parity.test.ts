import { describe, expect, it } from "vitest";
import { amountToHungarianWords, emptyPayment, paymentScheduleTotal } from "../src/commitment";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacy from "./legacy/payment-schedule.mjs";

const samples = [
  "",
  "abc",
  "0",
  "1",
  "2",
  "10",
  "11",
  "20",
  "21",
  "99",
  "100",
  "101",
  "200",
  "999",
  "1000",
  "1 000",
  "1001",
  "2000",
  "2001",
  "12 345",
  "100 000",
  "1 250 000",
  "50.000.000 Ft",
  "2 000 000",
  "1 000 000 000",
  "2 147 483 647",
  "9 007 199 254 740 991",
  "99 999 999 999 999 999 999",
];

describe("foglaló okirat: összeg betűvel és ütemösszeg", () => {
  it.each(samples)("összeg betűvel egyezik a régi rendszerrel: %j", (value) => {
    expect(amountToHungarianWords(value)).toBe(legacy.amountToHungarianWords(value));
  });

  it("ismert értékek", () => {
    expect(amountToHungarianWords("1 250 000")).toBe("egymillió-kétszázötvenezer");
    expect(amountToHungarianWords("50 000 000")).toBe("ötvenmillió");
    expect(amountToHungarianWords("21")).toBe("huszonegy");
    expect(amountToHungarianWords("")).toBe("");
  });

  it("ütemek összege egyezik a régi rendszerrel", () => {
    const items = ["1 000 000", "", "250 000 Ft", "x"].map((amountNumeric, i) => ({
      ...emptyPayment(`p${i}`),
      amountNumeric,
    }));
    expect(paymentScheduleTotal(items)).toBe(legacy.paymentScheduleTotal(items));
    expect(paymentScheduleTotal(items)).toBe(1_250_000);
  });
});
