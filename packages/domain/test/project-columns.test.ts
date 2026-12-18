import { describe, expect, it } from "vitest";
import {
  projectColumns,
  projectImportColumns,
  validateProjectColumns,
} from "../src/project-columns";

describe("projektenkénti oszlopok", () => {
  it("a régi import változatlan, a parkoló három látható oszlopot használ", () => {
    expect(projectImportColumns().map((c) => c.key)).toEqual([
      "building",
      "code",
      "floor",
      "areaSqm",
      "terraceSqm",
      "totalSqm",
      "price",
    ]);
    const parking = projectColumns().map((c) => ({
      ...c,
      label: c.key === "code" ? "Parkoló száma" : c.label,
      visible: ["code", "status", "price"].includes(c.key),
    }));
    expect(projectImportColumns(validateProjectColumns(parking)).map((c) => c.label)).toEqual([
      "Parkoló száma",
      "Állapot",
      "Ár",
    ]);
  });

  it("kötelező oszlop, üres vagy ismétlődő felirat, ismeretlen és duplikált kulcs hibás", () => {
    for (const columns of [
      projectColumns().map((c) => ({ ...c, visible: false })),
      projectColumns().map((c) => ({ ...c, label: "" })),
      projectColumns().map((c) => ({ ...c, label: "Ár" })),
      [...projectColumns().slice(1), { key: "other", label: "Más", visible: true }],
      [...projectColumns().slice(1), projectColumns()[1]],
    ])
      expect(() => validateProjectColumns(columns)).toThrow();
  });
});
