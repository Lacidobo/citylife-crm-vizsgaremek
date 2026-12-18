import { env } from "cloudflare:workers";
import type { StatementProvider } from "@crm/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { call, resetAll } from "./helpers";
import {
  seedTestProvider,
  TEST_SERVICE_PROVIDER,
  TEST_STATEMENT_PROVIDER,
} from "./provider-fixtures";

beforeEach(async () => {
  await resetAll();
  await seedTestProvider();
});
const jrProfile = {
  legalForm: "ev",
  legalName: "Szilágyi László jr.",
  address: "",
  taxNumber: "",
  registrationNumber: "",
  statisticalNumber: "",
  registeredAt: "",
  state: "Tesztprofil",
  addressEffectiveFrom: "",
  privacyUrl: "",
};
const image = `data:image/png;base64,${btoa("preview-image")}`;
const page = () => {
  const bytes = new Uint8Array(200).fill(1);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  return {
    dataUrl: `data:image/jpeg;base64,${btoa(String.fromCharCode(...bytes))}`,
    width: 1240,
    height: 1754,
  };
};
const create = (extra: Record<string, unknown> = {}) => ({
  standalone: true,
  documentId: "CL-MEG-2026-200001",
  customerName: "Teszt Ügyfél",
  providerUserId: "sales1",
  provider: TEST_STATEMENT_PROVIDER,
  projects: [{ name: "Lakás", url: "https://ingatlan.com/123", previewDataUrl: image }],
  pages: [page()],
  ...extra,
});
const draft = (user: string, body: Record<string, unknown>) =>
  call("/api/viewing-statements", user, { method: "PUT", body });
const finish = (user: string, body: Record<string, unknown>) =>
  call("/api/viewing-statements", user, { body });

