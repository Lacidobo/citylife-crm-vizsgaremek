import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as commitment from "../src/commitment";
import * as pdf from "../src/pdf";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyCommitment from "./legacy/commitment-pure.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyStatement from "./legacy/statement-pure.mjs";

const jpegUrl = (size: number, seed = 7) => {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) bytes[i] = (i * 31 + seed) & 255;
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return `data:image/jpeg;base64,${btoa(binary)}`;
};
const page = (extra: Record<string, unknown> = {}) => ({
  dataUrl: jpegUrl(300),
  width: 1240,
  height: 1754,
  ...extra,
});

describe("megtekintési nyilatkozat PDF: bájtra azonos", () => {
  const links = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      url: `https://ingatlan.com/${i}`,
      x: 100 + i,
      y: 200 + i,
      width: 300,
      height: 40,
    }));
  const cases: [string, unknown[]][] = [
    ["egy oldal, hivatkozás nélkül", [page()]],
    ["több oldal, hivatkozásokkal", [page({ links: links(3) }), page({ links: links(2) }), page()]],
    ["81 hivatkozásból 80 marad", [page({ links: links(81) })]],
    [
      "veszélyes és hibás URL-ek kiszűrése, zárójeles URL escape",
      [
        page({
          links: [
            { url: "javascript:alert(1)", x: 1, y: 1, width: 10, height: 10 },
            { url: "https://x.hu/a(b)c\\d", x: 1, y: 1, width: 10, height: 10 },
            { url: "nem url", x: 1, y: 1, width: 10, height: 10 },
            { url: "https://x.hu/zero", x: 1, y: 1, width: 0, height: 10 },
            { url: "https://x.hu/nan", x: "x", y: null, width: 10, height: 10 },
            { url: "http://x.hu/kivul", x: -50, y: 5000, width: 99999, height: 99999 },
          ],
        }),
      ],
    ],
    ["12 oldal", Array.from({ length: 12 }, () => page())],
    ["0 oldal → hiba", []],
    ["13 oldal → hiba", Array.from({ length: 13 }, () => page())],
    ["nem JPEG → hiba", [page({ dataUrl: "data:image/png;base64,AAAA" })]],
    ["túl nagy oldal → hiba", [page({ dataUrl: jpegUrl(4_500_001) })]],
    ["kerekítendő képméret", [page({ width: 1240.6, height: 1754.4 })]],
  ];
  it.each(cases)("%s", (_name, pages) => {
    const result = sameOutcome(legacyStatement.buildStatementPdf, pdf.buildStatementPdf, pages) as {
      ok?: Uint8Array;
    };
    if (result.ok) {
      expect(new TextDecoder("latin1").decode(result.ok.slice(0, 8))).toBe("%PDF-1.4");
      expect(new TextDecoder("latin1").decode(result.ok.slice(-5))).toBe("%%EOF");
    }
  });
  it("kisegítők: URL, JPEG-értelmezés", () => {
    for (const u of [
      "https://a.hu/x",
      "http://a.hu",
      "ftp://a.hu",
      "x",
      "",
      null,
      `https://a.hu/${"y".repeat(2000)}`,
    ])
      sameOutcome(legacyStatement.safeUrl, pdf.safeHttpUrl, u);
    for (const d of [jpegUrl(10), "data:image/jpeg;base64,", "data:image/png;base64,AA", "xx"])
      sameOutcome(
        legacyStatement.parseJpegPage,
        (x: string) => pdf.parseJpegDataUrl(x, 4_500_000),
        d,
      );
  });
});

describe("foglaló okirat PDF: bájtra azonos", () => {
  const cases: [string, unknown[]][] = [
    ["két érvényes oldal", [page(), page({ dataUrl: jpegUrl(500, 3) })]],
    ["egy oldal → hiba", [page()]],
    ["három oldal → hiba", [page(), page(), page()]],
    ["túl kicsi → hiba", [page({ width: 400 }), page()]],
    ["túl nagy méret → hiba", [page({ height: 7000 }), page()]],
    ["NaN méret → hiba", [page({ width: Number.NaN }), page()]],
    ["nem JPEG → hiba", [page(), page({ dataUrl: "data:image/webp;base64,AAAA" })]],
    ["túl nagy fájl → hiba", [page({ dataUrl: jpegUrl(5_000_001) }), page()]],
  ];
  it.each(cases)("%s", (_name, pages) => {
    sameOutcome(legacyCommitment.buildCommitmentPdf, pdf.buildCommitmentPdf, pages);
  });
});

