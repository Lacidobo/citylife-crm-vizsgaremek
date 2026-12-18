// Admin műveletek naplója (crm_admin_events): felhasználókezelés és rendszerbeállítások változásai.
// A részletek a régi és az új értéket tartalmazzák; ügyféladat ide nem kerül.

export interface AdminEventInput {
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface AdminEvent {
  id: number;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export async function logAdminEvent(
  db: D1Database,
  actor: { id: string; name: string },
  event: AdminEventInput,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO crm_admin_events (actor_id, actor_name, action, target_type, target_id, summary, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      actor.id,
      actor.name,
      event.action,
      event.targetType,
      event.targetId,
      event.summary,
      JSON.stringify(event.details ?? {}),
      new Date().toISOString(),
    )
    .run();
}

export interface AdminEventQuery {
  targetType?: string;
  actorId?: string;
  from?: string;
  to?: string;
  limit?: number;
  before?: number;
}

/** A napló legújabb bejegyzései szűréssel, lapozással (`before` = az utolsó látott azonosító). */
export async function listAdminEvents(
  db: D1Database,
  query: AdminEventQuery = {},
): Promise<{ events: AdminEvent[]; nextBefore: number | null }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (query.targetType) {
    where.push("target_type = ?");
    binds.push(query.targetType);
  }
  if (query.actorId) {
    where.push("actor_id = ?");
    binds.push(query.actorId);
  }
  if (query.from) {
    where.push("created_at >= ?");
    binds.push(query.from);
  }
  if (query.to) {
    where.push("created_at < ?");
    binds.push(query.to);
  }
  if (query.before) {
    where.push("id < ?");
    binds.push(query.before);
  }
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 500);
  const { results } = await db
    .prepare(
      `SELECT * FROM crm_admin_events ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY id DESC LIMIT ?`,
    )
    .bind(...binds, limit + 1)
    .all<Record<string, string | number>>();
  const page = results.slice(0, limit).map((row) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(String(row.details));
    } catch {
      details = {};
    }
    return {
      id: Number(row.id),
      actorId: String(row.actor_id),
      actorName: String(row.actor_name),
      action: String(row.action),
      targetType: String(row.target_type),
      targetId: String(row.target_id),
      summary: String(row.summary),
      details,
      createdAt: String(row.created_at),
    };
  });
  return {
    events: page,
    nextBefore: results.length > limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}
