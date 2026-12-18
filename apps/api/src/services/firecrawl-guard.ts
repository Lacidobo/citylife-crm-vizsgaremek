// Firecrawl-szünetvédelem: ha a kredit a tartalék alá menne, a fizetős letöltések szünetelnek, és csak
// akkor indulnak újra, ha az egyenleg újra elég magas. Megakadályozza, hogy a keresés ismételten
// a határon billegve fogyassza az utolsó krediteket.
//
// A régi rendszer éles Workere tartalmazta (`pauseUntil`, újraindítás legalább 1000 kreditnél); a
// pillanatképként kapott forrásban nincs benne, ezért az itteni szabály a leírás alapján készült.

/** Ennyi kredit mindig megmarad (a fizetős letöltés nem mehet alá). */
export const RESERVE_CREDITS = 200;
/** Szünet után legalább ennyi kredit kell az újraindításhoz. */
export const RESTART_CREDITS = 1000;
/** A szünet hossza, amíg a kredit nem elég az újraindításhoz. */
export const PAUSE_MS = 6 * 60 * 60 * 1000;

const KEY = "firecrawl-pause";

interface CreditSource {
  remainingCredits(): Promise<number>;
}

const clock = (ms: number) =>
  new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));

async function readPause(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare("SELECT result FROM crm_search_cache WHERE key = ?")
    .bind(KEY)
    .first<{ result: string }>();
  if (!row) return null;
  try {
    const until = Number((JSON.parse(row.result) as { pauseUntil?: unknown }).pauseUntil);
    return Number.isFinite(until) ? until : null;
  } catch {
    return null;
  }
}

async function writePause(db: D1Database, until: number, now: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO crm_search_cache (key, run_id, status, context, result, error, attempted_at, updated_at, completed_at)
       VALUES (?, 'pause', 'paused', '', ?, '', ?, ?, 0)
       ON CONFLICT(key) DO UPDATE SET result = excluded.result, updated_at = excluded.updated_at, attempted_at = excluded.attempted_at`,
    )
    .bind(KEY, JSON.stringify({ pauseUntil: until }), now, now)
    .run();
}

const clearPause = (db: D1Database) =>
  db.prepare("DELETE FROM crm_search_cache WHERE key = ?").bind(KEY).run();

/**
 * Fizetős Firecrawl-letöltés előtt: a szünet és a kredit-tartalék ellenőrzése. Hibát dob (magyar üzenettel),
 * ha a letöltés nem indulhat; a hívó a letöltési keretet külön foglalja le.
 */
export async function assertCreditsAvailable(
  db: D1Database,
  firecrawl: CreditSource,
  needed: number,
  reserveMessage: string,
  now: number = Date.now(),
): Promise<number> {
  const pausedUntil = await readPause(db);
  // Aktív szünet alatt a Firecrawl-t meg sem kérdezzük.
  if (pausedUntil !== null && now < pausedUntil)
    throw new Error(
      `A Firecrawl-használat szünetel ${clock(pausedUntil)}-ig, mert a kredit a tartalék alá csökkent. A mentett kínálat tovább használható.`,
    );

  const remaining = await firecrawl.remainingCredits();

  if (pausedUntil !== null) {
    // A szünet lejárt: csak elegendő kreditnél indul újra.
    if (remaining < RESTART_CREDITS) {
      await writePause(db, now + PAUSE_MS, now);
      throw new Error(
        `A Firecrawl újraindításához legalább ${RESTART_CREDITS} kredit kell (most ${remaining}). A szünet meghosszabbodott ${clock(now + PAUSE_MS)}-ig.`,
      );
    }
    await clearPause(db);
  }

  if (remaining - needed < RESERVE_CREDITS) {
    await writePause(db, now + PAUSE_MS, now);
    throw new Error(reserveMessage);
  }
  return remaining;
}
