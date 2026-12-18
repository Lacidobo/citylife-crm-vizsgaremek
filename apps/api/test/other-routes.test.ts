import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, post, resetAll } from "./helpers";

beforeEach(resetAll);

const push = {
  CRM_PUSH_ENABLED: "true",
  VAPID_SUBJECT: "mailto:a@b.hu",
  VAPID_SERVER_PUBLIC_KEY: "pub",
  VAPID_SERVER_PRIVATE_KEY: "priv",
};
const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
};
const notif = (user: string, body: Record<string, unknown>, e: Record<string, unknown> = {}) =>
  call("/api/notifications", user, { body, env: e });
const addNotification = (userId: string, title: string, readAt = "") =>
  env.DB.prepare(
    "INSERT INTO crm_notifications (user_id, kind, title, body, read_at) VALUES (?, 'note', ?, '', ?)",
  )
    .bind(userId, title, readAt)
    .run();

describe("/api/notifications", () => {
  it("lista: csak a sajátom, olvasatlan számláló, push nincs beállítva", async () => {
    await addNotification("sales1", "egy");
    await addNotification("sales1", "kettő", "2026-01-01");
    await addNotification("sales2", "másé");
    const data = (await (await call("/api/notifications", "sales1")).json()) as {
      notifications: { title: string }[];
      unreadCount: number;
      pushConfigured: boolean;
      canManagePreferences: boolean;
      pushEnabled: boolean;
    };
    expect(data.notifications.map((n) => n.title).sort()).toEqual(["egy", "kettő"]);
    expect(data).toMatchObject({
      unreadCount: 1,
      pushConfigured: false,
      canManagePreferences: false,
      pushEnabled: false,
    });
  });
  it("olvasottság: egyetlen és összes; idegen értesítés nem írható át", async () => {
    await addNotification("sales1", "egy");
    await addNotification("sales2", "másé");
    const ids = (
      await env.DB.prepare("SELECT id, user_id FROM crm_notifications ORDER BY id").all<{
        id: number;
        user_id: string;
      }>()
    ).results;
    const other = ids.find((r) => r.user_id === "sales2")?.id;
    expect((await notif("sales1", { action: "mark_read", id: "x" })).status).toBe(400);
    await notif("sales1", { action: "mark_read", id: other });
    expect(
      (
        await env.DB.prepare("SELECT read_at FROM crm_notifications WHERE id = ?")
          .bind(other)
          .first<{ read_at: string }>()
      )?.read_at,
    ).toBe("");
    await notif("sales1", { action: "mark_all_read" });
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM crm_notifications WHERE user_id = 'sales1' AND read_at = ''",
        ).first<{ n: number }>()
      )?.n,
    ).toBe(0);
  });
  it("feliratkozás: beállítás nélkül 503, hibás adat 400, siker után aktív, adminnak beállítás-sor", async () => {
    expect((await notif("sales1", { action: "subscribe", subscription: sub })).status).toBe(503);
    expect(
      (
        await notif(
          "sales1",
          { action: "subscribe", subscription: { endpoint: "http://x", keys: {} } },
          push,
        )
      ).status,
    ).toBe(400);
    expect((await notif("sales1", { action: "subscribe", subscription: sub }, push)).status).toBe(
      200,
    );
    expect((await notif("sales2", { action: "subscribe", subscription: sub }, push)).status).toBe(
      200,
    ); // ugyanaz az endpoint másé lesz
    const rows = (
      await env.DB.prepare("SELECT user_id, active FROM crm_push_subscriptions").all<{
        user_id: string;
        active: number;
      }>()
    ).results;
    expect(rows).toEqual([{ user_id: "sales2", active: 1 }]);
    const data = (await (await call("/api/notifications", "sales2", { env: push })).json()) as {
      pushEnabled: boolean;
      pushConfigured: boolean;
    };
    expect(data).toMatchObject({ pushEnabled: true, pushConfigured: true });
  });
  it("értékesítő csak a saját eszközét iratkoztathatja le", async () => {
    await notif("sales1", { action: "subscribe", subscription: sub }, push);
    expect((await notif("sales1", { action: "unsubscribe" })).status).toBe(400);
    // Másik felhasználó eszközét nem érinti, még ha az endpointot ismeri is.
    expect((await notif("sales2", { action: "unsubscribe", endpoint: sub.endpoint })).status).toBe(
      200,
    );
    const still = await env.DB.prepare(
      "SELECT active FROM crm_push_subscriptions WHERE user_id = 'sales1'",
    ).first<{ active: number }>();
    expect(still?.active).toBe(1);
    expect((await notif("sales1", { action: "unsubscribe", endpoint: sub.endpoint })).status).toBe(
      200,
    );
    const after = await env.DB.prepare(
      "SELECT active FROM crm_push_subscriptions WHERE user_id = 'sales1'",
    ).first<{ active: number }>();
    expect(after?.active).toBe(0);
  });
  it("értesítési beállítások csak adminnak, a reggeli lista irodaszintű állapotával", async () => {
    const digest = (await (await call("/api/notifications", "sales1")).json()) as {
      digestEnabled: boolean;
    };
    expect(digest.digestEnabled).toBe(false);
    expect((await notif("sales1", { action: "preferences", morningDigest: false })).status).toBe(
      403,
    );
    expect(
      (
        await notif("admin1", {
          action: "preferences",
          morningDigest: false,
          eventNotifications: true,
        })
      ).status,
    ).toBe(200);
    const data = (await (await call("/api/notifications", "admin1")).json()) as {
      morningDigest: boolean;
      eventNotifications: boolean;
    };
    expect(data).toMatchObject({ morningDigest: false, eventNotifications: true });
    expect((await notif("admin1", { action: "unsubscribe" })).status).toBe(200);
    expect((await notif("admin1", { action: "nincs" })).status).toBe(400);
  });
  it("egy eszköz leiratkozása nem kapcsolja ki a többit (adminnál sem)", async () => {
    const second = { ...sub, endpoint: "https://fcm.googleapis.com/fcm/send/def" };
    await notif("admin1", { action: "subscribe", subscription: sub }, push);
    await notif("admin1", { action: "subscribe", subscription: second }, push);
    await notif("admin1", { action: "unsubscribe", endpoint: sub.endpoint }, push);
    const data = (await (await call("/api/notifications", "admin1", { env: push })).json()) as {
      pushEnabled: boolean;
      pushEndpoints: string[];
    };
    expect(data).toMatchObject({ pushEnabled: true, pushEndpoints: [second.endpoint] });
    await notif("admin1", { action: "unsubscribe", endpoint: second.endpoint }, push);
    const off = (await (await call("/api/notifications", "admin1", { env: push })).json()) as {
      pushEnabled: boolean;
      pushEndpoints: string[];
    };
    expect(off).toMatchObject({ pushEnabled: false, pushEndpoints: [] });
  });
  it("a próbaértesítés jelzi, ha nem ment ki push", async () => {
    const result = (await (await notif("sales1", { action: "test_push" })).json()) as {
      sent: boolean;
    };
    expect(result.sent).toBe(false);
  });
  it("próbaértesítés létrejön", async () => {
    expect((await notif("sales1", { action: "test_push" })).status).toBe(200);
    expect(
      (
        await env.DB.prepare("SELECT kind FROM crm_notifications WHERE user_id = 'sales1'").first<{
          kind: string;
        }>()
      )?.kind,
    ).toBe("test");
  });
});

