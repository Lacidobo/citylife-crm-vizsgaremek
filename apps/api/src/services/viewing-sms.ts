// Megtekintés-SMS modul: megtekintések rögzítése, módosítása, lemondása és az SMS-felajánlás állapotgépe
// (prepared → messages_open_requested / text_copied → marked_sent / skipped), valamint a 2 órával előtti
// emlékeztető-értesítések. A SQL szó szerint a régi viewing-sms-service.mjs-ből való; a feltételes beszúrások
// (INSERT … SELECT … WHERE) biztosítják, hogy közben módosított megtekintéshez ne készüljön elavult esemény.
import {
  type AddressMode,
  allowedIds,
  BOSS_ID,
  budapestInstant,
  DomainError,
  due,
  localMinute,
  normalizePhone,
  requireFeature,
  smsText,
  type ViewingRow,
  viewingPropertyName,
  viewingTime,
} from "@crm/domain";

/** A hívó (CRM pillanatkép) által átadott adatok: a néző és az általa látható ügyfelek, párosítások. */
export interface SmsContext {
  viewer: { id: string; name: string; isBoss?: boolean };
  leads: {
    id: number;
    name: string;
    phone: string;
    status: string;
    ownerId?: string;
    ownerName?: string;
    sharedCustomerId?: number | null;
  }[];
  matches: {
    id: number;
    leadId: number;
    title: string;
    reference?: string;
    location?: string;
    price?: string;
    area?: string;
    basics?: string;
    url?: string;
  }[];
}
export interface SmsEnv {
  DB: D1Database;
  CRM_FEATURE_FLAGS?: string;
  CRM_BOSS_ID?: string;
}

type Row = Record<string, any>;

const joined = `SELECT a.*, m.lead_id,m.match_id,m.responsible_id,m.recipient_phone,m.revision,m.remind_at,
  l.name AS customer_name,l.status AS lead_status,u.name AS salesperson_name,u.active AS user_active
  FROM crm_viewing_sms_appointments m JOIN crm_appointments a ON a.id=m.appointment_id
  JOIN crm_leads l ON l.id=m.lead_id JOIN crm_users u ON u.id=m.responsible_id`;
/** Az SMS mindig az ügyfél kartonján tárolt aktuális megszólítást használja. */
async function viewingSmsText(env: SmsEnv, row: Row, kind: string, now: number): Promise<string> {
  const lead = await env.DB.prepare("SELECT address_mode FROM crm_leads WHERE id=?")
    .bind(row.lead_id)
    .first<{ address_mode: AddressMode }>();
  return smsText({ ...row, address_mode: lead?.address_mode } as ViewingRow, kind, now);
}

const terminal = new Set(["cancelled", "completed", "no_show"]);

function leadFor(data: SmsContext, id: number) {
  const lead = data.leads.find((l) => l.id === id);
  if (!lead) throw new DomainError(404, "Az ügyfél nem található vagy nem elérhető.");
  return lead;
}
function field(payload: Row, key: string, max: number): string {
  const v = payload[key];
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw new DomainError(400, `Hiányzó vagy túl hosszú mező: ${key}.`);
  return v.trim();
}
function positive(id: unknown): number {
  if (!Number.isSafeInteger(id) || (id as number) <= 0)
    throw new DomainError(400, "Érvénytelen azonosító.");
  return id as number;
}

async function getViewing(env: SmsEnv, data: SmsContext, id: unknown): Promise<Row> {
  const row = await env.DB.prepare(
    `${joined} WHERE a.id=? AND (m.responsible_id=? OR (?=1 AND l.shared_customer_id IS NOT NULL))`,
  )
    .bind(positive(id), data.viewer.id, data.viewer.isBoss ? 1 : 0)
    .first<Row>();
  if (!row) throw new DomainError(404, "A megtekintés nem található vagy nem a te megtekintésed.");
  leadFor(data, row.lead_id);
  return row;
}

