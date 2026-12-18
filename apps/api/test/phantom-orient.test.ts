import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, callForm, resetAll } from "./helpers";

beforeEach(resetAll);

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const form = (
  action: string,
  payload: Record<string, unknown>,
  extra: Record<string, string> = {},
  file?: File,
) => {
  const f = new FormData();
  f.set("action", action);
  f.set("payload", JSON.stringify(payload));
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  if (file) f.set("image", file);
  return f;
};
type Listing = {
  properties: {
    id: number;
    internalCode: string;
    status: string;
    canEdit: boolean;
    imageUrl: string;
    ownerPhone: string;
  }[];
};
const valid = {
  city: "Debrecen",
  propertyType: "Lakás",
  transactionType: "sale",
  status: "active",
  price: "45000000",
  ownerEmail: "o@example.test",
};

describe("/api/phantom-properties", () => {
  it("piszkozat → aktiválás → módosítás, kód és esemény-napló, jogosultság", async () => {
    const draft = await callForm(
      "/api/phantom-properties",
      "sales1",
      form("create_draft", { city: "Debrecen" }),
    );
    expect(draft.status).toBe(200);
    const created = ((await draft.json()) as Listing).properties[0];
    expect(created).toMatchObject({ internalCode: "F-0001", status: "draft", canEdit: true });
    const id = String(created?.id);

    const wrong = await callForm(
      "/api/phantom-properties",
      "sales1",
      form("update", valid, { id }),
    ); // piszkozatot nem lehet 'update'-tel
    expect(wrong.status).toBe(409);
    const noType = await callForm(
      "/api/phantom-properties",
      "sales1",
      form("activate", { city: "Debrecen" }, { id }),
    );
    expect(noType.status).toBe(400);
    expect(((await noType.json()) as { error: string }).error).toMatch(
      /Válaszd ki|kötelező|Aktiváláshoz/,
    );
    expect(
      (await callForm("/api/phantom-properties", "sales2", form("activate", valid, { id }))).status,
    ).toBe(403);

    expect(
      (await callForm("/api/phantom-properties", "sales1", form("activate", valid, { id }))).status,
    ).toBe(200);
    const updated = await callForm(
      "/api/phantom-properties",
      "sales1",
      form("update", { ...valid, price: "46 M", status: "paused" }, { id }),
    );
    expect(((await updated.json()) as Listing).properties[0]).toMatchObject({ status: "paused" });
    const events = (
      await env.DB.prepare("SELECT kind FROM crm_phantom_property_events ORDER BY id").all<{
        kind: string;
      }>()
    ).results.map((e) => e.kind);
    expect(events).toEqual(["draft_created", "activated", "status_changed"]);
    expect((await callForm("/api/phantom-properties", "sales1", form("nincs", {}))).status).toBe(
      400,
    );
  });
  it("létrehozás képpel: R2-be kerül, a kép lekérhető; rossz típus és nagy méret elutasítva; csere törli a régit", async () => {
    const png = new File([PNG], "elol.png", { type: "image/png" });
    const res = await callForm("/api/phantom-properties", "sales1", form("create", valid, {}, png));
    expect(res.status).toBe(201);
    const property = ((await res.json()) as Listing).properties[0];
    expect(property?.imageUrl).toContain("mode=image");
    const image = await call(`/api/phantom-properties?mode=image&id=${property?.id}`, "sales2");
    expect(image.status).toBe(200);
    expect(image.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);

    const gif = new File([PNG], "x.gif", { type: "image/gif" });
    const bad = await callForm("/api/phantom-properties", "sales1", form("create", valid, {}, gif));
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/Csak JPG/);
    const big = new File([new Uint8Array(8 * 1024 * 1024 + 1)], "n.png", { type: "image/png" });
    expect(
      (
        (await (
          await callForm("/api/phantom-properties", "sales1", form("create", valid, {}, big))
        ).json()) as { error: string }
      ).error,
    ).toMatch(/8 MB/);

    const oldKey = (
      await env.DB.prepare("SELECT image_object_key AS k FROM crm_phantom_properties WHERE id = ?")
        .bind(property?.id)
        .first<{ k: string }>()
    )?.k as string;
    const replaced = await callForm(
      "/api/phantom-properties",
      "sales1",
      form(
        "replace_image",
        {},
        { id: String(property?.id) },
        new File([PNG], "uj.png", { type: "image/png" }),
      ),
    );
    expect(replaced.status).toBe(200);
    expect(await env.DOCUMENTS?.get(oldKey)).toBeNull();
    expect(
      (
        await callForm(
          "/api/phantom-properties",
          "sales1",
          form("replace_image", {}, { id: String(property?.id) }),
        )
      ).status,
    ).toBe(400); // kép nélkül
  });
  it("aktualitás-igazolás csak a kezelőnek/adminnak; az ellenőrzés frissíti az időt", async () => {
    const id = (
      (await (
        await callForm("/api/phantom-properties", "sales1", form("create", valid))
      ).json()) as Listing
    ).properties[0]?.id;
    await env.DB.prepare(
      "UPDATE crm_phantom_properties SET last_checked_at = '2000-01-01T00:00:00Z' WHERE id = ?",
    )
      .bind(id)
      .run();
    expect(
      (
        (await (await call("/api/phantom-properties", "sales1")).json()) as {
          properties: { needsCheck: boolean }[];
        }
      ).properties[0]?.needsCheck,
    ).toBe(true);
    expect(
      (await call("/api/phantom-properties", "sales2", { body: { action: "check", id } })).status,
    ).toBe(403);
    expect(
      (await call("/api/phantom-properties", "sales1", { body: { action: "check", id } })).status,
    ).toBe(200);
    expect(
      (
        (await (await call("/api/phantom-properties", "sales1")).json()) as {
          properties: { needsCheck: boolean }[];
        }
      ).properties[0]?.needsCheck,
    ).toBe(false);
    expect(
      (await call("/api/phantom-properties", "sales1", { body: { action: "check", id: 999 } }))
        .status,
    ).toBe(404);
  });
  it("ügyfélhez illesztés: csak aktív és illő; láthatatlan ügyfélhez 404", async () => {
    const lead = await call("/api/crm", "sales1", {
      body: {
        action: "create_lead",
        name: "Kiss",
        propertyType: "Lakás",
        city: "Debrecen",
        maxBudget: "50",
      },
    });
    const leadId = ((await lead.json()) as { leads: { id: number }[] }).leads[0]?.id;
    await callForm("/api/phantom-properties", "sales1", form("create", valid)); // 45 M, aktív, Debrecen → illik
    await callForm(
      "/api/phantom-properties",
      "sales1",
      form("create", { ...valid, price: "80000000" }),
    ); // túl drága
    await callForm("/api/phantom-properties", "sales1", form("create_draft", valid)); // piszkozat
    const res = await call(`/api/phantom-properties?mode=matches&leadId=${leadId}`, "sales1");
    const matches = ((await res.json()) as { matches: { internalCode: string; reason: string }[] })
      .matches;
    expect(matches.map((m) => m.internalCode)).toEqual(["F-0001"]);
    expect(matches[0]?.reason).toMatch(/^Aktív belső kínálat/);
    expect(
      (await call(`/api/phantom-properties?mode=matches&leadId=${leadId}`, "sales2")).status,
    ).toBe(403); // idegen ügyfél: a vevői védőréteg (mint a régi rendszerben)
    expect((await call("/api/phantom-properties?mode=matches&leadId=abc", "sales1")).status).toBe(
      400,
    );
  });
  it("ajánlati adatok: hivatalos telefon nélkül 409, utána kitölti; ár formázása; piszkozat/inaktív tiltva", async () => {
    await callForm(
      "/api/phantom-properties",
      "sales1",
      form("create", { ...valid, price: "45000000" }),
    );
    expect((await call("/api/phantom-properties/offer", "sales1")).status).toBe(400);
    expect((await call("/api/phantom-properties/offer?code=F-9999", "sales1")).status).toBe(404);
    const noPhone = await call("/api/phantom-properties/offer?code=f-0001", "sales1");
    expect(noPhone.status).toBe(409);
    await env.DB.prepare(
      "UPDATE crm_users SET official_phone = '+36 1 000 0000' WHERE id = 'sales1'",
    ).run();
    const ok = (await (
      await call("/api/phantom-properties/offer?code=F-0001", "sales2")
    ).json()) as {
      offer: { price: string; contact: { name: string; phone: string; email: string } };
    };
    expect(ok.offer.price).toBe("45 000 000 Ft");
    expect(ok.offer.contact).toEqual({
      name: "Eladó Egy",
      phone: "+36 1 000 0000",
      email: "", // nem @city-life.hu cím nem kerülhet az ügyfélnek szóló ajánlatra
    });
    await env.DB.prepare(
      "UPDATE crm_users SET email = 'sales1@city-life.hu' WHERE id = 'sales1'",
    ).run();
    const official = (await (
      await call("/api/phantom-properties/offer?code=F-0001", "sales2")
    ).json()) as { offer: { contact: { email: string } } };
    expect(official.offer.contact.email).toBe("sales1@city-life.hu");
    await env.DB.prepare("UPDATE crm_phantom_properties SET status = 'sold'").run();
    expect(
      (
        (await (await call("/api/phantom-properties/offer?code=F-0001", "sales1")).json()) as {
          error: string;
        }
      ).error,
    ).toMatch(/csak aktív ingatlanhoz/);
    await env.DB.prepare("UPDATE crm_phantom_properties SET status = 'draft'").run();
    expect(
      (
        (await (await call("/api/phantom-properties/offer?code=F-0001", "sales1")).json()) as {
          error: string;
        }
      ).error,
    ).toMatch(/előbb aktiválni/);
  });
});

