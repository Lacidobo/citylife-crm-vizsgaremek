// Üzleti hirdetők keresése: a piaci kínálat (irodai hirdetők), a magánhirdetések és a saját iroda
// hirdetéseinek kizárásával. A bizonytalan hirdetőket célzottan, kreditkímélően, a részletes oldalon ellenőrzi.
import {
  advertiserFromDetail,
  advertiserName,
  type BusinessCriteria,
  type BusinessListing,
  buildBusinessFilter,
  businessFilterUrl,
  businessPageInfo,
  dedupeListings,
  describeRooms,
  firstUncertain,
  listingRooms,
  listUrl,
  parseBusinessCards,
  partitionBusiness,
  partitionByRooms,
  stableKey,
  urlKey,
} from "@crm/domain";
import { type Firecrawl, listingKey, orderPages, RetryableError } from "./firecrawl";
import { CITY_LIFE_CACHE_KEY, type Search } from "./ingatlan-search";
import { cachedRun, DAY_MS } from "./search-cache";

const CATALOG_TTL = 360 * 60 * 1000;
const RESERVE_MESSAGE =
  "A kereső megőrzi a 200 kredites tartalékot. Szűkítsd a keresést, vagy használd a már gyorsítótárazott eredményt.";

interface Context {
  firstPage: { markdown: string; links: string[]; metadata?: Record<string, unknown> };
  urls: string[];
  jobId: string;
  checkedAt: string;
  sourceUrl: string;
  totalListings: number;
}

