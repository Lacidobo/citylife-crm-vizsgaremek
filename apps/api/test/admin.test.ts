import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, resetAll } from "./helpers";

beforeEach(resetAll);

interface Setting {
  key: string;
  value: string;
  source: string;
  defaultValue: string;
  updatedByName: string;
}
interface AdminEvent {
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  actorName: string;
  details: Record<string, unknown>;
}

const save = (body: Record<string, unknown>, user = "admin1") =>
  call("/api/admin/settings", user, { body });
const settings = async () =>
  ((await (await call("/api/admin/settings", "admin1")).json()) as { settings: Setting[] })
    .settings;
const events = async (query = "") =>
  (await (await call(`/api/admin/events${query}`, "admin1")).json()) as {
    events: AdminEvent[];
    nextBefore: number | null;
  };

describe("/api/admin/settings", () => {
  it("csak admin éri el", async () => {
    expect((await call("/api/admin/settings", "sales1")).status).toBe(403);
    expect((await save({ key: "CRM_PUSH_ENABLED", value: true }, "sales1")).status).toBe(403);
    expect((await call("/api/admin/events", "sales1")).status).toBe(403);
    expect((await call("/api/admin/settings", null)).status).toBe(401);
  });

  it("alapból a wrangler-értékeket mutatja", async () => {
    const list = await settings();
    expect(list.map((s) => s.key)).toEqual([
      "CRM_FEATURE_FLAGS",
      "CRM_AUDIT_CONFIG",
      "CRM_EMAIL_ALIASES",
      "CRM_MORNING_DIGEST",
      "CRM_PUSH_ENABLED",
      "CRM_BOSS_ID",
    ]);
    expect(list.every((s) => s.source === "default" && s.value === s.defaultValue)).toBe(true);
  });

  it("a mentett funkciókapcsoló azonnal érvényes, és naplózva van", async () => {
    const enabled = async () =>
      (
        (await (await call("/api/business-advertiser-search", "sales1")).json()) as {
          enabled: boolean;
        }
      ).enabled;
    expect(await enabled()).toBe(false);
    const flags = { business_advertiser_search: { enabled: true, userIds: ["sales1"] } };
    const ok = await save({ key: "CRM_FEATURE_FLAGS", value: flags });
    expect(ok.status).toBe(200);
    const saved = ((await ok.json()) as { settings: Setting[] }).settings[0];
    expect(saved).toMatchObject({ source: "admin", updatedByName: "Admin Egy" });
    expect(JSON.parse(saved?.value ?? "{}")).toEqual(flags);
    expect(await enabled()).toBe(true);
    const [event] = (await events()).events;
    expect(event).toMatchObject({
      action: "setting_update",
      targetType: "setting",
      targetId: "CRM_FEATURE_FLAGS",
      actorName: "Admin Egy",
    });
    expect(JSON.parse(String(event?.details.after))).toEqual(flags);
  });

  it("visszaállítás az alapértékre", async () => {
    await save({ key: "CRM_PUSH_ENABLED", value: true });
    expect((await save({ key: "CRM_PUSH_ENABLED", reset: true })).status).toBe(200);
    const push = (await settings()).find((s) => s.key === "CRM_PUSH_ENABLED");
    expect(push?.source).toBe("default");
    expect((await events()).events.map((e) => e.action)).toEqual([
      "setting_reset",
      "setting_update",
    ]);
  });

  it("érvénytelen értékek: 400, nincs mentés", async () => {
    const bad = async (key: string, value: unknown) =>
      ((await (await save({ key, value })).json()) as { error: string }).error;
    expect(await bad("CRM_FEATURE_FLAGS", "{nem json")).toMatch(/JSON/);
    expect(await bad("CRM_FEATURE_FLAGS", { titkos: { enabled: true, userIds: [] } })).toMatch(
      /Ismeretlen funkció/,
    );
    expect(
      await bad("CRM_FEATURE_FLAGS", {
        fresh_meat: { enabled: true, userIds: ["sales1"], notifications: "mindenki" },
      }),
    ).toMatch(/értesítési mód/);
    expect(await bad("CRM_AUDIT_CONFIG", { enabled: true, idleSeconds: 5 })).toMatch(/60 és 600/);
    expect(await bad("CRM_BOSS_ID", "gone")).toMatch(/aktív felhasználót/);
    expect(await bad("CRM_EMAIL_ALIASES", { "x@example.test": "nincs" })).toMatch(/nem létező/);
    expect(await bad("CRM_EMAIL_ALIASES", { rossz: "sales1" })).toMatch(/Hibás e-mail/);
    expect(await bad("CRM_MORNING_DIGEST", "talán")).toMatch(/igaznak vagy hamisnak/);
    expect((await save({ key: "SECRET", value: "x" })).status).toBe(400);
    expect((await settings()).every((s) => s.source === "default")).toBe(true);
    expect((await events()).events).toHaveLength(0);
  });

  it("a vezető kijelölése a riport-jogosultságot is átadja", async () => {
    const reports = (user: string) => call("/api/crm-audit/capabilities", user);
    const boss = env.CRM_BOSS_ID;
    expect(boss).not.toBe("sales1");
    expect((await reports("sales1")).status).toBe(403);
    expect((await save({ key: "CRM_BOSS_ID", value: "sales1" })).status).toBe(200);
    expect((await reports("sales1")).status).toBe(200);
  });
});

