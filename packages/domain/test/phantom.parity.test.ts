import { describe, expect, it } from "vitest";
import * as next from "../src/phantom";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacy from "./legacy/phantom-pure.mjs";

const lead = (over: Record<string, unknown> = {}) => ({
  inquiryReason: "vásárlás",
  city: "Debrecen",
  district: "",
  location: "Debrecen",
  propertyType: "Lakás",
  minBudget: "",
  maxBudget: "",
  budget: "",
  minArea: "",
  roomCount: "",
  condition: "",
  ...over,
});
const property = (over: Record<string, unknown> = {}) => ({
  id: 7,
  internalCode: "F-0007",
  status: "active",
  city: "Debrecen",
  district: "Belváros",
  addressPartial: "Piac u.",
  transactionType: "sale",
  propertyType: "Lakás",
  price: "45 M Ft",
  area: "60",
  roomCount: "3",
  condition: "felújított",
  shortDescription: "Szép",
  lotArea: "",
  floor: "2",
  lift: "van",
  balconyTerrace: "",
  garageParking: "",
  heating: "gáz",
  otherParameters: "",
  ownerName: "Titkos",
  ownerPhone: "+36",
  ownerEmail: "a@b.hu",
  internalNote: "n",
  imageObjectKey: "k/1.jpg",
  imageFileName: "1.jpg",
  uploadedById: "u1",
  uploadedByName: "U Egy",
  uploadedByInitials: "UE",
  managedById: "m1",
  managedByName: "M Egy",
  managedByInitials: "ME",
  updatedById: "m1",
  updatedByName: "M Egy",
  lastCheckedAt: "2000-01-01T00:00:00Z",
  createdAt: "x",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});
const leads = [
  lead(),
  lead({ inquiryReason: "kiadó lakást keres" }),
  lead({ minBudget: "40", maxBudget: "50" }),
  lead({ maxBudget: "30" }),
  lead({ budget: "60" }),
  lead({ minArea: "70" }),
  lead({ roomCount: "4" }),
  lead({ roomCount: "2" }),
  lead({ district: "Belváros" }),
  lead({ district: "Józsa" }),
  lead({ city: "", location: "Hajdúsámson" }),
  lead({ propertyType: "Ház" }),
  lead({ propertyType: "" }),
  lead({ condition: "felújított" }),
  lead({ condition: "felújítandó" }),
  lead({ city: "", location: "" }),
];
const properties = [
  property(),
  property({ status: "paused" }),
  property({ transactionType: "rent" }),
  property({ price: "" }),
  property({ price: "45000000" }),
  property({ price: "45 millió" }),
  property({ area: "" }),
  property({ roomCount: "" }),
  property({ roomCount: "2+1 fél" }),
  property({ city: "Hajdúsámson" }),
  property({ condition: "" }),
  property({ propertyType: "Családi ház" }),
];

describe("fantom: egyeztetés", () => {
  it("priceMillions / transactionTypeOf / looseMatch", () => {
    for (const v of ["45 M Ft", "45000000", "45 millió", "99999", "100000", "", "12,5 M", "x"])
      sameOutcome(legacy.priceMillions, next.phantomPriceMillions, v);
    for (const r of ["vásárlás", "Kiadó", "bérlet", "berelni szeretne", "", "kiadás"])
      sameOutcome(legacy.transactionTypeOf, next.transactionTypeOf, { inquiryReason: r });
    for (const [a, b] of [
      ["Debrecen", "debrecen"],
      ["Debrecen", ""],
      ["Debrecen Belváros", "Belváros"],
      ["a", "b"],
      ["", "x"],
    ])
      sameOutcome(legacy.looseMatch, next.looseMatch, a, b);
  });
  it("matches / filterMatches / describe a teljes mátrixon", () => {
    let hits = 0;
    for (const l of leads) {
      for (const p of properties) {
        const r = sameOutcome(legacy.matches, next.phantomMatchesLead, p, l) as { ok: boolean };
        if (r.ok) hits++;
        sameOutcome(legacy.describe, next.describePhantomMatch, l, p);
      }
      sameOutcome(legacy.filterMatches, next.filterPhantomMatches, properties, l);
      sameOutcome(legacy.describe, next.describePhantomMatch, l);
    }
    expect(hits).toBeGreaterThan(5); // a mátrix nem csupa elutasítás
    expect(hits).toBeLessThan(leads.length * properties.length);
  });
});

