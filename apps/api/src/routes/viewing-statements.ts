// /api/viewing-statements: megtekintési nyilatkozatok (piszkozat → végleges PDF), PDF-megnyitás,
// ingatlan.com előnézetek és megosztás-naplózás.

import { createDb, type Db, tables } from "@crm/db";
import {
  BOSS_ID,
  buildStatementPdf,
  clampStep,
  collapse,
  DomainError,
  draftProject,
  finalProject,
  isValidEmail,
  type PdfPageInput,
  type Project,
  parsePreviewDataUrl,
  parseProjects,
  type StatementProvider,
  statementText,
  statementToDto,
  trimLower,
} from "@crm/domain";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { isUniqueViolation } from "../lib/errors";
import { documentBucket, putNew, visibleLead, visibleStatement } from "../services/documents";
import { createFirecrawl } from "../services/firecrawl";
import { assertCreditsAvailable } from "../services/firecrawl-guard";
import { appendNote } from "../services/leads";
import { reserveBudget } from "../services/search-cache";
import {
  ownsStatementPreview,
  priorPreview,
  saveDraftPreviews,
} from "../services/statement-previews";
import {
  assertStatementProvider,
  resolveStatementProvider,
  statementProviders,
} from "../services/statement-provider";
import type { AppEnv } from "../types";

export const viewingStatements = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status });

viewingStatements.get("/preview", async (c) => {
  const db = createDb(c.env.DB);
  const id = Number(c.req.query("id"));
  const index = Number(c.req.query("index"));
  const record =
    Number.isInteger(id) && id > 0 ? await visibleStatement(db, c.get("viewer"), id) : null;
  if (!record || !Number.isInteger(index) || index < 0 || index >= 40)
    return fail(404, "A rögzített előnézet nem érhető el.");
  const project = parseProjects(record.projectsJson)[index];
  if (!project || !ownsStatementPreview(record.documentId, record.status, project.previewObjectKey))
    return fail(404, "A rögzített előnézet nem érhető el.");
  const object = await documentBucket(c.env.DOCUMENTS).get(project.previewObjectKey);
  const contentType = object?.httpMetadata?.contentType ?? "";
  if (!object || !["image/png", "image/jpeg", "image/webp"].includes(contentType))
    return fail(404, "A rögzített előnézet nem érhető el.");
  return new Response(object.body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

viewingStatements.get("/providers", async (c) => {
  const viewer = c.get("viewer");
  const db = createDb(c.env.DB);
  const leadId = Number(c.req.query("leadId"));
  const lead = leadId > 0 ? await visibleLead(db, viewer, leadId) : null;
  if (leadId > 0 && !lead) return fail(404, "Az ügyfél nem érhető el.");
  return Response.json(
    await statementProviders(db, viewer, lead?.ownerId ?? viewer.id, c.env.CRM_BOSS_ID),
    { headers: noStore },
  );
});

function providerUserId(
  body: Record<string, unknown>,
  draft: { providerSnapshotJson: string } | null,
  ownerId: string,
  viewerId: string,
) {
  if (typeof body.providerUserId === "string" && body.providerUserId.trim())
    return body.providerUserId.trim();
  if (draft?.providerSnapshotJson) {
    const saved = JSON.parse(draft.providerSnapshotJson) as StatementProvider;
    if (saved.userId) return saved.userId;
  }
  return ownerId || viewerId;
}

viewingStatements.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const params = new URL(c.req.url).searchParams;
    const standalone = params.get("standalone") === "1";
    const leadId = Number(params.get("leadId"));
    if (!standalone && !(await visibleLead(db, viewer, leadId)))
      return fail(404, "Az ügyfél nem érhető el.");
    const s = tables.crmViewingStatements;
    const where = standalone
      ? viewer.canViewAll
        ? isNull(s.leadId)
        : and(isNull(s.leadId), eq(s.salespersonId, viewer.id))
      : eq(s.leadId, leadId);
    const rows = await db.select().from(s).where(where).orderBy(desc(s.createdAt), desc(s.id));
    return Response.json(
      { statements: rows.map((row) => statementToDto(row)) },
      { headers: noStore },
    );
  } catch (error) {
    console.error("Viewing statement list failed", error);
    return fail(500, "A dokumentumok betöltése nem sikerült.");
  }
});

