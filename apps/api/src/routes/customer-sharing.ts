import { Hono } from "hono";
import { isBoss } from "../lib/customer-access";
import { SharedCustomerError, shareCustomer } from "../services/customer-sharing";
import type { AppEnv } from "../types";

export const customerSharing = new Hono<AppEnv>();
const headers = { "Cache-Control": "private, no-store" };
customerSharing.use("*", async (c, next) => {
  if (!isBoss(c.get("viewer")))
    return Response.json(
      { error: "Ügyfelet kizárólag a BOSS oszthat meg." },
      { status: 403, headers },
    );
  await next();
});
customerSharing.get("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const lead = await c.env.DB.prepare("SELECT id,shared_customer_id FROM crm_leads WHERE id=?")
    .bind(id)
    .first<{ id: number; shared_customer_id: number | null }>();
  if (!lead) return Response.json({ error: "Az ügyfél nem található." }, { status: 404, headers });
  const { results: workspaces } = await c.env.DB.prepare(`SELECT id,owner_id AS ownerId,
    owner_name AS ownerName,status FROM crm_leads WHERE id=? OR shared_customer_id=? ORDER BY owner_name,id`)
    .bind(id, lead.shared_customer_id ?? -1)
    .all();
  return Response.json({ workspaces }, { headers });
});
customerSharing.post("/:id", async (c) => {
  try {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id <= 0)
      throw new SharedCustomerError(400, "Hibás ügyfélazonosító.");
    const input = await c.req.json<Record<string, unknown>>();
    const result = await shareCustomer(c.env.DB, c.get("viewer"), id, String(input.ownerId ?? ""));
    return Response.json(result, { headers });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "A megosztás nem sikerült." },
      { status: error instanceof SharedCustomerError ? error.status : 400, headers },
    );
  }
});
