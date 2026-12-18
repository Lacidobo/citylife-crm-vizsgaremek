// /api/business-advertiser-search: üzleti (irodai) hirdetők keresése az ingatlan.com-on. Kísérleti funkció:
// csak a `business_advertiser_search` kapcsolóban megnevezett felhasználóknak érhető el.
import { type BusinessCriteria, isValidMinimumRooms, sanitizeCriteria } from "@crm/domain";
import { Hono } from "hono";
import { createBusinessSearch } from "../services/business-search";
import { featureEnabled } from "../services/features";
import { createFirecrawl } from "../services/firecrawl";
import { createSearch } from "../services/ingatlan-search";
import type { AppEnv, Viewer } from "../types";

export const businessSearch = new Hono<AppEnv>();

export const FEATURE = "business_advertiser_search";
const noStore = { "Cache-Control": "private, no-store" };

/** A futás azonosítója: a felhasználó + a kliens kérés-azonosítója (újrapróbálás ugyanazt a sort használja). */
function runId(requestId: unknown, viewer: Viewer): string {
  const raw = String(requestId ?? "").trim();
  return `${viewer.id}:${/^[a-zA-Z0-9_-]{8,100}$/.test(raw) ? raw : crypto.randomUUID()}`;
}

interface Stats {
  sourceUrl?: string;
  pagesProcessed?: number;
  cardsReviewed?: number;
  businessKept?: number;
  privateExcluded?: number;
  ownListingsExcluded?: number;
  uncertainDetailsChecked?: number;
  cached?: boolean;
  error?: string;
}

async function recordStart(db: D1Database, id: string, viewer: Viewer, criteria: BusinessCriteria) {
  await db
    .prepare(
      `INSERT OR IGNORE INTO crm_business_advertiser_search_runs
    (id, actor_id, actor_name, criteria_json, status, started_at)
    VALUES (?, ?, ?, ?, 'running', ?)`,
    )
    .bind(id, viewer.id, viewer.name, JSON.stringify(criteria), new Date().toISOString())
    .run();
}

async function recordResult(
  db: D1Database,
  id: string,
  status: "running" | "completed" | "failed",
  stats: Stats,
) {
  await db
    .prepare(
      `UPDATE crm_business_advertiser_search_runs SET
    status = ?, source_url = ?, pages_processed = ?, cards_reviewed = ?, business_kept = ?,
    private_excluded = ?, own_listings_excluded = ?, uncertain_details_checked = ?, cached = ?,
    error = ?, completed_at = ? WHERE id = ?`,
    )
    .bind(
      status,
      stats.sourceUrl ?? "",
      stats.pagesProcessed ?? 0,
      stats.cardsReviewed ?? 0,
      stats.businessKept ?? 0,
      stats.privateExcluded ?? 0,
      stats.ownListingsExcluded ?? 0,
      stats.uncertainDetailsChecked ?? 0,
      +!!stats.cached,
      stats.error ?? "",
      status === "running" ? "" : new Date().toISOString(),
      id,
    )
    .run();
}

/** A felület ebből tudja, megjelenítse-e a modult az adott felhasználónak. */
businessSearch.get("/", (c) =>
  Response.json(
    { enabled: featureEnabled(c.env.CRM_FEATURE_FLAGS, FEATURE, c.get("viewer").id) },
    { headers: noStore },
  ),
);

businessSearch.post("/", async (c) => {
  let id = "";
  try {
    const viewer = c.get("viewer");
    if (!featureEnabled(c.env.CRM_FEATURE_FLAGS, FEATURE, viewer.id)) {
      return Response.json(
        { error: "Nincs jogosultságod ehhez a teszt funkcióhoz." },
        { status: 403, headers: noStore },
      );
    }
    const body = (await c.req.json()) as Record<string, unknown>;
    const criteria = sanitizeCriteria(body.criteria);
    if (!isValidMinimumRooms(criteria.roomCount))
      return Response.json({ error: "A minimum szobaszám egész szám legyen." }, { status: 400 });
    if (!criteria.city)
      return Response.json({ error: "A település megadása kötelező." }, { status: 400 });
    id = runId(body.requestId, viewer);
    await recordStart(c.env.DB, id, viewer, criteria);
    const firecrawl = createFirecrawl({ apiKey: c.env.FIRECRAWL_API_KEY ?? "" });
    const search = createSearch({ db: c.env.DB, firecrawl });
    const result = await createBusinessSearch({ db: c.env.DB, firecrawl, search }).run(criteria);

    if (result.status === "running") {
      await recordResult(c.env.DB, id, "running", { pagesProcessed: result.progress.pagesChecked });
      return Response.json(result, { status: 202, headers: noStore });
    }
    if (result.status === "failed") {
      await recordResult(c.env.DB, id, "failed", { error: result.error });
      return Response.json(result, { status: 502, headers: noStore });
    }
    await recordResult(c.env.DB, id, "completed", {
      sourceUrl: result.search.sourceUrl,
      cached: result.search.cached,
      ...result.search.stats,
    });
    return Response.json(result, { headers: noStore });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Az üzleti hirdetői keresés nem sikerült.";
    if (id)
      await recordResult(c.env.DB, id, "failed", { error: message }).catch((e) =>
        console.warn("Business search audit update failed", e),
      );
    console.error("Business advertiser search failed", error);
    return Response.json({ status: "failed", error: message }, { status: 500, headers: noStore });
  }
});
