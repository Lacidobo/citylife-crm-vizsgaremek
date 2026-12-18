// Firecrawl kliens: oldal-letöltés (markdown/links vagy rawHtml), batch scrape és az ahhoz tartozó
// lapozott eredménylekérés. Minden hívás a megadott `fetch`-en megy (tesztelhető), és csak a
// api.firecrawl.dev /v2/ útvonalait éri el.

export class TerminalError extends Error {
  readonly terminal = true;
}
export class RetryableError extends Error {
  readonly retryable = true;
}

export interface ScrapedPage {
  markdown: string;
  links: string[];
  metadata?: Record<string, unknown>;
}

export interface FirecrawlConfig {
  apiKey: string;
  fetcher?: typeof fetch;
}

const BASE = "https://api.firecrawl.dev";

export function firecrawlHeaders(apiKey: string): Headers {
  const headers = new Headers({ "Content-Type": "application/json", Accept: "application/json" });
  if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);
  return headers;
}

/** Egy hibás HTTP-válaszból a felhasználónak szóló hiba (kulcs nélkül külön üzenet). */
function scrapeError(response: Response, body: unknown, hasKey: boolean): Error {
  if (!hasKey && [401, 402, 403, 429].includes(response.status)) {
    return new Error(
      "A háttérkereső kapcsolata elérte a kulcs nélküli korlátot. A CRM-hez egy Firecrawl API-kulcsot kell beállítani.",
    );
  }
  const detail =
    body && typeof body === "object" && "error" in body
      ? String((body as { error: unknown }).error)
      : "";
  return new Error(detail || `A háttérkereső nem válaszolt (${response.status}).`);
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toPage(value: unknown): ScrapedPage {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    markdown: String(v.markdown ?? ""),
    links: Array.isArray(v.links) ? v.links.map(String) : [],
    metadata:
      v.metadata && typeof v.metadata === "object"
        ? (v.metadata as Record<string, unknown>)
        : undefined,
  };
}

