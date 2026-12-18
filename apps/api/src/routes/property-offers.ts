// Ingatlanajánló e-mail az ügyfélnek: a levél előkészítése (GET) és kiküldése (POST).
// A feladó és a címzett sosem a kérésből jön: az aktív felhasználó céges címe és az ügyfélkarton e-mailje.
import { createDb, tables } from "@crm/db";
import {
  DomainError,
  greetingName,
  ingatlanLink,
  offerTemplate,
  senderFor,
  signaturePhone,
  validateOffer,
} from "@crm/domain";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { canSeeLead, getLead } from "../services/leads";
import { mailReady, OfferError, sendOffer } from "../services/offer-mail";
import type { AppEnv } from "../types";

const MAX_BODY_CHARS = 20_000;
const noStore = { "Cache-Control": "private, no-store" };

export const propertyOffers = new Hono<AppEnv>();

/** Az ügyfél és a párosításai, csak ha a néző láthatja az ügyfelet. */
async function visibleLead(
  c: { env: AppEnv["Bindings"]; get: (key: "viewer") => AppEnv["Variables"]["viewer"] },
  leadId: number,
) {
  const db = createDb(c.env.DB);
  const lead = await getLead(db, leadId);
  if (!lead || !canSeeLead(c.get("viewer"), lead.ownerId, lead.sharedCustomerId)) return undefined;
  const matches = await db
    .select({
      id: tables.crmPropertyMatches.id,
      leadId: tables.crmPropertyMatches.leadId,
      title: tables.crmPropertyMatches.title,
      price: tables.crmPropertyMatches.price,
      url: tables.crmPropertyMatches.url,
    })
    .from(tables.crmPropertyMatches)
    .where(eq(tables.crmPropertyMatches.leadId, leadId));
  return { lead, matches };
}

const failure = (error: unknown) => {
  if (error instanceof DomainError)
    return Response.json(
      { error: error.message, retrySafe: error instanceof OfferError && error.retrySafe },
      { status: error.status, headers: noStore },
    );
  console.error("property_offer_failed", error instanceof Error ? error.name : "Error");
  return Response.json(
    { error: "Az e-mail-funkció átmenetileg nem elérhető.", retrySafe: false },
    { status: 503, headers: noStore },
  );
};

propertyOffers.get("/", async (c) => {
  try {
    const leadId = Number(new URL(c.req.url).searchParams.get("leadId"));
    if (!Number.isSafeInteger(leadId) || leadId <= 0)
      throw new DomainError(400, "Érvénytelen ügyfélazonosító.");
    const found = await visibleLead(c, leadId);
    if (!found)
      throw new DomainError(404, "Az ügyfél nem található vagy nincs hozzá hozzáférésed.");
    const viewer = c.get("viewer");
    const matches = found.matches.map((match) => ({
      id: match.id,
      title: match.title,
      price: match.price,
      url: ingatlanLink(match.url),
      eligible: Boolean(ingatlanLink(match.url)),
    }));
    return Response.json(
      {
        lead: {
          id: found.lead.id,
          name: greetingName(found.lead.name),
          email: found.lead.email,
          addressMode: found.lead.addressMode,
        },
        viewer: { name: viewer.name, phone: signaturePhone(viewer.officialPhone) },
        matches,
        sender: senderFor(viewer, c.env.CRM_MAIL_SENDER_MAP),
        configured: mailReady(c.env),
        template: offerTemplate(found.lead.name, [], viewer, found.lead.addressMode),
      },
      { headers: noStore },
    );
  } catch (error) {
    return failure(error);
  }
});

propertyOffers.post("/", async (c) => {
  try {
    const text = await c.req.text();
    if (text.length > MAX_BODY_CHARS) throw new DomainError(413, "Túl hosszú levél.");
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new DomainError(400, "Hibás kérés.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      throw new DomainError(400, "Hibás kérés.");
    const input = payload as Record<string, unknown>;
    const leadId = Number(input.leadId);
    const found = Number.isSafeInteger(leadId) ? await visibleLead(c, leadId) : undefined;
    const offer = validateOffer(
      {
        lead: found?.lead,
        matches: found?.matches ?? [],
        viewer: c.get("viewer"),
        senderMapJson: c.env.CRM_MAIL_SENDER_MAP,
      },
      input,
    );
    return Response.json(await sendOffer(c.env, offer), { headers: noStore });
  } catch (error) {
    return failure(error);
  }
});
