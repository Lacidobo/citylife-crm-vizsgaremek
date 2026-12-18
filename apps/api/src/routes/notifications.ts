// /api/notifications: értesítések listája, push-feliratkozás, olvasottság, beállítások.

import { createDb, tables } from "@crm/db";
import { isNotificationCategory, type NotificationSummary } from "@crm/domain";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { featureEnabled } from "../services/features";
import { notificationDay, syncNotificationSources } from "../services/notification-center";
import {
  notificationAttention,
  notificationCategory,
  notificationPartnerVisibility,
} from "../services/notification-query";
import { notify, pushConfigured } from "../services/notifications";
import type { AppEnv } from "../types";

export const notifications = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status });

notifications.get("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const { crmNotifications: n, crmNotificationPreferences: p, crmPushSubscriptions: s } = tables;
    const now = new Date();
    const category = c.req.query("category") ?? "";
    if (category && !isNotificationCategory(category)) return fail(400, "Érvénytelen kategória.");
    const categoryExpression = notificationCategory(notificationDay(now).day);
    await syncNotificationSources(c.env, viewer, now);
    const before = Number(c.req.query("before"));
    const pendingOnly = c.req.query("pending") === "1";
    const smsAllowed = featureEnabled(c.env.CRM_FEATURE_FLAGS, "viewing_sms_reminders", viewer.id);
    const [list, prefs, subscription] = await db.batch([
      db
        .select()
        .from(n)
        .where(
          and(
            eq(n.userId, viewer.id),
            notificationPartnerVisibility(viewer.id, c.env.CRM_BOSS_ID || undefined),
            Number.isSafeInteger(before) && before > 0 ? lt(n.id, before) : undefined,
            pendingOnly
              ? notificationAttention(viewer.id, smsAllowed, c.env.CRM_BOSS_ID || undefined)
              : undefined,
            category ? eq(categoryExpression, category) : undefined,
          ),
        )
        .orderBy(desc(n.id))
        .limit(101),
      db.select().from(p).where(eq(p.userId, viewer.id)).limit(1),
      db
        .select({ endpoint: s.endpoint })
        .from(s)
        .where(and(eq(s.userId, viewer.id), eq(s.active, true))),
    ]);
    const admin = viewer.role === "admin";
    const pref = prefs[0];
    // Az SMS-emlékeztetők csak a funkcióhoz hozzáférő felhasználónak jelennek meg (a régi kapu is így szűrt).
    const hidden = smsAllowed ? [] : list.filter((item) => item.kind === "viewing_sms_reminder");
    const visible = list.slice(0, 100).filter((item) => !hidden.includes(item));

    const [counts, pending, groups, unreadRows] = await db.batch([
      db
        .select({
          attention: sql<number>`count(*)`.mapWith(Number),
        })
        .from(n)
        .where(notificationAttention(viewer.id, smsAllowed, c.env.CRM_BOSS_ID || undefined)),
      db
        .select()
        .from(n)
        .where(notificationAttention(viewer.id, smsAllowed, c.env.CRM_BOSS_ID || undefined))
        .orderBy(desc(n.id))
        .limit(100),
      db
        .select({ category: categoryExpression, count: sql<number>`count(*)`.mapWith(Number) })
        .from(n)
        .where(notificationAttention(viewer.id, smsAllowed, c.env.CRM_BOSS_ID || undefined))
        .groupBy(categoryExpression),
      db
        .select({ unread: sql<number>`count(*)`.mapWith(Number) })
        .from(n)
        .where(
          and(
            eq(n.userId, viewer.id),
            eq(n.readAt, ""),
            notificationPartnerVisibility(viewer.id, c.env.CRM_BOSS_ID || undefined),
            smsAllowed ? undefined : sql`${n.kind}<>'viewing_sms_reminder'`,
          ),
        ),
    ]);
    const summary: NotificationSummary[] = groups.filter((group): group is NotificationSummary =>
      isNotificationCategory(group.category),
    );
    // Read the existing booking, never manufacture an end time or expose non-participant details.
    const sourceIds = [
      ...new Set(
        [...visible, ...pending]
          .filter((item) => !item.resolvedAt && item.sourceType.startsWith("office_"))
          .map((item) => item.sourceId),
      ),
    ];
    const details = new Map<
      string,
      { start_at: string; end_at: string; room: string; topic: string; participants_json: string }
    >();
    if (sourceIds.length) {
      const { results } =
        await c.env.DB.prepare(`SELECT id,start_at,end_at,room,topic,participants_json FROM crm_office_bookings b
        WHERE id IN (SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM json_each(b.participants_json) p WHERE json_extract(p.value,'$.id')=?)`)
          .bind(JSON.stringify(sourceIds), viewer.id)
          .all<{
            id: string;
            start_at: string;
            end_at: string;
            room: string;
            topic: string;
            participants_json: string;
          }>();
      for (const booking of results) details.set(booking.id, booking);
    }
    const withDetails = (item: typeof n.$inferSelect) => {
      const booking = !item.resolvedAt ? details.get(item.sourceId) : undefined;
      if (!booking || booking.start_at !== item.eventAt) return item;
      return {
        ...item,
        eventDetails: {
          endAt: booking.end_at,
          location: booking.room === "sofa" ? "Iroda – Kanapé" : "Iroda – Tárgyaló",
          topic: booking.topic,
          participantNames: (JSON.parse(booking.participants_json) as { name: string }[]).map(
            (person) => person.name,
          ),
        },
      };
    };
    const serverNow = now.toISOString();
    const snoozedUntil = pref?.snoozedUntil ?? "";
    return Response.json(
      {
        userId: viewer.id,
        serverNow,
        snoozedUntil,
        popupEligible: (counts[0]?.attention ?? 0) > 0 && snoozedUntil <= serverNow,
        attentionCount: counts[0]?.attention ?? 0,
        summary,
        pending: pending.map(withDetails),
        hasMore: list.length > 100,
        nextCursor: list.length > 100 ? list[99]?.id : null,
        notifications: visible.slice(0, 100).map(withDetails),
        unreadCount: unreadRows[0]?.unread ?? 0,
        pushConfigured: pushConfigured(c.env),
        pushEnabled: !!(subscription.length && (!admin || pref?.pushEnabled)),
        // Az eszközönkénti állapothoz: a böngésző saját feliratkozása ezek között van-e.
        pushEndpoints: subscription.map((item) => item.endpoint),
        morningDigest: admin ? (pref?.morningDigest ?? true) : true,
        eventNotifications: admin ? (pref?.eventNotifications ?? true) : true,
        canManagePreferences: admin,
        // A reggeli lista irodaszinten (Admin → Rendszer) is kikapcsolható; ilyenkor senkinek nem megy ki.
        digestEnabled: c.env.CRM_MORNING_DIGEST === "true",
        publicKey: c.env.VAPID_SERVER_PUBLIC_KEY ?? "",
      },
      { headers: noStore },
    );
  } catch (error) {
    return fail(
      500,
      error instanceof Error ? error.message : "Az értesítések betöltése nem sikerült.",
    );
  }
});

