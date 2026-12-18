import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import * as service from "../src/services/audit";
import { resetAll } from "./helpers";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacyEvents from "./legacy/audit-events.mjs";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacyLogins from "./legacy/audit-logins.mjs";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacyUsage from "./legacy/audit-usage.mjs";

const CONFIG = JSON.stringify({
  enabled: true,
  usage: true,
  logins: true,
  actions: true,
  idleSeconds: 180,
});
const E = (config = CONFIG) => ({ DB: env.DB, CRM_AUDIT_CONFIG: config });
const T0 = Date.parse("2026-11-02T08:00:00Z");
const TAB = "11111111-2222-3333-4444-555555555555";
const TAB2 = "22222222-2222-3333-4444-555555555555";
const DEVICE = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const alice = { id: "sales1", name: "Eladó Egy", email: "egy@example.test" };
const bob = { id: "sales2", name: "Eladó Kettő", email: "ketto@example.test" };

const UUID = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi;
const mask = (value: unknown): unknown => {
  if (typeof value === "string") return value.replace(UUID, "<UUID>");
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, v === undefined ? "__undefined__" : mask(v)]),
    );
  return value;
};

type Step = [string, () => Promise<unknown>];
async function transcript(
  steps: (impl: "legacy" | "next") => Step[],
  tableSql: Record<string, string>,
) {
  const out: Record<"legacy" | "next", unknown[]> = { legacy: [], next: [] };
  const tables: Record<"legacy" | "next", Record<string, unknown>> = { legacy: {}, next: {} };
  for (const impl of ["legacy", "next"] as const) {
    await resetAll();
    for (const [label, run] of steps(impl)) {
      try {
        out[impl].push([label, "ok", mask(await run())]);
      } catch (error) {
        const e = error as { status?: number; message: string };
        out[impl].push([label, "error", e.status, e.message]);
      }
    }
    for (const [name, sql] of Object.entries(tableSql))
      tables[impl][name] = mask((await env.DB.prepare(sql).all()).results);
  }
  return { out, tables };
}

const req = (cookie?: string, agent = "Mozilla/5.0 (iPhone; CPU)") =>
  new Request("http://localhost/api/crm-audit/usage", {
    method: "POST",
    headers: { ...(cookie ? { Cookie: `crm_usage_session=${cookie}` } : {}), "User-Agent": agent },
  });
const hb = (sequence: number, over: Record<string, unknown> = {}) => ({
  tabId: TAB,
  sequence,
  visible: true,
  focused: true,
  interacted: true,
  interactionAgeMs: 1000,
  segments: [{ startAgeMs: 14_000, endAgeMs: 1000 }],
  ...over,
});

beforeEach(resetAll);

