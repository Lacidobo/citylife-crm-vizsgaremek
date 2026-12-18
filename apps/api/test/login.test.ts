import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import { ORIGIN } from "./helpers";

const get = (path: string, method = "GET") => app.request(`${ORIGIN}${path}`, { method });

describe("/auth", () => {
  it("a belépő oldal bejelentkezés nélkül, szigorú fejlécekkel érhető el", async () => {
    const response = await get("/auth/login");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    const html = await response.text();
    expect(html).toContain("Belépés Google-fiókkal");
    expect(html).toContain('href="/auth/enter"');
    expect(html).toContain("data:image/jpeg;base64,");
    expect(html).not.toMatch(/<script/i);
    expect((await get("/auth/login", "HEAD")).status).toBe(200);
  });

  it("az Access utáni visszatérés a CRM-re irányít; más metódus 405", async () => {
    const enter = await get("/auth/enter");
    expect(enter.status).toBe(302);
    expect(enter.headers.get("Location")).toBe("/");
    expect((await get("/auth/login", "POST")).status).toBe(405);
  });

  it("a főoldal érvényes Access-belépés nélkül a belépő oldalra irányít, egyébként a felületet adja", async () => {
    const shell = new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } });
    const assets = { fetch: async () => shell.clone() };
    const accessEnv = {
      ...env,
      CRM_AUTH_MODE: "access",
      ACCESS_TEAM_DOMAIN: "acme.cloudflareaccess.com",
      ACCESS_AUDIENCE: "aud-123",
      ASSETS: assets,
    };
    const cookies: Record<string, string>[] = [
      {},
      { Cookie: "CF_Authorization=nem.ervenyes.token" },
    ];
    for (const headers of cookies) {
      const root = await app.request(`${ORIGIN}/`, { headers }, accessEnv);
      expect(root.status).toBe(200);
      expect(root.headers.get("Content-Type")).toContain("text/html");
      expect(root.headers.get("Cache-Control")).toContain("no-store");
      const html = await root.text();
      expect(html).toContain("url=/auth/login");
      expect(html).toContain('href="/auth/login"');
      expect(html).toContain('location.replace("/auth/login")');
    }
    const head = await app.request(`${ORIGIN}/`, { method: "HEAD" }, accessEnv);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    const local = await app.request(`${ORIGIN}/`, {}, { ...env, ASSETS: assets });
    expect(local.status).toBe(200);
    expect(await local.text()).toBe("<!doctype html>");
  });
});
