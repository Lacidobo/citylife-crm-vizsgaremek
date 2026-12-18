import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { call, post, resetAll } from "./helpers";

const flags = JSON.stringify({
  fresh_meat: {
    enabled: true,
    userIds: ["admin1", "sales1", "sales2"],
    colleagueAccess: true,
    notifications: "preview",
  },
});
const on = { CRM_FEATURE_FLAGS: flags };
const fm = (user: string, body: Record<string, unknown>, e: Record<string, unknown> = on) =>
  call("/api/fresh-meat", user, { body, env: e });
const prop = (over: Record<string, unknown> = {}) => ({
  propertyType: "Lakás",
  city: "Debrecen",
  price: "45",
  area: "60",
  rooms: "2",
  ...over,
});

beforeEach(async () => {
  await resetAll();
  await env.DB.prepare(
    "INSERT INTO crm_leads (id, name, phone, owner_id, owner_name, created_by_id, created_by_name, property_type, city, min_budget, max_budget, min_area, room_count) VALUES (1,'Ügyfél Egy','+36300000001','sales2','E','sales2','E','Lakás','Debrecen','30','50','50','2')",
  ).run();
});

describe("/api/fresh-meat", () => {
  it("kapcsoló nélkül 403, bekapcsolva capabilities", async () => {
    expect((await call("/api/fresh-meat?capabilities=1", "sales1")).status).toBe(403);
    expect(
      (
        await call("/api/fresh-meat?capabilities=1", "sales1", {
          env: {
            CRM_FEATURE_FLAGS: JSON.stringify({
              fresh_meat: { enabled: true, userIds: ["sales2"] },
            }),
          },
        })
      ).status,
    ).toBe(403);
    expect(
      await (await call("/api/fresh-meat?capabilities=1", "sales1", { env: on })).json(),
    ).toMatchObject({
      enabled: true,
      viewer: { id: "sales1" },
      photosEnabled: true,
      notificationMode: "preview",
    });
    expect((await call("/api/fresh-meat", null, { env: on })).status).toBe(401);
  });
  it("mentés → keresés → lista → párosítás → ügyfélkártya", async () => {
    const saved = await fm("sales1", {
      action: "save",
      property: prop(),
      requestKey: "route-key-001",
    });
    expect(saved.status).toBe(201);
    const body = (await saved.json()) as {
      property: { id: number };
      results: { active: { leadId: number; eligible: boolean }[] };
    };
    expect(body.results.active[0]).toMatchObject({ leadId: 1, eligible: true });
    const list = (await (await call("/api/fresh-meat", "sales1", { env: on })).json()) as {
      properties: { potentialCount: number }[];
    };
    expect(list.properties[0]?.potentialCount).toBe(1);
    const paired = await fm("sales1", { action: "pair", propertyId: body.property.id, leadId: 1 });
    expect(paired.status).toBe(200);
    expect(
      await (
        await fm("sales1", { action: "pair", propertyId: body.property.id, leadId: 1 })
      ).json(),
    ).toMatchObject({ duplicate: true });
    const match = await env.DB.prepare(
      "SELECT reference, source_category FROM crm_property_matches",
    ).first<Record<string, string>>();
    expect(match).toEqual({ reference: `FRESH-${body.property.id}`, source_category: "city_life" });
    const readOnly = (await (
      await call(`/api/fresh-meat?property=${body.property.id}`, "sales2", { env: on })
    ).json()) as { property: { readOnly: boolean } };
    expect(readOnly.property.readOnly).toBe(true);
    expect(
      (await call(`/api/fresh-meat?property=${body.property.id}`, "admin1", { env: on })).status,
    ).toBe(403); // a canViewAll nem ad ingatlan-hozzáférést
    const card = (await (
      await call("/api/fresh-meat?customer=1", "sales2", { env: on })
    ).json()) as { customer: { name: string } };
    expect(card.customer.name).toBe("Ügyfél Egy");
  });
  it("hibák: tartalomtípus, méret, JSON, ismeretlen művelet, hibás azonosító", async () => {
    expect(
      (
        await call("/api/fresh-meat", "sales1", {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          env: on,
        })
      ).status,
    ).toBe(415);
    expect(
      (
        await call("/api/fresh-meat", "sales1", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          env: on,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/api/fresh-meat", "sales1", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": "999999" },
          env: on,
        })
      ).status,
    ).toBe(413);
    expect((await fm("sales1", { action: "nincs" })).status).toBe(400);
    expect((await call("/api/fresh-meat?property=0", "sales1", { env: on })).status).toBe(400);
    expect((await call("/api/fresh-meat?property=999", "sales1", { env: on })).status).toBe(404);
    const dup = await fm("sales1", {
      action: "save",
      property: prop({ sellerName: "Ügyfél Egy", sellerPhone: "+36300000001" }),
      requestKey: "route-key-002",
    });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { candidates: unknown[] }).candidates).toHaveLength(1);
  });
  it("fotó: feltöltés, lekérés, jogosultság", async () => {
    const id = (
      (await (
        await fm("sales1", { action: "save", property: prop(), requestKey: "route-key-003" })
      ).json()) as { property: { id: number } }
    ).property.id;
    const png = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0,
      0, 0,
    ]);
    const up = await app.request(
      `http://localhost/api/fresh-meat/photos?property=${id}`,
      {
        method: "POST",
        headers: {
          Cookie: "__crm_synthetic_user=sales1",
          Origin: "http://localhost",
          "Content-Type": "image/png",
        },
        body: png,
      },
      { ...env, ...on },
    );
    expect(up.status).toBe(201);
    const photoId = ((await up.json()) as { id: string }).id;
    const got = await call(`/api/fresh-meat/photo/${photoId}`, "sales1", { env: on });
    expect(got.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(png);
    expect((await call(`/api/fresh-meat/photo/${photoId}`, "sales2", { env: on })).status).toBe(
      403,
    );
    expect((await call("/api/fresh-meat/photo/nem-uuid", "sales1", { env: on })).status).toBe(404);
  });
  it("ajánlat (PDF-adatok): telefonszám nélkül 409 + kód, utána kitölt; idegen és piszkozaton kívüli tiltva", async () => {
    const id = (
      (await (
        await fm("sales1", {
          action: "save",
          property: prop({ description: "Szép" }),
          requestKey: "route-key-004",
        })
      ).json()) as { property: { id: number } }
    ).property.id;
    const noPhone = await call(`/api/fresh-meat?offer=${id}`, "sales1", { env: on });
    expect(noPhone.status).toBe(409);
    expect(await noPhone.json()).toMatchObject({
      code: "CONTACT_PHONE_UNCONFIGURED",
      error: expect.stringContaining("létrehozó"), // a hiányzó szám a létrehozóé, nem „a felelősé”
    });
    await env.DB.prepare(
      "UPDATE crm_users SET official_phone = '+36 1 000 0009' WHERE id = 'sales1'",
    ).run();
    const ok = (await (
      await call(`/api/fresh-meat?offer=${id}`, "sales1", { env: on })
    ).json()) as { offer: { offerCode: string; price: string; contact: { phone: string } } };
    expect(ok.offer).toMatchObject({
      offerCode: `FM-000${id}`,
      price: "45 000 000 Ft",
      // A kapcsolattartó az ingatlant létrehozó munkatárs (név, e-mail, hivatalos telefonszám).
      contact: { name: "Eladó Egy", email: "sales1@example.test", phone: "+36 1 000 0009" },
    });
    expect((await call(`/api/fresh-meat?offer=${id}`, "admin1", { env: on })).status).toBe(403);
    await env.DB.prepare("UPDATE crm_fresh_properties SET status = 'archived'").run();
    expect((await call(`/api/fresh-meat?offer=${id}`, "sales1", { env: on })).status).toBe(409);
  });
});

