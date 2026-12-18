import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { call, post, resetAll } from "./helpers";

const config = (over: Record<string, unknown> = {}) => ({
  CRM_AUDIT_CONFIG: JSON.stringify({
    enabled: true,
    usage: true,
    logins: true,
    actions: true,
    idleSeconds: 180,
    ...over,
  }),
  CRM_BOSS_ID: "admin1",
});
const usage = (
  user: string,
  body: Record<string, unknown>,
  e: Record<string, unknown> = config(),
  cookie?: string,
  agent = "Mozilla/5.0 (iPhone)",
) =>
  app.request(
    "http://localhost/api/crm-audit/usage",
    {
      method: "POST",
      headers: {
        Cookie: `__crm_synthetic_user=${user}${cookie ? `; crm_usage_session=${cookie}` : ""}`,
        Origin: "http://localhost",
        "Content-Type": "application/json",
        "User-Agent": agent,
      },
      body: JSON.stringify(body),
    },
    { ...env, ...e },
  );
const DEVICE = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const TAB = "11111111-2222-3333-4444-555555555555";
const sessionOf = (res: Response) =>
  /crm_usage_session=([a-f0-9-]{36})/.exec(res.headers.get("Set-Cookie") ?? "")?.[1] as string;

beforeEach(resetAll);

