import { describe, expect, it } from "vitest";
import { addressModeLabel, isAddressMode } from "../src/address-mode";
import { greetingText } from "../src/nameday";
import { offerTemplate } from "../src/offer-mail";
import { smsText } from "../src/viewing-sms";

describe("ügyfél megszólítása", () => {
  it("csak a két engedélyezett értéket fogadja el", () => {
    expect(isAddressMode("formal")).toBe(true);
    expect(isAddressMode("informal")).toBe(true);
    for (const value of [undefined, null, true, 1, "", "tegezés"]) {
      expect(isAddressMode(value)).toBe(false);
    }
    expect(addressModeLabel("formal")).toBe("Magázás");
    expect(addressModeLabel("informal")).toBe("Tegezés");
    expect(addressModeLabel(undefined)).toBe("Magázás");
  });

  it("az ajánlólevél a beállított hangnemet használja, a link és az aláírás megmarad", () => {
    const matches = [{ title: "Lakás", price: "50 M Ft", url: "https://ingatlan.com/1001" }];
    const viewer = { name: "Kolléga", officialPhone: "+36301234567" };
    const formal = offerTemplate("Teszt Elek", matches, viewer);
    expect(formal).toEqual(offerTemplate("Teszt Elek", matches, viewer, "formal"));
    expect(formal.body).toContain("ajánlom figyelmébe");
    expect(formal.body).toContain("válaszoljon");
    const informal = offerTemplate("Teszt Elek", matches, viewer, "informal");
    expect(informal.body).toContain("ajánlom figyelmedbe");
    expect(informal.body).toContain("válaszolj erre a levélre");
    expect(informal.body).not.toContain("érdeklődését");
    expect(informal.body).toContain("https://ingatlan.com/1001");
    expect(informal.body).toContain("Telefon: +36301234567");
  });

  it("a megtekintési SMS és a névnapi köszöntés is követi a megszólítást", () => {
    const viewing = {
      start_at: "2026-11-10T10:00:00Z",
      customer_name: "Teszt Elek",
      location: "Példa utca",
      salesperson_name: "Kolléga",
    };
    const now = Date.parse("2026-11-10T08:00:00Z");
    expect(smsText(viewing, "confirmation", now)).toMatch(/^Tisztelt/);
    expect(smsText({ ...viewing, address_mode: "informal" }, "confirmation", now)).toMatch(
      /^Kedves/,
    );
    expect(smsText({ ...viewing, address_mode: "informal" }, "reminder", now)).toContain(
      "Emlékeztetlek",
    );
    expect(smsText(viewing, "reminder", now)).toContain("Emlékeztetem");
    expect(greetingText("Elek", "Kolléga")).toContain("Az Ön City Life ingatlanosa");
    expect(greetingText("Elek", "Kolléga", "informal")).toContain("A City Life ingatlanosod");
  });
});
