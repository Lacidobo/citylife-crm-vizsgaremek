import { type Db, tables } from "@crm/db";
import { holidayGreeting, isBusinessDay } from "@crm/domain";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { buildPushRequest, isAllowedPushEndpoint } from "../lib/webpush";
import type { Bindings } from "../types";
import { featureEnabled } from "./features";
import { FORTUNE_LAUNCH_DATE, FORTUNE_TITLE, fortunePlan } from "./fortune-cookie";
import {
  notificationAttention,
  notificationPartnerVisibility,
  notificationWorkState,
} from "./notification-query";

type Notification = typeof tables.crmNotifications.$inferSelect;

export interface NotificationInput {
  userId: string;
  kind: string;
  title: string;
  body: string;
  url?: string;
  leadId?: number | null;
  actorId?: string;
  actorName?: string;
  dedupeKey?: string;
}

type PushEnv = Pick<
  Bindings,
  "CRM_PUSH_ENABLED" | "VAPID_SUBJECT" | "VAPID_SERVER_PUBLIC_KEY" | "VAPID_SERVER_PRIVATE_KEY"
> & { CRM_FEATURE_FLAGS?: string; CRM_BOSS_ID?: string };

/** Push csak bekapcsolt állapotban és teljes VAPID-konfigurációval megy ki. */
export function pushConfigured(env: PushEnv): boolean {
  return (
    env.CRM_PUSH_ENABLED === "true" &&
    !!(env.VAPID_SUBJECT && env.VAPID_SERVER_PUBLIC_KEY && env.VAPID_SERVER_PRIVATE_KEY)
  );
}

const DAILY_QUOTES = [
  "Ma nincs esedékes feladatod. Használd ki a napot egy új ügyfél, egy új ajánlat vagy egy új üzlet megszerzésére!",
  "Üres a mai feladatlistád – ideális alkalom egy régebbi ügyfél utánkövetésére.",
  "Ma nincs sürgős teendőd. Nézz rá a kínálatra, lehet, hogy megtalálod a következő üzletedet.",
  "A mai nap tiszta lappal indul. Egy telefonhívás ma új ügyfelet hozhat.",
  "Nincs mára beütemezett feladatod. Ellenőrizd a nyitott ügyfeleidet és kínálj nekik valami újat!",
  "Ma nincs elmaradt teendőd. Itt az idő egy kis előrelépésre.",
  "A jó üzlet sokszor egyetlen telefonhívással kezdődik. Kinek telefonálsz ma?",
  "Szabad a mai napod – építsd fel a következő sikeres ügyedet.",
];

/** A nap szövege a dátumból (napról napra váltakozik). */
export function dailyQuote(date: string): string {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 864e5);
  return DAILY_QUOTES[
    ((day % DAILY_QUOTES.length) + DAILY_QUOTES.length) % DAILY_QUOTES.length
  ] as string;
}

