// Fresh Meat – ügyfél-oldal: vevői szerepkör, ügyfélkártya, tulajdonos (eladó) azonosítása és összekapcsolása.
// A SQL szó szerint a régi fresh-meat-customers.mjs-ből való; a tulajdonosi ügyfél és az azonosító-igények
// ugyanabban a D1 batch-ben íródnak, mint az ingatlan, így bármilyen ütközés az egészet visszagörgeti.
import {
  canPair,
  FreshError,
  type FreshProperty,
  folded,
  normalizeFreshEmail,
  normalizeFreshPhone,
  positive,
  profileReady,
} from "@crm/domain";

export interface FreshEnv {
  DB: D1Database;
  FRESH_MEAT_PHOTOS?: R2Bucket;
  CRM_FEATURE_FLAGS?: string;
  CRM_BOSS_ID?: string;
}
export interface FreshViewer {
  id: string;
  name: string;
  canViewAll?: boolean;
  isBoss?: boolean;
}
type Row = Record<string, any>;

const requiredProfileSql = `(${[
  "city",
  "location",
  "min_budget",
  "max_budget",
  "budget",
  "min_area",
  "room_count",
]
  .map((k) => `TRIM(COALESCE(crm_leads.${k},''))<>''`)
  .join(" OR ")})`;

/** SQL-feltétel: az ügyfél vevőként kereshető (nincs tiltó szerepkör-sor, vagy a profil kitöltött).
 * Bérlést kereső ügyfél nem kap Fresh Meat ajánlást: az eladó ingatlan. */
export const buyerPredicate = `crm_leads.buyer_deal<>'rent' AND NOT EXISTS (SELECT 1 FROM crm_customer_roles cr WHERE cr.lead_id=crm_leads.id AND (cr.buyer=0 OR cr.buying_ready=0 OR NOT (${requiredProfileSql})))`;

export async function isBuyer(env: FreshEnv, id: unknown): Promise<boolean> {
  const role = await env.DB.prepare(
    "SELECT buyer,buying_ready FROM crm_customer_roles WHERE lead_id=?",
  )
    .bind(positive(Number(id)))
    .first<Row>();
  if (!role) return true;
  if (!role.buyer || !role.buying_ready) return false;
  const lead = await env.DB.prepare("SELECT * FROM crm_leads WHERE id=?")
    .bind(Number(id))
    .first<Row>();
  return Boolean(lead && profileReady(lead));
}

export async function requireBuyer(env: FreshEnv, id: unknown): Promise<void> {
  if (!(await isBuyer(env, id)))
    throw new FreshError(
      409,
      "Az ügyfél nem rendelkezik aktív vevői szerepkörrel és rögzített vásárlási igénnyel.",
    );
}

export async function visibleCustomer(
  env: FreshEnv,
  viewer: FreshViewer,
  id: unknown,
): Promise<Row> {
  const lead = await env.DB.prepare("SELECT * FROM crm_leads WHERE id=?")
    .bind(positive(Number(id)))
    .first<Row>();
  if (!lead || !canPair(viewer, lead as { owner_id: string }))
    throw new FreshError(403, "Ehhez az ügyfélkartonhoz nincs jogosultságod.");
  return lead;
}

export async function customerCard(env: FreshEnv, viewer: FreshViewer, id: unknown) {
  const lead = await visibleCustomer(env, viewer, id);
  const role = await env.DB.prepare(
    "SELECT seller,buyer,buying_ready FROM crm_customer_roles WHERE lead_id=?",
  )
    .bind(lead.id)
    .first<Row>();
  const properties = ((
    await env.DB.prepare(
      "SELECT p.id,p.title,p.owner_id FROM crm_fresh_sellers s JOIN crm_fresh_properties p ON p.id=s.property_id WHERE s.lead_id=? ORDER BY p.id DESC",
    )
      .bind(lead.id)
      .all<Row>()
  ).results ?? []) as Row[];
  // A tulajdonosi kapcsolat önmagában nem ad hozzáférést másik kolléga ingatlanához.
  const allowed: { id: number; title: string }[] = [];
  for (const p of properties) {
    if (p.owner_id === viewer.id) allowed.push({ id: p.id, title: p.title });
    else {
      const grant = await env.DB.prepare(
        "SELECT 1 AS allowed FROM crm_fresh_pairings f JOIN crm_leads l ON l.id=f.lead_id WHERE f.property_id=? AND l.owner_id=? AND f.match_id IS NOT NULL LIMIT 1",
      )
        .bind(p.id, viewer.id)
        .first();
      if (grant) allowed.push({ id: p.id, title: p.title });
    }
  }
  return {
    customer: {
      id: lead.id,
      name: lead.name,
      phone: lead.phone || "",
      email: lead.email || "",
      ownerId: lead.owner_id,
      ownerName: lead.owner_name,
    },
    roles: role
      ? {
          seller: Boolean(role.seller),
          buyer: Boolean(role.buyer),
          buyingReady: Boolean(role.buying_ready),
        }
      : { seller: false, buyer: true, buyingReady: true },
    properties: allowed,
  };
}

