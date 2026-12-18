// Audit-szolgáltatások: használati idő (munkamenetek, szívverések, 30 mp-es maszkok), belépési napló,
// tevékenységnapló. A SQL szó szerint a régi audit-usage / audit-logins / audit-events modulokból való.
import {
  AuditError,
  auditConfig,
  checkedWindow,
  cookieId,
  dateRange,
  dayKey,
  deviceType,
  EVENT_LABELS,
  eventCursor,
  heartbeatPayload,
  helloPayload,
  loginCursor,
  masksFor,
  periodKey,
  popcount,
  type TabState,
} from "@crm/domain";

export interface AuditEnv {
  DB: D1Database;
  CRM_AUDIT_CONFIG?: string;
}
export interface AuditActor {
  id: string;
  name: string;
  email?: string | null;
}
type Row = Record<string, any>;
/** A lapfül-sor a megfigyelt (heartbeat) időkkel: SQL-ből jön, az ablakszámítás ezt várja. */
type TabRow = TabState & Record<string, any>;
const all = async (db: D1Database, sql: string, ...params: unknown[]): Promise<Row[]> =>
  ((
    await db
      .prepare(sql)
      .bind(...params)
      .all<Row>()
  ).results ?? []) as Row[];

// --- Belépési napló ---------------------------------------------------------------------------

export async function recordLogin(env: AuditEnv, actor: AuditActor, session: Row) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO crm_audit_logins(session_id,user_id,user_name,login_email,device_type,started_at_ms,started_day) VALUES(?,?,?,?,?,?,?)",
  )
    .bind(
      session.id,
      actor.id,
      actor.name,
      actor.email || null,
      session.device_type,
      session.opened_at_ms,
      dayKey(session.opened_at_ms),
    )
    .run();
}

export async function recordLogout(
  env: AuditEnv,
  actor: AuditActor,
  session: Row | null,
  now: number,
) {
  if (session)
    await env.DB.prepare(
      "UPDATE crm_audit_logins SET explicit_logout_ms=? WHERE session_id=? AND user_id=? AND explicit_logout_ms IS NULL",
    )
      .bind(now, session.id, actor.id)
      .run();
}

/** Más e-mail-címmel érkezett ugyanabba a munkamenetbe → új munkamenet kell. */
export async function identityChanged(env: AuditEnv, actor: AuditActor, session: Row | null) {
  if (!session || !actor.email) return false;
  const row = await env.DB.prepare(
    "SELECT login_email FROM crm_audit_logins WHERE session_id=? AND user_id=?",
  )
    .bind(session.id, actor.id)
    .first<Row>();
  return Boolean(row?.login_email && row.login_email !== actor.email);
}

export async function loginReport(env: AuditEnv, filters: Row) {
  const range = dateRange(filters.from, filters.to);
  const cursor = loginCursor(filters.cursor);
  const user = filters.userId || "";
  const rows = await all(
    env.DB,
    `SELECT l.*,s.last_activity_ms FROM crm_audit_logins l JOIN crm_usage_sessions s ON s.id=l.session_id WHERE l.started_day BETWEEN ? AND ? AND (?='' OR l.user_id=?) AND (l.started_at_ms<? OR (l.started_at_ms=? AND l.session_id<?)) ORDER BY l.started_at_ms DESC,l.session_id DESC LIMIT 101`,
    range.from,
    range.to,
    user,
    user,
    cursor.stamp,
    cursor.stamp,
    cursor.id,
  );
  const users = await all(env.DB, "SELECT id,name FROM crm_users ORDER BY name");
  const page = rows.slice(0, 100);
  const last = page.at(-1);
  return {
    rows: page,
    users,
    from: range.from,
    to: range.to,
    nextCursor: rows.length > 100 && last ? `${last.started_at_ms}:${last.session_id}` : null,
    timezone: "Europe/Budapest",
  };
}

// --- Használat ------------------------------------------------------------------------------

export async function sessionFor(
  env: AuditEnv,
  request: Request,
  actor: AuditActor,
): Promise<Row | null> {
  const id = cookieId(request);
  if (!id) return null;
  return env.DB.prepare(
    "SELECT * FROM crm_usage_sessions WHERE id=? AND user_id=? AND ended_at_ms IS NULL",
  )
    .bind(id, actor.id)
    .first<Row>();
}