/** Piszkozat mentése (új vagy meglévő). */
viewingStatements.put("/", async (c) => {
  const stored: string[] = [];
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const s = tables.crmViewingStatements;
    const body = (await c.req.json()) as Record<string, any>;
    const draftId = Number(body.draftId);
    const draft =
      Number.isInteger(draftId) && draftId > 0 ? await visibleStatement(db, viewer, draftId) : null;
    if (draftId > 0 && !draft) return fail(404, "A piszkozat nem érhető el.");
    if (draft && draft.status !== "draft")
      return fail(409, "A végleges nyilatkozat már nem szerkeszthető.");
    const requestedLead = Number(body.leadId);
    const standalone = draft
      ? draft.standalone
      : body.standalone === true || !Number.isInteger(requestedLead) || requestedLead < 1;
    const leadId = draft ? draft.leadId : standalone ? null : requestedLead;
    const lead = leadId ? await visibleLead(db, viewer, leadId) : null;
    if (leadId && !lead) return fail(404, "Az ügyfél nem érhető el.");
    const providerId = providerUserId(
      body,
      draft,
      viewer.canViewAll && viewer.id === (c.env.CRM_BOSS_ID || BOSS_ID)
        ? (lead?.ownerId ?? "")
        : viewer.id,
      viewer.id,
    );
    const provider = await resolveStatementProvider(db, viewer, providerId, c.env.CRM_BOSS_ID);
    const draftDocumentId = draft?.documentId ?? `DRAFT-${crypto.randomUUID()}`;
    const rawProjects = Array.isArray(body.projects)
      ? body.projects.slice(0, 40).filter((p: unknown) => draftProject(p) !== null)
      : [];
    let projects = (
      Array.isArray(body.projects)
        ? body.projects
            .slice(0, 40)
            .map(draftProject)
            .filter((p: Project | null): p is Project => !!p)
        : []
    ) as Project[];
    projects = await saveDraftPreviews(
      c.env.DOCUMENTS,
      draftDocumentId,
      projects,
      rawProjects,
      draft ? parseProjects(draft.projectsJson) : [],
      stored,
    );
    const now = new Date().toISOString();
    const fields = {
      customerName: collapse(body.customerName, 180),
      customerAddress: collapse(body.customerAddress, 360),
      customerPhone: collapse(body.customerPhone, 60),
      customerEmail: collapse(body.customerEmail, 180).toLowerCase(),
      projectsJson: JSON.stringify(projects),
      statementText: provider ? statementText(provider) : "",
      providerSnapshotJson: provider ? JSON.stringify(provider) : "",
      draftStep: clampStep(body.draftStep),
      updatedAt: now,
    };
    let saved: typeof s.$inferSelect | undefined;
    if (draft) {
      [saved] = await db
        .update(s)
        .set(fields)
        .where(and(eq(s.id, draft.id), eq(s.status, "draft")))
        .returning();
      if (!saved) throw new DomainError(409, "A piszkozat közben véglegesítésre került.");
      await db.insert(tables.crmViewingStatementEvents).values({
        statementId: saved.id,
        kind: "draft_saved",
        actorId: viewer.id,
        actorName: viewer.name,
      });
    } else {
      [saved] = await db
        .insert(s)
        .values({
          documentId: draftDocumentId,
          leadId,
          standalone,
          ...fields,
          salespersonId: viewer.id,
          salespersonName: viewer.name,
          objectKey: "",
          fileName: "",
          sizeBytes: 0,
          status: "draft",
        })
        .returning();
      if (!saved) return fail(500, "A piszkozat mentése nem sikerült.");
      await db.insert(tables.crmViewingStatementEvents).values({
        statementId: saved.id,
        kind: "draft_created",
        actorId: viewer.id,
        actorName: viewer.name,
      });
    }
    return Response.json({ success: true, statement: statementToDto(saved, projects) });
  } catch (error) {
    await Promise.all(stored.map((key) => c.env.DOCUMENTS?.delete(key).catch(() => undefined)));
    if (error instanceof DomainError) return fail(error.status, error.message);
    console.error("Viewing statement draft save failed", error);
    return fail(500, error instanceof Error ? error.message : "A piszkozat mentése nem sikerült.");
  }
});

