var e = class extends Error {
  constructor(...e) {
    (super(...e), (this.terminal = !0));
  }
};
function t(e) {
  let t = e && typeof e == `object` ? e : {};
  return {
    markdown: String(t.markdown ?? ``),
    links: Array.isArray(t.links) ? t.links.map(String) : [],
    metadata: t.metadata && typeof t.metadata == `object` ? t.metadata : void 0,
  };
}
async function n(t, n, r, i) {
  let a = await r(t, {
      method: i ? `POST` : `GET`,
      headers: n,
      ...(i ? { body: JSON.stringify(i) } : {}),
      signal: AbortSignal.timeout(6e4),
    }),
    o = await a.json().catch(() => ({}));
  if (!a.ok || o.success === !1)
    throw a.status === 402
      ? new e(
          `A Firecrawl keresési kerete elfogyott. Új kereséshez ellenőrizd a keretet.`,
        )
      : a.status === 401 || a.status === 403
        ? new e(`A Firecrawl-kapcsolat hitelesítése nem sikerült.`)
        : a.status === 404 || a.status === 410
          ? new e(`A korábbi keresés lejárt. Indíts friss keresést.`)
          : a.status === 429
            ? Error(
                `A háttérkereső átmenetileg túlterhelt. A folyamat később folytatható.`,
              )
            : Error(`A háttérkereső nem válaszolt megfelelően (${a.status}).`);
  return o;
}
async function r(e, t, r = fetch) {
  let i = await n(`https://api.firecrawl.dev/v2/batch/scrape`, t, r, {
    urls: e,
    formats: [`markdown`, `links`],
    onlyMainContent: !0,
    maxAge: 3e5,
    proxy: `auto`,
  });
  if (typeof i.id != `string` || !i.id)
    throw Error(`A háttérkereső nem adott keresésazonosítót.`);
  return i.id;
}
async function i(r, i, a = fetch) {
  let o = `https://api.firecrawl.dev/v2/batch/scrape/${encodeURIComponent(r)}`,
    s = await n(o, i, a),
    c = Number(s.completed) || 0;
  if (s.status === `failed` || s.status === `cancelled`)
    throw new e(
      `A háttérkereső leállította a beolvasást. Nem jelenítünk meg hiányos találati listát.`,
    );
  if (s.status !== `completed`) return { status: `scraping`, completed: c };
  let l = (Array.isArray(s.data) ? s.data : []).map(t),
    u = s.next,
    d = new Set([o]);
  for (; typeof u == `string` && u;) {
    let r = new URL(u);
    if (
      r.origin !== `https://api.firecrawl.dev` ||
      r.pathname !== new URL(o).pathname ||
      d.has(r.href) ||
      d.size > 200
    )
      throw new e(`A háttérkereső érvénytelen eredménylapot adott vissza.`);
    d.add(r.href);
    let s = await n(r.href, i, a);
    (Array.isArray(s.data) && l.push(...s.data.map(t)), (u = s.next));
  }
  return { status: `completed`, completed: c, pages: l };
}
function a(e) {
  try {
    let t = new URL(e),
      n = Number(t.searchParams.get(`page`) || 1);
    return `${t.hostname.toLowerCase()}${t.pathname.replace(/\/$/, ``)}?page=${n}`;
  } catch {
    return ``;
  }
}
function o(e, t) {
  let n = new Map();
  for (let e of t) {
    if (!e.markdown.trim() || Number(e.metadata?.statusCode ?? 200) >= 400)
      continue;
    let t = a(String(e.metadata?.sourceURL ?? e.metadata?.url ?? ``));
    t && n.set(t, e);
  }
  let r = e.filter((e) => !n.has(a(e)));
  if (r.length)
    throw Error(
      `A beolvasás befejeződött, de ${e.length} további oldalból ${r.length} nem érkezett meg. Nem mutatunk hiányos listát.`,
    );
  return e.map((e) => n.get(a(e)));
}
function s(e) {
  try {
    let t = new URL(e),
      n = t.hostname.toLowerCase().replace(/^www\./, ``),
      r = n === `ingatlan.com` ? t.pathname.match(/\/(\d+)\/?$/)?.[1] : void 0;
    return r
      ? `ingatlan.com/${r}`
      : `${n}${t.pathname.replace(/\/$/, ``)}${t.search}`;
  } catch {
    return e.trim();
  }
}
var c = 864e5;
async function l(e, t, n, r = Date.now()) {
  if (!Number.isInteger(n) || n < 1) throw Error(`Érvénytelen oldalszám.`);
  let i = r - 31 * c;
  if (
    !(await e
      .prepare(
        `INSERT INTO crm_search_budget (id, category, pages, created_at)
    SELECT ?, ?, ?, ? WHERE
    COALESCE((SELECT SUM(pages) FROM crm_search_budget WHERE created_at > ?), 0) + ? <= ?
    AND (? != 'detail' OR COALESCE((SELECT SUM(pages) FROM crm_search_budget WHERE created_at > ? AND category = 'detail'), 0) + ? <= ?)
    RETURNING id`,
      )
      .bind(crypto.randomUUID(), t, n, r, i, n, 500, t, i, n, 100)
      .first())
  )
    throw Error(
      `A 31 napos takarékossági korlátot elértük. Új letöltés most nem indul; a mentett kínálat tovább használható.`,
    );
}
async function u(e, t, n, r, i = Date.now()) {
  let a = await e
      .prepare(`SELECT * FROM crm_search_cache WHERE key = ?`)
      .bind(t)
      .first(),
    o = (e, t) => ({
      status: `completed`,
      search: JSON.parse(e.result),
      cached: !0,
      ...(t ? { warning: t } : {}),
    }),
    s = () => ({
      status: `running`,
      progress: {
        pagesChecked: 0,
        totalPages: 0,
        message:
          r.waitingMessage ??
          `A közös City Life-kínálat frissítése folyamatban…`,
      },
    });
  if (a?.status === `completed` && i - a.completed_at < n) return o(a);
  if (
    !(a && [`starting`, `running`].includes(a.status)) &&
    (!a || i - a.attempted_at >= n)
  ) {
    let o = await e
      .prepare(
        `INSERT INTO crm_search_cache (key, run_id, status, attempted_at, updated_at)
      VALUES (?, ?, 'starting', ?, ?) ON CONFLICT(key) DO UPDATE SET run_id = excluded.run_id,
      status = 'starting', context = '', error = '', attempted_at = excluded.attempted_at, updated_at = excluded.updated_at
      WHERE crm_search_cache.attempted_at <= ? AND crm_search_cache.status IN ('completed', 'failed') RETURNING *`,
      )
      .bind(t, crypto.randomUUID(), i, i, i - n)
      .first();
    if (!o) return s();
    a = o;
    try {
      let n = await r.start();
      (await e
        .prepare(
          `UPDATE crm_search_cache SET context = ?, status = 'running', updated_at = ? WHERE key = ? AND run_id = ?`,
        )
        .bind(JSON.stringify(n), Date.now(), t, a.run_id)
        .run(),
        (a = { ...a, context: JSON.stringify(n), status: `running` }));
    } catch (e) {
      return c(a, e);
    }
  }
  if (!a) return s();
  if (a.status === `failed`)
    return a.result ? o(a, a.error) : { status: `failed`, error: a.error };
  if (a.status === `completed`) return o(a);
  if (a.status === `starting`)
    return i - a.updated_at > 300 * 1e3
      ? c(
          a,
          Error(
            `A frissítés megszakadt. A takarékos mód nem indít újra ismételt fizetős letöltéseket.`,
          ),
        )
      : s();
  try {
    let n = await r.poll(JSON.parse(a.context));
    return n.status === `running`
      ? {
          status: `running`,
          progress: {
            pagesChecked: n.pagesChecked,
            totalPages: n.totalPages,
            message:
              r.progressMessage ??
              `A közös kínálat beolvasása; más ügyfelek is ezt a keresést használják.`,
          },
        }
      : (await e
          .prepare(
            `UPDATE crm_search_cache SET status = 'completed', result = ?, completed_at = ?, updated_at = ?, error = '' WHERE key = ? AND run_id = ? AND status = 'running'`,
          )
          .bind(JSON.stringify(n.result), i, i, t, a.run_id)
          .run(),
        { status: `completed`, search: n.result, cached: !1 });
  } catch (e) {
    return e && typeof e == `object` && `retryable` in e
      ? a.result
        ? o(
            a,
            `Az új frissítés még nem fejeződött be; a korábbi kínálatot mutatjuk.`,
          )
        : s()
      : c(a, e);
  }
  async function c(n, a) {
    let s =
      a instanceof Error
        ? a.message
        : (r.errorMessage ?? `A közös kínálat frissítése nem sikerült.`);
    return (
      await e
        .prepare(
          `UPDATE crm_search_cache SET status = 'failed', error = ?, updated_at = ? WHERE key = ? AND run_id = ?`,
        )
        .bind(s, i, t, n.run_id)
        .run(),
      n.result ? o(n, s) : { status: `failed`, error: s }
    );
  }
}
export { o as a, s as i, l as n, i as o, u as r, r as s, c as t };
