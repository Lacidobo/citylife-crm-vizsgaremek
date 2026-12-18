import { searchTypeCode as r, subtypeCode as i, subtypeFor as o } from './crm-access-pure.mjs';
import { parse as d, listing as l, compare as f, valid as u, partition as c, describe as s } from './room-alias.mjs';
var S = {
    "uj epitesu": `newlyBuilt`,
    ujszeru: `looksLikeNew`,
    felujitott: `renovated`,
    "jo allapotu": `inGoodCondition`,
    felujitando: `toBeRenovated`,
  },
  C = {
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
function w(e) {
  return e
    .normalize(`NFD`)
    .replace(/[\u0300-\u036f]/g, ``)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ` `)
    .trim();
}
function T(e) {
  let t = e.trim().replace(`,`, `.`);
  if (!t) return null;
  let n = Number(t);
  return Number.isFinite(n) ? n : null;
}
function E(e) {
  return w(e).replace(/\s+/g, `-`);
}
function ee(e) {
  let t = r(e);
  if (!t)
    throw Error(
      `Ehhez az ingatlantípushoz az ingatlan.com keresője még nem ad biztonságos listaszűrést.`,
    );
  return t;
}
function D(e, t) {
  let n = w(e);
  return n.includes(`kulon`) &&
    (n.includes(`wc`) || n.includes(`vece`)) &&
    [`flat`, `house`].includes(t)
    ? `separateWc`
    : [`klima`, `legkondi`, `legkondicionalo`].some((e) => n.includes(e))
      ? `airConditioner`
      : n === `lift` && t === `flat`
        ? `elevator`
        : [`erkely`, `terasz`, `loggia`].includes(n) && t === `flat`
          ? `balcony`
          : ``;
}
function O(e) {
  return e.requiredConditions
    .split(/[;,\n]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}
function te(e) {
  let t = e && typeof e == `object` ? e : {},
    n = (e, n = 180) =>
      String(t[e] ?? ``)
        .trim()
        .slice(0, n);
  return {
    propertyType: n(`propertyType`, 80) || `Lakás`,
    propertySubtype: n(`propertySubtype`, 100),
    city: n(`city`, 120),
    district: n(`district`, 160),
    minBudget: n(`minBudget`, 24),
    maxBudget: n(`maxBudget`, 24),
    minArea: n(`minArea`, 24),
    roomCount: n(`roomCount`, 24),
    livingRoomRequired: t.livingRoomRequired === !0,
    bedroomCount: n(`bedroomCount`, 24),
    floorPreference: n(`floorPreference`, 80),
    elevatorRequired: t.elevatorRequired === !0,
    balconyRequired: t.balconyRequired === !0,
    condition: n(`condition`, 100),
    requiredConditions: n(`requiredConditions`, 600),
  };
}
function k(e) {
  let t = ee(e.propertyType);
  if (!e.city.trim())
    throw Error(`Az ingatlan.com kereséshez add meg a települést.`);
  let n = {
      listingType: `sale`,
      propertyType: t,
      locations: [{ urlpart: E(e.city), locationIds: [] }],
    },
    r = i(o(e.propertyType, e.propertySubtype || e.propertyType));
  r && (n.propertySubtype = [r]);
  let a = T(e.minBudget),
    s = T(e.maxBudget);
  (a !== null || s !== null) &&
    (n.sellPriceRange = {
      currency: `HUF`,
      from: a === null ? null : String(Math.round(a * 1e8)),
      to: s === null ? null : String(Math.round(s * 1e8)),
    });
  let c = T(e.minArea);
  c !== null && (n.areaSizeRange = { from: c, to: null, unit: `m2` });
  let l = d(e.roomCount);
  l !== null && (n.roomCountRange = { from: l, to: null });
  let u = new Set(
    O(e)
      .map((e) => D(e, t))
      .filter(Boolean),
  );
  (u.has(`separateWc`) && (n.bathroomToiletSeparation = [`separately`]),
    ((e.elevatorRequired && t === `flat`) || u.has(`elevator`)) &&
      (n.hasElevator = !0),
    ((e.balconyRequired && t === `flat`) || u.has(`balcony`)) &&
      (n.hasBalcony = !0),
    u.has(`airConditioner`) && (n.hasAirConditioner = !0));
  let f = S[w(e.condition)] ?? ``;
  f && (n.condition = [f]);
  let p = C[w(e.floorPreference)] ?? ``;
  return (p && [`flat`, `office`].includes(t) && (n.floor = [p]), n);
}
function ne(e) {
  return `https://ingatlan.com/_filter/expression/${btoa(JSON.stringify(k(e)))
    .replace(/\+/g, `-`)
    .replace(/\//g, `_`)
    .replace(/=+$/, ``)}`;
}
function A(e) {
  let t;
  try {
    t = JSON.parse(e);
  } catch {
    throw Error(`Az ingatlan.com nem adott olvasható szűrési címet.`);
  }
  let n =
    t && typeof t == `object` && `expression` in t ? String(t.expression) : ``;
  if (!n || !/^[a-z0-9+%.-]+$/i.test(n))
    throw Error(`Az ingatlan.com szűrési címe érvénytelen.`);
  return n;
}
function j(e, t = 1) {
  let n = new URL(`https://ingatlan.com/lista/${e}`);
  return (t > 1 && n.searchParams.set(`page`, String(t)), n.href);
}
function M(e) {
  let t = e.match(/(?:^|\n)\s*([\d\s.]+)\s+találat\b/i);
  if (!t) return null;
  let n = Number(t[1].replace(/\D/g, ``));
  return Number.isInteger(n) && n >= 0 ? n : null;
}
function N(e) {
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
function P(e) {
  return String(e).replace(`.`, `,`);
}
var re = d;
function ie(e) {
  return /\/resize\/magan\//i.test(e) ||
    /\bmagánszemély\b|\bmagánhirdető\b/i.test(e)
    ? `private`
    : /\/resize\/office\//i.test(e) ||
        /partner\.ingatlan\.com|iroda összes hirdetése|ingatlaniroda/i.test(e)
      ? `business`
      : `unknown`;
}
function F(e) {
  for (let t of [
    /https:\/\/partner\.ingatlan\.com\/[^)\s\"]+\s+\"([^\"]+)\"/i,
    /\[!\[([^\]]+)\]\([^)]*\)\]\(https:\/\/partner\.ingatlan\.com\//i,
    /(?:Iroda|Hirdető|Közvetítő)\s*[:–-]\s*([^\n\\]{2,100})/i,
  ]) {
    let n = e.match(t)?.[1]?.replace(/\s+/g, ` `).trim();
    if (n) return n.slice(0, 100);
  }
  return ``;
}
function ae(e, t, n, r) {
  return (
    e.find((e) => {
      let n = w(e);
      return (
        e !== t &&
        e.length >= 4 &&
        e.length <= 120 &&
        !/\b(?:m\s*ft|ft\s*\/\s*m|alapterulet|telekterulet|szobak)\b/.test(n) &&
        !/^elrejtetted\b/.test(n)
      );
    }) || `${n || `Ingatlan`} · ${t || `hirdetés ${r}`}`
  );
}
function I(e, t, n) {
  let r = /\]\((https?:\/\/(?:www\.)?ingatlan\.com\/(\d+)\/?)\)/gi,
    i = [],
    a = 0;
  for (let o of e.matchAll(r)) {
    let r = o.index ?? 0,
      s = e.lastIndexOf(`[Elrejtetted`, r);
    if (s < a) {
      let t = e.lastIndexOf(`![Ingatlan kép]`, r);
      s = t >= a ? t : a;
    }
    let c = e.slice(Math.max(s, a), r);
    if (((a = r + o[0].length), !/Alapterület|Telekterület|Szobák/i.test(c)))
      continue;
    let l = N(c),
      u = l.findIndex((e) => /^Alapterület/i.test(e)),
      d = u > 0 ? l[u - 1] : ``,
      f = c.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*M\s*Ft/i),
      p = c.match(/Alapterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i),
      m = c.match(/Telekterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i),
      h = c.match(/Szobák\s*([^\\\n]+)/i),
      g = f ? T(f[1]) : null,
      _ = p ? T(p[1]) : null,
      v = h?.[1]?.replace(/\s+/g, ` `).trim() ?? ``,
      y = re(v),
      b = _ === null ? `` : `${P(_)} m²`,
      x = m ? `${P(T(m[1]) ?? 0)} m²` : ``,
      S = g === null ? `` : `${P(g)} M Ft`,
      C = [d, b, v && `${v} szoba`, x && `Telek: ${x}`]
        .filter(Boolean)
        .join(` · `),
      w = o[2],
      E = ie(c);
    i.push({
      listingId: w,
      title: ae(l, d, n.propertyType, w),
      url: `https://ingatlan.com/${w}`,
      price: S,
      priceMillions: g,
      propertyType: n.propertyType,
      location: d,
      area: b,
      areaSqm: _,
      lotSize: x,
      rooms: v,
      roomCount: y,
      basics: C,
      advertiser: E,
      advertiserName: F(c),
      source: `ingatlan.com`,
      sourceType: `Üzleti hirdető`,
      searchedAt: ``,
      page: t,
      reason:
        E === `business`
          ? `Az ingatlan.com listaoldala irodai / üzleti hirdetőként jelöli.`
          : E === `private`
            ? `Az ingatlan.com listaoldala magánhirdetőként jelöli.`
            : `A hirdető típusa a listaoldalról nem dönthető el biztosan.`,
    });
  }
  return i;
}
function L(e, t) {
  let n = M(e.markdown);
  if (n === null)
    throw Error(
      `Az ingatlan.com találatszáma nem állapítható meg, ezért nem indul hiányos keresés.`,
    );
  let r = I(e.markdown, 1, t).length;
  if (n > 0 && !r)
    throw Error(`Az ingatlan.com találati kártyái most nem olvashatók.`);
  let i = String(e.metadata?.sourceURL ?? e.metadata?.url ?? ``),
    a = i ? new URL(i).pathname : ``,
    o = e.links
      .flatMap((e) => {
        try {
          let t = new URL(e);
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
      `A keresés több mint 100 találati oldal lenne. Szűkítsd a feltételeket, hogy a Firecrawl-keret biztonságban maradjon.`,
    );
  return { total: n, pages: c };
}
function R(e) {
  if (e.listingId) return `id:${e.listingId}`;
  try {
    let t = new URL(e.url),
      n = t.pathname.match(/\/(\d+)\/?$/)?.[1];
    return n
      ? `id:${n}`
      : `url:${t.hostname.toLowerCase()}${t.pathname.replace(/\/$/, ``)}`;
  } catch {
    return `stable:${[e.title, e.location, e.price, e.area].map(w).join(`|`)}`;
  }
}
function z(e) {
  return R({
    listingId: ``,
    url: e,
    title: ``,
    location: ``,
    price: ``,
    area: ``,
  });
}
function B(e) {
  return [...new Map(e.map((e) => [R(e), e])).values()];
}
function V(e, t) {
  let n = w(e.location),
    r = w(t.city),
    i = w(t.district);
  return !((n && r && !n.startsWith(r)) || (n && i && !n.includes(i)));
}
function H(e, t, n) {
  let r = [],
    i = [],
    a = 0,
    o = 0;
  for (let s of B(e))
    if (V(s, t) && f(l(s), t.roomCount).status !== `mismatch`) {
      if (n.has(R(s))) {
        o++;
        continue;
      }
      if (s.advertiser === `private`) {
        a++;
        continue;
      }
      s.advertiser === `business` ? r.push(s) : i.push(s);
    }
  return {
    business: r,
    unknown: i,
    privateExcluded: a,
    ownListingsExcluded: o,
  };
}
function U(e) {
  let t = w(e);
  return [`maganszemely`, `maganhirdeto`, `tulajdonostol`].some((e) =>
    t.includes(e),
  )
    ? `private`
    : [
          `iroda osszes hirdetese`,
          `referens osszes hirdetese`,
          `ingatlaniroda`,
          `kozvetito iroda`,
          `partner ingatlan com`,
        ].some((e) => t.includes(e))
      ? `business`
      : `unknown`;
}
function W(e) {
  return e.slice(0, 12);
}
export { w as fold, T as numberOrNull, E as slug, ee as requireTypeCode, D as extraCode, O as requiredList, te as sanitizeCriteria, k as buildFilter, ne as filterUrl, A as parseFilterResponse, j as listUrl, M as totalCount, N as cleanLines, ie as advertiserFromCard, F as advertiserName, ae as pickTitle, I as parseCards, L as pageInfo, R as stableKey, z as urlKey, B as dedupe, V as locationOk, H as partition, U as advertiserFromDetail, W as firstTwelve, S as conditionCodes, C as floorCodes };
