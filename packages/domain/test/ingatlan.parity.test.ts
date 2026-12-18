import { describe, expect, it } from "vitest";
import * as next from "../src/ingatlan";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacy from "./legacy/ingatlan-pure.mjs";

const lead = (over: Partial<next.LeadCriteria> = {}): next.LeadCriteria => ({
  propertyType: "Lakás",
  propertySubtype: "",
  city: "Debrecen",
  district: "",
  location: "Debrecen",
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
const leads: next.LeadCriteria[] = [
  lead(),
  lead({ minBudget: "30", maxBudget: "55,5", minArea: "50", roomCount: "2" }),
  lead({
    propertyType: "Ház",
    propertySubtype: "Családi ház",
    city: "Hajdúsámson",
    elevatorRequired: true,
    balconyRequired: true,
  }),
  lead({
    condition: "felújított",
    floorPreference: "2. emelet",
    requiredConditions: "lift; klíma, külön WC",
  }),
  lead({
    propertyType: "Ipari",
    propertySubtype: "Műhely",
    city: "",
    location: "Debrecen, Józsa",
    district: "Józsa",
  }),
  lead({ propertyType: "Egyéb" }),
  lead({ city: "", location: "" }),
  lead({
    propertyType: "Iroda",
    floorPreference: "földszint",
    requiredConditions: "garázs, erkély",
  }),
];

const card = (
  id: number,
  kind: "magan" | "office" | "none",
  loc: string,
  price: string,
  area: string,
  rooms: string,
) =>
  `${kind === "none" ? "" : `![Ingatlan kép](https://ip.ingatlancdn.com/resize/${kind}/${id}.jpg)`}\n${price} M Ft\n${loc}\nAlapterület ${area} m²\nTelekterület 300 m²\nSzobák ${rooms}\n[Részletek](https://ingatlan.com/${id}/)\n`;
const privatePage = `123 találat\n${card(111, "magan", "Debrecen, Józsa", "42,5", "58", "2")}${card(222, "office", "Debrecen, Belváros", "60", "75", "3")}${card(333, "none", "Hajdúsámson", "35", "49,5", "1 + 1 fél")}${card(444, "magan", "Debrecen", "28", "40", "")}`;

describe("kisegítők", () => {
  it("pick / pickBool / numberOrNull / parseNumber", () => {
    const src = { a: " x ", b: 1, c: "true", d: "0", e: null };
    for (const k of ["a", "b", "c", "d", "e", "zz"]) {
      sameOutcome(legacy.pick, next.pick, src, k, "alap");
      sameOutcome(legacy.pickBool, next.pickBool, src, k);
      sameOutcome(legacy.pickBool, next.pickBool, src, k, true);
    }
    for (const v of ["", "12,5", " 3 ", "x", "1.234,5", "1,234.5", "1 200 000", "-4", "12,3,4"]) {
      sameOutcome(legacy.numberOrNull, next.numberOrNull, v);
      sameOutcome(legacy.parseNumber, next.parseNumber, v);
    }
  });
  it("slug / kódok / kulcsszavak", () => {
    for (const v of ["Hajdúsámson", "Nagy Erdő u.", ""]) sameOutcome(legacy.slug, next.slug, v);
    for (const v of ["új építésű", "felújított", "Jó állapotú", "", null, undefined])
      sameOutcome(legacy.conditionCode, next.conditionCode, v);
    for (const v of ["2. emelet", "földszint", "10 felett", "szuterén", "15", "", null])
      sameOutcome(legacy.floorCode, next.floorCode, v);
    for (const [t, k] of [
      ["van lift az epuletben", "lift"],
      ["nagy terasz", "erkély"],
      ["", "klíma"],
      ["wc kulon", "külön WC"],
      ["x", "a"],
    ]) {
      sameOutcome(legacy.hasKeyword, next.hasKeyword, t, k);
      sameOutcome(legacy.hasWord, next.hasWord, t, k);
    }
    for (const c of ["külön WC", "klíma", "lift", "erkély", "terasz", "garázs", ""])
      for (const t of ["flat", "house", "plot"])
        sameOutcome(legacy.extraCode, next.extraCode, c, t);
  });
});

describe("szűrő", () => {
  it.each(leads.map((l, i) => [i, l]))("buildFilter / filterUrl #%s", (_i, l) => {
    sameOutcome(legacy.buildFilter, next.buildFilter, l);
    sameOutcome(legacy.filterUrl, next.filterUrl, l);
    sameOutcome(
      legacy.missingRequired,
      next.missingRequired,
      "Van lift és erkély, felújított, 2. emelet.",
      l,
    );
    sameOutcome(legacy.missingRequired, next.missingRequired, "", l);
    sameOutcome(
      legacy.missingFromDetail,
      next.missingFromDetail,
      "Klíma és lift, külön WC, földszint",
      l,
    );
    sameOutcome(legacy.missingFromDetail, next.missingFromDetail, "", l);
    sameOutcome(legacy.requiredList, next.requiredList, l);
  });
  it("parseFilterResponse / listUrl", () => {
    for (const b of [
      '{"expression":"abc-DEF_1.2"}',
      '{"expression":""}',
      "nem json",
      '{"expression":"rossz kar!"}',
      "{}",
    ])
      sameOutcome(legacy.parseFilterResponse, next.parseFilterResponse, b);
    for (const p of [1, 2, 10]) sameOutcome(legacy.listUrl, next.listUrl, "kif-1", p);
  });
});

describe("találati oldal", () => {
  it("totalCount / parsePrivateCards / pageInfo", () => {
    for (const md of [privatePage, "nincs", "1 234 találat\n", "0 találat\n", ""]) {
      sameOutcome(legacy.totalCount, next.totalCount, md);
      sameOutcome(legacy.parsePrivateCards, next.parsePrivateCards, md, 3, leads[0]);
      sameOutcome(legacy.parsePrivateCards, next.parsePrivateCards, md, 1, { propertyType: "" });
      for (const links of [
        [],
        ["https://ingatlan.com/lista/x?page=7"],
        ["https://ingatlan.com/lista/x?page=500"],
        ["rossz"],
      ]) {
        sameOutcome(
          legacy.pageInfo,
          next.pageInfo,
          { markdown: md, links, metadata: { sourceURL: "https://ingatlan.com/lista/x" } },
          leads[0],
        );
      }
      sameOutcome(legacy.pageInfo, next.pageInfo, { markdown: md, links: [] }, leads[0]);
    }
  });
  it("matchListing / screenPrivate / advertiserKind / ownerFromDetail", () => {
    const cards = next.parsePrivateCards(privatePage, 1, leads[0] as next.LeadCriteria);
    // A városrészes igény szándékosan eltér a régitől: lásd „városrész-egyezés” lent.
    for (const l of leads.filter((item) => !item.district)) {
      for (const c of cards) sameOutcome(legacy.matchListing, next.matchListing, c, l);
      sameOutcome(legacy.screenPrivate, next.screenPrivate, cards, l);
    }
    for (const md of ["Magánszemély hirdetése", "Iroda összes hirdetése", "ingatlaniroda", "semmi"])
      sameOutcome(legacy.advertiserKind, next.advertiserKind, md);
    for (const md of [
      '[x](https://partner.ingatlan.com/abc "Kovács Béla")',
      "[![Nagy Éva](a.png)](https://partner.ingatlan.com/q)",
      "Szabó Gábor City Life Debrecen iroda",
      "FN Tóth Anna Mária City Life Debrecen",
      "üres",
    ])
      sameOutcome(legacy.ownerFromDetail, next.ownerFromDetail, md);
  });
});

describe("City Life kínálat", () => {
  const img = (n: number) => `![Kép](https://ip.ingatlancdn.com/resize/office/${n}.jpg)`;
  const catalog = (n: number) =>
    `Fejléc\nMegbízásaink\n${img(1)}\n45 M Ft Eladó téglalakás\nDebrecen, Belváros\nAlapterület 60 m²\nSzobák 2\n${img(2)}\n89,9 M Ft Családi ház\nHajdúsámson\nAlapterület 120 m²\nTelekterület 600 m²\nSzobák\n4\n1 / ${n}\n`;
  it("catalogUrl / catalogPages / priceMillions", () => {
    for (const p of [1, 2, 9]) sameOutcome(legacy.catalogUrl, next.catalogUrl, p);
    for (const [md, meta] of [
      ["1 / 7", undefined],
      ["nincs", { pageCount: 4 }],
      ["nincs", {}],
      ["0 / 0", { pageCount: "x" }],
    ] as const)
      sameOutcome(legacy.catalogPages, next.catalogPages, md, meta);
    for (const t of ["45 M Ft", "1 250 000 Ft", "89,9 M Ft", "nincs ár", "12.5 M Ft"])
      sameOutcome(legacy.priceMillions, next.priceMillions, t);
  });
  it("parseCatalogPage és filterCatalog", () => {
    const page = {
      markdown: catalog(3),
      links: ["https://ingatlan.com/1001", "https://ingatlan.com/1002/", "https://masik.hu/x"],
    };
    for (const n of [1, 2]) sameOutcome(legacy.parseCatalogPage, next.parseCatalogPage, page, n);
    sameOutcome(legacy.parseCatalogPage, next.parseCatalogPage, { markdown: "üres", links: [] }, 1);
    const listings = next.parseCatalogPage(page, 1);
    for (const l of leads) {
      sameOutcome(legacy.filterCatalog, next.filterCatalog, listings, l);
      for (const x of listings) sameOutcome(legacy.describeMatch, next.describeMatch, x, l);
    }
  });
});

describe("városrész-egyezés (szándékos eltérés a régitől)", () => {
  const listing = (location: string) =>
    ({
      title: "Lakás",
      url: "https://ingatlan.com/1",
      price: "45 M Ft",
      priceMillions: 45,
      location,
      area: "60 m²",
      areaSqm: 60,
      lotSize: "",
      rooms: "2",
      roomCount: 2,
      basics: "",
      page: 1,
    }) satisfies next.Listing;

  it("összetett és több városrész bármelyik tagja egyezik", () => {
    expect(next.districtMatches("Debrecen, Belváros", "Belváros-Egyetemváros")).toBe(true);
    expect(next.districtMatches("Debrecen, Egyetemváros", "Belváros-Egyetemváros")).toBe(true);
    expect(next.districtMatches("Debrecen, Józsa", "Belváros, Józsa")).toBe(true);
    expect(next.districtMatches("Debrecen, Józsa", "Belváros")).toBe(false);
    // Az általános tag („kerület”) önmagában nem egyezés.
    expect(next.districtMatches("Budapest, XI. kerület", "XIII. kerület")).toBe(false);
    expect(next.districtMatches("Budapest, XIII. kerület", "XIII. kerület")).toBe(true);
  });

  it("magánhirdetés: csak települést mutató kártya ellenőrzendő, más városrész kiesik", () => {
    const want = lead({ district: "Belváros-Egyetemváros" });
    expect(next.matchListing(listing("Debrecen, Belváros"), want).status).toBe("match");
    expect(next.matchListing(listing("Debrecen"), want)).toEqual({
      status: "unknown",
      missing: ["városrész"],
    });
    expect(next.matchListing(listing("Debrecen, Józsa"), want).status).toBe("mismatch");
  });

  it("City Life kínálat: összetett városrész-név is egyezik", () => {
    const want = lead({ district: "Belváros-Egyetemváros" });
    expect(next.filterCatalog([listing("Debrecen, Belváros")], want)).toHaveLength(1);
    expect(next.filterCatalog([listing("Debrecen, Józsa")], want)).toHaveLength(0);
  });
});

describe("nappali és hálószoba a részletes ellenőrzésben (a régi missingDetailCriteria szerint)", () => {
  const withRooms = lead({ livingRoomRequired: true, bedroomCount: "2" });

  it("üres szövegnél mindkettő hiányzik, így a részletes ellenőrzés elindul", () => {
    expect(next.missingRequired("", withRooms)).toEqual(["nappali", "2 hálószoba"]);
    expect(next.missingFromDetail("", withRooms)).toEqual(["nappali", "2 hálószoba"]);
  });

  it("a szövegből igazolható (ékezet és kisbetű nem számít)", () => {
    const text = "Tágas NAPPALI + 2 hálószoba, erkély";
    expect(next.missingRequired(text, withRooms)).toEqual([]);
    expect(next.missingFromDetail(text, withRooms)).toEqual([]);
  });

  it("rövid „2 háló” alak is elfogadott, más szám nem", () => {
    expect(next.missingFromDetail("nappali, 2 háló", withRooms)).toEqual([]);
    expect(next.missingFromDetail("nappali, 3 hálószoba", withRooms)).toEqual(["2 hálószoba"]);
  });

  it("nappali és hálószoba nélküli igénynél nem ad hozzá hiányt", () => {
    expect(next.missingFromDetail("", lead())).toEqual([]);
  });

  it("a találat indoklása említi őket", () => {
    const text = next.describeMatch(
      { url: "https://ingatlan.com/1", price: "50 M Ft" } as next.Listing,
      withRooms,
    );
    expect(text).toContain("nappali");
    expect(text).toContain("2 hálószoba");
  });
});
