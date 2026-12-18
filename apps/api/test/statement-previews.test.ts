import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, resetAll } from "./helpers";
import { seedTestProvider, TEST_STATEMENT_PROVIDER } from "./provider-fixtures";

beforeEach(async () => {
  await resetAll();
  await seedTestProvider();
});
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
  providerUserId: "sales1",
  provider: TEST_STATEMENT_PROVIDER,
  documentId: "CL-MEG-2026-200001",
  customerName: "Teszt Ügyfél",
  projects: [{ name: "Lakás", url: "https://ingatlan.com/123", previewDataUrl: image }],
  pages: [page()],
  ...extra,
});
const draft = (user: string, body: Record<string, unknown>) =>
  call("/api/viewing-statements", user, { method: "PUT", body });
const finish = (user: string, body: Record<string, unknown>) =>
  call("/api/viewing-statements", user, { body });

describe("hirdetés-előnézet archiválása", () => {
  it("a piszkozat képe mentett és jogosultsághoz kötött, újramentéskor és véglegesítéskor is megmarad", async () => {
    const response = await draft("sales1", {
      standalone: true,
      customerName: "Ügyfél",
      projects: [
        {
          name: "Lakás",
          url: "https://ingatlan.com/123",
          previewDataUrl: image,
          previewCapturedAt: "2026-11-10T10:00:00Z",
        },
      ],
    });
    expect(response.status).toBe(200);
    const saved = (await response.json()) as {
      statement: { id: number; projects: { previewObjectKey: string }[] };
    };
    const id = saved.statement.id;
    const key = saved.statement.projects[0]?.previewObjectKey;
    expect(key).toMatch(/^viewing-statement-draft-previews\/DRAFT-/);
    const preview = await call(`/api/viewing-statements/preview?id=${id}&index=0`, "sales1");
    expect(preview.status).toBe(200);
    expect(await preview.text()).toBe("preview-image");
    expect((await call(`/api/viewing-statements/preview?id=${id}&index=0`, "sales2")).status).toBe(
      404,
    );
    const updated = await draft("sales1", {
      draftId: id,
      customerName: "Ügyfél",
      projects: [{ name: "Lakás", url: "https://ingatlan.com/123", previewObjectKey: "forged" }],
    });
    expect(((await updated.json()) as typeof saved).statement.projects[0]?.previewObjectKey).toBe(
      key,
    );
    const done = await finish(
      "sales1",
      create({ draftId: id, projects: [{ name: "Lakás", url: "https://ingatlan.com/123" }] }),
    );
    expect(done.status).toBe(200);
    expect((await call(`/api/viewing-statements/preview?id=${id}&index=0`, "sales1")).status).toBe(
      200,
    );
  });

  it("idegen objektumkulcs régi piszkozatba írásával sem olvasható más nyilatkozat képe", async () => {
    const response = await draft("sales1", {
      standalone: true,
      customerName: "Ügyfél",
      projects: ["Lakás"],
    });
    const { statement } = (await response.json()) as { statement: { id: number } };
    await env.DOCUMENTS.put("viewing-statements/2026/CL-MEG-2026-999999/preview-1.png", "secret", {
      httpMetadata: { contentType: "image/png" },
    });
    await env.DB.prepare("UPDATE crm_viewing_statements SET projects_json=? WHERE id=?")
      .bind(
        JSON.stringify([
          {
            name: "Lakás",
            previewObjectKey: "viewing-statements/2026/CL-MEG-2026-999999/preview-1.png",
          },
        ]),
        statement.id,
      )
      .run();
    expect(
      (await call(`/api/viewing-statements/preview?id=${statement.id}&index=0`, "sales1")).status,
    ).toBe(404);
  });
});