describe("/api/orient-available-units", () => {
  const seed = async () => {
    await env.DB.prepare(
      "INSERT INTO crm_orient_units (id, building, code, floor, status, area_sqm, terrace_sqm, total_sqm, price) VALUES ('A-T9-01','A','T9-01','9','available','76,69','16,28','84,83','89 071 500 Ft'), ('B-L2-03','B','L2-03','2','available','60,03','16,40','68,23','71 641 500 Ft'), ('B-L10-01','B','L10-01','10','available','1','1','1','1')",
    ).run();
  };
  const act = (user: string, action: string, unitId: string) =>
    call("/api/orient-available-units", user, { body: { action, unitId } });
  type Units = { units: { id: string; status: string; reservedById: string; soldById: string }[] };
  beforeEach(async () => {
    await seed();
  });

  it("lista: épület szerint, azon belül a kód számsorrendje (L2 < L10)", async () => {
    const data = (await (await call("/api/orient-available-units", "sales1")).json()) as Units;
    expect(data.units.map((u) => u.id)).toEqual(["A-T9-01", "B-L2-03", "B-L10-01"]);
  });
  it("foglalás → eladva → visszavonás; naplóbejegyzések; más foglalását nem módosíthatja", async () => {
    expect(
      ((await (await act("sales1", "reserve", "B-L2-03")).json()) as Units).units.find(
        (u) => u.id === "B-L2-03",
      ),
    ).toMatchObject({ status: "reserved", reservedById: "sales1" });
    expect(
      ((await (await act("sales2", "reserve", "B-L2-03")).json()) as { error: string }).error,
    ).toMatch(/lefoglalta/);
    expect((await act("sales2", "sell", "B-L2-03")).status).toBe(403);
    expect((await act("sales2", "release", "B-L2-03")).status).toBe(403);
    expect((await act("sales1", "sell", "A-T9-01")).status).toBe(409); // nem foglalt
    expect(
      ((await (await act("sales1", "sell", "B-L2-03")).json()) as Units).units.find(
        (u) => u.id === "B-L2-03",
      ),
    ).toMatchObject({ status: "sold", soldById: "sales1" });
    expect((await act("sales1", "release", "B-L2-03")).status).toBe(409); // eladottat csak admin vonhat vissza
    expect((await act("admin1", "release", "B-L2-03")).status).toBe(200);
    expect((await act("sales1", "nincs", "B-L2-03")).status).toBe(400);
    expect((await act("sales1", "reserve", "nincs")).status).toBe(404);
    const log = (
      await env.DB.prepare(
        "SELECT previous_status AS p, new_status AS n FROM crm_orient_unit_events ORDER BY id",
      ).all<{ p: string; n: string }>()
    ).results;
    expect(log).toEqual([
      { p: "available", n: "reserved" },
      { p: "reserved", n: "sold" },
      { p: "sold", n: "available" },
    ]);
  });
  it("egyidejű foglalás: pontosan egy kolléga nyer", async () => {
    const results = await Promise.all(
      ["sales1", "sales2", "lead-mgr", "admin1"].map((u) => act(u, "reserve", "A-T9-01")),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    const events = await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_orient_unit_events").first<{
      n: number;
    }>();
    expect(events?.n).toBe(1);
  });
});
