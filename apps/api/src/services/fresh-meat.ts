// Fresh Meat – ingatlanok: mentés, módosítás (optimista zárolással), keresés az ügyféligények között,
// párosítás, fotók, események. A SQL szó szerint a régi fresh-meat-service.mjs-ből való.
import {
  BOSS_ID,
  canPair,
  compare,
  FreshError,
  type FreshProperty,
  folded,
  freshConfig,
  freshCustomerOffer,
  givenCount,
  isValidMinimumRooms,
  normalizeFreshPhone,
  officialContact,
  positive,
  prefilter,
  requireSearch,
  validateOfferMinimum,
  validateProperty,
} from "@crm/domain";
import { isBoss } from "../lib/customer-access";
import {
  buyerPredicate,
  type FreshEnv,
  type FreshViewer,
  requireBuyer,
  resolveSeller,
  sellerCandidates,
  sellerStatements,
  visibleCustomer,
} from "./fresh-customers";

type Row = Record<string, any>;
const rows = async (db: D1Database, sql: string, ...args: unknown[]): Promise<Row[]> =>
  ((
    await db
      .prepare(sql)
      .bind(...args)
      .all<Row>()
  ).results ?? []) as Row[];

export async function propertyById(env: FreshEnv, id: unknown): Promise<Row> {
  const row = await env.DB.prepare(
    "SELECT p.*,u.name AS owner_name,u.email AS owner_email FROM crm_fresh_properties p JOIN crm_users u ON u.id=p.owner_id WHERE p.id=?",
  )
    .bind(positive(id))
    .first<Row>();
  if (!row) throw new FreshError(404, "Az ingatlan nem található.");
  return {
    ...JSON.parse(row.data_json),
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    ownerEmail: row.owner_email || "",
    revision: row.revision,
    status: row.status,
    createdAt: row.created_at,
  };
}

const sellerSelect =
  "SELECT l.id,l.name,l.phone,l.email,l.owner_id,l.owner_name,l.shared_customer_id,s.property_id FROM crm_fresh_sellers s JOIN crm_leads l ON l.id=s.lead_id";

/** A tulajdonosi adatok csak annak láthatók, aki az ügyfélkartont is látja. */
async function sellerView(
  env: FreshEnv,
  viewer: FreshViewer,
  p: Row,
  known?: Row | null,
): Promise<Row> {
  const l =
    known === undefined
      ? await env.DB.prepare(`${sellerSelect} WHERE s.property_id=?`).bind(p.id).first<Row>()
      : known;
  if (!l) return { ...p, seller: null };
  if (canPair(viewer, l as { owner_id: string })) {
    const customer = {
      id: l.id,
      name: l.name,
      phone: l.phone || "",
      email: l.email || "",
      ownerId: l.owner_id,
      ownerName: l.owner_name,
    };
    return {
      ...p,
      sellerName: customer.name,
      sellerPhone: customer.phone,
      sellerEmail: customer.email,
      seller: { ...customer, canOpen: true },
    };
  }
  const safe: Row = { ...p, seller: { canOpen: false, name: "Tulajdonosi adatok korlátozottak" } };
  delete safe.sellerName;
  delete safe.sellerPhone;
  delete safe.sellerEmail;
  return safe;
}

/** Hozzáférés: a tulajdonos mindent, akinek párosított ügyfele van, csak olvasható vetületet lát. */
export async function accessProperty(
  env: FreshEnv,
  viewer: FreshViewer,
  id: unknown,
  write = false,
): Promise<Row> {
  const p = await propertyById(env, id);
  if (p.ownerId === viewer.id) return sellerView(env, viewer, { ...p, readOnly: false });
  if (!write) {
    const grant = await env.DB.prepare(
      "SELECT 1 AS allowed FROM crm_fresh_pairings f JOIN crm_leads l ON l.id=f.lead_id WHERE f.property_id=? AND l.owner_id=? AND f.match_id IS NOT NULL LIMIT 1",
    )
      .bind(p.id, viewer.id)
      .first();
    if (grant) {
      const safe: Row = {};
      for (const key of [
        "id",
        "title",
        "propertyType",
        "propertySubtype",
        "transaction",
        "price",
        "priceUnit",
        "city",
        "district",
        "area",
        "plotArea",
        "rooms",
        "condition",
        "features",
        "listingUrl",
        "ownerId",
        "ownerName",
        "ownerEmail",
        "revision",
        "status",
        "createdAt",
        "address",
        "floor",
        "description",
        "bedrooms",
      ])
        safe[key] = p[key];
      return { ...safe, readOnly: true };
    }
  }
  throw new FreshError(403, "Ehhez az ingatlanhoz nincs megfelelő jogosultságod.");
}