describe("/api/admin/users", () => {
  const admin = (body: Record<string, unknown>) => call("/api/admin/users", "admin1", { body });
  it("csak admin éri el", async () => {
    expect((await call("/api/admin/users", "sales1")).status).toBe(403);
    expect((await call("/api/admin/users", "admin1")).status).toBe(200);
  });
  it("létrehozás: érvényesítés, duplikált e-mail, siker 201", async () => {
    const base = {
      action: "create_user",
      name: "Új Kolléga",
      email: "Uj@Example.test",
      role: "sales",
    };
    expect((await admin({ ...base, name: "" })).status).toBe(400);
    expect((await admin({ ...base, email: "rossz" })).status).toBe(400);
    expect((await admin({ ...base, role: "boss" })).status).toBe(400);
    expect((await admin({ ...base, email: "sales1@example.test" })).status).toBe(409);
    const ok = await admin(base);
    expect(ok.status).toBe(201);
    const data = (await ok.json()) as { users: { id: string; email: string; active: boolean }[] };
    const created = data.users.find((u) => u.email === "uj@example.test");
    expect(created?.id).toMatch(/^uj-kolleg[a]?-[0-9a-f]{8}$|^uj-kolléga|^uj-kolle/);
    expect(created?.active).toBe(true);
  });
  it("státusz: saját magát és az utolsó adminot nem kapcsolhatja ki; e-mail nélkülit nem aktiválhatja", async () => {
    expect(
      (
        (await (await admin({ action: "toggle_user", userId: "admin1" })).json()) as {
          error: string;
        }
      ).error,
    ).toMatch(/saját admin-hozzáférésedet/);
    await env.DB.prepare("UPDATE crm_users SET role = 'admin' WHERE id = 'lead-mgr'").run();
    const off = await admin({ action: "toggle_user", userId: "lead-mgr" });
    expect(off.status).toBe(200); // van másik aktív admin
    expect(
      ((await (await call("/api/admin/users", "lead-mgr")).json()) as { error?: string }).error,
    ).toBeDefined(); // már inaktív
    await env.DB.prepare("UPDATE crm_users SET email = NULL WHERE id = 'sales2'").run();
    await env.DB.prepare("UPDATE crm_users SET active = 0 WHERE id = 'sales2'").run();
    expect(
      (
        (await (await admin({ action: "toggle_user", userId: "sales2" })).json()) as {
          error: string;
        }
      ).error,
    ).toMatch(/e-mail-címét/);
    expect((await admin({ action: "toggle_user", userId: "nincs" })).status).toBe(404);
    expect((await admin({ action: "toggle_user" })).status).toBe(400);
    expect((await admin({ action: "x", userId: "sales1" })).status).toBe(400);
  });
  it("módosítás: saját szerep védve, e-mail egyedi, utolsó admin védve", async () => {
    const upd = (userId: string, patch: Record<string, unknown>) =>
      admin({
        action: "update_user",
        userId,
        name: "N",
        email: "e@example.test",
        role: "sales",
        active: true,
        ...patch,
      });
    expect(
      ((await (await upd("admin1", { role: "sales" })).json()) as { error: string }).error,
    ).toMatch(/saját e-mail-címedet/);
    expect((await upd("sales1", { email: "sales2@example.test" })).status).toBe(409);
    expect((await upd("sales1", { email: "", active: true })).status).toBe(400);
    expect((await upd("sales1", {})).status).toBe(200);
    expect(
      (
        (await (await call("/api/admin/users", "admin1")).json()) as {
          users: { id: string; email: string }[];
        }
      ).users.find((u) => u.id === "sales1")?.email,
    ).toBe("e@example.test");
  });
});

