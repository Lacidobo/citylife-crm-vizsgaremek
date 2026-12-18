import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import * as calendar from "../src/services/calendar-settings";
import * as namedays from "../src/services/namedays";
import * as sms from "../src/services/viewing-sms";
import { resetAll } from "./helpers";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacyNameday from "./legacy/nameday-service.mjs";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacyCalendar from "./legacy/viewing-sms-calendar-service.mjs";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacySms from "./legacy/viewing-sms-service.mjs";

const FLAGS = JSON.stringify({ viewing_sms_reminders: { enabled: true, userIds: ["sales1"] } });
const E = { DB: env.DB, CRM_FEATURE_FLAGS: FLAGS };
const NOW = Date.parse("2026-11-02T08:00:00Z"); // hétfő, 09:00 budapesti idő
const REQ = "11111111-2222-3333-4444-555555555555";

type Step = [string, () => Promise<unknown>];
/** A véletlen azonosítók (szám és szövegbe ágyazott) cseréje, hogy a két futás összevethető legyen. */
const mask = (value: unknown, ids: Set<string>): unknown => {
  if (typeof value === "number") return ids.has(String(value)) ? "<ID>" : value;
  if (typeof value === "string") {
    const today = new RegExp(
      `${new Date().toISOString().slice(0, 10)}T\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z`,
      "g",
    ); // a futás óra szerinti időbélyegei
    return [...ids]
      .reduce((text, id) => text.split(id).join("<ID>"), value)
      .replace(today, "<NOW>");
  }
  if (Array.isArray(value)) return value.map((item) => mask(item, ids));
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(row).map(([k, v]) => [
        k,
        v === undefined
          ? "__undefined__"
          : mask(
              // A visszaigazoló SMS új sortöréseit a domain teszt külön ellenőrzi.
              k === "text" && row.kind === "confirmation" && typeof v === "string"
                ? v.replaceAll("\n", " ")
                : v,
              ids,
            ),
      ]),
    );
  }
  return value;
};

async function seed() {
  await resetAll();
  await env.DB.prepare(
    "INSERT INTO crm_leads (id, name, phone, status, owner_id, owner_name, created_by_id, created_by_name) VALUES (1,'Kiss Árpád','+36301112222','open','sales1','Eladó Egy','sales1','Eladó Egy'), (2,'Lezárt Ügy','+36303334444','closed','sales1','Eladó Egy','sales1','Eladó Egy')",
  ).run();
  await env.DB.prepare(
    "INSERT INTO crm_property_matches (id, lead_id, source_category, title, reference, location, created_by_id, created_by_name) VALUES (5,1,'private','Lakás Józsán','R-5','Debrecen','sales1','Eladó Egy')",
  ).run();
}
const context = () => ({
  viewer: { id: "sales1", name: "Eladó Egy" },
  leads: [
    { id: 1, name: "Kiss Árpád", phone: "+36301112222", status: "open" },
    { id: 2, name: "Lezárt Ügy", phone: "+36303334444", status: "closed" },
  ],
  matches: [{ id: 5, leadId: 1, title: "Lakás Józsán", reference: "R-5", location: "Debrecen" }],
});

/** A lépéssort végrehajtja; minden lépés eredménye vagy hibája (státusz + üzenet) bekerül a naplóba. */
async function transcript(steps: (impl: "legacy" | "next") => Step[]) {
  const out: Record<"legacy" | "next", unknown[]> = { legacy: [], next: [] };
  const tables: Record<"legacy" | "next", unknown> = { legacy: null, next: null };
  for (const impl of ["legacy", "next"] as const) {
    await seed();
    const created = new Set<string>();
    for (const [label, run] of steps(impl)) {
      try {
        const result = (await run()) as { viewing?: { id?: number } } | undefined;
        if (result?.viewing?.id) created.add(String(result.viewing.id));
        out[impl].push([label, "ok", mask(result, created)]);
      } catch (error) {
        const e = error as { status?: number; message: string };
        out[impl].push([label, "error", e.status, e.message]);
      }
    }
    const rows = async (sql: string) => mask((await env.DB.prepare(sql).all()).results, created);
    tables[impl] = {
      appointments: await rows(
        "SELECT property,start_at,duration,status,assignee,location FROM crm_appointments ORDER BY start_at",
      ),
      links: await rows(
        "SELECT lead_id,match_id,responsible_id,recipient_phone,revision,remind_at,creation_id FROM crm_viewing_sms_appointments ORDER BY lead_id",
      ),
      events: await rows(
        "SELECT revision,sms_kind,event,actor_id FROM crm_viewing_sms_events ORDER BY id",
      ),
      // Active behavior stays identical; the notification center now retains terminal rows in history.
      notifications: await rows(
        "SELECT user_id,kind,title,body,url,lead_id,read_at,dedupe_key FROM crm_notifications WHERE resolved_at='' ORDER BY id",
      ),
      nameday: await rows("SELECT * FROM crm_nameday_preferences ORDER BY lead_id"),
      greetings: await rows(
        "SELECT lead_id,local_day,marked_by FROM crm_nameday_greetings ORDER BY lead_id",
      ),
      calendar: await rows(
        "SELECT user_id,templates,preferences,usage,revision FROM crm_calendar_settings",
      ),
    };
  }
  return { out, tables };
}

