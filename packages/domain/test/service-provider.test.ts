import { describe, expect, it } from "vitest";
import {
  normalizeServiceProvider,
  providerDisplayName,
  serviceProviderOf,
  statementProviderIssues,
  statementText,
} from "../src/service-provider";

const ev = {
  legalForm: "ev",
  legalName: "Szilágyiné Fekete Tünde Erzsébet",
  address: "4025 Debrecen, Példa utca 1.",
  taxNumber: "11111111129",
  registrationNumber: "10000001",
  statisticalNumber: "11111111683123109",
  registeredAt: "2018-06-01",
  state: "Működő",
  addressEffectiveFrom: "2022-08-31",
  privacyUrl: "https://city-life.hu/adatvedelem/szilagyine-fekete-tunde-erzsebet-ev/",
};

describe("szolgáltatói adatok", () => {
  it("az EV adatait normalizálja, és minden szolgáltatói hivatkozás az EV-é", () => {
    const provider = normalizeServiceProvider(ev)!;
    expect(provider.taxNumber).toBe("11111111-1-29");
    expect(providerDisplayName(provider)).toBe(
      "Szilágyiné Fekete Tünde Erzsébet egyéni vállalkozó",
    );
    const text = statementText(provider);
    expect(text).not.toMatch(/Példa Ingatlan|Kft\.|társaság munkatársától/);
    expect(text).toContain("Szilágyiné Fekete Tünde Erzsébet egyéni vállalkozó közvetítésével");
    expect(text).toContain(provider.privacyUrl);
    expect(text).toContain("egyéni vállalkozó adatkezelési tájékoztatójában");
    expect(serviceProviderOf(JSON.stringify(provider))).toEqual(provider);
  });

  it("a vezető Kft.-s profilja a saját cégnevét és adatvédelmi oldalát használja", () => {
    const provider = normalizeServiceProvider({
      ...ev,
      legalForm: "company",
      legalName: "Példa Ingatlan Kft.",
      taxNumber: "55555555209",
      privacyUrl: "https://city-life.hu/adatvedelem/",
    })!;
    expect(statementText(provider)).toContain("a Példa Ingatlan Kft. közvetítésével");
    expect(statementText(provider)).not.toContain("egyéni vállalkozó");
    expect(provider.taxNumber).toBe("55555555-2-09");
  });

  it("nem fogad el hibás vagy közös EV adatvédelmi címet, hibás adószámot, dátumot", () => {
    for (const privacyUrl of [
      "http://city-life.hu/adatvedelem/tunde/",
      "https://example.test/adatvedelem/tunde/",
      "https://city-life.hu/adatvedelem/",
      "javascript:alert(1)",
    ]) {
      expect(() => normalizeServiceProvider({ ...ev, privacyUrl })).toThrow();
    }
    expect(() => normalizeServiceProvider({ ...ev, taxNumber: "1" })).toThrow();
    expect(() => normalizeServiceProvider({ ...ev, registeredAt: "2026-02-30" })).toThrow();
    expect(serviceProviderOf("bad-json")).toBeNull();
    expect(normalizeServiceProvider(null)).toBeNull();
  });

  it("hiányzó profilnál nincs Kft.-s alapérték, a véglegesítéshez céges kontakt és saját URL kell", () => {
    expect(statementProviderIssues(null)).toContain("szolgáltatói profil");
    const profile = normalizeServiceProvider({ ...ev, privacyUrl: "" })!;
    expect(
      statementProviderIssues({
        ...profile,
        userId: "u",
        contactName: "Tündi",
        email: "tundi@gmail.com",
        phone: "",
      }),
    ).toEqual(["city-life-os e-mail", "hivatalos telefonszám", "saját adatvédelmi oldal címe"]);
    expect(
      statementProviderIssues({
        ...profile,
        privacyUrl: ev.privacyUrl,
        userId: "u",
        contactName: "Tündi",
        email: "szilagyi.tunde@city-life.hu",
        phone: "+36701234500",
      }),
    ).toEqual([]);
  });
});
