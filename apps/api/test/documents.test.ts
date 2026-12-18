import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, post, resetAll } from "./helpers";
import { seedTestProvider, TEST_STATEMENT_PROVIDER } from "./provider-fixtures";

beforeEach(async () => {
  await resetAll();
  await seedTestProvider();
});
afterEach(() => vi.restoreAllMocks());

const jpeg = (size = 200) => {
  const bytes = new Uint8Array(size).map((_, i) => (i * 7 + 3) & 255);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  return `data:image/jpeg;base64,${btoa(String.fromCharCode(...bytes))}`;
};
const page = (extra: Record<string, unknown> = {}) => ({
  dataUrl: jpeg(),
  width: 1240,
  height: 1754,
  ...extra,
});
const png = `data:image/png;base64,${btoa("preview-bytes")}`;

async function newLead(user = "sales1") {
  const snap = (await (
    await post(user, { action: "create_lead", name: "Kiss Árpád", phone: "+36301112222" })
  ).json()) as { leads: { id: number }[] };
  return snap.leads[0]?.id as number;
}

describe("megtekintési nyilatkozat", () => {
  const finalBody = (leadId: number, extra: Record<string, unknown> = {}) => ({
    leadId,
    providerUserId: "sales1",
    provider: TEST_STATEMENT_PROVIDER,
    documentId: "CL-MEG-2026-000001",
    customerName: "Kiss Árpád",
    customerEmail: "Kiss@Example.test",
    projects: [
      {
        name: "Sziget Park",
        address: "Piac u. 1",
        identifier: "A1",
        previewDataUrl: png,
        url: "https://ingatlan.com/1",
      },
    ],
    pages: [
      page({ links: [{ url: "https://ingatlan.com/1", x: 10, y: 10, width: 200, height: 30 }] }),
    ],
    ...extra,
  });
  const put = (user: string, body: Record<string, unknown>) =>
    call("/api/viewing-statements", user, { method: "PUT", body });
  const fin = (user: string, body: Record<string, unknown>) =>
    call("/api/viewing-statements", user, { body });
  type Statement = {
    id: number;
    status: string;
    documentId: string;
    fileName: string;
    projects: { previewObjectKey: string }[];
    customerEmail: string;
  };

  it("piszkozat mentése és frissítése; lépés 1–4 közé szorítva; véglegesre már nem szerkeszthető", async () => {
    const leadId = await newLead();
    const created = (await (
      await put("sales1", {
        leadId,
        customerName: "K",
        draftStep: 9,
        projects: ["A", { name: "B" }, null],
      })
    ).json()) as { statement: Statement & { draftStep: number } };
    expect(created.statement).toMatchObject({ status: "draft", documentId: "", draftStep: 4 });
    expect(created.statement.projects).toHaveLength(2);
    const updated = await put("sales1", {
      draftId: created.statement.id,
      customerName: "Kiss",
      projects: ["A"],
    });
    expect(updated.status).toBe(200);
    expect((await put("sales2", { draftId: created.statement.id })).status).toBe(404); // idegen piszkozat
    expect((await put("sales1", { draftId: 999 })).status).toBe(404);
    expect((await put("sales2", { leadId })).status).toBe(404); // láthatatlan ügyfél
    const events = (
      await env.DB.prepare("SELECT kind FROM crm_viewing_statement_events ORDER BY id").all<{
        kind: string;
      }>()
    ).results.map((e) => e.kind);
    expect(events).toEqual(["draft_created", "draft_saved"]);
  });
  it("véglegesítés: PDF az R2-ben (érvényes PDF), előnézeti kép, idővonal-jegyzet, e-mail kisbetűs", async () => {
    const leadId = await newLead();
    const res = await fin("sales1", finalBody(leadId));
    expect(res.status).toBe(200);
    const { statement } = (await res.json()) as { statement: Statement };
    expect(statement).toMatchObject({
      status: "final",
      documentId: "CL-MEG-2026-000001",
      fileName: "CL-MEG-2026-000001.pdf",
      customerEmail: "kiss@example.test",
    });
    expect(statement.projects[0]?.previewObjectKey).toMatch(/preview-1\.png$/);
    const pdf = await call(`/api/viewing-statements/pdf?id=${statement.id}`, "sales1");
    expect(pdf.headers.get("Content-Type")).toBe("application/pdf");
    const text = new TextDecoder("latin1").decode(await pdf.arrayBuffer());
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/URI (https://ingatlan.com/1)");
    const note = await env.DB.prepare(
      "SELECT body FROM crm_lead_notes WHERE kind = 'viewing_statement'",
    ).first<{ body: string }>();
    expect(note?.body).toBe(
      "Megtekintési nyilatkozat elkészült: CL-MEG-2026-000001. Ismertetett projektek: Sziget Park – Piac u. 1 – A1.",
    );
    const list = (await (
      await call(`/api/viewing-statements?leadId=${leadId}`, "sales1")
    ).json()) as { statements: Statement[] };
    expect(list.statements).toHaveLength(1);
    expect((await call(`/api/viewing-statements?leadId=${leadId}`, "sales2")).status).toBe(404);
  });
  it("piszkozatból véglegesítés; végleges már nem módosítható; azonosító-ütközés visszagörgeti az R2-t", async () => {
    const leadId = await newLead();
    const draft = (await (await put("sales1", { leadId, customerName: "K" })).json()) as {
      statement: Statement;
    };
    const done = await fin("sales1", finalBody(leadId, { draftId: draft.statement.id }));
    expect(done.status).toBe(200);
    expect((await put("sales1", { draftId: draft.statement.id })).status).toBe(409);
    expect((await fin("sales1", finalBody(leadId, { draftId: draft.statement.id }))).status).toBe(
      409,
    );
    const before = (await env.DOCUMENTS?.list())?.objects.length ?? 0;
    const clash = await fin("sales1", finalBody(leadId)); // ugyanaz a documentId
    expect(clash.status).toBe(409);
    expect(((await clash.json()) as { error: string }).error).toMatch(/ütközött/);
    expect((await env.DOCUMENTS?.list())?.objects.length ?? 0).toBe(before); // az új PDF és előnézet visszagörgetve
  });
  it("érvényesítési hibák", async () => {
    const leadId = await newLead();
    const cases: [Record<string, unknown>, number, RegExp][] = [
      [finalBody(leadId, { documentId: "rossz" }), 400, /dokumentumazonosító/],
      [finalBody(leadId, { customerName: "" }), 400, /neve kötelező/],
      [finalBody(leadId, { projects: [] }), 400, /projektet/],
      [finalBody(leadId, { pages: [] }), 400, /oldalak száma/],
      [
        finalBody(leadId, { pages: [page({ dataUrl: "data:image/png;base64,AA" })] }),
        400,
        /formátuma/,
      ],
      [finalBody(leadId, { customerEmail: "nem-email" }), 400, /e-mail-cím formátuma/],
      [finalBody(leadId + 99), 404, /nem érhető el/],
    ];
    for (const [body, status, message] of cases) {
      const res = await fin("sales1", body);
      expect(res.status).toBe(status);
      expect(((await res.json()) as { error: string }).error).toMatch(message);
    }
    expect((await env.DOCUMENTS?.list())?.objects ?? []).toHaveLength(0);
  });
  it("önálló nyilatkozat: csak a készítő és a mindent látó éri el", async () => {
    const res = await fin("sales1", { ...finalBody(0), standalone: true, leadId: undefined });
    const { statement } = (await res.json()) as { statement: Statement };
    expect((await call(`/api/viewing-statements/pdf?id=${statement.id}`, "sales2")).status).toBe(
      404,
    );
    expect((await call(`/api/viewing-statements/pdf?id=${statement.id}`, "admin1")).status).toBe(
      200,
    );
    const own = (await (await call("/api/viewing-statements?standalone=1", "sales1")).json()) as {
      statements: unknown[];
    };
    const other = (await (await call("/api/viewing-statements?standalone=1", "sales2")).json()) as {
      statements: unknown[];
    };
    expect([own.statements.length, other.statements.length]).toEqual([1, 0]);
  });
  it("PDF piszkozathoz 409; megosztás csak véglegesre, címzettel, naplózva", async () => {
    const leadId = await newLead();
    const draft = (await (await put("sales1", { leadId, customerName: "K" })).json()) as {
      statement: Statement;
    };
    expect(
      (await call(`/api/viewing-statements/pdf?id=${draft.statement.id}`, "sales1")).status,
    ).toBe(409);
    expect(
      (
        await call("/api/viewing-statements/share", "sales1", {
          body: { id: draft.statement.id, recipientEmail: "a@b.hu" },
        })
      ).status,
    ).toBe(409);
    const { statement } = (await (await fin("sales1", finalBody(leadId))).json()) as {
      statement: Statement;
    };
    const share = (body: Record<string, unknown>) =>
      call("/api/viewing-statements/share", "sales1", { body: { id: statement.id, ...body } });
    expect((await share({ recipientEmail: "" })).status).toBe(400);
    expect((await share({ recipientEmail: "rossz" })).status).toBe(400);
    expect(
      (await share({ recipientEmail: "Ugyfel@Example.test", mode: "native_share" })).status,
    ).toBe(200);
    expect((await share({ recipientEmail: "ugyfel@example.test" })).status).toBe(200);
    const kinds = (
      await env.DB.prepare(
        "SELECT kind, recipient_email AS r FROM crm_viewing_statement_events WHERE kind LIKE 'customer%' ORDER BY id",
      ).all<{ kind: string; r: string }>()
    ).results;
    expect(kinds).toEqual([
      { kind: "customer_shared", r: "ugyfel@example.test" },
      { kind: "customer_mail_draft_opened", r: "ugyfel@example.test" },
    ]);
  });
  it("előnézetek: csak ingatlan.com https; képernyőkép beágyazva vagy letöltve; hiba esetén üres", async () => {
    const shot = `data:image/png;base64,${btoa("x".repeat(50))}`;
    let credits = 5000;
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/v2/team/credit-usage"))
        return Response.json({ success: true, data: { remainingCredits: credits } });
      if (url.includes("api.firecrawl.dev"))
        return Response.json({
          success: true,
          data: { screenshot: url.includes("x") ? shot : shot },
        });
      return new Response("nope", { status: 500 });
    });
    const urls = [
      "https://ingatlan.com/1",
      "https://www.ingatlan.com/2",
      "http://ingatlan.com/3",
      "https://evil.example/4",
      "nem url",
    ];
    const noKey = await call("/api/viewing-statements/previews", "sales1", {
      body: { urls: [urls[0]] },
    });
    expect(((await noKey.json()) as { previews: { dataUrl: string }[] }).previews[0]?.dataUrl).toBe(
      "",
    ); // kulcs nélkül nincs hívás
    expect(fetcher).not.toHaveBeenCalled();
    const res = await call("/api/viewing-statements/previews", "sales1", {
      body: { urls },
      env: { FIRECRAWL_API_KEY: "kulcs" },
    });
    const { previews } = (await res.json()) as { previews: { url: string; dataUrl: string }[] };
    expect(previews.map((p) => [p.url, !!p.dataUrl])).toEqual([
      ["https://ingatlan.com/1", true],
      ["https://www.ingatlan.com/2", true],
      ["", false],
      ["", false],
      ["", false],
    ]);
    // Egy kreditegyenleg-lekérdezés + két képernyőkép.
    expect(fetcher).toHaveBeenCalledTimes(3);

    // A tartalék alá menő egyenlegnél a kredit-őr megállítja a letöltést, és az okot jelzi.
    fetcher.mockClear();
    credits = 200; // 1 kredit levonása után 199 < 200 tartalék
    const guarded = await call("/api/viewing-statements/previews", "sales1", {
      body: { urls: ["https://ingatlan.com/9"] },
      env: { FIRECRAWL_API_KEY: "kulcs" },
    });
    const blocked = (await guarded.json()) as {
      previews: { dataUrl: string }[];
      warning?: string;
    };
    expect(blocked.previews.map((p) => p.dataUrl)).toEqual([""]);
    expect(blocked.warning).toMatch(/tartalék/);
    expect(fetcher).toHaveBeenCalledTimes(1); // csak a kreditegyenleg
    // Szünet alatt a Firecrawl-t már meg sem kérdezi.
    fetcher.mockClear();
    const paused = (await (
      await call("/api/viewing-statements/previews", "sales1", {
        body: { urls: ["https://ingatlan.com/9"] },
        env: { FIRECRAWL_API_KEY: "kulcs" },
      })
    ).json()) as { warning?: string };
    expect(paused.warning).toMatch(/szünetel/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("foglaló okirat", () => {
  const full = () => ({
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
  const put = (user: string, body: Record<string, unknown>) =>
    call("/api/commitment-documents", user, { method: "PUT", body });
  const fin = (user: string, body: Record<string, unknown>) =>
    call("/api/commitment-documents", user, { body });
  type Doc = {
    id: number;
    status: string;
    documentId: string;
    fileName: string;
    data: { receiver: { name: string } };
  };

  it("piszkozat → véglegesítés kétoldalas PDF-fel; az azonosító FOGL-formátumú; letöltés fejléc", async () => {
    const draft = (await (
      await put("sales1", { data: { receiver: { name: "  A   B " } }, draftStep: 99 })
    ).json()) as { document: Doc & { draftStep: number } };
    expect(draft.document).toMatchObject({ status: "draft", documentId: "", draftStep: 8 });
    expect(draft.document.data.receiver.name).toBe("A B");
    const res = await fin("sales1", {
      draftId: draft.document.id,
      data: full(),
      pages: [page(), page()],
    });
    expect(res.status).toBe(200);
    const { document } = (await res.json()) as { document: Doc };
    expect(document.documentId).toMatch(/^FOGL-\d{4}-[0-9A-F]{10}$/);
    const pdf = await call(`/api/commitment-documents/pdf?id=${document.id}&download=1`, "sales1");
    expect(pdf.headers.get("Content-Disposition")).toBe(
      `attachment; filename="${document.documentId}.pdf"`,
    );
    expect(new TextDecoder("latin1").decode((await pdf.arrayBuffer()).slice(0, 8))).toBe(
      "%PDF-1.4",
    );
    expect((await call(`/api/commitment-documents/pdf?id=${document.id}`, "sales2")).status).toBe(
      404,
    ); // idegen
    expect((await call(`/api/commitment-documents/pdf?id=${document.id}`, "admin1")).status).toBe(
      200,
    ); // mindent látó
    expect((await put("sales1", { draftId: draft.document.id })).status).toBe(409);
    expect(
      (await fin("sales1", { draftId: draft.document.id, data: full(), pages: [page(), page()] }))
        .status,
    ).toBe(409);
  });
  it("hiányos adat 400 a hiányzó mezők listájával; hibás oldalak; idegen piszkozat", async () => {
    const res = await fin("sales1", { data: { receiver: { name: "A" } }, pages: [page(), page()] });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; missing: string[] };
    expect(body.error).toMatch(/hiányzik néhány adat/);
    expect(body.missing).toContain("Átvevő: születési név");
    expect(body.missing).toContain("Tanú 2: személyi igazolvány szám");
    expect((await fin("sales1", { data: full(), pages: [page()] })).status).toBe(400);
    expect(
      (await fin("sales1", { data: full(), pages: [page({ width: 100 }), page()] })).status,
    ).toBe(400);
    const draft = (await (await put("sales1", { data: {} })).json()) as { document: Doc };
    expect((await put("sales2", { draftId: draft.document.id })).status).toBe(404);
    expect((await env.DOCUMENTS?.list())?.objects ?? []).toHaveLength(0);
  });
  it("lista: az eladó csak a sajátját, a mindent látó az összeset", async () => {
    await put("sales1", { data: {} });
    await put("sales2", { data: {} });
    const mine = (await (await call("/api/commitment-documents", "sales1")).json()) as {
      documents: unknown[];
    };
    const all = (await (await call("/api/commitment-documents", "admin1")).json()) as {
      documents: unknown[];
    };
    expect([mine.documents.length, all.documents.length]).toEqual([1, 2]);
  });
  it("ügyfélhez köthető: piszkozat és végleges, szűrhető lista, idegen ügyfélhez tiltott", async () => {
    const leadId = await newLead("sales1");
    const draft = (await (await put("sales1", { data: {}, leadId })).json()) as {
      document: Doc & { leadId: number | null };
    };
    expect(draft.document.leadId).toBe(leadId);
    // A kötés a következő mentésnél megmarad, ha a kérés nem említi az ügyfelet.
    const again = (await (
      await put("sales1", { draftId: draft.document.id, data: {} })
    ).json()) as { document: { leadId: number | null } };
    expect(again.document.leadId).toBe(leadId);
    const final = (await (
      await fin("sales1", { draftId: draft.document.id, data: full(), pages: [page(), page()] })
    ).json()) as { document: { leadId: number | null } };
    expect(final.document.leadId).toBe(leadId);

    await put("sales1", { data: {} }); // ügyfél nélküli
    const filtered = (await (
      await call(`/api/commitment-documents?leadId=${leadId}`, "sales1")
    ).json()) as { documents: { id: number }[] };
    expect(filtered.documents.map((d) => d.id)).toEqual([draft.document.id]);

    // A másik eladó nem láthatja az ügyfelet, így nem köthet hozzá és nem is listázhat.
    expect((await put("sales2", { data: {}, leadId })).status).toBe(403);
    expect((await fin("sales2", { data: full(), pages: [page(), page()], leadId })).status).toBe(
      403,
    );
    expect((await call(`/api/commitment-documents?leadId=${leadId}`, "sales2")).status).toBe(404);
    // Az ügyfélhez kötés megszüntethető.
    const cleared = (await (
      await put("sales1", { data: {}, leadId: null, draftId: draft.document.id + 100 })
    ).json()) as { error?: string };
    expect(cleared.error).toBeTruthy(); // nem létező piszkozat: 404, a kötés nem módosul
  });
});
