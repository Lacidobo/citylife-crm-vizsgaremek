import { DomainError, fold, partnerFields, partnerText } from "@crm/domain";
import { Hono } from "hono";
import {
  type PartnerRow,
  partnerDto,
  partnerVisibleSql,
  visiblePartner,
} from "../services/partners";
import type { AppEnv } from "../types";

export const partners = new Hono<AppEnv>();
const headers = { "Cache-Control": "private, no-store" };
const revision = (v: unknown) => {
  if (!Number.isSafeInteger(v) || Number(v) < 0) throw new DomainError(400, "Hibás verzió.");
  return Number(v);
};
partners.get("/", async (c) => {
  const user = c.get("viewer").id;
  const categoryRows = await c.env.DB.prepare(
    "SELECT name FROM crm_partner_categories ORDER BY name",
  ).all<{ name: string }>();
  const id = c.req.query("id");
  if (id) {
    const partner = await visiblePartner(c.env, Number(id), user);
    const personal = await c.env.DB.prepare(
      "SELECT notes,revision FROM crm_partner_private WHERE partner_id=? AND user_id=?",
    )
      .bind(partner.id, user)
      .first<{ notes: string; revision: number }>();
    const notes = await c.env.DB.prepare(
      "SELECT id,partner_id partnerId,user_id actorId,actor_name actorName,body,created_at createdAt,edited_at editedAt,revision,'manual' origin FROM crm_partner_notes WHERE partner_id=? AND user_id=? ORDER BY created_at DESC,id DESC",
    )
      .bind(partner.id, user)
      .all();
    return c.json(
      {
        userId: user,
        partner: partnerDto(partner),
        personal: personal ?? { notes: "", revision: 0 },
        notes: notes.results,
        categories: categoryRows.results.map((c) => c.name),
      },
      200,
      headers,
    );
  }
  const q = fold(partnerText(c.req.query("q") ?? "", 300))
    .split(/\s+/)
    .filter(Boolean);
  const scope = c.req.query("scope") ?? "all";
  if (!["all", "mine", "shared"].includes(scope)) throw new DomainError(400, "Hibás szűrés.");
  const before = Number(c.req.query("before") ?? 0);
  if (!Number.isSafeInteger(before) || before < 0) throw new DomainError(400, "Hibás lapozás.");
  const { results } =
    await c.env.DB.prepare(`SELECT * FROM crm_partners WHERE (created_by_id=? OR shared=1)
 AND (?='all' OR (?='mine' AND created_by_id=?) OR (?='shared' AND shared=1 AND created_by_id<>?))
 AND (?=0 OR id<?) AND NOT EXISTS(SELECT 1 FROM json_each(?) term WHERE instr(search_text,term.value)=0)
 ORDER BY id DESC LIMIT 51`)
      .bind(user, scope, scope, user, scope, user, before, before, JSON.stringify(q))
      .all<PartnerRow>();
  return c.json(
    {
      userId: user,
      partners: results.slice(0, 50).map(partnerDto),
      hasMore: results.length > 50,
      nextCursor: results.length > 50 ? results[49]!.id : null,
      categories: categoryRows.results.map((c) => c.name),
    },
    200,
    headers,
  );
});
partners.post("/", async (c) => {
  const viewer = c.get("viewer"),
    user = viewer.id,
    b = await c.req.json<Record<string, unknown>>().catch(() => {
      throw new DomainError(400, "Hibás JSON-kérés.");
    }),
    now = new Date().toISOString();
  if (!b || typeof b !== "object" || Array.isArray(b))
    throw new DomainError(400, "Hibás JSON-kérés.");
  const action = b.action;
  if (action === "category") {
    const name = partnerText(b.name, 80);
    if (!name) throw new DomainError(400, "A kategórianév kötelező.");
    const rows = await c.env.DB.prepare("SELECT name FROM crm_partner_categories").all<{
      name: string;
    }>();
    if (!rows.results.some((r) => fold(r.name) === fold(name)))
      await c.env.DB.prepare("INSERT OR IGNORE INTO crm_partner_categories(name) VALUES(?)")
        .bind(name)
        .run();
    return c.json({ success: true }, 200, headers);
  }
  if (action === "create" || action === "update") {
    const f = partnerFields(b);
    const categories = await c.env.DB.prepare("SELECT name FROM crm_partner_categories").all<{
      name: string;
    }>();
    if (f.categories.some((v) => !categories.results.some((c) => c.name === v)))
      throw new DomainError(400, "Ismeretlen kategória.");
    const values = [
      f.name,
      f.company,
      f.phone,
      f.email,
      f.city,
      f.area,
      JSON.stringify(f.categories),
      JSON.stringify(f.tags),
      f.searchText,
    ];
    if (action === "create") {
      const row = await c.env.DB.prepare(
        "INSERT INTO crm_partners(name,company,phone,email,city,area,categories_json,tags_json,search_text,created_by_id,created_by_name,shared,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,0,?,?) RETURNING id",
      )
        .bind(...values, user, viewer.name, now, now)
        .first<{ id: number }>();
      return c.json({ id: row!.id }, 201, headers);
    }
    const p = await visiblePartner(c.env, Number(b.id), user);
    if (p.created_by_id !== user)
      throw new DomainError(403, "A közös alapadatokat csak a rögzítő szerkesztheti.");
    const r = await c.env.DB.prepare(
      "UPDATE crm_partners SET name=?,company=?,phone=?,email=?,city=?,area=?,categories_json=?,tags_json=?,search_text=?,updated_at=?,revision=revision+1 WHERE id=? AND created_by_id=? AND revision=?",
    )
      .bind(...values, now, p.id, user, revision(b.revision))
      .run();
    if (!r.meta.changes)
      throw new DomainError(409, "A partner megváltozott. Nyisd meg újra a szerkesztést.");
    return c.json({ id: p.id }, 200, headers);
  }
  const p = await visiblePartner(c.env, Number(b.id), user);
  if (action === "share") {
    if (p.created_by_id !== user)
      throw new DomainError(403, "Csak a rögzítő változtathatja a megosztást.");
    if (typeof b.shared !== "boolean") throw new DomainError(400, "Hibás megosztási állapot.");
    const r = await c.env.DB.prepare(
      "UPDATE crm_partners SET shared=?,updated_at=?,revision=revision+1 WHERE id=? AND created_by_id=? AND revision=?",
    )
      .bind(b.shared ? 1 : 0, now, p.id, user, revision(b.revision))
      .run();
    if (!r.meta.changes)
      throw new DomainError(409, "A partner megváltozott. Frissítsd az adatokat.");
  } else if (action === "personal") {
    const text = partnerText(b.notes, 20_000),
      rev = revision(b.revision);
    const r = await c.env.DB.prepare(
      `INSERT INTO crm_partner_private(partner_id,user_id,notes,revision,updated_at) SELECT ?,?,?,1,? WHERE EXISTS(SELECT 1 FROM crm_partners WHERE id=? AND (created_by_id=? OR shared=1)) AND (?=0 OR EXISTS(SELECT 1 FROM crm_partner_private WHERE partner_id=? AND user_id=?)) ON CONFLICT(partner_id,user_id) DO UPDATE SET notes=excluded.notes,updated_at=excluded.updated_at,revision=crm_partner_private.revision+1 WHERE crm_partner_private.revision=? AND ${partnerVisibleSql}`,
    )
      .bind(p.id, user, text, now, p.id, user, rev, p.id, user, rev, user)
      .run();
    if (!r.meta.changes)
      throw new DomainError(409, "A személyes megjegyzés megváltozott vagy a megosztás megszűnt.");
  } else if (action === "add_note") {
    const text = partnerText(b.body, 20_000);
    if (!text) throw new DomainError(400, "Írj bejegyzést.");
    const r = await c.env.DB.prepare(
      "INSERT INTO crm_partner_notes(partner_id,user_id,actor_name,body,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM crm_partners WHERE id=? AND (created_by_id=? OR shared=1))",
    )
      .bind(p.id, user, viewer.name, text, now, p.id, user)
      .run();
    if (!r.meta.changes) throw new DomainError(404, "A partner nem elérhető.");
  } else if (action === "edit_note") {
    const text = partnerText(b.body, 20_000);
    if (!text) throw new DomainError(400, "Írj bejegyzést.");
    if (!Number.isSafeInteger(b.noteId) || Number(b.noteId) < 1)
      throw new DomainError(400, "Hibás bejegyzésazonosító.");
    if (typeof b.expectedBody !== "string" || typeof b.expectedEditedAt !== "string")
      throw new DomainError(400, "Hiányzó eredeti változat.");
    const r = await c.env.DB.prepare(
      `UPDATE crm_partner_notes SET body=?,edited_at=?,revision=revision+1 WHERE id=? AND partner_id=? AND user_id=? AND revision=? AND body=? AND edited_at=? AND ${partnerVisibleSql}`,
    )
      .bind(
        text,
        now,
        Number(b.noteId),
        p.id,
        user,
        revision(b.revision),
        b.expectedBody,
        b.expectedEditedAt,
        user,
      )
      .run();
    if (!r.meta.changes)
      throw new DomainError(409, "A bejegyzés nem elérhető vagy időközben megváltozott.");
  } else throw new DomainError(400, "Ismeretlen művelet.");
  return c.json({ id: p.id }, 200, headers);
});
partners.onError((error, c) =>
  error instanceof DomainError
    ? c.json({ error: error.message }, error.status as 400)
    : c.json({ error: "A partner művelet nem sikerült." }, 500),
);
