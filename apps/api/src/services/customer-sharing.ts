import { createDb } from "@crm/db";
import { dedupePhone, isValidEmail } from "@crm/domain";
import { isBoss } from "../lib/customer-access";
import type { Viewer } from "../types";
import { findDuplicateCustomer } from "./customers";

export class SharedCustomerError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

interface SharedContact {
  id: number;
  original_creator_id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  address_locked: number;
  email_locked: number;
  revision: number;
}

/** A jogosultsági feltételek az UPDATE-ben is élnek: az üres cím/e-mail első kitöltője nyer. */
export async function updateSharedContacts(
  db: D1Database,
  viewer: Viewer,
  groupId: number,
  input: Record<string, unknown>,
) {
  const current = await db
    .prepare("SELECT * FROM crm_shared_customers WHERE id=?")
    .bind(groupId)
    .first<SharedContact>();
  if (!current) throw new SharedCustomerError(404, "A megosztott ügyfél nem található.");
  const value = (key: "name" | "phone" | "email" | "address") =>
    input[key] === undefined ? current[key] : String(input[key] ?? "").trim();
  const name = value("name");
  const phone = dedupePhone(value("phone"));
  const email = value("email").toLowerCase();
  const address = value("address");
  if (!name || name.length > 160 || address.length > 500 || email.length > 254)
    throw new SharedCustomerError(400, "Hibás vagy túl hosszú kapcsolati adat.");
  if (phone && !/^\+?[0-9]{7,15}$/.test(phone))
    throw new SharedCustomerError(400, "Adj meg érvényes telefonszámot.");
  if (email && !isValidEmail(email))
    throw new SharedCustomerError(400, "Az e-mail-cím formátuma hibás.");
  if (
    (name !== current.name || phone !== current.phone) &&
    viewer.id !== current.original_creator_id
  )
    throw new SharedCustomerError(
      403,
      "A nevet és telefonszámot csak az eredeti létrehozó módosíthatja.",
    );
  if (
    !isBoss(viewer) &&
    ((address !== current.address && current.address_locked) ||
      (email !== current.email && current.email_locked))
  )
    throw new SharedCustomerError(
      403,
      "A már kitöltött címet és e-mail-címet csak a BOSS módosíthatja.",
    );
  if (
    name === current.name &&
    phone === current.phone &&
    email === current.email &&
    address === current.address
  )
    return;
  const duplicate = await findDuplicateCustomer(createDb(db), {
    phone,
    email,
    sharedCustomerId: groupId,
  });
  if (duplicate.strong)
    throw new SharedCustomerError(409, "Ez az elérhetőség már másik ügyfélhez tartozik.");
  const result = await db
    .prepare(`UPDATE crm_shared_customers SET name=?,phone=?,email=?,address=?,
    address_locked=CASE WHEN address_locked=1 OR trim(?)<>'' THEN 1 ELSE 0 END,
    email_locked=CASE WHEN email_locked=1 OR trim(?)<>'' THEN 1 ELSE 0 END,
    revision=revision+1,updated_at=? WHERE id=? AND revision=? AND (name=? OR original_creator_id=?)
    AND (phone=? OR original_creator_id=?) AND (email=? OR ?=1 OR email_locked=0)
    AND (address=? OR ?=1 OR address_locked=0)`)
    .bind(
      name,
      phone,
      email,
      address,
      address,
      email,
      new Date().toISOString(),
      groupId,
      current.revision,
      name,
      viewer.id,
      phone,
      viewer.id,
      email,
      isBoss(viewer) ? 1 : 0,
      address,
      isBoss(viewer) ? 1 : 0,
    )
    .run();
  if (!result.meta.changes)
    throw new SharedCustomerError(409, "Az alapadatot közben más kitöltötte. Frissítsd a kartont.");
}

