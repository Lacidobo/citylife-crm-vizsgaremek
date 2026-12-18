// Az ügyféllista szűrése, rendezése és az irányítópult összesítései.
// Tiszta függvények: a felület csak megjelenít, a döntéseket itt lehet tesztelni.
import type { Lead, LeadNote, PropertyMatch, TeamMember } from "../api/types";
import { dateKey, isDue, isOverdue, leadSearchText, matchesQuery, todayKey } from "./format";

export type LeadStatusFilter = "all" | "active" | "open" | "viewing" | "follow_up" | "closed";

export interface LeadFilters {
  q: string;
  status: LeadStatusFilter;
  ownerId: string;
  dueOnly: boolean;
  /** Csak az ebben a hónapban rögzített ügyfelek (az irányítópult „Új ügyfél” csempéje). */
  newThisMonth?: boolean;
}

export const EMPTY_FILTERS: LeadFilters = { q: "", status: "all", ownerId: "", dueOnly: false };

export interface StatusCounts {
  all: number;
  open: number;
  viewing: number;
  follow_up: number;
  closed: number;
  due: number;
  active: number;
}

export function statusCounts(leads: Lead[], today: string = todayKey()): StatusCounts {
  const counts: StatusCounts = {
    all: leads.length,
    open: 0,
    viewing: 0,
    follow_up: 0,
    closed: 0,
    due: 0,
    active: 0,
  };
  for (const lead of leads) {
    if (lead.status === "open") counts.open += 1;
    else if (lead.status === "viewing") counts.viewing += 1;
    else if (lead.status === "follow_up") counts.follow_up += 1;
    else if (lead.status === "closed") counts.closed += 1;
    if (lead.status !== "closed") counts.active += 1;
    if (isDue(lead, today)) counts.due += 1;
  }
  return counts;
}

/**
 * Ügyfél-azonosító → teljes kereshető szöveg (az ügyfél minden adata, jegyzetei, párosított
 * ingatlanai). Egyszer számoljuk ki a listához, hogy gépelés közben ne kelljen újra.
 */
export function buildSearchIndex(
  leads: readonly Lead[],
  notes: readonly LeadNote[] = [],
  matches: readonly PropertyMatch[] = [],
): Map<number, string> {
  const group = <T extends { leadId: number }>(rows: readonly T[]) => {
    const byLead = new Map<number, T[]>();
    for (const row of rows) {
      const list = byLead.get(row.leadId);
      if (list) list.push(row);
      else byLead.set(row.leadId, [row]);
    }
    return byLead;
  };
  const notesByLead = group(notes);
  const matchesByLead = group(matches);
  return new Map(
    leads.map((lead) => [
      lead.id,
      leadSearchText(lead, {
        notes: notesByLead.get(lead.id),
        matches: matchesByLead.get(lead.id),
      }),
    ]),
  );
}

export function filterLeads(
  leads: Lead[],
  filters: LeadFilters,
  today: string = todayKey(),
  searchIndex?: Map<number, string>,
): Lead[] {
  return leads.filter((lead) => {
    if (filters.status === "active") {
      if (lead.status === "closed") return false;
    } else if (filters.status !== "all" && lead.status !== filters.status) return false;
    if (filters.ownerId && lead.ownerId !== filters.ownerId) return false;
    if (filters.dueOnly && !isDue(lead, today)) return false;
    if (filters.newThisMonth && !dateKey(lead.createdAt).startsWith(today.slice(0, 7)))
      return false;
    return matchesQuery(lead, filters.q, {}, searchIndex?.get(lead.id));
  });
}

const byFollowUp = (a: Lead, b: Lead): number =>
  a.nextFollowUpAt.localeCompare(b.nextFollowUpAt) || a.name.localeCompare(b.name, "hu");

export type LeadSort = "next" | "updated" | "name";

export const LEAD_SORTS: { value: LeadSort; label: string }[] = [
  { value: "next", label: "Következő lépés (sürgős elöl)" },
  { value: "updated", label: "Legutóbb frissített" },
  { value: "name", label: "Név (A–Z)" },
];

/**
 * Rendezés az ügyféllistához. „next”: a lezártak a végére, előttük a határidős ügyek (a lejártak
 * legelöl), a határidő nélküliek utánuk; azonos napon név szerint.
 */
export function sortLeads(leads: Lead[], sort: LeadSort): Lead[] {
  const byName = (a: Lead, b: Lead) => a.name.localeCompare(b.name, "hu");
  const copy = [...leads];
  if (sort === "name") return copy.sort(byName);
  if (sort === "updated")
    return copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || byName(a, b));
  const rank = (lead: Lead) => (lead.status === "closed" ? 2 : lead.nextFollowUpAt ? 0 : 1);
  return copy.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 0 ? a.nextFollowUpAt.localeCompare(b.nextFollowUpAt) : 0) ||
      byName(a, b),
  );
}

/** Esedékes (ma vagy korábbi) nyitott ügyek, legkorábbi határidővel elöl. */
export function dueLeads(leads: Lead[], today: string = todayKey()): Lead[] {
  return leads.filter((lead) => isDue(lead, today)).sort(byFollowUp);
}

/**
 * A mai napnál későbbi legközelebbi nap nyitott utánkövetései (holnap, vagy ha holnapra nincs,
 * a következő nap, amelyre van). Nincs ilyen: null.
 */
export function upcomingLeads(
  leads: Lead[],
  today: string = todayKey(),
): { date: string; leads: Lead[] } | null {
  const future = leads.filter(
    (lead) => lead.status !== "closed" && lead.nextFollowUpAt !== "" && lead.nextFollowUpAt > today,
  );
  const date = future.map((lead) => lead.nextFollowUpAt).sort()[0];
  if (!date) return null;
  return { date, leads: future.filter((lead) => lead.nextFollowUpAt === date).sort(byFollowUp) };
}

/** A mai naptári hónapban létrehozott ügyfelek. */
export function createdThisMonth(leads: Lead[], now: Date = new Date()): Lead[] {
  const month = todayKey(now).slice(0, 7);
  return leads.filter((lead) => dateKey(lead.createdAt).startsWith(month));
}

export interface OwnerSummary {
  id: string;
  name: string;
  role: string;
  avatarUrl: string;
  active: number;
  due: number;
  viewing: number;
  closed: number;
  total: number;
}

export function ownerSummaries(
  leads: Lead[],
  team: TeamMember[],
  today: string = todayKey(),
): OwnerSummary[] {
  return team
    .map((member) => {
      const own = leads.filter((lead) => lead.ownerId === member.id);
      return {
        id: member.id,
        name: member.name,
        role: member.role,
        avatarUrl: member.avatarUrl ?? "",
        active: own.filter((lead) => lead.status !== "closed").length,
        due: own.filter((lead) => isDue(lead, today)).length,
        viewing: own.filter((lead) => lead.status === "viewing").length,
        closed: own.filter((lead) => lead.status === "closed").length,
        total: own.length,
      };
    })
    .sort((a, b) => b.active - a.active || a.name.localeCompare(b.name, "hu"));
}

/** Legutóbbi bejegyzések, lead-névvel együtt (irányítópulti hírfolyam). */
export function recentActivity(
  notes: LeadNote[],
  leads: Lead[],
  limit = 6,
): { note: LeadNote; lead: Lead | undefined }[] {
  const byId = new Map(leads.map((lead) => [lead.id, lead]));
  return notes.slice(0, limit).map((note) => ({ note, lead: byId.get(note.leadId) }));
}

export function overdueCount(leads: Lead[], today: string = todayKey()): number {
  return leads.filter((lead) => isOverdue(lead, today)).length;
}
