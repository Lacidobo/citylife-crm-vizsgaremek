import { env } from "cloudflare:workers";
import { createDb } from "@crm/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runScheduled } from "../src/scheduled";
import {
  FORTUNE_LAUNCH_DATE,
  FORTUNE_QUOTES,
  FORTUNE_TITLE,
  fortunePlan,
} from "../src/services/fortune-cookie";
import { notify, sendDailyDigest, sendFortuneCookies } from "../src/services/notifications";
import { resetAll } from "./helpers";

beforeEach(resetAll);
const on = () => ({ ...env, CRM_MORNING_DIGEST: "true", CRM_PUSH_ENABLED: "false" });
const date = (value: number) => new Date(value).toISOString().slice(0, 10);
const launchTime = new Date("2026-11-10T08:00:00Z"); // 9:00 Budapest
const rows = async () =>
  (
    await env.DB.prepare(
      "SELECT user_id,kind,title,body,url FROM crm_notifications ORDER BY user_id,kind",
    ).all<{ user_id: string; kind: string; title: string; body: string; url: string }>()
  ).results;

async function due(owner = "sales1", count = 1) {
  const insert = env.DB.prepare(
    "INSERT INTO crm_leads(name,owner_id,owner_name,created_by_id,created_by_name,next_follow_up_at) VALUES(?,?,'Teszt',?,'Teszt','2026-01-01')",
  );
  await env.DB.batch(
    Array.from({ length: count }, (_, i) => insert.bind(`Ügyfél ${i}`, owner, owner)),
  );
}

describe("Fortune Cookie sorsolás", () => {
  it("minden héten pontosan 2–3 munkanap, hétvégén soha, személyenként eltérő és stabil", () => {
    const start = Date.parse("2026-11-16T00:00:00Z");
    const patterns = new Set<string>();
    for (let week = 0; week < 80; week++) {
      for (const user of ["sales1", "sales2", "admin1"]) {
        const selected: number[] = [];
        for (let day = 0; day < 7; day++) {
          const today = date(start + (week * 7 + day) * 864e5);
          const plan = fortunePlan(today, user);
          expect(fortunePlan(today, user)).toEqual(plan);
          if (!plan) continue;
          expect(day).toBeLessThan(5);
          expect(plan.minute).toBeGreaterThanOrEqual(510);
          expect(plan.minute).toBeLessThanOrEqual(540);
          expect(FORTUNE_QUOTES).toContain(plan.body);
          selected.push(day);
        }
        expect([2, 3]).toContain(selected.length);
        if (week === 0) patterns.add(selected.join(","));
      }
    }
    expect(patterns.size).toBeGreaterThan(1);
  });

  it("30 különböző szöveg, a mai kivétel mindenkinek más, közeli ismétlés nélkül", () => {
    expect(new Set(FORTUNE_QUOTES).size).toBe(30);
    const launch = Array.from(
      { length: 6 },
      (_, i) => fortunePlan(FORTUNE_LAUNCH_DATE, `colleague-${i}`, i)?.body,
    );
    expect(new Set(launch).size).toBe(6);
    const seen = new Set([fortunePlan(FORTUNE_LAUNCH_DATE, "sales1", 2)?.body]);
    const start = Date.parse(`${FORTUNE_LAUNCH_DATE}T00:00:00Z`);
    let weekdays = 0;
    for (let day = 1; weekdays < 29; day++) {
      const today = date(start + day * 864e5);
      if ([0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay())) continue;
      weekdays++;
      const plan = fortunePlan(today, "sales1", 2);
      if (!plan) continue;
      expect(seen.has(plan.body)).toBe(false);
      seen.add(plan.body);
    }
  });
});

