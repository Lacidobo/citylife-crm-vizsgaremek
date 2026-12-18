import { describe, expect, it } from "vitest";
import type { Lead, LeadNote, TeamMember } from "../api/types";
import {
  buildSearchIndex,
  createdThisMonth,
  dueLeads,
  filterLeads,
  overdueCount,
  ownerSummaries,
  recentActivity,
  sortLeads,
  statusCounts,
  upcomingLeads,
} from "./leads";

const lead = (overrides: Partial<Lead> = {}): Lead =>
  ({
    id: 1,
    name: "Kovács Anna",
    phone: "+36301234567",
    email: "anna@example.com",
    city: "Budapest",
    district: "V. kerület",
    location: "",
    ownerId: "anna",
    ownerName: "Kovács Anna",
    propertyType: "Lakás",
    status: "open",
    nextFollowUpAt: "",
    nextFollowUpNote: "",
    createdAt: "2026-10-05 09:00:00",
    updatedAt: "2026-10-05 09:00:00",
    ...overrides,
  }) as Lead;

const today = "2026-10-27";

describe("ügyféllista szűrése", () => {
  const leads = [
    lead({ id: 1, name: "Kovács Anna", status: "open", nextFollowUpAt: "2026-10-26" }),
    lead({
      id: 2,
      name: "Szilágyi László",
      status: "viewing",
      ownerId: "laszlo",
      ownerName: "Szilágyi László",
    }),
    lead({ id: 3, name: "Nagy Péter", status: "closed", nextFollowUpAt: "2026-10-01" }),
    lead({ id: 4, name: "Tóth Eszter", status: "follow_up", nextFollowUpAt: "2026-10-28" }),
  ];

  it("státusz, felelős, esedékesség és keresés szerint szűr", () => {
    expect(
      filterLeads(leads, { q: "", status: "all", ownerId: "", dueOnly: false }, today),
    ).toHaveLength(4);
    expect(
      filterLeads(leads, { q: "", status: "viewing", ownerId: "", dueOnly: false }, today),
    ).toEqual([leads[1]]);
    expect(
      filterLeads(leads, { q: "", status: "all", ownerId: "laszlo", dueOnly: false }, today),
    ).toEqual([leads[1]]);
    expect(filterLeads(leads, { q: "", status: "all", ownerId: "", dueOnly: true }, today)).toEqual(
      [leads[0]],
    );
    expect(
      filterLeads(leads, { q: "toth", status: "all", ownerId: "", dueOnly: false }, today),
    ).toEqual([leads[3]]);
  });

  it("az irányítópult csempéinek szűrői: aktív és ebben a hónapban rögzített", () => {
    expect(
      filterLeads(leads, { q: "", status: "active", ownerId: "", dueOnly: false }, today),
    ).toEqual([leads[0], leads[1], leads[3]]);
    const monthly = [
      lead({ id: 5, createdAt: `${today.slice(0, 7)}-02T09:00:00.000Z` }),
      lead({ id: 6, createdAt: "2020-01-15T09:00:00.000Z" }),
    ];
    expect(
      filterLeads(
        monthly,
        { q: "", status: "all", ownerId: "", dueOnly: false, newThisMonth: true },
        today,
      ),
    ).toEqual([monthly[0]]);
  });

  it("összesítést ad a státuszokról", () => {
    expect(statusCounts(leads, today)).toEqual({
      all: 4,
      open: 1,
      viewing: 1,
      follow_up: 1,
      closed: 1,
      due: 1,
      active: 3,
    });
    expect(overdueCount(leads, today)).toBe(1);
  });

  it("az esedékeseket határidő szerint rendezi", () => {
    expect(dueLeads(leads, today).map((item) => item.id)).toEqual([1]);
  });

  it("a legközelebbi jövőbeli nap nyitott teendőit adja, a lezártakat és a múltat kihagyja", () => {
    const items = [
      lead({ id: 1, nextFollowUpAt: "2026-10-29" }),
      lead({ id: 2, name: "Béla", nextFollowUpAt: "2026-10-31" }),
      lead({ id: 3, name: "Aranka", nextFollowUpAt: "2026-10-31" }),
      lead({ id: 4, status: "closed", nextFollowUpAt: "2026-10-30" }),
      lead({ id: 5, nextFollowUpAt: "" }),
    ];
    const next = upcomingLeads(items, "2026-10-29");
    expect(next?.date).toBe("2026-10-31");
    expect(next?.leads.map((item) => item.id)).toEqual([3, 2]);
    expect(
      upcomingLeads(
        [
          lead({ id: 1, nextFollowUpAt: "2026-10-29" }),
          lead({ id: 4, status: "closed", nextFollowUpAt: "2026-10-30" }),
        ],
        "2026-10-29",
      ),
    ).toBeNull();
  });

  it("csak a mai hónapban létrehozott ügyfeleket adja", () => {
    const fresh = createdThisMonth(
      [lead({ id: 1 }), lead({ id: 2, createdAt: "2026-09-30 09:00:00" })],
      new Date("2026-10-27T12:00:00Z"),
    );
    expect(fresh.map((item) => item.id)).toEqual([1]);
  });
});