describe("foglaló okirat adatai", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 10, 3, 12, 0, 0) }));
  afterEach(() => vi.useRealTimers());

  const messy = {
    receiver: { name: "  Kiss   Árpád ", birthName: "x".repeat(300), taxId: 5 },
    transferor: null,
    property: { city: "Debrecen", area: "  60  m2 ", owners: "o".repeat(700) },
    sale: { purchasePriceNumeric: "45 000 000", contractDeadline: "2026-12-01" },
    paymentSchedule: Array.from({ length: 6 }, (_, i) => ({
      id: i ? "" : "  p-1 ",
      title: `Ütem ${i}`,
      amountNumeric: `${i}0 000`,
      note: "n".repeat(400),
    })),
    deposit: {
      paymentMethod: "bank_transfer",
      receiverBankAccount: "HU12\n3456\r\n7890",
      amountNumeric: "1 000 000",
    },
    dated: { place: " Debrecen ", date: "2026-11-03" },
    witnesses: [{ name: "Tanú Egy" }, "nem objektum", { name: "harmadik" }],
  };
  const inputs: unknown[] = [
    messy,
    {},
    null,
    undefined,
    "szöveg",
    5,
    [],
    { paymentSchedule: "nem tömb", witnesses: 3, deposit: { paymentMethod: "kártya" } },
  ];

  it.each(inputs.map((v, i) => [i, v]))("sanitize #%s", (_i, value) => {
    sameOutcome(legacyCommitment.sanitizeCommitment, commitment.sanitizeCommitment, value);
  });
  it("üres okirat és JSON-olvasás (sérült adatnál üres)", () => {
    sameOutcome(legacyCommitment.emptyCommitment, commitment.emptyCommitment);
    for (const json of [
      JSON.stringify(messy),
      "nem json",
      "",
      "null",
      "[]",
      JSON.stringify({ receiver: { name: "A" } }),
    ])
      sameOutcome(legacyCommitment.parseCommitment, commitment.parseCommitment, json);
  });
  it("hiányzó mezők: üres, részleges, teljes, banki átutalás számla nélkül", () => {
    const full = commitment.sanitizeCommitment({
      receiver: {
        name: "A",
        birthName: "A",
        birthPlaceDate: "Deb 1990",
        motherName: "M",
        personalId: "1",
        taxId: "2",
        address: "Cím",
      },
      transferor: {
        name: "B",
        birthName: "B",
        birthPlaceDate: "Deb 1980",
        motherName: "N",
        personalId: "3",
        taxId: "4",
        address: "Cím 2",
      },
      property: {
        city: "Debrecen",
        parcelNumber: "123",
        area: "60",
        designation: "lakás",
        address: "Piac u. 1",
        ownershipShare: "1/1",
        owners: "B",
        titleDeedNumber: "9",
      },
      sale: {
        contractDeadline: "2026-12-01",
        purchasePriceNumeric: "45 000 000",
        purchasePriceWords: "negyvenöt millió",
      },
      paymentSchedule: [
        {
          title: "Foglaló",
          amountNumeric: "1 000 000",
          amountWords: "egymillió",
          dueDate: "2026-11-05",
        },
      ],
      deposit: { amountNumeric: "1 000 000", amountWords: "egymillió", paymentMethod: "cash" },
      dated: { place: "Debrecen", date: "2026-11-03" },
      witnesses: [
        { name: "T1", address: "C1", identityCardNumber: "I1" },
        { name: "T2", address: "C2", identityCardNumber: "I2" },
      ],
    });
    const variants = [
      commitment.emptyCommitment(),
      full,
      { ...full, deposit: { ...full.deposit, paymentMethod: "bank_transfer" as const } },
      {
        ...full,
        deposit: {
          ...full.deposit,
          paymentMethod: "bank_transfer" as const,
          receiverBankAccount: "HU12",
        },
      },
      { ...full, paymentSchedule: [] },
      {
        ...full,
        paymentSchedule: [
          { ...full.paymentSchedule[0], amountNumeric: "0" },
          { ...full.paymentSchedule[0], amountNumeric: "abc" },
        ],
      },
      commitment.sanitizeCommitment(messy),
    ];
    for (const v of variants)
      sameOutcome(legacyCommitment.missingCommitment, commitment.missingCommitmentFields, v);
    expect(commitment.missingCommitmentFields(full)).toEqual([]);
    expect(commitment.missingCommitmentFields(commitment.emptyCommitment()).length).toBeGreaterThan(
      20,
    );
  });
  it("digitsToNumber", () => {
    for (const v of ["", "abc", "1 200 000 Ft", "0", "99999999999999999999", "12,5"])
      sameOutcome(legacyCommitment.digitsToNumber, commitment.digitsToNumber, v);
  });
});

