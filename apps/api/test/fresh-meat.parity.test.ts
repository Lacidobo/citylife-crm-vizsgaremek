import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import * as customers from "../src/services/fresh-customers";
import * as service from "../src/services/fresh-meat";
import { resetAll } from "./helpers";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacyCustomers from "./legacy/fresh-meat-customers.mjs";
// @ts-expect-error – a régi, típus nélküli modulok másolata
import * as legacy from "./legacy/fresh-meat-service.mjs";

const flags = (notifications: string, colleagueAccess = false) =>
  JSON.stringify({
    fresh_meat: {
      enabled: true,
      userIds: ["admin1", "sales1", "sales2"],
      colleagueAccess,
      notifications,
    },
  });
const E = (f = flags("preview")) => ({
  DB: env.DB,
  FRESH_MEAT_PHOTOS: env.FRESH_MEAT_PHOTOS,
  CRM_FEATURE_FLAGS: f,
});
const sales1 = { id: "sales1", name: "Eladó Egy", canViewAll: false };
const sales2 = { id: "sales2", name: "Eladó Kettő", canViewAll: false };
const admin = { id: "admin1", name: "Admin Egy", canViewAll: true };

const mask = (value: unknown, ids: Set<string>): unknown => {
  if (typeof value === "string") {
    const iso = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g;
    return [...ids].reduce((text, id) => text.split(id).join("<ID>"), value).replace(iso, "<TS>");
  }
  if (Array.isArray(value)) return value.map((item) => mask(item, ids));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, v === undefined ? "__undefined__" : mask(v, ids)]),
    );
  return value;
};

async function seed() {
  await resetAll();
  const lead = (
    id: number,
    name: string,
    owner: string,
    extra: Record<string, string | number> = {},
  ) => {
    const cols = {
      property_type: "Lakás",
      city: "Debrecen",
      min_budget: "30",
      max_budget: "50",
      min_area: "50",
      room_count: "2",
      status: "open",
      closed_reason: "",
      ...extra,
    };
    const keys = Object.keys(cols);
    return env.DB.prepare(
      `INSERT INTO crm_leads (id, name, phone, owner_id, owner_name, created_by_id, created_by_name, ${keys.join(",")}) VALUES (?,?,?,?,?,?,?,${keys.map(() => "?").join(",")})`,
    ).bind(id, name, `+3630000000${id}`, owner, owner, owner, owner, ...Object.values(cols));
  };
  await env.DB.batch([
    lead(1, "Ügyfél Egy", "sales2"),
    lead(2, "Ügyfél Kettő", "sales2", { property_type: "Ház", max_budget: "90" }),
    lead(3, "Ügyfél Három", "sales1", { closed_reason: "do_not_contact" }),
    lead(4, "Lezárt Négy", "sales2", { status: "closed", closed_reason: "bought_elsewhere" }),
    lead(5, "Ügyfél Öt", "sales2", { min_budget: "", max_budget: "", budget: "" }),
    lead(6, "Tiltott Hat", "sales2"),
    lead(7, "Saját Hét", "sales1", { district: "Józsa" }),
    env.DB.prepare(
      "INSERT INTO crm_customer_roles (lead_id, seller, buyer, buying_ready, updated_at) VALUES (6,0,0,0,'x')",
    ),
  ]);
}

const property = (over: Record<string, unknown> = {}) => ({
  propertyType: "Lakás",
  city: "Debrecen",
  price: "45",
  area: "60",
  rooms: "2",
  ...over,
});
type Step = [string, () => Promise<unknown>];