/** Véglegesítés: PDF összeállítása a kliens által renderelt oldalképekből, tárolás R2-ben, adatbázis-rekord. */
viewingStatements.post("/", async (c) => {
  const stored: string[] = []; // hiba esetén visszagörgetendő R2-objektumok
  const bucketOf = () => documentBucket(c.env.DOCUMENTS);
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const s = tables.crmViewingStatements;
    const body = (await c.req.json()) as Record<string, any>;
    const draftId = Number(body.draftId);
    const draft =
      Number.isInteger(draftId) && draftId > 0 ? await visibleStatement(db, viewer, draftId) : null;
    if (draftId > 0 && !draft) return fail(404, "A piszkozat nem érhető el.");
    if (draft && draft.status !== "draft")
      return fail(409, "A nyilatkozat már véglegesítésre került.");
    const requestedLead = Number(body.leadId);
    const standalone = draft
      ? draft.standalone
      : body.standalone === true || !Number.isInteger(requestedLead) || requestedLead < 1;
    const leadId = draft ? draft.leadId : standalone ? null : requestedLead;
    const lead = leadId ? await visibleLead(db, viewer, leadId) : null;
    if (leadId && !lead) return fail(404, "Az ügyfél nem érhető el.");
    const providerId = providerUserId(
      body,
      draft,
      viewer.canViewAll && viewer.id === (c.env.CRM_BOSS_ID || BOSS_ID)
        ? (lead?.ownerId ?? "")
        : viewer.id,
      viewer.id,
    );
    const provider = await resolveStatementProvider(db, viewer, providerId, c.env.CRM_BOSS_ID);
    const documentId = collapse(body.documentId, 40);
    if (!/^CL-MEG-\d{4}-\d{6}$/.test(documentId))
      return fail(400, "A dokumentumazonosító érvénytelen.");
    const customerName = collapse(body.customerName, 180);
    if (!customerName) return fail(400, "Az ügyfél neve kötelező.");
    const projects = (
      Array.isArray(body.projects)
        ? body.projects
            .map(finalProject)
            .filter((p: unknown) => !!p)
            .slice(0, 40)
        : []
    ) as NonNullable<ReturnType<typeof finalProject>>[];
    if (!projects.length) return fail(400, "Legalább egy ismertetett projektet adj meg.");
    const pages: PdfPageInput[] = (Array.isArray(body.pages) ? body.pages.slice(0, 12) : []).map(
      (page: Record<string, any>) => ({
        dataUrl: String(page.dataUrl ?? ""),
        width: Number(page.width),
        height: Number(page.height),
        links: (Array.isArray(page.links) ? page.links.slice(0, 80) : []).map(
          (link: Record<string, any>) => ({
            url: String(link.url ?? ""),
            x: Number(link.x),
            y: Number(link.y),
            width: Number(link.width),
            height: Number(link.height),
          }),
        ),
      }),
    );
    assertStatementProvider(provider);
    if (JSON.stringify(body.provider ?? null) !== JSON.stringify(provider))
      return fail(409, "A szolgáltatói adatok megváltoztak. Készíts új előnézetet és aláírást.");
    const pdf = buildStatementPdf(pages);
    if (pdf.byteLength > 24 * 1024 * 1024) return fail(413, "A létrehozott PDF túl nagy.");
    const year = new Date().getUTCFullYear();
    const objectKey = `viewing-statements/${year}/${documentId}.pdf`;
    const fileName = `${documentId}.pdf`;
    await putNew(bucketOf(), objectKey, pdf, {
      httpMetadata: {
        contentType: "application/pdf",
        contentDisposition: `inline; filename="${fileName}"`,
      },
      customMetadata: { leadId: leadId ? String(leadId) : "standalone", documentId },
    });
    stored.push(objectKey);

    const saved = projects.map((p) => ({
      name: p.name,
      address: p.address,
      identifier: p.identifier,
      url: p.url,
      reference: p.reference,
      sourceMatchId: p.sourceMatchId,
      sourceCategory: p.sourceCategory,
      previewObjectKey: p.previewObjectKey,
      previewCapturedAt: p.previewCapturedAt,
    }));
    for (let index = 0; index < projects.length; index += 1) {
      let preview = parsePreviewDataUrl(
        (projects[index] as { previewDataUrl: string }).previewDataUrl,
      );
      if (!preview && draft) {
        const prior = priorPreview(
          saved[index] as Project,
          parseProjects(draft.projectsJson),
          draft.documentId,
        );
        if (prior) {
          const object = await bucketOf().get(prior.previewObjectKey);
          const type = object?.httpMetadata?.contentType;
          if (
            object &&
            ["image/png", "image/jpeg", "image/webp"].includes(type ?? "") &&
            object.size <= 2_500_000
          ) {
            preview = {
              bytes: new Uint8Array(await object.arrayBuffer()),
              contentType: type as string,
              extension: type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp" : "png",
            };
            saved[index] = {
              ...(saved[index] as Project),
              previewCapturedAt: prior.previewCapturedAt,
            };
          }
        }
      }
      if (!preview) continue;
      const key = `viewing-statements/${year}/${documentId}/preview-${index + 1}.${preview.extension}`;
      try {
        await putNew(bucketOf(), key, preview.bytes, {
          httpMetadata: { contentType: preview.contentType },
          customMetadata: { documentId, project: String(index + 1) },
        });
        stored.push(key);
        saved[index] = {
          ...(saved[index] as (typeof saved)[number]),
          previewObjectKey: key,
          previewCapturedAt: saved[index]?.previewCapturedAt || new Date().toISOString(),
        };
      } catch (error) {
        console.warn("Viewing statement preview storage skipped", {
          documentId,
          project: index + 1,
          message: error instanceof Error ? error.message : "unknown",
        });
      }
    }

    const now = new Date().toISOString();
    const fields = {
      documentId,
      customerName,
      customerAddress: collapse(body.customerAddress, 360),
      customerPhone: collapse(body.customerPhone, 60),
      customerEmail: normalizedEmail(body.customerEmail),
      projectsJson: JSON.stringify(saved),
      statementText: provider ? statementText(provider) : "",
      providerSnapshotJson: provider ? JSON.stringify(provider) : "",
      objectKey,
      fileName,
      sizeBytes: pdf.byteLength,
      status: "final",
      draftStep: 5,
      updatedAt: now,
    };
    let record: typeof s.$inferSelect | undefined;
    if (draft) {
      [record] = await db
        .update(s)
        .set(fields)
        .where(and(eq(s.id, draft.id), eq(s.status, "draft")))
        .returning();
      if (!record) throw new Error("A piszkozat közben véglegesítésre került.");
      await db.insert(tables.crmViewingStatementEvents).values({
        statementId: record.id,
        kind: "finalized",
        actorId: viewer.id,
        actorName: viewer.name,
      });
    } else {
      [record] = await db
        .insert(s)
        .values({
          ...fields,
          leadId,
          standalone,
          salespersonId: viewer.id,
          salespersonName: viewer.name,
        })
        .returning();
      if (!record) throw new Error("A dokumentum mentése nem sikerült.");
      await db.insert(tables.crmViewingStatementEvents).values({
        statementId: record.id,
        kind: "created",
        actorId: viewer.id,
        actorName: viewer.name,
      });
    }
    if (leadId) {
      await appendNote(
        db,
        {
          leadId,
          kind: "viewing_statement",
          body: `Megtekintési nyilatkozat elkészült: ${documentId}. Ismertetett projektek: ${saved.map((p) => [p.name, p.address, p.identifier].filter(Boolean).join(" – ")).join(", ")}.`,
        },
        viewer,
        new Date().toISOString(),
      );
    }
    return Response.json({ success: true, statement: statementToDto(record, saved) });
  } catch (error) {
    if (stored.length) {
      const bucket = c.env.DOCUMENTS;
      await Promise.all(stored.map((key) => bucket?.delete(key).catch(() => undefined)));
    }
    if (error instanceof DomainError) return fail(error.status, error.message);
    const message = error instanceof Error ? error.message : "A dokumentum mentése nem sikerült.";
    const unique = isUniqueViolation(error);
    const status =
      unique || message.includes("közben véglegesítésre")
        ? 409
        : message.includes("kötelező") ||
            message.includes("formátuma") ||
            message.includes("érvénytelen") ||
            message.includes("méret")
          ? 400
          : 500;
    console.error("Viewing statement create failed", error);
    return fail(status, unique ? "A dokumentumazonosító ütközött. Próbáld újra." : message);
  }
});