export async function listProperties(
  env: FreshEnv,
  viewer: FreshViewer,
  query: URLSearchParams = new URLSearchParams(),
) {
  const items = await rows(
    env.DB,
    `SELECT p.*,u.name AS owner_name,(SELECT id FROM crm_fresh_photos f WHERE f.property_id=p.id ORDER BY created_at,rowid LIMIT 1) AS thumbnail,(SELECT COUNT(*) FROM crm_fresh_pairings f JOIN crm_leads l ON l.id=f.lead_id WHERE f.property_id=p.id AND f.match_id IS NOT NULL AND (l.shared_customer_id IS NULL OR l.owner_id=? OR ?=1)) AS pair_count FROM crm_fresh_properties p JOIN crm_users u ON u.id=p.owner_id WHERE p.owner_id=? ORDER BY p.id DESC`,
    viewer.id,
    isBoss(viewer) ? 1 : 0,
    viewer.id,
  );
  const number = (key: string) => {
    const raw = query.get(key);
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw new FreshError(400, "Hibás árszűrő.");
    return n;
  };
  const min = number("minPrice");
  const max = number("maxPrice");
  if (min !== null && max !== null && min > max) throw new FreshError(400, "Fordított árhatárok.");
  const properties = items
    .map((r) => ({
      ...JSON.parse(r.data_json),
      id: r.id,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      status: r.status,
      revision: r.revision,
      createdAt: r.created_at,
      thumbnail: r.thumbnail,
      pairCount: r.pair_count,
    }))
    .filter((p) => {
      const text = folded([p.title, p.city, p.district].join(" "));
      const price = p.price === null ? null : p.price * (p.priceUnit === "million" ? 1e6 : 1);
      return (
        (!query.get("q") || text.includes(folded(query.get("q")))) &&
        (!query.get("type") || p.propertyType === query.get("type")) &&
        (!query.get("city") || folded(p.city) === folded(query.get("city"))) &&
        (min === null || (price !== null && price >= min * 1e6)) &&
        (max === null || (price !== null && price <= max * 1e6))
      );
    });
  if (query.get("sort") === "oldest") properties.reverse();
  const sellerRows = await rows(
    env.DB,
    `${sellerSelect} JOIN crm_fresh_properties p ON p.id=s.property_id WHERE p.owner_id=?`,
    viewer.id,
  );
  const sellers = new Map(sellerRows.map((l) => [l.property_id, l]));
  const leads = await rows(
    env.DB,
    `SELECT * FROM crm_leads WHERE ${buyerPredicate} AND (shared_customer_id IS NULL OR owner_id=? OR ?=1)`,
    viewer.id,
    isBoss(viewer) ? 1 : 0,
  );
  const checkedAt = new Date().toISOString();
  return {
    properties: await Promise.all(
      properties.map((p) =>
        sellerView(
          env,
          viewer,
          {
            ...p,
            potentialCount:
              givenCount(p) >= 2
                ? leads.filter((l) => {
                    const m = compare(p, l);
                    return m.eligible && !m.restricted && m.status !== "closed";
                  }).length
                : null,
            potentialCheckedAt: checkedAt,
          },
          sellers.get(p.id) || null,
        ),
      ),
    ),
  };
}

export async function pairings(env: FreshEnv, viewer: FreshViewer, id: unknown) {
  const p = await accessProperty(env, viewer, id);
  return {
    pairings: await rows(
      env.DB,
      `SELECT f.id,f.lead_id,f.actor_id,f.created_at,l.name,l.owner_id,l.owner_name,u.name AS actor_name FROM crm_fresh_pairings f JOIN crm_leads l ON l.id=f.lead_id JOIN crm_users u ON u.id=f.actor_id WHERE f.property_id=? AND f.match_id IS NOT NULL AND (?=1 OR l.owner_id=?) AND (l.shared_customer_id IS NULL OR l.owner_id=? OR ?=1) ORDER BY f.id DESC`,
      p.id,
      p.readOnly ? 0 : 1,
      viewer.id,
      viewer.id,
      isBoss(viewer) ? 1 : 0,
    ),
  };
}

