import { describe, expect, it } from "vitest";
import type { Lead, LeadNote } from "../api/types";
import { scopeLeads, scopeNotes, scopeOwnerId, withSelected } from "./owner-scope";

const lead = (id: number, ownerId: string) => ({ id, ownerId, name: `Ügyfél ${id}` }) as Lead;
const leads = [lead(1, "boss"), lead(2, "anna"), lead(3, "boss"), lead(4, "nora")];
const boss = { id: "boss", canViewAll: true };
const seller = { id: "anna", canViewAll: false };

describe("nézet-hatókör", () => {
  it("a mindent látó felhasználó alapból csak a saját ügyfeleit kapja", () => {
    expect(scopeLeads(leads, boss, "self").map((l) => l.id)).toEqual([1, 3]);
  });

  it("a Teljes iroda mindenkit, egy kolléga nézete csak az ő ügyfeleit adja", () => {
    expect(scopeLeads(leads, boss, "all")).toHaveLength(4);
    expect(scopeLeads(leads, boss, "nora").map((l) => l.id)).toEqual([4]);
  });

  it("aki nem láthat mindent, annál a lista változatlan (a szerver csak a sajátját adja)", () => {
    const own = [lead(2, "anna")];
    expect(scopeLeads(own, seller, "all")).toBe(own);
  });

  it("a felelős azonosító a hatókörből", () => {
    expect(scopeOwnerId("self", "boss")).toBe("boss");
    expect(scopeOwnerId("all", "boss")).toBe("");
    expect(scopeOwnerId("nora", "boss")).toBe("nora");
  });

  it("a bejegyzések csak a hatókörbe eső ügyfelekhez maradnak", () => {
    const notes = [1, 2, 3, 4].map((leadId) => ({ id: leadId, leadId }) as LeadNote);
    const scoped = scopeLeads(leads, boss, "self");
    expect(scopeNotes(notes, scoped).map((n) => n.leadId)).toEqual([1, 3]);
  });

  it("a kiválasztott ügyfél a választólistában marad, ha kívül esik a hatókörön", () => {
    const scoped = scopeLeads(leads, boss, "self");
    expect(withSelected(scoped, leads, 4).map((l) => l.id)).toEqual([4, 1, 3]);
    expect(withSelected(scoped, leads, 1)).toBe(scoped);
    expect(withSelected(scoped, leads, undefined)).toBe(scoped);
  });
});