export async function addBuyer(env: FreshEnv, viewer: FreshViewer, payload: Row) {
  const lead = await visibleCustomer(env, viewer, payload.leadId);
  if (payload.confirm !== true)
    throw new FreshError(400, "A vevői szerepkör hozzáadását külön meg kell erősíteni.");
  const role = await env.DB.prepare("SELECT * FROM crm_customer_roles WHERE lead_id=?")
    .bind(lead.id)
    .first<Row>();
  if (!role?.seller) throw new FreshError(409, "Az ügyfél nem eladóként rögzített ügyfél.");
  await env.DB.prepare("UPDATE crm_customer_roles SET buyer=1,updated_at=? WHERE lead_id=?")
    .bind(new Date().toISOString(), lead.id)
    .run();
  return customerCard(env, viewer, lead.id);
}

/** A vevői "készenlét" újraszámolása az ügyfél profiljából (módosítás után). */
export async function refreshProfile(env: FreshEnv, id: number): Promise<void> {
  const lead = await env.DB.prepare("SELECT * FROM crm_leads WHERE id=?").bind(id).first<Row>();
  if (lead)
    await env.DB.prepare(
      "UPDATE crm_customer_roles SET buying_ready=?,updated_at=? WHERE lead_id=? AND buyer=1",
    )
      .bind(profileReady(lead) ? 1 : 0, new Date().toISOString(), id)
      .run();
}

/** Lehetséges meglévő ügyfelek a megadott tulajdonosi adatokhoz ("strong": telefon/e-mail, "name": csak név). */
export async function sellerCandidates(env: FreshEnv, viewer: FreshViewer, p: FreshProperty) {
  const leads = ((
    await env.DB.prepare(
      "SELECT id,name,phone,email,owner_id,owner_name,shared_customer_id FROM crm_leads ORDER BY id",
    ).all<Row>()
  ).results ?? []) as Row[];
  const pn = normalizeFreshPhone(p.sellerPhone);
  const em = normalizeFreshEmail(p.sellerEmail);
  const name = folded(p.sellerName);
  return leads.flatMap((l) => {
    const strong = Boolean(
      (pn && normalizeFreshPhone(l.phone) === pn) || (em && normalizeFreshEmail(l.email) === em),
    );
    const similar = Boolean(name && folded(l.name) === name);
    if (!strong && !similar) return [];
    const allowed = canPair(viewer, l as { owner_id: string });
    return [
      {
        id: l.id,
        kind: strong ? "strong" : "name",
        name: allowed ? l.name : "Már nyilvántartott ügyfél",
        ownerName: l.owner_name,
        canLink: allowed,
        ...(allowed ? { phone: l.phone || "", email: l.email || "" } : {}),
      },
    ];
  });
}

export interface SellerResolution {
  leadId?: number;
  existing: boolean;
}

