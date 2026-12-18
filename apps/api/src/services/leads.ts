import { type Db, tables } from "@crm/db";
import { type CustomerRole, defaultFollowUpDate } from "@crm/domain";
import { asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { isBoss } from "../lib/customer-access";
import type { Viewer } from "../types";
import { teamOf } from "./users";

export type Lead = typeof tables.crmLeads.$inferSelect;

/** Egy lead látható-e a nézőnek: mindent látó felhasználó, vagy a felelős. */
export const canSeeLead = (
  viewer: Pick<Viewer, "id" | "canViewAll" | "isBoss">,
  ownerId: string,
  sharedCustomerId?: number | null,
): boolean => viewer.id === ownerId || (sharedCustomerId ? isBoss(viewer) : viewer.canViewAll);

export function leadVisibility(viewer: Viewer) {
  const l = tables.crmLeads;
  return isBoss(viewer)
    ? undefined
    : viewer.canViewAll
      ? or(isNull(l.sharedCustomerId), eq(l.ownerId, viewer.id))
      : eq(l.ownerId, viewer.id);
}

export async function getLead(db: Db, id: number): Promise<Lead | undefined> {
  const [lead] = await db.select().from(tables.crmLeads).where(eq(tables.crmLeads.id, id)).limit(1);
  return lead;
}

/** Bejegyzés a lead idővonalára (jegyzet, esemény). */
export async function appendNote(
  db: Db,
  note: {
    leadId: number;
    matchId?: number | null;
    kind?: string;
    body: string;
    origin?: "manual" | "system";
  },
  actor: Pick<Viewer, "id" | "name">,
  createdAt: string,
): Promise<void> {
  await db.insert(tables.crmLeadNotes).values({
    leadId: note.leadId,
    matchId: note.matchId ?? null,
    kind: note.kind ?? "note",
    body: note.body,
    origin: note.origin ?? "system",
    actorId: actor.id,
    actorName: actor.name,
    createdAt,
  });
}

/** Utánkövetés a következő, nem ünnepi hétköznapon; a frissítési idő az esemény ideje. */
export async function scheduleAutomaticFollowUp(
  db: Db,
  leadId: number,
  eventTime: Date | string | number = new Date(),
): Promise<string> {
  const date = eventTime instanceof Date ? new Date(eventTime.getTime()) : new Date(eventTime);
  if (Number.isNaN(date.getTime())) throw new RangeError("Érvénytelen utánkövetési eseménydátum.");
  const nextFollowUpAt = defaultFollowUpDate(date);
  await db
    .update(tables.crmLeads)
    .set({ nextFollowUpAt, updatedAt: date.toISOString() })
    .where(eq(tables.crmLeads.id, leadId));
  return nextFollowUpAt;
}

/**
 * A felület kiinduló adata: a néző által látható leadek és azok párosításai, jegyzetei, átadásai.
 * Optimalizált: a láthatóság SQL-ben szűr (nem az összes sort töltjük le), a kapcsolódó sorok csak a
 * látható leadekhez tartoznak, és az öt lekérdezés egyetlen D1-körútban (batch) fut.
 */
/** update_lead csak státusszal (a státusz-gombok): eladónál is engedett, keresési igény nélkül. */
export function isStatusOnlyUpdate(body: Record<string, unknown>): boolean {
  return Object.keys(body).every((key) => ["action", "leadId", "id", "status"].includes(key));
}

export async function loadSnapshot(db: Db, viewer: Viewer) {
  const {
    crmLeads,
    crmPropertyMatches,
    crmLeadNotes,
    crmAssignmentHistory,
    crmUsers,
    crmCustomerRoles,
  } = tables;
  const visible = leadVisibility(viewer);
  const visibleIds = db
    .select({ id: crmLeads.id })
    .from(crmLeads)
    .where(visible)
    .orderBy(desc(crmLeads.updatedAt), desc(crmLeads.id))
    .limit(500);
  const [leads, matches, notes, assignments, users, roles, shared] = await db.batch([
    db
      .select()
      .from(crmLeads)
      .where(visible)
      .orderBy(desc(crmLeads.updatedAt), desc(crmLeads.id))
      .limit(500),
    db
      .select()
      .from(crmPropertyMatches)
      .where(inArray(crmPropertyMatches.leadId, visibleIds))
      .orderBy(desc(crmPropertyMatches.updatedAt), desc(crmPropertyMatches.id))
      .limit(1000),
    db
      .select()
      .from(crmLeadNotes)
      .where(inArray(crmLeadNotes.leadId, visibleIds))
      .orderBy(desc(crmLeadNotes.createdAt), desc(crmLeadNotes.id))
      .limit(2000),
    db
      .select()
      .from(crmAssignmentHistory)
      .where(inArray(crmAssignmentHistory.leadId, visibleIds))
      .orderBy(desc(crmAssignmentHistory.createdAt), desc(crmAssignmentHistory.id))
      .limit(500),
    db.select().from(crmUsers).orderBy(asc(crmUsers.name), asc(crmUsers.id)),
    db.select().from(crmCustomerRoles).where(inArray(crmCustomerRoles.leadId, visibleIds)),
    db
      .select()
      .from(tables.crmSharedCustomers)
      .where(
        inArray(
          tables.crmSharedCustomers.id,
          db.select({ id: crmLeads.sharedCustomerId }).from(crmLeads).where(visible),
        ),
      ),
  ]);
  // Szerepkör-sor nélkül az ügyfél vevő (a régi, igénnyel rögzített ügyfelek).
  const roleOf = new Map<number, CustomerRole>(
    roles.map((role) => [role.leadId, role.seller ? (role.buyer ? "both" : "seller") : "buyer"]),
  );
  return {
    mode: "live" as const,
    viewer,
    team: teamOf(users),
    leads: leads.map((lead) => {
      const identity = shared.find((item) => item.id === lead.sharedCustomerId);
      return {
        ...lead,
        customerRole: roleOf.get(lead.id) ?? "buyer",
        ...(identity
          ? {
              contactPermissions: {
                namePhone: viewer.id === identity.originalCreatorId,
                address: isBoss(viewer) || !identity.addressLocked,
                email: isBoss(viewer) || !identity.emailLocked,
              },
            }
          : {}),
      };
    }),
    matches,
    notes,
    assignments,
  };
}
