import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Firecrawl, ScrapedPage } from "../src/services/firecrawl";
import { CITY_LIFE_CACHE_KEY, createSearch } from "../src/services/ingatlan-search";
import { DAY_MS } from "../src/services/search-cache";
import { resetAll } from "./helpers";

beforeEach(resetAll);

const firstPage: ScrapedPage = {
  markdown:
    "Megbízásaink\n![](https://ip.ingatlancdn.com/resize/office/1.jpg)\n- Tegyen árajánlatot\n54,9 M Ftpanel lakás\nDebrecen\nAlapterület55 m²\nSzobák\n2\n1 / 2",
  links: ["https://ingatlan.com/1001"],
};
const secondPage: ScrapedPage = {
  markdown:
    "Megbízásaink\n![](https://ip.ingatlancdn.com/resize/office/2.jpg)\n- Új építésű\n89 M Ftcsaládi ház\nDebrecen\nAlapterület120 m²\nSzobák\n4\n2 / 2",
  links: ["https://ingatlan.com/1002"],
};
const pageUrl = "https://iroda.ingatlan.com/citylifedebrecen/ingatlanaink/elado?page=2";

async function seedOldCatalog(now: number, age = 1000) {
  await env.DB.prepare(
    "INSERT INTO crm_search_cache (key,run_id,status,context,result,attempted_at,updated_at,completed_at) VALUES (?,?,?,?,?,?,?,?)",
  )
    .bind(
      "city-life-catalog-v1",
      "old-run",
      "completed",
      JSON.stringify({
        firstPage,
        urls: [pageUrl],
        jobId: "saved-batch",
        checkedAt: new Date(now - age).toISOString(),
      }),
      JSON.stringify({
        listings: [{ title: "- Tegyen árajánlatot", price: "", propertyType: "Egyéb" }],
      }),
      now - age,
      now - age,
      now - age,
    )
    .run();
}

describe("City Life kínálat: beolvasó-verzióváltás", () => {
  it("a régi hibás eredményt a nyers oldalakból javítja, új letöltés nélkül", async () => {
    const now = Date.now();
    await seedOldCatalog(now);
    const scrape = vi.fn();
    const startBatch = vi.fn();
    const remainingCredits = vi.fn();
    const pollBatch = vi.fn(async () => ({
      status: "completed" as const,
      completed: 1,
      pages: [{ ...secondPage, metadata: { sourceURL: pageUrl } }],
    }));
    const firecrawl = { scrape, startBatch, pollBatch, remainingCredits } as unknown as Firecrawl;
    const search = createSearch({ db: env.DB, firecrawl, now: () => now });
    const result = await search.cityLifeCatalog();
    expect(result.status).toBe("completed");
    if (result.status !== "completed") return;
    expect(result.cached).toBe(false);
    expect(result.search.pagesChecked).toBe(2);
    expect(result.search.listings).toEqual([
      expect.objectContaining({
        url: "https://ingatlan.com/1001",
        priceMillions: 54.9,
        propertyType: "Lakás",
      }),
      expect.objectContaining({
        url: "https://ingatlan.com/1002",
        priceMillions: 89,
        propertyType: "Ház",
      }),
    ]);
    expect(scrape).not.toHaveBeenCalled();
    expect(startBatch).not.toHaveBeenCalled();
    expect(remainingCredits).not.toHaveBeenCalled();
    expect(pollBatch).toHaveBeenCalledWith("saved-batch");
    const again = await search.cityLifeCatalog();
    expect(again.status === "completed" && again.cached).toBe(true);
    expect(pollBatch).toHaveBeenCalledTimes(1);
    const row = await env.DB.prepare("SELECT status FROM crm_search_cache WHERE key=?")
      .bind(CITY_LIFE_CACHE_KEY)
      .first();
    expect(row).toMatchObject({ status: "completed" });
  });

  it("a lejárt nyers katalógust nem használja újra", async () => {
    const now = Date.now();
    await seedOldCatalog(now, DAY_MS + 1);
    const scrape = vi.fn(async () => ({
      ...firstPage,
      markdown: firstPage.markdown.replace("1 / 2", "1 / 1"),
    }));
    const pollBatch = vi.fn();
    const firecrawl = {
      scrape,
      pollBatch,
      remainingCredits: async () => 5000,
    } as unknown as Firecrawl;
    const result = await createSearch({ db: env.DB, firecrawl, now: () => now }).cityLifeCatalog();
    expect(result.status).toBe("completed");
    expect(scrape).toHaveBeenCalledTimes(1);
    expect(pollBatch).not.toHaveBeenCalled();
  });
});
