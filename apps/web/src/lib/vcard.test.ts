import { describe, expect, it } from "vitest";
import { contactFile, contactVCard, prepareContact } from "./vcard";

const unfold = (text: string) => text.replace(/\r\n /g, "");
describe("ügyfél-névjegy", () => {
  it("vCard 3.0 kötelező mezők, magyar név, telefon és e-mail, CRLF sorvégek", () => {
    expect(
      contactVCard({ name: "Kovács Anna", phone: "+36 30 123 4567", email: "anna@example.test" }),
    ).toBe(
      "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Kovács Anna\r\nN:Kovács;Anna;;;\r\nTEL;TYPE=CELL:+36 30 123 4567\r\nEMAIL;TYPE=INTERNET:anna@example.test\r\nEND:VCARD\r\n",
    );
  });
  it("hiányos kapcsolati adat és név esetén is használható névjegy készül", () => {
    const result = contactVCard({ name: " ", phone: " ", email: "" });
    expect(result).toContain("FN:Ügyfél\r\n");
    expect(result).not.toContain("TEL");
    expect(result).not.toContain("EMAIL");
  });
  it("speciális karakterek és sortörések nem hozhatnak létre új vCard-mezőt", () => {
    const result = unfold(
      contactVCard({
        name: "unused",
        familyName: "Nagy, Anna;\\Teszt\r\nEND:VCARD\r\nBEGIN:VCARD",
        givenName: "",
        phone: "+36301234567\nEMAIL:evil@example.test",
      }),
    );
    expect(result).toContain("FN:Nagy\\, Anna\\;\\\\Teszt\\nEND:VCARD\\nBEGIN:VCARD");
    expect(result.split("\r\n").filter((line) => line === "BEGIN:VCARD")).toHaveLength(1);
    expect(result.split("\r\n").filter((line) => line.startsWith("EMAIL:"))).toHaveLength(0);
  });
  it("hosszú ékezetes nevet és Unicode kódpontokat sértetlenül hajtogat", () => {
    const name = "Árvíztűrő tükörfúrógép 🏡 ".repeat(10).trim();
    const result = contactVCard({ name });
    for (const line of result.split("\r\n"))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(unfold(result)).toContain(`FN:${name}\r\n`);
    expect(result).not.toContain("\ufffd");
  });
  it("biztonságos fájlnév és vCard MIME-típus", () => {
    const file = contactFile({ name: "Dr. Árvíz / Anna" });
    expect(file.name).toBe("Dr_Arviz_Anna.vcf");
    expect(file.type).toBe("text/vcard;charset=utf-8");
    expect(contactFile({ name: "../" }).name).toBe("nevjegy.vcf");
  });
  it("a karton belső adatait nem exportálja", () => {
    const lead = {
      name: "Anna",
      phone: "+36301234567",
      email: "",
      knownDetails: "Belső megjegyzés",
      ownerName: "Kolléga",
      address: "Lakcím",
      budget: "50",
    };
    const result = contactVCard(lead);
    for (const value of [lead.knownDetails, lead.ownerName, lead.address, "NOTE:", "ADR:", "ORG:"])
      expect(result).not.toContain(value);
  });
});

describe("név- és telefontípusmezők", () => {
  it("a Dr. előtag szóköz nélkül is külön mezőbe kerül", () => {
    expect(prepareContact({ name: "Dr.Kelemen György" })).toMatchObject({
      namePrefix: "Dr.",
      familyName: "Kelemen",
      givenName: "György",
    });
    expect(contactVCard({ name: "Dr.Kelemen György" })).toContain("N:Kelemen;György;;Dr.;\r\n");
  });
  it("egyetlen nevet utónévként kezel, a Dragan név nem előtag", () => {
    expect(prepareContact({ name: "Anna" })).toMatchObject({
      namePrefix: "",
      familyName: "",
      givenName: "Anna",
    });
    expect(prepareContact({ name: "Dragan István" })).toMatchObject({
      namePrefix: "",
      familyName: "Dragan",
      givenName: "István",
    });
  });
  it("a kézzel pontosított névmezőket és üresre törölt előtagot megőrzi", () => {
    const text = contactVCard({
      name: "Dr. Kiss Nagy Anna Mária",
      namePrefix: "",
      familyName: "Kiss Nagy",
      givenName: "Anna Mária",
    });
    expect(text).toContain("FN:Kiss Nagy Anna Mária\r\n");
    expect(text).toContain("N:Kiss Nagy;Anna Mária;;;\r\n");
  });
  it("mobil, munkahelyi, otthoni és általános telefon címkéje szabványos", () => {
    const base = { name: "Anna", phone: "+3612345678" };
    expect(contactVCard({ ...base, phoneType: "cell" })).toContain("TEL;TYPE=CELL:");
    expect(contactVCard({ ...base, phoneType: "work" })).toContain("TEL;TYPE=WORK:");
    expect(contactVCard({ ...base, phoneType: "home" })).toContain("TEL;TYPE=HOME:");
    expect(contactVCard({ ...base, phoneType: "other" })).toContain("\r\nTEL:+3612345678\r\n");
    expect(contactVCard(base)).not.toContain("VOICE");
  });
});
