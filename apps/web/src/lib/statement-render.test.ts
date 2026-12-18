import type { StatementProvider } from "@crm/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderStatementPages, type StatementDraft } from "./statement-render";

const texts: string[] = [];
const images: string[] = [];
const provider: StatementProvider = {
  legalForm: "ev",
  legalName: "Szilágyiné Fekete Tünde Erzsébet",
  address: "4025 Debrecen, Példa utca 1., Magyarország",
  taxNumber: "11111111-1-29",
  registrationNumber: "10000001",
  statisticalNumber: "11111111683123109",
  registeredAt: "2018-06-01",
  state: "Működő",
  addressEffectiveFrom: "2022-08-31",
  privacyUrl: "https://city-life.hu/adatvedelem/szilagyine-fekete-tunde-erzsebet-ev/",
  userId: "szilagyi-tunde",
  contactName: "Szilágyi Tünde",
  email: "szilagyi.tunde@city-life.hu",
  phone: "+36701234500",
};
const snapshot = (extra: Partial<StatementDraft> = {}): StatementDraft => ({
  documentId: "CL-MEG-2026-123456",
  customerName: "Teszt Ügyfél",
  customerAddress: "Debrecen",
  customerPhone: "+36301112222",
  customerEmail: "customer@example.test",
  salespersonName: "Régi kapcsolattartó",
  salespersonEmail: "old@gmail.com",
  provider,
  createdAt: "2026-11-10T10:00:00Z",
  standalone: false,
  projects: [
    {
      name: "Lakás",
      address: "Debrecen",
      identifier: "123",
      url: "https://ingatlan.com/123",
      previewDataUrl: "data:image/png;base64,cHJldmlldw==",
      previewCapturedAt: "2026-11-10T09:00:00Z",
    },
  ],
  ...extra,
});

beforeEach(() => {
  texts.length = 0;
  images.length = 0;
  vi.stubGlobal(
    "Image",
    class {
      width = 500;
      height = 300;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      value = "";
      set src(value: string) {
        this.value = value;
        queueMicrotask(() => (value === "broken-preview" ? this.onerror?.() : this.onload?.()));
      }
      get src() {
        return this.value;
      }
    },
  );
  const noop = () => {};
  const context = {
    measureText: (text: string) => ({ width: text.length * 9 }),
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    closePath: noop,
    save: noop,
    restore: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    arc: noop,
    strokeRect: noop,
    fillText: (text: string) => texts.push(text),
    drawImage: (image: { src: string }) => images.push(image.src),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
    "data:image/jpeg;base64,/9gBAQ==",
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("megtekintési PDF szolgáltatója", () => {
  it("Jr. hiányos tesztprofiljával jelölt többoldalas előnézet készül, végleges PDF nem", async () => {
    const input = snapshot({
      provider: {
        ...provider,
        legalForm: "ev",
        legalName: "Szilágyi László jr.",
        address: "",
        taxNumber: "",
        registrationNumber: "",
        statisticalNumber: "",
        registeredAt: "",
        state: "Tesztprofil",
        addressEffectiveFrom: "",
        privacyUrl: "",
      },
    });
    input.projects = Array.from({ length: 8 }, () => ({ ...input.projects[0]! }));
    const pages = await renderStatementPages(input);
    expect(pages.length).toBeGreaterThan(1);
    expect(texts.filter((text) => text === "TERVEZET – HIÁNYOS SZOLGÁLTATÓI ADATOK")).toHaveLength(
      pages.length,
    );
    expect(texts.join(" ")).toContain("adószám");
    expect(texts.join(" ")).not.toContain("Példa Ingatlan");
    await expect(
      renderStatementPages({ ...input, signatureDataUrl: "data:image/png;base64,c2lnbg==" }),
    ).rejects.toThrow(/adószám/);
  });

  it("a hibás mentett képet nem hagyja ki észrevétlenül", async () => {
    const input = snapshot();
    input.projects[0]!.previewDataUrl = "broken-preview";
    await expect(renderStatementPages(input)).rejects.toThrow(/hirdetésképe nem tölthető be/);
  });

  it("minden lapon az EV szerepel, a kontaktok a kért sorrendben, az előnézet beágyazva", async () => {
    const input = snapshot();
    input.projects = Array.from({ length: 8 }, () => ({ ...input.projects[0]! }));
    const pages = await renderStatementPages(input);
    expect(pages.length).toBeGreaterThan(1);
    expect(texts.filter((text) => text === `${provider.legalName} EV.`)).toHaveLength(pages.length);
    expect(texts.join(" ")).not.toMatch(/Példa Ingatlan|Kft\.|old@gmail/);
    expect(texts.join(" ")).toContain(provider.taxNumber);
    const card = texts.indexOf("KÖZREMŰKÖDŐ ÉRTÉKESÍTŐ");
    const name = texts.indexOf("Név", card);
    const contact = texts.indexOf(provider.contactName, name);
    const service = texts.indexOf("Szolgáltató", card);
    expect(card).toBeGreaterThan(-1);
    expect(name).toBeGreaterThan(card);
    expect(contact).toBeGreaterThan(name);
    expect(service).toBeGreaterThan(contact);
    expect(texts).not.toContain(input.salespersonName);
    const email = texts.indexOf("E-mail", service);
    const phone = texts.indexOf("Telefon", email);
    expect(service).toBeGreaterThan(-1);
    expect(email).toBeGreaterThan(service);
    expect(phone).toBeGreaterThan(email);
    expect(texts).toContain(provider.email);
    expect(texts).toContain(provider.phone);
    expect(images).toContain(input.projects[0]?.previewDataUrl);
    expect(pages.flatMap((page) => page.links).map((link) => link.url)).toContain(
      provider.privacyUrl,
    );
  });

  it("a BOSS Kft.-s profilja a saját cégadatokat használja", async () => {
    await renderStatementPages(
      snapshot({
        provider: {
          ...provider,
          userId: "szilagyi-laszlo",
          contactName: "Szilágyi László",
          legalForm: "company",
          legalName: "Példa Ingatlan Kft.",
          taxNumber: "55555555-2-09",
          registrationNumber: "",
          email: "szilagyi.laszlo@city-life.hu",
          privacyUrl: "https://city-life.hu/adatvedelem/",
        },
      }),
    );
    const card = texts.indexOf("KÖZREMŰKÖDŐ ÉRTÉKESÍTŐ");
    const name = texts.indexOf("Szilágyi László", card);
    const service = texts.indexOf("Szolgáltató", card);
    expect(card).toBeGreaterThan(-1);
    expect(name).toBeGreaterThan(card);
    expect(service).toBeGreaterThan(name);
    expect(texts).not.toContain("Régi kapcsolattartó");
    expect(texts).not.toContain(provider.contactName);
    expect(texts).toContain("Példa Ingatlan Kft.");
    expect(texts).toContain("szilagyi.laszlo@city-life.hu");
    expect(texts.join(" ")).not.toContain("old@gmail.com");
  });

  it("URL nélküli előnézet tervezet, aláírt PDF hiányos profillal nem készíthető", async () => {
    const input = snapshot({ provider: { ...provider, privacyUrl: "" } });
    await renderStatementPages(input);
    expect(texts).toContain("TERVEZET – HIÁNYOS SZOLGÁLTATÓI ADATOK");
    await expect(
      renderStatementPages({ ...input, signatureDataUrl: "data:image/png;base64,c2lnbg==" }),
    ).rejects.toThrow(/adatvédelmi/);
  });
});
