import { env } from "cloudflare:workers";
import { type ProjectColumn, projectColumns } from "@crm/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { projectSlug } from "../src/services/projects";
import { call, ORIGIN, resetAll } from "./helpers";

beforeEach(resetAll);

const PDF = new TextEncoder().encode("%PDF-1.4\n%âãÏÓ\n");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type Unit = {
  id: string;
  code: string;
  building: string;
  status: string;
  price: string;
  floorPlanUrl: string;
  floorPlanType: string;
};
type ProjectView = {
  project: {
    columns: ProjectColumn[] | null;
    id: string;
    name: string;
    description: string;
    active: boolean;
    counts: { total: number };
  };
  units: Unit[];
};
type ProjectList = { projects: { id: string; name: string; active: boolean }[] };

const unit = (code: string, extra: Record<string, string> = {}) => ({
  building: "A",
  code,
  floor: "1",
  areaSqm: "50",
  terraceSqm: "10",
  totalSqm: "55",
  price: "55 000 000 Ft",
  ...extra,
});

async function newProject(name = "Nagyerdő Lakópark") {
  const res = await call("/api/projects", "admin1", { body: { name, description: "Átadás 2027" } });
  expect(res.status).toBe(200);
  return ((await res.json()) as ProjectView).project.id;
}

const floorPlan = (user: string, path: string, bytes?: Uint8Array, method = "PUT") =>
  app.request(
    `${ORIGIN}${path}`,
    {
      method,
      headers: { Cookie: `__crm_synthetic_user=${user}`, Origin: ORIGIN },
      body: bytes,
    },
    env,
  );