function validateInput(data: SmsContext, p: Row, now: number) {
  const lead = leadFor(data, positive(p.leadId));
  if (lead.status === "closed")
    throw new DomainError(409, "Lezárt ügyhöz nem rögzíthető új megtekintés.");
  if (p.responsibleId !== undefined && p.responsibleId !== data.viewer.id && !data.viewer.isBoss)
    throw new DomainError(403, "A tesztben csak saját megtekintést rögzíthetsz.");
  const start = budapestInstant(p.localStart, p.occurrence);
  if (Number(p.localStart.slice(-2)) % 15)
    throw new DomainError(400, "Az időpontot negyedórára állítsd: 00, 15, 30 vagy 45 perc.");
  if (Date.parse(start) <= now)
    throw new DomainError(400, "A megtekintés kezdete legyen a jövőben.");
  let match: SmsContext["matches"][number] | undefined;
  if (p.matchId !== null && p.matchId !== undefined) {
    match = data.matches.find((m) => m.id === positive(p.matchId) && m.leadId === lead.id);
    if (!match) throw new DomainError(400, "Az ingatlan nem ehhez az ügyfélhez van párosítva.");
  }
  const property = match ? viewingPropertyName(match) : field(p, "property", 240);
  return {
    lead,
    responsibleId: data.viewer.isBoss && lead.sharedCustomerId ? lead.ownerId! : data.viewer.id,
    responsibleName:
      data.viewer.isBoss && lead.sharedCustomerId ? lead.ownerName! : data.viewer.name,
    start,
    property,
    matchId: match?.id ?? null,
    phone: normalizePhone(p.phone || lead.phone),
    location: field(p, "location", 500),
    remindAt: new Date(Date.parse(start) - 7_200_000).toISOString(),
  };
}

function eventStatement(
  env: SmsEnv,
  row: Row,
  actor: string,
  kind: string,
  event: string,
  now: number,
) {
  return env.DB.prepare(
    `INSERT OR IGNORE INTO crm_viewing_sms_events(appointment_id,revision,sms_kind,event,actor_id,created_at) SELECT ?,?,?,?,?,? FROM crm_viewing_sms_appointments m JOIN crm_appointments a ON a.id=m.appointment_id JOIN crm_leads l ON l.id=m.lead_id JOIN crm_users u ON u.id=m.responsible_id WHERE a.id=? AND m.revision=? AND m.responsible_id=? AND a.status='pending' AND l.status<>'closed' AND u.active=1 AND (l.shared_customer_id IS NULL OR l.owner_id=m.responsible_id OR m.responsible_id=?)`,
  ).bind(
    row.id,
    row.revision,
    kind,
    event,
    actor,
    new Date(now).toISOString(),
    row.id,
    row.revision,
    row.responsible_id ?? actor,
    env.CRM_BOSS_ID || BOSS_ID,
  );
}

async function withEvents(env: SmsEnv, row: Row): Promise<Row> {
  const events = await env.DB.prepare(
    "SELECT sms_kind,event,created_at FROM crm_viewing_sms_events WHERE appointment_id=? AND revision=? ORDER BY id",
  )
    .bind(row.id, row.revision)
    .all();
  return { ...row, local_start: localMinute(row.start_at), events: events.results };
}

export async function listViewings(env: SmsEnv, data: SmsContext, leadId: unknown) {
  requireFeature(data.viewer, env);
  const lead = leadFor(data, positive(leadId));
  const rows = await env.DB.prepare(
    `${joined} WHERE m.lead_id=? AND (m.responsible_id=? OR (?=1 AND l.shared_customer_id IS NOT NULL)) ORDER BY a.start_at`,
  )
    .bind(lead.id, data.viewer.id, data.viewer.isBoss ? 1 : 0)
    .all<Row>();
  return {
    lead: { id: lead.id, name: lead.name, phone: lead.phone, status: lead.status },
    viewer: { id: data.viewer.id, name: data.viewer.name },
    matches: data.matches
      .filter((m) => m.leadId === lead.id)
      .map((m) => ({
        id: m.id,
        title: m.title,
        reference: m.reference || "",
        location: m.location || "",
        price: m.price || "",
        area: m.area || "",
        basics: m.basics || "",
        url: m.url || "",
      })),
    viewings: await Promise.all(rows.results.map((row) => withEvents(env, row))),
  };
}

const MAX_RANGE_MS = 62 * 86_400_000;

/**
 * A néző saját megtekintései egy időablakban (a Naptár rácsnézetéhez), csak a számára látható ügyfelekhez.
 * Az SMS-eseményeket egyetlen lekérdezés hozza, nem soronként.
 */
