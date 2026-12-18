import { type Db, tables } from "@crm/db";
import { dedupePhone, fold, trimLower } from "@crm/domain";
import { desc, lt } from "drizzle-orm";
import { canSeeLead } from "./leads";

export interface DuplicateHit {
  kind: "strong" | "name";
  customerId: number;
  name: string;
  phone: string;
  email: string;
  ownerId: string;
  ownerName: string;
  sharedCustomerId?: number | null;
}

/** A duplikátum, a néző jogosultságához igazítva: idegen ügyfél kapcsolati adatai nem szivárognak ki. */
export type VisibleDuplicate =
  | (DuplicateHit & { visible: true })
  | { kind: DuplicateHit["kind"]; visible: false; ownerName: string };

export function duplicateFor(
  viewer: { id: string; canViewAll: boolean; isBoss?: boolean },
  hit: DuplicateHit,
): VisibleDuplicate {
  return canSeeLead(viewer, hit.ownerId, hit.sharedCustomerId)
    ? { ...hit, visible: true }
    : { kind: hit.kind, visible: false, ownerName: hit.ownerName };
}

/**
 * Meglévő ügyfél keresése név / telefon / e-mail alapján. "strong": azonos telefonszám vagy e-mail;
 * "name": csak a név egyezik (figyelmeztetés, nem tiltás). `exceptId` az éppen szerkesztett ügyfél.
 */
export async function findDuplicateCustomer(
  db: Db,
  input: { name?: string; phone?: string; email?: string; sharedCustomerId?: number | null },
  exceptId?: number,
  pageSize = 500,
): Promise<{ strong: DuplicateHit | null; name: DuplicateHit | null }> {
  const name = fold(input.name ?? "");
  const phone = dedupePhone(input.phone ?? "");
  const email = trimLower(input.email ?? "");
  type Row = {
    id: number;
    name: string;
    phone: string;
    email: string;
    ownerId: string;
    ownerName: string;
    sharedCustomerId: number | null;
  };
  let strong: Row | undefined;
  let byName: Row | undefined;
  // A legújabb ügyféltől visszafelé, lapozva: nincs felső korlát (régebbi ügyfél sem csúszik át),
  // a memóriahasználat pedig egy oldalra korlátos. A találat a legújabb egyező ügyfél, mint eddig.
  let before = Number.MAX_SAFE_INTEGER;
  while (!(strong && byName)) {
    const page: Row[] = await db
      .select({
        id: tables.crmLeads.id,
        name: tables.crmLeads.name,
        phone: tables.crmLeads.phone,
        email: tables.crmLeads.email,
        ownerId: tables.crmLeads.ownerId,
        ownerName: tables.crmLeads.ownerName,
        sharedCustomerId: tables.crmLeads.sharedCustomerId,
      })
      .from(tables.crmLeads)
      .where(lt(tables.crmLeads.id, before))
      .orderBy(desc(tables.crmLeads.id))
      .limit(pageSize);
    if (!page.length) break;
    for (const row of page) {
      if (exceptId && row.id === exceptId) continue;
      if (input.sharedCustomerId && row.sharedCustomerId === input.sharedCustomerId) continue;
      if (
        !strong &&
        ((phone && dedupePhone(row.phone) === phone) || (email && trimLower(row.email) === email))
      )
        strong = row;
      if (!byName && name && fold(row.name) === name) byName = row;
    }
    before = (page[page.length - 1] as Row).id;
    if (page.length < pageSize) break;
  }
  const hit = (row: Row, kind: DuplicateHit["kind"]): DuplicateHit => ({
    kind,
    customerId: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    ownerId: row.ownerId,
    ownerName: row.ownerName,
    sharedCustomerId: row.sharedCustomerId,
  });
  return {
    strong: strong ? hit(strong, "strong") : null,
    name: byName ? hit(byName, "name") : null,
  };
}