describe("csapatösszesítő", () => {
  const team: TeamMember[] = [
    { id: "anna", name: "Vass Anna", role: "sales", avatarUrl: "" },
    { id: "laszlo", name: "Szilágyi László", role: "admin", avatarUrl: "" },
    { id: "nora", name: "Nóra", role: "sales", avatarUrl: "" },
  ];
  const leads = [
    lead({ id: 1, ownerId: "anna", status: "open", nextFollowUpAt: "2026-10-26" }),
    lead({ id: 2, ownerId: "anna", status: "closed" }),
    lead({ id: 3, ownerId: "laszlo", status: "viewing" }),
  ];

  it("felelősönként számol, aktívak szerint rendezve", () => {
    const summary = ownerSummaries(leads, team, today);
    expect(summary.map((owner) => owner.id)).toEqual(["laszlo", "anna", "nora"]);
    expect(summary.find((owner) => owner.id === "anna")).toMatchObject({
      active: 1,
      due: 1,
      closed: 1,
      total: 2,
    });
    expect(summary.find((owner) => owner.id === "laszlo")).toMatchObject({
      active: 1,
      viewing: 1,
      total: 1,
    });
    expect(summary.find((owner) => owner.id === "nora")).toMatchObject({ active: 0, total: 0 });
  });
});

describe("hírfolyam", () => {
  it("a bejegyzéshez tartozó ügyfelet is visszaadja", () => {
    const notes = [
      { id: 10, leadId: 1, body: "Hívás", createdAt: "2026-10-27 10:00:00" },
      { id: 11, leadId: 99, body: "Ismeretlen", createdAt: "2026-10-27 09:00:00" },
    ] as LeadNote[];
    const result = recentActivity(notes, [lead({ id: 1 })], 2);
    expect(result[0]?.lead?.id).toBe(1);
    expect(result[1]?.lead).toBeUndefined();
  });
});

describe("sortLeads", () => {
  const a = lead({ id: 1, name: "Béla", nextFollowUpAt: "2026-10-30" });
  const b = lead({ id: 2, name: "Anna", nextFollowUpAt: "2026-10-20" });
  const c = lead({ id: 3, name: "Cili", nextFollowUpAt: "" });
  const d = lead({ id: 4, name: "Dóra", status: "closed", nextFollowUpAt: "2026-10-01" });

  it("következő lépés szerint: lejárt elöl, határidő nélküli utána, lezárt a végén", () => {
    expect(sortLeads([d, c, a, b], "next").map((item) => item.id)).toEqual([2, 1, 3, 4]);
  });
  it("név szerint magyar ábécében", () => {
    expect(sortLeads([a, c, b], "name").map((item) => item.name)).toEqual(["Anna", "Béla", "Cili"]);
  });
  it("legutóbb frissített elöl, és nem módosítja a bemenetet", () => {
    const older = lead({ id: 5, updatedAt: "2026-10-01 09:00:00" });
    const newer = lead({ id: 6, updatedAt: "2026-10-09 09:00:00" });
    const input = [older, newer];
    expect(sortLeads(input, "updated").map((item) => item.id)).toEqual([6, 5]);
    expect(input[0]?.id).toBe(5);
  });
});

describe("teljes szöveges keresési index", () => {
  it("a jegyzet és a párosított ingatlan szövegére is szűr, ügyfelenként", () => {
    const leads = [lead({ id: 1, name: "Kovács Anna" }), lead({ id: 2, name: "Tóth Béla" })];
    const notes = [{ leadId: 2, body: "Garázst is kér", actorName: "Nagy Péter" }] as LeadNote[];
    const matches = [
      { leadId: 1, title: "Kertes ház Gödöllőn", sourceCategory: "private", status: "found" },
    ] as unknown as Parameters<typeof buildSearchIndex>[2];
    const index = buildSearchIndex(leads, notes, matches);
    const run = (q: string) =>
      filterLeads(leads, { q, status: "all", ownerId: "", dueOnly: false }, today, index).map(
        (item) => item.id,
      );
    expect(run("garazs")).toEqual([2]);
    expect(run("godollo")).toEqual([1]);
    expect(run("maganhirdeto")).toEqual([1]);
    expect(run("")).toEqual([1, 2]);
  });
});
