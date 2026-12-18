// Ingatlan.com keresés orkesztrációja: a City Life iroda saját kínálata és az ingatlan.com
// magánhirdetései. Minden fizetős letöltés előtt kredit- és havi keret-ellenőrzés; az eredmények
// a közös keresés-gyorsítótárba (crm_search_cache) kerülnek. A régi route-DIfTwVAm.js portja.
import {
  advertiserKind,
  buildFilter,
  CITY_LIFE_CATALOG_URL,
  catalogPages,
  catalogUrl,
  compareRooms,
  describeMatch,
  describeRooms,
  filterCatalog,
  filterUrl,
  type LeadCriteria,
  type Listing,
  listingRooms,
  listUrl,
  missingFromDetail,
  missingRequired,
  ownerFromDetail,
  pageInfo,
  parseCatalogPage,
  parseFilterResponse,
  parsePrivateCards,
  partitionByRooms,
  screenPrivate,
  searchVariants,
} from "@crm/domain";
import {
  type Firecrawl,
  listingKey,
  orderPages,
  RetryableError,
  type ScrapedPage,
} from "./firecrawl";
import { assertCreditsAvailable } from "./firecrawl-guard";
import { cachedRun, DAY_MS, reserveBudget } from "./search-cache";

/** A beolvasó javítása után a korábbi, hibásan értelmezett eredményeket nem használjuk újra. */
export const CITY_LIFE_CACHE_KEY = "city-life-catalog-v2";

const DETAIL_TTL = 7 * DAY_MS;
/** Hívásonként ennyi új részletes oldal töltődik le, párhuzamosan (a kliens addig újra kérdez). */
export const MAX_NEW_DETAILS_PER_CALL = 8;
/**
 * Ha ennyi biztos magánhirdetés már megvan a találati listáról, a bizonytalan hirdetőjűeket nem töltjük
 * le egyenként (kredit és a 31 napos részletes-oldal keret védelme), hanem ellenőrzendőként mutatjuk.
 */
export const ENOUGH_CONFIRMED_PRIVATE = 20;

export interface SearchDeps {
  db: D1Database;
  firecrawl: Firecrawl;
  /** Az iroda-oldalról és a szűrőből a hirdetéseket nem fizetős módon letöltő fetch (szűrő-URL). */
  fetcher?: typeof fetch;
  now?: () => number;
}

interface BatchContext {
  firstPage: ScrapedPage;
  urls: string[];
  jobId: string;
  checkedAt: string;
}
interface PrivateContext extends BatchContext {
  sourceUrl: string;
  totalListings: number;
}

const sha256Hex12 = async (value: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))]
    .slice(0, 12)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

function asRetryable(error: unknown, message: string): never {
  if (error && typeof error === "object" && "terminal" in error) throw error;
  throw new RetryableError(message);
}