export async function resolveSeller(
  env: FreshEnv,
  viewer: FreshViewer,
  p: FreshProperty,
  payload: Row,
  oldId: number | null = null,
): Promise<SellerResolution | null> {
  if (!p.sellerName) {
    if (oldId) throw new FreshError(400, "A kapcsolt tulajdonos nevét nem lehet kiüríteni.");
    if (p.sellerPhone || p.sellerEmail)
      throw new FreshError(400, "A tulajdonos teljes neve szükséges.");
    return null;
  }
  const candidates = await sellerCandidates(env, viewer, p);
  const choice = payload.sellerChoice;
  if (oldId) {
    if (choice && Number(choice.leadId) !== oldId)
      throw new FreshError(
        409,
        "A meglévő tulajdonosi kapcsolat nem írható felül ezzel a művelettel.",
      );
    await visibleCustomer(env, viewer, oldId);
    return { leadId: oldId, existing: true };
  }
  if (choice?.leadId) {
    const id = positive(Number(choice.leadId));
    if (choice.confirm !== true || !candidates.some((c) => c.id === id && c.canLink))
      throw new FreshError(
        403,
        "A meglévő ügyfélhez kapcsolás nem engedélyezett vagy nincs megerősítve.",
      );
    await visibleCustomer(env, viewer, id);
    return { leadId: id, existing: true };
  }
  const strong = candidates.some((c) => c.kind === "strong");
  if (strong || (candidates.length && choice?.newPerson !== true)) {
    throw Object.assign(
      new FreshError(
        409,
        "A tulajdonos már szerepelhet a CRM-ben. Válassz meglévő ügyfelet, vagy névegyezésnél erősítsd meg, hogy más személy.",
      ),
      { candidates },
    );
  }
  if (candidates.length && choice?.confirm !== true)
    throw new FreshError(400, "Az új személyként rögzítést erősítsd meg.");
  return { existing: false };
}

/** Ezek az utasítások UGYANABBA a D1 batch-be kerülnek, mint az ingatlan írása: bármilyen ütközés mindent visszagörget. */
export function sellerStatements(
  env: FreshEnv,
  viewer: FreshViewer,
  p: FreshProperty,
  resolution: SellerResolution | null,
  key: string,
  propertySql: string,
  propertyArgs: unknown[],
  now: string,
): D1PreparedStatement[] {
  if (!resolution) return [];
  const db = env.DB;
  const st: D1PreparedStatement[] = [];
  let leadSql: string;
  let leadArgs: unknown[];
  if (resolution.existing) {
    leadSql = "?";
    leadArgs = [resolution.leadId];
    st.push(
      db
        .prepare(
          "INSERT INTO crm_customer_roles(lead_id,seller,buyer,buying_ready,updated_at) VALUES(?,1,1,1,?) ON CONFLICT(lead_id) DO UPDATE SET seller=1,updated_at=excluded.updated_at",
        )
        .bind(resolution.leadId, now),
    );
  } else {
    st.push(
      db
        .prepare(
          "INSERT INTO crm_leads(name,phone,email,owner_id,owner_name,created_by_id,created_by_name,source,search_city_life,search_private,search_competitor,created_at,updated_at) SELECT ?,?,?,?,?,?,?,'Fresh Meat – eladó',0,0,0,?,? WHERE NOT EXISTS(SELECT 1 FROM crm_customer_creation_keys WHERE request_key=?)",
        )
        .bind(
          p.sellerName,
          normalizeFreshPhone(p.sellerPhone),
          normalizeFreshEmail(p.sellerEmail),
          viewer.id,
          viewer.name,
          viewer.id,
          viewer.name,
          now,
          now,
          key,
        ),
    );
    st.push(
      db
        .prepare(
          "INSERT INTO crm_customer_creation_keys(request_key,lead_id) SELECT ?,last_insert_rowid() WHERE changes()=1",
        )
        .bind(key),
    );
    leadSql = "(SELECT lead_id FROM crm_customer_creation_keys WHERE request_key=?)";
    leadArgs = [key];
    st.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO crm_customer_roles(lead_id,seller,buyer,buying_ready,updated_at) VALUES(${leadSql},1,0,0,?)`,
        )
        .bind(...leadArgs, now),
    );
    for (const identity of [
      normalizeFreshPhone(p.sellerPhone) && `p:${normalizeFreshPhone(p.sellerPhone)}`,
      normalizeFreshEmail(p.sellerEmail) && `e:${normalizeFreshEmail(p.sellerEmail)}`,
    ].filter(Boolean)) {
      st.push(
        db
          .prepare(
            `INSERT INTO crm_customer_identity_claims(identity,lead_id) VALUES(?,${leadSql}) ON CONFLICT(identity) DO UPDATE SET lead_id=CASE WHEN lead_id=excluded.lead_id THEN lead_id ELSE NULL END`,
          )
          .bind(identity, ...leadArgs),
      );
    }
  }
  st.push(
    db
      .prepare(
        `INSERT INTO crm_fresh_sellers(property_id,lead_id,linked_by_id,linked_at) VALUES((${propertySql}),${leadSql},?,?) ON CONFLICT(property_id) DO NOTHING`,
      )
      .bind(...propertyArgs, ...leadArgs, viewer.id, now),
  );
  return st;
}
