import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, resetAll } from "./helpers";

beforeEach(resetAll);

const update = (senderEmail: unknown, actor = "admin1", userId = "sales1") =>
  call("/api/admin/users", actor, {
    body: {
      action: "update_user",
      userId,
      name: userId === "admin1" ? "Admin Egy" : "Eladó Egy",
      email: userId === "admin1" ? "admin1@example.test" : "sales1@example.test",
      role: userId === "admin1" ? "admin" : "sales",
      senderEmail,
    },
  });

describe("admin céges feladói e-mail", () => {
  it("csak admin módosíthatja, az ÜK a saját profilján keresztül sem", async () => {
    expect((await update("sajat@city-life.hu", "sales1")).status).toBe(403);
    await call("/api/profile", "sales1", { body: { senderEmail: "sajat@city-life.hu" } });
    const row = await env.DB.prepare(
      "SELECT sender_email FROM crm_users WHERE id='sales1'",
    ).first();
    expect(row).toMatchObject({ sender_email: "" });
  });

  it("mentés, visszaolvasás és naplózás, a belépési cím változatlan", async () => {
    const result = await update("  Ajanlat@City-Life.hu ");
    expect(result.status).toBe(200);
    const data = (await result.json()) as { users: { id: string; senderEmail: string }[] };
    expect(data.users.find((u) => u.id === "sales1")?.senderEmail).toBe("ajanlat@city-life.hu");
    const row = await env.DB.prepare(
      "SELECT email, sender_email FROM crm_users WHERE id='sales1'",
    ).first();
    expect(row).toEqual({ email: "sales1@example.test", sender_email: "ajanlat@city-life.hu" });
    const log = await env.DB.prepare(
      "SELECT details FROM crm_admin_events WHERE action='user_update'",
    ).first<{ details: string }>();
    expect(JSON.parse(log?.details ?? "{}")).toMatchObject({
      senderEmail: { before: "", after: "ajanlat@city-life.hu" },
    });
    expect((await update("admin@city-life.hu", "admin1", "admin1")).status).toBe(200);
  });

  it("új munkatársnál is megadható; hibás cím sem létrehozáskor, sem módosításkor nem menthető", async () => {
    const create = (senderEmail: unknown) =>
      call("/api/admin/users", "admin1", {
        body: {
          action: "create_user",
          name: "Új Kolléga",
          email: "new@example.test",
          role: "sales",
          senderEmail,
        },
      });
    for (const value of ["a@gmail.com", "a@city-life.hu.evil.test", "a\r\nb@city-life.hu", 123]) {
      expect((await update(value)).status).toBe(400);
      expect((await create(value)).status).toBe(400);
    }
    const result = await create("uj@city-life.hu");
    expect(result.status).toBe(201);
    const data = (await result.json()) as { users: { email: string; senderEmail: string }[] };
    expect(data.users.find((u) => u.email === "new@example.test")?.senderEmail).toBe(
      "uj@city-life.hu",
    );
  });

  it("kihagyott mező megmarad, üres mezővel törölhető", async () => {
    await update("ajanlat@city-life.hu");
    expect(
      (
        await call("/api/admin/users", "admin1", {
          body: {
            action: "update_user",
            userId: "sales1",
            name: "Eladó Egy",
            email: "sales1@example.test",
            role: "sales",
          },
        })
      ).status,
    ).toBe(200);
    const row = await env.DB.prepare(
      "SELECT sender_email FROM crm_users WHERE id='sales1'",
    ).first();
    expect(row).toMatchObject({ sender_email: "ajanlat@city-life.hu" });
    expect((await update("")).status).toBe(200);
    const cleared = await env.DB.prepare(
      "SELECT sender_email FROM crm_users WHERE id='sales1'",
    ).first();
    expect(cleared).toMatchObject({ sender_email: "" });
  });
});