export async function hello(
  env: AuditEnv,
  request: Request,
  actor: AuditActor,
  p: Row | null,
  now = Date.now(),
) {
  const input = helloPayload(p);
  let session = await sessionFor(env, request, actor);
  let created = false;
  if (auditConfig(env).logins) {
    try {
      if (session && (await identityChanged(env, actor, session))) {
        await env.DB.prepare("UPDATE crm_usage_sessions SET ended_at_ms=? WHERE id=? AND user_id=?")
          .bind(now, session.id, actor.id)
          .run();
        session = null;
      }
    } catch {
      console.warn("crm_audit_login_lookup_failed");
    }
  }
  if (!session) {
    const id = crypto.randomUUID();
    const device = deviceType(request.headers.get("User-Agent"));
    await env.DB.prepare(
      "INSERT INTO crm_usage_sessions(id,user_id,user_name,device_id,device_type,opened_at_ms,last_seen_ms) VALUES(?,?,?,?,?,?,?)",
    )
      .bind(id, actor.id, actor.name, input.deviceId, device, now, now)
      .run();
    session = {
      id,
      user_id: actor.id,
      user_name: actor.name,
      device_id: input.deviceId,
      device_type: device,
      opened_at_ms: now,
      last_seen_ms: now,
    };
    created = true;
  }
  // A tartós böngésző-azonosító nem cserélhető ki egy meglévő szerver-munkamenet alatt.
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO crm_usage_tabs(session_id,tab_id,last_heartbeat_ms) VALUES(?,?,?)",
    ).bind(session.id, input.tabId, now),
    env.DB.prepare(
      "INSERT INTO crm_usage_session_days(session_id,day_key,first_seen_ms,last_seen_ms) VALUES(?,?,?,?) ON CONFLICT(session_id,day_key) DO UPDATE SET last_seen_ms=MAX(last_seen_ms,excluded.last_seen_ms)",
    ).bind(session.id, dayKey(now), now, now),
  ]);
  const tab = await env.DB.prepare(
    "SELECT sequence FROM crm_usage_tabs WHERE session_id=? AND tab_id=?",
  )
    .bind(session.id, input.tabId)
    .first<Row>();
  return { session, created, sequence: (tab as Row).sequence, config: auditConfig(env) };
}

export async function heartbeat(
  env: AuditEnv,
  request: Request,
  actor: AuditActor,
  p: Row,
  now = Date.now(),
) {
  heartbeatPayload(p);
  const session = await sessionFor(env, request, actor);
  if (!session) throw new AuditError(409, "Állítsd helyre a CRM-munkamenetet.");
  const tab = await env.DB.prepare("SELECT * FROM crm_usage_tabs WHERE session_id=? AND tab_id=?")
    .bind(session.id, p.tabId)
    .first<Row>();
  if (!tab) throw new AuditError(409, "A böngészőlapot előbb regisztrálni kell.");
  if (p.sequence <= tab.sequence) return { accepted: false, sequence: tab.sequence };
  if (now - tab.last_heartbeat_ms < 1000) throw new AuditError(429, "Túl sűrű aktivitási jelzés.");
  const cfg = auditConfig(env);
  const window = checkedWindow(tab as TabRow, p, now, cfg);
  const buckets = masksFor(
    actor.id,
    cfg.usage ? window.segments : [],
    cfg.usage ? window.open : [],
  );
  // Az optimista foglalás miatt az ismételt/párhuzamos küldés ártalmatlan; a vödör-VAGY kommutatív, így az átfedő
  // lapok és eszközök nem duplázzák a jóváírt másodperceket.
  const result = await env.DB.prepare(
    "UPDATE crm_usage_tabs SET sequence=?,last_heartbeat_ms=?,last_interaction_ms=? WHERE session_id=? AND tab_id=? AND sequence=?",
  )
    .bind(p.sequence, now, window.interaction ?? null, session.id, p.tabId, tab.sequence)
    .run();
  if (!result.meta.changes) return { accepted: false, sequence: p.sequence };
  const statements = buckets.map((b) =>
    env.DB.prepare(
      "INSERT INTO crm_usage_buckets(user_id,bucket_ms,day_key,active_mask,open_mask) VALUES(?,?,?,?,?) ON CONFLICT(user_id,bucket_ms) DO UPDATE SET active_mask=active_mask|excluded.active_mask,open_mask=open_mask|excluded.open_mask",
    ).bind(actor.id, b.bucket, b.day, b.active, b.open),
  );
  const lastActive = p.interacted ? window.interaction : null;
  statements.push(
    env.DB.prepare(
      "UPDATE crm_usage_sessions SET last_seen_ms=MAX(last_seen_ms,?),last_activity_ms=CASE WHEN ? IS NULL THEN last_activity_ms ELSE MAX(COALESCE(last_activity_ms,0),?) END WHERE id=? AND user_id=?",
    ).bind(now, lastActive, lastActive, session.id, actor.id),
  );
  for (const day of [...new Set([...buckets.map((b) => b.day), dayKey(now)])]) {
    const active = buckets.filter((b) => b.day === day && b.active);
    const first = active.length ? Math.min(...active.map((b) => b.bucket)) : null;
    const last = active.length ? Math.max(...active.map((b) => b.bucket + 30_000)) : null;
    statements.push(
      env.DB.prepare(
        "INSERT INTO crm_usage_session_days(session_id,day_key,first_seen_ms,last_seen_ms,first_activity_ms,last_activity_ms) VALUES(?,?,?,?,?,?) ON CONFLICT(session_id,day_key) DO UPDATE SET last_seen_ms=MAX(last_seen_ms,excluded.last_seen_ms),first_activity_ms=CASE WHEN excluded.first_activity_ms IS NULL THEN first_activity_ms ELSE MIN(COALESCE(first_activity_ms,excluded.first_activity_ms),excluded.first_activity_ms) END,last_activity_ms=CASE WHEN excluded.last_activity_ms IS NULL THEN last_activity_ms ELSE MAX(COALESCE(last_activity_ms,excluded.last_activity_ms),excluded.last_activity_ms) END",
      ).bind(session.id, day, now, now, first, last),
    );
  }
  await env.DB.batch(statements);
  return {
    accepted: true,
    sequence: p.sequence,
    activeSeconds: buckets.reduce((n, b) => n + popcount(b.active), 0),
  };
}