describe("/api/customers", () => {
  const create = (user: string, body: unknown) =>
    call("/api/customers", user, { body: body as Record<string, unknown> });
  it("sikeres létrehozás: felelős a hívó, idővonal-bejegyzés, 201", async () => {
    const res = await create("sales1", {
      name: "Teszt Elek",
      phone: "06 20 111 2222",
      email: "T@E.hu",
      note: "Hívott",
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      success: true,
      name: "Teszt Elek",
      phone: "+36201112222",
      owner_id: "sales1",
      source: "ChatGPT",
      warning: null,
    });
    const note = await env.DB.prepare("SELECT body FROM crm_lead_notes").first<{ body: string }>();
    expect(note?.body).toBe("ChatGPT-ből létrehozva. Megjegyzés: Hívott");
  });
  it("hibák: név, telefon, e-mail, megjegyzés, duplikáció, ismeretlen/nem jogosult felelős", async () => {
    const expectFail = async (body: Record<string, unknown>, status: number, code: string) => {
      const res = await create("sales1", body);
      expect(res.status).toBe(status);
      expect(await res.json()).toMatchObject({ success: false, code });
    };
    await expectFail({ name: "", phone: "+36201112222" }, 400, "invalid_input");
    await expectFail({ name: "A", phone: "" }, 400, "invalid_input");
    await expectFail({ name: "A", phone: "12" }, 400, "invalid_input");
    await expectFail({ name: "A", phone: "+36201112222", email: "x" }, 400, "invalid_input");
    await expectFail(
      { name: "A", phone: "+36201112222", note: "n".repeat(4001) },
      400,
      "invalid_input",
    );
    await create("sales1", { name: "Egy", phone: "+36201112222" });
    await expectFail({ name: "Más", phone: "06201112222" }, 409, "duplicate");
    await expectFail({ name: "B", phone: "+36301112222", owner_id: "ghost" }, 400, "invalid_input");
    await expectFail({ name: "B", phone: "+36301112222", owner_id: "sales2" }, 403, "forbidden");
    expect(
      (
        await call("/api/customers", "sales1", {
          method: "POST",
          body: undefined,
          headers: { "Content-Type": "application/json" },
        })
      ).status,
    ).toBe(400);
  });
  it("jogosult hozzárendelhet névvel is", async () => {
    const res = await create("admin1", {
      name: "C",
      phone: "+36401112222",
      owner_name: "eladó kettő",
    });
    expect(await res.json()).toMatchObject({ owner_id: "sales2", owner_name: "Eladó Kettő" });
  });
});
void post;