const sha256Hex12 = async (value: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))]
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export function createBusinessSearch(deps: {
  db: D1Database;
  firecrawl: Firecrawl;
  search: Search;
  now?: () => number;
}) {
  const { db, firecrawl, search } = deps;
  const now = deps.now ?? Date.now;

  async function catalog(criteria: BusinessCriteria) {
    const key = `business-advertiser-catalog-v1:${await sha256Hex12(JSON.stringify(buildBusinessFilter(criteria)))}`;
    return cachedRun<
      Context,
      {
        listings: BusinessListing[];
        checkedAt: string;
        sourceUrl: string;
        pagesProcessed: number;
        totalListings: number;
      }
    >(
      db,
      key,
      CATALOG_TTL,
      {
        waitingMessage: "Az ingatlan.com üzleti hirdetéseinek keresése elindult…",
        progressMessage: "Az ingatlan.com találati oldalainak takarékos beolvasása folyamatban…",
        errorMessage: "Az üzleti hirdetői keresés most nem sikerült.",
        start: async () => {
          const expression = await search.resolveFilterExpression(
            businessFilterUrl(criteria),
            RESERVE_MESSAGE,
          );
          const sourceUrl = listUrl(expression);
          await search.reserve("catalog", 1, RESERVE_MESSAGE);
          const first = await firecrawl.scrape(sourceUrl);
          if (!first.markdown.trim() || Number(first.metadata?.statusCode ?? 200) >= 400)
            throw new Error("Az ingatlan.com első találati oldala most nem olvasható.");
          const { total, pages } = businessPageInfo(first, criteria);
          const urls = Array.from({ length: Math.max(0, pages - 1) }, (_, i) =>
            listUrl(expression, i + 2),
          );
          await search.reserve("catalog", urls.length, RESERVE_MESSAGE);
          return {
            firstPage: first,
            urls,
            jobId: urls.length ? await firecrawl.startBatch(urls) : "",
            checkedAt: new Date(now()).toISOString(),
            sourceUrl,
            totalListings: total,
          };
        },
        poll: async (context) => {
          let batch: Awaited<ReturnType<Firecrawl["pollBatch"]>>;
          try {
            batch = context.jobId
              ? await firecrawl.pollBatch(context.jobId)
              : { status: "completed", completed: 0, pages: [] };
          } catch (error) {
            if (error && typeof error === "object" && "terminal" in error) throw error;
            throw new RetryableError(
              "A kapcsolat helyreállása után ugyanazt az üzleti keresést folytatjuk.",
            );
          }
          if (batch.status !== "completed")
            return {
              status: "running",
              pagesChecked: batch.completed + 1,
              totalPages: context.urls.length + 1,
            };
          const pages = [context.firstPage, ...orderPages(context.urls, batch.pages ?? [])];
          return {
            status: "completed",
            result: {
              listings: dedupeListings(
                pages.flatMap((page, index) =>
                  parseBusinessCards(page.markdown, index + 1, criteria),
                ),
              ),
              checkedAt: context.checkedAt,
              sourceUrl: context.sourceUrl,
              pagesProcessed: pages.length,
              totalListings: context.totalListings,
            },
          };
        },
      },
      now(),
    );
  }

  /** A saját iroda ismert hirdetései (korábbi párosítások + a gyorsítótárazott saját kínálat). */
  async function ownKeys(): Promise<Set<string>> {
    const keys = new Set<string>();
    const matches = await db
      .prepare(
        "SELECT url FROM crm_property_matches WHERE source_category = 'city_life' AND url <> ''",
      )
      .all<{ url: string }>();
    for (const row of matches.results ?? []) keys.add(urlKey(row.url));
    const cached = await db
      .prepare(
        "SELECT result FROM crm_search_cache WHERE key IN (?, 'city-life-catalog-v1') AND status = 'completed' ORDER BY completed_at DESC LIMIT 1",
      )
      .bind(CITY_LIFE_CACHE_KEY)
      .first<{ result: string }>();
    if (cached?.result) {
      try {
        const parsed = JSON.parse(cached.result) as { listings?: { url?: string }[] };
        for (const listing of parsed.listings ?? []) if (listing.url) keys.add(urlKey(listing.url));
      } catch {
        // sérült gyorsítótár-bejegyzés: a saját kínálat kizárása nélkül folytatjuk
      }
    }
    return keys;
  }

  /** A bizonytalan hirdetők célzott ellenőrzése a részletes oldalakon (legfeljebb 12 vizsgált, 3 új letöltés/hívás). */
  async function verifyUncertain(listings: BusinessListing[]) {
    const results: BusinessListing[] = [];
    const uncertain: BusinessListing[] = [];
    let privateExcluded = 0;
    let detailsChecked = 0;
    let pending = false;
    const head = firstUncertain(listings);
    const tail = listings.slice(head.length).map((l) => ({
      ...l,
      reason:
        "A listaoldal nem jelölte biztosan a hirdetőt; a Firecrawl-kreditvédelem miatt ez a találat kézi ellenőrzést kér.",
    }));
    const prefetch = await search.prefetchDetails(head.map((listing) => listing.url));
    for (const listing of head) {
      if (await search.needsFreshFetch(listing.url)) {
        if (prefetch.blocked) uncertain.push({ ...listing, reason: prefetch.blocked });
        else pending = true;
        continue;
      }
      const detail = await search.detailPage(listing.url);
      if (detail.status === "running") {
        pending = true;
        continue;
      }
      detailsChecked++;
      if (detail.status !== "completed" || detail.warning) {
        uncertain.push({
          ...listing,
          reason:
            (detail.status === "failed" ? detail.error : detail.warning) ||
            "A hirdető típusa nem ellenőrizhető.",
        });
        continue;
      }
      const kind = advertiserFromDetail(detail.search.markdown);
      if (kind === "private") {
        privateExcluded++;
        continue;
      }
      if (kind === "business") {
        results.push({
          ...listing,
          advertiser: kind,
          advertiserName: listing.advertiserName || advertiserName(detail.search.markdown),
          reason: "A részletes hirdetési oldal üzleti / irodai hirdetőt igazol.",
        });
        continue;
      }
      uncertain.push({
        ...listing,
        reason: "A részletes oldal alapján sem állapítható meg biztosan a hirdető típusa.",
      });
    }
    return {
      results,
      uncertain: [...uncertain, ...tail],
      privateExcluded,
      detailsChecked,
      pending,
    };
  }

  async function run(criteria: BusinessCriteria) {
    const found = await catalog(criteria);
    if (found.status === "running") return { status: "running" as const, progress: found.progress };
    if (found.status === "failed")
      return {
        status: "failed" as const,
        error: found.error || "Az üzleti hirdetői keresés nem sikerült.",
      };
    const own = await ownKeys();
    const split = partitionBusiness(found.search.listings, criteria, own);
    const verified = await verifyUncertain(split.unknown);
    if (verified.pending) {
      return {
        status: "running" as const,
        progress: {
          pagesChecked: found.search.pagesProcessed,
          totalPages: found.search.pagesProcessed,
          message: "A bizonytalan hirdetők célzott, kreditkímélő ellenőrzése folyamatban…",
        },
      };
    }
    const checkedAt = found.search.checkedAt;
    const rooms = partitionByRooms(
      dedupeListings([...split.business, ...verified.results]),
      criteria.roomCount,
    );
    const withRooms = (l: BusinessListing) => ({
      ...l,
      searchedAt: checkedAt,
      reason: [l.reason, describeRooms(listingRooms(l), criteria.roomCount)]
        .filter(Boolean)
        .join(" "),
    });
    const results = rooms.matches.map(withRooms);
    const uncertain = dedupeListings([...verified.uncertain, ...rooms.unknown]).map(withRooms);
    return {
      status: "completed" as const,
      search: {
        sourceUrl: found.search.sourceUrl,
        checkedAt,
        totalListings: found.search.totalListings,
        results,
        uncertain,
        stats: {
          pagesProcessed: found.search.pagesProcessed,
          cardsReviewed: found.search.listings.length,
          businessKept: results.length,
          privateExcluded: split.privateExcluded + verified.privateExcluded,
          ownListingsExcluded: split.ownListingsExcluded,
          uncertainDetailsChecked: verified.detailsChecked,
        },
        cached: !!found.cached,
        warning:
          [
            found.warning,
            uncertain.length ? `${uncertain.length} hirdetésnél kézi ellenőrzés szükséges.` : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined,
      },
    };
  }

  return { run };
}

void DAY_MS;
void listingKey;
void stableKey;