export const budapestDate = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/** Egy értesítés kiküldése a felhasználó aktív push-feliratkozásaira. Visszaadja a sikeres küldések számát. */
export async function sendPush(
  env: PushEnv,
  db: Db,
  notification: Notification,
  fetcher: typeof fetch = fetch,
): Promise<{ sent: number }> {
  if (notification.leadId) {
    const [visible] = await db
      .select({ id: tables.crmNotifications.id })
      .from(tables.crmNotifications)
      .where(
        and(
          eq(tables.crmNotifications.id, notification.id),
          notificationPartnerVisibility(notification.userId, env.CRM_BOSS_ID || undefined),
        ),
      )
      .limit(1);
    if (!visible) return { sent: 0 };
  }
  if (!pushConfigured(env)) return { sent: 0 };
  const [[preferences], [user]] = await Promise.all([
    db
      .select()
      .from(tables.crmNotificationPreferences)
      .where(eq(tables.crmNotificationPreferences.userId, notification.userId))
      .limit(1),
    db
      .select({ role: tables.crmUsers.role, active: tables.crmUsers.active })
      .from(tables.crmUsers)
      .where(eq(tables.crmUsers.id, notification.userId))
      .limit(1),
  ]);
  // Az adminoknál a push-beállítások (reggeli lista / esemény) is számítanak.
  // A próbaértesítés a tartalmi beállításoktól függetlenül kimegy: az eszköz működését ellenőrzi.
  if (["work_task", "partner_event"].includes(notification.sourceType)) {
    const [visible] = await db
      .select({ id: tables.crmNotifications.id })
      .from(tables.crmNotifications)
      .where(
        and(
          eq(tables.crmNotifications.id, notification.id),
          notificationPartnerVisibility(notification.userId, env.CRM_BOSS_ID || undefined),
          notificationWorkState(),
          eq(tables.crmNotifications.resolvedAt, ""),
        ),
      )
      .limit(1);
    if (!visible) return { sent: 0 };
  }
  const test = notification.kind === "test";
  const morning = notification.kind === "daily" || notification.kind === "fortune_cookie";
  if (
    !user?.active ||
    (user.role === "admin" &&
      !test &&
      (!preferences?.pushEnabled ||
        (morning ? !preferences.morningDigest : !preferences.eventNotifications)))
  ) {
    return { sent: 0 };
  }
  const subscriptions = await db
    .select()
    .from(tables.crmPushSubscriptions)
    .where(
      and(
        eq(tables.crmPushSubscriptions.userId, notification.userId),
        eq(tables.crmPushSubscriptions.active, true),
      ),
    );
  const [unread] = await db
    .select({ value: sql<number>`count(*)`.mapWith(Number) })
    .from(tables.crmNotifications)
    .where(
      notificationAttention(
        notification.userId,
        featureEnabled(env.CRM_FEATURE_FLAGS, "viewing_sms_reminders", notification.userId),
        env.CRM_BOSS_ID || undefined,
      ),
    );
  const vapid = {
    subject: env.VAPID_SUBJECT as string,
    publicKey: env.VAPID_SERVER_PUBLIC_KEY as string,
    privateKey: env.VAPID_SERVER_PRIVATE_KEY as string,
  };
  const now = new Date().toISOString();
  let sent = 0;
  for (const sub of subscriptions) {
    try {
      if (!isAllowedPushEndpoint(sub.endpoint)) throw new Error("Nem támogatott push-szolgáltató.");
      const request = await buildPushRequest(
        {
          data: JSON.stringify({
            title: notification.title,
            body: notification.body,
            url: notification.url,
            badge: unread?.value ?? 0,
            userId: notification.userId,
            notificationId: notification.id,
            tag: `city-life-${notification.kind}-${notification.leadId ?? notification.id}`,
          }),
          ttl: morning ? 21600 : 3600,
          urgency: "normal",
        },
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        vapid,
      );
      const response = await fetcher(sub.endpoint, {
        ...request,
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) {
        sent += 1;
        await db
          .update(tables.crmPushSubscriptions)
          .set({ lastSuccessAt: now, updatedAt: now })
          .where(eq(tables.crmPushSubscriptions.id, sub.id));
      } else if (response.status === 404 || response.status === 410) {
        await db
          .update(tables.crmPushSubscriptions)
          .set({ active: false, updatedAt: now })
          .where(eq(tables.crmPushSubscriptions.id, sub.id));
      } else {
        console.warn(
          JSON.stringify({
            level: "warn",
            event: "push_rejected",
            status: response.status,
            host: new URL(sub.endpoint).host,
          }),
        );
      }
    } catch (error) {
      // Egy feliratkozás hibája nem akadályozza a többit; az endpoint titok, ezért csak a hosztot naplózzuk.
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "push_failed",
          error: error instanceof Error ? error.message : "Error",
          host: sub.endpoint.slice(0, 40).split("/")[2] ?? "",
        }),
      );
    }
  }
  if (sent)
    await db
      .update(tables.crmNotifications)
      .set({ pushedAt: now })
      .where(eq(tables.crmNotifications.id, notification.id));
  return { sent };
}

/**
 * Értesítés létrehozása (és push-küldés). Inaktív vagy ismeretlen címzettnek nem készül; azonos
 * `dedupeKey` esetén a meglévő értesítést adja vissza. Ha van `waitUntil`, a push a válasz után,
 * a háttérben megy ki, így a mentés nem vár a push-szolgáltatókra.
 */
