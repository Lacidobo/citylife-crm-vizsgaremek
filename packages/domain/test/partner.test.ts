import { describe, expect, it } from "vitest";
import { partnerFields, partnerLabels, taskDeadline } from "../src/partner";

describe("partner alapadat", () => {
  it("kategóriák és címkék normalizálása és ékezetfüggetlen keresőszöveg", () => {
    const p = partnerFields({
      name: "  Éva  ",
      city: "Debrecen",
      categories: ["Energetikus"],
      tags: ["Telekmegosztás", "telekmegosztas"],
    });
    expect(p.name).toBe("Éva");
    expect(p.tags).toHaveLength(1);
    expect(p.searchText).toContain("eva");
    expect(p.searchText).toContain("energetikus");
  });
  it("hibás tömb, név és elérhetőség elutasítva", () => {
    expect(() => partnerLabels("tag")).toThrow();
    expect(() => partnerFields({ name: "" })).toThrow();
    expect(() => partnerFields({ name: "Valaki", email: "nem-email" })).toThrow();
  });
});
describe("feladat óra–perc határideje", () => {
  it("opcionális; télen és nyáron Budapest szerint alakít UTC időpontot", () => {
    expect(taskDeadline({ dueDate: "2026-11-21" })).toEqual({
      dueDate: "2026-11-21",
      dueTime: "",
      dueAt: "",
    });
    expect(taskDeadline({ dueDate: "2026-11-21", dueTime: "14:37" }).dueAt).toBe(
      "2026-11-21T13:37:00.000Z",
    );
    expect(taskDeadline({ dueDate: "2026-07-21", dueTime: "00:05" }).dueAt).toBe(
      "2026-07-20T22:05:00.000Z",
    );
  });
  it("hibás vagy nap nélküli időpontot és nem létező tavaszi időpontot elutasít", () => {
    for (const input of [
      { dueTime: "12:00" },
      { dueDate: "2026-02-30" },
      { dueDate: "2026-11-21", dueTime: "24:00" },
      { dueDate: "2026-03-29", dueTime: "02:30" },
    ])
      expect(() => taskDeadline(input)).toThrow();
  });
  it("az ismétlődő időpontot választással kezeli, meglévő pontos határidőt megőriz", () => {
    expect(() => taskDeadline({ dueDate: "2026-10-25", dueTime: "02:30" })).toThrow();
    const later = taskDeadline({ dueDate: "2026-10-25", dueTime: "02:30", occurrence: "later" });
    expect(later.dueAt).toBe("2026-10-25T01:30:00.000Z");
    expect(taskDeadline({ dueDate: later.dueDate }, later)).toEqual(later);
    expect(taskDeadline({ dueDate: later.dueDate, dueTime: "" }, later).dueAt).toBe("");
  });
});
