import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, resetAll } from "./helpers";

type Lead = {
  id: number;
  ownerId: string;
  name: string;
  phone: string;
  address: string;
  email: string;
  sharedCustomerId: number | null;
  knownDetails: string;
  city: string;
  nextFollowUpAt: string;
  status: string;
  contactPermissions?: { namePhone: boolean; email: boolean; address: boolean };
};
type Snapshot = {
  leads: Lead[];
  notes: { id: number; body: string }[];
  matches: unknown[];
  assignments: unknown[];
};
const options = {
  CRM_BOSS_ID: "admin1",
  CRM_FEATURE_FLAGS: JSON.stringify({
    fresh_meat: {
      enabled: true,
      userIds: ["admin1", "sales1", "sales2", "lead-mgr"],
      colleagueAccess: true,
    },
    viewing_sms_reminders: { enabled: true, userIds: ["admin1", "sales1", "sales2", "lead-mgr"] },
  }),
};
const request = (path: string, user: string, body?: Record<string, unknown>) =>
  call(path, user, { body, env: options });
const crm = (user: string, body: Record<string, unknown>) => request("/api/crm", user, body);
const snapshot = async (user: string) =>
  (await (await request("/api/crm", user)).json()) as Snapshot;
const share = (id: number, ownerId: string, user = "admin1") =>
  request(`/api/customer-sharing/${id}`, user, { ownerId });
async function create() {
  const r = await crm("sales1", {
    action: "create_lead",
    name: "Közös Személy",
    phone: "+36307778888",
    knownDetails: "EREDTI TITKOS ELŐZMÉNY",
    city: "Debrecen",
  });
  expect(r.status).toBe(201);
  return ((await r.json()) as Snapshot).leads[0]!;
}
const edit = (user: string, lead: Lead, patch: Record<string, unknown>) =>
  crm(user, {
    action: "update_customer_profile",
    leadId: lead.id,
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    address: lead.address,
    ...patch,
  });
beforeEach(resetAll);