export async function notify(
  env: PushEnv,
  db: Db,
  input: NotificationInput,
  fetcher: typeof fetch = fetch,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Notification | null> {
  const [recipient] = await db
    .select({ id: tables.crmUsers.id, active: tables.crmUsers.active })
    .from(tables.crmUsers)
    .where(eq(tables.crmUsers.id, input.userId))
    .limit(1);
  if (!recipient?.active) return null;
  if (input.dedupeKey) {
    const [existing] = await db
      .select()
      .from(tables.crmNotifications)
      .where(eq(tables.crmNotifications.dedupeKey, input.dedupeKey))
      .orderBy(desc(tables.crmNotifications.id))
      .limit(1);
    if (existing) return existing;
  }
  const [created] = await db
    .insert(tables.crmNotifications)
    .values({
      userId: input.userId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      url: input.url ?? (input.leadId ? `/ugyfelek/${input.leadId}` : "/"),
      leadId: input.leadId ?? null,
      actorId: input.actorId ?? "",
      actorName: input.actorName ?? "",
      dedupeKey: input.dedupeKey ?? "",
    })
    .onConflictDoNothing()
    .returning();
  if (!created) return null;
  const push = sendPush(env, db, created, fetcher);
  if (waitUntil) waitUntil(push.catch(() => undefined));
  else await push;
  return created;
}

/** Hétköznapi reggeli lista; ünnepen csak üdvözlet, sima hétvégén nincs értesítés. */
export async function sendDailyDigest(
  env: PushEnv,
  db: Db,
  now: Date = new Date(),
  fetcher: typeof fetch = fetch,
) {
  const today = budapestDate(now);
  const greeting = holidayGreeting(today);
  if (!greeting && !isBusinessDay(today)) return { date: today, usersNotified: 0, dueCount: 0 };
  const [users, due] = await Promise.all([
    db.select().from(tables.crmUsers).where(eq(tables.crmUsers.active, true)),
    greeting
      ? Promise.resolve([])
      : db
          .select()
          .from(tables.crmLeads)
          .where(
            and(
              ne(tables.crmLeads.status, "closed"),
              ne(tables.crmLeads.nextFollowUpAt, ""),
              sql`${tables.crmLeads.nextFollowUpAt} <= ${today}`,
            ),
          ),
  ]);
  let usersNotified = 0;
  let dueCount = 0;
  for (const user of users) {
    const mine = due.filter((lead) => lead.ownerId === user.id);
    dueCount += mine.length;
    const hasDue = mine.length > 0;
    const names = mine
      .slice(0, 3)
      .map((lead) => lead.name)
      .join(", ");
    const extra = mine.length > 3 ? ` és még ${mine.length - 3}` : "";
    const created = await notify(
      env,
      db,
      {
        userId: user.id,
        kind: "daily",
        title: greeting
          ? "Ünnepi jókívánság"
          : hasDue
            ? `Mai feladatlista: ${mine.length} utánkövetés`
            : "Mai lendület",
        body: greeting ?? (hasDue ? `${names}${extra}` : dailyQuote(today)),
        url: hasDue ? "/ugyfelek?due=1" : "/",
        dedupeKey: `daily:${today}:${user.id}`,
      },
      fetcher,
    );
    if (created) usersNotified += 1;
  }
  return { date: today, usersNotified, dueCount };
}

/** Külön biztatás 8:30–9:00 között, heti 2–3 kisorsolt munkanapon, feladatos kollégáknak. */
export async function sendFortuneCookies(
  env: PushEnv & Pick<Bindings, "CRM_MORNING_DIGEST">,
  db: Db,
  now: Date = new Date(),
  fetcher: typeof fetch = fetch,
) {
  const result = { created: 0 };
  if (env.CRM_MORNING_DIGEST !== "true") return result;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Budapest",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const time = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const minute = Number(time.hour) * 60 + Number(time.minute);
  if (minute < 510 || minute > 540) return result;
  const today = budapestDate(now);
  if (!isBusinessDay(today)) return result;
  const [users, due, daily, sent] = await Promise.all([
    db
      .select()
      .from(tables.crmUsers)
      .where(eq(tables.crmUsers.active, true))
      .orderBy(tables.crmUsers.id),
    db
      .select({ ownerId: tables.crmLeads.ownerId })
      .from(tables.crmLeads)
      .where(
        and(
          ne(tables.crmLeads.status, "closed"),
          ne(tables.crmLeads.nextFollowUpAt, ""),
          sql`${tables.crmLeads.nextFollowUpAt} <= ${today}`,
        ),
      ),
    db
      .select({ userId: tables.crmNotifications.userId })
      .from(tables.crmNotifications)
      .where(
        and(
          eq(tables.crmNotifications.kind, "daily"),
          eq(tables.crmNotifications.url, "/ugyfelek?due=1"),
          sql`${tables.crmNotifications.dedupeKey} LIKE ${`daily:${today}:%`}`,
        ),
      ),
    db
      .select({ userId: tables.crmNotifications.userId })
      .from(tables.crmNotifications)
      .where(sql`${tables.crmNotifications.dedupeKey} LIKE ${`fortune:${today}:%`}`),
  ]);
  const eligible = new Set([...due.map((row) => row.ownerId), ...daily.map((row) => row.userId)]);
  const existing = new Set(sent.map((row) => row.userId));
  for (const [index, user] of users.entries()) {
    const plan = fortunePlan(today, user.id, index);
    if (!plan || minute < plan.minute || existing.has(user.id)) continue;
    if (today !== FORTUNE_LAUNCH_DATE && !eligible.has(user.id)) continue;
    const created = await notify(
      env,
      db,
      {
        userId: user.id,
        kind: "fortune_cookie",
        title: FORTUNE_TITLE,
        body: plan.body,
        url: "/",
        dedupeKey: `fortune:${today}:${user.id}`,
      },
      fetcher,
    );
    if (created) result.created++;
  }
  return result;
}
