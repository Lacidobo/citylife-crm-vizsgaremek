import { describe, expect, it } from "vitest";
import * as fm from "../src/fresh-meat";
import * as offer from "../src/fresh-offer";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyCustomers from "./legacy/fresh-meat-customers.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacy from "./legacy/fresh-meat-domain.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyOffer from "./legacy/fresh-meat-offer.mjs";

const NOW = Date.parse("2026-11-02T10:00:00Z");
const flags = (f: unknown) => ({
  CRM_FEATURE_FLAGS: typeof f === "string" ? f : JSON.stringify({ fresh_meat: f }),
});

describe("Fresh Meat: kapcsoló és alapok", () => {
  const envs = [
    flags({
      enabled: true,
      userIds: ["szilagyi-laszlo", "masik"],
      colleagueAccess: true,
      notifications: "lead-owner",
    }),
    flags({ enabled: true, userIds: ["masik"], colleagueAccess: true, notifications: "boss-only" }),
    flags({ enabled: true, userIds: [5, "szilagyi-laszlo"] }),
    flags({ enabled: false, userIds: ["szilagyi-laszlo"] }),
    flags("nem json"),
    {},
    flags({ enabled: true }),
  ];
  it.each(envs.map((e, i) => [i, e]))("config / requireFresh #%s", (_i, env) => {
    sameOutcome(legacy.config, fm.freshConfig, env);
    for (const viewer of [{ id: "szilagyi-laszlo" }, { id: "masik" }, { id: "x" }, null, {}])
      sameOutcome(legacy.requireFresh, fm.requireFresh, viewer, env);
  });
  it("a kijelölt felhasználó colleagueAccess nélkül is hozzáfér (szándékos eltérés a réginél)", () => {
    const env = flags({ enabled: true, userIds: ["szilagyi-laszlo", "masik"] });
    expect(fm.freshConfig(env).userIds).toEqual(["szilagyi-laszlo", "masik"]);
    expect(fm.requireFresh({ id: "masik" }, env).enabled).toBe(true);
    expect(() => fm.requireFresh({ id: "x" }, env)).toThrow();
    // a lead-owner értesítés továbbra is csak colleagueAccess-szel él
    expect(
      fm.freshConfig(flags({ enabled: true, userIds: ["masik"], notifications: "lead-owner" }))
        .notifications,
    ).toBe("preview");
  });
  it("positive / folded / canonicalType / numberValue", () => {
    for (const v of [1, 0, -1, 1.5, "3", NaN, null, 2 ** 60])
      sameOutcome(legacy.positive, fm.positive, v);
    for (const v of ["Árvíztűrő  TÜKÖR", "", null, 5]) sameOutcome(legacy.folded, fm.folded, v);
    for (const v of ["Lakás", "panel lakás", "családi ház", "ipari ingatlan", "Palota", "", null])
      sameOutcome(legacy.canonicalType, fm.canonicalType, v);
    for (const v of ["12", "12,5", " 1 200 ", "-3", "abc", "", null, undefined, 0, 1e15, "1.2.3"])
      sameOutcome(legacy.numberValue, fm.numberValue, v);
  });
  it("money: egységek, devizák, szövegek", () => {
    for (const v of [
      "45",
      "45 M Ft",
      "45 millió",
      "45000000",
      "45 000 000 Ft",
      "99999",
      "100000",
      "12,5 millió forint",
      "100 EUR",
      "$5",
      "",
      null,
      "abc",
      "30 huf",
    ]) {
      for (const unit of [undefined, "huf", "million"])
        sameOutcome(legacy.money, fm.money, v, unit);
    }
  });
  it("budgetRange: min/max, szöveges, fordított, üres", () => {
    const leads = [
      {},
      { min_budget: "30", max_budget: "45" },
      { min_budget: "50", max_budget: "40" },
      { max_budget: "40 M" },
      { budget: "30-40" },
      { budget: "40-30" },
      { budget: "legfeljebb 50 millió" },
      { budget: "max. 45" },
      { budget: "50 alatt" },
      { budget: "abc" },
      { budget: "20 – 30 M Ft" },
    ];
    for (const l of leads) sameOutcome(legacy.budgetRange, fm.budgetRange, l);
  });
});