async function transcript(steps: (impl: "legacy" | "next") => Step[]) {
  const out: Record<"legacy" | "next", unknown[]> = { legacy: [], next: [] };
  const tables: Record<"legacy" | "next", unknown> = { legacy: null, next: null };
  for (const impl of ["legacy", "next"] as const) {
    await seed();
    const ids = new Set<string>();
    for (const [label, run] of steps(impl)) {
      try {
        const result = (await run()) as Record<string, any> | undefined;
        if (result?.id && typeof result.id === "string") ids.add(result.id);
        out[impl].push([label, "ok", mask(result, ids)]);
      } catch (error) {
        const e = error as { status?: number; message: string; candidates?: unknown };
        out[impl].push([label, "error", e.status, e.message, mask(e.candidates ?? null, ids)]);
      }
    }
    const rows = async (sql: string) => mask((await env.DB.prepare(sql).all()).results, ids);
    tables[impl] = {
      properties: await rows(
        "SELECT id,title,owner_id,created_by_id,data_json,revision,request_key,status FROM crm_fresh_properties ORDER BY id",
      ),
      sellers: await rows(
        "SELECT property_id,lead_id,linked_by_id FROM crm_fresh_sellers ORDER BY property_id",
      ),
      pairings: await rows(
        "SELECT property_id,lead_id,actor_id,match_id FROM crm_fresh_pairings ORDER BY id",
      ),
      roles: await rows("SELECT * FROM crm_customer_roles ORDER BY lead_id"),
      claims: await rows("SELECT * FROM crm_customer_identity_claims ORDER BY identity"),
      creationKeys: await rows("SELECT * FROM crm_customer_creation_keys ORDER BY request_key"),
      newLeads: await rows(
        "SELECT id,name,phone,email,owner_id,source FROM crm_leads WHERE id>7 ORDER BY id",
      ),
      leadsTouched: await rows("SELECT id,name,phone,email FROM crm_leads WHERE id<=7 ORDER BY id"),
      matches: await rows(
        "SELECT lead_id,source_category,title,reference,price,area,location,property_type,room_count,basics,listing_owner_name,created_by_id FROM crm_property_matches ORDER BY id",
      ),
      events: await rows(
        "SELECT property_id,recipient_id,dedupe_key,kind,payload_json,state FROM crm_fresh_notification_events ORDER BY id",
      ),
      notifications: await rows(
        "SELECT user_id,kind,title,body,url,lead_id,dedupe_key FROM crm_notifications ORDER BY id",
      ),
      photos: await rows(
        "SELECT property_id,content_type,bytes,created_by_id FROM crm_fresh_photos ORDER BY rowid",
      ),
    };
  }
  return { out, tables };
}

const PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0,
]);
const photoRequest = (type = "image/png", body: Uint8Array = PNG) =>
  new Request("http://localhost/api/fresh-meat/photos?property=1", {
    method: "POST",
    headers: { "Content-Type": type },
    body,
  });

beforeEach(seed);