function normalizedEmail(value: unknown): string {
  const email = trimLower(collapse(value, 180));
  if (email && !isValidEmail(email)) throw new Error("Az e-mail-cím formátuma hibás.");
  return email;
}

viewingStatements.get("/pdf", async (c) => {
  try {
    const db = createDb(c.env.DB);
    const record = await visibleStatement(
      db,
      c.get("viewer"),
      Number(new URL(c.req.url).searchParams.get("id")),
    );
    if (!record) return fail(404, "A dokumentum nem érhető el.");
    if (record.status !== "final" || !record.objectKey)
      return fail(409, "A piszkozathoz még nem tartozik végleges PDF.");
    const object = await documentBucket(c.env.DOCUMENTS).get(record.objectKey);
    if (!object) return fail(404, "A PDF nem található a dokumentumtárban.");
    return new Response(object.body, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${record.fileName}"`,
        ...noStore,
      },
    });
  } catch (error) {
    console.error("Viewing statement PDF failed", error);
    return fail(500, "A PDF megnyitása nem sikerült.");
  }
});

/** Megosztás naplózása (a tényleges küldés a kliens saját e-mail/megosztó felületén történik). */
viewingStatements.post("/share", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db: Db = createDb(c.env.DB);
    const body = (await c.req.json()) as Record<string, any>;
    const record = await visibleStatement(db, viewer, Number(body.id));
    if (!record) return fail(404, "A dokumentum nem érhető el.");
    if (record.status !== "final" || !record.objectKey)
      return fail(409, "Piszkozat nem küldhető el ügyfélnek.");
    let recipient: string;
    try {
      recipient = normalizedEmail(body.recipientEmail);
    } catch (error) {
      return fail(400, (error as Error).message);
    }
    if (!recipient) return fail(400, "A címzett e-mail-címe kötelező.");
    await db.insert(tables.crmViewingStatementEvents).values({
      statementId: record.id,
      kind: body.mode === "native_share" ? "customer_shared" : "customer_mail_draft_opened",
      actorId: viewer.id,
      actorName: viewer.name,
      recipientEmail: recipient,
    });
    return Response.json({ success: true });
  } catch (error) {
    return fail(
      500,
      error instanceof Error ? error.message : "A megosztás naplózása nem sikerült.",
    );
  }
});

