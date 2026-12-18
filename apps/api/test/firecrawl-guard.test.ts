import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  assertCreditsAvailable,
  PAUSE_MS,
  RESERVE_CREDITS,
  RESTART_CREDITS,
} from "../src/services/firecrawl-guard";
import { resetAll } from "./helpers";

beforeEach(resetAll);

const credits = (remaining: number) => {
  const calls = { n: 0 };
  return {
    calls,
    source: {
      remainingCredits: async () => {
        calls.n += 1;
        return remaining;
      },
    },
  };
};
const T0 = Date.parse("2026-11-02T10:00:00Z");
const MSG = "tartalék";

describe("Firecrawl-szünetvédelem", () => {
  it("elég kreditnél átenged, szünet nélkül", async () => {
    const { source } = credits(5000);
    await expect(assertCreditsAvailable(env.DB, source, 10, MSG, T0)).resolves.toBe(5000);
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_search_cache").first<{
      n: number;
    }>();
    expect(row?.n).toBe(0);
  });

  it("a tartalék alá menő letöltést elutasítja, és szünetet indít", async () => {
    const { source } = credits(RESERVE_CREDITS + 5);
    await expect(assertCreditsAvailable(env.DB, source, 10, MSG, T0)).rejects.toThrow(MSG);
    const row = await env.DB.prepare(
      "SELECT result FROM crm_search_cache WHERE key = 'firecrawl-pause'",
    ).first<{ result: string }>();
    expect(JSON.parse(row?.result ?? "{}").pauseUntil).toBe(T0 + PAUSE_MS);
  });

  it("aktív szünet alatt a Firecrawl-t meg sem kérdezi", async () => {
    await assertCreditsAvailable(env.DB, credits(RESERVE_CREDITS).source, 1, MSG, T0).catch(
      () => undefined,
    );
    const { source, calls } = credits(9999);
    await expect(assertCreditsAvailable(env.DB, source, 1, MSG, T0 + PAUSE_MS - 1)).rejects.toThrow(
      /szünetel/,
    );
    expect(calls.n).toBe(0);
  });

  it("a szünet lejárta után csak 1000 kreditnél indul újra, különben meghosszabbodik", async () => {
    await assertCreditsAvailable(env.DB, credits(RESERVE_CREDITS).source, 1, MSG, T0).catch(
      () => undefined,
    );
    const after = T0 + PAUSE_MS + 1;
    await expect(
      assertCreditsAvailable(env.DB, credits(RESTART_CREDITS - 1).source, 1, MSG, after),
    ).rejects.toThrow(/legalább 1000 kredit/);
    // A szünet meghosszabbodott: közvetlenül utána még mindig áll.
    await expect(
      assertCreditsAvailable(env.DB, credits(9999).source, 1, MSG, after + 1000),
    ).rejects.toThrow(/szünetel/);
    // A meghosszabbított szünet után elég kreditnél újraindul, és a szünet törlődik.
    const restart = after + PAUSE_MS + 1;
    await expect(
      assertCreditsAvailable(env.DB, credits(RESTART_CREDITS).source, 1, MSG, restart),
    ).resolves.toBe(RESTART_CREDITS);
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_search_cache").first<{
      n: number;
    }>();
    expect(row?.n).toBe(0);
  });
});
