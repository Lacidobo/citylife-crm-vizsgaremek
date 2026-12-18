import { describe, expect, it } from "vitest";
import * as business from "../src/business-search";
import * as base from "../src/ingatlan";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacy from "./legacy/business-pure.mjs";

const crit = (over: Partial<business.BusinessCriteria> = {}): business.BusinessCriteria => ({
  propertyType: "Lakás",
  propertySubtype: "",
  city: "Debrecen",
  district: "",
  minBudget: "",
  maxBudget: "",
  minArea: "",
  roomCount: "",
  livingRoomRequired: false,
  bedroomCount: "",
  floorPreference: "",
  elevatorRequired: false,
  balconyRequired: false,
  condition: "",
  requiredConditions: "",
  ...over,
});
const criteria = [
  crit(),
  crit({ minBudget: "30", maxBudget: "55,5", minArea: "50", roomCount: "2" }),
  crit({
    propertyType: "Ház",
    propertySubtype: "Családi ház",
    city: "Hajdúsámson",
    elevatorRequired: true,
    balconyRequired: true,
  }),
  crit({
    condition: "felújított",
    floorPreference: "2. emelet",
    requiredConditions: "lift; klíma, külön WC, erkély, loggia, garázs",
  }),
  crit({ propertyType: "Iroda", floorPreference: "földszint", requiredConditions: "külön vécé" }),
  crit({ propertyType: "Egyéb" }),
  crit({ city: "" }),
  crit({ requiredConditions: "fürdő és wc külön" }),
];