describe("/api/projects", () => {
  it("azonosító a névből: ékezet nélkül, kötőjellel", () => {
    expect(projectSlug("Orient Park II. ütem")).toBe("orient-park-ii-utem");
    expect(projectSlug("  !!  ")).toBe("projekt");
  });

  it("admin projektet hoz létre; az azonos név külön azonosítót kap; sales nem hozhat létre", async () => {
    expect(await newProject()).toBe("nagyerdo-lakopark");
    expect(await newProject()).toBe("nagyerdo-lakopark-2");
    expect((await call("/api/projects", "sales1", { body: { name: "X" } })).status).toBe(403);
    expect((await call("/api/projects", "admin1", { body: { name: " " } })).status).toBe(400);
    const list = (await (await call("/api/projects", "sales1")).json()) as ProjectList;
    expect(list.projects.map((p) => p.id)).toEqual(["nagyerdo-lakopark", "nagyerdo-lakopark-2"]);
    const log = await env.DB.prepare(
      "SELECT action FROM crm_admin_events WHERE action = 'project.create'",
    ).all();
    expect(log.results).toHaveLength(2);
  });

  it("archivált projekt: munkatárs nem látja, admin igen; csak üres projekt törölhető", async () => {
    const id = await newProject();
    await call(`/api/projects/${id}/units`, "admin1", { body: { unit: unit("A1") } });
    const archived = await call(`/api/projects/${id}`, "admin1", {
      method: "PATCH",
      body: { active: false, name: "Nagyerdő (lezárt)" },
    });
    expect(((await archived.json()) as ProjectView).project).toMatchObject({
      active: false,
      name: "Nagyerdő (lezárt)",
      description: "Átadás 2027",
    });
    expect(
      ((await (await call("/api/projects", "sales1")).json()) as ProjectList).projects,
    ).toEqual([]);
    expect((await call(`/api/projects/${id}`, "sales1")).status).toBe(404);
    expect((await call(`/api/projects/${id}`, "admin1")).status).toBe(200);

    expect((await call(`/api/projects/${id}`, "admin1", { method: "DELETE" })).status).toBe(409);
    const [only] = ((await (await call(`/api/projects/${id}`, "admin1")).json()) as ProjectView)
      .units;
    await call(`/api/projects/${id}/units/${only?.id}`, "admin1", { method: "DELETE" });
    expect((await call(`/api/projects/${id}`, "sales1", { method: "DELETE" })).status).toBe(403);
    expect((await call(`/api/projects/${id}`, "admin1", { method: "DELETE" })).status).toBe(200);
    expect((await call(`/api/projects/${id}`, "admin1")).status).toBe(404);
  });

  it("lakások: egy és több felvétele, kódütközés, szerkesztés, törlés – csak admin", async () => {
    const id = await newProject();
    const path = `/api/projects/${id}/units`;
    expect((await call(path, "sales1", { body: { unit: unit("A1") } })).status).toBe(403);
    const one = (await (
      await call(path, "admin1", { body: { unit: unit("A1") } })
    ).json()) as ProjectView;
    expect(one.units).toMatchObject([{ code: "A1", status: "available", price: "55 000 000 Ft" }]);

    const messy = (await (
      await call(`/api/projects/${await newProject("Számteszt")}/units`, "admin1", {
        body: {
          unit: unit("N1", {
            areaSqm: "76.7 m²",
            terraceSqm: "",
            totalSqm: "76,70",
            price: "89071500",
          }),
        },
      })
    ).json()) as ProjectView;
    expect(messy.units.find((u) => u.code === "N1")).toMatchObject({
      areaSqm: "76,70",
      terraceSqm: "",
      price: "89 071 500 Ft",
    });
    const junk = await call(`/api/projects/${id}/units`, "admin1", {
      body: { unit: unit("N2", { price: "kb 50 millió" }) },
    });
    expect(junk.status).toBe(400);
    expect(((await junk.json()) as { error: string }).error).toMatch(/ár csak szám/);

    const dup = await call(path, "admin1", { body: { units: [unit("B1"), unit("A1")] } });
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as { error: string }).error).toMatch(/A1 lakáskód/);
    const missing = await call(path, "admin1", { body: { units: [unit("B1"), unit("")] } });
    expect(((await missing.json()) as { error: string }).error).toMatch(/^2\. sor: .*lakáskód/);

    const many = (await (
      await call(path, "admin1", { body: { units: [unit("B1"), unit("B2", { building: "B" })] } })
    ).json()) as ProjectView;
    expect(many.units.map((u) => u.code)).toEqual(["A1", "B1", "B2"]);
    expect(many.project.counts.total).toBe(3);

    const target = many.units.find((u) => u.code === "B2");
    const edited = await call(`${path}/${target?.id}`, "admin1", {
      method: "PATCH",
      body: unit("B2", { building: "B", price: "60 000 000 Ft" }),
    });
    expect(((await edited.json()) as ProjectView).units.find((u) => u.code === "B2")).toMatchObject(
      {
        price: "60 000 000 Ft",
      },
    );
    expect(
      (await call(`${path}/${target?.id}`, "admin1", { method: "PATCH", body: unit("A1") })).status,
    ).toBe(400);
    expect(
      (await call(`${path}/${target?.id}`, "sales1", { method: "PATCH", body: unit("B9") })).status,
    ).toBe(403);
    // Más projekt lakását ezen az úton nem lehet módosítani.
    const other = await newProject("Másik");
    expect(
      (
        await call(`/api/projects/${other}/units/${target?.id}`, "admin1", {
          method: "PATCH",
          body: unit("Z1"),
        })
      ).status,
    ).toBe(404);

    const removed = await call(`${path}/${target?.id}`, "admin1", { method: "DELETE" });
    expect(((await removed.json()) as ProjectView).units.map((u) => u.code)).toEqual(["A1", "B1"]);
  });

  it("azonos lakáskód két projektben is lehet", async () => {
    const first = await newProject("Első");
    const second = await newProject("Második");
    for (const id of [first, second])
      expect(
        (await call(`/api/projects/${id}/units`, "admin1", { body: { unit: unit("A1") } })).status,
      ).toBe(200);
  });

  it("foglalás projekten belül; az Orient régi végpontja csak az Orient lakásait látja", async () => {
    const id = await newProject();
    const created = (await (
      await call(`/api/projects/${id}/units`, "admin1", { body: { unit: unit("A1") } })
    ).json()) as ProjectView;
    const unitId = created.units[0]?.id;
    const reserved = await call(`/api/projects/${id}/units/${unitId}/status`, "sales1", {
      body: { action: "reserve" },
    });
    expect(((await reserved.json()) as ProjectView).units[0]).toMatchObject({ status: "reserved" });
    expect(
      (
        await call(`/api/projects/orient/units/${unitId}/status`, "sales1", {
          body: { action: "release" },
        })
      ).status,
    ).toBe(404);
    const legacy = (await (await call("/api/orient-available-units", "sales1")).json()) as {
      units: unknown[];
    };
    expect(legacy.units).toEqual([]);
  });

  it("alaprajz: admin tölt fel (kép vagy PDF), bárki megnézheti, csere törli a régit", async () => {
    const id = await newProject();
    const created = (await (
      await call(`/api/projects/${id}/units`, "admin1", { body: { unit: unit("A1") } })
    ).json()) as ProjectView;
    const path = `/api/projects/${id}/units/${created.units[0]?.id}/floor-plan`;

    expect((await floorPlan("sales1", path, PDF)).status).toBe(403);
    expect((await floorPlan("admin1", path, new Uint8Array([1, 2, 3]))).status).toBe(415);
    const first = (await (await floorPlan("admin1", path, PDF)).json()) as ProjectView;
    expect(first.units[0]).toMatchObject({ floorPlanType: "application/pdf" });
    expect(first.units[0]?.floorPlanUrl).toMatch(new RegExp(`^${path}\\?v=`));

    const served = await call(path, "sales2");
    expect(served.status).toBe(200);
    expect(served.headers.get("Content-Type")).toBe("application/pdf");
    expect(served.headers.get("Content-Disposition")).toMatch(/A1_alaprajz\.pdf/);

    const second = (await (await floorPlan("admin1", path, PNG)).json()) as ProjectView;
    expect(second.units[0]?.floorPlanType).toBe("image/png");
    const { objects } = await env.DOCUMENTS.list({ prefix: `floorplans/${id}/` });
    expect(objects).toHaveLength(1);

    expect((await floorPlan("admin1", path, undefined, "DELETE")).status).toBe(200);
    expect((await call(path, "sales1")).status).toBe(404);
    expect((await env.DOCUMENTS.list({ prefix: `floorplans/${id}/` })).objects).toHaveLength(0);
  });
});

