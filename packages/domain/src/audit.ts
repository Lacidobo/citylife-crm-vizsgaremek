// Aktivitás- és tevékenységmérés (audit): a hatékony használati idő 30 másodperces bitmaszkokban, belépési napló,
// tevékenységnapló. Tiszta logika: konfiguráció, dátumtartomány, szívverés-ellenőrzés, maszk-számítás, CSV.
// A régi audit-domain.mjs / audit-logins.mjs / audit-events.mjs / audit-worker.mjs tiszta részeinek portja.

/** Alapértelmezett "főnök" azonosító: csak ő olvashatja a riportokat. */
export const AUDIT_BOSS_ID = "szilagyi-laszlo";
export const AUDIT_COOKIE = "crm_usage_session";
export const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export class AuditError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface AuditConfig {
  enabled: boolean;
  usage: boolean;
  logins: boolean;
  actions: boolean;
  idleMs: number;
  heartbeatMs: number;
}

/** A CRM_AUDIT_CONFIG változóból; hibás JSON esetén minden kikapcsolva. */
export function auditConfig(env: { CRM_AUDIT_CONFIG?: string }): AuditConfig {
  try {
    const raw = JSON.parse(env.CRM_AUDIT_CONFIG || "{}");
    const idle = Number(raw.idleSeconds);
    return {
      enabled: raw.enabled === true,
      usage: raw.usage !== false,
      logins: raw.logins === true,
      actions: raw.actions === true,
      idleMs: Number.isInteger(idle) && idle >= 60 && idle <= 600 ? idle * 1000 : 180_000,
      heartbeatMs: 15_000,
    };
  } catch {
    return {
      enabled: false,
      usage: false,
      logins: false,
      actions: false,
      idleMs: 180_000,
      heartbeatMs: 15_000,
    };
  }
}

export function requireEnabled(env: { CRM_AUDIT_CONFIG?: string }): AuditConfig {
  const config = auditConfig(env);
  if (!config.enabled) throw new AuditError(404, "A naplózás nincs bekapcsolva.");
  return config;
}

export function requireBoss(
  actor: { id?: string } | null | undefined,
  boss: string = AUDIT_BOSS_ID,
): void {
  if (actor?.id !== boss) throw new AuditError(403, "A kimutatás kizárólag BOSS részére elérhető.");
}

/** Budapesti naptári nap (`YYYY-MM-DD`) a ms-időbélyegből. */
export const dayKey = (ms: number): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));

export function dateKey(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  ) {
    throw new AuditError(400, "Hibás dátum.");
  }
  return value;
}

/** Zárt dátumtartomány, legfeljebb 93 nap; a napok listájával. */
export function dateRange(from: unknown, to: unknown) {
  dateKey(from);
  dateKey(to);
  const length = (Date.parse(to as string) - Date.parse(from as string)) / 86_400_000 + 1;
  if (length < 1 || length > 93)
    throw new AuditError(400, "Legfeljebb 93 napos dátumtartomány választható.");
  return {
    from: from as string,
    to: to as string,
    days: Array.from({ length }, (_, i) =>
      new Date(Date.parse(from as string) + i * 86_400_000).toISOString().slice(0, 10),
    ),
  };
}