/** Az ingatlan összevetése az összes vevő-ügyféligénnyel (250-es lapokban), rendezve. */
export async function search(
  env: FreshEnv,
  viewer: FreshViewer,
  p: FreshProperty,
  now = Date.now(),
) {
  requireSearch(p);
  const filter = prefilter(p);
  let last = 0;
  const all: Row[] = [];
  for (;;) {
    const chunk = await rows(
      env.DB,
      `SELECT id,shared_customer_id,name,property_type,property_subtype,city,district,location,min_budget,max_budget,budget,min_area,room_count,required_conditions,preferred_conditions,status,closed_reason,closed_at,owner_id,owner_name,updated_at,created_at,elevator_required,balcony_required,living_room_required,bedroom_count,floor_preference,condition FROM crm_leads WHERE id>? AND ${buyerPredicate} AND ${filter.sql} AND (shared_customer_id IS NULL OR owner_id=? OR ?=1) ORDER BY id LIMIT 250`,
      last,
      ...filter.params,
      viewer.id,
      isBoss(viewer) ? 1 : 0,
    );
    if (!chunk.length) break;
    all.push(...chunk);
    last = (chunk.at(-1) as Row).id;
    if (chunk.length < 250) break;
  }
  const results = all
    .map((l) => ({
      ...compare(p, l, now),
      canPair: true,
      canOpenLead: canPair(viewer, l as { owner_id: string }),
    }))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        b.score - a.score ||
        b.checked - a.checked ||
        a.leadId - b.leadId,
    );
  return {
    active: results.filter((m) => m.status !== "closed"),
    closed: results.filter((m) => m.status === "closed"),
    evaluated: results.length,
    provided: p,
    notice:
      "A pontszám a bizonyított egyezések súlyát jelzi; nem teljes megfelelési valószínűség. A hiányzó adat nem kizáró ok.",
  };
}

async function activeOwner(env: FreshEnv, id: string) {
  const user = await env.DB.prepare("SELECT id,name FROM crm_users WHERE id=? AND active=1")
    .bind(id)
    .first<Row>();
  if (!user) throw new FreshError(400, "Válassz aktív ingatlanfelelőst.");
  return user;
}

function requestKey(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{8,100}$/.test(value))
    throw new FreshError(400, "Érvénytelen mentési azonosító.");
  return value;
}

export async function saveProperty(env: FreshEnv, viewer: FreshViewer, payload: Row) {
  const p = validateProperty(payload.property);
  if (!isValidMinimumRooms(p.rooms)) throw new FreshError(400, "A szobaszám egész szám legyen.");
  requireSearch(p);
  if (p.ownerId && p.ownerId !== viewer.id)
    throw new FreshError(403, "Csak saját Fresh Meat ingatlant hozhatsz létre.");
  const person = await activeOwner(env, viewer.id);
  p.ownerId = person.id;
  const key = requestKey(payload.requestKey);
  const now = new Date().toISOString();
  const retry = await env.DB.prepare(
    "SELECT id,created_by_id FROM crm_fresh_properties WHERE request_key=?",
  )
    .bind(key)
    .first<Row>();
  if (retry) {
    if (retry.created_by_id !== viewer.id)
      throw new FreshError(409, "Ez a mentési azonosító már foglalt.");
    return {
      property: await accessProperty(env, viewer, retry.id, true),
      results: await search(env, viewer, await propertyById(env, retry.id)),
      notifications: [],
    };
  }
  const seller = await resolveSeller(env, viewer, p, payload);
  const statements = [
    env.DB.prepare(
      "INSERT INTO crm_fresh_properties(title,owner_id,created_by_id,data_json,request_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
    ).bind(p.title, p.ownerId, viewer.id, JSON.stringify(p), key, now, now),
    ...sellerStatements(
      env,
      viewer,
      p,
      seller,
      key,
      "SELECT id FROM crm_fresh_properties WHERE request_key=?",
      [key],
      now,
    ),
  ];
  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (/UNIQUE|constraint/i.test((error as Error).message))
      throw new FreshError(
        409,
        "Párhuzamos mentés vagy tulajdonosi egyezés történt. Ellenőrizd újra a meglévő ügyfeleket.",
      );
    throw error;
  }
  const stored = await env.DB.prepare("SELECT id FROM crm_fresh_properties WHERE request_key=?")
    .bind(key)
    .first<Row>();
  const property = await accessProperty(env, viewer, (stored as Row).id, true);
  return { property, results: await search(env, viewer, property), notifications: [] };
}