describe("audit: használat és belépések, régi vs. új", () => {
  it("munkamenet, szívverések, riportok, kijelentkezés", async () => {
    const make = (impl: "legacy" | "next"): Step[] => {
      const u = impl === "legacy" ? legacyUsage : service;
      const l = impl === "legacy" ? legacyLogins : service;
      let sid = "";
      const at = (sec: number) => T0 + sec * 1000;
      return [
        ["hello: hibás terhelés", () => u.hello(E(), req(), alice, { deviceId: "x" }, at(0))],
        [
          "hello: új munkamenet",
          async () => {
            const r = await u.hello(E(), req(), alice, { deviceId: DEVICE, tabId: TAB }, at(0));
            sid = r.session.id;
            await l.recordLogin(E(), alice, r.session);
            return r;
          },
        ],
        [
          "hello: ugyanaz a munkamenet, második lap",
          () => u.hello(E(), req(sid), alice, { deviceId: DEVICE, tabId: TAB2 }, at(1)),
        ],
        [
          "hello: más felhasználó sütijével",
          () => u.hello(E(), req(sid), bob, { deviceId: DEVICE, tabId: TAB }, at(2)),
        ],
        ["szívverés: munkamenet nélkül", () => u.heartbeat(E(), req(), alice, hb(1), at(15))],
        ["szívverés: hibás", () => u.heartbeat(E(), req(sid), alice, hb(0), at(15))],
        [
          "szívverés: ismeretlen lap",
          () =>
            u.heartbeat(
              E(),
              req(sid),
              alice,
              hb(1, { tabId: "99999999-2222-3333-4444-555555555555" }),
              at(15),
            ),
        ],
        ["szívverés 1", () => u.heartbeat(E(), req(sid), alice, hb(1), at(15))],
        ["szívverés: ismétlés", () => u.heartbeat(E(), req(sid), alice, hb(1), at(30))],
        ["szívverés: túl sűrű", () => u.heartbeat(E(), req(sid), alice, hb(2), at(15) + 500)],
        ["szívverés 2", () => u.heartbeat(E(), req(sid), alice, hb(2), at(30))],
        [
          "szívverés 3: háttérben",
          () => u.heartbeat(E(), req(sid), alice, hb(3, { visible: false }), at(45)),
        ],
        [
          "szívverés 4: nincs interakció",
          () =>
            u.heartbeat(
              E(),
              req(sid),
              alice,
              hb(4, { interacted: false, interactionAgeMs: undefined }),
              at(60),
            ),
        ],
        [
          "szívverés 5: hosszú szünet után",
          () => u.heartbeat(E(), req(sid), alice, hb(5), at(400)),
        ],
        [
          "szívverés 6",
          () =>
            u.heartbeat(
              E(),
              req(sid),
              alice,
              hb(6, {
                segments: [
                  { startAgeMs: 20_000, endAgeMs: 5000 },
                  { startAgeMs: 4000, endAgeMs: 0 },
                ],
              }),
              at(415),
            ),
        ],
        [
          "szívverés: használat kikapcsolva",
          () =>
            u.heartbeat(
              E(JSON.stringify({ enabled: true, usage: false })),
              req(sid),
              alice,
              hb(7),
              at(430),
            ),
        ],
        [
          "tevékenység-riport (nap)",
          () =>
            u.activityReport(E(), {
              from: "2026-11-02",
              to: "2026-11-03",
              userId: "",
              mode: "day",
            }),
        ],
        [
          "tevékenység-riport (hét, felhasználóra)",
          () =>
            u.activityReport(E(), {
              from: "2026-11-01",
              to: "2026-11-30",
              userId: "sales1",
              mode: "week",
            }),
        ],
        [
          "tevékenység-riport (hónap, ismeretlen mód)",
          () =>
            u.activityReport(E(), { from: "2026-11-01", to: "2026-11-30", userId: "", mode: "x" }),
        ],
        [
          "tevékenység-riport: hibás tartomány",
          () => u.activityReport(E(), { from: "2026-01-01", to: "2026-12-31" }),
        ],
        ["belépési riport", () => l.loginReport(E(), { from: "2026-11-02", to: "2026-11-02" })],
        [
          "belépési riport: felhasználóra és lapozóval",
          () =>
            l.loginReport(E(), {
              from: "2026-11-02",
              to: "2026-11-02",
              userId: "sales1",
              cursor: `${at(0) + 1}:ffffffff-ffff-ffff-ffff-ffffffffffff`,
            }),
        ],
        [
          "belépési riport: hibás lapozó",
          () => l.loginReport(E(), { from: "2026-11-02", to: "2026-11-02", cursor: "x" }),
        ],
        [
          "kijelentkezés",
          async () => {
            const s = await u.endSession(E(), req(sid), alice, at(500));
            await l.recordLogout(E(), alice, s, at(500));
            return s;
          },
        ],
        ["kijelentkezés újra", () => u.endSession(E(), req(sid), alice, at(501))],
        ["szívverés kijelentkezés után", () => u.heartbeat(E(), req(sid), alice, hb(8), at(520))],
        [
          "belépési riport kijelentkezés után",
          () => l.loginReport(E(), { from: "2026-11-02", to: "2026-11-02" }),
        ],
        [
          "identitásváltás: új munkamenet, másik e-mail",
          async () => {
            const first = await u.hello(
              E(),
              req(),
              alice,
              { deviceId: DEVICE, tabId: TAB },
              at(600),
            );
            await l.recordLogin(E(), alice, first.session);
            const other = { ...alice, email: "masik@example.test" };
            const second = await u.hello(
              E(),
              req(first.session.id),
              other,
              { deviceId: DEVICE, tabId: TAB },
              at(601),
            );
            return {
              created: second.created,
              sameSession: second.session.id === first.session.id,
              changed: await l.identityChanged(E(), other, first.session),
            };
          },
        ],
      ];
    };
    const { out, tables } = await transcript(make, {
      sessions:
        "SELECT user_id,user_name,device_id,device_type,opened_at_ms,last_seen_ms,last_activity_ms,ended_at_ms FROM crm_usage_sessions ORDER BY opened_at_ms,user_id",
      tabs: "SELECT tab_id,sequence,last_heartbeat_ms,last_interaction_ms FROM crm_usage_tabs ORDER BY last_heartbeat_ms,sequence,last_interaction_ms",
      days: "SELECT day_key,first_seen_ms,last_seen_ms,first_activity_ms,last_activity_ms FROM crm_usage_session_days ORDER BY day_key,first_seen_ms,last_seen_ms",
      buckets: "SELECT * FROM crm_usage_buckets ORDER BY user_id,bucket_ms",
      logins:
        "SELECT user_id,user_name,login_email,device_type,started_at_ms,started_day,explicit_logout_ms FROM crm_audit_logins ORDER BY started_at_ms",
    });
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
    const kinds = out.next.map((s) => (s as string[])[1]);
    expect(kinds.filter((k) => k === "ok").length).toBeGreaterThan(15);
    expect(kinds.filter((k) => k === "error").length).toBeGreaterThan(6);
    expect((tables.next.buckets as unknown[]).length).toBeGreaterThan(2); // tényleges jóváírt másodpercek
  });
});

