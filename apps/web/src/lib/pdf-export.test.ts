import { describe, expect, it } from "vitest";
import { imagePdf, LANDSCAPE_A4 } from "./image-pdf";
import { offerFacts, type PhantomOffer } from "./offer-pdf";

const offer: PhantomOffer = {
  offerCode: "CL-1234",
  city: "Debrecen",
  district: "Belváros",
  addressPartial: "",
  propertyType: "Lakás",
  transactionType: "sale",
  price: "49 900 000 Ft",
  area: "62",
  roomCount: "2",
  lotArea: "",
  floor: "3",
  lift: "van",
  balconyTerrace: "6 m2",
  garageParking: "",
  condition: "Jó",
  heating: "",
  description: "",
  imageUrl: "",
  contact: { name: "Kovács Anna", email: "", phone: "+36301234567" },
};

describe("City Life ajánlat", () => {
  it("csak a kitöltött adatokat sorolja fel, mértékegységgel", () => {
    const facts = offerFacts(offer);
    expect(facts.map((fact) => fact.label)).not.toContain("Címrészlet");
    expect(facts).toContainEqual({ label: "Alapterület", value: "62 m²" });
    expect(facts).toContainEqual({ label: "Erkély / terasz", value: "6 m2" });
    expect(facts).toContainEqual({ label: "Lift", value: "van" });
    expect(facts.at(-2)).toEqual({ label: "Irányár", value: "49 900 000 Ft" });
    expect(facts.at(-1)).toEqual({ label: "Ajánlati azonosító", value: "CL-1234" });
    expect(offerFacts({ ...offer, transactionType: "rent" }).at(-2)?.label).toBe("Bérleti díj");
  });
});

describe("képes PDF", () => {
  it("érvényes kereszthivatkozás-táblát ír oldalanként egy képpel", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = imagePdf(
      [
        { bytes: jpeg, width: 10, height: 7 },
        { bytes: jpeg, width: 10, height: 7 },
      ],
      LANDSCAPE_A4,
    );
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("/Kids [3 0 R 6 0 R] /Count 2");
    expect(text).toContain("/MediaBox [0 0 841.89 595.28]");
    const offsets = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    expect(offsets).toHaveLength(8);
    offsets.forEach((offset, index) => {
      expect(text.slice(offset).startsWith(`${index + 1} 0 obj\n`)).toBe(true);
    });
    const start = Number(/startxref\n(\d+)\n/.exec(text)?.[1]);
    expect(text.slice(start).startsWith("xref\n0 9\n")).toBe(true);
  });
});
