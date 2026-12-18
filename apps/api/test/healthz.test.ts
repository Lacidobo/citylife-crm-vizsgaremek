import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { app } from "../src/index";

describe("/healthz", () => {
  it("200-at ad, ha a D1 elérhető, és kérés-azonosítót ad vissza", async () => {
    const res = await app.request("/healthz", {}, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, db: "up" });
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("ismeretlen útvonalra magyar 404-et ad", async () => {
    const res = await app.request("/nincs-ilyen", {}, env);
    expect(res.status).toBe(404);
  });
});