const good = (over: Record<string, unknown> = {}) => ({
  propertyType: "Lakás",
  city: "Debrecen",
  price: "45",
  area: "60",
  rooms: "3",
  ...over,
});
describe("Fresh Meat: validateProperty és keresés előfeltételei", () => {
  const inputs: unknown[] = [
    good(),
    good({ transaction: "rent" }),
    good({ transaction: "x" }),
    good({ priceUnit: "eur" }),
    good({ propertyType: "Palota" }),
    good({ price: "abc" }),
    good({ area: "-1" }),
    good({ rooms: "x" }),
    good({ bedrooms: "2" }),
    good({ bedrooms: "2.5" }),
    good({ bedrooms: "101" }),
    good({ city: 5 }),
    good({ title: "t".repeat(200) }),
    good({ listingUrl: "https://www.ingatlan.com/123" }),
    good({ listingUrl: "http://ingatlan.com/1" }),
    good({ listingUrl: "https://evil.example/1" }),
    good({ listingUrl: "https://u:p@ingatlan.com/1" }),
    good({ listingUrl: "nem url" }),
    good({ sellerEmail: "a@b.hu" }),
    good({ sellerEmail: "rossz" }),
    good({ sellerPhone: "+36 30 123 4567" }),
    good({ sellerPhone: "12" }),
    good({ sellerPhone: "abc" }),
    good({ features: { elevator: "yes", balcony: "no", parking: "unknown" } }),
    good({ features: { elevator: "talán" } }),
    good({ features: [] }),
    good({ features: null }),
    {},
    null,
    [],
    "szöveg",
    good({ plotArea: "300", description: "d".repeat(5001) }),
    good({ price: 1e13 }),
  ];
  it.each(inputs.map((v, i) => [i, v]))("validateProperty #%s", (_i, value) => {
    sameOutcome(legacy.validateProperty, fm.validateProperty, value);
    const ok = (() => {
      try {
        return fm.validateProperty(value);
      } catch {
        return null;
      }
    })();
    if (ok) {
      sameOutcome(legacy.givenCount, fm.givenCount, ok);
      sameOutcome(legacy.requireSearch, fm.requireSearch, ok);
      sameOutcome(legacy.roomSummary, fm.roomSummary, ok);
      sameOutcome(legacy.prefilter, fm.prefilter, ok);
    }
  });
  it("sikeres validáció nem triviális", () => {
    expect(fm.validateProperty(good({ features: { elevator: "yes" } })).features).toEqual({
      elevator: "yes",
      balcony: "unknown",
      garden: "unknown",
      parking: "unknown",
      livingRoom: "unknown",
    });
    expect(fm.validateProperty(good()).title).toBe("Lakás – Debrecen");
  });
  it("canPair", () => {
    for (const viewer of [
      { id: "a", canViewAll: true },
      { id: "a" },
      { id: "a", canViewAll: false },
    ])
      for (const lead of [{ owner_id: "a" }, { owner_id: "b" }])
        sameOutcome(legacy.canPair, fm.canPair, viewer, lead);
  });
});