describe("elkülönített ügyfélmegosztás", () => {
  it("csak a kijelölt BOSS oszthat meg; admin és mindent látó kolléga sem", async () => {
    const original = await create();
    for (const user of ["sales1", "sales2", "lead-mgr"]) {
      expect((await share(original.id, "sales2", user)).status).toBe(403);
      expect((await request(`/api/customer-sharing/${original.id}`, user)).status).toBe(403);
    }
    expect((await share(original.id, "gone")).status).toBe(400);
    expect((await share(original.id, "sales1")).status).toBe(400);
    expect((await share(original.id, "sales2")).status).toBe(200);
  });
  it("két új kolléga üres munkateret kap, az eredeti karton és a másik admin munkája sem látható", async () => {
    const original = await create();
    await crm("sales1", { action: "add_note", leadId: original.id, body: "PRIVÁT JEGYZET" });
    await env.DB.prepare("UPDATE crm_users SET role='admin' WHERE id='sales2'").run();
    expect((await share(original.id, "sales2")).status).toBe(200);
    expect((await share(original.id, "lead-mgr")).status).toBe(200);
    for (const user of ["sales2", "lead-mgr"]) {
      const s = await snapshot(user);
      expect(s.leads).toHaveLength(1);
      expect(s.leads[0]).toMatchObject({
        name: original.name,
        phone: original.phone,
        knownDetails: "",
        city: "",
        nextFollowUpAt: "",
        status: "open",
        ownerId: user,
      });
      expect(s.leads[0]!.id).not.toBe(original.id);
      expect(s.notes).toEqual([]);
      expect(s.matches).toEqual([]);
      expect(s.assignments).toEqual([]);
      expect(
        (await crm(user, { action: "add_note", leadId: original.id, body: "Tiltott" })).status,
      ).toBe(403);
      expect(JSON.stringify(s)).not.toContain("PRIVÁT JEGYZET");
      expect(JSON.stringify(s)).not.toContain("EREDTI TITKOS ELŐZMÉNY");
    }
    const source = await snapshot("sales1");
    expect(source.leads[0]!.knownDetails).toBe("EREDTI TITKOS ELŐZMÉNY");
    expect(source.notes.some((n) => n.body === "PRIVÁT JEGYZET")).toBe(true);
    expect((await snapshot("admin1")).leads).toHaveLength(3);
    const second = (await snapshot("sales2")).leads[0]!;
    expect(
      (await crm("admin1", { action: "add_note", leadId: second.id, body: "BOSS dolgozik" }))
        .status,
    ).toBe(200);
    expect((await snapshot("sales1")).notes.some((n) => n.body === "BOSS dolgozik")).toBe(false);
    expect((await snapshot("lead-mgr")).notes.some((n) => n.body === "BOSS dolgozik")).toBe(false);
    expect(
      (await crm("sales2", { action: "close_lead", leadId: second.id, reason: "other" })).status,
    ).toBe(200);
    expect((await snapshot("sales1")).leads[0]!.status).toBe("open");
  });
  it("párhuzamos és ismételt megosztás nem dupláz és nem törli a már elkezdett munkát", async () => {
    const original = await create();
    const responses = await Promise.all([
      share(original.id, "sales2"),
      share(original.id, "sales2"),
    ]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    const copy = (await snapshot("sales2")).leads[0]!;
    await crm("sales2", { action: "add_note", leadId: copy.id, body: "Saját munka" });
    expect((await share(original.id, "sales2")).status).toBe(200);
    const s = await snapshot("sales2");
    expect(s.leads).toHaveLength(1);
    expect(s.notes.some((n) => n.body === "Saját munka")).toBe(true);
    expect((await share(copy.id, "sales1")).status).toBe(200);
    const originalRole = await env.DB.prepare("SELECT * FROM crm_customer_roles WHERE lead_id=?")
      .bind(original.id)
      .first();
    expect(originalRole).toBeNull();
  });
  it("nevet és telefont kizárólag az eredeti létrehozó módosíthat, BOSS sem kivétel", async () => {
    const original = await create();
    await share(original.id, "sales2");
    const copy = (await snapshot("sales2")).leads[0]!;
    expect((await edit("sales2", copy, { name: "Tiltott név" })).status).toBe(403);
    expect((await edit("admin1", original, { phone: "+36309998888" })).status).toBe(403);
    expect(
      (await edit("sales1", original, { name: "Új közös név", phone: "+36309998888" })).status,
    ).toBe(200);
    expect((await snapshot("sales2")).leads[0]).toMatchObject({
      name: "Új közös név",
      phone: "+36309998888",
    });
    expect(
      (await crm("sales2", { action: "update_lead", leadId: copy.id, name: "Másik kiskapu" }))
        .status,
    ).toBe(403);
  });
  it("cím és e-mail: első kitöltés, utána csak BOSS; törlés után sem nyílik újra a kitöltési jog", async () => {
    const original = await create();
    await share(original.id, "sales2");
    const copy = (await snapshot("sales2")).leads[0]!;
    expect(copy.contactPermissions).toMatchObject({ namePhone: false, address: true, email: true });
    expect(
      (await edit("sales2", copy, { address: "Első cím", email: "elso@example.test" })).status,
    ).toBe(200);
    const current = (await snapshot("sales1")).leads[0]!;
    expect((await edit("sales1", current, { address: "Második cím" })).status).toBe(403);
    expect(
      (await edit("sales2", { ...current, id: copy.id }, { email: "masik@example.test" })).status,
    ).toBe(403);
    expect(
      (
        await edit("admin1", current, {
          address: "BOSS által javított",
          email: "boss@example.test",
        })
      ).status,
    ).toBe(200);
    const changed = (await snapshot("sales2")).leads[0]!;
    expect(changed).toMatchObject({ address: "BOSS által javított", email: "boss@example.test" });
    expect(changed.contactPermissions).toMatchObject({ address: false, email: false });
    expect((await edit("admin1", changed, { address: "", email: "" })).status).toBe(200);
    const cleared = (await snapshot("sales2")).leads[0]!;
    expect((await edit("sales2", cleared, { address: "Új kitöltés" })).status).toBe(403);
  });
  it("a már létező cím és e-mail megosztáskor rögtön csak BOSS által módosítható", async () => {
    const original = await create();
    expect(
      (await edit("sales1", original, { address: "Eredeti cím", email: "eredeti@example.test" }))
        .status,
    ).toBe(200);
    await share(original.id, "sales2");
    const copy = (await snapshot("sales2")).leads[0]!;
    expect(copy).toMatchObject({ address: "Eredeti cím", email: "eredeti@example.test" });
    expect(copy.contactPermissions).toMatchObject({ address: false, email: false });
    expect(
      (await edit("sales1", { ...copy, id: original.id }, { email: "uj@example.test" })).status,
    ).toBe(403);
  });
  it("két egyidejű első kitöltésből csak egy nyerhet", async () => {
    const original = await create();
    await share(original.id, "sales2");
    await share(original.id, "lead-mgr");
    const a = (await snapshot("sales2")).leads[0]!;
    const b = (await snapshot("lead-mgr")).leads[0]!;
    const r = await Promise.all([
      edit("sales2", a, { address: "A cím", email: "a@example.test" }),
      edit("lead-mgr", b, { address: "B cím", email: "b@example.test" }),
    ]);
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    expect(r.filter((x) => [403, 409].includes(x.status))).toHaveLength(1);
    const records = (await snapshot("admin1")).leads;
    expect(new Set(records.map((x) => x.address)).size).toBe(1);
    expect(new Set(records.map((x) => x.email)).size).toBe(1);
  });
  it("ismert munkatér- és dokumentumazonosító sem kerüli meg az elkülönítést", async () => {
    const original = await create();
    await env.DB.prepare(`INSERT INTO crm_commitment_documents(document_id,lead_id,created_by_id,created_by_name)
      VALUES('PRIVATE-DOC',?,'sales1','Eladó Egy')`)
      .bind(original.id)
      .run();
    await env.DB.prepare(`INSERT INTO crm_viewing_statements(document_id,lead_id,customer_name,salesperson_id,
      salesperson_name,statement_text,object_key,file_name) VALUES('PRIVATE-ST',?,'Ügyfél','sales1','Eladó Egy',
      'TITKOS NYILATKOZAT','private.pdf','private.pdf')`)
      .bind(original.id)
      .run();
    await env.DB.prepare("UPDATE crm_users SET role='admin' WHERE id='sales2'").run();
    await share(original.id, "sales2");
    const copy = (await snapshot("sales2")).leads[0]!;
    expect(
      (await request(`/api/commitment-documents?leadId=${original.id}`, "sales2")).status,
    ).toBe(404);
    expect((await request(`/api/viewing-statements?leadId=${original.id}`, "sales2")).status).toBe(
      404,
    );
    const doc = await env.DB.prepare(
      "SELECT id FROM crm_commitment_documents WHERE document_id='PRIVATE-DOC'",
    ).first<{ id: number }>();
    const statement = await env.DB.prepare(
      "SELECT id FROM crm_viewing_statements WHERE document_id='PRIVATE-ST'",
    ).first<{ id: number }>();
    expect((await request(`/api/commitment-documents/pdf?id=${doc!.id}`, "sales2")).status).toBe(
      404,
    );
    expect(
      (await request(`/api/viewing-statements/pdf?id=${statement!.id}`, "sales2")).status,
    ).toBe(404);
    const global = await request("/api/commitment-documents", "sales2");
    expect(JSON.stringify(await global.json())).not.toContain("PRIVATE-DOC");
    const mine = await request(`/api/viewing-statements?leadId=${copy.id}`, "sales2");
    expect(await mine.json()).toMatchObject({ statements: [] });
    const boss = await request(`/api/viewing-statements?leadId=${original.id}`, "admin1");
    expect(JSON.stringify(await boss.json())).toContain("PRIVATE-ST");
  });
  it("a duplikáció nem nyit privát kartont, BOSS-t kér megosztásra", async () => {
    const original = await create();
    await share(original.id, "sales2");
    const r = await crm("lead-mgr", {
      action: "create_lead",
      name: original.name,
      phone: original.phone,
    });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({
      canRequestSharing: true,
      duplicate: { visible: false },
    });
    expect(
      (await crm("admin1", { action: "create_lead", name: original.name, phone: original.phone }))
        .status,
    ).toBe(409);
  });
  it("a megtekintés a saját munkatérben marad, a BOSS kezelheti és a másik kolléga nem nyithatja meg", async () => {
    const original = await create();
    await share(original.id, "sales2");
    const copy = (await snapshot("sales2")).leads[0]!;
    const result = await request("/api/viewing-sms", "admin1", {
      action: "create",
      leadId: copy.id,
      property: "Privát megtekintés",
      location: "Privát helyszín",
      localStart: "2030-11-02T14:00",
      requestId: crypto.randomUUID(),
    });
    expect(result.status).toBe(200);
    const data = (await result.json()) as { viewing: { id: number; revision: number } };
    const list = await request(`/api/viewing-sms?leadId=${copy.id}`, "sales2");
    expect(JSON.stringify(await list.json())).toContain("Privát helyszín");
    expect((await request(`/api/viewing-sms?leadId=${copy.id}`, "sales1")).status).toBe(404);
    expect(
      (
        await request("/api/viewing-sms", "sales1", {
          action: "cancelled",
          viewingId: data.viewing.id,
          revision: data.viewing.revision,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request("/api/viewing-sms", "admin1", {
          action: "cancelled",
          viewingId: data.viewing.id,
          revision: data.viewing.revision,
        })
      ).status,
    ).toBe(200);
    const link = await env.DB.prepare(
      "SELECT responsible_id FROM crm_viewing_sms_appointments WHERE appointment_id=?",
    )
      .bind(data.viewing.id)
      .first<{ responsible_id: string }>();
    expect(link!.responsible_id).toBe("sales2");
  });
  it("a korábbi privát értesítés a megosztás után admin kollégának sem jelenik meg", async () => {
    const original = await create();
    await env.DB.prepare("UPDATE crm_users SET role='admin' WHERE id='sales2'").run();
    await env.DB.prepare(`INSERT INTO crm_notifications(user_id,kind,title,body,url,lead_id,dedupe_key)
      VALUES('sales2','task_due','TITKOS ÉRTESÍTÉS','Privát előzmény','/ugyfelek/' || ?,?,'private-sharing-test')`)
      .bind(original.id, original.id)
      .run();
    await share(original.id, "sales2");
    const response = await request("/api/notifications", "sales2");
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain("TITKOS ÉRTESÍTÉS");
  });
  it("az adatbázis védelme sem enged közvetlen kontaktátírást vagy munkatér-áthelyezést", async () => {
    const original = await create();
    await share(original.id, "sales2");
    await expect(
      env.DB.prepare("UPDATE crm_leads SET phone='+36309990000' WHERE id=?")
        .bind(original.id)
        .run(),
    ).rejects.toThrow();
    await expect(
      env.DB.prepare("UPDATE crm_leads SET owner_id='lead-mgr' WHERE id=?").bind(original.id).run(),
    ).rejects.toThrow();
    await expect(
      env.DB.prepare("UPDATE crm_leads SET shared_customer_id=NULL WHERE id=?")
        .bind(original.id)
        .run(),
    ).rejects.toThrow();
  });
  it("Fresh Meat keresésből és ismert azonosítóval sem nyitható meg vagy párosítható másik megosztott munkatér", async () => {
    const original = await create();
    await share(original.id, "sales2");
    await env.DB.prepare("UPDATE crm_users SET role='admin' WHERE id='sales2'").run();
    const property = {
      propertyType: "Lakás",
      city: "Debrecen",
      price: "45",
      area: "60",
      rooms: "2",
    };
    const saved = await request("/api/fresh-meat", "sales2", {
      action: "save",
      property,
      requestKey: "shared-private-property",
    });
    expect(saved.status).toBe(201);
    const data = (await saved.json()) as { property: { id: number }; results: unknown };
    expect(JSON.stringify(data.results)).not.toContain("Közös Személy");
    expect(
      (
        await request("/api/fresh-meat", "sales2", {
          action: "lead_view",
          leadId: original.id,
          property,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request("/api/fresh-meat", "sales2", {
          action: "pair",
          propertyId: data.property.id,
          leadId: original.id,
          confirmDifference: true,
        })
      ).status,
    ).toBe(403);
  });
  it("a BOSS a közös munkaterek kézi jegyzeteit is kezelheti", async () => {
    const original = await create();
    await share(original.id, "sales2");
    await crm("sales1", { action: "add_note", leadId: original.id, body: "Javítandó jegyzet" });
    const s = await snapshot("admin1");
    const note = s.notes.find((n) => n.body === "Javítandó jegyzet")!;
    const stored = await env.DB.prepare("SELECT edited_at FROM crm_lead_notes WHERE id=?")
      .bind(note.id)
      .first<{ edited_at: string }>();
    expect(
      (
        await crm("admin1", {
          action: "edit_note",
          leadId: original.id,
          noteId: note.id,
          body: "BOSS javítása",
          expectedBody: note.body,
          expectedEditedAt: stored!.edited_at,
        })
      ).status,
    ).toBe(200);
    expect((await snapshot("sales1")).notes.some((n) => n.body === "BOSS javítása")).toBe(true);
    expect(JSON.stringify(await snapshot("sales2"))).not.toContain("BOSS javítása");
  });
});
