import {
  detectSubtype as C,
  detectPropertyType as d,
  subtypeCode as g,
  searchTypeCode as h,
  normalizePropertyType as m,
  subtypeFor as S,
  classifyListing as v,
} from "./crm-access-pure.mjs";
import {
  compare as D,
  parse as E,
  partition as ee,
  listing as T,
  valid as te,
  describe as w,
} from "./room-alias.mjs";

function M(e) {
  return e
    .normalize(`NFD`)
    .replace(/[\u0300-\u036f]/g, ``)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ` `)
    .trim();
}
function N(e, t) {
  const n = M(t);
  return (
    {
      lift: [`lift`, `liftes`, `felvono`],
      erkely: [`erkely`, `terasz`, `loggia`],
      terasz: [`terasz`, `erkely`, `loggia`],
      garazs: [`garazs`, `teremgarazs`, `gepkocsi beallo`],
      klima: [`klima`, `legkondicionalo`, `legkondi`],
    }[n] ?? [n]
  ).some((t) => t.length >= 2 && e.includes(t));
}
function P(e, t) {
  const n = M(e),
    r = [];
  t.floorPreference && !n.includes(M(t.floorPreference)) && r.push(`emelet: ${t.floorPreference}`),
    t.elevatorRequired && !N(n, `lift`) && r.push(`lift`),
    t.balconyRequired && !N(n, `erkély`) && r.push(`erkély vagy terasz`),
    t.condition && !n.includes(M(t.condition)) && r.push(`állapot: ${t.condition}`);
  for (const e of t.requiredConditions
    .split(/[;,\n]+/)
    .map((e) => e.trim())
    .filter(Boolean))
    N(n, e) || r.push(e);
  return [...new Set(r)];
}
var de = {
    "uj epitesu": `newlyBuilt`,
    ujszeru: `looksLikeNew`,
    felujitott: `renovated`,
    "jo allapotu": `inGoodCondition`,
    felujitando: `toBeRenovated`,
  },
  fe = {
    szuteren: `basement`,
    pince: `basement`,
    foldszint: `ground`,
    felemelet: `mezzanine`,
    1: `first`,
    "1 emelet": `first`,
    elso: `first`,
    2: `second`,
    "2 emelet": `second`,
    masodik: `second`,
    3: `third`,
    "3 emelet": `third`,
    harmadik: `third`,
    4: `fourth`,
    "4 emelet": `fourth`,
    negyedik: `fourth`,
    5: `fifth`,
    "5 emelet": `fifth`,
    otodik: `fifth`,
    6: `sixth`,
    "6 emelet": `sixth`,
    hatodik: `sixth`,
    7: `seventh`,
    "7 emelet": `seventh`,
    hetedik: `seventh`,
    8: `eight`,
    "8 emelet": `eight`,
    nyolcadik: `eight`,
    9: `ninth`,
    "9 emelet": `ninth`,
    kilencedik: `ninth`,
    10: `tenth`,
    "10 emelet": `tenth`,
    tizedik: `tenth`,
    "10 felett": `aboveTen`,
  };