/** Összesítési időszak kulcsa: nap, hét (hétfő) vagy hónap. */
export function periodKey(day: string, mode: string): string {
  if (mode === "month") return day.slice(0, 7);
  if (mode === "week") {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  return day;
}

export function popcount(mask: number): number {
  let n = mask >>> 0;
  let count = 0;
  while (n) {
    n &= n - 1;
    count++;
  }
  return count;
}

export function deviceType(agent: unknown): string {
  const ua = String(agent || "");
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh|Mac OS/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "Egyéb";
}

export function sessionCookie(id: string, secure = true, clear = false): string {
  return `${AUDIT_COOKIE}=${clear ? "" : id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : 7_776_000}${secure ? "; Secure" : ""}`;
}

/** A munkamenet-süti azonosítója, ha pontosan egy érvényes van. */
export function cookieId(request: Request): string | null {
  const matches = (request.headers.get("Cookie") || "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.startsWith(`${AUDIT_COOKIE}=`));
  if (matches.length !== 1) return null;
  const id = (matches[0] as string).slice(AUDIT_COOKIE.length + 1);
  return UUID_PATTERN.test(id) ? id : null;
}

type Input = Record<string, any> | null | undefined;

export function helloPayload(p: Input) {
  if (!p || !UUID_PATTERN.test(p.deviceId) || !UUID_PATTERN.test(p.tabId))
    throw new AuditError(400, "Hibás munkamenet-azonosító.");
  return { deviceId: p.deviceId as string, tabId: p.tabId as string };
}

export function heartbeatPayload(p: Input) {
  if (
    !p ||
    !UUID_PATTERN.test(p.tabId) ||
    !Number.isSafeInteger(p.sequence) ||
    p.sequence < 1 ||
    p.sequence > 2_147_483_647 ||
    typeof p.visible !== "boolean" ||
    typeof p.focused !== "boolean" ||
    typeof p.interacted !== "boolean"
  ) {
    throw new AuditError(400, "Hibás aktivitási jelzés.");
  }
  if (!Array.isArray(p.segments) || p.segments.length > 8)
    throw new AuditError(400, "Túl sok aktivitási intervallum.");
  for (const segment of p.segments) {
    if (
      !segment ||
      !Number.isInteger(segment.startAgeMs) ||
      !Number.isInteger(segment.endAgeMs) ||
      segment.startAgeMs < 0 ||
      segment.startAgeMs > 30_000 ||
      segment.endAgeMs < 0 ||
      segment.endAgeMs >= segment.startAgeMs
    ) {
      throw new AuditError(400, "Hibás időintervallum.");
    }
  }
  if (
    p.interacted &&
    (!Number.isInteger(p.interactionAgeMs) ||
      p.interactionAgeMs < 0 ||
      p.interactionAgeMs > 600_000)
  )
    throw new AuditError(400, "Hibás interakciós idő.");
  return p;
}

export interface TabState {
  last_heartbeat_ms: number;
  last_interaction_ms: number | null;
  sequence: number;
}
export interface Segment {
  start: number;
  end: number;
}

/**
 * Egy szívverés által igazolható időszakok. Kései visszahívás (alvás/hálózati szünet után) nem kap visszamenőleges
 * jóváírást; az aktív idő csak látható, fókuszban lévő lapon, a legutóbbi interakciótól számított tétlenségi
 * határon belül számít.
 */
export function checkedWindow(
  tab: TabState,
  p: Record<string, any>,
  now: number,
  cfg: Pick<AuditConfig, "idleMs">,
) {
  const gap = now - tab.last_heartbeat_ms;
  const fresh = gap > 0 && gap <= 45_000;
  let interaction = tab.last_interaction_ms;
  if (p.interacted)
    interaction = Math.max(interaction || 0, now - Math.min(p.interactionAgeMs, cfg.idleMs));
  const start = Math.max(tab.last_heartbeat_ms - (tab.sequence > 0 ? 2000 : 0), now - 30_000);
  const permissions: Segment[] = [];
  if (tab.last_interaction_ms !== null && tab.last_interaction_ms !== undefined)
    permissions.push({ start: tab.last_interaction_ms, end: tab.last_interaction_ms + cfg.idleMs });
  if (p.interacted)
    permissions.push({
      start: now - Math.min(p.interactionAgeMs, cfg.idleMs),
      end: now - Math.min(p.interactionAgeMs, cfg.idleMs) + cfg.idleMs,
    });
  const eligible = fresh && p.visible && p.focused;
  const segments = eligible
    ? (p.segments as { startAgeMs: number; endAgeMs: number }[])
        .flatMap((s) =>
          permissions.map((permission) => ({
            start: Math.max(start, now - s.startAgeMs, permission.start),
            end: Math.min(now - s.endAgeMs, permission.end),
          })),
        )
        .filter((s) => s.end > s.start)
    : [];
  return {
    segments,
    open: fresh ? [{ start: Math.max(tab.last_heartbeat_ms, now - 30_000), end: now }] : [],
    interaction,
    gap,
  };
}

export interface MaskRow {
  userId: string;
  bucket: number;
  day: string;
  active: number;
  open: number;
}

/** Időszakok → 30 másodperces vödrök 30 bites (másodpercenkénti) maszkjai. A VAGY művelet kommutatív: átfedő lapok nem duplázzák az időt. */
export function masksFor(userId: string, active: Segment[], open: Segment[]): MaskRow[] {
  const map = new Map<number, MaskRow>();
  const fill = (segments: Segment[], key: "active" | "open") => {
    for (const segment of segments) {
      for (
        let second = Math.round(segment.start / 1000);
        second < Math.round(segment.end / 1000);
        second++
      ) {
        const bucket = Math.floor(second / 30) * 30_000;
        if (!map.has(bucket))
          map.set(bucket, { userId, bucket, day: dayKey(bucket), active: 0, open: 0 });
        (map.get(bucket) as MaskRow)[key] |= 1 << (second % 30);
      }
    }
  };
  fill(active, "active");
  fill(open, "open");
  return [...map.values()];
}

/** CSV-cella: idézőjelezett, képlet-injektálás ellen aposztróffal védett. */
export function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export const hhmm = (seconds: number): string =>
  `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}`;

const fmtTime = (ms: number | null | undefined) =>
  ms
    ? new Intl.DateTimeFormat("hu-HU", {
        timeZone: "Europe/Budapest",
        dateStyle: "short",
        timeStyle: "medium",
      }).format(new Date(ms))
    : "";
const csv = (rows: unknown[][]) => `﻿${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}`;

export function activityCsv(result: {
  rows: {
    name: string;
    period: string;
    firstActivity: number | null;
    lastActivity: number | null;
    activeSeconds: number;
    openSeconds: number;
    sessions: number;
    devices: number;
  }[];
}): string {
  return csv([
    [
      "Kolléga",
      "Időszak",
      "Első aktivitás",
      "Utolsó aktivitás",
      "Aktív idő",
      "Igazolt megnyitott idő",
      "Munkamenetek",
      "Eszközök",
    ],
    ...result.rows.map((r) => [
      r.name,
      r.period,
      fmtTime(r.firstActivity),
      fmtTime(r.lastActivity),
      hhmm(r.activeSeconds),
      hhmm(r.openSeconds),
      r.sessions,
      r.devices,
    ]),
  ]);
}

export function loginCsv(report: { rows: Record<string, any>[] }): string {
  return csv([
    [
      "CRM user ID",
      "Kolléga",
      "Bejelentkezési cím",
      "Igazolt CRM-belépés",
      "Munkamenet",
      "Eszköz",
      "Utolsó interakció",
      "Explicit kijelentkezés",
    ],
    ...report.rows.map((r) => [
      r.user_id,
      r.user_name,
      r.login_email || "",
      fmtTime(r.started_at_ms),
      r.session_id,
      r.device_type,
      fmtTime(r.last_activity_ms),
      fmtTime(r.explicit_logout_ms),
    ]),
  ]);
}

export const EVENT_LABELS: Record<string, string> = {
  customer_create: "Ügyfél létrehozása",
  customer_update: "Ügyféladat módosítása",
  requirements_update: "Ügyféligény módosítása",
  property_pair: "Ingatlan párosítása",
  fresh_create: "Fresh Meat ingatlan létrehozása",
  fresh_update: "Fresh Meat ingatlan módosítása",
  customer_transfer: "Ügyfél átadása",
  case_close: "Ügy lezárása",
  viewing_create: "Megtekintés rögzítése",
  viewing_update: "Megtekintés módosítása",
  offer_sent: "Ajánlatküldés ténye",
};

export function eventCsv(result: { rows: Record<string, any>[] }): string {
  const fmt = (ms: number) =>
    new Intl.DateTimeFormat("hu-HU", {
      timeZone: "Europe/Budapest",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date(ms));
  return csv([
    ["Időpont", "CRM user ID", "Kolléga", "Művelet", "Rekordtípus", "Rekordazonosító"],
    ...result.rows.map((r) => [
      fmt(r.happened_at_ms),
      r.actor_id,
      r.actor_name,
      r.label || EVENT_LABELS[r.action_type],
      r.record_type,
      r.record_id,
    ]),
  ]);
}

/** Belépési napló lapozó: `időbélyeg:munkamenet-azonosító`; üres érték = a legelső oldal. */
export function loginCursor(value: unknown) {
  if (!value) return { stamp: 9_007_199_254_740_991, id: "~" };
  const [stamp, id, ...rest] = String(value).split(":");
  const ms = Number(stamp);
  if (rest.length || !Number.isSafeInteger(ms) || ms < 0 || !UUID_PATTERN.test(id as string))
    throw new AuditError(400, "Hibás lapozási azonosító.");
  return { stamp: ms, id: id as string };
}

/** Tevékenységnapló lapozó: `időbélyeg:sorszám`. */
export function eventCursor(value: unknown) {
  if (!value) return { stamp: 9_007_199_254_740_991, id: 9_007_199_254_740_991 };
  const parts = String(value).split(":");
  const stamp = Number(parts[0]);
  const id = Number(parts[1]);
  if (
    parts.length !== 2 ||
    !Number.isSafeInteger(stamp) ||
    !Number.isSafeInteger(id) ||
    stamp < 0 ||
    id < 1
  )
    throw new AuditError(400, "Hibás lapozás.");
  return { stamp, id };
}