import * as statement from "../src/statement";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyRoute from "./legacy/statement-route-pure.mjs";

describe("megtekintési nyilatkozat adatai", () => {
  it("rögzített szöveg azonos", () => {
    sameOutcome(
      () => legacyStatement.statementText,
      () => statement.STATEMENT_TEXT,
    );
    for (const v of ["  a   b  ", null, 5, "x".repeat(50)])
      sameOutcome(legacyStatement.collapse, statement.collapse, v, 10);
  });
  const projects: unknown[] = [
    "Egyszerű név",
    "   ",
    null,
    5,
    {},
    { name: "" },
    {
      name: "  Sziget   Park ",
      address: "Piac u. 1",
      identifier: "A12",
      url: "https://ingatlan.com/1",
      reference: "R1",
      sourceMatchId: "7",
      sourceCategory: "city_life",
      previewObjectKey: "k/1.png",
      previewCapturedAt: "2026-01-01",
    },
    { name: "Rossz", url: "javascript:x", sourceMatchId: -3, sourceCategory: "ismeretlen" },
    { name: "Hosszú", url: `https://a.hu/${"y".repeat(1700)}`, address: "a".repeat(500) },
    { name: "Képes", previewDataUrl: " data:image/png;base64,AAAA " },
  ];
  it.each(projects.map((p, i) => [i, p]))("projekt #%s", (_i, value) => {
    sameOutcome(legacyRoute.projectFromAny, statement.projectFromAny, value);
    sameOutcome(legacyRoute.projectDraft, statement.draftProject, value);
    sameOutcome(legacyRoute.projectFinal, statement.finalProject, value);
  });
  it("előnézeti kép: formátumok, méretek, hibás base64", () => {
    const ok = (type: string) => `data:image/${type};base64,${btoa("x".repeat(100))}`;
    for (const v of [
      ok("png"),
      ok("jpeg"),
      ok("webp"),
      ok("gif"),
      ok("PNG"),
      "data:image/png;base64,",
      "data:image/png;base64,###",
      `data:image/png;base64,${"A".repeat(3_500_001)}`,
      "nem url",
    ]) {
      sameOutcome(legacyRoute.parsePreview, statement.parsePreviewDataUrl, v);
    }
  });
  it("projektek JSON-ból, lépés, DTO", () => {
    for (const j of [JSON.stringify(["A", { name: "B" }, null]), "nem json", "{}", "[]"])
      sameOutcome(legacyRoute.parseProjects, statement.parseProjects, j);
    for (const v of [0, 1, 2.9, 4, 5, "3", "x", null, -1])
      sameOutcome(legacyRoute.clampStep, statement.clampStep, v);
    const row = {
      id: 3,
      documentId: "CL-MEG-2026-000001",
      leadId: 7,
      standalone: false,
      status: "final",
      draftStep: 5,
      customerName: "K",
      customerAddress: "A",
      customerPhone: "P",
      customerEmail: "e",
      salespersonName: "S",
      projectsJson: JSON.stringify(["A"]),
      fileName: "f.pdf",
      createdAt: "c",
      updatedAt: null,
    };
    for (const r of [row, { ...row, status: "draft" }, { ...row, updatedAt: "u" }]) {
      sameOutcome(legacyRoute.toDto, statement.statementToDto, r);
    }
  });
});

import * as shot from "../src/screenshot";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyShot from "./legacy/screenshot-pure.mjs";

