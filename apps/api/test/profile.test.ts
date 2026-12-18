import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { AVATAR_MAX_BYTES, imageTypeOf } from "../src/routes/profile";
import { call, ORIGIN, resetAll } from "./helpers";

beforeEach(resetAll);

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const upload = (user: string, bytes: Uint8Array, method = "PUT") =>
  app.request(
    `${ORIGIN}/api/profile/avatar`,
    {
      method,
      headers: { Cookie: `__crm_synthetic_user=${user}`, Origin: ORIGIN },
      body: method === "PUT" ? bytes : undefined,
    },
    env,
  );

const viewerOf = async (user: string) =>
  (await (await call("/api/crm", user)).json()) as {
    viewer: { avatarUrl: string; officialPhone: string };
    team: { id: string; avatarUrl: string }[];
  };

describe("imageTypeOf", () => {
  it("a fájl elejéből ismeri fel a típust", () => {
    expect(imageTypeOf(JPEG)).toBe("image/jpeg");
    expect(imageTypeOf(PNG)).toBe("image/png");
    expect(imageTypeOf(new TextEncoder().encode("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(imageTypeOf(new TextEncoder().encode("<svg onload=x>"))).toBeNull();
  });
});

describe("/api/profile", () => {
  it("a saját hivatalos telefonszám menthető, hibás formátum 400", async () => {
    expect((await call("/api/profile", "sales1", { body: { officialPhone: "abc" } })).status).toBe(
      400,
    );
    const res = await call("/api/profile", "sales1", {
      body: { officialPhone: "+36 30 123 4567" },
    });
    expect(res.status).toBe(200);
    expect((await viewerOf("sales1")).viewer.officialPhone).toBe("+36 30 123 4567");
    // Más felhasználó sorát nem érinti.
    const other = await env.DB.prepare(
      "SELECT official_phone FROM crm_users WHERE id = 'sales2'",
    ).first<{ official_phone: string }>();
    expect(other?.official_phone).toBe("");
  });

  it("profilkép: feltöltés, a csapatban is látszik, csere törli a régit, törlés után monogram", async () => {
    expect((await upload("sales1", new TextEncoder().encode("nem kép"))).status).toBe(415);
    expect((await upload("sales1", new Uint8Array(AVATAR_MAX_BYTES + 1).fill(0xff))).status).toBe(
      413,
    );

    expect((await upload("sales1", JPEG)).status).toBe(200);
    const first = await viewerOf("sales1");
    expect(first.viewer.avatarUrl).toMatch(/^\/api\/profile\/avatar\/sales1\?v=/);
    expect(first.team.find((m) => m.id === "sales1")?.avatarUrl).toBe(first.viewer.avatarUrl);

    const image = await call("/api/profile/avatar/sales1", "sales2");
    expect(image.status).toBe(200);
    expect(image.headers.get("Content-Type")).toBe("image/jpeg");

    await new Promise((resolve) => setTimeout(resolve, 2));
    expect((await upload("sales1", PNG)).status).toBe(200);
    const { objects } = await env.DOCUMENTS.list({ prefix: "avatars/sales1/" });
    expect(objects.map((o) => o.key)).toEqual([expect.stringMatching(/\.png$/)]);

    expect((await upload("sales1", JPEG, "DELETE")).status).toBe(200);
    expect((await viewerOf("sales1")).viewer.avatarUrl).toBe("");
    expect((await env.DOCUMENTS.list({ prefix: "avatars/" })).objects).toHaveLength(0);
    expect((await call("/api/profile/avatar/sales1", "sales2")).status).toBe(404);
  });

  it("bejelentkezés nélkül nem érhető el", async () => {
    expect((await call("/api/profile/avatar/sales1", null)).status).toBe(401);
  });
});