export async function updateProperty(env: FreshEnv, viewer: FreshViewer, payload: Row) {
  const old = await accessProperty(env, viewer, positive(payload.propertyId), true);
  const raw = { ...payload.property };
  if (!Object.hasOwn(raw, "bedrooms")) raw.bedrooms = old.bedrooms;
  raw.features = { ...(old.features || {}), ...(raw.features || {}) };
  const p = validateProperty(raw);
  if (p.rooms !== old.rooms && !isValidMinimumRooms(p.rooms))
    throw new FreshError(400, "A szobaszám egész szám legyen.");
  requireSearch(p);
  if (p.ownerId && p.ownerId !== old.ownerId)
    throw new FreshError(403, "Ez a művelet nem módosíthatja az ingatlan felelősét.");
  p.ownerId = old.ownerId;
  const link = await env.DB.prepare("SELECT lead_id FROM crm_fresh_sellers WHERE property_id=?")
    .bind(old.id)
    .first<Row>();
  if (
    link &&
    ["sellerName", "sellerPhone", "sellerEmail"].some((k) => (p[k] || "") !== (old[k] || "")) &&
    payload.updateSellerContact !== true
  ) {
    throw new FreshError(
      409,
      "A tulajdonosi elérhetőségek közös kartonon történő módosítását erősítsd meg.",
    );
  }
  const seller = await resolveSeller(env, viewer, p, payload, link?.lead_id);
  const now = new Date().toISOString();
  const token = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      "INSERT INTO crm_fresh_write_guards(token,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM crm_fresh_properties WHERE id=? AND revision=?) THEN 1 ELSE 0 END",
    ).bind(token, old.id, positive(payload.revision)),
    env.DB.prepare(
      "UPDATE crm_fresh_properties SET title=?,data_json=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?",
    ).bind(p.title, JSON.stringify(p), now, old.id, payload.revision),
    ...sellerStatements(
      env,
      viewer,
      p,
      seller,
      `fresh-property:${old.id}`,
      "SELECT id FROM crm_fresh_properties WHERE id=?",
      [old.id],
      now,
    ),
  ];
  if (link && payload.updateSellerContact === true) {
    const contact = await env.DB.prepare("SELECT shared_customer_id FROM crm_leads WHERE id=?")
      .bind(link.lead_id)
      .first<Row>();
    if (contact?.shared_customer_id)
      throw new FreshError(
        409,
        "A megosztott ügyfél kapcsolati adatait az ügyfélkarton alapadatainál módosítsd.",
      );
    await visibleCustomer(env, viewer, link.lead_id);
    const others = (await sellerCandidates(env, viewer, p)).filter(
      (c) => c.id !== link.lead_id && c.kind === "strong",
    );
    if (others.length)
      throw new FreshError(
        409,
        "Az új elérhetőség más ügyfélnél szerepel. A tulajdonosi kapcsolat nem módosult.",
      );
    statements.push(
      env.DB.prepare("DELETE FROM crm_customer_identity_claims WHERE lead_id=?").bind(link.lead_id),
    );
    for (const identity of [
      normalizeFreshPhone(p.sellerPhone) && `p:${normalizeFreshPhone(p.sellerPhone)}`,
      p.sellerEmail && `e:${p.sellerEmail.toLowerCase()}`,
    ].filter(Boolean)) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO crm_customer_identity_claims(identity,lead_id) VALUES(?,?) ON CONFLICT(identity) DO UPDATE SET lead_id=CASE WHEN lead_id=excluded.lead_id THEN lead_id ELSE NULL END",
        ).bind(identity, link.lead_id),
      );
    }
    statements.push(
      env.DB.prepare("UPDATE crm_leads SET name=?,phone=?,email=?,updated_at=? WHERE id=?").bind(
        p.sellerName,
        normalizeFreshPhone(p.sellerPhone),
        p.sellerEmail.toLowerCase(),
        now,
        link.lead_id,
      ),
    );
  }
  statements.push(env.DB.prepare("DELETE FROM crm_fresh_write_guards WHERE token=?").bind(token));
  try {
    await env.DB.batch(statements);
  } catch (error) {
    if (/constraint/i.test((error as Error).message))
      throw new FreshError(
        409,
        "Az ingatlan közben megváltozott vagy az elérhetőség már foglalt. Nyisd meg újra.",
      );
    throw error;
  }
  return { property: await accessProperty(env, viewer, old.id, true) };
}

