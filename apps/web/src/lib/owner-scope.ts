// Nézet-hatókör a mindent látó (vezetői) felhasználóknak: alapból a saját ügyfelek és teendők, kapcsolóval a
// teljes iroda vagy egy kolléga (a régi rendszer `ownerScope` állapota, alapérték: „self”).
import { useSyncExternalStore } from "react";
import type { Lead, LeadNote } from "../api/types";

/** `"self"`: a saját ügyfelek, `"all"`: a teljes iroda, egyébként egy kolléga azonosítója. */
export type OwnerScope = "self" | "all" | (string & {});

const KEY = (viewerId: string) => `crm.ownerScope.${viewerId}`;
const listeners = new Set<() => void>();

/**
 * A választott nézet csak a megnyitott lap életére él (oldalak között marad, újratöltéskor nem):
 * így mindenki, az admin is mindig a saját nézetével indul, és nem ragad be egy korábbi kolléga-nézet.
 */
const memory = new Map<string, string>();

function read(viewerId: string): OwnerScope {
  return memory.get(KEY(viewerId)) || "self";
}

function write(viewerId: string, scope: OwnerScope) {
  memory.set(KEY(viewerId), scope === "self" ? "" : scope);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Az aktuális hatókör és beállítása; több oldal és ablak között is egyezik. */
export function useOwnerScope(viewerId: string): {
  scope: OwnerScope;
  setScope: (scope: OwnerScope) => void;
} {
  const scope = useSyncExternalStore(
    subscribe,
    () => read(viewerId),
    () => "self",
  );
  return { scope, setScope: (next) => write(viewerId, next) };
}

/** A hatókörnek megfelelő felelős azonosító; üres: mindenki. */
export function scopeOwnerId(scope: OwnerScope, viewerId: string): string {
  if (scope === "all") return "";
  return scope === "self" ? viewerId : scope;
}

/**
 * A hatókörbe eső ügyfelek. Aki nem láthat mindent, annak a szerver amúgy is csak a sajátjait adja,
 * ezért ott a lista változatlan marad.
 */
export function scopeLeads(
  leads: Lead[],
  viewer: { id: string; canViewAll: boolean },
  scope: OwnerScope,
): Lead[] {
  if (!viewer.canViewAll) return leads;
  const owner = scopeOwnerId(scope, viewer.id);
  return owner ? leads.filter((lead) => lead.ownerId === owner) : leads;
}

/** A hatókörbe eső ügyfelekhez tartozó bejegyzések (irányítópulti hírfolyam). */
export function scopeNotes(notes: LeadNote[], scopedLeads: Lead[]): LeadNote[] {
  const ids = new Set(scopedLeads.map((lead) => lead.id));
  return notes.filter((note) => ids.has(note.leadId));
}

/** Választólista: a hatókör ügyfelei, és a kiválasztott ügyfél akkor is, ha kívül esik rajta. */
export function withSelected(scoped: Lead[], all: Lead[], selectedId: number | undefined): Lead[] {
  if (!selectedId || scoped.some((lead) => lead.id === selectedId)) return scoped;
  const selected = all.find((lead) => lead.id === selectedId);
  return selected ? [selected, ...scoped] : scoped;
}
