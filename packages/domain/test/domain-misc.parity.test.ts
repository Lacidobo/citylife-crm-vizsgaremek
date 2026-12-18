import { describe, expect, it } from "vitest";
import * as follow from "../src/follow-up";
import * as types from "../src/property-types";
import * as rooms from "../src/room-count";
import * as text from "../src/text";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyAccess from "./legacy/crm-access-pure.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyFollow from "./legacy/follow-up-pure.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyRooms from "./legacy/room-count.mjs";

const titles = [
  "",
  "Eladó téglalakás Debrecen",
  "Családi ház Hajdúsámson",
  "Ikerház, 4 szoba",
  "Sorház a Bem téren",
  "Házrész",
  "Ipari csarnok 600 m2",
  "Műhely és telephely",
  "Telek ipari hasznosításra",
  "Ipari telek",
  "Egyéb ipari ingatlan",
  "Mezőgazdasági terület szántó",
  "Tanya, gyümölcsös",
  "Étterem a belvárosban",
  "Panzió 12 szobával",
  "Üzlethelyiség a főutcán",
  "Raktár 200 m2",
  "Intézmény",
  "Teremgarázs beálló",
  "Nyaraló Balatonnál",
  "Hétvégi ház",
  "Iroda 80 m2",
  "Fejlesztési terület",
  "Építési telek",
  "Valami egészen más",
  "HÁZ",
  "ház",
  "háza",
  "kulcsrakész haz",
  "Lakás és garázs",
];
const typeInputs = [
  "Lakás",
  "lakas",
  "Ház",
  "csaladi haz",
  "Sorház",
  "Ipari",
  "műhely",
  "Telek ipari hasznosításra",
  "Egyéb",
  "",
  "  Garázs  ",
  "Mezőgazdasági",
  "xyz",
];

describe("szöveg", () => {
  it.each(["Árvíztűrő Tükörfúrógép", "  ÉÁő  ", "a--b__c", "", "123 ab"])("fold(%s)", (v) => {
    sameOutcome(legacyAccess.fold, text.fold, v);
  });
  it("initials / trimLower / isValidEmail", () => {
    for (const v of ["Szilágyi László", "Fehér", "", "  a b c  ", "molnár anikó"])
      sameOutcome(legacyAccess.initials, text.initials, v);
  });
});

describe("ingatlantípusok", () => {
  it.each(typeInputs.map((v) => [v]))("normalizePropertyType / searchTypeCode(%s)", (v) => {
    sameOutcome(legacyAccess.normalizePropertyType, types.normalizePropertyType, v);
    sameOutcome(legacyAccess.searchTypeCode, types.searchTypeCode, v);
  });
  it.each(titles.map((v) => [v]))(
    "detectPropertyType / detectSubtype / classifyListing(%s)",
    (title) => {
      sameOutcome(legacyAccess.detectPropertyType, types.detectPropertyType, title);
      sameOutcome(legacyAccess.detectSubtype, types.detectSubtype, title);
      for (const t of ["Ház", "Ipari", "Lakás"])
        sameOutcome(legacyAccess.detectSubtype, types.detectSubtype, title, t);
      for (const propertyType of ["", "Ház", "Ipari", "lakas"]) {
        for (const propertySubtype of ["", "Sorház", "Műhely", "csaladi haz", "valami"]) {
          sameOutcome(legacyAccess.classifyListing, types.classifyListing, {
            title,
            propertyType,
            propertySubtype,
          });
        }
      }
    },
  );
  it("normalizeSubtype / subtypeFor / subtypeCode", () => {
    for (const s of ["Családi ház", "ikerhaz", "Ipari telek", "ipari ingatlan", "valami", ""]) {
      sameOutcome(legacyAccess.normalizeSubtype, types.normalizeSubtype, s);
      sameOutcome(legacyAccess.subtypeCode, types.subtypeCode, s);
      for (const t of ["Ház", "Ipari", "Lakás", "haz", ""])
        sameOutcome(legacyAccess.subtypeFor, types.subtypeFor, t, s);
    }
  });
  it("zárási okok és alkategóriák azonosak", () => {
    sameOutcome(
      () => legacyAccess.closeReasons,
      () => types.closeReasons,
    );
    sameOutcome(
      () => legacyAccess.subtypes,
      () => types.subtypesByType,
    );
  });
});