export async function pair(env: FreshEnv, viewer: FreshViewer, payload: Row) {
  const p = await accessProperty(env, viewer, positive(payload.propertyId), true);
  const l = await env.DB.prepare("SELECT * FROM crm_leads WHERE id=?")
    .bind(positive(payload.leadId))
    .first<Row>();
  if (!l) throw new FreshError(404, "Az ügyfél nem található.");
  if (l.shared_customer_id && !canPair(viewer, l as { owner_id: string }))
    throw new FreshError(403, "Ehhez az ügyfélkartonhoz nincs jogosultságod.");
  const leadOwner = await env.DB.prepare("SELECT id,name FROM crm_users WHERE id=? AND active=1")
    .bind(l.owner_id)
    .first<Row>();
  if (!leadOwner)
    throw new FreshError(
      409,
      "Az ügyfélnek nincs aktív felelőse. Párosítás előtt ezt rendezni kell.",
    );
  await requireBuyer(env, l.id);
  const match = compare(p, l);
  if (match.restricted)
    throw new FreshError(409, "Az ügyfél kérte, hogy ne keressük. Nem párosítható.");
  if (l.status === "closed" && payload.confirmClosed !== true)
    throw new FreshError(409, "A lezárt ügyféligény újraegyeztetését külön erősítsd meg.");
  if (!match.eligible && payload.confirmDifference !== true)
    throw new FreshError(409, "Az eltérő feltételeket külön erősítsd meg.");
  const person = await activeOwner(env, p.ownerId);
  const now = new Date().toISOString();
  const reference = `FRESH-${p.id}`;
  const plan = {
    recipient: l.owner_id,
    recipientName: leadOwner.name,
    kind: "fresh_meat_pair",
    dedupeKey: `fresh:pair-lead:${p.id}:${l.id}`,
    title: "Új Fresh Meat ingatlan az ügyfeledhez",
    body: `${viewer.name} új Fresh Meat ingatlant párosított az ügyfeledhez: ${l.name}. ${p.title} · ${p.propertyType} · ${[p.city, p.district].filter(Boolean).join(", ")} · ${p.price ?? "–"} ${p.priceUnit === "million" ? "M Ft" : "Ft"}${p.area ? ` · ${p.area} m²` : ""}.`,
    url: `/fresh-meat?property=${p.id}`,
    leadIds: [l.id],
    actorId: viewer.id,
    actorName: viewer.name,
  };
  const previous = await env.DB.prepare(
    "SELECT * FROM crm_fresh_pairings WHERE property_id=? AND lead_id=?",
  )
    .bind(p.id, l.id)
    .first<Row>();
  if (previous?.match_id) return { pairing: previous, notification: null, duplicate: true };
  const notify = plan.recipient !== viewer.id;
  const boss = env.CRM_BOSS_ID || BOSS_ID;
  const mode = freshConfig(env, boss).notifications;
  const deliver =
    notify && (mode === "lead-owner" || (mode === "boss-only" && plan.recipient === boss));
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      "INSERT OR IGNORE INTO crm_fresh_pairings(property_id,lead_id,actor_id,created_at) VALUES(?,?,?,?)",
    ).bind(p.id, l.id, viewer.id, now),
    env.DB.prepare(
      "INSERT INTO crm_property_matches(lead_id,source_category,title,reference,url,price,area,location,property_type,room_count,condition,basics,notes,listing_owner_name,status,created_by_id,created_by_name,created_at,updated_at) SELECT ?,'city_life',?,?,?,?,?,?,?,?,?,?,?,?,'found',?,?,?,? WHERE EXISTS(SELECT 1 FROM crm_fresh_pairings WHERE property_id=? AND lead_id=? AND match_id IS NULL)",
    ).bind(
      l.id,
      p.title,
      reference,
      p.listingUrl,
      p.price === null
        ? ""
        : `${p.price} ${p.priceUnit === "million" ? "M Ft" : "Ft"}${p.transaction === "rent" ? "/hó" : ""}`,
      p.area === null ? "" : String(p.area),
      [p.city, p.district].filter(Boolean).join(", "),
      p.propertyType,
      p.rooms === null ? "" : String(p.rooms),
      p.condition,
      [p.area && `${p.area} m²`, p.rooms && `${p.rooms} szoba`].filter(Boolean).join(" · "),
      "",
      person.name,
      viewer.id,
      viewer.name,
      now,
      now,
      p.id,
      l.id,
    ),
    env.DB.prepare(
      "UPDATE crm_fresh_pairings SET match_id=(SELECT id FROM crm_property_matches WHERE lead_id=? AND reference=? ORDER BY id DESC LIMIT 1) WHERE property_id=? AND lead_id=? AND match_id IS NULL",
    ).bind(l.id, reference, p.id, l.id),
    env.DB.prepare(
      "INSERT OR IGNORE INTO crm_fresh_notification_events(property_id,recipient_id,dedupe_key,kind,payload_json,state,created_at) SELECT ?,?,?,?,?,?,? WHERE ?=1 AND EXISTS(SELECT 1 FROM crm_fresh_pairings WHERE property_id=? AND lead_id=? AND match_id IS NOT NULL)",
    ).bind(
      p.id,
      plan.recipient,
      plan.dedupeKey,
      plan.kind,
      JSON.stringify(plan),
      deliver ? "in-app" : "preview",
      now,
      notify ? 1 : 0,
      p.id,
      l.id,
    ),
  ];
  if (deliver) {
    statements.push(
      env.DB.prepare(
        "INSERT INTO crm_notifications(user_id,kind,title,body,url,lead_id,actor_id,actor_name,dedupe_key,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM crm_notifications WHERE dedupe_key=?) AND EXISTS(SELECT 1 FROM crm_fresh_pairings WHERE property_id=? AND lead_id=? AND match_id IS NOT NULL)",
      ).bind(
        plan.recipient,
        plan.kind,
        plan.title,
        plan.body,
        plan.url,
        l.id,
        viewer.id,
        viewer.name,
        plan.dedupeKey,
        now,
        plan.dedupeKey,
        p.id,
        l.id,
      ),
    );
  }
  await env.DB.batch(statements);
  return {
    pairing: await env.DB.prepare(
      "SELECT * FROM crm_fresh_pairings WHERE property_id=? AND lead_id=?",
    )
      .bind(p.id, l.id)
      .first<Row>(),
    notification: notify ? { ...plan, state: deliver ? "in-app" : "preview" } : null,
  };
}

