import { env } from "cloudflare:workers";
import { createDb, tables } from "@crm/db";
import type { Partner, WorkItem } from "@crm/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { syncNotificationSources } from "../src/services/notification-center";
import { notificationCategory } from "../src/services/notification-query";
import { call, resetAll } from "./helpers";

beforeEach(async () => {
  await resetAll();
  for (const name of [
    "Energetikus",
    "Földmérő",
    "Értékbecslő",
    "Ingatlanszakértő",
    "Ingatlanközvetítő",
    "Ügyvéd",
    "Hitelügyintéző",
    "Kivitelező",
    "Egyéb",
  ])
    await env.DB.prepare("INSERT INTO crm_partner_categories(name) VALUES(?)").bind(name).run();
});
const send = (user: string, body: Record<string, unknown>) => call("/api/partners", user, { body });
const perform = (user: string, body: Record<string, unknown>) => call("/api/work", user, { body });
async function create(user = "sales1", extra = {}) {
  const r = await send(user, {
    action: "create",
    name: "Teszt Partner",
    company: "Szakmai Kft.",
    city: "Debrecen",
    area: "Hajdú-Bihar",
    categories: ["Energetikus", "Értékbecslő"],
    tags: ["telekmegosztás", "gyors"],
    ...extra,
  });
  expect(r.status).toBe(201);
  return ((await r.json()) as { id: number }).id;
}
async function detail(id: number, user = "sales1") {
  const r = await call(`/api/partners?id=${id}`, user);
  expect(r.status).toBe(200);
  return (await r.json()) as {
    partner: Partner;
    personal: { notes: string; revision: number };
    notes: {
      id: number;
      actorId: string;
      body: string;
      createdAt: string;
      editedAt: string;
      revision: number;
    }[];
  };
}
async function share(id: number, shared: boolean, user = "sales1") {
  const d = await detail(id, user);
  const r = await send(user, { action: "share", id, shared, revision: d.partner.revision });
  expect(r.status).toBe(200);
}
async function tasks(user = "sales1", partnerId?: number) {
  const r = await call(`/api/work${partnerId ? `?partnerId=${partnerId}` : ""}`, user);
  expect(r.status).toBe(200);
  return (await r.json()) as { tasks: WorkItem[]; events: WorkItem[] };
}
async function makeTask(id: number, user = "sales1", extra = {}) {
  const r = await perform(user, {
    action: "create",
    type: "task",
    partnerId: id,
    title: "Tanúsítvány",
    dueDate: "2020-01-01",
    ...extra,
  });
  expect(r.status).toBe(201);
  return ((await r.json()) as { id: number }).id;
}
describe("Partnerek önálló nyilvántartás és jogosultság", () => {
  it("feladat pontos idejének létrehozása, módosítása, törlése és saját hozzáférése", async () => {
    const id = await create();
    await share(id, true);
    const task = await makeTask(id, "sales1", { dueDate: "2026-11-21", dueTime: "14:37" });
    expect((await tasks()).tasks[0]).toMatchObject({
      id: task,
      dueDate: "2026-11-21",
      dueTime: "14:37",
      localStart: "2026-11-21T14:37",
      startAt: "2026-11-21T13:37:00.000Z",
    });
    expect((await tasks("sales2")).tasks).toEqual([]);
    expect(
      (
        await perform("sales2", {
          action: "update",
          type: "task",
          id: task,
          revision: 1,
          title: "Tiltott",
          dueDate: "2026-11-21",
          dueTime: "10:00",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await perform("sales1", {
          action: "update",
          type: "task",
          id: task,
          revision: 1,
          title: "Pontosítva",
          dueDate: "2026-11-22",
          dueTime: "09:05",
        })
      ).status,
    ).toBe(200);
    expect((await tasks()).tasks[0]).toMatchObject({
      dueTime: "09:05",
      startAt: "2026-11-22T08:05:00.000Z",
      revision: 2,
    });
    expect(
      (
        await perform("sales1", {
          action: "update",
          type: "task",
          id: task,
          revision: 2,
          title: "Egész nap",
          dueDate: "2026-11-22",
          dueTime: "",
        })
      ).status,
    ).toBe(200);
    expect((await tasks()).tasks[0]).toMatchObject({ dueTime: "", startAt: "", localStart: "" });
  });
  it("éjfél utáni budapesti időpont a megfelelő nap értesítése, nem tegnapi lejárt feladat", async () => {
    const id = await create();
    await makeTask(id, "sales1", { dueDate: "2020-01-01", dueTime: "00:05" });
    const response = await call("/api/notifications?category=overdue", "sales1");
    expect(response.status).toBe(200);
    const n = await env.DB.prepare(
      "SELECT event_at FROM crm_notifications WHERE source_type='work_task'",
    ).first<{ event_at: string }>();
    expect(n?.event_at).toBe("2019-12-31T23:05:00.000Z");
    expect(
      await createDb(env.DB)
        .select({ category: notificationCategory("2020-01-01") })
        .from(tables.crmNotifications),
    ).toEqual([{ category: "tasks" }]);
    expect(
      await createDb(env.DB)
        .select({ category: notificationCategory("2020-01-02") })
        .from(tables.crmNotifications),
    ).toEqual([{ category: "overdue" }]);
    expect(
      (
        await perform("sales1", {
          action: "create",
          type: "task",
          title: "Hibás",
          dueTime: "12:00",
        })
      ).status,
    ).toBe(400);
  });
  it("éjfélen átnyúló esemény, saját szerkesztés és verziózott privát értesítés", async () => {
    const id = await create();
    await share(id, true);
    const created = await perform("sales2", {
      action: "create",
      type: "event",
      partnerId: id,
      title: "Késői egyeztetés",
      localStart: "2026-11-20T23:30",
      duration: 120,
      eventType: "other",
    });
    expect(created.status).toBe(201);
    const event = (await created.json()) as { id: number };
    const range = await call(
      "/api/work?from=2026-11-20T23%3A00%3A00.000Z&to=2026-11-21T23%3A00%3A00.000Z",
      "sales2",
    );
    expect((await range.json()) as unknown).toMatchObject({ events: [{ id: event.id }] });
    expect(
      (
        await perform("sales1", {
          action: "status",
          type: "event",
          id: event.id,
          revision: 1,
          status: "completed",
        })
      ).status,
    ).toBe(404);
    const edit = {
      action: "update",
      type: "event",
      id: event.id,
      revision: 1,
      title: "Javított egyeztetés",
      localStart: "2026-11-21T18:00",
      duration: 90,
      eventType: "meeting",
    };
    expect((await perform("sales2", edit)).status).toBe(200);
    expect((await perform("sales2", edit)).status).toBe(409);
    for (let i = 0; i < 2; i++)
      await syncNotificationSources(env, { id: "sales2" }, new Date("2026-11-21T10:00:00Z"));
    const notices = await env.DB.prepare(
      "SELECT user_id,source_version,resolved_at FROM crm_notifications WHERE source_type='partner_event'",
    ).all();
    expect(notices.results).toEqual([{ user_id: "sales2", source_version: "2", resolved_at: "" }]);
    expect(
      (
        await perform("sales2", {
          action: "status",
          type: "event",
          id: event.id,
          revision: 2,
          status: "cancelled",
        })
      ).status,
    ).toBe(200);
    await syncNotificationSources(env, { id: "sales2" }, new Date("2026-11-21T10:01:00Z"));
    expect(
      (
        await env.DB.prepare(
          "SELECT resolved_at FROM crm_notifications WHERE source_type='partner_event'",
        ).first<{ resolved_at: string }>()
      )?.resolved_at,
    ).not.toBe("");
  });
  it("új partner privát; még admin sem látja más privát partnerét", async () => {
    const id = await create();
    expect((await detail(id)).partner.shared).toBe(false);
    for (const user of ["sales2", "admin1", "lead-mgr"]) {
      expect((await call(`/api/partners?id=${id}`, user)).status).toBe(404);
      expect((await (await call("/api/partners", user)).json()) as unknown).toMatchObject({
        partners: [],
      });
    }
    expect(
      (await env.DB.prepare("SELECT count(*) n FROM crm_leads").first<{ n: number }>())?.n,
    ).toBe(0);
  });
  it("csak a rögzítő szerkeszt és oszt meg; a megosztás visszavonható", async () => {
    const id = await create();
    await share(id, true);
    const d = await detail(id, "sales2");
    for (const user of ["sales2", "admin1"]) {
      expect(
        (await send(user, { ...d.partner, action: "update", id, name: "Tiltott" })).status,
      ).toBe(403);
      expect(
        (await send(user, { action: "share", id, shared: false, revision: d.partner.revision }))
          .status,
      ).toBe(403);
    }
    expect(
      (await send("sales1", { ...d.partner, action: "update", id, name: "Javított név" })).status,
    ).toBe(200);
    expect((await detail(id)).partner.name).toBe("Javított név");
    expect(
      (await send("sales1", { ...d.partner, action: "update", id, name: "Elavult" })).status,
    ).toBe(409);
    await share(id, false);
    expect((await call(`/api/partners?id=${id}`, "sales2")).status).toBe(404);
  });
  it("ékezetfüggetlen többkulcsszavas keresés, több kategória és címke, saját/megosztott szűrők", async () => {
    const id = await create();
    const other = await create("sales2", {
      name: "Másik partner",
      city: "Hajdúszoboszló",
      company: "Más Kft.",
      categories: ["Földmérő"],
      tags: ["felmérés"],
    });
    await share(other, true, "sales2");
    for (const q of ["energetikus debrecen", "ertekbecslo telekmegosztas", "gyors szakmai"]) {
      const r = await call(`/api/partners?q=${encodeURIComponent(q)}`, "sales1");
      expect((await r.json()) as unknown).toMatchObject({ partners: [{ id }] });
    }
    expect(
      (await (await call("/api/partners?scope=mine", "sales1")).json()) as unknown,
    ).toMatchObject({ partners: [{ id }] });
    expect(
      (await (await call("/api/partners?scope=shared", "sales1")).json()) as unknown,
    ).toMatchObject({ partners: [{ id: other }] });
    expect((await send("sales1", { action: "category", name: "Statikus" })).status).toBe(200);
    await create("sales1", {
      name: "Statikus Péter",
      categories: ["Statikus"],
      tags: ["tervezés"],
    });
    expect((await call("/api/partners?scope=invalid", "sales1")).status).toBe(400);
  });
  it("két kolléga személyes megjegyzése és története teljesen elkülönül", async () => {
    const id = await create();
    await share(id, true);
    for (const user of ["sales1", "sales2"]) {
      expect(
        (
          await send(user, {
            action: "personal",
            id,
            notes: `Titok ${user}`,
            revision: 0,
            userId: "admin1",
          })
        ).status,
      ).toBe(200);
      expect(
        (await send(user, { action: "add_note", id, body: `Történet ${user}`, userId: "admin1" }))
          .status,
      ).toBe(200);
    }
    const a = await detail(id),
      b = await detail(id, "sales2"),
      admin = await detail(id, "admin1");
    expect(a.personal.notes).toBe("Titok sales1");
    expect(b.personal.notes).toBe("Titok sales2");
    expect(admin.personal.notes).toBe("");
    expect(a.notes).toHaveLength(1);
    expect(b.notes).toHaveLength(1);
    expect(admin.notes).toHaveLength(0);
    expect(JSON.stringify(a)).not.toContain("Titok sales2");
    expect(JSON.stringify(b)).not.toContain("Történet sales1");
    const n = a.notes[0]!;
    expect(
      (
        await send("sales2", {
          action: "edit_note",
          id,
          noteId: n.id,
          body: "Hamis",
          revision: n.revision,
          expectedBody: n.body,
          expectedEditedAt: n.editedAt,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await send("sales1", {
          action: "edit_note",
          id,
          noteId: n.id,
          body: "Javítva",
          revision: n.revision,
          expectedBody: n.body,
          expectedEditedAt: n.editedAt,
        })
      ).status,
    ).toBe(200);
    expect((await detail(id)).notes[0]).toMatchObject({
      body: "Javítva",
      createdAt: n.createdAt,
      editedAt: expect.any(String),
    });
    expect(
      (await send("sales1", { action: "personal", id, notes: "Elavult", revision: 0 })).status,
    ).toBe(409);
  });
  it("azonos partneren végzett saját feladatok nem szivárognak más kollégának vagy adminnak", async () => {
    const id = await create();
    await share(id, true);
    const a = await makeTask(id),
      b = await makeTask(id, "sales2", { title: "Másik feladata" });
    expect((await tasks("sales1")).tasks.map((t) => t.id)).toEqual([a]);
    expect((await tasks("sales2")).tasks.map((t) => t.id)).toEqual([b]);
    expect((await tasks("admin1")).tasks).toEqual([]);
    expect(
      (
        await perform("sales2", {
          action: "status",
          type: "task",
          id: a,
          revision: 1,
          status: "completed",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await perform("admin1", {
          action: "update",
          type: "task",
          id: a,
          revision: 1,
          title: "Hamis",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await perform("sales1", {
          action: "update",
          type: "task",
          id: a,
          revision: 1,
          title: "Javított feladat",
          notes: "Saját",
          dueDate: "2020-02-02",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await perform("sales1", {
          action: "status",
          type: "task",
          id: a,
          revision: 2,
          status: "completed",
        })
      ).status,
    ).toBe(200);
    expect((await tasks()).tasks[0]).toMatchObject({
      title: "Javított feladat",
      status: "completed",
    });
    expect(
      (await env.DB.prepare("SELECT count(*) n FROM crm_tasks").first<{ n: number }>())?.n,
    ).toBe(2);
  });
  it("partneresemény a meglévő eseménytáblában, Budapest idővel és privát hozzáféréssel", async () => {
    const id = await create();
    await share(id, true);
    const r = await perform("sales2", {
      action: "create",
      type: "event",
      partnerId: id,
      title: "Telefon",
      localStart: "2026-11-21T18:00",
      duration: 60,
      eventType: "phone",
      notes: "Saját egyeztetés",
      location: "Iroda",
    });
    expect(r.status).toBe(201);
    const list = await tasks("sales2");
    expect(list.events).toHaveLength(1);
    expect(list.events[0]).toMatchObject({
      startAt: "2026-11-21T17:00:00.000Z",
      localStart: "2026-11-21T18:00",
      eventType: "phone",
    });
    expect((await tasks()).events).toEqual([]);
    expect((await tasks("admin1")).events).toEqual([]);
    expect(
      (await env.DB.prepare("SELECT count(*) n FROM crm_appointments").first<{ n: number }>())?.n,
    ).toBe(1);
  });
  it("visszavont megosztás után saját munkatér és az értesítési előzmény sem érhető el másnak", async () => {
    const id = await create();
    await share(id, true);
    await makeTask(id, "sales2");
    const inbox = await call("/api/notifications", "sales2");
    expect((await inbox.json()) as unknown).toMatchObject({ attentionCount: 1 });
    await share(id, false);
    expect((await tasks("sales2")).tasks).toEqual([]);
    expect((await call(`/api/work?partnerId=${id}`, "sales2")).status).toBe(404);
    expect(
      (await send("sales2", { action: "personal", id, notes: "Már nem", revision: 0 })).status,
    ).toBe(404);
    const hidden = await call("/api/notifications", "sales2");
    expect((await hidden.json()) as unknown).toMatchObject({
      attentionCount: 0,
      notifications: [],
      pending: [],
      unreadCount: 0,
    });
    await share(id, true);
    expect((await tasks("sales2")).tasks).toHaveLength(1);
    expect((await (await call("/api/notifications", "sales2")).json()) as unknown).toMatchObject({
      attentionCount: 1,
    });
  });
  it("feladatértesítés idempotens és teljesítéskor rendeződik", async () => {
    const id = await create();
    const task = await makeTask(id);
    for (let i = 0; i < 2; i++)
      expect((await (await call("/api/notifications", "sales1")).json()) as unknown).toMatchObject({
        attentionCount: 1,
      });
    expect(
      (
        await env.DB.prepare(
          "SELECT count(*) n FROM crm_notifications WHERE source_type='work_task'",
        ).first<{ n: number }>()
      )?.n,
    ).toBe(1);
    expect(
      (
        await perform("sales1", {
          action: "status",
          type: "task",
          id: task,
          revision: 1,
          status: "completed",
        })
      ).status,
    ).toBe(200);
    expect((await (await call("/api/notifications", "sales1")).json()) as unknown).toMatchObject({
      attentionCount: 0,
    });
    expect((await (await call("/api/notifications", "admin1")).json()) as unknown).toMatchObject({
      attentionCount: 0,
    });
  });
  it("hibás adatok és jogosulatlan eredet nem módosítják az adatokat", async () => {
    expect((await send("sales1", { action: "create", name: "" })).status).toBe(400);
    expect(
      (await send("sales1", { action: "create", name: "Hibás", categories: ["Nem létező"] }))
        .status,
    ).toBe(400);
    expect((await call("/api/partners", null)).status).toBe(401);
    for (const path of ["/api/partners", "/api/work"]) {
      for (const body of [null, [], "not an object"])
        expect((await call(path, "sales1", { body })).status).toBe(400);
    }
    expect(
      (await perform("sales1", { action: "create", type: "task", partnerId: -1, title: "Invalid" }))
        .status,
    ).toBe(400);
    expect(
      (
        await perform("sales1", {
          action: "create",
          type: "task",
          title: "Invalid",
          dueDate: "2026-02-30",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/api/partners", "sales1", {
          body: { action: "create", name: "Idegen" },
          headers: { Origin: "https://evil.example" },
        })
      ).status,
    ).toBe(403);
  });
});