// --- ingatlan.com előnézetek (képernyőkép) ----------------------------------------------------

const MAX_PREVIEW_BYTES = 2_500_000;

function previewUrl(value: unknown): string {
  try {
    const url = new URL(String(value ?? "").trim());
    const host = url.hostname.toLowerCase();
    return url.protocol !== "https:" || (host !== "ingatlan.com" && !host.endsWith(".ingatlan.com"))
      ? ""
      : url.href.slice(0, 1200);
  } catch {
    return "";
  }
}

function dataUrlOf(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(text) &&
    text.length <= Math.ceil((MAX_PREVIEW_BYTES * 4) / 3) + 128
    ? text
    : "";
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

async function downloadScreenshot(url: string, fetcher: typeof fetch): Promise<string> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("A pillanatkép hivatkozása érvénytelen.");
  const response = await fetcher(parsed.href, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("A pillanatkép nem tölthető le.");
  const type =
    String(response.headers.get("content-type") ?? "")
      .split(";")[0]
      ?.toLowerCase() ?? "";
  if (!["image/png", "image/jpeg", "image/webp"].includes(type))
    throw new Error("A pillanatkép formátuma nem támogatott.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.byteLength > MAX_PREVIEW_BYTES)
    throw new Error("A pillanatkép túl nagy.");
  return `data:${type};base64,${toBase64(bytes)}`;
}

async function capture(url: string, apiKey: string, fetcher: typeof fetch): Promise<string> {
  const safe = previewUrl(url);
  if (!safe) return "";
  if (!apiKey.trim()) throw new Error("A Firecrawl-kapcsolat nincs beállítva.");
  const response = await fetcher("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({
      url: safe,
      formats: [
        {
          type: "screenshot",
          fullPage: false,
          quality: 68,
          viewport: { width: 1200, height: 720 },
        },
      ],
      onlyMainContent: false,
      maxAge: 0,
      proxy: "auto",
      waitFor: 1200,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, any>;
  if (!response.ok || body.success === false)
    throw new Error("Az ingatlan.com előnézete most nem készíthető el.");
  const data = body.data && typeof body.data === "object" ? body.data : body;
  const inline = dataUrlOf(data.screenshot);
  if (inline) return inline;
  if (typeof data.screenshot === "string" && /^https:\/\//i.test(data.screenshot))
    return downloadScreenshot(data.screenshot, fetcher);
  throw new Error("Az ingatlan.com nem adott használható pillanatképet.");
}

viewingStatements.post("/previews", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const urls: string[] = Array.isArray(body.urls)
    ? body.urls.slice(0, 20).map((u: unknown) => String(u ?? ""))
    : [];
  const apiKey = String(c.env.FIRECRAWL_API_KEY ?? "").trim();
  const empty = (url: string) => ({ url, dataUrl: "", capturedAt: "" });
  const wanted = urls.map(previewUrl).filter(Boolean);
  if (wanted.length && !apiKey)
    return Response.json(
      {
        previews: urls.map((raw) => empty(previewUrl(raw))),
        warning: "A Firecrawl-kapcsolat nincs beállítva.",
      },
      { headers: noStore },
    );
  if (wanted.length) {
    // Közös kredit-őr és havi keret, mint a keresésnél: tartalék, szünetvédelem, 31 napos oldalkeret.
    try {
      await assertCreditsAvailable(
        c.env.DB,
        createFirecrawl({ apiKey }),
        wanted.length,
        "A kereső megőrzi a 200 kredites tartalékot, ezért az előnézet most nem készül. A nyilatkozat előnézet nélkül is elkészíthető.",
      );
      await reserveBudget(c.env.DB, "preview", wanted.length);
    } catch (error) {
      const warning =
        error instanceof Error ? error.message : "Az előnézet most nem készíthető el.";
      return Response.json(
        { previews: urls.map((raw) => empty(previewUrl(raw))), warning },
        { headers: noStore },
      );
    }
  }
  const previews = await Promise.all(
    urls.map(async (raw) => {
      const url = previewUrl(raw);
      if (!url) return { url: "", dataUrl: "", capturedAt: "" };
      try {
        const dataUrl = await capture(url, apiKey, fetch);
        return { url, dataUrl, capturedAt: dataUrl ? new Date().toISOString() : "" };
      } catch (error) {
        console.warn("Viewing statement preview skipped", {
          url,
          message: error instanceof Error ? error.message : "unknown",
        });
        return { url, dataUrl: "", capturedAt: "" };
      }
    }),
  );
  return Response.json({ previews }, { headers: noStore });
});
