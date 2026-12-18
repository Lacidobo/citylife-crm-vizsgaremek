import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, post, resetAll } from "./helpers";

beforeEach(resetAll);
afterEach(() => vi.restoreAllMocks());

const flags = JSON.stringify({
  business_advertiser_search: { enabled: true, userIds: ["sales1"] },
});
const envOn = { CRM_FEATURE_FLAGS: flags, FIRECRAWL_API_KEY: "kulcs" };
const run = (
  user: string,
  criteria: Record<string, unknown>,
  e: Record<string, unknown> = envOn,
  requestId = "req-12345678",
) => call("/api/business-advertiser-search", user, { body: { criteria, requestId }, env: e });

const card = (
  id: number,
  kind: "magan" | "office" | "none",
  loc: string,
  price: string,
  area: string,
  rooms: string,
  extra = "",
) =>
  `${kind === "none" ? "" : `![Ingatlan kép](https://ip.ingatlancdn.com/resize/${kind}/${id}.jpg)`}\nSzép lakás ${id}\n${price} M Ft\n${loc}\nAlapterület ${area} m²\nSzobák ${rooms}\n${extra}\n[Részletek](https://ingatlan.com/${id}/)\n`;
const listPage = `4 találat\n${card(1, "office", "Debrecen, Belváros", "60", "75", "3")}${card(2, "magan", "Debrecen, Józsa", "40", "50", "2")}${card(3, "none", "Debrecen", "55", "65", "3")}${card(4, "none", "Debrecen", "58", "70", "3")}`;

/** Firecrawl + ingatlan.com mock: szűrő JSON, listaoldal, részletes oldalak, kredit. */
function mockWeb(details: Record<string, string> = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://ingatlan.com/_filter/expression/"))
      return Response.json({ expression: "debrecen-lakas" });
    if (url.endsWith("/v2/team/credit-usage"))
      return Response.json({ success: true, data: { remainingCredits: 5000 } });
    if (url.endsWith("/v2/scrape")) {
      const target = JSON.parse(String((init as RequestInit).body)).url as string;
      if (target.startsWith("https://ingatlan.com/lista/"))
        return Response.json({
          success: true,
          data: { markdown: listPage, links: [], metadata: { statusCode: 200, sourceURL: target } },
        });
      const id = target.match(/(\d+)$/)?.[1] as string;
      return Response.json({
        success: true,
        data: {
          markdown: details[id] ?? "Semmi érdemi.",
          links: [],
          metadata: { statusCode: 200 },
        },
      });
    }
    return new Response("váratlan", { status: 500 });
  });
}

type Outcome = {
  status: string;
  search?: {
    results: { listingId: string; advertiser: string; reason: string }[];
    uncertain: { listingId: string }[];
    stats: Record<string, number>;
    cached: boolean;
  };
};

describe("/api/business-advertiser-search", () => {
  it("funkciókapcsoló nélkül 403; hibás kritérium 400", async () => {
    expect((await run("sales1", { city: "Debrecen" }, {})).status).toBe(403);
    expect((await run("sales2", { city: "Debrecen" })).status).toBe(403); // nincs a listában
    expect((await run("sales1", { city: "" })).status).toBe(400);
    expect((await run("sales1", { city: "Debrecen", roomCount: "két" })).status).toBe(400);
    expect((await call("/api/business-advertiser-search", null, { body: {} })).status).toBe(401);
  });
  it("GET: a kapcsoló állapota az adott felhasználóra", async () => {
    const enabled = async (user: string, e: Record<string, unknown>) =>
      (
        (await (await call("/api/business-advertiser-search", user, { env: e })).json()) as {
          enabled: boolean;
        }
      ).enabled;
    expect(await enabled("sales1", envOn)).toBe(true);
    expect(await enabled("sales2", envOn)).toBe(false);
    expect(await enabled("sales1", {})).toBe(false);
  });
  it("teljes futás: üzleti találat marad, a magán kiszűrve, a bizonytalanok a részletes oldalon dőlnek el", async () => {
    const fetcher = mockWeb({
      "3": "Hirdető: iroda összes hirdetése — Példa Iroda",
      "4": "Magánszemély hirdetése",
    });
    const res = await run("sales1", { city: "Debrecen" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Outcome;
    expect(body.status).toBe("completed");
    expect(body.search?.results.map((r) => r.listingId).sort()).toEqual(["1", "3"]); // 1: lista szerint üzleti, 3: részleten igazolt
    expect(body.search?.stats).toMatchObject({
      pagesProcessed: 1,
      cardsReviewed: 4,
      businessKept: 2,
      privateExcluded: 2,
      uncertainDetailsChecked: 2,
    });
    expect(body.search?.results.find((r) => r.listingId === "3")?.reason).toContain(
      "üzleti / irodai hirdetőt igazol",
    );
    expect(fetcher).toHaveBeenCalled();
    const logged = await env.DB.prepare(
      "SELECT status, business_kept AS kept, private_excluded AS priv, actor_id AS actor FROM crm_business_advertiser_search_runs",
    ).first<Record<string, unknown>>();
    expect(logged).toEqual({ status: "completed", kept: 2, priv: 2, actor: "sales1" });
  });
  it("másodszor gyorsítótárból jön (új letöltés nélkül), ugyanazon a futás-soron", async () => {
    const fetcher = mockWeb({ "3": "iroda összes hirdetése", "4": "Magánszemély" });
    await run("sales1", { city: "Debrecen" });
    const callsAfterFirst = fetcher.mock.calls.length;
    const again = (await (await run("sales1", { city: "Debrecen" })).json()) as Outcome;
    expect(again.search?.cached).toBe(true);
    expect(fetcher.mock.calls.length - callsAfterFirst).toBeLessThanOrEqual(1); // legfeljebb a szűrő-feloldás hiányzik, kredit-lekérés nincs
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM crm_business_advertiser_search_runs",
        ).first<{ n: number }>()
      )?.n,
    ).toBe(1);
  });
  it("a saját iroda ismert hirdetései kizárva és megszámolva", async () => {
    mockWeb({ "3": "iroda összes hirdetése", "4": "Magánszemély" });
    const lead = (
      (await (await post("sales1", { action: "create_lead", name: "Kiss" })).json()) as {
        leads: { id: number }[];
      }
    ).leads[0]?.id;
    await post("sales1", {
      action: "create_match",
      leadId: lead,
      sourceCategory: "city_life",
      title: "Saját",
      url: "https://ingatlan.com/1",
    });
    const body = (await (await run("sales1", { city: "Debrecen" })).json()) as Outcome;
    expect(body.search?.results.map((r) => r.listingId)).not.toContain("1");
    expect(body.search?.stats.ownListingsExcluded).toBe(1);
  });
  it("hiba esetén a futás sor 'failed', a válasz 500/502", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://ingatlan.com/_filter/"))
        return Response.json({ expression: "x" });
      return new Response("{}", { status: 500 });
    });
    const res = await run("sales1", { city: "Debrecen" });
    expect([500, 502]).toContain(res.status);
    const row = await env.DB.prepare(
      "SELECT status, error FROM crm_business_advertiser_search_runs",
    ).first<{ status: string; error: string }>();
    expect(row?.status).toBe("failed");
    expect(row?.error.length).toBeGreaterThan(0);
  });
});