export async function endSession(
  env: AuditEnv,
  request: Request,
  actor: AuditActor,
  now = Date.now(),
) {
  const session = await sessionFor(env, request, actor);
  if (session)
    await env.DB.prepare(
      "UPDATE crm_usage_sessions SET ended_at_ms=? WHERE id=? AND user_id=? AND ended_at_ms IS NULL",
    )
      .bind(now, session.id, actor.id)
      .run();
  return session;
}

export async function activityReport(env: AuditEnv, filters: Row) {
  const range = dateRange(filters.from, filters.to);
  const userId = filters.userId || "";
  const mode = ["week", "month"].includes(filters.mode) ? filters.mode : "day";
  const [users, buckets, presence] = await Promise.all([
    all(env.DB, "SELECT id,name FROM crm_users WHERE (?='' OR id=?) ORDER BY name", userId, userId),
    all(
      env.DB,
      "SELECT * FROM crm_usage_buckets WHERE day_key BETWEEN ? AND ? AND (?='' OR user_id=?)",
      range.from,
      range.to,
      userId,
      userId,
    ),
    all(
      env.DB,
      "SELECT d.*,s.user_id,s.device_id FROM crm_usage_session_days d JOIN crm_usage_sessions s ON s.id=d.session_id WHERE d.day_key BETWEEN ? AND ? AND (?='' OR s.user_id=?)",
      range.from,
      range.to,
      userId,
      userId,
    ),
  ]);
  interface Period {
    userId: string;
    name: string;
    period: string;
    firstActivity: number | null;
    lastActivity: number | null;
    activeSeconds: number;
    openSeconds: number;
    sessionIds: Set<string>;
    deviceIds: Set<string>;
  }
  const map = new Map<string, Period>();
  for (const day of range.days) {
    for (const user of users) {
      const period = periodKey(day, mode);
      const key = `${user.id}:${period}`;
      if (!map.has(key))
        map.set(key, {
          userId: user.id,
          name: user.name,
          period,
          firstActivity: null,
          lastActivity: null,
          activeSeconds: 0,
          openSeconds: 0,
          sessionIds: new Set(),
          deviceIds: new Set(),
        });
    }
  }
  for (const b of buckets) {
    const row = map.get(`${b.user_id}:${periodKey(b.day_key, mode)}`);
    if (!row) continue;
    row.activeSeconds += popcount(b.active_mask);
    row.openSeconds += popcount(b.open_mask);
    if (b.active_mask) {
      let first = 0;
      let last = 29;
      while (!(b.active_mask & (1 << first))) first++;
      while (!(b.active_mask & (1 << last))) last--;
      row.firstActivity = Math.min(
        row.firstActivity ?? Number.POSITIVE_INFINITY,
        b.bucket_ms + first * 1000,
      );
      row.lastActivity = Math.max(row.lastActivity ?? 0, b.bucket_ms + (last + 1) * 1000);
    }
  }
  for (const p of presence) {
    const row = map.get(`${p.user_id}:${periodKey(p.day_key, mode)}`);
    if (row) {
      row.sessionIds.add(p.session_id);
      row.deviceIds.add(p.device_id);
    }
  }
  return {
    rows: [...map.values()].map(({ sessionIds, deviceIds, ...r }) => ({
      ...r,
      sessions: sessionIds.size,
      devices: deviceIds.size,
    })),
    users,
    from: range.from,
    to: range.to,
    mode,
    timezone: "Europe/Budapest",
  };
}