export async function events(env: FreshEnv, id: unknown, viewer: FreshViewer) {
  await accessProperty(env, viewer, id, true);
  return {
    events: (
      await rows(
        env.DB,
        `SELECT e.* FROM crm_fresh_notification_events e WHERE property_id=? AND NOT EXISTS(
          SELECT 1 FROM json_each(e.payload_json,'$.leadIds') j JOIN crm_leads l ON l.id=j.value
          WHERE l.shared_customer_id IS NOT NULL AND l.owner_id<>? AND ?=0) ORDER BY id DESC`,
        positive(id),
        viewer.id,
        isBoss(viewer) ? 1 : 0,
      )
    ).map((e) => ({ ...e, payload: JSON.parse(e.payload_json) })),
  };
}

export async function photos(env: FreshEnv, id: unknown, viewer: FreshViewer) {
  await accessProperty(env, viewer, id);
  return {
    photos: await rows(
      env.DB,
      "SELECT id,bytes,content_type FROM crm_fresh_photos WHERE property_id=? ORDER BY created_at,rowid",
      id,
    ),
  };
}

export async function removePhoto(env: FreshEnv, viewer: FreshViewer, payload: Row) {
  const p = await accessProperty(env, viewer, positive(payload.propertyId), true);
  if (typeof payload.photoId !== "string") throw new FreshError(400, "Hibás fotóazonosító.");
  const photo = await env.DB.prepare(
    "SELECT object_key FROM crm_fresh_photos WHERE id=? AND property_id=?",
  )
    .bind(payload.photoId, p.id)
    .first<Row>();
  if (!photo) throw new FreshError(404, "A fotó nem található.");
  await env.DB.prepare("DELETE FROM crm_fresh_photos WHERE id=? AND property_id=?")
    .bind(payload.photoId, p.id)
    .run();
  if (env.FRESH_MEAT_PHOTOS) await env.FRESH_MEAT_PHOTOS.delete(photo.object_key);
  return { removed: true };
}