describe("fantom: aktiválás, tisztítás, DTO", () => {
  it("activationError / isActive / assertActivatable", () => {
    for (const i of [
      { city: "", propertyType: "x", transactionType: "sale" },
      { city: "a", propertyType: " ", transactionType: "sale" },
      { city: "a", propertyType: "b", transactionType: "x" },
      { city: "a", propertyType: "b", transactionType: "rent" },
    ]) {
      sameOutcome(legacy.activationError, next.activationError, i);
      sameOutcome(legacy.assertActivatable, next.assertPhantomActivatable, i);
    }
    for (const s of ["active", "draft", ""]) sameOutcome(legacy.isActive, next.isPhantomActive, s);
  });
  it("sanitize: érvényes, piszkozat, és minden hibaág", () => {
    const good = {
      city: " Debrecen ",
      propertyType: "Lakás",
      transactionType: "sale",
      status: "active",
      ownerEmail: " A@B.HU ",
      shortDescription: "x\r\ny",
      price: "p".repeat(500),
    };
    for (const [input, draft] of [
      [good, false],
      [good, true],
      [{}, true],
      [{}, false],
      [{ ...good, ownerEmail: "rossz" }, false],
      [{ ...good, transactionType: "x" }, false],
      [{ ...good, status: "valami" }, false],
      [{ ...good, city: "" }, false],
      [{ ...good, propertyType: "" }, false],
      [{ ...good, ownerEmail: "rossz" }, true],
    ] as const) {
      sameOutcome(legacy.sanitize, next.sanitizePhantomInput, input, draft);
    }
  });
  it("clip / canEdit / imageUrl / toDto", () => {
    for (const v of ["  a\r\nb  ", null, undefined, 5, "x".repeat(600)]) {
      sameOutcome(legacy.clip, next.clip, v);
      sameOutcome(legacy.clip, next.clip, v, 3);
    }
    for (const a of [
      { id: "u1", role: "sales" },
      { id: "m1", role: "sales" },
      { id: "zz", role: "sales" },
      { id: "zz", role: "admin" },
    ]) {
      sameOutcome(legacy.canEdit, next.canEditPhantom, a, property());
      for (const p of [
        property(),
        property({ imageObjectKey: "" }),
        property({ status: "paused", lastCheckedAt: "2999-01-01T00:00:00Z" }),
        property({ lastCheckedAt: "nem dátum" }),
      ]) {
        sameOutcome(legacy.toDto, next.phantomToDto, p, a);
        sameOutcome(legacy.imageUrl, next.phantomImageUrl, p);
      }
    }
    sameOutcome(
      () => legacy.statuses,
      () => [...next.PHANTOM_STATUSES],
    );
    sameOutcome(
      () => legacy.maxImageBytes,
      () => next.MAX_IMAGE_BYTES,
    );
    sameOutcome(
      () => [...legacy.imageTypes],
      () => [...next.IMAGE_TYPES],
    );
  });
  it("isStale: 30 napos határ", () => {
    const now = Date.parse("2026-10-27T00:00:00Z");
    for (const d of [
      "2026-09-27T00:00:00Z",
      "2026-09-28T00:00:00Z",
      "2026-10-26T00:00:00Z",
      "rossz",
      "",
    ]) {
      for (const days of [undefined, 7])
        sameOutcome(legacy.isStale, next.isCheckStale, d, now, days);
    }
  });
});
