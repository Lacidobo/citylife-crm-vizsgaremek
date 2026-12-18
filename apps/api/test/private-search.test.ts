import { env } from "cloudflare:workers";
import type { LeadCriteria } from "@crm/domain";
import { beforeEach, describe, expect, it } from "vitest";
import type { Firecrawl, ScrapedPage } from "../src/services/firecrawl";
import {
  createSearch,
  ENOUGH_CONFIRMED_PRIVATE,
  MAX_NEW_DETAILS_PER_CALL,
} from "../src/services/ingatlan-search";
import { resetAll } from "./helpers";

beforeEach(resetAll);

const lead: LeadCriteria = {
  propertyType: "Lakás",
  propertySubtype: "",
  city: "Debrecen",
  district: "",
  location: "",
  minBudget: "",
  maxBudget: "60",
  minArea: "",
  roomCount: "",
  livingRoomRequired: false,
  bedroomCount: "",
  floorPreference: "",
  elevatorRequired: false,
  balconyRequired: false,
  condition: "",
  requiredConditions: "",
};

const card = (id: number, kind: "magan" | "none") =>
  `${kind === "none" ? "" : `![Ingatlan kép](https://ip.ingatlancdn.com/resize/magan/${id}.jpg)`}\nLakás ${id}\n50 M Ft\nDebrecen, Belváros\nAlapterület 60 m²\nSzobák 2\n[Részletek](https://ingatlan.com/${id}/)\n`;

/** Egyetlen listaoldal `confirmed` magán- és `unknown` jelöletlen hirdetéssel; számolja a hívásokat. */
function fakeWeb(confirmed: number, unknown: number, credits = 5000) {
  const ids = [
    ...Array.from({ length: confirmed }, (_, i) => [1000 + i, "magan"] as const),
    ...Array.from({ length: unknown }, (_, i) => [2000 + i, "none"] as const),
  ];
  const list = `${ids.length} találat\n${ids.map(([id, kind]) => card(id, kind)).join("")}`;
  const calls = { list: 0, detail: [] as string[], credits: 0, inFlight: 0, maxInFlight: 0 };
  const page = (markdown: string, url: string): ScrapedPage => ({
    markdown,
    links: [],
    metadata: { statusCode: 200, sourceURL: url },
  });
  const firecrawl = {
    async scrape(url: string) {
      if (url.includes("/lista/")) {
        calls.list++;
        return page(list, url);
      }
      calls.detail.push(url);
      calls.inFlight++;
      calls.maxInFlight = Math.max(calls.maxInFlight, calls.inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      calls.inFlight--;
      return page("Hirdető: magánszemély. Szép lakás.", url);
    },
    async remainingCredits() {
      calls.credits++;
      return credits;
    },
  } as unknown as Firecrawl;
  const fetcher = (async () =>
    Response.json({ expression: "elado+lakas+debrecen" })) as unknown as typeof fetch;
  return { search: createSearch({ db: env.DB, firecrawl, fetcher }), calls };
}

describe("ingatlan.com magánhirdetések: részletes ellenőrzés", () => {
  it("elég biztos magánhirdetésnél a jelöletlen hirdetőket nem tölti le, ellenőrzendőnek jelzi", async () => {
    const { search, calls } = fakeWeb(ENOUGH_CONFIRMED_PRIVATE, 5);
    const result = await search.searchPrivate("private", lead);
    expect(result.status).toBe("completed");
    if (result.status !== "completed") return;
    expect(result.search.results).toHaveLength(ENOUGH_CONFIRMED_PRIVATE);
    expect(result.search.unchecked).toHaveLength(5);
    expect(result.search.unchecked[0]?.reason).toMatch(/kreditvédelem/);
    expect(calls.detail).toHaveLength(0);
  });

  it("kevés találatnál a jelöletleneket párhuzamosan, hívásonként korlátozva tölti le", async () => {
    const unknown = MAX_NEW_DETAILS_PER_CALL + 2;
    const { search, calls } = fakeWeb(3, unknown);
    const first = await search.searchPrivate("private", lead);
    expect(first.status).toBe("running");
    expect(calls.detail).toHaveLength(MAX_NEW_DETAILS_PER_CALL);
    expect(calls.maxInFlight).toBeGreaterThan(1);
    const creditChecksAfterFirst = calls.credits;

    const second = await search.searchPrivate("private", lead);
    expect(second.status).toBe("completed");
    expect(calls.detail).toHaveLength(unknown);
    // Egy kreditellenőrzés a második adag letöltésére, nem letöltésenként.
    expect(calls.credits - creditChecksAfterFirst).toBe(1);
    if (second.status === "completed") expect(second.search.results).toHaveLength(3 + unknown);
  });

  it("ha a kredittartalék nem engedi, a jelöletlenek ellenőrzendőként jelennek meg", async () => {
    const { search, calls } = fakeWeb(3, 4, 203); // 203 - 4 < 200-as tartalék
    const result = await search.searchPrivate("private", lead);
    expect(result.status).toBe("completed");
    if (result.status !== "completed") return;
    expect(calls.detail).toHaveLength(0);
    expect(result.search.results).toHaveLength(3);
    expect(result.search.unchecked).toHaveLength(4);
    expect(result.search.unchecked[0]?.reason).toMatch(/tartalék/);
  });
});

describe("ingatlan.com magánhirdetések: hiányos igény", () => {
  it("típus nélkül a megadott településre lakásra és házra is keres, összefésülve", async () => {
    const filters: Record<string, unknown>[] = [];
    const listFor = (type: string, ids: number[]) =>
      `${ids.length} találat\n${ids
        .map(
          (id) =>
            `![Ingatlan kép](https://ip.ingatlancdn.com/resize/magan/${id}.jpg)\n${type} ${id}\n50 M Ft\nHajdúszoboszló\nAlapterület 80 m²\nSzobák 3\n[Részletek](https://ingatlan.com/${id}/)\n`,
        )
        .join("")}`;
    const firecrawl = {
      async scrape(url: string) {
        const markdown = url.includes("elado+haz")
          ? listFor("Ház", [3001, 3002])
          : listFor("Lakás", [3002, 3003]);
        return { markdown, links: [], metadata: { statusCode: 200, sourceURL: url } };
      },
      async remainingCredits() {
        return 5000;
      },
    } as unknown as Firecrawl;
    const fetcher = (async (url: string) => {
      const encoded = String(url).split("/").pop() ?? "";
      const filter = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")));
      filters.push(filter);
      return Response.json({
        expression: `elado+${filter.propertyType === "house" ? "haz" : "lakas"}+hajduszoboszlo`,
      });
    }) as unknown as typeof fetch;
    const search = createSearch({ db: env.DB, firecrawl, fetcher });
    const result = await search.searchPrivate("private", {
      ...lead,
      propertyType: "",
      city: "Hajdúszoboszló",
      maxBudget: "",
    });
    expect(filters.map((f) => f.propertyType).sort()).toEqual(["flat", "house"]);
    expect(filters.every((f) => JSON.stringify(f.locations).includes("hajduszoboszlo"))).toBe(true);
    expect(result.status).toBe("completed");
    if (result.status !== "completed") return;
    expect(result.search.results.map((l) => l.url).sort()).toEqual([
      "https://ingatlan.com/3001",
      "https://ingatlan.com/3002",
      "https://ingatlan.com/3003",
    ]);
    expect(result.search.warning).toMatch(/Lakás és Ház típusra kerestünk/);
  });
});