export function createFirecrawl(config: FirecrawlConfig) {
  const fetcher = config.fetcher ?? fetch;
  const apiKey = config.apiKey.trim();
  const headers = () => firecrawlHeaders(apiKey);

  /** Egy oldal markdown + linkek formában (5 perces Firecrawl-cache). */
  async function scrape(url: string): Promise<ScrapedPage> {
    const response = await fetcher(`${BASE}/v2/scrape`, {
      method: "POST",
      headers: headers(),
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        url,
        formats: ["markdown", "links"],
        onlyMainContent: true,
        maxAge: 300_000,
        proxy: "auto",
      }),
    });
    const body = await readJson(response);
    if (!response.ok) throw scrapeError(response, body, !!apiKey);
    const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    return toPage(root.data && typeof root.data === "object" ? root.data : root);
  }

  /** Nyers HTML (a szűrő-URL feloldásához), `maxAge` ideig gyorsítótárazva. */
  async function scrapeRawHtml(url: string, maxAgeMs: number): Promise<string> {
    const response = await fetcher(`${BASE}/v2/scrape`, {
      method: "POST",
      headers: headers(),
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        url,
        formats: ["rawHtml"],
        onlyMainContent: false,
        maxAge: maxAgeMs,
        proxy: "auto",
      }),
    });
    const body = await readJson(response);
    const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    if (!response.ok || root.success === false) throw scrapeError(response, body, !!apiKey);
    const data =
      root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
    return String(data.rawHtml ?? data.html ?? data.markdown ?? "");
  }

  async function request(url: string, payload?: unknown): Promise<Record<string, unknown>> {
    const response = await fetcher(url, {
      method: payload ? "POST" : "GET",
      headers: headers(),
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      signal: AbortSignal.timeout(60_000),
    });
    const body = ((await response.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    if (!response.ok || body.success === false) {
      if (response.status === 402)
        throw new TerminalError(
          "A Firecrawl keresési kerete elfogyott. Új kereséshez ellenőrizd a keretet.",
        );
      if (response.status === 401 || response.status === 403)
        throw new TerminalError("A Firecrawl-kapcsolat hitelesítése nem sikerült.");
      if (response.status === 404 || response.status === 410)
        throw new TerminalError("A korábbi keresés lejárt. Indíts friss keresést.");
      if (response.status === 429)
        throw new Error("A háttérkereső átmenetileg túlterhelt. A folyamat később folytatható.");
      throw new Error(`A háttérkereső nem válaszolt megfelelően (${response.status}).`);
    }
    return body;
  }

  /** Batch scrape indítása; a keresésazonosítóval lehet lekérdezni. */
  async function startBatch(urls: string[]): Promise<string> {
    const body = await request(`${BASE}/v2/batch/scrape`, {
      urls,
      formats: ["markdown", "links"],
      onlyMainContent: true,
      maxAge: 300_000,
      proxy: "auto",
    });
    if (typeof body.id !== "string" || !body.id)
      throw new Error("A háttérkereső nem adott keresésazonosítót.");
    return body.id;
  }

  /** Batch állapot; kész állapotban az összes eredménylapot összegyűjti (csak a saját végpontján lapoz). */
  async function pollBatch(
    id: string,
  ): Promise<{ status: "scraping" | "completed"; completed: number; pages?: ScrapedPage[] }> {
    const first = `${BASE}/v2/batch/scrape/${encodeURIComponent(id)}`;
    const body = await request(first);
    const completed = Number(body.completed) || 0;
    if (body.status === "failed" || body.status === "cancelled") {
      throw new TerminalError(
        "A háttérkereső leállította a beolvasást. Nem jelenítünk meg hiányos találati listát.",
      );
    }
    if (body.status !== "completed") return { status: "scraping", completed };
    const pages = (Array.isArray(body.data) ? body.data : []).map(toPage);
    let next = body.next;
    const seen = new Set<string>([first]);
    while (typeof next === "string" && next) {
      const url = new URL(next);
      if (
        url.origin !== BASE ||
        url.pathname !== new URL(first).pathname ||
        seen.has(url.href) ||
        seen.size > 200
      ) {
        throw new TerminalError("A háttérkereső érvénytelen eredménylapot adott vissza.");
      }
      seen.add(url.href);
      const page = await request(url.href);
      if (Array.isArray(page.data)) pages.push(...page.data.map(toPage));
      next = page.next;
    }
    return { status: "completed", completed, pages };
  }

  /** Hátralévő kredit; ha nem olvasható, a hívás hibával megáll (fizetős letöltés nem indul). */
  async function remainingCredits(): Promise<number> {
    const response = await fetcher(`${BASE}/v2/team/credit-usage`, {
      headers: headers(),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      data?: { remainingCredits?: number; remaining_credits?: number };
    };
    const remaining = body.data?.remainingCredits ?? body.data?.remaining_credits;
    if (
      !response.ok ||
      body.success === false ||
      typeof remaining !== "number" ||
      !Number.isFinite(remaining)
    ) {
      const reason =
        response.status === 401
          ? "A Firecrawl API-kulcs hiányzik vagy érvénytelen. Ellenőrizd a Workerben beállított kulcsot."
          : response.status === 403
            ? "A Firecrawl API-kulcs nem jogosult a keresési keret ellenőrzésére."
            : response.status === 429
              ? "A Firecrawl túl sok kérést kapott. Próbáld újra később."
              : `A Firecrawl keretellenőrzése sikertelen (HTTP ${response.status}${response.ok ? ", hiányzó kreditegyenleg" : ""}).`;
      throw new Error(`${reason} Új fizetős letöltés nem indul.`);
    }
    return remaining;
  }

  return { scrape, scrapeRawHtml, startBatch, pollBatch, remainingCredits };
}

export type Firecrawl = ReturnType<typeof createFirecrawl>;

/** A batch eredménylapjait a kért URL-ek sorrendjébe rendezi; hiányzó oldalnál hibát dob. */
export function orderPages(urls: string[], pages: ScrapedPage[]): ScrapedPage[] {
  const byKey = new Map<string, ScrapedPage>();
  for (const page of pages) {
    if (!page.markdown.trim() || Number(page.metadata?.statusCode ?? 200) >= 400) continue;
    const key = pageKey(String(page.metadata?.sourceURL ?? page.metadata?.url ?? ""));
    if (key) byKey.set(key, page);
  }
  const missing = urls.filter((u) => !byKey.has(pageKey(u)));
  if (missing.length) {
    throw new Error(
      `A beolvasás befejeződött, de ${urls.length} további oldalból ${missing.length} nem érkezett meg. Nem mutatunk hiányos listát.`,
    );
  }
  return urls.map((u) => byKey.get(pageKey(u)) as ScrapedPage);
}

/** Oldal-azonosító: host + útvonal + lapszám. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}${u.pathname.replace(/\/$/, "")}?page=${Number(u.searchParams.get("page") || 1)}`;
  } catch {
    return "";
  }
}

/** Hirdetés-azonosító, amellyel az ugyanarra az ingatlanra mutató URL-ek összevonhatók. */
export function listingKey(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const id = host === "ingatlan.com" ? u.pathname.match(/\/(\d+)\/?$/)?.[1] : undefined;
    return id ? `ingatlan.com/${id}` : `${host}${u.pathname.replace(/\/$/, "")}${u.search}`;
  } catch {
    return url.trim();
  }
}