export function createSearch(deps: SearchDeps) {
  const { db, firecrawl } = deps;
  const fetcher = deps.fetcher ?? fetch;
  const now = deps.now ?? Date.now;

  /** Fizetős letöltés előtt: a Firecrawl-kredit tartalék (200) és a havi keret ellenőrzése + lefoglalása. */
  async function reserve(
    category: string,
    pages: number,
    reserveMessage = "A kereső megőrzi a 200 kredites tartalékot. A már letöltött kínálat tovább használható.",
  ): Promise<void> {
    if (!pages) return;
    await assertCreditsAvailable(db, firecrawl, pages, reserveMessage, now());
    await reserveBudget(db, category, pages, now());
  }

  /** Részletes hirdetés-oldal (7 napig gyorsítótárazva). `reserved`: a keretet a hívó már lefoglalta. */
  async function detailPage(url: string, reserved = false) {
    const key = `detail:${listingKey(url)}`;
    return cachedRun<ScrapedPage, ScrapedPage>(
      db,
      key,
      DETAIL_TTL,
      {
        start: async () => {
          if (!reserved) await reserve("detail", 1);
          const page = await firecrawl.scrape(url);
          if (!page.markdown.trim() || Number(page.metadata?.statusCode ?? 200) >= 400)
            throw new Error("A részletes hirdetés nem olvasható.");
          return page;
        },
        poll: async (page) => ({ status: "completed", result: page }),
      },
      now(),
    );
  }

  /** A hirdetés felelős kollégája a részletes oldalról; hiba esetén üres. */
  async function ownerOf(url: string): Promise<string> {
    if (!url) return "";
    try {
      const result = await detailPage(url);
      return result.status === "completed" ? ownerFromDetail(result.search.markdown) : "";
    } catch {
      return "";
    }
  }

  /**
   * A még hiányzó részletes oldalak letöltése: legfeljebb `limit` darab, párhuzamosan, egyetlen kredit- és
   * keret-ellenőrzéssel. `pending`: maradt még letöltendő (a következő hívás folytatja); `blocked`: a keret
   * vagy a kredittartalék miatt most nem tölthető le több (ezek ellenőrzendőként jelennek meg).
   */
  async function prefetchDetails(
    urls: string[],
    limit = MAX_NEW_DETAILS_PER_CALL,
  ): Promise<{ pending: boolean; blocked?: string }> {
    const unique = [...new Set(urls)];
    const needed = await Promise.all(unique.map(needsFreshFetch));
    const fresh = unique.filter((_, index) => needed[index]);
    const batch = fresh.slice(0, limit);
    if (!batch.length) return { pending: false };
    try {
      await reserve("detail", batch.length);
    } catch (error) {
      return {
        pending: false,
        blocked: error instanceof Error ? error.message : "A részletes ellenőrzés most nem indul.",
      };
    }
    await Promise.all(batch.map((url) => detailPage(url, true)));
    return { pending: fresh.length > batch.length };
  }

  /** Egy új (még nem gyorsítótárazott vagy lejárt) detail-letöltés szükséges-e. */
  async function needsFreshFetch(url: string): Promise<boolean> {
    const row = await db
      .prepare("SELECT attempted_at FROM crm_search_cache WHERE key = ?")
      .bind(`detail:${listingKey(url)}`)
      .first<{ attempted_at: number }>();
    return !row || now() - row.attempted_at >= 7 * 864e5;
  }

  // --- City Life saját kínálat ---------------------------------------------------------------

  async function cityLifeCatalog() {
    return cachedRun<
      BatchContext,
      { listings: Listing[]; pagesChecked: number; checkedAt: string }
    >(
      db,
      CITY_LIFE_CACHE_KEY,
      DAY_MS,
      {
        start: async () => {
          // A nyers, még friss oldalakat újraértelmezzük, fizetős új letöltés nélkül.
          const previous = await db
            .prepare(
              "SELECT context FROM crm_search_cache WHERE key = 'city-life-catalog-v1' AND status = 'completed' AND attempted_at > ?",
            )
            .bind(now() - DAY_MS)
            .first<{ context: string }>();
          if (previous?.context) {
            try {
              const context = JSON.parse(previous.context) as BatchContext;
              if (
                context.firstPage?.markdown &&
                Array.isArray(context.urls) &&
                typeof context.jobId === "string"
              )
                return context;
            } catch {
              // Sérült korábbi gyorsítótár esetén a szokásos kínálatfrissítés indul.
            }
          }
          const saved = await db
            .prepare(
              "SELECT first_page, urls, job_id, updated_at FROM crm_city_life_searches WHERE status = 'completed' AND updated_at > ? ORDER BY updated_at DESC LIMIT 1",
            )
            .bind(new Date(now() - DAY_MS).toISOString())
            .first<{ first_page: string; urls: string; job_id: string; updated_at: string }>();
          if (saved)
            return {
              firstPage: JSON.parse(saved.first_page),
              urls: JSON.parse(saved.urls),
              jobId: saved.job_id,
              checkedAt: saved.updated_at,
            };
          await reserve("catalog", 1);
          const first = await firecrawl.scrape(CITY_LIFE_CATALOG_URL);
          if (
            !first.markdown.trim() ||
            Number(first.metadata?.statusCode ?? 200) >= 400 ||
            !first.markdown
              .normalize("NFD")
              .replace(/[̀-ͯ]/g, "")
              .toLowerCase()
              .includes("megbizasaink")
          ) {
            throw new Error("A City Life irodaoldal tartalmát most nem sikerült beolvasni.");
          }
          const pages = catalogPages(first.markdown, first.metadata);
          const urls = Array.from({ length: Math.max(0, pages - 1) }, (_, i) => catalogUrl(i + 2));
          await reserve("catalog", urls.length);
          return {
            firstPage: first,
            urls,
            jobId: urls.length ? await firecrawl.startBatch(urls) : "",
            checkedAt: new Date(now()).toISOString(),
          };
        },
        poll: async (context) => {
          let batch: Awaited<ReturnType<Firecrawl["pollBatch"]>>;
          try {
            batch = context.jobId
              ? await firecrawl.pollBatch(context.jobId)
              : { status: "completed", completed: 0, pages: [] };
          } catch (error) {
            return asRetryable(
              error,
              "A kapcsolat helyreállása után ugyanazt a keresést folytatjuk.",
            );
          }
          if (batch.status !== "completed")
            return {
              status: "running",
              pagesChecked: batch.completed + 1,
              totalPages: context.urls.length + 1,
            };
          const pages = [context.firstPage, ...orderPages(context.urls, batch.pages ?? [])];
          const listings = pages.flatMap((page, index) => parseCatalogPage(page, index + 1));
          return {
            status: "completed",
            result: {
              listings: [...new Map(listings.map((l) => [l.url, l])).values()],
              pagesChecked: pages.length,
              checkedAt: context.checkedAt,
            },
          };
        },
      },
      now(),
    );
  }

  /** A kínálat-találatok kötelező feltételeinek ellenőrzése a részletes oldalakon (legfeljebb 3 új letöltés). */
  async function verifyCityLife(listings: Listing[], lead: LeadCriteria) {
    if (!missingRequired("", lead).length)
      return { matches: listings, unchecked: [] as Listing[], pending: false };
    const matches: Listing[] = [];
    const unchecked: Listing[] = [];
    const prefetch = await prefetchDetails(listings.map((listing) => listing.url));
    let pending = false;
    for (const listing of listings) {
      if (await needsFreshFetch(listing.url)) {
        if (prefetch.blocked) unchecked.push({ ...listing, reason: prefetch.blocked });
        else pending = true;
        continue;
      }
      const detail = await detailPage(listing.url);
      if (detail.status === "running") {
        pending = true;
        continue;
      }
      if (detail.status !== "completed" || detail.warning) {
        unchecked.push({
          ...listing,
          reason:
            (detail.status === "failed" ? detail.error : detail.warning) ||
            "A kötelező feltételek még nem ellenőrizhetők.",
        });
        continue;
      }
      const missing = missingRequired(detail.search.markdown, lead);
      if (missing.length)
        unchecked.push({
          ...listing,
          reason: `A leírásból nem igazolható: ${missing.join(", ")}.`,
        });
      else matches.push(listing);
    }
    return { matches, unchecked, pending };
  }

  /** A keresés eredménye a City Life kínálatból az adott igényre. */
  async function cityLifeResults(
    lead: LeadCriteria,
    catalog: { listings: Listing[]; pagesChecked: number; checkedAt: string },
    cachedWarning?: string,
  ) {
    const verified = await verifyCityLife(filterCatalog(catalog.listings, lead), lead);
    if (verified.pending)
      throw Object.assign(new Error("A kötelező feltételek ellenőrzése folyamatban."), {
        detailsPending: true,
      });
    const rooms = partitionByRooms(verified.matches, lead.roomCount);
    // Minden megfelelő hirdetés megjelenik (a régi 10-es plafon elrejtette a többit).
    const results = rooms.matches.map((listing) => ({
      ...listing,
      reason: describeMatch(listing, lead),
    }));
    const unchecked = [
      ...verified.unchecked,
      ...rooms.unknown.map((l) => ({
        ...l,
        reason: describeRooms(listingRooms(l), lead.roomCount),
      })),
    ];
    return {
      source: "city_life" as const,
      sourceUrl: CITY_LIFE_CATALOG_URL,
      pagesChecked: catalog.pagesChecked,
      totalListings: catalog.listings.length,
      resultCount: results.length,
      checkedAt: catalog.checkedAt,
      results,
      unchecked,
      warning:
        [
          rooms.unknown.length && "A hiányzó szobaszámú hirdetések ellenőrzendőként szerepelnek.",
          cachedWarning && `Korábbi mentett kínálatot mutatunk. ${cachedWarning}`,
          missingRequired("", lead).length &&
            "A kötelező feltételeket legfeljebb 7 napos mentett hirdetésleírásokban ellenőrizzük. A nem igazolható találatok külön, ellenőrzendőként szerepelnek.",
        ]
          .filter(Boolean)
          .join(" ") || undefined,
    };
  }

  // --- Magánhirdetések (ingatlan.com) --------------------------------------------------------

  /** Az ingatlan.com szűrő-URL feloldása listakifejezéssé: előbb ingyenesen, szükség esetén Firecrawl-lal. */
  async function resolveFilterExpression(url: string, reserveMessage?: string): Promise<string> {
    try {
      const response = await fetcher(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) return parseFilterResponse(await response.text());
    } catch {
      // Közvetlen elérés nem sikerült: fizetős (Firecrawl) feloldás következik.
    }
    await reserve("catalog", 1, reserveMessage);
    return parseFilterResponse(await firecrawl.scrapeRawHtml(url, DAY_MS));
  }

  const filterExpression = (lead: LeadCriteria) => resolveFilterExpression(filterUrl(lead));

  async function privateCatalog(lead: LeadCriteria) {
    const key = `ingatlan-private-catalog-v3:${await sha256Hex12(JSON.stringify(buildFilter(lead)))}`;
    return cachedRun<
      PrivateContext,
      {
        listings: Listing[];
        checkedAt: string;
        sourceUrl: string;
        pagesChecked: number;
        totalListings: number;
      }
    >(
      db,
      key,
      DAY_MS,
      {
        waitingMessage: "Az ingatlan.com magánhirdetéseinek keresése folyamatban…",
        progressMessage: "Az ingatlan.com összes találati oldalának beolvasása folyamatban…",
        errorMessage: "Az ingatlan.com magánhirdetési keresése most nem sikerült.",
        start: async () => {
          const expression = await filterExpression(lead);
          const sourceUrl = listUrl(expression);
          await reserve("catalog", 1);
          const first = await firecrawl.scrape(sourceUrl);
          if (!first.markdown.trim() || Number(first.metadata?.statusCode ?? 200) >= 400)
            throw new Error("Az ingatlan.com első találati oldala most nem olvasható.");
          const { total, pages } = pageInfo(first, lead);
          const urls = Array.from({ length: Math.max(0, pages - 1) }, (_, i) =>
            listUrl(expression, i + 2),
          );
          await reserve("catalog", urls.length);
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
            return asRetryable(
              error,
              "A kapcsolat helyreállása után ugyanazt az ingatlan.com-keresést folytatjuk.",
            );
          }
          if (batch.status !== "completed")
            return {
              status: "running",
              pagesChecked: batch.completed + 1,
              totalPages: context.urls.length + 1,
            };
          const pages = [context.firstPage, ...orderPages(context.urls, batch.pages ?? [])];
          const listings = pages.flatMap((page, index) =>
            parsePrivateCards(page.markdown, index + 1, lead),
          );
          return {
            status: "completed",
            result: {
              listings: [...new Map(listings.map((l) => [listingKey(l.url), l])).values()],
              checkedAt: context.checkedAt,
              sourceUrl: context.sourceUrl,
              pagesChecked: pages.length,
              totalListings: context.totalListings,
            },
          };
        },
      },
      now(),
    );
  }

  /** A jelölt-hirdetések hirdető- és feltétel-ellenőrzése a részletes oldalon (legfeljebb 3 új letöltés). */
  async function verifyPrivate(candidates: Listing[], lead: LeadCriteria) {
    const unresolvedNeeded = missingFromDetail("", lead);
    const matches: Listing[] = [];
    const unchecked: Listing[] = [];
    const needsDetail = (listing: Listing) =>
      listing.advertiser === "unknown" || unresolvedNeeded.length > 0;
    // Ha a kártyák alapján már bőven van biztos magánhirdetés, a bizonytalan hirdetőjűeket nem töltjük le.
    const skipUnknown =
      !unresolvedNeeded.length &&
      candidates.filter((listing) => !needsDetail(listing)).length >= ENOUGH_CONFIRMED_PRIVATE;
    const toVerify = candidates.filter((listing) => needsDetail(listing) && !skipUnknown);
    const prefetch = await prefetchDetails(toVerify.map((listing) => listing.url));
    let pending = false;
    for (const listing of candidates) {
      if (needsDetail(listing) && skipUnknown) {
        unchecked.push({
          ...listing,
          reason:
            "A találati listán nem látszik, hogy magánszemély vagy iroda hirdeti. Elég biztos magánhirdetés van, ezért kreditvédelem miatt nem töltöttük le; nyisd meg a hirdetést.",
        });
        continue;
      }
      if (!needsDetail(listing)) {
        matches.push({
          ...listing,
          reason:
            "Az ingatlan.com minden találati oldalán végzett szűrés alapján megfelelő, tulajdonos által feladott hirdetés.",
        });
        continue;
      }
      if (await needsFreshFetch(listing.url)) {
        if (prefetch.blocked) unchecked.push({ ...listing, reason: prefetch.blocked });
        else pending = true;
        continue;
      }
      const detail = await detailPage(listing.url);
      if (detail.status === "running") {
        pending = true;
        continue;
      }
      if (detail.status !== "completed" || detail.warning) {
        unchecked.push({
          ...listing,
          reason:
            (detail.status === "failed" ? detail.error : detail.warning) ||
            "A hirdető és a kötelező feltételek még nem ellenőrizhetők.",
        });
        continue;
      }
      const kind =
        listing.advertiser === "private" ? "private" : advertiserKind(detail.search.markdown);
      if (kind === "office") continue;
      if (kind !== "private") {
        unchecked.push({
          ...listing,
          reason: "A hirdetőről nem állapítható meg biztosan, hogy tulajdonos-e.",
        });
        continue;
      }
      const missing = missingFromDetail(detail.search.markdown, lead);
      if (missing.length)
        unchecked.push({
          ...listing,
          reason: `A részletes hirdetésből nem igazolható: ${missing.join(", ")}.`,
        });
      else
        matches.push({
          ...listing,
          advertiser: kind,
          reason:
            "Az ingatlan.com szűrője, a magánhirdető-jelölés és a részletes leírás alapján megfelelő.",
        });
    }
    return { matches, unchecked, pending };
  }

  /** Egy típusra szűkített ingatlan.com-keresés (a típus itt mindig ismert). */
  async function searchPrivateOne(lead: LeadCriteria) {
    const catalog = await privateCatalog(lead);
    if (catalog.status !== "completed") return catalog;
    const screened = screenPrivate(catalog.search.listings, lead);
    const verified = await verifyPrivate(screened.candidates, lead);
    if (verified.pending) {
      return {
        status: "running" as const,
        progress: {
          pagesChecked: catalog.search.pagesChecked,
          totalPages: catalog.search.pagesChecked,
          message: "A magánhirdető és a kötelező feltételek ellenőrzése folyamatban…",
        },
      };
    }
    const unchecked = [...screened.unchecked, ...verified.unchecked];
    return {
      status: "completed" as const,
      cached: catalog.cached,
      search: {
        source: "private" as const,
        sourceUrl: catalog.search.sourceUrl,
        pagesChecked: catalog.search.pagesChecked,
        totalListings: catalog.search.totalListings,
        resultCount: verified.matches.length,
        checkedAt: catalog.search.checkedAt,
        results: verified.matches,
        unchecked,
        warning: [
          `${screened.officeCount} ingatlanközvetítői hirdetést kiszűrtünk.`,
          unchecked.length
            ? "A hiányos adatokkal rendelkező hirdetések külön, ellenőrzendőként szerepelnek."
            : "",
          catalog.warning,
        ]
          .filter(Boolean)
          .join(" "),
      },
    };
  }

  /**
   * Az ingatlan.com magánhirdetései az igényre. Hiányos igénynél (nincs típus) a megadott adatokkal
   * – pl. csak település és ár – a lakóingatlan-típusokra külön keresünk, és a találatokat összefésüljük,
   * így a hiányzó mező nem okoz üres vagy hibás keresést.
   */
  async function searchPrivate(source: string, lead: LeadCriteria) {
    if (source !== "private")
      throw new Error("Csak az ingatlan.com magánhirdetési keresése aktív.");
    const variants = searchVariants(lead);
    if (variants.length === 1) return searchPrivateOne(lead);
    const runs = await Promise.all(variants.map((variant) => searchPrivateOne(variant)));
    const running = runs.filter((run) => run.status === "running");
    if (running.length) {
      return {
        status: "running" as const,
        progress: {
          pagesChecked: running.reduce((sum, run) => sum + run.progress.pagesChecked, 0),
          totalPages: running.reduce((sum, run) => sum + run.progress.totalPages, 0),
          message: running[0]?.progress.message ?? "",
        },
      };
    }
    const done = runs.flatMap((run) => (run.status === "completed" ? [run] : []));
    const failed = runs.flatMap((run) => (run.status === "failed" ? [run] : []));
    const first = done[0];
    if (!first) return failed[0] ?? { status: "failed" as const, error: "A keresés nem sikerült." };
    const results = [
      ...new Map(
        done.flatMap((run) => run.search.results).map((l) => [listingKey(l.url), l]),
      ).values(),
    ];
    const seen = new Set(results.map((l) => listingKey(l.url)));
    const unchecked = [
      ...new Map(
        done
          .flatMap((run) => run.search.unchecked)
          .filter((l) => !seen.has(listingKey(l.url)))
          .map((l) => [listingKey(l.url), l]),
      ).values(),
    ];
    const types = variants.map((variant) => variant.propertyType);
    return {
      status: "completed" as const,
      cached: done.every((run) => run.cached),
      search: {
        ...first.search,
        pagesChecked: done.reduce((sum, run) => sum + run.search.pagesChecked, 0),
        totalListings: done.reduce((sum, run) => sum + run.search.totalListings, 0),
        resultCount: results.length,
        results,
        unchecked,
        warning: [
          `Ingatlantípus nincs megadva: a megadott adatok alapján ${types.join(" és ")} típusra kerestünk.`,
          ...done.map((run) => run.search.warning),
          ...failed.map((run) => run.error),
        ]
          .filter(Boolean)
          .join(" "),
      },
    };
  }

  return {
    reserve,
    ownerOf,
    detailPage,
    needsFreshFetch,
    prefetchDetails,
    resolveFilterExpression,
    cityLifeCatalog,
    cityLifeResults,
    privateCatalog,
    searchPrivate,
  };
}

export type Search = ReturnType<typeof createSearch>;
void compareRooms;