describe("/api/crm-audit: használat", () => {
  it("kikapcsolva 404; hibás kérések magyar hibaüzenettel", async () => {
    expect((await usage("sales1", { action: "hello" }, { CRM_AUDIT_CONFIG: "{}" })).status).toBe(
      404,
    );
    expect((await usage("sales1", { action: "hello", deviceId: "x", tabId: "y" })).status).toBe(
      400,
    );
    expect((await usage("sales1", { action: "nincs" })).status).toBe(400);
    expect(
      (await usage("sales1", { action: "hello" }, config({ usage: false, logins: false }))).status,
    ).toBe(404);
    const bad = await app.request(
      "http://localhost/api/crm-audit/usage",
      {
        method: "POST",
        headers: {
          Cookie: "__crm_synthetic_user=sales1",
          Origin: "http://localhost",
          "Content-Type": "text/plain",
        },
        body: "x",
      },
      { ...env, ...config() },
    );
    expect(bad.status).toBe(415);
    const big = await app.request(
      "http://localhost/api/crm-audit/usage",
      {
        method: "POST",
        headers: {
          Cookie: "__crm_synthetic_user=sales1",
          Origin: "http://localhost",
          "Content-Type": "application/json",
          "Content-Length": "9999",
        },
        body: "{}",
      },
      { ...env, ...config() },
    );
    expect(big.status).toBe(413);
  });
  it("hello → süti, szívverés, ismétlés, kijelentkezés + belépési napló", async () => {
    const hello = await usage("sales1", { action: "hello", deviceId: DEVICE, tabId: TAB });
    expect(hello.status).toBe(200);
    expect(await hello.json()).toMatchObject({
      sequence: 0,
      deviceId: DEVICE,
      idleMs: 180_000,
      heartbeatMs: 15_000,
      admin: false,
      menus: ["activity", "logins", "events"],
    });
    expect(hello.headers.get("Set-Cookie")).toMatch(/HttpOnly; SameSite=Lax; Max-Age=7776000/);
    const id = sessionOf(hello);
    const noCookie = await usage("sales1", {
      action: "heartbeat",
      tabId: TAB,
      sequence: 1,
      visible: true,
      focused: true,
      interacted: false,
      segments: [],
    });
    expect(noCookie.status).toBe(409);
    const beat = {
      action: "heartbeat",
      tabId: TAB,
      sequence: 1,
      visible: true,
      focused: true,
      interacted: true,
      interactionAgeMs: 1000,
      segments: [{ startAgeMs: 2000, endAgeMs: 500 }],
    };
    await new Promise((r) => setTimeout(r, 1100)); // az első szívverés legalább 1 mp-cel a hello után
    const first = await usage("sales1", beat, config(), id);
    expect(await first.json()).toMatchObject({ accepted: true, sequence: 1 });
    expect(await (await usage("sales1", beat, config(), id)).json()).toMatchObject({
      accepted: false,
      sequence: 1,
    });
    expect(
      (await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_audit_logins").first<{ n: number }>())
        ?.n,
    ).toBe(1);
    const out = await usage("sales1", { action: "logout" }, config(), id);
    expect(out.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);
    expect(
      (
        await env.DB.prepare("SELECT explicit_logout_ms FROM crm_audit_logins").first<{
          explicit_logout_ms: number;
        }>()
      )?.explicit_logout_ms,
    ).toBeGreaterThan(0);
  });
  it("a főnök azonosítója konfigurálható (admin jelző)", async () => {
    const hello = await usage("admin1", { action: "hello", deviceId: DEVICE, tabId: TAB });
    expect(((await hello.json()) as { admin: boolean }).admin).toBe(true);
  });
});

describe("/api/crm-audit: riportok (csak a főnöknek)", () => {
  const get = (user: string, path: string, e: Record<string, unknown> = config()) =>
    call(`/api/crm-audit${path}`, user, { env: e });
  it("jogosultság és kapcsoló", async () => {
    expect((await get("sales1", "/capabilities")).status).toBe(403);
    expect((await get("sales1", "/report")).status).toBe(403);
    expect(await (await get("admin1", "/capabilities")).json()).toEqual({
      menus: ["activity", "logins", "events"],
    });
    expect(
      await (await get("admin1", "/capabilities", config({ usage: false, actions: false }))).json(),
    ).toEqual({ menus: ["logins"] });
    expect((await get("admin1", "/report?kind=events", config({ actions: false }))).status).toBe(
      404,
    );
    expect((await get("admin1", "/report?kind=valami")).status).toBe(404);
    expect(
      (await get("admin1", "/report", { CRM_AUDIT_CONFIG: "{}", CRM_BOSS_ID: "admin1" })).status,
    ).toBe(404);
    expect((await get("admin1", "/report?from=2026-01-01&to=2026-12-31")).status).toBe(400);
  });
  it("tevékenységnapló: a műveletek automatikusan bekerülnek; CSV-export és lapozás", async () => {
    const created = await post("sales1", { action: "create_lead", name: "Napló Elek" });
    expect(created.status).toBe(201);
    const leadId = ((await created.json()) as { leads: { id: number }[] }).leads[0]?.id;
    await post("sales1", {
      action: "update_customer_profile",
      leadId,
      name: "Napló Elek 2",
      phone: "",
      email: "",
      address: "",
    });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(
      new Date(),
    );
    const report = (await (
      await get("admin1", `/report?kind=events&from=${today}&to=${today}`)
    ).json()) as { rows: { action_type: string; label: string; actor_id: string }[] };
    expect(report.rows.map((r) => r.action_type).sort()).toEqual([
      "customer_create",
      "customer_update",
    ]);
    expect(report.rows[0]?.label).toBeTruthy();
    const csv = await get("admin1", `/export?kind=events&from=${today}&to=${today}`);
    expect(csv.headers.get("Content-Type")).toContain("text/csv");
    const bytes = new Uint8Array(await csv.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM az Excel miatt (a text() levágná)
    const text = await csv.text();
    expect(text).toContain("Ügyfél létrehozása");
    const off = await post("sales1", { action: "create_lead", name: "Kikapcsolva" });
    expect(off.status).toBe(201);
    const before = (
      await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_audit_events").first<{ n: number }>()
    )?.n;
    await call("/api/crm", "sales1", {
      body: { action: "create_lead", name: "Napló nélkül" },
      env: { CRM_AUDIT_CONFIG: JSON.stringify({ enabled: true, actions: false }) },
    });
    expect(
      (await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_audit_events").first<{ n: number }>())
        ?.n,
    ).toBe(before);
  });
  it("aktivitás-riport és CSV a mért másodpercekből", async () => {
    const ts = Date.now();
    const bucket = Math.floor(ts / 30_000) * 30_000;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(
      new Date(bucket),
    );
    await env.DB.prepare(
      "INSERT INTO crm_usage_buckets (user_id,bucket_ms,day_key,active_mask,open_mask) VALUES ('sales1',?,?,?,?)",
    )
      .bind(bucket, day, 0b1111, 0b11111111)
      .run();
    const report = (await (
      await get("admin1", `/report?from=${day}&to=${day}&userId=sales1`)
    ).json()) as { rows: { userId: string; activeSeconds: number; openSeconds: number }[] };
    expect(report.rows).toEqual([
      expect.objectContaining({ userId: "sales1", activeSeconds: 4, openSeconds: 8 }),
    ]);
    const csv = await (await get("admin1", `/export?from=${day}&to=${day}&userId=sales1`)).text();
    expect(csv).toContain('"Eladó Egy"');
    expect(csv).toContain('"00:00"');
  });
});
