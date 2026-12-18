// /api/commitment-documents: foglaló okiratok (piszkozat → kétoldalas végleges PDF).

import { createDb, tables } from "@crm/db";
import {
  buildCommitmentPdf,
  missingCommitmentFields,
  parseCommitment,
  sanitizeCommitment,
} from "@crm/domain";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { isBoss } from "../lib/customer-access";
import { isUniqueViolation } from "../lib/errors";
import { documentBucket, putNew, visibleCommitment } from "../services/documents";
import { canSeeLead, getLead } from "../services/leads";
import type { AppEnv } from "../types";

export const commitmentDocuments = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status });
const clampStep = (value: unknown) => {
  const n = Math.floor(Number(value));
  return Number.isInteger(n) ? Math.max(1, Math.min(8, n)) : 1;
};

type Row = typeof tables.crmCommitmentDocuments.$inferSelect;
const present = (row: Row) => ({
  id: row.id,
  leadId: row.leadId,
  documentId: row.status === "final" ? row.documentId : "",
  status: row.status,
  draftStep: row.draftStep,
  data: parseCommitment(row.dataJson),
  createdByName: row.createdByName,
  fileName: row.status === "final" ? row.fileName : "",
  finalizedAt: row.finalizedAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const pagesOf = (value: unknown) =>
  Array.isArray(value)
    ? value.slice(0, 2).map((page) => {
        const p = page && typeof page === "object" ? (page as Record<string, unknown>) : {};
        return {
          dataUrl: String(p.dataUrl ?? ""),
          width: Number(p.width),
          height: Number(p.height),
        };
      })
    : [];

/**
 * Az okirathoz kötött ügyfél: csak olyan, amelyet a néző láthat. `null`: nincs ügyfélhez kötve;
 * `undefined`: a kérés nem említi (a meglévő kötés marad).
 */
async function linkedLead(
  db: ReturnType<typeof createDb>,
  viewer: { id: string; canViewAll: boolean },
  value: unknown,
): Promise<number | null | undefined | "denied"> {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) return "denied";
  const lead = await getLead(db, id);
  return lead && canSeeLead(viewer, lead.ownerId, lead.sharedCustomerId) ? id : "denied";
}

const newDocumentId = () =>
  `FOGL-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;

commitmentDocuments.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const d = tables.crmCommitmentDocuments;
    const leadId = Number(new URL(c.req.url).searchParams.get("leadId"));
    if (leadId > 0) {
      const lead = await getLead(db, leadId);
      if (!lead || !canSeeLead(viewer, lead.ownerId, lead.sharedCustomerId))
        return fail(404, "Az ügyfél nem található vagy nincs hozzá hozzáférésed.");
    }
    const owner = sql`(
      EXISTS(SELECT 1 FROM crm_leads l WHERE l.id=${d.leadId} AND l.shared_customer_id IS NOT NULL
        AND (l.owner_id=${viewer.id} OR ${isBoss(viewer) ? 1 : 0}=1))
      OR (NOT EXISTS(SELECT 1 FROM crm_leads l WHERE l.id=${d.leadId} AND l.shared_customer_id IS NOT NULL)
        AND (${viewer.canViewAll ? 1 : 0}=1 OR ${d.createdById}=${viewer.id})))`;
    const forLead = leadId > 0 ? eq(d.leadId, leadId) : undefined;
    const rows = await db
      .select()
      .from(d)
      .where(and(owner, forLead))
      .orderBy(desc(d.updatedAt), desc(d.id))
      .limit(150);
    return Response.json({ documents: rows.map(present) }, { headers: noStore });
  } catch (error) {
    console.error("Commitment document list failed", error);
    return fail(500, "A foglaló okiratok betöltése nem sikerült.");
  }
});

commitmentDocuments.put("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const d = tables.crmCommitmentDocuments;
    const body = (await c.req.json()) as Record<string, unknown>;
    const draftId = Number(body.draftId);
    const draft =
      Number.isInteger(draftId) && draftId > 0
        ? await visibleCommitment(db, viewer, draftId)
        : null;
    if (draftId > 0 && !draft) return fail(404, "A piszkozat nem érhető el.");
    if (draft && draft.status !== "draft")
      return fail(409, "A végleges okirat már nem szerkeszthető.");
    const data = sanitizeCommitment(body.data);
    const lead = await linkedLead(db, viewer, body.leadId);
    if (lead === "denied") return fail(403, "Ehhez az ügyfélhez nincs jogosultságod.");
    const now = new Date().toISOString();
    const fields = {
      dataJson: JSON.stringify(data),
      draftStep: clampStep(body.draftStep),
      updatedAt: now,
      ...(lead !== undefined ? { leadId: lead } : {}),
    };
    let saved: Row | undefined;
    if (draft) {
      [saved] = await db
        .update(d)
        .set(fields)
        .where(and(eq(d.id, draft.id), eq(d.status, "draft")))
        .returning();
      if (!saved) return fail(409, "A piszkozat közben véglegesítésre került.");
      await db
        .insert(tables.crmCommitmentDocumentEvents)
        .values({
          documentId: saved.id,
          kind: "draft_saved",
          actorId: viewer.id,
          actorName: viewer.name,
        })
        .catch((e) => console.warn("Commitment draft audit log failed", e));
    } else {
      [saved] = await db
        .insert(d)
        .values({
          documentId: `DRAFT-${crypto.randomUUID()}`,
          status: "draft",
          draftStep: fields.draftStep,
          dataJson: fields.dataJson,
          leadId: lead ?? null,
          createdById: viewer.id,
          createdByName: viewer.name,
          updatedAt: now,
        })
        .returning();
      if (!saved) return fail(500, "A piszkozat mentése nem sikerült.");
      await db
        .insert(tables.crmCommitmentDocumentEvents)
        .values({
          documentId: saved.id,
          kind: "draft_created",
          actorId: viewer.id,
          actorName: viewer.name,
        })
        .catch((e) => console.warn("Commitment draft audit log failed", e));
    }
    return Response.json({ success: true, document: present(saved) });
  } catch (error) {
    console.error("Commitment document draft save failed", error);
    return fail(500, error instanceof Error ? error.message : "A piszkozat mentése nem sikerült.");
  }
});

commitmentDocuments.post("/", async (c) => {
  let storedKey = "";
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const d = tables.crmCommitmentDocuments;
    const body = (await c.req.json()) as Record<string, unknown>;
    const draftId = Number(body.draftId);
    const draft =
      Number.isInteger(draftId) && draftId > 0
        ? await visibleCommitment(db, viewer, draftId)
        : null;
    if (draftId > 0 && !draft) return fail(404, "A piszkozat nem érhető el.");
    if (draft && draft.status !== "draft") return fail(409, "Az okirat már véglegesítésre került.");
    const data = sanitizeCommitment(body.data);
    const lead = await linkedLead(db, viewer, body.leadId);
    if (lead === "denied") return fail(403, "Ehhez az ügyfélhez nincs jogosultságod.");
    const missing = missingCommitmentFields(data);
    if (missing.length)
      return fail(400, "A véglegesítéshez még hiányzik néhány adat.", { missing });
    const pdf = buildCommitmentPdf(pagesOf(body.pages));
    if (pdf.byteLength > 12 * 1024 * 1024) return fail(413, "A létrehozott PDF túl nagy.");
    const documentId = newDocumentId();
    const key = `commitment-documents/${new Date().getFullYear()}/${documentId}.pdf`;
    const fileName = `${documentId}.pdf`;
    await putNew(documentBucket(c.env.DOCUMENTS), key, pdf, {
      httpMetadata: {
        contentType: "application/pdf",
        contentDisposition: `inline; filename="${fileName}"`,
      },
      customMetadata: { documentId, kind: "commitment-document" },
    });
    storedKey = key;
    const now = new Date().toISOString();
    const fields = {
      documentId,
      status: "final",
      draftStep: 9,
      dataJson: JSON.stringify(data),
      objectKey: storedKey,
      fileName,
      sizeBytes: pdf.byteLength,
      finalizedAt: now,
      updatedAt: now,
      ...(lead !== undefined ? { leadId: lead } : {}),
    };
    let record: Row | undefined;
    if (draft) {
      [record] = await db
        .update(d)
        .set(fields)
        .where(and(eq(d.id, draft.id), eq(d.status, "draft")))
        .returning();
      if (!record) throw new Error("A piszkozat közben véglegesítésre került.");
    } else {
      [record] = await db
        .insert(d)
        .values({ ...fields, createdById: viewer.id, createdByName: viewer.name })
        .returning();
    }
    if (!record) throw new Error("A végleges okirat mentése nem sikerült.");
    await db
      .insert(tables.crmCommitmentDocumentEvents)
      .values({
        documentId: record.id,
        kind: draft ? "finalized" : "created_final",
        actorId: viewer.id,
        actorName: viewer.name,
      })
      .catch((e) => console.warn("Commitment final audit log failed", e));
    return Response.json({ success: true, document: present(record) });
  } catch (error) {
    if (storedKey) await c.env.DOCUMENTS?.delete(storedKey).catch(() => undefined);
    const message =
      error instanceof Error ? error.message : "A végleges okirat mentése nem sikerült.";
    const unique = isUniqueViolation(error);
    const status =
      message.includes("véglegesítésre került") || unique
        ? 409
        : message.includes("pontosan két oldal") ||
            message.includes("formátuma") ||
            message.includes("mérete")
          ? 400
          : 500;
    console.error("Commitment document finalize failed", error);
    return fail(status, unique ? "A dokumentumazonosító ütközött. Próbáld újra." : message);
  }
});

commitmentDocuments.get("/pdf", async (c) => {
  try {
    const params = new URL(c.req.url).searchParams;
    const record = await visibleCommitment(
      createDb(c.env.DB),
      c.get("viewer"),
      Number(params.get("id")),
    );
    if (!record) return fail(404, "Az okirat nem érhető el.");
    if (record.status !== "final" || !record.objectKey)
      return fail(409, "A piszkozathoz még nem tartozik végleges PDF.");
    const object = await documentBucket(c.env.DOCUMENTS).get(record.objectKey);
    if (!object) return fail(404, "A PDF nem található a dokumentumtárban.");
    const disposition = params.get("download") === "1" ? "attachment" : "inline";
    return new Response(object.body, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${record.fileName}"`,
        ...noStore,
      },
    });
  } catch (error) {
    console.error("Commitment document PDF failed", error);
    return fail(500, "A PDF megnyitása nem sikerült.");
  }
});