beforeEach(seed);

describe("megtekintés-SMS: régi és új szolgáltatás azonos viselkedése", () => {
  it("teljes életút: rögzítés, idempotencia, SMS-lépések, módosítás, emlékeztető, lemondás", async () => {
    const make = (impl: "legacy" | "next"): Step[] => {
      const m = impl === "legacy" ? legacySms : sms;
      const create = (extra: Record<string, unknown> = {}, at = NOW) =>
        m.viewingAction(
          E,
          context(),
          {
            action: "create",
            leadId: 1,
            matchId: 5,
            localStart: "2026-11-02T14:00",
            location: "City Life iroda",
            requestId: REQ,
            ...extra,
          },
          at,
        );
      const row = async () =>
        (
          (await m.listViewings(E, context(), 1)) as {
            viewings: { id: number; revision: number }[];
          }
        ).viewings[0] as { id: number; revision: number };
      const act = async (extra: Record<string, unknown>, at = NOW) => {
        const r = await row();
        return m.viewingAction(
          E,
          context(),
          { viewingId: r.id, revision: r.revision, ...extra },
          at,
        );
      };
      return [
        ["üres lista", () => m.listViewings(E, context(), 1)],
        ["rögzítés", () => create()],
        ["ugyanaz a requestId → ugyanaz", () => create()],
        ["ugyanaz a requestId, más adat → 409", () => create({ location: "Máshol" })],
        ["lista", () => m.listViewings(E, context(), 1)],
        [
          "multi: rossz azonosító",
          () =>
            m.viewingAction(
              E,
              context(),
              {
                action: "create",
                leadId: 1,
                localStart: "2026-11-02T14:00",
                property: "X",
                location: "Y",
                requestId: "rossz",
              },
              NOW,
            ),
        ],
        [
          "múltbeli kezdés",
          () =>
            create({
              localStart: "2026-11-02T08:00",
              requestId: "99999999-2222-3333-4444-555555555555",
            }),
        ],
        [
          "nem negyedóra",
          () =>
            create({
              localStart: "2026-11-02T14:07",
              requestId: "88888888-2222-3333-4444-555555555555",
            }),
        ],
        [
          "lezárt ügyfél",
          () =>
            create({
              leadId: 2,
              matchId: null,
              property: "X",
              requestId: "77777777-2222-3333-4444-555555555555",
            }),
        ],
        [
          "idegen párosítás",
          () => create({ matchId: 99, requestId: "66666666-2222-3333-4444-555555555555" }),
        ],
        [
          "ingatlan nélkül",
          () => create({ matchId: null, requestId: "55555555-2222-3333-4444-555555555556" }),
        ],
        ["megerősítő SMS előkészítése", () => act({ action: "prepare", kind: "confirmation" })],
        [
          "Üzenetek megnyitása",
          () => act({ action: "messages_open_requested", kind: "confirmation" }),
        ],
        ["szöveg másolva", () => act({ action: "text_copied", kind: "confirmation" })],
        ["elküldöttnek jelölve", () => act({ action: "marked_sent", kind: "confirmation" })],
        ["lezárt felajánlás előkészítése", () => act({ action: "prepare", kind: "confirmation" })],
        ["másolás elküldés után → 409", () => act({ action: "text_copied", kind: "confirmation" })],
        ["emlékeztető még nem esedékes", () => act({ action: "prepare", kind: "reminder" })],
        ["érvénytelen SMS-típus", () => act({ action: "prepare", kind: "valami" })],
        ["előkészítés nélküli jelölés", () => act({ action: "marked_sent", kind: "reminder" })],
        [
          "elavult revision",
          () =>
            m.viewingAction(
              E,
              context(),
              { action: "prepare", kind: "confirmation", viewingId: 1, revision: 7 },
              NOW,
            ),
        ],
        [
          "módosítás",
          () =>
            act({
              action: "update",
              localStart: "2026-11-02T15:30",
              matchId: 5,
              location: "Új helyszín",
            }),
        ],
        ["emlékeztetők feldolgozása (korai)", () => m.processDueReminders(E, NOW)],
        [
          "emlékeztetők feldolgozása (esedékes)",
          () => m.processDueReminders(E, Date.parse("2026-11-02T12:45:00Z")),
        ],
        [
          "emlékeztető előkészítése",
          () => act({ action: "prepare", kind: "reminder" }, Date.parse("2026-11-02T12:45:00Z")),
        ],
        [
          "emlékeztető kihagyása",
          () => act({ action: "skip", kind: "reminder" }, Date.parse("2026-11-02T12:45:00Z")),
        ],
        [
          "kihagyás után előkészítés",
          () => act({ action: "prepare", kind: "reminder" }, Date.parse("2026-11-02T12:45:00Z")),
        ],
        ["lemondás", () => act({ action: "cancelled" })],
        [
          "lemondott módosítása",
          () =>
            act({ action: "update", localStart: "2026-11-02T16:00", property: "X", location: "Y" }),
        ],
        [
          "funkció nélküli felhasználó",
          () => m.listViewings({ DB: env.DB, CRM_FEATURE_FLAGS: "{}" }, context(), 1),
        ],
        ["ismeretlen ügyfél", () => m.listViewings(E, context(), 999)],
      ];
    };
    const { out, tables } = await transcript(make);
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
    // a forgatókönyv tényleg érdemi: sikeres és hibás lépések is vannak
    const kinds = out.next.map((s) => (s as string[])[1]);
    expect(kinds.filter((k) => k === "ok").length).toBeGreaterThan(12);
    expect(kinds.filter((k) => k === "error").length).toBeGreaterThan(10);
    expect((tables.next as { events: unknown[] }).events.length).toBeGreaterThan(3);
    const due = out.next.find(
      (s) => (s as string[])[0] === "emlékeztetők feldolgozása (esedékes)",
    ) as [string, string, { created: number }];
    expect(due[2].created).toBe(1); // az emlékeztető-értesítés létrejött (a lemondás később törli)
  });
});

