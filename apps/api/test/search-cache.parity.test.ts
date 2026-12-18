import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { RetryableError } from "../src/services/firecrawl";
import { cachedRun, reserveBudget } from "../src/services/search-cache";
// @ts-expect-error – a régi, típus nélküli modul másolata
import * as legacy from "./legacy/shared-search-cache.mjs";

const T0 = 1_800_000_000_000;
const DAY = 864e5;

async function reset() {
  await env.DB.prepare("DELETE FROM crm_search_cache").run();
  await env.DB.prepare("DELETE FROM crm_search_budget").run();
}
const rows = async (table: string) =>
  (await env.DB.prepare(`SELECT * FROM ${table}`).all()).results.map((r) => ({
    ...r,
    id: undefined,
    run_id: undefined,
  }));

/** A két implementáció ugyanazt a lépéssort kapja, mindegyik üres táblákon; az eredmények és a DB-állapot azonosak. */
async function bothRuns(run: () => Promise<unknown>) {
  const out: unknown[] = [];
  for (const impl of ["legacy", "next"] as const) {
    await reset();
    out.push(await run.call(impl));
  }
  return out;
}

beforeEach(reset);

describe("havi keret", () => {
  it("a lefoglalás és a határ ugyanúgy működik", async () => {
    const seq = async (impl: "legacy" | "next") => {
      await reset();
      const reserve = impl === "legacy" ? legacy.n : reserveBudget;
      const log: string[] = [];
      for (const [cat, pages, offset] of [
        ["catalog", 300, 0],
        ["detail", 100, 1],
        ["detail", 1, 2],
        ["catalog", 100, 3],
        ["catalog", 1, 4],
        ["catalog", 1, 40 * DAY],
      ] as const) {
        try {
          await reserve(env.DB, cat, pages, T0 + offset);
          log.push("ok");
        } catch (e) {
          log.push((e as Error).message);
        }
      }
      return { log, rows: await rows("crm_search_budget") };
    };
    const a = await seq("legacy");
    const b = await seq("next");
    expect(b).toEqual(a);
    expect(a.log.filter((l) => l === "ok").length).toBeGreaterThan(3);
    expect(a.log.some((l) => l.includes("takarékossági"))).toBe(true);
  });
  it("érvénytelen oldalszám", async () => {
    for (const n of [0, -1, 1.5]) {
      const a = await legacy.n(env.DB, "x", n).catch((e: Error) => e.message);
      const b = await reserveBudget(env.DB, "x", n).catch((e: Error) => e.message);
      expect(b).toBe(a);
    }
  });
});

describe("gyorsítótár állapotgép", () => {
  const options = (state: { starts: number; polls: number; mode: string }) => ({
    start: async () => {
      state.starts++;
      if (state.mode === "start-fail") throw new Error("indítás sikertelen");
      return { token: state.starts };
    },
    poll: async () => {
      state.polls++;
      if (state.mode === "running")
        return { status: "running" as const, pagesChecked: 1, totalPages: 3 };
      if (state.mode === "retryable") throw new RetryableError("átmeneti");
      if (state.mode === "poll-fail") throw new Error("lekérdezés sikertelen");
      return { status: "completed" as const, result: { listings: [1, 2] } };
    },
  });

  async function scenario(impl: "legacy" | "next", steps: { mode: string; at: number }[]) {
    await reset();
    const run = impl === "legacy" ? legacy.r : cachedRun;
    const state = { starts: 0, polls: 0, mode: "completed" };
    const results: unknown[] = [];
    for (const step of steps) {
      state.mode = step.mode;
      results.push(await run(env.DB, "k1", DAY, options(state), T0 + step.at));
    }
    return {
      results,
      state,
      rows: (await rows("crm_search_cache")).map((r) => ({ ...r, updated_at: undefined })),
    };
  }

  const scenarios: Record<string, { mode: string; at: number }[]> = {
    "első futás, kész, majd gyorsítótárból": [
      { mode: "completed", at: 0 },
      { mode: "completed", at: 1000 },
      { mode: "completed", at: DAY - 1 },
    ],
    "futó frissítés több hívásra": [
      { mode: "running", at: 0 },
      { mode: "running", at: 1000 },
      { mode: "completed", at: 2000 },
    ],
    "lejárat után új frissítés": [
      { mode: "completed", at: 0 },
      { mode: "completed", at: DAY + 1 },
      { mode: "completed", at: DAY + 2 },
    ],
    "indítás hibája": [
      { mode: "start-fail", at: 0 },
      { mode: "completed", at: 1000 },
      { mode: "completed", at: DAY + 5 },
    ],
    "lekérdezési hiba": [
      { mode: "poll-fail", at: 0 },
      { mode: "completed", at: 10 },
    ],
    "átmeneti hiba, majd siker": [
      { mode: "retryable", at: 0 },
      { mode: "completed", at: 10 },
    ],
    "korábbi eredmény + új frissítés hibája": [
      { mode: "completed", at: 0 },
      { mode: "poll-fail", at: DAY + 1 },
      { mode: "completed", at: DAY + 2 },
    ],
    "korábbi eredmény + átmeneti hiba": [
      { mode: "completed", at: 0 },
      { mode: "retryable", at: DAY + 1 },
    ],
  };

  it.each(Object.entries(scenarios))("%s", async (_name, steps) => {
    const a = await scenario("legacy", steps);
    const b = await scenario("next", steps);
    expect(b).toEqual(a);
  });

  it("megszakadt 'starting' állapot 5 perc után hibás, előtte várakozik", async () => {
    for (const after of [60_000, 301_000]) {
      const out: unknown[] = [];
      for (const impl of ["legacy", "next"] as const) {
        await reset();
        await env.DB.prepare(
          "INSERT INTO crm_search_cache (key, run_id, status, attempted_at, updated_at) VALUES ('k1','r1','starting',?,?)",
        )
          .bind(T0, T0)
          .run();
        const run = impl === "legacy" ? legacy.r : cachedRun;
        out.push(
          await run(
            env.DB,
            "k1",
            DAY * 7,
            { start: async () => 1, poll: async () => ({ status: "completed", result: 1 }) },
            T0 + after,
          ),
        );
      }
      expect(out[1]).toEqual(out[0]);
    }
  });
});
void bothRuns;
