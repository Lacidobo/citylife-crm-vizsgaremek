import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, post, resetAll } from "./helpers";

type Snapshot = {
  viewer: { id: string; role: string };
  leads: {
    id: number;
    name: string;
    ownerId: string;
    status: string;
    nextFollowUpAt: string;
    closedReason: string;
    phone: string;
    propertyType: string;
    propertySubtype: string;
  }[];
  matches: { id: number; leadId: number; title: string }[];
  notes: { leadId: number; kind: string; body: string }[];
  assignments: { leadId: number; toOwnerId: string }[];
};

const lead = {
  action: "create_lead",
  name: "Kiss Árpád",
  phone: "06 30 123 4567",
  email: "Arpad@Example.test",
  propertyType: "csaladi haz",
  city: "Debrecen",
  requiredConditions: "",
};

beforeEach(resetAll);

describe("hitelesítés és jogosultság", () => {
  it("bejelentkezés nélkül 401, ismeretlen/inaktív felhasználóval 401", async () => {
    expect((await call("/api/crm", null)).status).toBe(401);
    expect((await call("/api/crm", "ghost")).status).toBe(401);
    expect((await call("/api/crm", "gone")).status).toBe(401);
  });
  it("módosítás más eredetről 403", async () => {
    const res = await call("/api/crm", "sales1", {
      body: lead,
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toMatch(/Eltérő eredetű/);
  });
  it("a viewer-vetület csak a felhasználót adja", async () => {
    const res = await call("/api/crm?projection=viewer", "admin1");
    expect(await res.json()).toEqual({
      viewer: {
        isBoss: false,
        id: "admin1",
        name: "Admin Egy",
        email: "admin1@example.test",
        role: "admin",
        canViewAll: true,
        canReassign: true,
        officialPhone: "",
        senderEmail: "",
        avatarUrl: "",
      },
    });
  });
});

describe("lead életciklus", () => {
  it("létrehozás: normalizált adatok, automatikus utánkövetés, idővonal, 201", async () => {
    const res = await post("sales1", lead);
    expect(res.status).toBe(201);
    const snap = (await res.json()) as Snapshot;
    const created = snap.leads[0];
    expect(created).toMatchObject({
      name: "Kiss Árpád",
      phone: "+36301234567",
      ownerId: "sales1",
      status: "open",
      propertyType: "Ház",
      propertySubtype: "Családi ház",
    });
    expect(created?.nextFollowUpAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(snap.notes[0]).toMatchObject({
      kind: "created",
      body: "Eladó Egy rögzítette az ügyfelet.",
    });
  });
  it("hibás bemenetek: név, szobaszám, forrás, ismeretlen akció, hiányzó azonosító, nem létező lead", async () => {
    const cases: [Record<string, unknown>, number, RegExp][] = [
      [{ action: "create_lead" }, 400, /A név megadása kötelező/],
      [{ ...lead, roomCount: "kb 3" }, 400, /szobaszám egész szám/],
      [
        { ...lead, searchCityLife: false, searchPrivate: false },
        400,
        /legalább egy keresési forrást/,
      ],
      [{ action: "update_lead" }, 400, /Érvénytelen azonosító/], // a vevői védőréteg válasza (mint a régi rendszerben)
      [{ action: "update_lead", leadId: 9999 }, 403, /nincs jogosultságod/],
    ];
    for (const [body, status, message] of cases) {
      const res = await post("sales1", body);
      expect(res.status).toBe(status);
      expect(((await res.json()) as { error: string }).error).toMatch(message);
    }
    const created = (await (await post("sales1", lead)).json()) as Snapshot;
    const id = created.leads[0]?.id;
    expect((await post("sales1", { action: "nincs-ilyen", leadId: id })).status).toBe(400);
  });
  it("duplikáció: azonos telefon megosztást igényel; azonos név csak figyelmeztetés", async () => {
    await post("sales1", lead);
    const dup = await post("sales2", { ...lead, name: "Más Név", phone: "+36 30 123 4567" });
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({
      code: "duplicate",
      canRequestSharing: true,
      duplicate: { kind: "strong", visible: false, ownerName: expect.any(String) },
    });
    const body = JSON.stringify(
      await (await post("sales2", { ...lead, name: "Más Név", phone: "+36 30 123 4567" })).json(),
    );
    expect(body).not.toMatch(/Kiss Árpád|customerId|4567|@/); // idegen ügyfél adatai nem szivárognak
    const own = await post("sales1", { ...lead, name: "Más Név", phone: "+36 30 123 4567" });
    expect(await own.json()).toMatchObject({ duplicate: { visible: true, name: "Kiss Árpád" } });
    const admin = await post("admin1", { ...lead, name: "Más Név", phone: "+36 30 123 4567" });
    expect(await admin.json()).toMatchObject({ duplicate: { visible: true, name: "Kiss Árpád" } });
    expect((await post("sales2", { ...lead, phone: "", email: "" })).status).toBe(201); // csak a név egyezik
  });
  it("láthatóság: az eladó csak a sajátját látja, az admin mindent; más lead 403", async () => {
    const mine = ((await (await post("sales1", lead)).json()) as Snapshot).leads[0];
    await post("sales2", { ...lead, name: "Nagy Éva", phone: "", email: "" });
    const s1 = (await (await call("/api/crm", "sales1")).json()) as Snapshot;
    expect(s1.leads.map((l) => l.name)).toEqual(["Kiss Árpád"]);
    const admin = (await (await call("/api/crm", "admin1")).json()) as Snapshot;
    expect(admin.leads).toHaveLength(2);
    const res = await post("sales2", { action: "add_note", leadId: mine?.id, body: "x" });
    expect(res.status).toBe(403);
  });
  it("jegyzet, utánkövetés, státusz és értesítés a felelősnek", async () => {
    const id = ((await (await post("sales1", lead)).json()) as Snapshot).leads[0]?.id;
    const res = await post("admin1", {
      action: "add_note",
      leadId: id,
      body: "Visszahívtam",
      kind: "note",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Snapshot).notes[0]).toMatchObject({
      kind: "note",
      body: "Visszahívtam",
    });
    const follow = (await (
      await post("admin1", {
        action: "set_followup",
        leadId: id,
        nextFollowUpAt: "2030-05-05",
        nextFollowUpNote: "Hívás",
      })
    ).json()) as Snapshot;
    expect(follow.leads[0]).toMatchObject({ nextFollowUpAt: "2030-05-05", status: "follow_up" });
    const inbox = await env.DB.prepare(
      "SELECT kind, title FROM crm_notifications WHERE user_id = 'sales1' ORDER BY id",
    ).all<{ kind: string; title: string }>();
    expect(inbox.results.map((n) => n.kind)).toEqual(["note", "follow_up"]);
    expect((await post("sales1", { action: "add_note", leadId: id })).status).toBe(400); // üres bejegyzés
  });
  it("a régi átadási végpont nem helyezheti át az ügyfelet", async () => {
    const id = ((await (await post("sales1", lead)).json()) as Snapshot).leads[0]!.id;
    for (const user of ["sales1", "admin1"]) {
      expect(
        (await post(user, { action: "assign_lead", leadId: id, ownerId: "sales2" })).status,
      ).toBe(409);
    }
    const snapshot = (await (await call("/api/crm", "sales1")).json()) as Snapshot;
    expect(snapshot.leads[0]!.ownerId).toBe("sales1");
    expect(snapshot.assignments).toHaveLength(0);
  });
  it("lezárás kötelező okkal, majd újranyitás", async () => {
    const id = ((await (await post("sales1", lead)).json()) as Snapshot).leads[0]?.id;
    expect(
      (await post("sales1", { action: "close_lead", leadId: id, reason: "valami" })).status,
    ).toBe(400);
    const closed = (await (
      await post("sales1", {
        action: "close_lead",
        leadId: id,
        reason: "bought_elsewhere",
        note: "Máshol vett",
      })
    ).json()) as Snapshot;
    expect(closed.leads[0]).toMatchObject({
      status: "closed",
      closedReason: "bought_elsewhere",
      nextFollowUpAt: "",
    });
    expect(closed.notes.map((n) => n.body)).toContain("Az ügy lezárva: Mástól vásárolt.");
    const reopened = (await (
      await post("sales1", { action: "reopen_lead", leadId: id })
    ).json()) as Snapshot;
    expect(reopened.leads[0]).toMatchObject({ status: "follow_up", closedReason: "" });
    expect(reopened.leads[0]?.nextFollowUpAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("update_lead: mezők, forrás-szabály, státuszváltás utánkövetést ütemez", async () => {
    const id = ((await (await post("sales1", lead)).json()) as Snapshot).leads[0]?.id;
    expect(
      (
        await post("sales1", {
          action: "update_lead",
          leadId: id,
          searchCityLife: false,
          searchPrivate: false,
        })
      ).status,
    ).toBe(400);
    const res = (await (
      await post("sales1", {
        action: "update_lead",
        leadId: id,
        city: "Hajdúszoboszló",
        status: "viewing",
        note: "Egyeztetés",
      })
    ).json()) as Snapshot;
    expect(res.leads[0]).toMatchObject({ status: "viewing" });
    expect(res.notes[0]).toMatchObject({ kind: "edit", body: "Egyeztetés" });
  });
});

describe("párosítások", () => {
  it("létrehozás, URL szerinti duplikáció kiszűrése, frissítés, tömeges felvétel", async () => {
    const id = ((await (await post("sales1", lead)).json()) as Snapshot).leads[0]?.id;
    const match = {
      action: "create_match",
      leadId: id,
      sourceCategory: "private",
      title: "Lakás Józsán",
      url: "https://www.ingatlan.com/123456",
      price: "40 M Ft",
    };
    expect(((await (await post("sales1", match)).json()) as Snapshot).matches).toHaveLength(1);
    expect(
      (
        (await (
          await post("sales1", { ...match, url: "https://ingatlan.com/123456/" })
        ).json()) as Snapshot
      ).matches,
    ).toHaveLength(1);
    expect((await post("sales1", { ...match, title: "" })).status).toBe(400);
    expect((await post("sales1", { ...match, sourceCategory: "x" })).status).toBe(400);
    const matchId = (
      (await (
        await post("sales1", { action: "update_match", leadId: id, matchId: 9999 })
      ).json()) as { error?: string }
    ).error;
    expect(matchId).toMatch(/nem található/);
    const created = ((await (await call("/api/crm", "sales1")).json()) as Snapshot).matches[0];
    const updated = (await (
      await post("sales1", {
        action: "update_match",
        leadId: id,
        matchId: created?.id,
        status: "viewing",
        note: "Megnéztük",
      })
    ).json()) as Snapshot;
    expect(updated.notes[0]?.body).toBe(`${created?.title}: Megnéztük`);
    const bulk = (await (
      await post("sales1", {
        action: "create_matches",
        leadId: id,
        matches: [
          { sourceCategory: "private", title: "A", url: "https://ingatlan.com/222" },
          { sourceCategory: "private", title: "B", url: "https://ingatlan.com/123456" },
        ],
      })
    ).json()) as Snapshot;
    expect(bulk.matches.map((m) => m.title).sort()).toEqual(["A", "Lakás Józsán"]);
    expect(
      (await post("sales1", { action: "create_matches", leadId: id, matches: [] })).status,
    ).toBe(400);
  });
  it("fantom ingatlan csak aktívan párosítható, és csak egyszer", async () => {
    const id = ((await (await post("sales1", lead)).json()) as Snapshot).leads[0]?.id;
    const phantom = (code: string, status: string) =>
      env.DB.prepare(
        "INSERT INTO crm_phantom_properties (internal_code, city, property_type, status, uploaded_by_id, uploaded_by_name, managed_by_id, managed_by_name, updated_by_id, updated_by_name, managed_by_initials) VALUES (?, 'Debrecen', 'Ház', ?, 'admin1', 'Admin Egy', 'admin1', 'Admin Egy', 'admin1', 'Admin Egy', 'AE')",
      )
        .bind(code, status)
        .run();
    await phantom("F-0001", "active");
    await phantom("F-0002", "paused");
    const req = (reference: string) =>
      post("sales1", { action: "create_match", leadId: id, sourceCategory: "phantom", reference });
    const ok = (await (await req("f-0001")).json()) as Snapshot;
    expect(ok.matches[0]?.title).toContain("F-0001");
    expect(((await (await req("F-0001")).json()) as Snapshot).matches).toHaveLength(1);
    expect((await req("F-0002")).status).toBe(400);
    expect((await req("F-9999")).status).toBe(400);
  });
});