describe("audit: tevékenységnapló, régi vs. új", () => {
  const post = (path: string, body: unknown, origin = "http://localhost") =>
    new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const ok = (body: unknown) => Response.json(body);

  it("észlelés és rögzítés: ügyfél, párosítás, módosítás, lezárás, Fresh Meat, megtekintés, ajánlat", async () => {
    const make = (impl: "legacy" | "next"): Step[] => {
      const ev = impl === "legacy" ? legacyEvents : service;
      const run = async (
        label: string,
        request: Request,
        mutate: () => Promise<unknown>,
        respond: () => Response,
        actor = alice,
      ) => {
        const context = await ev.prepareObservation(request, E(), actor, T0);
        await mutate();
        await ev.finishObservation(E(), context, respond(), T0 + 5000);
        return { observed: Boolean(context), label };
      };
      const insertLead = (id: number, owner = "sales1") =>
        env.DB.prepare(
          "INSERT INTO crm_leads (id,name,owner_id,owner_name,created_by_id,created_by_name,created_at) VALUES (?, 'N', ?, 'O', 'sales1', 'E', '2026-11-02 08:00:03')",
        )
          .bind(id, owner)
          .run();
      return [
        [
          "ügyfél létrehozása",
          () =>
            run(
              "create",
              post("/api/crm", { action: "create_lead", name: "N" }),
              () => insertLead(1),
              () => ok({ leads: [{ id: 1, createdById: "sales1" }] }),
            ),
        ],
        [
          "ügyfél létrehozása: már létezett",
          () =>
            run(
              "again",
              post("/api/crm", { action: "create_lead", name: "N" }),
              async () => undefined,
              () => ok({ leads: [{ id: 1, createdById: "sales1" }] }),
            ),
        ],
        [
          "ügyfél létrehozása: más készítő",
          () =>
            run(
              "other",
              post("/api/crm", { action: "create_lead" }),
              () => insertLead(2),
              () => ok({ leads: [{ id: 2, createdById: "sales2" }] }),
            ),
        ],
        [
          "párosítás",
          () =>
            run(
              "match",
              post("/api/crm", { action: "create_match", leadId: 1 }),
              () =>
                env.DB.prepare(
                  "INSERT INTO crm_property_matches (id,lead_id,source_category,title,created_by_id,created_by_name,created_at) VALUES (5,1,'private','T','sales1','E','2026-11-02 08:00:04')",
                ).run(),
              () => ok({ matches: [{ id: 5, createdById: "sales1", leadId: 1 }] }),
            ),
        ],
        [
          "párosítás: más ügyfélhez",
          () =>
            run(
              "match2",
              post("/api/crm", { action: "create_matches", leadId: 9 }),
              async () => undefined,
              () => ok({ matches: [{ id: 5, createdById: "sales1", leadId: 1 }] }),
            ),
        ],
        [
          "ügyféladat módosítása",
          () =>
            run(
              "profile",
              post("/api/crm", { action: "update_customer_profile", leadId: 1 }),
              () =>
                env.DB.prepare(
                  "UPDATE crm_leads SET name='Új', updated_at='2026-11-02T08:00:05.000Z' WHERE id=1",
                ).run(),
              () => ok({ leads: [] }),
            ),
        ],
        [
          "módosítás változás nélkül",
          () =>
            run(
              "noop",
              post("/api/crm", { action: "update_customer_profile", leadId: 1 }),
              async () => undefined,
              () => ok({ leads: [] }),
            ),
        ],
        [
          "igény módosítása + lezárás",
          () =>
            run(
              "close",
              post("/api/crm", { action: "update_lead", leadId: 1 }),
              () =>
                env.DB.prepare(
                  "UPDATE crm_leads SET status='closed', updated_at='2026-11-02T08:00:06.000Z' WHERE id=1",
                ).run(),
              () => ok({ leads: [] }),
            ),
        ],
        [
          "átadás",
          () =>
            run(
              "assign",
              post("/api/crm", { action: "assign_lead", leadId: 1 }),
              () =>
                env.DB.prepare(
                  "UPDATE crm_leads SET owner_id='sales2', updated_at='2026-11-02T08:00:07.000Z' WHERE id=1",
                ).run(),
              () => ok({}),
            ),
        ],
        [
          "nem megfigyelt művelet",
          () =>
            run(
              "note",
              post("/api/crm", { action: "add_note", leadId: 1 }),
              async () => undefined,
              () => ok({}),
            ),
        ],
        [
          "hibás válasz",
          () =>
            run(
              "err",
              post("/api/crm", { action: "close_lead", leadId: 1 }),
              () =>
                env.DB.prepare(
                  "UPDATE crm_leads SET status='x', updated_at='2026-11-02T08:00:08.000Z' WHERE id=1",
                ).run(),
              () => Response.json({ error: "hiba" }, { status: 400 }),
            ),
        ],
        [
          "nem JSON válasz",
          () =>
            run(
              "html",
              post("/api/crm", { action: "close_lead", leadId: 1 }),
              () =>
                env.DB.prepare(
                  "UPDATE crm_leads SET status='y', updated_at='2026-11-02T08:00:09.000Z' WHERE id=1",
                ).run(),
              () => new Response("<p>x</p>", { headers: { "Content-Type": "text/html" } }),
            ),
        ],
        [
          "idegen eredet",
          () =>
            run(
              "origin",
              post("/api/crm", { action: "create_lead" }, "https://evil.example"),
              async () => undefined,
              () => ok({}),
            ),
        ],
        [
          "Fresh Meat létrehozás",
          () =>
            run(
              "fresh",
              post("/api/fresh-meat", { action: "save", requestKey: "key-abcdefgh" }),
              () =>
                env.DB.prepare(
                  "INSERT INTO crm_fresh_properties (id,title,owner_id,created_by_id,data_json,request_key,created_at,updated_at) VALUES (3,'T','sales1','sales1','{}','key-abcdefgh','2026-11-02T08:00:10.000Z','2026-11-02T08:00:10.000Z')",
                ).run(),
              () => ok({ property: { id: 3 } }),
            ),
        ],
        [
          "Fresh Meat módosítás",
          () =>
            run(
              "fresh-up",
              post("/api/fresh-meat", { action: "update", propertyId: 3 }),
              () => env.DB.prepare("UPDATE crm_fresh_properties SET revision=2 WHERE id=3").run(),
              () => ok({ property: { id: 3, revision: 2 } }),
            ),
        ],
        [
          "Fresh Meat módosítás: nem nőtt a revízió",
          () =>
            run(
              "fresh-same",
              post("/api/fresh-meat", { action: "update", propertyId: 3 }),
              async () => undefined,
              () => ok({ property: { id: 3, revision: 2 } }),
            ),
        ],
        [
          "Fresh Meat párosítás",
          () =>
            run(
              "fresh-pair",
              post("/api/fresh-meat", { action: "pair", propertyId: 3, leadId: 1 }),
              async () => undefined,
              () => ok({ pairing: { match_id: 5, actor_id: "sales1" } }),
            ),
        ],
        [
          "Fresh Meat párosítás: már megvolt",
          async () => {
            await env.DB.prepare(
              "INSERT INTO crm_fresh_pairings (property_id,lead_id,actor_id,match_id,created_at) VALUES (3,1,'sales1',5,'x')",
            ).run();
            return run(
              "fresh-pair2",
              post("/api/fresh-meat", { action: "pair", propertyId: 3, leadId: 1 }),
              async () => undefined,
              () => ok({ pairing: { match_id: 5, actor_id: "sales1" } }),
            );
          },
        ],
        [
          "Fresh Meat: hibás kulcs",
          () =>
            run(
              "fresh-bad",
              post("/api/fresh-meat", { action: "save", requestKey: "k".repeat(101) }),
              async () => undefined,
              () => ok({}),
            ),
        ],
        [
          "megtekintés rögzítése",
          () =>
            run(
              "viewing",
              post("/api/viewing-sms", { action: "create" }),
              async () => undefined,
              () => ok({ viewing: { id: 77, revision: 1, responsible_id: "sales1" } }),
            ),
        ],
        [
          "megtekintés módosítása",
          () =>
            run(
              "viewing-up",
              post("/api/viewing-sms", { action: "update", viewingId: 77 }),
              async () => undefined,
              () => ok({ viewing: { id: 77, revision: 2, responsible_id: "sales1" } }),
            ),
        ],
        [
          "megtekintés: más felelős",
          () =>
            run(
              "viewing-o",
              post("/api/viewing-sms", { action: "update", viewingId: 77 }),
              async () => undefined,
              () => ok({ viewing: { id: 77, revision: 3, responsible_id: "sales2" } }),
            ),
        ],
        [
          "ajánlat elküldve",
          () =>
            run(
              "offer",
              post("/api/property-offers", { requestId: "offer-req-1" }),
              () =>
                env.DB.prepare(
                  "INSERT INTO crm_email_offers (actor_id,request_id,lead_id,sender,recipient,match_ids,fingerprint,status,created_at,sent_at) VALUES ('sales1','offer-req-1',1,'a','b','[]','f','sent','2026-11-02T08:00:11.000Z','2026-11-02T08:00:11.000Z')",
                ).run(),
              () => ok({}),
            ),
        ],
        [
          "ajánlat: nem elküldött",
          () =>
            run(
              "offer2",
              post("/api/property-offers", { requestId: "offer-req-2" }),
              async () => undefined,
              () => ok({}),
            ),
        ],
        [
          "események (első oldal)",
          () => ev.eventReport(E(), { from: "2026-11-02", to: "2026-11-02" }),
        ],
        [
          "események szűrve",
          () => ev.eventReport(E(), { from: "2026-11-02", to: "2026-11-02", userId: "sales2" }),
        ],
        [
          "események: hibás lapozó",
          () => ev.eventReport(E(), { from: "2026-11-02", to: "2026-11-02", cursor: "1:0" }),
        ],
        [
          "appendEvent: ismeretlen művelet",
          () =>
            ev.appendEvent(E(), {
              actor: alice,
              action: "nincs",
              recordType: "x",
              recordId: 1,
              key: "k",
              revision: null,
              time: T0,
            }),
        ],
        [
          "appendEvent: rekord nélkül",
          () =>
            ev.appendEvent(E(), {
              actor: alice,
              action: "case_close",
              recordType: "x",
              recordId: 0,
              key: "k",
              revision: null,
              time: T0,
            }),
        ],
      ];
    };
    const { out, tables } = await transcript(make, {
      events:
        "SELECT event_key,actor_id,actor_name,action_type,record_type,record_id,revision,happened_at_ms,happened_day FROM crm_audit_events ORDER BY action_type,record_id,event_key",
    });
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
    const events = tables.next.events as { action_type: string }[];
    const types = new Set(events.map((e) => e.action_type));
    for (const expected of [
      "customer_create",
      "property_pair",
      "customer_update",
      "requirements_update",
      "case_close",
      "customer_transfer",
      "fresh_create",
      "fresh_update",
      "viewing_create",
      "viewing_update",
      "offer_sent",
    ])
      expect(types.has(expected)).toBe(true);
    expect(events.filter((e) => e.action_type === "customer_create")).toHaveLength(1); // az idegen készítő és az ismétlés kimarad
    expect(events.filter((e) => e.action_type === "property_pair")).toHaveLength(1); // a Fresh Meat párosítás ugyanazt az event_key-t kapja (match:create:5): a második kihagyva
  });

  it("lapozás: 100 soros oldalak és következő-oldal kurzor", async () => {
    const statements = Array.from({ length: 105 }, (_, i) =>
      env.DB.prepare(
        "INSERT INTO crm_audit_events (event_key,actor_id,actor_name,action_type,record_type,record_id,happened_at_ms,happened_day) VALUES (?, 'sales1','E','case_close','lead',?,?,'2026-11-02')",
      ).bind(`k${i}`, String(i + 1), T0 + i * 1000),
    );
    await env.DB.batch(statements);
    const first = await service.eventReport(E(), { from: "2026-11-02", to: "2026-11-02" });
    const legacyFirst = await legacyEvents.eventReport(E(), {
      from: "2026-11-02",
      to: "2026-11-02",
    });
    expect(first).toEqual(legacyFirst);
    expect(first.rows).toHaveLength(100);
    expect(first.nextCursor).toBeTruthy();
    const second = await service.eventReport(E(), {
      from: "2026-11-02",
      to: "2026-11-02",
      cursor: first.nextCursor,
    });
    expect(second).toEqual(
      await legacyEvents.eventReport(E(), {
        from: "2026-11-02",
        to: "2026-11-02",
        cursor: first.nextCursor,
      }),
    );
    expect(second.rows).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
  });
});