describe("személyes megtekintési sablonok", () => {
  it("Jr. hiányos profilja kiválasztható és menthető piszkozatként, véglegesítésre nem használható", async () => {
    await env.DB.prepare(
      "INSERT INTO crm_users(id,name,email,role,active,service_provider_json) VALUES(?,?,?,'sales',1,?)",
    )
      .bind(
        "szilagyi-laszlo-jr",
        "Szilágyi László jr.",
        "jr@example.test",
        JSON.stringify(jrProfile),
      )
      .run();
    const options = (await (
      await call("/api/viewing-statements/providers", "szilagyi-laszlo-jr")
    ).json()) as {
      providers: { userId: string; profile: StatementProvider; issues: string[] }[];
    };
    const choice = options.providers[0]!;
    expect(choice.userId).toBe("szilagyi-laszlo-jr");
    expect(choice.issues).toContain("adószám");
    expect(
      (
        await draft("szilagyi-laszlo-jr", {
          standalone: true,
          customerName: "Teszt ügyfél",
          projects: ["Lakás"],
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await finish(
          "szilagyi-laszlo-jr",
          create({ providerUserId: choice.userId, provider: choice.profile }),
        )
      ).status,
    ).toBe(400);
  });

  it("csak a BOSS választhat más munkatársat; a többi admin saját EV-vel dolgozik", async () => {
    const own = (await (await call("/api/viewing-statements/providers", "admin1")).json()) as {
      providers: { userId: string }[];
    };
    expect(own.providers.map((p) => p.userId)).toEqual(["admin1"]);
    expect(
      (
        await draft("admin1", {
          standalone: true,
          providerUserId: "sales1",
          customerName: "Ügyfél",
          projects: ["Lakás"],
        })
      ).status,
    ).toBe(403);
    const bossOptions = (await (
      await call("/api/viewing-statements/providers", "admin1", { env: { CRM_BOSS_ID: "admin1" } })
    ).json()) as { providers: { userId: string }[] };
    expect(bossOptions.providers.some((p) => p.userId === "sales1")).toBe(true);
    expect(
      (
        await call("/api/viewing-statements", "admin1", {
          method: "PUT",
          body: {
            standalone: true,
            providerUserId: "sales1",
            customerName: "Ügyfél",
            projects: ["Lakás"],
          },
          env: { CRM_BOSS_ID: "admin1" },
        })
      ).status,
    ).toBe(200);
  });

  it("a négy megadott EV saját adatai és szövege; a vezetőnél Kft. és city-life-os e-mail", async () => {
    const records = [
      {
        id: "szilagyi-tunde",
        email: "szilagyi.tunde@city-life.hu",
        profile: {
          legalForm: "ev",
          legalName: "Szilágyiné Fekete Tünde Erzsébet",
          address: "4025 Debrecen, Példa utca 1., Magyarország",
          taxNumber: "11111111-1-29",
          registrationNumber: "10000001",
          statisticalNumber: "11111111683123109",
          registeredAt: "2018-06-01",
          state: "Működő",
          addressEffectiveFrom: "2022-08-31",
          privacyUrl: "",
        },
      },
      {
        id: "szilagyi-varga-anna",
        email: "varga.anna@city-life.hu",
        profile: {
          legalForm: "ev",
          legalName: "Szilágyi-Varga Anna",
          address: "4025 Debrecen, Minta utca 2., 1. emelet, 3. ajtó, Magyarország",
          taxNumber: "22222222-1-29",
          registrationNumber: "10000002",
          statisticalNumber: "22222222683123109",
          registeredAt: "2024-08-28",
          state: "Működő",
          addressEffectiveFrom: "2026-02-11",
          privacyUrl: "",
        },
      },
      {
        id: "feher-aniko",
        email: "feher.aniko@city-life.hu",
        profile: {
          legalForm: "ev",
          legalName: "Fehér Anikó",
          address: "4225 Debrecen, Teszt utca 5., Magyarország",
          taxNumber: "33333333-1-29",
          registrationNumber: "10000003",
          statisticalNumber: "33333333683123109",
          registeredAt: "2024-02-02",
          state: "Működő",
          addressEffectiveFrom: "2024-02-02",
          privacyUrl: "",
        },
      },
      {
        id: "molnar-aniko",
        email: "molnar.aniko@city-life.hu",
        profile: {
          legalForm: "ev",
          legalName: "Molnár Anikó",
          address: "4032 Debrecen, Próba utca 6., Magyarország",
          taxNumber: "44444444-1-29",
          registrationNumber: "10000004",
          statisticalNumber: "44444444662223109",
          registeredAt: "2014-05-09",
          state: "Működő",
          addressEffectiveFrom: "2014-05-09",
          privacyUrl: "",
        },
      },
      {
        id: "szilagyi-laszlo",
        email: "szilagyi.laszlo@city-life.hu",
        profile: {
          legalForm: "company",
          legalName: "Példa Ingatlan Kft.",
          address: "4025 Debrecen, Példa utca 1., Magyarország",
          taxNumber: "55555555-2-09",
          registrationNumber: "",
          statisticalNumber: "",
          registeredAt: "",
          state: "Működő",
          addressEffectiveFrom: "",
          privacyUrl: "https://city-life.hu/adatvedelem/",
        },
      },
    ];
    for (const [index, record] of records.entries()) {
      const profile = {
        ...record.profile,
        privacyUrl:
          record.profile.privacyUrl || `https://city-life.hu/adatvedelem/${record.id}-ev/`,
      };
      await env.DB.prepare(
        "INSERT INTO crm_users(id,name,email,role,active,sender_email,official_phone,service_provider_json) VALUES(?,?,?,?,1,?,?,?)",
      )
        .bind(
          record.id,
          record.profile.legalName,
          `${record.id}@example.test`,
          record.id === "szilagyi-laszlo" ? "admin" : "sales",
          record.email,
          "+36301112222",
          JSON.stringify(profile),
        )
        .run();
      const options = (await (
        await call("/api/viewing-statements/providers", record.id)
      ).json()) as {
        providers: { userId: string; profile: StatementProvider }[];
      };
      const snapshot = options.providers.find((row) => row.userId === record.id)?.profile;
      expect(snapshot?.email).toBe(record.email);
      const response = await finish(
        record.id,
        create({
          documentId: `CL-MEG-2026-${String(210001 + index)}`,
          providerUserId: record.id,
          provider: snapshot,
        }),
      );
      expect(response.status).toBe(200);
      const row = await env.DB.prepare(
        "SELECT statement_text,provider_snapshot_json FROM crm_viewing_statements WHERE document_id=?",
      )
        .bind(`CL-MEG-2026-${String(210001 + index)}`)
        .first<{ statement_text: string; provider_snapshot_json: string }>();
      expect(row?.statement_text).toContain(record.profile.legalName);
      expect(JSON.parse(row?.provider_snapshot_json || "{}").taxNumber).toBe(
        record.profile.taxNumber,
      );
      if (record.profile.legalForm === "ev")
        expect(row?.statement_text).not.toMatch(/Példa Ingatlan|Kft\./);
      else expect(row?.statement_text).toContain("Példa Ingatlan Kft.");
    }
  });

  it("hiányzó profil vagy saját adatvédelmi oldal nem válthat vissza a Kft.-re", async () => {
    await env.DB.prepare("UPDATE crm_users SET service_provider_json='' WHERE id='sales1'").run();
    expect((await finish("sales1", create())).status).toBe(400);
    const saved = await draft("sales1", {
      standalone: true,
      customerName: "Ügyfél",
      projects: ["Lakás"],
    });
    expect(saved.status).toBe(200);
    const row = await env.DB.prepare("SELECT statement_text FROM crm_viewing_statements").first<{
      statement_text: string;
    }>();
    expect(row?.statement_text).toBe("");
    await env.DB.prepare("UPDATE crm_users SET service_provider_json=? WHERE id='sales1'")
      .bind(JSON.stringify({ ...TEST_SERVICE_PROVIDER, privacyUrl: "" }))
      .run();
    const missing = await finish(
      "sales1",
      create({ provider: { ...TEST_STATEMENT_PROVIDER, privacyUrl: "" } }),
    );
    expect(missing.status).toBe(400);
    expect((await missing.json()) as { error: string }).toMatchObject({
      error: expect.stringContaining("adatvédelmi"),
    });
  });

  it("más közreműködő és módosított vagy elavult profil nem hamisítható a véglegesítésben", async () => {
    expect((await finish("sales1", create({ providerUserId: "sales2" }))).status).toBe(403);
    expect((await finish("sales1", create({ provider: undefined }))).status).toBe(409);
    expect(
      (
        await finish(
          "sales1",
          create({
            provider: { ...TEST_STATEMENT_PROVIDER, legalName: "Másik szolgáltató" },
          }),
        )
      ).status,
    ).toBe(409);
    await env.DB.prepare(
      "UPDATE crm_users SET official_phone='+36309999999' WHERE id='sales1'",
    ).run();
    expect((await finish("sales1", create())).status).toBe(409);
    expect((await env.DOCUMENTS.list()).objects).toHaveLength(0);
  });

  it("a végleges PDF és szolgáltatói állapot későbbi profilmódosításkor is megmarad", async () => {
    const response = await finish("sales1", create());
    const { statement } = (await response.json()) as { statement: { id: number } };
    const before = await (
      await call(`/api/viewing-statements/pdf?id=${statement.id}`, "sales1")
    ).arrayBuffer();
    await env.DB.prepare(
      "UPDATE crm_users SET service_provider_json='',sender_email='changed@city-life.hu' WHERE id='sales1'",
    ).run();
    const after = await (
      await call(`/api/viewing-statements/pdf?id=${statement.id}`, "sales1")
    ).arrayBuffer();
    expect(new Uint8Array(after)).toEqual(new Uint8Array(before));
    const row = await env.DB.prepare(
      "SELECT provider_snapshot_json FROM crm_viewing_statements WHERE id=?",
    )
      .bind(statement.id)
      .first<{ provider_snapshot_json: string }>();
    expect(JSON.parse(row?.provider_snapshot_json || "{}")).toEqual(TEST_STATEMENT_PROVIDER);
  });

  it("a profil admin által szerkeszthető és naplózott; értékesítő nem szerkesztheti és nem állíthat be Kft.-t", async () => {
    const body = {
      action: "update_user",
      userId: "sales1",
      name: "Eladó Egy",
      email: "sales1@example.test",
      role: "sales",
      active: true,
      serviceProvider: { ...TEST_SERVICE_PROVIDER, legalName: "Módosított EV" },
    };
    expect((await call("/api/admin/users", "sales1", { body })).status).toBe(403);
    expect((await call("/api/admin/users", "admin1", { body })).status).toBe(200);
    const row = await env.DB.prepare(
      "SELECT service_provider_json FROM crm_users WHERE id='sales1'",
    ).first<{ service_provider_json: string }>();
    expect(JSON.parse(row?.service_provider_json || "{}").legalName).toBe("Módosított EV");
    expect(
      (
        await call("/api/admin/users", "admin1", {
          body: { ...body, serviceProvider: { ...TEST_SERVICE_PROVIDER, legalForm: "company" } },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/api/admin/users", "admin1", {
          body: {
            ...body,
            serviceProvider: { ...TEST_SERVICE_PROVIDER, privacyUrl: "https://example.test/" },
          },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM crm_admin_events WHERE action='user_update'",
        ).first<{ n: number }>()
      )?.n,
    ).toBe(1);
  });
});
