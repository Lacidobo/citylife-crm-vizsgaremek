// Ütemezett feladatok (Cron Triggers). Kifejezésenként külön ág, hogy az egyik ne takarja el a másikat:
//  - "* * * * *"   percenként: esedékes megtekintés-SMS emlékeztetők létrehozása
//  - "0 6,7 * * *" reggeli lista, de csak ha a CRM_MORNING_DIGEST be van kapcsolva, és budapesti idő szerint 8 óra van
//                  (a nyári/téli időszámítás miatt a két UTC-s időpont közül mindig pontosan egy esik 8:00-ra)
import { createDb } from "@crm/db";
import { effectiveEnv } from "./services/app-settings";
import { processNotificationCenter } from "./services/notification-center";
import { sendDailyDigest, sendFortuneCookies } from "./services/notifications";
import { processDueReminders } from "./services/viewing-sms";
import type { Bindings } from "./types";

export const REMINDER_CRON = "* * * * *";
export const DIGEST_CRON = "0 6,7 * * *";

const budapestHour = (now: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Budapest",
    hour: "2-digit",
    hour12: false,
  }).format(now);

export async function runScheduled(
  controller: { cron: string; scheduledTime?: number },
  baseEnv: Bindings,
  ctx: { waitUntil(promise: Promise<unknown>): void },
): Promise<void> {
  // Az admin felületen mentett beállítások (pl. reggeli lista, push) az ütemezett futásra is érvényesek.
  const env = await effectiveEnv(baseEnv);
  const now = new Date(controller.scheduledTime ?? Date.now());
  if (controller.cron === REMINDER_CRON) {
    ctx.waitUntil(processNotificationCenter(env, now));
    ctx.waitUntil(
      processDueReminders(env, now.getTime()).then((r) =>
        r.created
          ? console.log(
              JSON.stringify({ level: "info", event: "sms_reminders", created: r.created }),
            )
          : undefined,
      ),
    );
    ctx.waitUntil(
      sendFortuneCookies(env, createDb(env.DB), now).then((r) =>
        r.created
          ? console.log(JSON.stringify({ level: "info", event: "fortune_cookie", ...r }))
          : undefined,
      ),
    );
    return;
  }
  if (controller.cron === DIGEST_CRON) {
    if (env.CRM_MORNING_DIGEST !== "true" || budapestHour(now) !== "08") return;
    ctx.waitUntil(
      sendDailyDigest(env, createDb(env.DB), now).then((r) =>
        console.log(JSON.stringify({ level: "info", event: "morning_digest", ...r })),
      ),
    );
  }
}