export async function listViewingRange(env: SmsEnv, data: SmsContext, from: unknown, to: unknown) {
  requireFeature(data.viewer, env);
  const start = typeof from === "string" ? Date.parse(from) : Number.NaN;
  const end = typeof to === "string" ? Date.parse(to) : Number.NaN;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    end - start > MAX_RANGE_MS
  )
    throw new DomainError(400, "Érvénytelen időszak.");
  const rows = await env.DB.prepare(
    `${joined} WHERE (m.responsible_id=? OR (?=1 AND l.shared_customer_id IS NOT NULL)) AND a.start_at>=? AND a.start_at<? ORDER BY a.start_at`,
  )
    .bind(
      data.viewer.id,
      data.viewer.isBoss ? 1 : 0,
      new Date(start).toISOString(),
      new Date(end).toISOString(),
    )
    .all<Row>();
  const visible = new Set(data.leads.map((l) => l.id));
  const own = rows.results.filter((row) => visible.has(row.lead_id));
  const events = new Map<string, Row[]>();
  if (own.length) {
    const marks = own.map(() => "?").join(",");
    const found = await env.DB.prepare(
      `SELECT appointment_id,revision,sms_kind,event,created_at FROM crm_viewing_sms_events WHERE appointment_id IN (${marks}) ORDER BY id`,
    )
      .bind(...own.map((row) => row.id))
      .all<Row>();
    for (const event of found.results) {
      const key = `${event.appointment_id}:${event.revision}`;
      events.set(key, [
        ...(events.get(key) ?? []),
        { sms_kind: event.sms_kind, event: event.event, created_at: event.created_at },
      ]);
    }
  }
  return {
    viewer: { id: data.viewer.id, name: data.viewer.name },
    viewings: own.map((row) => ({
      ...row,
      local_start: localMinute(row.start_at),
      events: events.get(`${row.id}:${row.revision}`) ?? [],
    })),
  };
}