describe("projektenkénti oszlopbeállítások", () => {
  it("létrehozáskor és később menthető, projektenként külön; foglalás és adatok megmaradnak", async () => {
    const columns = projectColumns().map((c) => ({
      ...c,
      label: c.key === "code" ? "Parkoló száma" : c.label,
      visible: ["code", "status", "price"].includes(c.key),
    }));
    const response = await call("/api/projects", "admin1", { body: { name: "Parkolók", columns } });
    expect(response.status).toBe(200);
    const created = (await response.json()) as ProjectView;
    const id = created.project.id;
    expect(created.project.columns).toEqual(columns);
    const legacyId = await newProject("Lakások");
    const legacy = (await (
      await call(`/api/projects/${legacyId}`, "sales1")
    ).json()) as ProjectView;
    expect(legacy.project.columns).toBeNull();
    const added = (await (
      await call(`/api/projects/${id}/units`, "admin1", {
        body: { unit: { code: "P-12", price: "8000000", building: "Megmarad" } },
      })
    ).json()) as ProjectView;
    const unitId = added.units[0]?.id;
    expect(
      (
        await call(`/api/projects/${id}/units/${unitId}/status`, "sales1", {
          body: { action: "reserve" },
        })
      ).status,
    ).toBe(200);
    const changed = columns.map((c) => ({ ...c, label: c.key === "code" ? "Beálló" : c.label }));
    expect(
      (await call(`/api/projects/${id}`, "sales1", { method: "PATCH", body: { columns: changed } }))
        .status,
    ).toBe(403);
    const updated = await call(`/api/projects/${id}`, "admin1", {
      method: "PATCH",
      body: { columns: changed },
    });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as ProjectView).units[0]).toMatchObject({
      code: "P-12",
      building: "Megmarad",
      status: "reserved",
      price: "8 000 000 Ft",
    });
    await call(`/api/projects/${id}`, "admin1", {
      method: "PATCH",
      body: { description: "Új leírás" },
    });
    const readBack = (await (await call(`/api/projects/${id}`, "sales1")).json()) as ProjectView;
    expect(readBack.project.columns).toEqual(changed);
    expect(
      (
        await call(`/api/projects/${id}/units/${unitId}/status`, "sales1", {
          body: { action: "sell" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(`/api/projects/${id}/units/${unitId}/status`, "admin1", {
          body: { action: "release" },
        })
      ).status,
    ).toBe(200);
  });

  it("érvénytelen beállítás és nem szabad importállapot nem menthető", async () => {
    for (const columns of [
      [],
      projectColumns().map((c) => ({ ...c, label: "" })),
      projectColumns().map((c) => ({ ...c, visible: false })),
    ])
      expect(
        (await call("/api/projects", "admin1", { body: { name: "Hibás", columns } })).status,
      ).toBe(400);
    const id = await newProject();
    expect(
      (
        await call(`/api/projects/${id}/units`, "admin1", {
          body: { unit: { code: "P-1", status: "reserved" } },
        })
      ).status,
    ).toBe(400);
    const response = await call(`/api/projects/${id}/units`, "admin1", {
      body: { unit: { code: "P-1", status: "Szabad", price: "8000000" } },
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as ProjectView).units[0]?.status).toBe("available");
  });
});

describe("csoportos projekttétel-törlés", () => {
  it("csak admin, projekten belül és minden azonosító ellenőrzésével töröl; alaprajz és napló", async () => {
    const id = await newProject("Csoportos");
    const other = await newProject("Másik projekt");
    const added = (await (
      await call(`/api/projects/${id}/units`, "admin1", {
        body: { units: [unit("A1"), unit("A2"), unit("A3")] },
      })
    ).json()) as ProjectView;
    const foreign = (await (
      await call(`/api/projects/${other}/units`, "admin1", { body: { unit: unit("B1") } })
    ).json()) as ProjectView;
    const a = added.units[0]!.id;
    const b = added.units[1]!.id;
    const path = `/api/projects/${id}/units/bulk-delete`;
    expect((await call(path, "sales1", { body: { unitIds: [a, b] } })).status).toBe(403);
    for (const ids of [[], [a, a], [null], [""], Array.from({ length: 301 }, (_, i) => `bad-${i}`)])
      expect((await call(path, "admin1", { body: { unitIds: ids } })).status).toBe(400);
    for (const ids of [
      [a, foreign.units[0]!.id],
      [a, "missing"],
    ]) {
      expect((await call(path, "admin1", { body: { unitIds: ids } })).status).toBe(409);
      expect(
        ((await (await call(`/api/projects/${id}`, "admin1")).json()) as ProjectView).units,
      ).toHaveLength(3);
    }
    await floorPlan("admin1", `/api/projects/${id}/units/${a}/floor-plan`, PNG);
    await call(`/api/projects/${id}/units/${b}/status`, "sales1", { body: { action: "reserve" } });
    const response = await call(path, "admin1", { body: { unitIds: [a, b] } });
    expect(response.status).toBe(200);
    expect(((await response.json()) as ProjectView).units.map((u) => u.code)).toEqual(["A3"]);
    expect((await env.DOCUMENTS.list({ prefix: `floorplans/${id}/` })).objects).toHaveLength(0);
    expect(
      ((await (await call(`/api/projects/${other}`, "admin1")).json()) as ProjectView).units,
    ).toHaveLength(1);
    const event = await env.DB.prepare(
      "SELECT action FROM crm_admin_events WHERE action='project.units.delete'",
    ).first();
    expect(event).toBeTruthy();
    expect((await call(path, "admin1", { body: { unitIds: [a, b] } })).status).toBe(409);
  });

  it("300 sor törlése nem lépi túl az SQL-paraméterkorlátot", async () => {
    const id = await newProject("Nagy lista");
    const ids = Array.from({ length: 300 }, (_, i) => `bulk-${i}`);
    await env.DB.batch(
      ids.map((key) =>
        env.DB.prepare(
          "INSERT INTO crm_orient_units(id,project_id,building,code,floor,area_sqm,terrace_sqm,total_sqm,price) VALUES (?,?,'',?,'','','','','')",
        ).bind(key, id, key),
      ),
    );
    const response = await call(`/api/projects/${id}/units/bulk-delete`, "admin1", {
      body: { unitIds: ids },
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as ProjectView).units).toEqual([]);
  });
});