const card = (
  id: number,
  kind: "magan" | "office" | "none",
  loc: string,
  price: string,
  area: string,
  rooms: string,
  extra = "",
) =>
  `${kind === "none" ? "" : `![Ingatlan kép](https://ip.ingatlancdn.com/resize/${kind}/${id}.jpg)`}\nSzép lakás ${id}\n${price} M Ft\n${loc}\nAlapterület ${area} m²\nTelekterület 300 m²\nSzobák ${rooms}\n${extra}\n[Részletek](https://ingatlan.com/${id}/)\n`;
const page = `123 találat\n${card(1, "magan", "Debrecen, Józsa", "42,5", "58", "2")}${card(2, "office", "Debrecen, Belváros", "60", "75", "3", "[![Kovács Iroda](a.png)](https://partner.ingatlan.com/x)")}${card(3, "none", "Hajdúsámson", "35", "49,5", "1 + 1 fél", "Magánszemély")}${card(4, "none", "Debrecen", "28", "40", "", "Iroda: Példa Ingatlan Kft.")}${card(5, "office", "Debrecen", "28", "40", "2", 'https://partner.ingatlan.com/q "Nagy Éva"')}`;

describe("üzleti keresés: kritérium és szűrő", () => {
  it("sanitizeCriteria", () => {
    for (const v of [
      null,
      undefined,
      "x",
      {},
      {
        propertyType: "  ",
        city: " Deb ",
        livingRoomRequired: true,
        elevatorRequired: "true",
        requiredConditions: "x".repeat(900),
      },
    ]) {
      sameOutcome(legacy.sanitizeCriteria, business.sanitizeCriteria, v);
    }
  });
  it.each(criteria.map((c, i) => [i, c]))("buildFilter / filterUrl #%s", (_i, c) => {
    sameOutcome(legacy.buildFilter, business.buildBusinessFilter, c);
    sameOutcome(legacy.filterUrl, business.businessFilterUrl, c);
  });
  it("az újrahasznosított segédek azonosak", () => {
    for (const v of ["Hajdúsámson", ""]) sameOutcome(legacy.slug, base.slug, v);
    for (const c of [
      "külön WC",
      "klíma",
      "lift",
      "erkély",
      "garázs",
      "fürdő és wc külön",
      "külön vécé",
      "",
    ])
      for (const t of ["flat", "house", "plot"])
        sameOutcome(legacy.extraCode, base.extraCode, c, t);
    for (const b of ['{"expression":"abc"}', "nem json", '{"expression":""}'])
      sameOutcome(legacy.parseFilterResponse, base.parseFilterResponse, b);
    for (const [e, p] of [
      ["kif", 1],
      ["kif", 3],
    ] as const)
      sameOutcome(legacy.listUrl, base.listUrl, e, p);
    for (const md of [page, "nincs", "1 234 találat"])
      sameOutcome(legacy.totalCount, base.totalCount, md);
  });
});

describe("üzleti keresés: kártyák és oldal", () => {
  it("parseCards (hirdető-típusok, címek, hiányos adatok)", () => {
    for (const md of [page, "", "nincs kártya", "1 találat\n"])
      for (const p of [1, 4])
        sameOutcome(legacy.parseCards, business.parseBusinessCards, md, p, {
          propertyType: "Lakás",
        });
    const cards = business.parseBusinessCards(page, 1, { propertyType: "Lakás" });
    expect(cards.map((c) => c.advertiser)).toEqual([
      "private",
      "business",
      "private",
      "unknown",
      "business",
    ]);
    expect(cards[1]?.advertiserName).toBe("Kovács Iroda");
  });
  it("advertiserFromCard / advertiserName / pickTitle", () => {
    for (const t of [
      "/resize/magan/1.jpg",
      "magánszemély",
      "/resize/office/x",
      "iroda összes hirdetése",
      "partner.ingatlan.com",
      "semmi",
    ])
      sameOutcome(legacy.advertiserFromCard, business.advertiserFromCard, t);
    for (const t of [
      'https://partner.ingatlan.com/x "Név Egy"',
      "Iroda: Példa Kft.",
      "Hirdető – Valaki",
      "",
      "Közvetítő: x",
    ])
      sameOutcome(legacy.advertiserName, business.advertiserName, t);
    for (const lines of [
      [],
      ["Debrecen", "Szép lakás a belvárosban"],
      ["Elrejtetted", "45 M Ft", "Alapterület 50 m2"],
      ["ab"],
    ])
      sameOutcome(legacy.pickTitle, business.pickTitle, lines, "Debrecen", "Lakás", "7");
  });
  it("pageInfo: oldalszám, hibák, 100 oldal fölött elutasít", () => {
    for (const md of [
      page,
      "nincs",
      "0 találat",
      `5000 találat\n${card(1, "magan", "D", "1", "1", "1")}`,
    ]) {
      for (const links of [
        [],
        ["https://ingatlan.com/lista/x?page=7"],
        ["https://ingatlan.com/lista/x?page=500"],
        ["rossz"],
      ]) {
        sameOutcome(
          legacy.pageInfo,
          business.businessPageInfo,
          { markdown: md, links, metadata: { sourceURL: "https://ingatlan.com/lista/x" } },
          crit(),
        );
      }
    }
  });
});

describe("üzleti keresés: azonosítók és szétválogatás", () => {
  it("stableKey / urlKey / dedupe", () => {
    const items = [
      { listingId: "1", url: "https://ingatlan.com/1" },
      { listingId: "", url: "https://www.ingatlan.com/22/" },
      { listingId: "", url: "https://masik.hu/x/y/" },
      { listingId: "", url: "rossz", title: "Á", location: "B", price: "C", area: "D" },
    ];
    for (const it2 of items) sameOutcome(legacy.stableKey, business.stableKey, it2);
    for (const u of ["https://ingatlan.com/9", "https://x.hu/a/", "rossz"])
      sameOutcome(legacy.urlKey, business.urlKey, u);
    sameOutcome(legacy.dedupe, business.dedupeListings, [...items, ...items]);
  });
  it("locationOk / partition mátrix / advertiserFromDetail / első 12", () => {
    const cards = business.parseBusinessCards(page, 1, { propertyType: "Lakás" });
    for (const c of [
      crit(),
      crit({ city: "Hajdúsámson" }),
      crit({ district: "Józsa" }),
      crit({ roomCount: "3" }),
      crit({ city: "", district: "" }),
    ]) {
      for (const card2 of cards) sameOutcome(legacy.locationOk, business.locationOk, card2, c);
      for (const own of [new Set<string>(), new Set(["id:2"]), new Set(["id:1", "id:3"])])
        sameOutcome(legacy.partition, business.partitionBusiness, cards, c, own);
    }
    for (const md of [
      "Magánszemély hirdetése",
      "Tulajdonostól",
      "Iroda összes hirdetése",
      "partner ingatlan com",
      "semmi",
    ])
      sameOutcome(legacy.advertiserFromDetail, business.advertiserFromDetail, md);
    const many = Array.from({ length: 20 }, (_, i) => i);
    sameOutcome(legacy.firstTwelve, business.firstUncertain, many);
  });
});