describe("/api/admin/events", () => {
  it("a felhasználókezelés is naplózott, szűrhető és CSV-ben exportálható", async () => {
    const admin = (body: Record<string, unknown>) => call("/api/admin/users", "admin1", { body });
    expect(
      (
        await admin({
          action: "create_user",
          name: "Napló Teszt",
          email: "naplo@example.test",
          role: "sales",
          officialPhone: "+36 30 123 4567",
          canViewAll: true,
        })
      ).status,
    ).toBe(201);
    const created = await env.DB.prepare(
      "SELECT id, official_phone, can_view_all, can_reassign FROM crm_users WHERE email = 'naplo@example.test'",
    ).first<{ id: string; official_phone: string; can_view_all: number; can_reassign: number }>();
    expect(created).toMatchObject({
      official_phone: "+36 30 123 4567",
      can_view_all: 1,
      can_reassign: 0,
    });
    expect(
      (
        await admin({
          action: "update_user",
          userId: "sales1",
          name: "Eladó Egy",
          email: "sales1@example.test",
          role: "sales",
          active: true,
          officialPhone: "06301112222",
          canReassign: true,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await admin({
          action: "update_user",
          userId: "sales1",
          name: "Eladó Egy",
          email: "sales1@example.test",
          role: "sales",
          officialPhone: "abc",
        })
      ).status,
    ).toBe(400);
    expect((await admin({ action: "toggle_user", userId: "sales2" })).status).toBe(200);
    await save({ key: "CRM_PUSH_ENABLED", value: true });

    const all = await events();
    expect(all.events.map((e) => e.action)).toEqual([
      "setting_update",
      "user_deactivate",
      "user_update",
      "user_create",
    ]);
    expect(all.events[2]?.details).toEqual({
      canReassign: { before: false, after: true },
      officialPhone: { before: "", after: "06301112222" },
    });
    const users = await events("?type=user&limit=2");
    expect(users.events).toHaveLength(2);
    expect(users.nextBefore).not.toBeNull();
    const rest = await events(`?type=user&before=${users.nextBefore}`);
    expect(rest.events.map((e) => e.action)).toEqual(["user_create"]);

    const csv = await call("/api/admin/events?format=csv", "admin1");
    expect(csv.headers.get("Content-Type")).toContain("text/csv");
    const text = await csv.text();
    expect(text.split("\r\n")).toHaveLength(5);
    expect(text).toContain("Napló Teszt felvéve");
  });

  it("változás nélküli mentés nem kerül a naplóba", async () => {
    const same = {
      action: "update_user",
      userId: "sales1",
      name: "Eladó Egy",
      email: "sales1@example.test",
      role: "sales",
      active: true,
    };
    await call("/api/admin/users", "admin1", { body: same });
    expect((await events()).events).toHaveLength(0);
  });
});
