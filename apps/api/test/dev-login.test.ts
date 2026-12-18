import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { resetAll } from "./helpers";

const login = (url: string, overrides: Record<string, unknown> = {}) =>
  app.request(url, { method: "GET" }, { ...env, ...overrides });

describe("/auth/dev-login (helyi fejlesztői belépés)", () => {
  beforeEach(resetAll);

  it("aktív tesztfelhasználóra sütit állít és a főoldalra irányít", async () => {
    const response = await login("http://localhost/auth/dev-login?user=sales1");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/");
    const cookie = response.headers.get("Set-Cookie") ?? "";
    expect(cookie).toContain("__crm_synthetic_user=sales1");
    expect(cookie).toContain("HttpOnly");
  });

  it("ismeretlen vagy inaktív felhasználóra 404", async () => {
    expect((await login("http://localhost/auth/dev-login?user=nincs-ilyen")).status).toBe(404);
    expect((await login("http://localhost/auth/dev-login?user=gone")).status).toBe(404);
    expect((await login("http://localhost/auth/dev-login")).status).toBe(404);
  });

  it("éles (Access) módban és nem helyi hoszton nem érhető el", async () => {
    const access = await login("http://localhost/auth/dev-login?user=sales1", {
      CRM_AUTH_MODE: "access",
    });
    expect(access.status).toBe(404);
    expect(access.headers.get("Set-Cookie")).toBeNull();
    const remote = await login("https://crm.example.com/auth/dev-login?user=sales1");
    expect(remote.status).toBe(404);
  });
});