describe("képernyőkép-feldolgozás validációja", () => {
  const b64 = (bytes: number[], pad = 0) => {
    const all = [...bytes, ...Array(pad).fill(0)];
    return btoa(String.fromCharCode(...all));
  };
  const png = [
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6,
  ];
  const jpegBytes = [255, 216, 255, 224, 0, 16, 74, 70];
  const webp = [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 32, 0, 0];
  it("konstansok és séma azonosak", () => {
    sameOutcome(
      () => [
        legacyShot.maxImages,
        legacyShot.maxImageBytes,
        legacyShot.maxTotalBytes,
        legacyShot.maxPayloadBytes,
      ],
      () => [
        shot.SCREENSHOT_MAX_IMAGES,
        shot.SCREENSHOT_MAX_IMAGE_BYTES,
        shot.SCREENSHOT_MAX_TOTAL_BYTES,
        shot.SCREENSHOT_MAX_PAYLOAD_BYTES,
      ],
    );
    sameOutcome(
      () => legacyShot.fieldLimits,
      () => shot.FIELD_LIMITS,
    );
    sameOutcome(
      () => legacyShot.propertyTypes,
      () => shot.PROPERTY_TYPES,
    );
    sameOutcome(
      () => legacyShot.confidenceLevels,
      () => shot.CONFIDENCE_LEVELS,
    );
    sameOutcome(
      () => legacyShot.schema,
      () => shot.EXTRACTION_SCHEMA,
    );
  });
  it("cleanText", () => {
    for (const v of ["  a\u0000b\u0007 c  ", "x".repeat(50), "", "\u001fz"])
      sameOutcome(legacyShot.cleanText, shot.cleanText, v, 10);
  });
  const images: unknown[] = [
    `data:image/png;base64,${b64(png)}`,
    `data:image/png;base64,${b64(png, 3)}`,
    `data:image/jpeg;base64,${b64(jpegBytes)}`,
    `data:image/webp;base64,${b64(webp)}`,
    `data:image/png;base64,${b64(jpegBytes)}`,
    `data:image/jpeg;base64,${b64(png)}`,
    `data:image/gif;base64,${b64(png)}`,
    "data:image/png;base64,",
    `data:image/png;base64,${b64(png)}!`,
    `data:image/png;base64,${"A".repeat(Math.ceil((8 * 1024 * 1024) / 3) * 4 + 100)}`,
    5,
    null,
    "nem data url",
    `data:image/png;base64,AAA`,
  ];
  it.each(images.map((v, i) => [i, v]))("validateImage #%s", (_i, value) => {
    sameOutcome(legacyShot.validateImage, shot.validateImage, value);
  });
  it("responseText", () => {
    const cases = [
      { output_text: "szöveg" },
      { status: "incomplete" },
      { status: "failed" },
      { output: [{ content: [{ type: "refusal" }] }] },
      {
        output: [
          {
            content: [
              { type: "output_text", text: "a" },
              { type: "output_text", text: "b" },
              { type: "x", text: "c" },
            ],
          },
        ],
      },
      {},
      { output_text: 5, output: [] },
    ];
    for (const c of cases) sameOutcome(legacyShot.responseText, shot.responseText, c);
  });
  it("validateOutput: érvényes, normalizált számok, és minden elutasítási ág", () => {
    const good = () => ({
      name: "Kiss Árpád",
      phone: "+36301234567",
      email: "a@b.hu",
      address: "Piac u. 1",
      requirements: "3 szobás lakás Debrecenben",
      propertyType: "Lakás",
      city: "Debrecen",
      district: "Belváros",
      minBudget: "30,5",
      maxBudget: "45",
      minArea: "50.5",
      roomCount: "3",
      confidence: Object.fromEntries(Object.keys(shot.FIELD_LIMITS).map((k) => [k, "high"])),
      warnings: ["  figyelem ", "", "x".repeat(300)],
    });
    const mutate = (fn: (o: Record<string, any>) => void) => {
      const o = good();
      fn(o);
      return o;
    };
    const cases: unknown[] = [
      good(),
      null,
      [],
      "szöveg",
      mutate((o) => (o.extra = 1)),
      mutate((o) => delete o.confidence),
      mutate((o) => (o.confidence = [])),
      mutate((o) => (o.warnings = "nem tömb")),
      mutate((o) => (o.warnings = [1])),
      mutate((o) => (o.name = 5)),
      mutate((o) => (o.confidence.name = "super")),
      mutate((o) => delete o.confidence.phone),
      mutate((o) => (o.propertyType = "Palota")),
      mutate((o) => (o.minBudget = "30 M")),
      mutate((o) => (o.roomCount = "1234567890")),
      mutate((o) => (o.maxBudget = "")),
      mutate((o) => (o.name = `  ${"n".repeat(300)}  `)),
      mutate((o) => (o.warnings = Array.from({ length: 30 }, (_, i) => `w${i}`))),
    ];
    for (const c of cases) sameOutcome(legacyShot.validateOutput, shot.validateOutput, c);
    expect(shot.validateOutput(good()).minBudget).toBe("30.5");
  });
});