notifications.post("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const db = createDb(c.env.DB);
    const { crmNotifications: n, crmNotificationPreferences: p, crmPushSubscriptions: s } = tables;
    const body = (await c.req.json()) as Record<string, any>;
    const action = String(body.action ?? "");
    const now = new Date().toISOString();
    const admin = viewer.role === "admin";

    if (action === "subscribe") {
      const endpoint = String(body.subscription?.endpoint ?? "").trim();
      const p256dh = String(body.subscription?.keys?.p256dh ?? "").trim();
      const auth = String(body.subscription?.keys?.auth ?? "").trim();
      if (!pushConfigured(c.env))
        return fail(503, "A push szolgáltatás szerveroldali beállítása még hiányzik.");
      if (!endpoint.startsWith("https://") || p256dh.length < 40 || auth.length < 8)
        return fail(400, "Érvénytelen push-feliratkozás.");
      const userAgent = c.req.header("user-agent") ?? "";
      const [existing] = await db.select().from(s).where(eq(s.endpoint, endpoint)).limit(1);
      if (existing) {
        await db
          .update(s)
          .set({ userId: viewer.id, p256dh, auth, active: true, userAgent, updatedAt: now })
          .where(eq(s.id, existing.id));
      } else {
        await db.insert(s).values({
          userId: viewer.id,
          endpoint,
          p256dh,
          auth,
          userAgent,
          active: true,
          updatedAt: now,
        });
      }
      await db
        .insert(p)
        .values({
          userId: viewer.id,
          pushEnabled: true,
          morningDigest: true,
          eventNotifications: true,
          updatedAt: now,
        })
        .onConflictDoUpdate({ target: p.userId, set: { pushEnabled: true, updatedAt: now } });
      return Response.json({ success: true });
    }

    if (action === "unsubscribe") {
      // Bárki leiratkoztathatja a saját eszközét; az összes eszköz egyszerre csak adminnak.
      const endpoint = String(body.endpoint ?? "").trim();
      if (!endpoint && !admin) return fail(400, "Hiányzik az eszköz azonosítója.");
      await db
        .update(s)
        .set({ active: false, updatedAt: now })
        .where(
          endpoint
            ? and(eq(s.userId, viewer.id), eq(s.endpoint, endpoint))
            : eq(s.userId, viewer.id),
        );
      // A fiókszintű jelző csak akkor kapcsol ki, ha már egyetlen eszköz sincs feliratkozva.
      const remaining = await db
        .select({ id: s.id })
        .from(s)
        .where(and(eq(s.userId, viewer.id), eq(s.active, true)))
        .limit(1);
      if (!remaining.length)
        await db
          .insert(p)
          .values({ userId: viewer.id, pushEnabled: false, updatedAt: now })
          .onConflictDoUpdate({ target: p.userId, set: { pushEnabled: false, updatedAt: now } });
      return Response.json({ success: true });
    }

    if (action === "mark_seen") {
      const ids = Array.isArray(body.ids) ? body.ids : [];
      if (
        !ids.length ||
        ids.length > 100 ||
        ids.some((id: unknown) => !Number.isSafeInteger(id) || Number(id) <= 0)
      )
        return fail(400, "Érvénytelen értesítések.");
      await db
        .update(n)
        .set({ readAt: now })
        .where(and(eq(n.userId, viewer.id), eq(n.readAt, ""), inArray(n.id, ids)));
      return Response.json({ success: true }, { headers: noStore });
    }
    if (action === "snooze") {
      // Server time is authoritative. Never accept a client deadline/duration.
      const snoozedUntil = new Date(Date.now() + 30 * 60_000).toISOString();
      await db
        .insert(p)
        .values({ userId: viewer.id, snoozedUntil, updatedAt: now })
        .onConflictDoUpdate({ target: p.userId, set: { snoozedUntil, updatedAt: now } });
      return Response.json({ success: true, snoozedUntil, serverNow: now }, { headers: noStore });
    }
    if (action === "acknowledge") {
      const id = Number(body.id);
      if (!Number.isSafeInteger(id) || id <= 0) return fail(400, "Érvénytelen értesítés.");
      await syncNotificationSources(c.env, viewer);
      const [item] = await db
        .select()
        .from(n)
        .where(
          and(
            eq(n.id, id),
            eq(n.userId, viewer.id),
            notificationPartnerVisibility(viewer.id, c.env.CRM_BOSS_ID || undefined),
          ),
        )
        .limit(1);
      if (!item) return fail(404, "Az értesítés nem található.");
      if (item.requiresResponse && !item.resolvedAt)
        return fail(409, "A meghívóra a foglalás részleteinél válaszolj.");
      if (!item.resolvedAt)
        await db
          .update(n)
          .set({ resolvedAt: now, readAt: item.readAt || now })
          .where(and(eq(n.id, id), eq(n.userId, viewer.id), eq(n.requiresResponse, false)));
      return Response.json({ success: true }, { headers: noStore });
    }

    if (action === "mark_read") {
      const id = Number(body.id);
      if (!Number.isInteger(id)) return fail(400, "Érvénytelen értesítés.");
      await db
        .update(n)
        .set({ readAt: now })
        .where(
          and(
            eq(n.id, id),
            eq(n.userId, viewer.id),
            notificationPartnerVisibility(viewer.id, c.env.CRM_BOSS_ID || undefined),
          ),
        );
      return Response.json({ success: true });
    }

    if (action === "mark_all_read") {
      await db.update(n).set({ readAt: now }).where(eq(n.userId, viewer.id));
      return Response.json({ success: true });
    }

    if (action === "preferences") {
      if (!admin) return fail(403, "Az értesítési beállításokat csak adminisztrátor módosíthatja.");
      const morningDigest = body.morningDigest !== false;
      const eventNotifications = body.eventNotifications !== false;
      await db
        .insert(p)
        .values({ userId: viewer.id, morningDigest, eventNotifications, updatedAt: now })
        .onConflictDoUpdate({
          target: p.userId,
          set: { morningDigest, eventNotifications, updatedAt: now },
        });
      return Response.json({ success: true });
    }

    if (action === "test_push") {
      const created = await notify(c.env, db, {
        userId: viewer.id,
        kind: "test",
        title: "City Life próbaértesítés",
        body: "A telefonos értesítések működnek.",
        actorId: viewer.id,
        actorName: viewer.name,
        dedupeKey: `test:${viewer.id}:${Date.now()}`,
      });
      // A válasz jelzi, hogy ténylegesen kiment-e push (nincs feliratkozott eszköz → nem).
      const [sentRow] = created
        ? await db.select({ pushedAt: n.pushedAt }).from(n).where(eq(n.id, created.id)).limit(1)
        : [];
      return Response.json({ success: true, sent: !!sentRow?.pushedAt });
    }

    return fail(400, "Ismeretlen értesítési művelet.");
  } catch (error) {
    return fail(
      500,
      error instanceof Error ? error.message : "Az értesítési művelet nem sikerült.",
    );
  }
});