describe("Fresh Meat: ügyféligény-összehasonlítás (compare)", () => {
  const lead = (over: Record<string, unknown> = {}) => ({
    id: 1,
    name: "Kiss",
    owner_id: "o1",
    owner_name: "Ó",
    status: "open",
    property_type: "Lakás",
    property_subtype: "",
    city: "Debrecen",
    district: "",
    location: "",
    min_budget: "30",
    max_budget: "50",
    budget: "",
    min_area: "50",
    room_count: "2",
    condition: "",
    required_conditions: "",
    preferred_conditions: "",
    floor_preference: "",
    elevator_required: 0,
    balcony_required: 0,
    living_room_required: 0,
    bedroom_count: "",
    closed_reason: "",
    closed_at: "",
    updated_at: "2026-10-01T00:00:00Z",
    created_at: "2026-01-01",
    ...over,
  });
  const properties = [
    fm.validateProperty(good()),
    fm.validateProperty(good({ price: "80" })),
    fm.validateProperty(good({ city: "Hajdúszoboszló" })),
    fm.validateProperty(good({ area: "40" })),
    fm.validateProperty(good({ rooms: "1" })),
    fm.validateProperty(
      good({
        district: "Józsa",
        condition: "felújított",
        features: { elevator: "yes", balcony: "no" },
      }),
    ),
    fm.validateProperty({ propertyType: "Ház", city: "Debrecen" }),
    fm.validateProperty(good({ plotArea: "300", propertySubtype: "Családi ház" })),
    fm.validateProperty({ city: "Debrecen", price: "45" }),
    fm.validateProperty(good({ transaction: "rent", price: "250000" })),
  ];
  const leads = [
    lead(),
    lead({ property_type: "Ház" }),
    lead({ min_budget: "", max_budget: "", budget: "30-40" }),
    lead({ min_budget: "60", max_budget: "40" }),
    lead({ district: "Józsa" }),
    lead({ district: "mindegy" }),
    lead({ status: "closed", closed_reason: "bought_elsewhere", closed_at: "2026-09-01" }),
    lead({ closed_reason: "do_not_contact" }),
    lead({ updated_at: "2020-01-01" }),
    lead({ updated_at: "", created_at: "" }),
    lead({ elevator_required: 1, balcony_required: true }),
    lead({ city: "", location: "Debrecen" }),
    lead({ city: "", location: "Debrecen, Józsa" }),
    lead({ condition: "felújított", property_subtype: "Családi ház" }),
    lead({ required_conditions: "lift", preferred_conditions: "kert", floor_preference: "2." }),
    lead({ room_count: "" }),
    lead({ min_area: "" }),
    lead({ min_budget: "", max_budget: "", budget: "" }),
  ];
  it("a teljes mátrix azonos", () => {
    let eligible = 0;
    let differing = 0;
    for (const p of properties) {
      for (const l of leads) {
        const r = sameOutcome(legacy.compare, fm.compare, p, l, NOW) as {
          ok?: { eligible: boolean; different: string[] };
        };
        if (r.ok?.eligible) eligible++;
        if (r.ok?.different.length) differing++;
      }
    }
    expect(eligible).toBeGreaterThan(10);
    expect(differing).toBeGreaterThan(10);
  });
  it("notificationPlans", () => {
    const p = { ...properties[0], id: 9, revision: 2, title: "Lakás – Debrecen" };
    const matches = leads.flatMap((l, i) => [
      fm.compare(p, { ...l, id: i + 1, owner_id: i % 2 ? "o1" : "o2" }, NOW),
    ]);
    const actor = { id: "u", name: "Névtelen" };
    sameOutcome(legacy.notificationPlans, fm.notificationPlans, p, matches, actor);
    expect(fm.notificationPlans(p, matches, actor).length).toBeGreaterThan(0);
  });
});