describe("naptár-sablonok és névnapok: régi és új azonos viselkedése", () => {
  it("sablonok: mentés, módosítás, törlés, korlátok, használati számlálók", async () => {
    const id1 = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1";
    const make = (impl: "legacy" | "next"): Step[] => {
      const m = impl === "legacy" ? legacyCalendar : calendar;
      return [
        ["üres beállítások", () => m.calendarSettings(E, "sales1")],
        [
          "mentés",
          () =>
            m.calendarTemplateAction(E, "sales1", {
              action: "save",
              id: id1,
              name: "Saját",
              suffix: "Szöveg",
              durationMinutes: 45,
              reminders: [15, 60],
            }),
        ],
        [
          "módosítás",
          () =>
            m.calendarTemplateAction(E, "sales1", {
              action: "save",
              id: id1,
              name: "Saját 2",
              suffix: "Másik",
            }),
        ],
        [
          "hibás időtartam",
          () =>
            m.calendarTemplateAction(E, "sales1", {
              action: "save",
              name: "X",
              suffix: "Y",
              durationMinutes: 20,
            }),
        ],
        [
          "három emlékeztető",
          () =>
            m.calendarTemplateAction(E, "sales1", {
              action: "save",
              name: "X",
              suffix: "Y",
              reminders: [15, 30, 45],
            }),
        ],
        [
          "hosszú név",
          () =>
            m.calendarTemplateAction(E, "sales1", {
              action: "save",
              name: "n".repeat(81),
              suffix: "Y",
            }),
        ],
        [
          "rossz azonosító",
          () =>
            m.calendarTemplateAction(E, "sales1", {
              action: "save",
              id: "nem-uuid",
              name: "X",
              suffix: "Y",
            }),
        ],
        [
          "használat rögzítése",
          () =>
            m.rememberCalendar(E, "sales1", {
              durationMinutes: 60,
              reminders: [30],
              templateIds: JSON.stringify([id1, "builtin-callback", "builtin-callback", "nincs"]),
            }),
        ],
        ["hibás sablonlista", () => m.rememberCalendar(E, "sales1", { templateIds: "[nem json" })],
        ["beállítások használat után", () => m.calendarSettings(E, "sales1")],
        [
          "nemlétező törlése",
          () => m.calendarTemplateAction(E, "sales1", { action: "delete", id: "nincs" }),
        ],
        ["törlés", () => m.calendarTemplateAction(E, "sales1", { action: "delete", id: id1 })],
        ["ismeretlen művelet", () => m.calendarTemplateAction(E, "sales1", { action: "valami" })],
        [
          "calendarOptions",
          async () => [
            m.calendarOptions({}),
            m.calendarOptions({ durationMinutes: 1440, reminders: [0, 10080, 0] }),
          ],
        ],
      ];
    };
    const { out, tables } = await transcript(make);
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
  });

  it("névnapok: lista, beállítás, elküldve/visszavonás, nap-eltérés, jogosultság", async () => {
    const day = Date.parse("2026-12-06T09:00:00Z"); // Miklós napja
    const make = (impl: "legacy" | "next"): Step[] => {
      const m = impl === "legacy" ? legacyNameday : namedays;
      const viewer = { id: "sales1", name: "Eladó Egy" };
      return [
        [
          "név-feltöltés",
          async () => {
            await env.DB.prepare(
              "INSERT INTO crm_leads (id, name, phone, status, owner_id, owner_name, created_by_id, created_by_name) VALUES (10,'Kovács Miklós','06 20 111 2222','open','sales1','E','sales1','E'), (11,'Nagy Gabi','+36301112233','open','sales1','E','sales1','E'), (12,'Idegen Miklós','+36309990000','open','sales2','E','sales2','E')",
            ).run();
            return "kész";
          },
        ],
        ["mai lista", () => m.listNamedays(E, viewer, day)],
        ["beállításokkal", () => m.listNamedays(E, viewer, day, true)],
        ["más napon", () => m.listNamedays(E, viewer, Date.parse("2026-03-10T09:00:00Z"), true)],
        [
          "elküldve",
          () => m.namedayAction(E, viewer, { leadId: 10, action: "sent", day: "2026-12-06" }, day),
        ],
        [
          "elküldve újra",
          () => m.namedayAction(E, viewer, { leadId: 10, action: "sent", day: "2026-12-06" }, day),
        ],
        [
          "rossz nap",
          () => m.namedayAction(E, viewer, { leadId: 10, action: "sent", day: "2026-12-07" }, day),
        ],
        [
          "nem névnapos",
          () => m.namedayAction(E, viewer, { leadId: 11, action: "sent", day: "2026-12-06" }, day),
        ],
        [
          "visszavonás",
          () => m.namedayAction(E, viewer, { leadId: 10, action: "undo", day: "2026-12-06" }, day),
        ],
        [
          "beállítás: név és dátum",
          () =>
            m.namedayAction(
              E,
              viewer,
              {
                leadId: 11,
                action: "preferences",
                enabled: true,
                firstName: "Gábor",
                monthDay: "",
              },
              day,
            ),
        ],
        [
          "beállítás: kézi dátum",
          () =>
            m.namedayAction(
              E,
              viewer,
              {
                leadId: 11,
                action: "preferences",
                enabled: true,
                firstName: "",
                monthDay: "12-06",
              },
              day,
            ),
        ],
        [
          "beállítás: hibás dátum",
          () =>
            m.namedayAction(
              E,
              viewer,
              {
                leadId: 11,
                action: "preferences",
                enabled: true,
                firstName: "",
                monthDay: "02-30",
              },
              day,
            ),
        ],
        [
          "beállítás: hibás típus",
          () =>
            m.namedayAction(
              E,
              viewer,
              { leadId: 11, action: "preferences", enabled: "igen", firstName: "", monthDay: "" },
              day,
            ),
        ],
        [
          "idegen ügyfél",
          () => m.namedayAction(E, viewer, { leadId: 12, action: "sent", day: "2026-12-06" }, day),
        ],
        [
          "érvénytelen azonosító",
          () => m.namedayAction(E, viewer, { leadId: "x", action: "sent" }, day),
        ],
        [
          "ismeretlen művelet",
          () => m.namedayAction(E, viewer, { leadId: 10, action: "valami" }, day),
        ],
        [
          "kikapcsolt ügyfél",
          () =>
            m.namedayAction(
              E,
              viewer,
              { leadId: 10, action: "preferences", enabled: false, firstName: "", monthDay: "" },
              day,
            ),
        ],
        ["kikapcsolt után lista", () => m.listNamedays(E, viewer, day, true)],
      ];
    };
    const { out, tables } = await transcript(make);
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
    const first = out.next.find((s) => (s as string[])[0] === "mai lista") as [
      string,
      string,
      { entries: unknown[] },
    ];
    expect(first[2].entries.length).toBeGreaterThanOrEqual(1);
  });
});
