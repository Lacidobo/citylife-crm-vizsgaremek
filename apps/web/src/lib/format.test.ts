import { describe, expect, it } from "vitest";
import type { Lead } from "../api/types";
import {
  budgetLabel,
  closeReasonLabel,
  dateKey,
  dateTime,
  isDue,
  isOverdue,
  matchesQuery,
  relativeTime,
  shortDate,
  todayKey,
} from "./format";

const lead = (overrides: Partial<Lead> = {}): Lead =>
  ({
    id: 1,
    name: "Kovács Anna",
    phone: "+36301234567",
    email: "anna@example.com",
    city: "Budapest",
    district: "V. kerület",
    location: "",
    ownerName: "Nagy Péter",
    propertyType: "Lakás",
    minBudget: "",
    maxBudget: "60",
    budget: "",
    status: "open",
    nextFollowUpAt: "",
    ...overrides,
  }) as Lead;

describe("magyar megjelenítés", () => {
  it("rövid dátumot ad, hibás értékre gondolatjelet", () => {
    expect(shortDate("2026-11-03")).toBe("nov. 3.");
    expect(shortDate("")).toBe("–");
    expect(shortDate(null)).toBe("–");
  });

  it("budapesti időre váltja az UTC időbélyeget", () => {
    expect(dateTime("2026-01-15T12:00:00Z")).toBe("2026. 01. 15. 13:00");
    expect(dateTime("2026-01-15 12:00:00")).toBe("2026. 01. 15. 13:00");
  });

  it("a naptári napot Budapest szerint számolja", () => {
    expect(dateKey("2026-01-15T23:30:00Z")).toBe("2026-01-16");
    expect(todayKey(new Date("2026-10-27T23:30:00Z"))).toBe("2026-10-28");
  });

  it("relatív időt ad a friss bejegyzésekhez", () => {
    const now = new Date("2026-10-27T12:00:00Z");
    expect(relativeTime("2026-10-27T11:58:00Z", now)).toBe("2 perce");
    expect(relativeTime("2026-10-27T09:00:00Z", now)).toBe("3 órája");
    expect(relativeTime("2026-10-26T12:00:00Z", now)).toBe("tegnap");
    expect(relativeTime("2026-10-24T12:00:00Z", now)).toBe("3 napja");
    expect(relativeTime("2026-10-20T12:00:00Z", now)).toBe("okt. 20.");
  });

  it("esedékesség és lejárat", () => {
    expect(isDue(lead({ nextFollowUpAt: "2026-10-27" }), "2026-10-27")).toBe(true);
    expect(isDue(lead({ nextFollowUpAt: "2026-10-27" }), "2026-10-26")).toBe(false);
    expect(isDue(lead({ status: "closed", nextFollowUpAt: "2026-10-20" }), "2026-10-27")).toBe(
      false,
    );
    expect(isOverdue(lead({ nextFollowUpAt: "2026-10-26" }), "2026-10-27")).toBe(true);
    expect(isOverdue(lead({ nextFollowUpAt: "2026-10-27" }), "2026-10-27")).toBe(false);
  });

  it("ékezet- és kisbetű-függetlenül keres", () => {
    expect(matchesQuery(lead(), "szilagyi")).toBe(false);
    expect(matchesQuery(lead({ name: "Szilágyi László" }), "szilagyi")).toBe(true);
    expect(matchesQuery(lead({ ownerName: "Nagy Péter" }), "NAGY")).toBe(true);
    expect(matchesQuery(lead(), "   ")).toBe(true);
    expect(matchesQuery(lead(), "debrecen")).toBe(false);
  });

  it("bármely ügyféladatra keres: leírás, ok, cím, igény, eladó ingatlan", () => {
    expect(
      matchesQuery(lead({ knownDetails: "Két gyereke van, kutyával költözik" }), "kutya"),
    ).toBe(true);
    expect(matchesQuery(lead({ inquiryReason: "Válás miatt költözik" }), "valas")).toBe(true);
    expect(matchesQuery(lead({ address: "Petőfi utca 12." }), "petofi")).toBe(true);
    expect(matchesQuery(lead({ requiredConditions: "erkély, lift" }), "lift")).toBe(true);
    expect(matchesQuery(lead({ nextFollowUpNote: "Hívd vissza hétfőn" }), "hetfo")).toBe(true);
    const seller = lead({
      customerRole: "seller",
      sellerDetails: JSON.stringify({
        city: "Szentendre",
        address: "Duna-part 3",
        freshMeat: true,
      }),
    });
    expect(matchesQuery(seller, "szentendre")).toBe(true);
    expect(matchesQuery(seller, "fresh meat")).toBe(true);
    expect(matchesQuery(seller, "elado")).toBe(true);
    // A belső azonosítókra és a JSON kulcsaira nem talál.
    expect(matchesQuery(lead({ ownerId: "user-xyz" }), "user-xyz")).toBe(false);
    expect(matchesQuery(seller, "freshmeat")).toBe(false);
  });

  it("több szónál mindegyiknek egyeznie kell, bármilyen sorrendben", () => {
    const anna = lead({ city: "Budapest", knownDetails: "Panorámás lakást szeretne" });
    expect(matchesQuery(anna, "panoramas budapest")).toBe(true);
    expect(matchesQuery(anna, "budapest debrecen")).toBe(false);
  });

  it("telefonszámra formátumtól függetlenül talál", () => {
    expect(matchesQuery(lead(), "06 30 123 4567")).toBe(true);
    expect(matchesQuery(lead(), "+36-30-123-4567")).toBe(true);
    expect(matchesQuery(lead({ phone: "06 20 555 1234" }), "+36205551234")).toBe(true);
    expect(matchesQuery(lead(), "06 30 999 9999")).toBe(false);
  });

  it("a jegyzetekben és a párosított ingatlanokban is keres", () => {
    const related = {
      notes: [{ body: "Megtekintés után tetszett neki a terasz", actorName: "Nagy Péter" }],
      matches: [{ title: "Napfényes lakás", reference: "CL-4821", listingOwnerName: "Szabó Éva" }],
    } as unknown as Parameters<typeof matchesQuery>[2];
    expect(matchesQuery(lead(), "terasz", related)).toBe(true);
    expect(matchesQuery(lead(), "cl-4821", related)).toBe(true);
    expect(matchesQuery(lead(), "szabo eva", related)).toBe(true);
    expect(matchesQuery(lead(), "terasz")).toBe(false);
  });

  it("az árkeretet olvashatóan írja", () => {
    expect(budgetLabel(lead({ minBudget: "40", maxBudget: "60" }))).toBe("40–60 millió forint");
    expect(budgetLabel(lead({ minBudget: "", maxBudget: "60" }))).toBe(
      "legfeljebb 60 millió forint",
    );
    expect(budgetLabel(lead({ minBudget: "40", maxBudget: "" }))).toBe("legalább 40 millió forint");
    expect(budgetLabel(lead({ minBudget: "", maxBudget: "", budget: "megegyezés szerint" }))).toBe(
      "megegyezés szerint",
    );
  });

  it("a lezárási okot magyarul adja", () => {
    expect(closeReasonLabel("bought_from_us")).toBe("Tőlünk vásárolt");
    expect(closeReasonLabel("ismeretlen")).toBe("ismeretlen");
  });
});

describe("forint", () => {
  it("ezres tagolás, a szöveges ár változatlan", async () => {
    const { forint } = await import("./format");
    expect(forint("49900000")).toBe("49 900 000 Ft");
    expect(forint("49 900 000")).toBe("49 900 000 Ft");
    expect(forint("52,9 M Ft")).toBe("52,9 M Ft");
    expect(forint("Megegyezés szerint")).toBe("Megegyezés szerint");
    expect(forint("52,9 millió")).toBe("52,9 millió Ft");
    expect(forint("")).toBe("");
  });
});
