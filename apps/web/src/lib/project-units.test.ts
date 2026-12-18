import { projectColumns } from "@crm/domain";
import { describe, expect, it } from "vitest";
import { projectPdfColumns, projectPdfFileName } from "./project-pdf";
import { parseUnitRows, suggestTotal } from "./project-units";

describe("projekt-lakások", () => {
  it("össz m² = alapterület + terasz fele", () => {
    expect(suggestTotal({ areaSqm: "76,69", terraceSqm: "16,28" })).toBe("84,83");
    expect(suggestTotal({ areaSqm: "60", terraceSqm: "" })).toBe("60,00");
    expect(suggestTotal({ areaSqm: "", terraceSqm: "10" })).toBe("");
  });

  it("táblázatból beillesztett sorok: fejléc és üres sor kimarad, pontosvessző is jó", () => {
    const rows = parseUnitRows(
      "Épület\tLakáskód\tEmelet\tAlapt. m²\tTerasz m²\tÖssz m²\tÁr\n" +
        "A\tT9-01\t9\t76,69\t16,28\t84,83\t89 071 500 Ft\n\n" +
        "B;L2-03;2;60,03;16,40;;71 641 500 Ft\n",
    );
    expect(rows).toEqual([
      {
        building: "A",
        code: "T9-01",
        floor: "9",
        areaSqm: "76,69",
        terraceSqm: "16,28",
        totalSqm: "84,83",
        price: "89 071 500 Ft",
      },
      {
        building: "B",
        code: "L2-03",
        floor: "2",
        areaSqm: "60,03",
        terraceSqm: "16,40",
        totalSqm: "68,23",
        price: "71 641 500 Ft",
      },
    ]);
  });

  it("PDF fájlnév a projekt nevéből (az Orient a régi nevet kapja)", () => {
    const at = new Date("2026-10-29T10:00:00Z");
    expect(projectPdfFileName("Orient Park", at)).toBe("Orient_Park_szabad_lakasok_2026-10-29.pdf");
    expect(projectPdfFileName("Nagyerdő Lakópark II.", at)).toBe(
      "Nagyerdo_Lakopark_II_szabad_lakasok_2026-10-29.pdf",
    );
  });
});

const parking = projectColumns().map((column) => ({
  ...column,
  label: column.key === "code" ? "Parkoló száma" : column.label,
  visible: ["code", "status", "price"].includes(column.key),
}));

describe("parkoló import és PDF", () => {
  it("átnevezett fejléc, három oszlop, üres állapot, magyar ár", () => {
    expect(
      parseUnitRows(
        "Parkoló száma\tÁllapot\tÁr\nP-12\tSzabad\t8 000 000 Ft\nP-13\t\t8500000",
        parking,
      ),
    ).toEqual([
      {
        building: "",
        code: "P-12",
        floor: "",
        areaSqm: "",
        terraceSqm: "",
        totalSqm: "",
        price: "8 000 000 Ft",
      },
      {
        building: "",
        code: "P-13",
        floor: "",
        areaSqm: "",
        terraceSqm: "",
        totalSqm: "",
        price: "8500000",
      },
    ]);
    expect(parseUnitRows("P-14;Szabad;9000000", parking)[0]?.code).toBe("P-14");
  });
  it("hibás oszlopszámot, hiányzó azonosítót és foglalt kezdőállapotot nem vesz fel", () => {
    for (const text of [
      "P-12;Szabad",
      ";Szabad;8000000",
      "P-12;Foglalt;8000000",
      "P-12;Eladva;8000000",
    ])
      expect(() => parseUnitRows(text, parking)).toThrow(/1. sor/);
  });
  it("a PDF pontosan a látható oszlopokat használja az új nevekkel", () => {
    const columns = projectPdfColumns({ name: "Parkolók", description: "", columns: parking });
    expect(columns.map((c) => c.label)).toEqual(["Parkoló száma", "Állapot", "Ár"]);
    expect(columns.reduce((total, c) => total + c.width, 0)).toBe(1588);
  });
});