/** Egy D1 batch: meglévő munkatér és előzmény sosem kerül át vagy másolódik. */
export async function shareCustomer(
  db: D1Database,
  viewer: Viewer,
  leadId: number,
  ownerId: string,
) {
  if (!isBoss(viewer)) throw new SharedCustomerError(403, "Ügyfelet kizárólag a BOSS oszthat meg.");
  const lead = await db
    .prepare("SELECT id,owner_id,shared_customer_id FROM crm_leads WHERE id=?")
    .bind(leadId)
    .first<{ id: number; owner_id: string; shared_customer_id: number | null }>();
  if (!lead) throw new SharedCustomerError(404, "Az ügyfél nem található.");
  if (!ownerId || ownerId === lead.owner_id)
    throw new SharedCustomerError(400, "Válassz másik kollégát a megosztáshoz.");
  const member = await db
    .prepare("SELECT id FROM crm_users WHERE id=? AND active=1")
    .bind(ownerId)
    .first();
  if (!member) throw new SharedCustomerError(400, "Csak aktív kollégával osztható meg az ügyfél.");
  const groupId = lead.shared_customer_id ?? lead.id;
  const now = new Date().toISOString();
  try {
    const results = await db.batch([
      db
        .prepare(`INSERT OR IGNORE INTO crm_shared_customers
        (id,original_creator_id,name,phone,email,address,address_locked,email_locked,created_at,updated_at)
        SELECT ?,COALESCE(NULLIF(created_by_id,''),owner_id),name,phone,email,address,
        CASE WHEN trim(address)<>'' THEN 1 ELSE 0 END,CASE WHEN trim(email)<>'' THEN 1 ELSE 0 END,?,?
        FROM crm_leads WHERE id=?`)
        .bind(groupId, now, now, leadId),
      db
        .prepare(
          "UPDATE crm_leads SET shared_customer_id=? WHERE id=? AND shared_customer_id IS NULL",
        )
        .bind(groupId, leadId),
      db
        .prepare(`INSERT OR IGNORE INTO crm_leads
        (shared_customer_id,name,phone,email,address,owner_id,owner_name,created_by_id,created_by_name,
         source,status,next_follow_up_at,created_at,updated_at)
        SELECT c.id,c.name,c.phone,c.email,c.address,u.id,u.name,?,?,'Megosztott ügyfél','open','',?,?
        FROM crm_shared_customers c JOIN crm_users u ON u.id=? AND u.active=1 WHERE c.id=?`)
        .bind(viewer.id, viewer.name, now, now, ownerId, groupId),
      db
        .prepare(`INSERT OR IGNORE INTO crm_customer_roles(lead_id,seller,buyer,buying_ready,updated_at)
        SELECT id,0,1,0,? FROM crm_leads WHERE shared_customer_id=? AND owner_id=? AND changes()=1`)
        .bind(now, groupId, ownerId),
      db
        .prepare(`INSERT INTO crm_customer_share_events(shared_customer_id,workspace_id,member_id,actor_id,created_at)
        VALUES(?,(SELECT l.id FROM crm_leads l JOIN crm_users u ON u.id=l.owner_id AND u.active=1
        WHERE l.shared_customer_id=? AND l.owner_id=?),?,?,?) ON CONFLICT(workspace_id) DO NOTHING`)
        .bind(groupId, groupId, ownerId, ownerId, viewer.id, now),
    ]);
    const workspace = await db
      .prepare("SELECT id FROM crm_leads WHERE shared_customer_id=? AND owner_id=?")
      .bind(groupId, ownerId)
      .first<{ id: number }>();
    if (!workspace)
      throw new SharedCustomerError(409, "A megosztás közben módosult. Frissítsd a kartont.");
    return { workspaceId: workspace.id, created: Boolean(results[2]?.meta.changes) };
  } catch (error) {
    if (error instanceof SharedCustomerError) throw error;
    throw new SharedCustomerError(
      409,
      "A megosztás nem menthető. Frissítsd a kartont és a kollégalistát.",
    );
  }
}
