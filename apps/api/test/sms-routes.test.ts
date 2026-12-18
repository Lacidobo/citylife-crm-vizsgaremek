import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { runScheduled } from "../src/scheduled";
import type { Bindings } from "../src/types";
import { call, post, resetAll } from "./helpers";

beforeEach(resetAll);

const flags = JSON.stringify({ viewing_sms_reminders: { enabled: true, userIds: ["sales1"] } });
const on = { CRM_FEATURE_FLAGS: flags };
const REQ = "11111111-2222-3333-4444-555555555555";

async function newLead(user = "sales1") {
  const snapshot = (await (
    await post(user, { action: "create_lead", name: "Kiss Árpád", phone: "+36301112222" })
  ).json()) as { leads: { id: number }[] };
  return snapshot.leads[0]?.id as number;
}
const future = () => {
  const d = new Date(Date.now() + 3 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T14:00`;
};
const sms = (user: string, body: Record<string, unknown>, e: Record<string, unknown> = on) =>
  call("/api/viewing-sms", user, { body, env: e });

describe("/api/viewing-sms", () => {
  it("funkciókapcsoló nélkül 403, capabilities és lista bekapcsolva", async () => {
    const leadId = await newLead();
    expect((await call(`/api/viewing-sms?leadId=${leadId}`, "sales1")).status).toBe(403);
    expect((await call("/api/viewing-sms?capabilities=1", "sales2", { env: on })).status).toBe(403);
    expect(
      await (await call("/api/viewing-sms?capabilities=1", "sales1", { env: on })).json(),
    ).toEqual({ enabled: true });
    const list = (await (
      await call(`/api/viewing-sms?leadId=${leadId}`, "sales1", { env: on })
    ).json()) as { viewings: unknown[]; lead: { name: string } };
    expect(list).toMatchObject({ viewings: [], lead: { name: "Kiss Árpád" } });
  });
  it("rögzítés → megerősítő SMS → ICS letöltés; hibák magyar üzenettel", async () => {
    const leadId = await newLead();
    const created = await sms("sales1", {
      action: "create",
      leadId,
      property: "Lakás Józsán",
      localStart: future(),
      location: "Piac u. 1",
      requestId: REQ,
    });
    expect(created.status).toBe(200);
    const body = (await created.json()) as {
      viewing: { id: number; revision: number };
      sms: { phone: string; text: string };
    };
    expect(body.sms.phone).toBe("+36301112222");
    expect(body.sms.text).toContain("Visszaigazolom az egyeztetett ingatlanmegtekintést");
    const ics = await call(
      `/api/viewing-sms?leadId=${leadId}&format=ics&viewingId=${body.viewing.id}`,
      "sales1",
      { env: on },
    );
    expect(ics.headers.get("Content-Type")).toContain("text/calendar");
    expect(await ics.text()).toContain("BEGIN:VEVENT");
    expect(
      (
        await call(`/api/viewing-sms?leadId=${leadId}&format=ics&viewingId=999`, "sales1", {
          env: on,
        })
      ).status,
    ).toBe(404);
    const bad = await sms("sales1", {
      action: "create",
      leadId,
      property: "X",
      localStart: "2020-01-01T10:00",
      location: "Y",
      requestId: "22222222-2222-3333-4444-555555555555",
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe(
      "A megtekintés kezdete legyen a jövőben.",
    );
    const other = await sms("sales1", {
      action: "prepare",
      kind: "confirmation",
      viewingId: body.viewing.id,
      revision: 99,
    });
    expect(other.status).toBe(409);
  });
  it("naptár-időablak: a saját megtekintések egy időszakra, inline ICS; hibás időszak 400", async () => {
    const leadId = await newLead();
    const start = future();
    const created = (await (
      await sms("sales1", {
        action: "create",
        leadId,
        property: "Lakás Józsán",
        localStart: start,
        location: "Piac u. 1",
        requestId: REQ,
      })
    ).json()) as { viewing: { id: number } };
    const from = new Date(Date.now()).toISOString();
    const to = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const range = (await (
      await call(`/api/viewing-sms?from=${from}&to=${to}`, "sales1", { env: on })
    ).json()) as { viewings: { id: number; local_start: string; events: unknown[] }[] };
    expect(range.viewings.map((v) => v.id)).toEqual([created.viewing.id]);
    expect(range.viewings[0]?.local_start).toBe(start);
    expect(range.viewings[0]?.events.length).toBeGreaterThan(0);
    const empty = (await (
      await call(
        `/api/viewing-sms?from=${to}&to=${new Date(Date.now() + 40 * 86_400_000).toISOString()}`,
        "sales1",
        { env: on },
      )
    ).json()) as { viewings: unknown[] };
    expect(empty.viewings).toEqual([]);
    expect(
      (await call(`/api/viewing-sms?from=${to}&to=${from}`, "sales1", { env: on })).status,
    ).toBe(400);
    expect(
      (
        await call(
          `/api/viewing-sms?from=${from}&to=${new Date(Date.now() + 90 * 86_400_000).toISOString()}`,
          "sales1",
          { env: on },
        )
      ).status,
    ).toBe(400);
    const inline = await call(
      `/api/viewing-sms?leadId=${leadId}&format=ics&viewingId=${created.viewing.id}&inline=1`,
      "sales1",
      { env: on },
    );
    expect(inline.headers.get("Content-Disposition")).toMatch(/^inline;/);
  });
  it("kérés-ellenőrzések: tartalomtípus, JSON, túl nagy törzs", async () => {
    const wrongType = await call("/api/viewing-sms", "sales1", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      env: on,
    });
    expect(wrongType.status).toBe(403);
    const broken = await call("/api/viewing-sms", "sales1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      env: on,
    });
    expect(broken.status).toBe(400);
    const huge = await call("/api/viewing-sms", "sales1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: undefined,
      env: on,
    });
    expect(huge.status).toBe(400);
    const big = await sms("sales1", { action: "create", property: "x".repeat(13_000) });
    expect(big.status).toBe(413);
  });
});

describe("/api/customer-calendar, /api/calendar-templates, /api/namedays", () => {
  const form = (user: string, fields: Record<string, string>, e: Record<string, unknown> = {}) =>
    app().request(
      "http://localhost/api/customer-calendar",
      {
        method: "POST",
        headers: {
          Cookie: `__crm_synthetic_user=${user}`,
          Origin: "http://localhost",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(fields).toString(),
      },
      { ...env, ...e },
    );
  const app = () =>
    (
      globalThis as unknown as {
        __app: { request: (u: string, i: RequestInit, e: unknown) => Promise<Response> };
      }
    ).__app;

  it("ügyfél-naptár: alapértelmezések, ICS-export, beállítások megjegyzése, hibák", async () => {
    const { app: realApp } = await import("../src/index");
    (globalThis as unknown as { __app: unknown }).__app = realApp;
    const leadId = await newLead();
    const info = (await (
      await call(`/api/customer-calendar?leadId=${leadId}`, "sales1")
    ).json()) as { lead: { name: string }; templates: unknown[]; localStart: string };
    expect(info.lead.name).toBe("Kiss Árpád");
    expect(info.templates.length).toBeGreaterThanOrEqual(11);
    expect(info.localStart).toMatch(/T09:00$/);
    expect((await call(`/api/customer-calendar?leadId=${leadId + 50}`, "sales1")).status).toBe(404);
    expect(await (await call("/api/customer-calendar?capabilities=1", "sales1")).json()).toEqual({
      enabled: true,
    });

    const res = await form("sales1", {
      leadId: String(leadId),
      title: "Visszahívás",
      eventId: "123e4567-e89b-42d3-a456-426614174000",
      localStart: future(),
      durationMinutes: "45",
      reminders: "[60,15]",
      templateIds: '["builtin-callback"]',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="citylife-esemeny.ics"',
    );
    const ics = await res.text();
    expect(ics).toContain("SUMMARY:Visszahívás");
    expect(ics).toContain("DURATION:PT45M");
    expect(ics).toContain("TRIGGER:-PT60M");
    const saved = (await (await call("/api/calendar-templates", "sales1")).json()) as {
      preferences: { durationMinutes: number; reminders: number[] };
      templates: { id: string; uses: number }[];
    };
    expect(saved.preferences).toEqual({ durationMinutes: 45, reminders: [60, 15] });
    expect(saved.templates[0]).toMatchObject({ id: "builtin-callback", uses: 1 }); // a használt sablon előre kerül
    expect(
      (
        await form("sales1", {
          leadId: String(leadId),
          title: "",
          eventId: "x",
          localStart: future(),
        })
      ).status,
    ).toBe(400);
    expect((await form("sales1", { title: "x", reminders: "[nem json" })).status).toBe(400);
    const wrongType = await call("/api/customer-calendar", "sales1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    expect(wrongType.status).toBe(403);
  });
  it("ügyfél-naptár: Google- és Apple-hivatkozás fájl helyett", async () => {
    const { app: realApp } = await import("../src/index");
    (globalThis as unknown as { __app: unknown }).__app = realApp;
    const leadId = await newLead();
    const fields = {
      leadId: String(leadId),
      title: "Visszahívás",
      eventId: "123e4567-e89b-42d3-a456-426614174000",
      localStart: future(),
      durationMinutes: "45",
      reminders: "[60,15]",
    };
    const google = (await (await form("sales1", { ...fields, target: "google" })).json()) as {
      url: string;
    };
    const url = new URL(google.url);
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("text")).toBe("Visszahívás");
    expect(url.searchParams.get("details")).toContain("Kiss Árpád");
    expect(url.searchParams.get("dates")).toMatch(/^\d{8}T\d{6}Z\/\d{8}T\d{6}Z$/);
    const apple = (await (await form("sales1", { ...fields, target: "apple" })).json()) as {
      url: string;
    };
    expect(apple.url).toMatch(/^\/api\/customer-calendar\/event\.ics\?/);
    const ics = await call(apple.url, "sales1");
    expect(ics.status).toBe(200);
    expect(ics.headers.get("Content-Disposition")).toBe('inline; filename="citylife-esemeny.ics"');
    const text = await ics.text();
    expect(text).toContain("SUMMARY:Visszahívás");
    expect(text).toContain("TRIGGER:-PT15M");
    // A hivatkozás csak a saját (látható) ügyfélhez ad eseményt, és ugyanúgy ellenőriz.
    expect((await call(apple.url, "sales2")).status).toBe(404);
    expect(
      (await call("/api/customer-calendar/event.ics?title=x&localStart=2020-01-01T10:00", "sales1"))
        .status,
    ).toBe(400);
  });
  it("sablonok: mentés, hibák, törlés", async () => {
    const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1";
    const save = await call("/api/calendar-templates", "sales1", {
      body: { action: "save", id, name: "Saját", suffix: "Szöveg", durationMinutes: 60 },
    });
    expect(
      ((await save.json()) as { templates: { id: string }[] }).templates.some((t) => t.id === id),
    ).toBe(true);
    expect(
      (
        await call("/api/calendar-templates", "sales1", {
          body: { action: "save", name: "", suffix: "x" },
        })
      ).status,
    ).toBe(400);
    expect(
      (await call("/api/calendar-templates", "sales1", { body: { action: "delete", id: "nincs" } }))
        .status,
    ).toBe(404);
    const del = await call("/api/calendar-templates", "sales1", { body: { action: "delete", id } });
    expect(
      ((await del.json()) as { templates: { id: string }[] }).templates.some((t) => t.id === id),
    ).toBe(false);
    expect((await call("/api/calendar-templates", "sales2")).status).toBe(200); // minden felhasználó a sajátját látja
  });
  it("névnapok: lista, összegzés, beállítás és elküldés", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(
      new Date(),
    );
    await env.DB.prepare(
      "INSERT INTO crm_leads (id, name, phone, status, owner_id, owner_name, created_by_id, created_by_name) VALUES (30,'Teszt Elek','+36301112222','open','sales1','E','sales1','E')",
    ).run();
    const monthDay = today.slice(5);
    await call("/api/namedays", "sales1", {
      body: { leadId: 30, action: "preferences", enabled: true, firstName: "Elek", monthDay },
    });
    const summary = (await (await call("/api/namedays?summary=1", "sales1")).json()) as {
      day: string;
      pending: number;
    };
    expect(summary).toEqual({ day: today, pending: 1 });
    const settings = (await (await call("/api/namedays?settings=1", "sales1")).json()) as {
      entries: { id: number; text: string }[];
      customers: unknown[];
    };
    expect(settings.entries[0]?.text).toContain("Kedves Elek!");
    expect(settings.customers).toHaveLength(1);
    const sent = await call("/api/namedays", "sales1", {
      body: { leadId: 30, action: "sent", day: today },
    });
    expect(((await sent.json()) as { pending: number }).pending).toBe(0);
    expect(
      (await call("/api/namedays", "sales2", { body: { leadId: 30, action: "sent", day: today } }))
        .status,
    ).toBe(404); // nem a saját ügyfele
    expect((await call("/api/namedays", "sales1", { body: ["tömb"] })).status).toBe(400);
  });
});

describe("értesítések szűrése és ütemezett feladatok", () => {
  it("az SMS-emlékeztető csak a funkcióhoz hozzáférőnek jelenik meg", async () => {
    await env.DB.prepare(
      "INSERT INTO crm_notifications (user_id, kind, title, body) VALUES ('sales1','viewing_sms_reminder','Emlékeztető',''), ('sales1','note','Jegyzet','')",
    ).run();
    const withFeature = (await (
      await call("/api/notifications", "sales1", { env: on })
    ).json()) as { notifications: unknown[]; unreadCount: number };
    expect([withFeature.notifications.length, withFeature.unreadCount]).toEqual([2, 2]);
    const without = (await (await call("/api/notifications", "sales1")).json()) as {
      notifications: { kind: string }[];
      unreadCount: number;
    };
    expect(without.notifications.map((n) => n.kind)).toEqual(["note"]);
    expect(without.unreadCount).toBe(1);
  });
  it("percenkénti cron: az esedékes megtekintésnél emlékeztető-értesítés keletkezik", async () => {
    const lead = await newLead();
    const start = Date.now() + 90 * 60_000; // 90 perc múlva: a 2 órás emlékeztető már esedékes
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO crm_appointments (id, title, property, start_at, status, assignee, location) VALUES (900,'Ingatlanmegtekintés','Lakás',?, 'pending','Eladó Egy','Iroda')",
      ).bind(new Date(start).toISOString()),
      env.DB.prepare(
        "INSERT INTO crm_viewing_sms_appointments (appointment_id, lead_id, responsible_id, recipient_phone, revision, remind_at, creation_id, creation_fingerprint, created_by_id, updated_at) VALUES (900,?, 'sales1','+36301112222',1,?, 'c','f','sales1','x')",
      ).bind(lead, new Date(start - 7_200_000).toISOString()),
    ]);
    const waits: Promise<unknown>[] = [];
    const e = { ...env, ...on } as unknown as Bindings;
    await runScheduled({ cron: "* * * * *" }, e, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    const rows = (
      await env.DB.prepare(
        "SELECT kind, title FROM crm_notifications WHERE user_id = 'sales1' AND kind = 'viewing_sms_reminder'",
      ).all<{ title: string }>()
    ).results;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.title).toBe("Hamarosan ingatlanmegtekintésed lesz");
    await runScheduled({ cron: "* * * * *" }, e, { waitUntil: (p) => waits.push(p) }); // idempotens
    await Promise.all(waits);
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM crm_notifications WHERE kind = 'viewing_sms_reminder'",
        ).first<{ n: number }>()
      )?.n,
    ).toBe(1);
  });
  it("reggeli lista: csak kapcsolóval és budapesti 8 órakor", async () => {
    const waits: Promise<unknown>[] = [];
    const run = async (e: Record<string, unknown>, iso: string) => {
      await runScheduled(
        { cron: "0 6,7 * * *", scheduledTime: Date.parse(iso) },
        { ...env, ...e } as unknown as Bindings,
        { waitUntil: (p) => waits.push(p) },
      );
      await Promise.all(waits);
      return (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM crm_notifications WHERE kind = 'daily'",
        ).first<{ n: number }>()
      )?.n;
    };
    expect(await run({ CRM_MORNING_DIGEST: "false" }, "2026-11-02T07:00:00Z")).toBe(0); // kikapcsolva
    expect(await run({ CRM_MORNING_DIGEST: "true" }, "2026-11-02T06:00:00Z")).toBe(0); // télen 6:00 UTC = 7:00 budapesti
    expect(await run({ CRM_MORNING_DIGEST: "true" }, "2026-11-02T07:00:00Z")).toBe(4); // 8:00 budapesti: 4 aktív felhasználó
    expect(await run({ CRM_MORNING_DIGEST: "true" }, "2026-11-02T07:00:00Z")).toBe(4); // ugyanaz a nap: a napi kulcs miatt nem duplázódik
    expect(await run({ CRM_MORNING_DIGEST: "true" }, "2026-07-01T06:00:00Z")).toBe(8); // nyáron 6:00 UTC = 8:00 budapesti, másik nap: új lista
  });
});
