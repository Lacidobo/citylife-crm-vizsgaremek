import { env } from "cloudflare:workers";
import { MAX_HISTORY_NOTE_LENGTH } from "@crm/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { call, post, resetAll } from "./helpers";

beforeEach(resetAll);
type Note = {
  id: number;
  leadId: number;
  body: string;
  actorId: string;
  actorName: string;
  createdAt: string;
  editedAt: string;
  origin: string;
};
type Snapshot = { leads: { id: number; status: string; nextFollowUpAt: string }[]; notes: Note[] };
async function setup() {
  const result = await post("sales1", { action: "create_lead", name: "Ügyfél" });
  expect(result.status).toBe(201);
  const leadId = ((await result.json()) as Snapshot).leads[0]!.id;
  const added = await post("sales1", { action: "add_note", leadId, body: "Eredeti kézi szöveg" });
  const snapshot = (await added.json()) as Snapshot;
  return { leadId, snapshot, note: snapshot.notes.find((note) => note.origin === "manual")! };
}
function save(leadId: number, note: Note, body = "Javított szöveg", extra = {}) {
  return {
    action: "edit_note",
    leadId,
    noteId: note.id,
    body,
    expectedBody: note.body,
    expectedEditedAt: note.editedAt,
    ...extra,
  };
}
async function row(id: number) {
  return env.DB.prepare("SELECT * FROM crm_lead_notes WHERE id=?")
    .bind(id)
    .first<Record<string, unknown>>();
}
describe("saját ügyféltörténet szerkesztése", () => {
  it("a saját szöveg menthető, szerző, eredeti dátum, sorrend, státusz és utánkövetés megmarad", async () => {
    const { leadId, snapshot, note } = await setup();
    const before = await row(note.id);
    const result = await post(
      "sales1",
      save(leadId, note, "  Javított\ntöbbsoros szöveg  ", {
        actorId: "admin1",
        createdAt: "2099",
        origin: "system",
      }),
    );
    expect(result.status).toBe(200);
    const next = (await result.json()) as Snapshot;
    expect(next.notes.find((n) => n.id === note.id)).toMatchObject({
      body: "Javított\ntöbbsoros szöveg",
      actorId: note.actorId,
      actorName: note.actorName,
      createdAt: note.createdAt,
      origin: "manual",
      editedAt: expect.any(String),
    });
    expect(next.leads).toEqual(snapshot.leads);
    expect(next.notes.map((n) => n.id)).toEqual(snapshot.notes.map((n) => n.id));
    const after = await row(note.id);
    expect(after?.edited_at).not.toBe("");
    expect({ ...after, body: before?.body, edited_at: before?.edited_at }).toEqual(before);
    const device2 = (await (await call("/api/crm", "sales1")).json()) as Snapshot;
    expect(device2.notes.find((n) => n.id === note.id)?.body).toBe("Javított\ntöbbsoros szöveg");
  });
  it("mindent látó szerző más felelős ügyfelénél is szerkeszthet", async () => {
    const { leadId } = await setup();
    const added = await post("admin1", {
      action: "add_note",
      leadId,
      body: "Admin saját megjegyzése",
    });
    const note = ((await added.json()) as Snapshot).notes.find(
      (note) => note.actorId === "admin1" && note.origin === "manual",
    )!;
    expect((await post("admin1", save(leadId, note))).status).toBe(200);
    expect((await post("sales1", save(leadId, note))).status).toBe(403);
  });
  it("admin és mindent látó vezető sem írhatja át más saját bejegyzését", async () => {
    const { leadId, note } = await setup();
    for (const user of ["admin1", "lead-mgr", "sales2"]) {
      expect((await post(user, save(leadId, note, "Tiltott", { actorId: user }))).status).toBe(403);
    }
    expect((await row(note.id))?.body).toBe(note.body);
  });
  it("megosztás után a régi szerző munkatere megmarad, más kolléga nem kapja meg", async () => {
    const { leadId, note } = await setup();
    expect(
      (
        await call(`/api/customer-sharing/${leadId}`, "admin1", {
          body: { ownerId: "sales2" },
          env: { CRM_BOSS_ID: "admin1" },
        })
      ).status,
    ).toBe(200);
    expect((await post("sales2", save(leadId, note))).status).toBe(403);
    expect((await row(note.id))?.body).toBe(note.body);
    expect((await post("sales1", save(leadId, note))).status).toBe(200);
  });
  it("a bejegyzésazonosító nem használható másik ügyfél nevében", async () => {
    const { note } = await setup();
    const other = (await (
      await post("sales1", { action: "create_lead", name: "Másik ügyfél" })
    ).json()) as Snapshot;
    const otherId = Math.max(...other.leads.map((lead) => lead.id));
    expect((await post("sales1", save(otherId, note))).status).toBe(404);
    expect((await post("sales1", save(note.leadId, { ...note, id: 99999 }))).status).toBe(404);
  });
  it("automatikus esemény, ajánlatküldési napló és generált következő lépés védett", async () => {
    const { leadId, snapshot } = await setup();
    const system = snapshot.notes.find((note) => note.origin === "system")!;
    expect((await post("sales1", save(leadId, system))).status).toBe(403);
    await env.DB.prepare(
      "INSERT INTO crm_lead_notes(lead_id,kind,body,actor_id,actor_name) VALUES(?,'note','E-mail-ajánlat elküldve.','sales1','Eladó Egy')",
    )
      .bind(leadId)
      .run();
    await post("sales1", {
      action: "add_note",
      leadId,
      nextFollowUpAt: "2030-01-01",
      origin: "manual",
    });
    const data = (await (await call("/api/crm", "sales1")).json()) as Snapshot;
    for (const note of data.notes.filter((note) => note.origin === "system")) {
      expect((await post("sales1", save(leadId, note, "Hamis", { origin: "manual" }))).status).toBe(
        403,
      );
    }
  });
  it("a lezáráskor kézzel beírt megjegyzés is szerkeszthető", async () => {
    const { leadId } = await setup();
    const result = await post("sales1", {
      action: "close_lead",
      leadId,
      reason: "other",
      note: "Saját lezárási megjegyzés",
    });
    expect(result.status).toBe(200);
    const note = ((await result.json()) as Snapshot).notes.find(
      (note) => note.body === "Saját lezárási megjegyzés",
    )!;
    expect(note.origin).toBe("manual");
    expect((await post("sales1", save(leadId, note))).status).toBe(200);
  });
  it("egy másik eszköz friss szövegét nem írja felül észrevétlenül", async () => {
    const { leadId, note } = await setup();
    expect((await post("sales1", save(leadId, note, "Másik eszköz javítása"))).status).toBe(200);
    expect((await post("sales1", save(leadId, note, "Elavult szerkesztés"))).status).toBe(409);
    expect((await row(note.id))?.body).toBe("Másik eszköz javítása");
  });
  it.each([
    ["üres", ""],
    ["szóközök", "   "],
    ["túl hosszú", "x".repeat(MAX_HISTORY_NOTE_LENGTH + 1)],
    ["null", null],
    ["szám", 42],
  ])("hibás szöveg visszautasítva: %s", async (_label, body) => {
    const { leadId, note } = await setup();
    expect((await post("sales1", { ...save(leadId, note), body })).status).toBe(400);
    expect((await row(note.id))?.body).toBe(note.body);
  });
  it("hiányzó verzió és érvénytelen azonosító nem módosít adatot", async () => {
    const { leadId, note } = await setup();
    expect(
      (await post("sales1", { action: "edit_note", leadId, noteId: note.id, body: "Új" })).status,
    ).toBe(400);
    expect((await post("sales1", { ...save(leadId, note), noteId: -1 })).status).toBe(400);
    expect((await post(null, save(leadId, note))).status).toBe(401);
  });
});