describe("Fresh Meat: ajánlat és ügyfél-segédek", () => {
  it("validateOfferMinimum", () => {
    const cases: unknown[] = [
      good(),
      good({ propertyType: " Ház " }),
      good({ price: "0" }),
      good({ area: "" }),
      good({ city: "null" }),
      good({ city: "c".repeat(121) }),
      good({ priceUnit: "eur" }),
      good({ transaction: "rent", price: "250000" }),
      {},
      null,
      "x",
      [],
      good({ propertyType: "Palota" }),
    ];
    for (const c of cases)
      sameOutcome(legacyOffer.validateOfferMinimum, offer.validateOfferMinimum, c);
  });
  it("freshCustomerOffer: a milliós ár egész forintra kerekül", () => {
    const offerData = offer.freshCustomerOffer(
      good({ price: 64.9, priceUnit: "million" }),
      1,
      { name: "Teszt", officialPhone: "+3612345678" },
      null,
    );
    expect(offerData.price).toBe("64 900 000 Ft");
  });
  it("freshCustomerOffer: a legacy-hívás ugyanazt adja (hivatalos telefonszámmal)", () => {
    const user = { id: "szilagyi-laszlo", name: " Teszt Elek ", email: "t@e.hu" };
    const legacyPhone = legacyOffer.freshCustomerOffer(
      good({
        description: "d".repeat(900),
        features: { elevator: "yes", balcony: "no", parking: "yes" },
        floor: "2",
        plotArea: "300.5",
      }),
      7,
      user,
      { id: "ph1" },
    ).contact.phone;
    for (const p of [
      good(),
      good({ transaction: "rent", priceUnit: "huf", price: "250000" }),
      good({
        description: "d".repeat(900),
        features: { elevator: "yes", balcony: "no", parking: "yes" },
        floor: "2",
        plotArea: "300.5",
      }),
      good({ city: "null", rooms: "x" }),
    ]) {
      for (const photo of [null, { id: "ph1" }]) {
        const a = sameOutcome(
          () => ({ ...legacyOffer.freshCustomerOffer(p, 7, user, photo), contact: undefined }),
          () => ({
            ...offer.freshCustomerOffer(p, 7, { ...user, officialPhone: legacyPhone }, photo),
            contact: undefined,
          }),
        ) as { ok: Record<string, string> };
        expect(a.ok.offerCode).toBe("FM-0007");
      }
    }
    sameOutcome(
      legacyOffer.freshCustomerOffer,
      (p: never, id: never, m: never, ph: never) => offer.freshCustomerOffer(p, id, m, ph),
      good(),
      0,
      user,
      null,
    );
  });
  it("officialContact: telefonszám nélkül 409 + kód; számmal visszaadja", () => {
    const missing = (() => {
      try {
        offer.officialContact({ name: "A", officialPhone: " " });
        return null;
      } catch (e) {
        return e as fm.FreshError;
      }
    })();
    expect([missing?.status, missing?.code]).toEqual([409, "CONTACT_PHONE_UNCONFIGURED"]);
    expect(
      offer.officialContact({ name: " A ", email: " a@b.hu ", officialPhone: "+36 1 000 0001" }),
    ).toEqual({ name: "A", email: "a@b.hu", phone: "+36 1 000 0001" });
  });
  it("normalizeFreshPhone / profileReady", () => {
    for (const v of [
      "+36 30 123 4567",
      "06301234567",
      "0036301234567",
      "36301234567",
      "(30) 123-4567",
      "",
      null,
      undefined,
      5,
    ])
      sameOutcome(legacyCustomers.phone, offer.normalizeFreshPhone, v);
    const leads = [
      {},
      { property_type: "Lakás" },
      { property_type: "Lakás", city: "Deb" },
      { property_type: "Lakás", budget: "  " },
      { property_type: "Lakás", min_area: 50 },
      { property_type: "Lakás", room_count: 0 },
    ];
    for (const l of leads) sameOutcome(legacyCustomers.profileReady, offer.profileReady, l);
  });
  // Szándékos eltérés a régi viselkedéstől: az ingatlantípus nem kötelező, elég egy keresési mező.
  it("profileReady: típus nélkül is kész, ha van keresési mező", () => {
    expect(offer.profileReady({ city: "Hajdúszoboszló" })).toBe(true);
    expect(offer.profileReady({ property_type: " ", min_budget: "60" })).toBe(true);
    expect(offer.profileReady({ property_type: "Lakás" })).toBe(false);
    expect(offer.profileReady({})).toBe(false);
  });
});
