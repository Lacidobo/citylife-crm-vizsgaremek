import { describe, expect, it } from "vitest";
import { commitmentFromLead, priceToHuf } from "../src/commitment";

describe("ár forintban a párosítás szövegéből", () => {
  it.each([
    ["49,9 M Ft", 49_900_000],
    ["49.9 M Ft", 49_900_000],
    ["50 millió Ft", 50_000_000],
    ["45 000 000 Ft", 45_000_000],
    ["45000000", 45_000_000],
    ["1 250 000", 1_250_000],
    ["", null],
    ["megegyezés szerint", null],
    ["0 Ft", null],
  ])("%j → %j", (text, expected) => {
    expect(priceToHuf(text)).toBe(expected);
  });
});

describe("foglaló okirat előtöltése az ügyfélből és a párosításból", () => {
  const today = new Date("2026-10-29T10:00:00Z");

  it("az ügyfél az Átvevő, a párosított ingatlan adatai az ingatlan és a vételár", () => {
    const data = commitmentFromLead(
      { name: " Teszt Elek ", address: "4025 Debrecen, Fő u. 1.", city: "Debrecen" },
      { location: "Hajdúszoboszló, Szent István u. 5.", area: "62 m²", price: "49,9 M Ft" },
      today,
    );
    expect(data.receiver).toMatchObject({ name: "Teszt Elek", address: "4025 Debrecen, Fő u. 1." });
    expect(data.property).toMatchObject({
      city: "Hajdúszoboszló",
      address: "Hajdúszoboszló, Szent István u. 5.",
      area: "62",
    });
    expect(data.sale.purchasePriceNumeric).toBe("49900000");
    expect(data.sale.purchasePriceWords).toBe("negyvenkilencmillió-kilencszázezer");
    expect(data.dated.date).toBe("2026-10-29");
  });

  it("ingatlan nélkül csak az ügyfél adatai és a település kerülnek be", () => {
    const data = commitmentFromLead({ name: "Teszt Elek", city: "Józsa" }, null, today);
    expect(data.receiver.name).toBe("Teszt Elek");
    expect(data.property.city).toBe("Józsa");
    expect(data.sale.purchasePriceNumeric).toBe("");
  });

  it("olvashatatlan ár vagy terület nem ír be semmit", () => {
    const data = commitmentFromLead(
      { name: "Teszt Elek" },
      { location: "", area: "n.a.", price: "megegyezés szerint" },
      today,
    );
    expect(data.property.area).toBe("");
    expect(data.sale.purchasePriceNumeric).toBe("");
    expect(data.property.city).toBe("Debrecen"); // az alapértelmezés marad
  });
});
