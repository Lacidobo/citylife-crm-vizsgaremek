// Közös hozzáférés-ellenőrzés a dokumentumokhoz (megtekintési nyilatkozat, foglaló okirat).

import { type Db, tables } from "@crm/db";
import { eq } from "drizzle-orm";
import type { Viewer } from "../types";
import { canSeeLead } from "./leads";

export type Lead = typeof tables.crmLeads.$inferSelect;
export type StatementRecord = typeof tables.crmViewingStatements.$inferSelect;
export type CommitmentRecord = typeof tables.crmCommitmentDocuments.$inferSelect;

/** Az ügyfél, ha a néző látja; különben null. */
export async function visibleLead(db: Db, viewer: Viewer, id: number): Promise<Lead | null> {
  if (!Number.isInteger(id) || id < 1) return null;
  const [lead] = await db.select().from(tables.crmLeads).where(eq(tables.crmLeads.id, id)).limit(1);
  return lead && canSeeLead(viewer, lead.ownerId, lead.sharedCustomerId) ? lead : null;
}

/** A nyilatkozat, ha a néző látja: önálló esetén a készítő vagy a mindent látó, ügyfélhez kötött esetén az ügyfél látója. */
export async function visibleStatement(
  db: Db,
  viewer: Viewer,
  id: number,
): Promise<StatementRecord | null> {
  if (!Number.isInteger(id) || id < 1) return null;
  const [row] = await db
    .select()
    .from(tables.crmViewingStatements)
    .where(eq(tables.crmViewingStatements.id, id))
    .limit(1);
  if (!row) return null;
  if (row.standalone || row.leadId === null)
    return viewer.canViewAll || row.salespersonId === viewer.id ? row : null;
  return (await visibleLead(db, viewer, row.leadId)) ? row : null;
}

/** A foglaló okirat, ha a néző a készítője vagy mindent láthat. */
export async function visibleCommitment(
  db: Db,
  viewer: Viewer,
  id: number,
): Promise<CommitmentRecord | null> {
  if (!Number.isInteger(id) || id < 1) return null;
  const [row] = await db
    .select()
    .from(tables.crmCommitmentDocuments)
    .where(eq(tables.crmCommitmentDocuments.id, id))
    .limit(1);
  if (row?.leadId) {
    const [lead] = await db
      .select()
      .from(tables.crmLeads)
      .where(eq(tables.crmLeads.id, row.leadId))
      .limit(1);
    if (lead?.sharedCustomerId)
      return canSeeLead(viewer, lead.ownerId, lead.sharedCustomerId) ? row : null;
  }
  return row && (viewer.canViewAll || row.createdById === viewer.id) ? row : null;
}

export function documentBucket(bucket: R2Bucket | undefined): R2Bucket {
  if (!bucket) throw new Error("A dokumentumtár jelenleg nem érhető el.");
  return bucket;
}

/**
 * Új objektum írása az R2-be úgy, hogy meglévőt sosem ír felül (azonos kulcs = azonosító-ütközés).
 * Ütközés esetén egyediségi hibát dob; a hívó csak a sikeresen létrehozott kulcsokat görgeti vissza.
 */
export async function putNew(
  bucket: R2Bucket,
  key: string,
  value: ArrayBuffer | ArrayBufferView,
  options: R2PutOptions,
): Promise<void> {
  const created = await bucket.put(key, value, { ...options, onlyIf: { etagDoesNotMatch: "*" } });
  if (!created) throw new Error("UNIQUE constraint failed: a dokumentum már létezik a tárban");
}
