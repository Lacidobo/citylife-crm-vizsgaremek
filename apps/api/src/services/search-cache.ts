// Közös keresés-gyorsítótár (crm_search_cache) és havi letöltési keret (crm_search_budget) D1-ben.
// A régi shared-search-cache.js portja; a SQL szó szerint megegyezik (paritás-teszt: test/search-cache.parity.test.ts).
import { RetryableError } from "./firecrawl";

export const DAY_MS = 864e5;
const BUDGET_WINDOW_DAYS = 31;
const BUDGET_TOTAL_PAGES = 500;
const BUDGET_DETAIL_PAGES = 100;

/** Letöltési keret lefoglalása; ha a 31 napos keret betelne, hibát dob. */
export async function reserveBudget(
  db: D1Database,
  category: string,
  pages: number,
  now: number = Date.now(),
): Promise<void> {
  if (!Number.isInteger(pages) || pages < 1) throw new Error("Érvénytelen oldalszám.");
  const since = now - BUDGET_WINDOW_DAYS * DAY_MS;
  const row = await db
    .prepare(
      `INSERT INTO crm_search_budget (id, category, pages, created_at)
    SELECT ?, ?, ?, ? WHERE
    COALESCE((SELECT SUM(pages) FROM crm_search_budget WHERE created_at > ?), 0) + ? <= ?
    AND (? != 'detail' OR COALESCE((SELECT SUM(pages) FROM crm_search_budget WHERE created_at > ? AND category = 'detail'), 0) + ? <= ?)
    RETURNING id`,
    )
    .bind(
      crypto.randomUUID(),
      category,
      pages,
      now,
      since,
      pages,
      BUDGET_TOTAL_PAGES,
      category,
      since,
      pages,
      BUDGET_DETAIL_PAGES,
    )
    .first();
  if (!row) {
    throw new Error(
      "A 31 napos takarékossági korlátot elértük. Új letöltés most nem indul; a mentett kínálat tovább használható.",
    );
  }
}

export type RunResult<T> =
  | { status: "completed"; search: T; cached: boolean; warning?: string }
  | { status: "running"; progress: { pagesChecked: number; totalPages: number; message: string } }
  | { status: "failed"; error: string };

export interface RunOptions<C, T> {
  waitingMessage?: string;
  progressMessage?: string;
  errorMessage?: string;
  /** Egyszer fut a frissítés indításakor; az eredményét a gyorsítótár tárolja. */
  start: () => Promise<C>;
  /** Az indított frissítés állapota; "running" vagy kész eredmény. */
  poll: (
    context: C,
  ) => Promise<
    | { status: "running"; pagesChecked: number; totalPages: number }
    | { status: "completed"; result: T }
  >;
}

interface CacheRow {
  key: string;
  run_id: string;
  status: string;
  context: string;
  result: string;
  error: string;
  attempted_at: number;
  updated_at: number;
  completed_at: number;
}

/**
 * Egy kulcshoz tartozó, ttl-ig friss eredmény; ha lejárt, pontosan egy hívó indítja a frissítést
 * (feltételes UPSERT), a többiek a futó állapotot kapják. Hiba esetén a korábbi eredmény figyelmeztetéssel.
 */
export async function cachedRun<C, T>(
  db: D1Database,
  key: string,
  ttl: number,
  options: RunOptions<C, T>,
  now: number = Date.now(),
): Promise<RunResult<T>> {
  let row = await db
    .prepare("SELECT * FROM crm_search_cache WHERE key = ?")
    .bind(key)
    .first<CacheRow>();
  const completedResult = (r: CacheRow, warning?: string): RunResult<T> => ({
    status: "completed",
    search: JSON.parse(r.result) as T,
    cached: true,
    ...(warning ? { warning } : {}),
  });
  const waiting = (): RunResult<T> => ({
    status: "running",
    progress: {
      pagesChecked: 0,
      totalPages: 0,
      message: options.waitingMessage ?? "A közös City Life-kínálat frissítése folyamatban…",
    },
  });
  const fail = async (r: CacheRow, error: unknown): Promise<RunResult<T>> => {
    const message =
      error instanceof Error
        ? error.message
        : (options.errorMessage ?? "A közös kínálat frissítése nem sikerült.");
    await db
      .prepare(
        "UPDATE crm_search_cache SET status = 'failed', error = ?, updated_at = ? WHERE key = ? AND run_id = ?",
      )
      .bind(message, now, key, r.run_id)
      .run();
    return r.result ? completedResult(r, message) : { status: "failed", error: message };
  };

  if (row?.status === "completed" && now - row.completed_at < ttl) return completedResult(row);

  if (
    !(row && ["starting", "running"].includes(row.status)) &&
    (!row || now - row.attempted_at >= ttl)
  ) {
    const claimed = await db
      .prepare(
        `INSERT INTO crm_search_cache (key, run_id, status, attempted_at, updated_at)
      VALUES (?, ?, 'starting', ?, ?) ON CONFLICT(key) DO UPDATE SET run_id = excluded.run_id,
      status = 'starting', context = '', error = '', attempted_at = excluded.attempted_at, updated_at = excluded.updated_at
      WHERE crm_search_cache.attempted_at <= ? AND crm_search_cache.status IN ('completed', 'failed') RETURNING *`,
      )
      .bind(key, crypto.randomUUID(), now, now, now - ttl)
      .first<CacheRow>();
    if (!claimed) return waiting();
    row = claimed;
    try {
      const context = await options.start();
      await db
        .prepare(
          "UPDATE crm_search_cache SET context = ?, status = 'running', updated_at = ? WHERE key = ? AND run_id = ?",
        )
        .bind(JSON.stringify(context), Date.now(), key, row.run_id)
        .run();
      row = { ...row, context: JSON.stringify(context), status: "running" };
    } catch (error) {
      return fail(row, error);
    }
  }
  if (!row) return waiting();
  if (row.status === "failed")
    return row.result ? completedResult(row, row.error) : { status: "failed", error: row.error };
  if (row.status === "completed") return completedResult(row);
  if (row.status === "starting") {
    return now - row.updated_at > 300 * 1000
      ? fail(
          row,
          new Error(
            "A frissítés megszakadt. A takarékos mód nem indít újra ismételt fizetős letöltéseket.",
          ),
        )
      : waiting();
  }
  try {
    const polled = await options.poll(JSON.parse(row.context) as C);
    if (polled.status === "running") {
      return {
        status: "running",
        progress: {
          pagesChecked: polled.pagesChecked,
          totalPages: polled.totalPages,
          message:
            options.progressMessage ??
            "A közös kínálat beolvasása; más ügyfelek is ezt a keresést használják.",
        },
      };
    }
    await db
      .prepare(
        "UPDATE crm_search_cache SET status = 'completed', result = ?, completed_at = ?, updated_at = ?, error = '' WHERE key = ? AND run_id = ? AND status = 'running'",
      )
      .bind(JSON.stringify(polled.result), now, now, key, row.run_id)
      .run();
    return { status: "completed", search: polled.result, cached: false };
  } catch (error) {
    if (
      error instanceof RetryableError ||
      (error && typeof error === "object" && "retryable" in error)
    ) {
      return row.result
        ? completedResult(
            row,
            "Az új frissítés még nem fejeződött be; a korábbi kínálatot mutatjuk.",
          )
        : waiting();
    }
    return fail(row, error);
  }
}