/** Az esedékes (kétórás / közeli) emlékeztető-értesítések létrehozása a kapcsolt felhasználóknak. */
export async function processDueReminders(env: SmsEnv, now = Date.now()) {
  const ids = allowedIds(env);
  if (!ids.length) return { created: 0 };
  const marks = ids.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    `${joined} WHERE m.responsible_id IN (${marks}) AND m.remind_at<=? AND a.start_at>? AND a.status='pending' AND l.status<>'closed' AND u.active=1 AND (l.shared_customer_id IS NULL OR l.owner_id=m.responsible_id OR m.responsible_id=?)`,
  )
    .bind(
      ...ids,
      new Date(now).toISOString(),
      new Date(now).toISOString(),
      env.CRM_BOSS_ID || BOSS_ID,
    )
    .all<Row>();
  let created = 0;
  for (const row of rows.results) {
    if (!due(row as ViewingRow, now)) continue;
    const twoHours = Date.parse(row.start_at) - now >= 7_140_000;
    const time = viewingTime(row.start_at).time;
    const title = twoHours
      ? "Két óra múlva ingatlanmegtekintésed lesz"
      : "Hamarosan ingatlanmegtekintésed lesz";
    const key = `viewing-sms:${row.id}:${row.revision}`;
    // A jogosultságot az atomi beszúrás újraellenőrzi: közben módosított/lemondott megtekintéshez nem készül elavult értesítés.
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,lead_id,actor_id,actor_name,dedupe_key,created_at)
      SELECT m.responsible_id,'viewing_sms_reminder',?,?,?,?,m.responsible_id,?,?,?
      FROM crm_viewing_sms_appointments m JOIN crm_appointments a ON a.id=m.appointment_id
      JOIN crm_leads l ON l.id=m.lead_id JOIN crm_users u ON u.id=m.responsible_id
      WHERE a.id=? AND m.revision=? AND m.responsible_id=? AND a.status='pending' AND l.status<>'closed' AND u.active=1 AND m.remind_at<=? AND a.start_at>?
      AND (l.shared_customer_id IS NULL OR l.owner_id=m.responsible_id OR m.responsible_id=?) AND NOT EXISTS(SELECT 1 FROM crm_viewing_sms_events e WHERE e.appointment_id=a.id AND e.revision=m.revision AND e.sms_kind='reminder' AND e.event IN ('marked_sent','skipped'))`,
    )
      .bind(
        title,
        `${row.customer_name}, ${time}, ${row.location}. SMS-emlékeztető küldése vagy Nem küldök SMS-t.`,
        `/ugyfelek/${row.lead_id}`,
        row.lead_id,
        row.salesperson_name,
        key,
        new Date(now).toISOString(),
        row.id,
        row.revision,
        row.responsible_id,
        new Date(now).toISOString(),
        new Date(now).toISOString(),
        env.CRM_BOSS_ID || BOSS_ID,
      )
      .run();
    created += result.meta?.changes || 0;
  }
  return { created };
}

export async function viewingAction(
  env: SmsEnv,
  data: SmsContext,
  p: Row,
  now = Date.now(),
): Promise<Row> {
  requireFeature(data.viewer, env);
  const actor = data.viewer;

  if (p.action === "create") {
    const input = validateInput(data, p, now);
    if (typeof p.requestId !== "string" || !/^[a-f0-9-]{36}$/i.test(p.requestId))
      throw new DomainError(400, "Érvénytelen mentési azonosító.");
    const fingerprint = JSON.stringify([
      input.lead.id,
      input.start,
      input.property,
      input.matchId,
      input.phone,
      input.location,
    ]);
    const old = await env.DB.prepare(
      "SELECT appointment_id,creation_fingerprint FROM crm_viewing_sms_appointments WHERE created_by_id=? AND creation_id=?",
    )
      .bind(actor.id, p.requestId)
      .first<Row>();
    if (old) {
      if (old.creation_fingerprint !== fingerprint)
        throw new DomainError(409, "Azonos mentési azonosítóhoz eltérő adatok tartoznak.");
      return { viewing: await withEvents(env, await getViewing(env, data, old.appointment_id)) };
    }
    const random = crypto.getRandomValues(new Uint32Array(2));
    const id = (random[0] as number) * 65536 + ((random[1] as number) & 65535);
    const stamp = new Date(now).toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO crm_appointments(id,title,contact,property,start_at,duration,status,assignee,location,created_at) VALUES(?,?,?, ?,?,30,'pending',?,?,?)",
      ).bind(
        id,
        "Ingatlanmegtekintés",
        "",
        input.property,
        input.start,
        input.responsibleName,
        input.location,
        stamp,
      ),
      env.DB.prepare(
        "INSERT INTO crm_viewing_sms_appointments(appointment_id,lead_id,match_id,responsible_id,recipient_phone,revision,remind_at,creation_id,creation_fingerprint,created_by_id,updated_at) VALUES(?,?,?,?,?,1,?,?,?,?,?)",
      ).bind(
        id,
        input.lead.id,
        input.matchId,
        input.responsibleId,
        input.phone,
        input.remindAt,
        p.requestId,
        fingerprint,
        actor.id,
        stamp,
      ),
      eventStatement(
        env,
        { id, revision: 1, responsible_id: input.responsibleId },
        actor.id,
        "confirmation",
        "prepared",
        now,
      ),
    ]);
    await processDueReminders(env, now);
    const row = await getViewing(env, data, id);
    return {
      viewing: await withEvents(env, row),
      sms: {
        kind: "confirmation",
        phone: row.recipient_phone,
        text: await viewingSmsText(env, row, "confirmation", now),
      },
    };
  }

  const row = await getViewing(env, data, p.viewingId);
  if (!Number.isSafeInteger(p.revision) || p.revision !== row.revision)
    throw new DomainError(409, "A megtekintés megváltozott. Töltsd be újra.");

  if (p.action === "update" || terminal.has(p.action)) {
    if (row.status !== "pending")
      throw new DomainError(409, "Lezárt vagy törölt megtekintés nem módosítható.");
    const input =
      p.action === "update" ? validateInput(data, { ...p, leadId: row.lead_id }, now) : null;
    const nextStatus = input ? "pending" : p.action;
    const stamp = new Date(now).toISOString();
    const results = await env.DB.batch([
      env.DB.prepare(
        "UPDATE crm_appointments SET property=?,start_at=?,location=?,status=? WHERE id=? AND EXISTS(SELECT 1 FROM crm_viewing_sms_appointments WHERE appointment_id=? AND revision=? AND responsible_id=?)",
      ).bind(
        input?.property ?? row.property,
        input?.start ?? row.start_at,
        input?.location ?? row.location,
        nextStatus,
        row.id,
        row.id,
        row.revision,
        row.responsible_id,
      ),
      env.DB.prepare(
        "UPDATE crm_notifications SET resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE kind='viewing_sms_reminder' AND user_id=? AND dedupe_key=? AND EXISTS(SELECT 1 FROM crm_viewing_sms_appointments WHERE appointment_id=? AND revision=?)",
      ).bind(row.responsible_id, `viewing-sms:${row.id}:${row.revision}`, row.id, row.revision),
      env.DB.prepare(
        "UPDATE crm_viewing_sms_appointments SET match_id=?,recipient_phone=?,remind_at=?,revision=revision+1,updated_at=? WHERE appointment_id=? AND revision=? AND responsible_id=?",
      ).bind(
        input ? input.matchId : row.match_id,
        input?.phone ?? row.recipient_phone,
        input?.remindAt ?? row.remind_at,
        stamp,
        row.id,
        row.revision,
        row.responsible_id,
      ),
    ]);
    if (!results[2]?.meta?.changes)
      throw new DomainError(409, "A megtekintést közben módosították. Töltsd be újra.");
    await processDueReminders(env, now);
    return { viewing: await withEvents(env, await getViewing(env, data, row.id)) };
  }

  if (!["confirmation", "reminder"].includes(p.kind))
    throw new DomainError(400, "Érvénytelen SMS-típus.");
  const events = await env.DB.prepare(
    "SELECT event FROM crm_viewing_sms_events WHERE appointment_id=? AND revision=? AND sms_kind=?",
  )
    .bind(row.id, row.revision, p.kind)
    .all<Row>();
  const stages = new Set(events.results.map((e) => e.event));

  if (p.action === "prepare") {
    if (row.status !== "pending" || row.lead_status === "closed" || Date.parse(row.start_at) <= now)
      throw new DomainError(409, "Ehhez a megtekintéshez már nem készíthető SMS.");
    if (stages.has("marked_sent") || stages.has("skipped"))
      throw new DomainError(409, "Ezt az SMS-felajánlást már lezártad.");
    if (p.kind === "reminder" && !due(row as ViewingRow, now))
      throw new DomainError(409, "Az emlékeztető még nem esedékes.");
    const text = await viewingSmsText(env, row, p.kind, now);
    await eventStatement(env, row, actor.id, p.kind, "prepared", now).run();
    const current = await getViewing(env, data, row.id);
    if (
      current.revision !== row.revision ||
      current.status !== "pending" ||
      current.lead_status === "closed"
    )
      throw new DomainError(409, "A megtekintés közben megváltozott. Töltsd be újra.");
    return {
      sms: { kind: p.kind, phone: row.recipient_phone, text },
      viewing: await withEvents(env, row),
    };
  }

  if (p.action === "skip") {
    if (
      p.kind !== "reminder" ||
      row.status !== "pending" ||
      row.lead_status === "closed" ||
      !due(row as ViewingRow, now)
    )
      throw new DomainError(409, "Nincs aktív emlékeztető-felajánlás.");
    if (stages.has("marked_sent"))
      throw new DomainError(409, "Az SMS már elküldöttnek van jelölve.");
    await env.DB.batch([
      eventStatement(env, row, actor.id, p.kind, "skipped", now),
      env.DB.prepare(
        "UPDATE crm_notifications SET read_at=? WHERE kind='viewing_sms_reminder' AND user_id=? AND dedupe_key=?",
      ).bind(
        new Date(now).toISOString(),
        row.responsible_id,
        `viewing-sms:${row.id}:${row.revision}`,
      ),
    ]);
    return { viewing: await withEvents(env, row) };
  }

  if (
    !["messages_open_requested", "text_copied", "marked_sent"].includes(p.action) ||
    !stages.has("prepared")
  )
    throw new DomainError(400, "Előbb készítsd elő az SMS-t.");
  if (row.status !== "pending" || row.lead_status === "closed" || stages.has("skipped"))
    throw new DomainError(409, "Az SMS-felajánlás már nem aktív.");
  if (stages.has("marked_sent") && p.action !== "marked_sent")
    throw new DomainError(409, "Az SMS már elküldöttnek van jelölve.");
  await eventStatement(env, row, actor.id, p.kind, p.action, now).run();
  const current = await getViewing(env, data, row.id);
  if (current.revision !== row.revision || current.status !== "pending")
    throw new DomainError(409, "A megtekintés közben megváltozott. Töltsd be újra.");
  return {
    viewing: await withEvents(env, row),
    status: p.action === "marked_sent" ? "felhasználó által elküldöttnek jelölve" : p.action,
  };
}
