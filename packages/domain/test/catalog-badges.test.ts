import { describe, expect, it } from "vitest";
import { filterCatalog, type LeadCriteria, parseCatalogPage } from "../src/ingatlan";

const criteria: LeadCriteria = {
  propertyType: "Lakás",
  propertySubtype: "",
  city: "Debrecen",
  district: "",
  location: "",
  minBudget: "54",
  maxBudget: "55",
  minArea: "",
  roomCount: "",
  livingRoomRequired: false,
  bedroomCount: "",
  floorPreference: "",
  elevatorRequired: false,
  balconyRequired: false,
  condition: "",
  requiredConditions: "",
};
const image = (id: number) => `![](https://ip.ingatlancdn.com/resize/office/${id}.jpg)`;
const card = (id: number, badges: string, heading = "54,9 M Ftpanel lakás") =>
  `${image(id)}\n${badges}\n${heading}\nDebrecen, Példa utca\nAlapterület55 m²\nSzobák\n2\n`;
const page = (markdown: string, ids = [1001]) => ({
  markdown: `Megbízásaink\n${markdown}\n1 / 1`,
  links: ids.map((id) => `https://ingatlan.com/${id}`),
});

describe("City Life kínálat: nyitóképek címkéi", () => {
  it.each([
    "",
    "- Tegyen árajánlatot",
    "- Új építésű",
    "- Kiemelt ajánlat\n- Azonnal költözhető",
    "Új, korábban nem ismert címke",
    "- 10 M Ft kedvezmény\n- Új építésű",
  ])("a címke nem változtatja meg az ingatlan adatait: %s", (badges) => {
    const listings = parseCatalogPage(page(card(1001, badges)), 1);
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({
      url: "https://ingatlan.com/1001",
      title: "panel lakás",
      price: "54,9 M Ft",
      priceMillions: 54.9,
      propertyType: "Lakás",
      location: "Debrecen, Példa utca",
      areaSqm: 55,
      roomCount: 2,
    });
    expect(filterCatalog(listings, criteria)).toHaveLength(1);
  });

  it("az ár és a típus külön soron is szerepelhet", () => {
    const listings = parseCatalogPage(page(card(1001, "- Címke", "54,9 M Ft\npanel lakás")), 1);
    expect(listings[0]).toMatchObject({
      title: "panel lakás",
      propertyType: "Lakás",
      priceMillions: 54.9,
      location: "Debrecen, Példa utca",
    });
  });

  it("a következő kártya árát, típusát és linkjét nem veszi át", () => {
    const listings = parseCatalogPage(
      page(
        card(1001, "- Első", "54,9 M Ftpanel lakás") +
          card(1002, "- Ár nélküli", "Ár nélkül") +
          card(1003, "- Másik", "89 M Ftcsaládi ház"),
        [1001, 1002, 1003],
      ),
      2,
    );
    expect(listings.map((l) => [l.url, l.priceMillions, l.propertyType, l.page])).toEqual([
      ["https://ingatlan.com/1001", 54.9, "Lakás", 2],
      ["https://ingatlan.com/1003", 89, "Ház", 2],
    ]);
    expect(filterCatalog(listings, criteria).map((l) => l.url)).toEqual([
      "https://ingatlan.com/1001",
    ]);
  });
});