describe("vevői védőréteg az /api/crm útvonalon (kapcsolótól függetlenül)", () => {
  it("azonosító nélkül, nemlétező és idegen ügyfélre a régi hibák", async () => {
    const noId = await post("sales1", { action: "update_lead" });
    expect([noId.status, ((await noId.json()) as { error: string }).error]).toEqual([
      400,
      "Érvénytelen azonosító.",
    ]);
    const missing = await post("sales1", { action: "update_lead", leadId: 999 });
    expect([missing.status, ((await missing.json()) as { error: string }).error]).toEqual([
      403,
      "Ehhez az ügyfélkartonhoz nincs jogosultságod.",
    ]);
    expect(
      (
        await post("sales1", {
          action: "create_match",
          leadId: 1,
          sourceCategory: "private",
          title: "T",
        })
      ).status,
    ).toBe(403); // idegen ügyfél
    expect(
      (
        await post("sales2", {
          action: "create_match",
          leadId: 1,
          sourceCategory: "private",
          title: "T",
        })
      ).status,
    ).toBe(201);
  });
  it("nem vevő ügyfélnél a keresés tiltott, az igény módosítása csak megerősítéssel", async () => {
    await env.DB.prepare(
      "INSERT INTO crm_customer_roles (lead_id, seller, buyer, buying_ready, updated_at) VALUES (1,1,0,0,'x')",
    ).run();
    const blocked = await post("sales2", {
      action: "create_match",
      leadId: 1,
      sourceCategory: "private",
      title: "T",
    });
    expect(blocked.status).toBe(409);
    const edit = await post("sales2", { action: "update_lead", leadId: 1, city: "Pécs" });
    expect(edit.status).toBe(409);
    expect(((await edit.json()) as { error: string }).error).toMatch(/vevői szerepkört/);
    await post("sales2", { action: "add_note", leadId: 1, body: "jegyzet" }); // nem érintett akció átmegy
    expect((await call("/api/phantom-properties?mode=matches&leadId=1", "sales2")).status).toBe(
      409,
    );
  });
  it("update_lead siker után a vevői készenlét újraszámolódik", async () => {
    await env.DB.prepare(
      "INSERT INTO crm_customer_roles (lead_id, seller, buyer, buying_ready, updated_at) VALUES (1,1,1,0,'x')",
    ).run();
    expect(
      (await post("sales2", { action: "update_lead", leadId: 1, note: "frissítés" })).status,
    ).toBe(200);
    expect(
      (
        await env.DB.prepare(
          "SELECT buying_ready FROM crm_customer_roles WHERE lead_id = 1",
        ).first<{ buying_ready: number }>()
      )?.buying_ready,
    ).toBe(1);
  });
});