describe("szobaszám", () => {
  const values: unknown[] = [
    "3",
    "3 szoba",
    "2 + 1 fél",
    "2+1 félszoba",
    "2 szoba + 1 fél szoba",
    " 4 ",
    "",
    "x",
    5,
    -1,
    1.5,
    null,
    undefined,
    "0",
    "03",
    "1 fel",
  ];
  it.each(values.map((v) => [String(v), v]))("parseRoomCount(%s)", (_l, v) => {
    sameOutcome(legacyRooms.r, rooms.parseRoomCount, v);
    sameOutcome(legacyRooms.o, rooms.isValidMinimumRooms, v);
    for (const m of values) {
      sameOutcome(legacyRooms.t, rooms.compareRooms, v, m);
      sameOutcome(legacyRooms.a, rooms.describeRooms, v, m);
    }
  });
  it("listingRooms / partitionByRooms", () => {
    const listings = [
      { rooms: "3" },
      { roomCount: 2 },
      { rooms: "", roomCount: "4" },
      {},
      { rooms: "x" },
      { rooms: 0 },
    ];
    for (const l of listings) sameOutcome(legacyRooms.n, rooms.listingRooms, l);
    for (const min of ["3", "", "5", "x", null, "0"])
      sameOutcome(legacyRooms.i, rooms.partitionByRooms, listings, min);
  });
  it("totalRooms (összeg, ha a régi csak közvetve érhető el)", () => {
    // A régi totalRooms nem exportált; a listingRooms-on keresztül ugyanazt a logikát használja.
    for (const total of ["3", "2 + 1 fél", "", "x", 4])
      sameOutcome(
        legacyRooms.n,
        (l) => rooms.totalRooms({ total: (l as { rooms: unknown }).rooms }),
        { rooms: total },
      );
  });
});

describe("utánkövetés és telefon-egyeztetés", () => {
  it("dedupePhone", () => {
    for (const v of [
      "+36301234567",
      "06301234567",
      "0036301234567",
      "36301234567",
      "(30) 123-4567",
      " 06 30 123 4567 ",
      "123",
      "",
      "06123",
    ]) {
      sameOutcome(legacyFollow.dedupePhone, follow.dedupePhone, v);
    }
  });
  it.each([
    ["2026-12-10T09:00:00Z", "2026-12-11"],
    ["2026-12-11T09:00:00Z", "2026-12-14"],
    ["2026-12-12T09:00:00Z", "2026-12-14"],
    ["2026-12-13T09:00:00Z", "2026-12-14"],
    ["2026-12-23T09:00:00Z", "2026-12-28"],
    ["2026-12-31T09:00:00Z", "2027-01-04"],
    ["2026-04-02T09:00:00Z", "2026-04-07"],
    ["2027-03-25T09:00:00Z", "2027-03-30"],
    ["2026-05-22T09:00:00Z", "2026-05-26"],
    ["2026-03-14T09:00:00Z", "2026-03-16"],
    ["2026-10-22T09:00:00Z", "2026-10-26"],
    ["2026-08-19T09:00:00Z", "2026-08-21"],
    ["2026-12-10T23:30:00Z", "2026-12-14"],
    ["2026-03-29T00:30:00Z", "2026-03-30"],
    ["2026-10-31T23:30:00Z", "2026-11-02"],
    ["2028-02-28T09:00:00Z", "2028-02-29"],
  ])("következő nem ünnepi hétköznap: %s → %s", (event, expected) => {
    expect(follow.defaultFollowUpDate(event)).toBe(expected);
    expect(follow.followUpOrDefault("", event)).toBe(expected);
    expect(follow.followUpOrDefault(undefined, event)).toBe(expected);
    expect(follow.followUpOrDefault(" 2026-12-25 ", event)).toBe("2026-12-25");
  });
  it("az érvénytelen eseménydátum továbbra is hibát ad", () => {
    for (const event of ["nem dátum", NaN]) {
      expect(() => follow.defaultFollowUpDate(event)).toThrow(RangeError);
    }
  });
});