describe("Fortune Cookie kézbesítés", () => {
  it("ma minden aktív felhasználónak külön szöveg, feladat nélkül is, párhuzamos futáskor is egyszer", async () => {
    const db = createDb(env.DB);
    await Promise.all([
      sendFortuneCookies(on(), db, launchTime),
      sendFortuneCookies(on(), db, launchTime),
    ]);
    await sendFortuneCookies(on(), db, launchTime);
    const notifications = await rows();
    expect(notifications).toHaveLength(4);
    expect(new Set(notifications.map((row) => row.body)).size).toBe(4);
    expect(
      notifications.every((row) => row.kind === "fortune_cookie" && row.title === FORTUNE_TITLE),
    ).toBe(true);
    expect(notifications.some((row) => row.user_id === "gone")).toBe(false);
  });

  it("10 ügyfélből egy reggeli összesítő és egy későbbi Fortune Cookie készül, nem ügyfelenkénti push", async () => {
    await due("sales1", 10);
    const db = createDb(env.DB);
    await sendDailyDigest(on(), db, new Date("2026-11-10T07:00:00Z"));
    await sendDailyDigest(on(), db, new Date("2026-11-10T07:01:00Z"));
    await sendFortuneCookies(on(), db, launchTime);
    const mine = (await rows()).filter((row) => row.user_id === "sales1");
    expect(mine).toHaveLength(2);
    expect(mine.find((row) => row.kind === "daily")).toMatchObject({
      title: "Mai feladatlista: 10 utánkövetés",
      url: "/ugyfelek?due=1",
    });
    expect(mine.find((row) => row.kind === "daily")?.body).toContain("és még 7");
    expect(mine.find((row) => row.kind === "fortune_cookie")?.title).toBe(FORTUNE_TITLE);
  });

  it("normál napon csak feladatos, kisorsolt kollégának; a reggel óta elvégzett teendő is számít", async () => {
    await due();
    const start = Date.parse("2026-11-16T00:00:00Z");
    let selected = "";
    for (let i = 0; i < 5; i++) {
      const candidate = date(start + i * 864e5);
      if (fortunePlan(candidate, "sales1")) {
        selected = candidate;
        break;
      }
    }
    expect(selected).not.toBe("");
    const db = createDb(env.DB);
    await sendDailyDigest(on(), db, new Date(`${selected}T07:00:00Z`));
    await env.DB.prepare("UPDATE crm_leads SET status='closed'").run();
    await sendFortuneCookies(on(), db, new Date(`${selected}T08:00:00Z`));
    const cookies = (await rows()).filter((row) => row.kind === "fortune_cookie");
    expect(cookies.map((row) => row.user_id)).toEqual(["sales1"]);
  });

  it("csak a saját kisorsolt percétől 9-ig, budapesti idővel, kapcsoló kikapcsolva soha", async () => {
    const db = createDb(env.DB);
    await sendFortuneCookies(on(), db, new Date("2026-11-10T07:29:00Z"));
    await sendFortuneCookies(on(), db, new Date("2026-11-10T08:01:00Z"));
    await sendFortuneCookies({ ...on(), CRM_MORNING_DIGEST: "false" }, db, launchTime);
    expect(await rows()).toHaveLength(0);
    const users = ["admin1", "lead-mgr", "sales1", "sales2"];
    const firstMinute = Math.min(
      ...users.map((user, i) => fortunePlan(FORTUNE_LAUNCH_DATE, user, i)?.minute ?? 540),
    );
    const before = new Date(
      `2026-11-10T${String(Math.floor((firstMinute - 61) / 60)).padStart(2, "0")}:${String((firstMinute - 61) % 60).padStart(2, "0")}:00Z`,
    );
    await sendFortuneCookies(on(), db, before);
    expect(await rows()).toHaveLength(0);
    await sendFortuneCookies(on(), db, launchTime);
    expect(await rows()).toHaveLength(4);
  });

  it("a meglévő perces ütemező elküldi, a 8 órás összesítő nem küldi el előre", async () => {
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise);
      },
    };
    await runScheduled(
      { cron: "0 6,7 * * *", scheduledTime: Date.parse("2026-11-10T07:00:00Z") },
      on(),
      ctx,
    );
    await Promise.all(pending);
    expect((await rows()).every((row) => row.kind === "daily")).toBe(true);
    pending.length = 0;
    await runScheduled({ cron: "* * * * *", scheduledTime: launchTime.getTime() }, on(), ctx);
    await Promise.all(pending);
    expect((await rows()).filter((row) => row.kind === "fortune_cookie")).toHaveLength(4);
  });

  it("a Fortune Cookie az admin reggeli preferenciáját követi, nem az eseményértesítésekét", async () => {
    const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const peer = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ]);
    const base64 = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    if (!("publicKey" in vapid) || !("publicKey" in peer)) throw new Error("Key pair expected");
    const rawKey = async (key: CryptoKey) => {
      const exported = await crypto.subtle.exportKey("raw", key);
      if (!(exported instanceof ArrayBuffer)) throw new Error("Raw key expected");
      return base64(new Uint8Array(exported));
    };
    const pub = await rawKey(vapid.publicKey);
    const privateJwk = await crypto.subtle.exportKey("jwk", vapid.privateKey);
    const priv = "d" in privateJwk ? privateJwk.d : undefined;
    if (!priv) throw new Error("Private key expected");
    const p256dh = await rawKey(peer.publicKey);
    await env.DB.prepare(
      "INSERT INTO crm_push_subscriptions(user_id,endpoint,p256dh,auth) VALUES('admin1','https://fcm.googleapis.com/fcm/send/test',?,?)",
    )
      .bind(p256dh, base64(crypto.getRandomValues(new Uint8Array(16))))
      .run();
    await env.DB.prepare(
      "INSERT INTO crm_notification_preferences(user_id,push_enabled,morning_digest,event_notifications) VALUES('admin1',1,0,1)",
    ).run();
    const pushEnv = {
      CRM_PUSH_ENABLED: "true",
      VAPID_SUBJECT: "mailto:example@example.test",
      VAPID_SERVER_PUBLIC_KEY: pub,
      VAPID_SERVER_PRIVATE_KEY: priv,
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 }));
    const message = {
      userId: "admin1",
      kind: "fortune_cookie",
      title: FORTUNE_TITLE,
      body: FORTUNE_QUOTES[0],
      dedupeKey: "fortune:2026-11-11:admin1",
    };
    await notify(pushEnv, createDb(env.DB), message, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    await env.DB.prepare(
      "UPDATE crm_notification_preferences SET morning_digest=1,event_notifications=0",
    ).run();
    message.dedupeKey = "fortune:2026-11-12:admin1";
    await notify(pushEnv, createDb(env.DB), message, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("Reggeli értesítések hétvégén és ünnepnapokon", () => {
  it.each(["2026-12-12", "2026-12-13", "2026-12-19"])(
    "%s: nincs feladatlista vagy biztatás, lejárt feladat mellett sem",
    async (day) => {
      await due();
      const db = createDb(env.DB);
      expect(await sendDailyDigest(on(), db, new Date(`${day}T07:00:00Z`))).toMatchObject({
        usersNotified: 0,
        dueCount: 0,
      });
      await sendFortuneCookies(on(), db, new Date(`${day}T08:00:00Z`));
      expect(await rows()).toHaveLength(0);
    },
  );
  it.each([
    "2026-12-24",
    "2026-12-25",
    "2026-12-26",
    "2027-01-01",
    "2027-03-28",
    "2027-03-29",
    "2027-05-17",
  ])("%s: csak ünnepi üdvözlet, feladat nélkül is, felhasználónként egyszer", async (day) => {
    await due();
    const db = createDb(env.DB);
    const now = new Date(`${day}T07:00:00Z`);
    await sendDailyDigest(on(), db, now);
    await sendDailyDigest(on(), db, now);
    await sendFortuneCookies(on(), db, new Date(`${day}T08:00:00Z`));
    const notifications = await rows();
    expect(notifications).toHaveLength(4);
    expect(
      notifications.every(
        (row) => row.kind === "daily" && row.title === "Ünnepi jókívánság" && row.url === "/",
      ),
    ).toBe(true);
    expect(notifications.every((row) => !row.body.includes("Ügyfél"))).toBe(true);
  });
  it("a hétvége után a lejárt feladat ismét szerepel a hétfői listában", async () => {
    await due();
    const db = createDb(env.DB);
    await sendDailyDigest(on(), db, new Date("2026-12-12T07:00:00Z"));
    await sendDailyDigest(on(), db, new Date("2026-12-14T07:00:00Z"));
    expect((await rows()).find((row) => row.user_id === "sales1")).toMatchObject({
      title: "Mai feladatlista: 1 utánkövetés",
      url: "/ugyfelek?due=1",
    });
  });
});