const MAX_PHOTO = 5 * 1024 * 1024;

export async function uploadPhoto(env: FreshEnv, viewer: FreshViewer, request: Request, url: URL) {
  if (!env.FRESH_MEAT_PHOTOS)
    throw new FreshError(503, "A külön Fresh Meat fotótár még nincs beállítva.");
  const p = await accessProperty(
    env,
    viewer,
    positive(Number(url.searchParams.get("property"))),
    true,
  );
  const type = request.headers.get("Content-Type");
  if (!type || !["image/png", "image/jpeg", "image/webp"].includes(type))
    throw new FreshError(415, "PNG, JPEG vagy WebP fotót válassz.");
  if (Number(request.headers.get("Content-Length")) > MAX_PHOTO)
    throw new FreshError(413, "A fotó legfeljebb 5 MB lehet.");
  const reader = request.body?.getReader();
  if (!reader) throw new FreshError(400, "Hiányzó fotó.");
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_PHOTO) {
        await reader.cancel();
        throw new FreshError(413, "A fotó legfeljebb 5 MB lehet.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  const header = String.fromCharCode(...data.slice(0, 16));
  const valid =
    (type === "image/png" &&
      header.startsWith("\x89PNG\r\n\x1a\n") &&
      header.slice(12) === "IHDR") ||
    (type === "image/jpeg" && header.startsWith("\xff\xd8\xff")) ||
    (type === "image/webp" && header.startsWith("RIFF") && header.slice(8, 12) === "WEBP");
  if (!valid) throw new FreshError(400, "Hibás képfájl.");
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM crm_fresh_photos WHERE property_id=?",
  )
    .bind(p.id)
    .first<Row>();
  if ((count as Row).n >= 4)
    throw new FreshError(409, "Legfeljebb négy fotó menthető az ingatlanhoz.");
  const id = crypto.randomUUID();
  const key = `fresh/${p.id}/${id}`;
  await env.FRESH_MEAT_PHOTOS.put(key, data, { httpMetadata: { contentType: type } });
  try {
    const stored = await env.DB.prepare(
      "INSERT INTO crm_fresh_photos(id,property_id,object_key,content_type,bytes,created_by_id,created_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM crm_fresh_photos WHERE property_id=?)<4",
    )
      .bind(id, p.id, key, type, bytes, viewer.id, new Date().toISOString(), p.id)
      .run();
    if (!stored.meta.changes)
      throw new FreshError(409, "Legfeljebb négy fotó menthető az ingatlanhoz.");
  } catch (error) {
    await env.FRESH_MEAT_PHOTOS.delete(key);
    throw error;
  }
  return { id };
}