// --- Tevékenységnapló -----------------------------------------------------------------------

const leadActions: Record<string, string> = {
  update_customer_profile: "customer_update",
  update_lead: "requirements_update",
  assign_lead: "customer_transfer",
  close_lead: "case_close",
};
const positiveId = (n: unknown) =>
  Number.isSafeInteger(Number(n)) && Number(n) > 0 ? Number(n) : null;

/** A lead-sor tartalmának hash-e az `updated_at` nélkül: így csak valódi változás számít eseménynek. */
const hash = async (value: Row) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(
          JSON.stringify(
            Object.fromEntries(Object.entries(value).filter(([key]) => key !== "updated_at")),
          ),
        ),
      ),
    ),
  )
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

function stamp(value: unknown, fallback: number): number {
  if (typeof value !== "string") return fallback;
  const ms = Date.parse(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isFinite(ms) ? ms : fallback;
}

async function intent(request: Request): Promise<Row | null> {
  if (Number(request.headers.get("Content-Length")) > 32_768) return null;
  const reader = request.clone().body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const c = await reader.read();
      if (c.done) break;
      size += c.value.byteLength;
      if (size > 32_768) {
        void reader.cancel();
        return null;
      }
      chunks.push(c.value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(size);
  let i = 0;
  for (const c of chunks) {
    data.set(c, i);
    i += c.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    return null;
  }
}

export const OBSERVED_PATHS = [
  "/api/crm",
  "/api/fresh-meat",
  "/api/viewing-sms",
  "/api/property-offers",
];

export interface Observation {
  path: string;
  action: string;
  actor: AuditActor;
  now: number;
  nonce: string;
  recordId: number | null;
  requestKey: string | null;
  beforeIds?: Set<number>;
  before?: Row | null;
  beforeHash?: string;
}

/** A művelet előtti állapot rögzítése (a válasz érkezése után ehhez képest döntjük el, mi változott). */
export async function prepareObservation(
  request: Request,
  env: AuditEnv,
  actor: AuditActor,
  now = Date.now(),
): Promise<Observation | null> {
  const url = new URL(request.url);
  if (
    request.method !== "POST" ||
    request.headers.get("Origin") !== url.origin ||
    request.headers.get("Sec-Fetch-Site") === "cross-site" ||
    !OBSERVED_PATHS.includes(url.pathname)
  )
    return null;
  const p = await intent(request);
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const context: Observation = {
    path: url.pathname,
    action: p.action,
    actor,
    now,
    nonce: crypto.randomUUID(),
    recordId: null,
    requestKey: null,
  };
  if (url.pathname === "/api/crm") {
    if (["create_lead", "create_match", "create_matches"].includes(p.action)) {
      const table = p.action === "create_lead" ? "crm_leads" : "crm_property_matches";
      context.recordId = positiveId(p.leadId ?? p.id);
      context.beforeIds = new Set(
        (await all(env.DB, `SELECT id FROM ${table} WHERE created_by_id=?`, actor.id)).map(
          (r) => r.id,
        ),
      );
      return context;
    }
    if (leadActions[p.action]) {
      context.recordId = positiveId(p.leadId ?? p.id);
      if (!context.recordId) return null;
      const before = await env.DB.prepare("SELECT * FROM crm_leads WHERE id=?")
        .bind(context.recordId)
        .first<Row>();
      if (!before) return null;
      context.beforeHash = await hash(before);
      context.before = { status: before.status };
      return context;
    }
    return null;
  }
  if (url.pathname === "/api/fresh-meat") {
    if (p.action === "save") {
      if (typeof p.requestKey !== "string" || p.requestKey.length > 100) return null;
      context.requestKey = p.requestKey;
      context.before = await env.DB.prepare(
        "SELECT id,revision FROM crm_fresh_properties WHERE request_key=?",
      )
        .bind(p.requestKey)
        .first<Row>();
      return context;
    }
    if (p.action === "update") {
      context.recordId = positiveId(p.propertyId);
      if (!context.recordId) return null;
      context.before = await env.DB.prepare("SELECT revision FROM crm_fresh_properties WHERE id=?")
        .bind(context.recordId)
        .first<Row>();
      return context;
    }
    if (p.action === "pair") {
      context.recordId = positiveId(p.propertyId);
      const leadId = positiveId(p.leadId);
      if (!context.recordId || !leadId) return null;
      context.before = await env.DB.prepare(
        "SELECT match_id FROM crm_fresh_pairings WHERE property_id=? AND lead_id=?",
      )
        .bind(context.recordId, leadId)
        .first<Row>();
      return context;
    }
    return null;
  }
  if (url.pathname === "/api/viewing-sms" && ["create", "update"].includes(p.action)) {
    context.recordId = positiveId(p.viewingId);
    return context;
  }
  if (url.pathname === "/api/property-offers") {
    if (typeof p.requestId !== "string" || p.requestId.length > 100) return null;
    context.requestKey = p.requestId;
    return context;
  }
  return null;
}

interface AuditEvent {
  actor: AuditActor;
  action: string;
  recordType: string;
  recordId: string | number;
  key: string;
  revision: number | null;
  time: number;
}

export async function appendEvent(env: AuditEnv, event: AuditEvent) {
  if (!Object.hasOwn(EVENT_LABELS, event.action) || !event.actor?.id || !event.recordId)
    throw new AuditError(400, "Hibás naplóesemény.");
  await env.DB.prepare(
    "INSERT OR IGNORE INTO crm_audit_events(event_key,actor_id,actor_name,action_type,record_type,record_id,revision,happened_at_ms,happened_day) VALUES(?,?,?,?,?,?,?,?,?)",
  )
    .bind(
      event.key,
      event.actor.id,
      event.actor.name,
      event.action,
      event.recordType,
      String(event.recordId),
      event.revision ?? null,
      event.time,
      dayKey(event.time),
    )
    .run();
}

/** A sikeres válasz alapján eseményeket jegyez: csak azt, ami az adatbázisban ténylegesen megtörtént. */
export async function finishObservation(
  env: AuditEnv,
  context: Observation | null,
  response: Response,
  now = Date.now(),
) {
  if (
    !context ||
    !response.ok ||
    !response.headers.get("Content-Type")?.includes("application/json")
  )
    return;
  let data: Row;
  try {
    data = await response.clone().json();
  } catch {
    return;
  }
  if (!data || data.error) return;
  const actor = context.actor;
  const events: AuditEvent[] = [];
  const add = (
    action: string,
    recordType: string,
    recordId: string | number,
    key: string,
    revision: number | null = null,
    time = now,
  ) => events.push({ actor, action, recordType, recordId, key, revision, time });
  if (context.path === "/api/crm") {
    if (context.action === "create_lead") {
      for (const lead of data.leads || []) {
        if (context.beforeIds?.has(lead.id) || lead.createdById !== actor.id) continue;
        const committed = await env.DB.prepare(
          "SELECT id,created_by_id,created_at FROM crm_leads WHERE id=?",
        )
          .bind(lead.id)
          .first<Row>();
        if (committed?.created_by_id === actor.id)
          add(
            "customer_create",
            "lead",
            lead.id,
            `lead:create:${lead.id}`,
            null,
            stamp(committed.created_at, now),
          );
      }
    } else if (["create_match", "create_matches"].includes(context.action)) {
      for (const match of data.matches || []) {
        if (
          context.beforeIds?.has(match.id) ||
          match.createdById !== actor.id ||
          match.leadId !== context.recordId
        )
          continue;
        const committed = await env.DB.prepare(
          "SELECT id,created_by_id,created_at FROM crm_property_matches WHERE id=?",
        )
          .bind(match.id)
          .first<Row>();
        if (committed?.created_by_id === actor.id)
          add(
            "property_pair",
            "property_match",
            match.id,
            `match:create:${match.id}`,
            null,
            stamp(committed.created_at, now),
          );
      }
    } else if (leadActions[context.action]) {
      const committed = await env.DB.prepare("SELECT * FROM crm_leads WHERE id=?")
        .bind(context.recordId)
        .first<Row>();
      if (committed && (await hash(committed)) !== context.beforeHash) {
        add(
          leadActions[context.action] as string,
          "lead",
          context.recordId as number,
          `lead:${context.action}:${context.recordId}:${context.nonce}`,
          null,
          stamp(committed.updated_at, now),
        );
        if (
          context.action === "update_lead" &&
          context.before?.status !== "closed" &&
          committed.status === "closed"
        ) {
          add(
            "case_close",
            "lead",
            context.recordId as number,
            `lead:close:${context.recordId}:${context.nonce}`,
            null,
            stamp(committed.updated_at, now),
          );
        }
      }
    }
  }
  if (context.path === "/api/fresh-meat") {
    if (context.action === "save" && !context.before && data.property?.id) {
      const committed = await env.DB.prepare(
        "SELECT id,created_by_id,created_at FROM crm_fresh_properties WHERE id=? AND request_key=?",
      )
        .bind(data.property.id, context.requestKey)
        .first<Row>();
      if (committed?.created_by_id === actor.id)
        add(
          "fresh_create",
          "fresh_property",
          committed.id,
          `fresh:create:${committed.id}`,
          null,
          stamp(committed.created_at, now),
        );
    }
    if (
      context.action === "update" &&
      data.property?.id === context.recordId &&
      data.property.revision > (context.before?.revision ?? Number.NaN)
    ) {
      add(
        "fresh_update",
        "fresh_property",
        context.recordId as number,
        `fresh:update:${context.recordId}:${data.property.revision}`,
        data.property.revision,
      );
    }
    if (
      context.action === "pair" &&
      data.pairing?.match_id &&
      data.pairing.actor_id === actor.id &&
      context.before?.match_id !== data.pairing.match_id
    ) {
      add(
        "property_pair",
        "property_match",
        data.pairing.match_id,
        `match:create:${data.pairing.match_id}`,
      );
    }
  }
  if (context.path === "/api/viewing-sms" && data.viewing?.id) {
    const action = context.action === "create" ? "viewing_create" : "viewing_update";
    if (data.viewing.responsible_id === actor.id)
      add(
        action,
        "viewing",
        data.viewing.id,
        `viewing:${context.action}:${data.viewing.id}:${data.viewing.revision}`,
        data.viewing.revision,
      );
  }
  if (context.path === "/api/property-offers" && context.requestKey) {
    const committed = await env.DB.prepare(
      "SELECT request_id,lead_id,sent_at FROM crm_email_offers WHERE actor_id=? AND request_id=? AND status='sent'",
    )
      .bind(actor.id, context.requestKey)
      .first<Row>();
    if (committed)
      add(
        "offer_sent",
        "email_offer",
        committed.request_id,
        `offer:${actor.id}:${committed.request_id}`,
        null,
        stamp(committed.sent_at, now),
      );
  }
  for (const event of events) await appendEvent(env, event);
}

export async function eventReport(env: AuditEnv, filters: Row) {
  const range = dateRange(filters.from, filters.to);
  const cursor = eventCursor(filters.cursor);
  const user = filters.userId || "";
  const rows = await all(
    env.DB,
    "SELECT * FROM crm_audit_events WHERE happened_day BETWEEN ? AND ? AND (?='' OR actor_id=?) AND (happened_at_ms<? OR (happened_at_ms=? AND id<?)) ORDER BY happened_at_ms DESC,id DESC LIMIT 101",
    range.from,
    range.to,
    user,
    user,
    cursor.stamp,
    cursor.stamp,
    cursor.id,
  );
  const users = await all(env.DB, "SELECT id,name FROM crm_users ORDER BY name");
  const page = rows.slice(0, 100);
  const last = page.at(-1);
  return {
    rows: page.map((r) => ({ ...r, label: EVENT_LABELS[r.action_type] })),
    users,
    from: range.from,
    to: range.to,
    nextCursor: rows.length > 100 && last ? `${last.happened_at_ms}:${last.id}` : null,
    timezone: "Europe/Budapest",
  };
}