function F(e) {
  return e
    .normalize(`NFD`)
    .replace(/[\u0300-\u036f]/g, ``)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ` `)
    .trim();
}
function I(e) {
  const t = e.trim().replace(`,`, `.`);
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
function pe(e) {
  return F(e).replace(/\s+/g, `-`);
}
function me(e) {
  const t = h(e);
  if (!t)
    throw Error(
      `Ehhez az ingatlantípushoz az ingatlan.com keresője még nem ad biztonságos listaszűrést.`,
    );
  return t;
}
function he(e) {
  return de[F(e ?? ``)] ?? ``;
}
function L(e) {
  return fe[F(e ?? ``).replace(/\.$/, ``)] ?? ``;
}
function R(e) {
  return e.requiredConditions
    .split(/[;,\n]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}
function ge(e) {
  const t = F(e);
  return (
    (t.includes(`kulon`) && (t.includes(`wc`) || t.includes(`vece`))) ||
    t.includes(`furdo es wc kulon`)
  );
}
function _e(e, t) {
  const n = F(e);
  return ge(e) && [`flat`, `house`].includes(t)
    ? `separateWc`
    : [`klima`, `legkondi`, `legkondicionalo`].some((e) => n.includes(e))
      ? `airConditioner`
      : n === `lift` && t === `flat`
        ? `elevator`
        : [`erkely`, `terasz`, `loggia`].some((e) => n === e) && t === `flat`
          ? `balcony`
          : ``;
}
function ve(e) {
  const t = me(e.propertyType),
    n = e.city || e.location.split(`,`)[0]?.trim();
  if (!n) throw Error(`Az ingatlan.com kereséshez add meg a települést.`);
  const r = {
      listingType: `sale`,
      propertyType: t,
      locations: [{ urlpart: pe(n), locationIds: [] }],
    },
    i = g(S(e.propertyType, e.propertySubtype || e.propertyType));
  i && (r.propertySubtype = [i]);
  const a = I(e.minBudget),
    o = I(e.maxBudget);
  (a !== null || o !== null) &&
    (r.sellPriceRange = {
      currency: `HUF`,
      from: a === null ? null : String(Math.round(a * 1e8)),
      to: o === null ? null : String(Math.round(o * 1e8)),
    });
  const s = I(e.minArea);
  s !== null && (r.areaSizeRange = { from: s, to: null, unit: `m2` });
  const c = E(e.roomCount);
  c !== null && (r.roomCountRange = { from: c, to: null });
  const l = new Set(
    R(e)
      .map((e) => _e(e, t))
      .filter(Boolean),
  );
  l.has(`separateWc`) && (r.bathroomToiletSeparation = [`separately`]),
    ((e.elevatorRequired && t === `flat`) || l.has(`elevator`)) && (r.hasElevator = !0),
    ((e.balconyRequired && t === `flat`) || l.has(`balcony`)) && (r.hasBalcony = !0),
    l.has(`airConditioner`) && (r.hasAirConditioner = !0);
  const u = he(e.condition);
  u && (r.condition = [u]);
  const d = L(e.floorPreference);
  return (d && [`flat`, `office`].includes(t) && (r.floor = [d]), r);
}
function ye(e) {
  const t = JSON.stringify(ve(e));
  return `https://ingatlan.com/_filter/expression/${btoa(t).replace(/\+/g, `-`).replace(/\//g, `_`).replace(/=+$/, ``)}`;
}
function be(e) {
  let t;
  try {
    t = JSON.parse(e);
  } catch {
    throw Error(`Az ingatlan.com nem adott olvasható szűrési címet.`);
  }
  const n = t && typeof t == `object` && `expression` in t ? String(t.expression) : ``;
  if (!n || !/^[a-z0-9+%.-]+$/i.test(n)) throw Error(`Az ingatlan.com szűrési címe érvénytelen.`);
  return n;
}
function xe(e, t = 1) {
  const n = new URL(`https://ingatlan.com/lista/${e}`);
  return (t > 1 && n.searchParams.set(`page`, String(t)), n.href);
}
function Se(e) {
  const t = e.match(/(?:^|\n)\s*([\d\s.]+)\s+találat\b/i);
  if (!t) return null;
  const n = Number(t[1].replace(/\D/g, ``));
  return Number.isInteger(n) && n >= 0 ? n : null;
}
function Ce(e) {
  return e
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ` `)
    .replace(
      /\\+/g,
      `
`,
    )
    .replace(/\u00a0/g, ` `)
    .split(/\r?\n/)
    .map((e) => e.replace(/\s+/g, ` `).trim())
    .filter(Boolean);
}
function z(e) {
  return String(e).replace(`.`, `,`);
}
var we = E;
function Te(e, t, n) {
  let r = /\]\((https?:\/\/(?:www\.)?ingatlan\.com\/(\d+)\/?)\)/gi,
    i = [],
    a = 0;
  for (const o of e.matchAll(r)) {
    let r = o.index ?? 0,
      s = e.lastIndexOf(`[Elrejtetted`, r);
    if (s < a) {
      const t = e.lastIndexOf(`![Ingatlan kép]`, r);
      s = t >= a ? t : a;
    }
    const c = e.slice(Math.max(s, a), r);
    if (((a = r + o[0].length), !/Alapterület|Telekterület|Szobák/i.test(c))) continue;
    const l = /\/resize\/magan\//i.test(c)
        ? `private`
        : /\/resize\/office\//i.test(c)
          ? `office`
          : `unknown`,
      u = Ce(c),
      d = u.findIndex((e) => /^Alapterület/i.test(e)),
      f = d > 0 ? u[d - 1] : ``,
      p = c.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*M\s*Ft/i),
      m = c.match(/Alapterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i),
      h = c.match(/Telekterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i),
      g = c.match(/Szobák\s*([^\\\n]+)/i),
      _ = p ? I(p[1]) : null,
      v = m ? I(m[1]) : null,
      y = g?.[1]?.replace(/\s+/g, ` `).trim() ?? ``,
      b = we(y),
      x = v === null ? `` : `${z(v)} m²`,
      S = h ? `${z(I(h[1]) ?? 0)} m²` : ``,
      C = _ === null ? `` : `${z(_)} M Ft`,
      w = [f, x, y && `${y} szoba`, S && `Telek: ${S}`].filter(Boolean).join(` · `);
    i.push({
      advertiser: l,
      title: `${n.propertyType || `Ingatlan`} · ${f || `hirdetés ${o[2]}`}`,
      url: `https://ingatlan.com/${o[2]}`,
      price: C,
      priceMillions: _,
      propertyType: n.propertyType,
      location: f,
      area: x,
      areaSqm: v,
      lotSize: S,
      rooms: y,
      roomCount: b,
      basics: w,
      reason: `Az ingatlan.com saját szűrője alapján megfelelő tulajdonosi hirdetés.`,
      page: t,
    });
  }
  return i;
}
function Ee(e, t) {
  const n = Se(e.markdown);
  if (n === null)
    throw Error(
      `Az ingatlan.com találatszáma nem állapítható meg, ezért nem indul hiányos keresés.`,
    );
  const r = Te(e.markdown, 1, t).length;
  if (n > 0 && !r) throw Error(`Az ingatlan.com találati kártyái most nem olvashatók.`);
  const i = String(e.metadata?.sourceURL ?? e.metadata?.url ?? ``),
    a = i ? new URL(i).pathname : ``,
    o = e.links
      .flatMap((e) => {
        try {
          const t = new URL(e);
          return t.hostname.endsWith(`ingatlan.com`) && (!a || t.pathname === a)
            ? [Number(t.searchParams.get(`page`) || 1)]
            : [];
        } catch {
          return [];
        }
      })
      .filter((e) => Number.isInteger(e) && e > 0),
    s = n && r ? Math.ceil(n / r) : 1,
    c = Math.max(1, s, ...o);
  if (c > 100)
    throw Error(
      `A keresés több mint 100 találati oldal lenne. Szűkítsd az igényt, hogy a havi keret biztonságban maradjon.`,
    );
  return { total: n, pages: c };
}
function De(e, t) {
  const n = [],
    r = F(t.city || t.location.split(`,`)[0] || ``),
    i = F(t.district || t.location.split(`,`).slice(1).join(` `) || ``),
    a = F(e.location),
    o = I(t.minBudget),
    s = I(t.maxBudget),
    c = I(t.minArea);
  return (r && !a.startsWith(r)) ||
    (i && !a.includes(i)) ||
    (o !== null && e.priceMillions !== null && e.priceMillions < o) ||
    (s !== null && e.priceMillions !== null && e.priceMillions > s) ||
    (c !== null && e.areaSqm !== null && e.areaSqm < c) ||
    D(T(e), t.roomCount).status === `mismatch`
    ? { status: `mismatch`, missing: n }
    : ((o !== null || s !== null) && e.priceMillions === null && n.push(`ár`),
      c !== null && e.areaSqm === null && n.push(`alapterület`),
      D(T(e), t.roomCount).status === `unknown` && n.push(`szobaszám`),
      e.location || n.push(`település`),
      { status: n.length ? `unknown` : `match`, missing: n });
}
function Oe(e, t) {
  let n = [],
    r = [],
    i = 0;
  for (const a of e) {
    if (a.advertiser === `office`) {
      i++;
      continue;
    }
    const e = De(a, t);
    if (e.status !== `mismatch`) {
      if (e.status === `unknown`) {
        r.push({
          ...a,
          reason: `Ellenőrzendő: ${e.missing.join(`, `)} nem olvasható biztosan a találati kártyáról.`,
        });
        continue;
      }
      n.push({
        ...a,
        reason: [a.reason, w(T(a), t.roomCount)].filter(Boolean).join(` `),
      });
    }
  }
  return { candidates: n, unchecked: r, officeCount: i };
}
function B(e, t) {
  const n = F(t);
  return (
    {
      lift: [`lift`, `liftes`, `felvono`],
      erkely: [`erkely`, `terasz`, `loggia`],
      terasz: [`terasz`, `erkely`, `loggia`],
      klima: [`klima`, `legkondicionalo`, `legkondi`],
      "kulon wc": [`kulon wc`, `wc kulon`, `furdo es wc kulon`, `kulon helyisegben`],
    }[n] ?? [n]
  ).some((t) => t.length >= 2 && e.includes(t));
}
function ke(e, t) {
  const n = F(e),
    r = me(t.propertyType),
    i = [];
  t.floorPreference &&
    !(L(t.floorPreference) && [`flat`, `office`].includes(r)) &&
    !n.includes(F(t.floorPreference)) &&
    i.push(`emelet: ${t.floorPreference}`),
    t.elevatorRequired && r !== `flat` && !B(n, `lift`) && i.push(`lift`),
    t.balconyRequired && r !== `flat` && !B(n, `erkély`) && i.push(`erkély vagy terasz`),
    t.condition &&
      !he(t.condition) &&
      !n.includes(F(t.condition)) &&
      i.push(`állapot: ${t.condition}`);
  for (const e of R(t)) _e(e, r) || B(n, e) || i.push(e);
  return [...new Set(i)];
}
function Ae(e) {
  const t = F(e);
  return t.includes(`maganszemely`)
    ? `private`
    : [`iroda osszes hirdetese`, `referens osszes hirdetese`, `ingatlaniroda`].some((e) =>
          t.includes(e),
        )
      ? `office`
      : `unknown`;
}
var H = new Set([`open`, `viewing`, `follow_up`, `closed`]),
  je = new Set([
    `found`,
    `reviewed`,
    `recommended`,
    `viewing`,
    `follow_up`,
    `successful`,
    `not_relevant`,
  ]),
  Me = new Set([`city_life`, `private`, `phantom`]),
  U = `https://iroda.ingatlan.com/citylifedebrecen/ingatlanaink/elado`;