/** Fresh Meat-kontextusban egy ügyfél korlátozott, csak olvasható vetülete (soha nem ad CRM-szerepkört). */
export async function leadView(env: FreshEnv, viewer: FreshViewer, payload: Row) {
  const id = positive(Number(payload.leadId));
  const l = await env.DB.prepare("SELECT * FROM crm_leads WHERE id=?").bind(id).first<Row>();
  if (!l) throw new FreshError(404, "Az ügyfél nem található.");
  if (l.shared_customer_id && !canPair(viewer, l as { owner_id: string }))
    throw new FreshError(403, "Ehhez az ügyfélkartonhoz nincs jogosultságod.");
  if (canPair(viewer, l as { owner_id: string }))
    return { mode: "native", leadId: id, ownerName: l.owner_name };
  let stored: Row | null = null;
  if (payload.propertyId)
    stored = await accessProperty(env, viewer, positive(Number(payload.propertyId)), true);
  else if (!payload.property)
    throw new FreshError(403, "A korlátozott nézethez Fresh Meat keresési adatlap szükséges.");
  await requireBuyer(env, id);
  const p = payload.property ? validateProperty(payload.property) : (stored as Row);
  requireSearch(p);
  if (p.ownerId && p.ownerId !== viewer.id)
    throw new FreshError(403, "Csak saját Fresh Meat keresésből nyitható meg az ügyfél.");
  const match = compare(p, l);
  const paired = stored
    ? await env.DB.prepare(
        "SELECT 1 AS paired FROM crm_fresh_pairings WHERE property_id=? AND lead_id=? AND match_id IS NOT NULL",
      )
        .bind(stored.id, id)
        .first()
    : null;
  if (!match.eligible && !paired)
    throw new FreshError(
      403,
      "Az ügyfél nem az ingatlan jelenlegi egyezése és nincs hozzá párosítva.",
    );
  return {
    mode: "limited",
    lead: {
      id: l.id,
      name: l.name,
      ownerName: l.owner_name,
      status: l.status,
      criteria: match.criteria,
    },
    match: {
      matched: match.matched,
      different: match.different,
      unknown: match.unknown,
      score: match.score,
      checked: match.checked,
      assessment: match.assessment,
    },
  };
}

/**
 * Az ügyfélnek szánt ajánlat (PDF-adatok): csak a saját, piszkozat/aktív ingatlanhoz. A kapcsolattartó az
 * ingatlan létrehozója (a hivatalos telefonszámával); más nevében ingatlan nem hozható létre.
 */
export async function freshOffer(env: FreshEnv, viewer: FreshViewer, id: number) {
  positive(id);
  const row = await env.DB.prepare(
    "SELECT id,owner_id,created_by_id,status,data_json FROM crm_fresh_properties WHERE id=?",
  )
    .bind(id)
    .first<Row>();
  if (!row) throw new FreshError(404, "Az ingatlan nem található.");
  const creatorId = String(row.created_by_id || row.owner_id);
  // A párosítási olvasási jog és a canViewAll sosem ad PDF-hozzáférést.
  if (creatorId !== viewer.id)
    throw new FreshError(403, "Csak saját Fresh Meat ingatlanhoz készíthető PDF.");
  if (!["draft", "active"].includes(row.status))
    throw new FreshError(409, "PDF csak mentett piszkozathoz vagy aktív ingatlanhoz készíthető.");
  const property = validateOfferMinimum(JSON.parse(row.data_json));
  const creator = await env.DB.prepare(
    "SELECT id,name,email,official_phone FROM crm_users WHERE id=? AND active=1",
  )
    .bind(creatorId)
    .first<Row>();
  if (!creator) throw new FreshError(409, "Az ingatlant létrehozó munkatárs nem aktív.");
  const contact = {
    name: creator.name,
    email: creator.email,
    officialPhone: creator.official_phone,
  };
  if (!String(contact.officialPhone ?? "").trim())
    throw new FreshError(
      409,
      "Az ajánlat kapcsolattartója az ingatlant létrehozó munkatárs, de nincs beállítva a hivatalos telefonszáma. Add meg a Beállításokban, vagy kérd az adminisztrátor segítségét.",
    ).withCode("CONTACT_PHONE_UNCONFIGURED");
  officialContact(contact);
  const photo = env.FRESH_MEAT_PHOTOS
    ? await env.DB.prepare(
        "SELECT id FROM crm_fresh_photos WHERE property_id=? ORDER BY created_at,rowid LIMIT 1",
      )
        .bind(id)
        .first<{ id: string }>()
    : null;
  return { offer: freshCustomerOffer(property, row.id, contact, photo) };
}
