import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  days,
  layoutDay,
  startOfWeek,
  step,
  viewInstants,
  viewRange,
  viewTitle,
  weekday,
} from "./calendar-grid";

describe("naptárrács dátumai", () => {
  it("a hét hétfőn kezdődik", () => {
    expect(weekday("2026-10-26")).toBe(0); // hétfő
    expect(weekday("2026-11-01")).toBe(6); // vasárnap
    expect(startOfWeek("2026-11-01")).toBe("2026-10-26");
  });

  it("hónapnézet: teljes hetek hétfőtől vasárnapig", () => {
    const { start, end } = viewRange("month", "2026-10-15");
    expect(start).toBe("2026-09-28");
    expect(end).toBe("2026-11-02");
    expect(days(start, end)).toHaveLength(35);
  });

  it("óraátállításkor sem csúszik a nap, és a budapesti éjfél az időablak", () => {
    expect(addDays("2026-10-24", 1)).toBe("2026-10-25");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
    // 2026-10-25-én 3:00-kor téli időre áll az óra: a hét eleje még nyári (UTC+2), a vége téli (UTC+1).
    expect(viewInstants("week", "2026-10-21")).toEqual({
      from: "2026-10-18T22:00:00.000Z",
      to: "2026-10-25T23:00:00.000Z",
    });
  });

  it("léptetés és hónapváltás", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-01");
    expect(step("month", "2026-12-10", 1)).toBe("2027-01-01");
    expect(step("week", "2026-10-29", -1)).toBe("2026-10-22");
    expect(step("day", "2026-10-29", 1)).toBe("2026-10-30");
  });

  it("magyar címek", () => {
    expect(viewTitle("month", "2026-10-29")).toBe("2026. október");
    expect(viewTitle("day", "2026-10-29")).toBe("2026. október 29., csütörtök");
    expect(viewTitle("week", "2026-10-29")).toBe("2026. okt. 26. – nov. 1.");
    expect(viewTitle("week", "2026-10-14")).toBe("2026. okt. 12. – 18.");
    expect(viewTitle("week", "2026-12-30")).toBe("2026. dec. 28. – 2027. jan. 3.");
  });

  it("átfedő események egymás mellé kerülnek", () => {
    const laid = layoutDay([
      { id: "a", startMin: 600, endMin: 660 },
      { id: "b", startMin: 630, endMin: 690 },
      { id: "c", startMin: 700, endMin: 730 },
    ]);
    const by = Object.fromEntries(laid.map((e) => [e.id, e]));
    expect(by.a).toMatchObject({ column: 0, columns: 2 });
    expect(by.b).toMatchObject({ column: 1, columns: 2 });
    expect(by.c).toMatchObject({ column: 0, columns: 1 });
  });
});