function G(e) {
  return e
    .normalize(`NFD`)
    .replace(/[\u0300-\u036f]/g, ``)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ` `)
    .trim();
}
function K(e, t, n = ``) {
  return String(e[t] ?? n).trim();
}
function q(e, t, n = !1) {
  const r = e[t];
  return r === !0 || r === 1 || r === `1` || r === `true`
    ? !0
    : r === !1 || r === 0 || r === `0` || r === `false`
      ? !1
      : n;
}
function J(e) {
  const t = e.replace(/\s/g, ``).replace(/[^\d,.-]/g, ``);
  if (!t) return null;
  let n = t.lastIndexOf(`,`),
    r = t.lastIndexOf(`.`),
    i = t;
  n >= 0 && r >= 0
    ? (i = n > r ? t.replace(/\./g, ``).replace(`,`, `.`) : t.replace(/,/g, ``))
    : n >= 0 && (i = t.replace(`,`, `.`));
  const a = Number(i);
  return Number.isFinite(a) ? a : null;
}
function Ie(e) {
  return e === 1 ? U : `${U}?page=${e}`;
}
function Le(e, t) {
  const n = e.match(/\b\d+\s*\/\s*(\d+)\b/),
    r = Number(t?.pageCount),
    i = n ? Number(n[1]) : r;
  return Number.isInteger(i) && i > 0 ? i : 1;
}
function Re(e) {
  const t = e.match(/([\d\s.,]+)\s*M\s*Ft/i);
  if (t) return J(t[1]);
  const n = e.match(/([\d\s.,]+)\s*Ft/i),
    r = n ? J(n[1]) : null;
  return r === null ? null : r / 1e6;
}
function ze(e, t, n) {
  const r = e.find((e) => !e.startsWith(`![`) && e.trim())?.trim() ?? ``;
  if (!r) return null;
  const i = r.match(/^(.*?\bM\s*Ft)(.*)$/i),
    a = i?.[1]?.trim() ?? ``,
    o = (i?.[2]?.trim() || r).replace(/\\_/g, `_`),
    s =
      e
        .slice(1)
        .find((e) => {
          const t = e.trim();
          return (
            !!t &&
            !/^Alapterület/i.test(t) &&
            !/^Telekterület/i.test(t) &&
            !/^Szobák/i.test(t) &&
            !/^\d/.test(t)
          );
        })
        ?.trim() ?? ``,
    c = e.join(` `),
    l = c.match(/Alapterület\s*([\d\s.,]+)\s*m(?:²|2)/i),
    u = c.match(/Telekterület\s*([\d\s.,]+)\s*m(?:²|2)/i),
    f = l ? `${l[1].trim()} m²` : ``,
    p = u ? `${u[1].trim()} m²` : ``,
    m = e.findIndex((e) => /^Szobák/i.test(e.trim())),
    h = (m >= 0 && (e[m].replace(/^Szobák\s*/i, ``).trim() || e[m + 1]?.trim())) || ``,
    g = E(h),
    _ = [s, f, h ? `${h} szoba` : ``, p ? `Telek: ${p}` : ``].filter(Boolean).join(` · `),
    v = d(r);
  return {
    title: o,
    url: t,
    price: a,
    priceMillions: Re(a),
    propertyType: v,
    propertySubtype: C(r, v),
    location: s,
    area: f,
    areaSqm: l ? J(l[1]) : null,
    lotSize: p,
    rooms: h,
    roomCount: g,
    basics: _,
    page: n,
  };
}
function Be(e, t) {
  const n = e.markdown
      .split(/\r?\n/)
      .map((e) => e.trim())
      .filter(Boolean),
    r = n.findIndex((e) => G(e).includes(`megbizasaink`)),
    i = n.findIndex((e, t) => t > r && /\b\d+\s*\/\s*\d+\b/.test(e)),
    a = n.slice(r >= 0 ? r + 1 : 0, i >= 0 ? i : n.length),
    o = a
      .map((e, t) => ({ line: e, index: t }))
      .filter(({ line: e }) => e.startsWith(`![`) && e.includes(`ip.ingatlancdn.com/resize/office`))
      .map(({ index: e }) => e),
    s = e.links.filter((e) => /^https?:\/\/(?:www\.)?ingatlan\.com\/\d+\/?$/i.test(e));
  return o
    .map((e, n) => {
      const r = o[n + 1] ?? a.length;
      return ze(a.slice(e + 1, r), s[n] ?? ``, t);
    })
    .filter((e) => !!e?.url);
}
function Ue(e) {
  const t = (e) => e.replace(/\s+/g, ` `).trim().slice(0, 80),
    n = e.match(/https:\/\/partner\.ingatlan\.com\/[^)\s"]+\s+"([^"]+)"/i);
  if (n?.[1]) return t(n[1]);
  const r = e.match(/\[!\[([^\]]+)\]\([^)]*\)\]\(https:\/\/partner\.ingatlan\.com\//i);
  if (r?.[1]) return t(r[1]);
  const i = e.replace(/\s+/g, ` `).trim(),
    a = i.match(
      /([A-ZÁÉÍÓÖŐÚÜŰ][A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű.'-]+(?:\s+[A-ZÁÉÍÓÖŐÚÜŰ][A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű.'-]+){1,2})\s*City Life Debrecen/i,
    );
  if (a?.[1]) return t(a[1]);
  const o = i.match(
    /\bFN\s+([A-ZÁÉÍÓÖŐÚÜŰ][A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű.'-]+(?:\s+[A-ZÁÉÍÓÖŐÚÜŰ][A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű.'-]+){1,2})\s*(?=City Life\b|Referens\b|Iroda\b)/i,
  );
  return o?.[1] ? t(o[1]) : ``;
}
function Xe(e, t) {
  const n = m(t.propertyType),
    r = S(n, t.propertySubtype || t.propertyType),
    i = G(t.city || t.location.split(`,`)[0] || ``),
    a = G(t.district || t.location.split(`,`).slice(1).join(` `) || ``),
    o = J(t.minBudget),
    s = J(t.maxBudget),
    c = J(t.minArea),
    l = E(t.roomCount);
  return e.filter((e) => {
    const t = e.location.split(`,`).map((e) => G(e)),
      u = v(e);
    return (n && n !== `Egyéb` && u.propertyType !== n) ||
      (n === `Egyéb` && u.propertyType !== `Egyéb`) ||
      (r && u.propertySubtype !== r) ||
      (i && t[0] !== i) ||
      (a && !G(e.location).includes(a)) ||
      (o !== null && (e.priceMillions === null || e.priceMillions < o)) ||
      (s !== null && (e.priceMillions === null || e.priceMillions > s)) ||
      (c !== null && (e.areaSqm === null || e.areaSqm < c)) ||
      D(T(e), l).status === `mismatch`
      ? !1
      : !!(e.url && e.price);
  });
}
function Qe(e, t) {
  const n = [
      t.propertyType && `${t.propertyType} típus`,
      t.propertySubtype && `${t.propertySubtype} alkategória`,
      t.city && `${t.city}${t.district ? `, ${t.district}` : ``}`,
      t.minBudget && `legalább ${t.minBudget} M Ft`,
      t.maxBudget && `legfeljebb ${t.maxBudget} M Ft`,
      t.minArea && `${t.minArea} m² felett`,
      t.roomCount && `minimum ${t.roomCount} szoba`,
      t.floorPreference && `emelet: ${t.floorPreference}`,
      t.elevatorRequired && `lift`,
      t.balconyRequired && `erkély vagy terasz`,
      t.condition && `állapot: ${t.condition}`,
      t.requiredConditions && `kötelező: ${t.requiredConditions}`,
    ].filter(Boolean),
    r = w(T(e), t.roomCount);
  return (
    r && n.push(r),
    `${n.join(` · `)} alapján megfelelő.${P(``, t).length ? ` A kötelező feltételeket a hirdetés részletes leírásában is ellenőriztük.` : ``}`
  );
}

export {
  _e as extraCode,
  Ae as advertiserKind,
  B as hasWord,
  Be as parseCatalogPage,
  be as parseFilterResponse,
  De as matchListing,
  Ee as pageInfo,
  G as foldPlain,
  he as conditionCode,
  I as numberOrNull,
  Ie as catalogUrl,
  J as parseNumber,
  K as pick,
  ke as missingFromDetail,
  L as floorCode,
  Le as catalogPages,
  M as fold,
  me as requireTypeCode,
  N as hasKeyword,
  Oe as screenPrivate,
  P as missingRequired,
  pe as slug,
  Qe as describeMatch,
  q as pickBool,
  R as requiredList,
  Re as priceMillions,
  Se as totalCount,
  Te as parsePrivateCards,
  Ue as ownerFromDetail,
  ve as buildFilter,
  Xe as filterCatalog,
  xe as listUrl,
  ye as filterUrl,
};