describe("Fresh Meat: régi és új szolgáltatás azonos viselkedése", () => {
  it("ingatlan-életút: mentés, tulajdonos-azonosítás, módosítás, keresés, párosítás, jogosultságok", async () => {
    const make = (impl: "legacy" | "next"): Step[] => {
      const m = impl === "legacy" ? legacy : service;
      const save = (
        viewer: typeof sales1,
        p: Record<string, unknown>,
        extra: Record<string, unknown> = {},
        e = E(),
      ) => m.saveProperty(e, viewer, { property: p, requestKey: "req-key-0001", ...extra });
      const rev = async (id: number, viewer = sales1) =>
        (await m.accessProperty(E(), viewer, id)).revision;
      return [
        ["üres lista", () => m.listProperties(E(), sales1, new URLSearchParams())],
        ["mentés: kevés adat", () => save(sales1, { propertyType: "Lakás" })],
        ["mentés: hibás szobaszám", () => save(sales1, property({ rooms: "x" }))],
        [
          "mentés: hibás kulcs",
          () => m.saveProperty(E(), sales1, { property: property(), requestKey: "x" }),
        ],
        ["mentés: más tulajdonos", () => save(sales1, property({ ownerId: "sales2" }))],
        [
          "mentés: új eladóval",
          () =>
            save(
              sales1,
              property({
                sellerName: "Tulaj Tamás",
                sellerPhone: "06 20 111 2222",
                sellerEmail: "T@E.hu",
              }),
            ),
        ],
        ["mentés újra ugyanazzal a kulccsal", () => save(sales1, property())],
        ["mentés: más felhasználó ugyanazzal a kulccsal", () => save(sales2, property())],
        [
          "mentés: ugyanaz a telefon, új kulcs",
          () =>
            save(sales1, property({ sellerName: "Más Név", sellerPhone: "+36201112222" }), {
              requestKey: "req-key-0002",
            }),
        ],
        [
          "mentés: tulajdonos név nélkül",
          () =>
            save(sales1, property({ sellerPhone: "+36201119999" }), { requestKey: "req-key-0003" }),
        ],
        [
          "mentés: névegyezés megerősítés nélkül",
          () =>
            save(sales1, property({ sellerName: "Ügyfél Hét" }), { requestKey: "req-key-0004" }),
        ],
        [
          "mentés: meglévő ügyfélhez (jogosult)",
          () =>
            save(sales1, property({ price: "50", sellerName: "Saját Hét" }), {
              requestKey: "req-key-0005",
              sellerChoice: { leadId: 7, confirm: true },
            }),
        ],
        [
          "mentés: idegen ügyfélhez kapcsolás",
          () =>
            save(sales1, property({ sellerName: "Ügyfél Egy" }), {
              requestKey: "req-key-0006",
              sellerChoice: { leadId: 1, confirm: true },
            }),
        ],
        [
          "mentés: admin, új személy megerősítve",
          () =>
            save(admin, property({ sellerName: "Ügyfél Egy" }), {
              requestKey: "req-key-0007",
              sellerChoice: { newPerson: true, confirm: true },
            }),
        ],
        ["lista (sales1)", () => m.listProperties(E(), sales1, new URLSearchParams())],
        [
          "lista szűrőkkel",
          () =>
            m.listProperties(
              E(),
              sales1,
              new URLSearchParams("q=debrecen&type=Lakás&minPrice=40&maxPrice=60&sort=oldest"),
            ),
        ],
        [
          "lista: fordított ár",
          () => m.listProperties(E(), sales1, new URLSearchParams("minPrice=9&maxPrice=1")),
        ],
        [
          "keresés",
          async () =>
            m.search(E(), sales1, validated(property()), Date.parse("2026-11-02T10:00:00Z")),
        ],
        [
          "keresés: kevés adat",
          async () => m.search(E(), sales1, validated({ propertyType: "Lakás" })),
        ],
        ["hozzáférés: tulajdonos", () => m.accessProperty(E(), sales1, 1)],
        ["hozzáférés: idegen, jogosultság nélkül", () => m.accessProperty(E(), sales2, 1)],
        [
          "módosítás: elavult revízió",
          () =>
            m.updateProperty(E(), sales1, {
              propertyId: 1,
              revision: 99,
              property: property({ price: "46" }),
            }),
        ],
        [
          "módosítás",
          async () =>
            m.updateProperty(E(), sales1, {
              propertyId: 1,
              revision: await rev(1),
              property: property({
                price: "46",
                sellerName: "Tulaj Tamás",
                sellerPhone: "06 20 111 2222",
                sellerEmail: "T@E.hu",
              }),
            }),
        ],
        [
          "módosítás: tulajdonos-elérhetőség megerősítés nélkül",
          async () =>
            m.updateProperty(E(), sales1, {
              propertyId: 1,
              revision: await rev(1),
              property: property({
                sellerName: "Tulaj Tamás",
                sellerPhone: "+36201110000",
                sellerEmail: "T@E.hu",
              }),
            }),
        ],
        [
          "módosítás: elérhetőség megerősítve",
          async () =>
            m.updateProperty(E(), sales1, {
              propertyId: 1,
              revision: await rev(1),
              updateSellerContact: true,
              property: property({
                sellerName: "Tulaj Tamás",
                sellerPhone: "+36201110000",
                sellerEmail: "T@E.hu",
              }),
            }),
        ],
        [
          "módosítás: másik felelős",
          async () =>
            m.updateProperty(E(), sales1, {
              propertyId: 1,
              revision: await rev(1),
              property: property({ ownerId: "sales2" }),
            }),
        ],
        [
          "módosítás: idegen ingatlan",
          () => m.updateProperty(E(), sales2, { propertyId: 1, revision: 1, property: property() }),
        ],
        ["párosítás: nemlétező ügyfél", () => m.pair(E(), sales1, { propertyId: 1, leadId: 99 })],
        ["párosítás: tiltott ügyfél", () => m.pair(E(), sales1, { propertyId: 1, leadId: 3 })],
        ["párosítás: nem vevő", () => m.pair(E(), sales1, { propertyId: 1, leadId: 6 })],
        [
          "párosítás: lezárt, megerősítés nélkül",
          () => m.pair(E(), sales1, { propertyId: 1, leadId: 4 }),
        ],
        [
          "párosítás: eltérő feltétel megerősítés nélkül",
          () => m.pair(E(), sales1, { propertyId: 1, leadId: 2 }),
        ],
        [
          "párosítás: egyező ügyfél (előnézet)",
          () => m.pair(E(), sales1, { propertyId: 1, leadId: 1 }),
        ],
        ["párosítás újra", () => m.pair(E(), sales1, { propertyId: 1, leadId: 1 })],
        [
          "párosítás: lezárt megerősítve",
          () =>
            m.pair(E(), sales1, {
              propertyId: 1,
              leadId: 4,
              confirmClosed: true,
              confirmDifference: true,
            }),
        ],
        [
          "párosítás: eltérés megerősítve, lead-owner mód",
          () =>
            m.pair(E(flags("lead-owner", true)), sales1, {
              propertyId: 1,
              leadId: 2,
              confirmDifference: true,
            }),
        ],
        ["párosítás: saját ügyfél", () => m.pair(E(), sales1, { propertyId: 1, leadId: 7 })],
        [
          "párosítás: boss-only mód",
          () => m.pair(E(flags("boss-only")), sales1, { propertyId: 3, leadId: 1 }),
        ],
        ["párosítások (tulajdonos)", () => m.pairings(E(), sales1, 1)],
        ["párosítások (kapcsolt kolléga)", () => m.pairings(E(), sales2, 1)],
        [
          "hozzáférés a párosított kollégának (csak olvasás)",
          () => m.accessProperty(E(), sales2, 1),
        ],
        [
          "módosítás a párosított kollégának",
          () => m.updateProperty(E(), sales2, { propertyId: 1, revision: 1, property: property() }),
        ],
        ["események", () => m.events(E(), 1, sales1)],
        ["lista a párosítások után", () => m.listProperties(E(), sales1, new URLSearchParams())],
        ["ügyfélnézet: saját ügyfél", () => m.leadView(E(), sales1, { leadId: 7 })],
        [
          "ügyfélnézet: korlátozott, egyező",
          () => m.leadView(E(), sales1, { leadId: 1, propertyId: 1 }),
        ],
        [
          "ügyfélnézet: korlátozott, adatlappal",
          () => m.leadView(E(), sales1, { leadId: 1, property: property() }),
        ],
        [
          "ügyfélnézet: nem egyező, nem párosított",
          () =>
            m.leadView(E(), sales1, {
              leadId: 2,
              property: property({ propertyType: "Telek", city: "Pécs" }),
            }),
        ],
        ["ügyfélnézet: adatlap nélkül", () => m.leadView(E(), sales1, { leadId: 1 })],
        ["ügyfélnézet: nemlétező", () => m.leadView(E(), sales1, { leadId: 99 })],
      ];
    };
    function validated(p: Record<string, unknown>) {
      return validate(p);
    }
    const { out, tables } = await transcript(make);
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
    const kinds = out.next.map((s) => (s as string[])[1]);
    expect(kinds.filter((k) => k === "ok").length).toBeGreaterThan(20);
    expect(kinds.filter((k) => k === "error").length).toBeGreaterThan(15);
    const t = tables.next as Record<string, unknown[] | undefined>;
    expect(t.properties?.length).toBeGreaterThanOrEqual(3);
    expect(t.pairings?.length).toBeGreaterThanOrEqual(3);
    expect(t.events?.length).toBeGreaterThanOrEqual(2);
  });

  it("ügyfél-oldal: kártya, vevői szerepkör, profil, tulajdonos-jelöltek", async () => {
    const make = (impl: "legacy" | "next"): Step[] => {
      const c = impl === "legacy" ? legacyCustomers : customers;
      const m = impl === "legacy" ? legacy : service;
      return [
        ["kártya: saját", () => c.customerCard(E(), sales1, 7)],
        ["kártya: idegen", () => c.customerCard(E(), sales1, 1)],
        ["kártya: admin", () => c.customerCard(E(), admin, 1)],
        ["kártya: hibás azonosító", () => c.customerCard(E(), sales1, "x")],
        [
          "vevő-e",
          async () => [await c.isBuyer(E(), 1), await c.isBuyer(E(), 6), await c.isBuyer(E(), 5)],
        ],
        ["vevő kötelező: nem vevő", () => c.requireBuyer(E(), 6)],
        [
          "eladó mentése",
          () =>
            m.saveProperty(E(), sales1, {
              property: property({ sellerName: "Eladó Elemér", sellerPhone: "06 30 555 6666" }),
              requestKey: "seller-key-001",
            }),
        ],
        [
          "jelöltek: erős",
          () =>
            c.sellerCandidates(E(), sales1, {
              sellerName: "Eladó Elemér",
              sellerPhone: "+36305556666",
            }),
        ],
        [
          "jelöltek: névegyezés idegen ügyfélre",
          () => c.sellerCandidates(E(), sales1, { sellerName: "Ügyfél Egy" }),
        ],
        ["vevői szerep: megerősítés nélkül", () => c.addBuyer(E(), sales1, { leadId: 8 })],
        ["vevői szerep: nem eladó", () => c.addBuyer(E(), sales1, { leadId: 7, confirm: true })],
        ["vevői szerep: eladóhoz", () => c.addBuyer(E(), sales1, { leadId: 8, confirm: true })],
        [
          "profil frissítése",
          async () => {
            await env.DB.prepare("UPDATE crm_leads SET property_type='' WHERE id=8").run();
            await c.refreshProfile(E(), 8);
            return env.DB.prepare(
              "SELECT buyer,buying_ready FROM crm_customer_roles WHERE lead_id=8",
            ).first();
          },
        ],
        ["vevő-e a profil törlése után", () => c.isBuyer(E(), 8)],
      ];
    };
    const { out, tables } = await transcript(make);
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
    expect(out.next.filter((s) => (s as string[])[1] === "ok").length).toBeGreaterThan(7);
  });

  it("fotók: feltöltés, korlátok, hibás tartalom, törlés", async () => {
    const make = (impl: "legacy" | "next"): Step[] => {
      const m = impl === "legacy" ? legacy : service;
      const url = new URL("http://localhost/api/fresh-meat/photos?property=1");
      return [
        [
          "ingatlan",
          () => m.saveProperty(E(), sales1, { property: property(), requestKey: "photo-key-001" }),
        ],
        ["feltöltés", () => m.uploadPhoto(E(), sales1, photoRequest(), url)],
        ["idegen feltöltés", () => m.uploadPhoto(E(), sales2, photoRequest(), url)],
        ["rossz típus", () => m.uploadPhoto(E(), sales1, photoRequest("image/gif"), url)],
        [
          "hamis tartalom",
          () =>
            m.uploadPhoto(E(), sales1, photoRequest("image/png", new Uint8Array(40).fill(1)), url),
        ],
        [
          "túl nagy",
          // Tudatos eltérés: a régi 2 MB helyett 5 MB a korlát (DEVIATIONS.md), ezért csak a szöveg igazodik.
          async () => {
            try {
              return await m.uploadPhoto(
                E(),
                sales1,
                photoRequest("image/png", new Uint8Array(5 * 1024 * 1024 + 1)),
                url,
              );
            } catch (error) {
              if (impl === "legacy")
                (error as Error).message = (error as Error).message.replace("2 MB", "5 MB");
              throw error;
            }
          },
        ],
        [
          "tár nélkül",
          () =>
            m.uploadPhoto({ ...E(), FRESH_MEAT_PHOTOS: undefined }, sales1, photoRequest(), url),
        ],
        [
          "még három fotó",
          async () => {
            for (let i = 0; i < 3; i++) await m.uploadPhoto(E(), sales1, photoRequest(), url);
            return "kész";
          },
        ],
        ["ötödik fotó", () => m.uploadPhoto(E(), sales1, photoRequest(), url)],
        [
          "fotólista",
          async () => {
            const r = await m.photos(E(), 1, sales1);
            return {
              count: r.photos.length,
              types: r.photos.map((p: { content_type: string }) => p.content_type),
            };
          },
        ],
        [
          "törlés: hibás azonosító",
          () => m.removePhoto(E(), sales1, { propertyId: 1, photoId: 5 }),
        ],
        [
          "törlés: nemlétező",
          () => m.removePhoto(E(), sales1, { propertyId: 1, photoId: "nincs" }),
        ],
        [
          "törlés",
          async () => {
            const first = (await m.photos(E(), 1, sales1)).photos[0];
            return m.removePhoto(E(), sales1, { propertyId: 1, photoId: first.id });
          },
        ],
        [
          "lista miniatűrrel",
          async () => {
            const l = await m.listProperties(E(), sales1, new URLSearchParams());
            return { thumb: !!l.properties[0].thumbnail };
          },
        ],
      ];
    };
    const { out, tables } = await transcript(make);
    expect(out.next).toEqual(out.legacy);
    expect(tables.next).toEqual(tables.legacy);
    expect((tables.next as { photos: unknown[] }).photos).toHaveLength(3);
  });
});

import { validateProperty as validate } from "@crm/domain";
