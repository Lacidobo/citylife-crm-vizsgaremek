import { describe as f, compare as p } from './room-alias.mjs';
const u = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim().toLowerCase());
function h(e) {
  return e.city.trim()
    ? e.propertyType.trim()
      ? e.transactionType !== `sale` && e.transactionType !== `rent`
        ? `Aktiváláshoz válaszd ki, hogy az ingatlan eladó vagy kiadó.`
        : ``
      : `Aktiváláshoz add meg az ingatlantípust.`
    : `Aktiváláshoz add meg a települést.`;
}
function g(e) {
  return e === `active`;
}
var _ = {
  lakas: `Lakás`,
  haz: `Ház`,
  "csaladi haz": `Ház`,
  sorhaz: `Ház`,
  ikerhaz: `Ház`,
  hazresz: `Ház`,
  telek: `Telek`,
  garazs: `Garázs`,
  nyaralo: `Nyaraló`,
  udulo: `Nyaraló`,
  iroda: `Iroda`,
  uzlethelyiseg: `Üzlethelyiség`,
  vendeglatas: `Vendéglátás`,
  raktar: `Raktár`,
  ipari: `Ipari`,
  muhely: `Ipari`,
  telephely: `Ipari`,
  "egyeb ipari ingatlan": `Ipari`,
  "telek ipari hasznositasra": `Ipari`,
  mezogazdasagi: `Mezőgazdasági`,
  "fejlesztesi terulet": `Fejlesztési terület`,
  intezmeny: `Intézmény`,
};
function v(e) {
  return e
    .normalize(`NFD`)
    .replace(/[\u0300-\u036f]/g, ``)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ` `)
    .trim();
}
function y(e) {
  return _[v(e)] ?? e.trim();
}
function b(e) {
  let t = e.replace(/\s/g, ``).replace(/[^\d,.-]/g, ``);
  if (!t) return null;
  let n = t.lastIndexOf(`,`),
    r = t.lastIndexOf(`.`),
    i = t;
  n >= 0 && r >= 0
    ? (i = n > r ? t.replace(/\./g, ``).replace(`,`, `.`) : t.replace(/,/g, ``))
    : n >= 0 && (i = t.replace(`,`, `.`));
  let a = Number(i);
  return Number.isFinite(a) ? a : null;
}
function x(e) {
  let t = b(e);
  return t === null
    ? null
    : /\b(?:m|millio|millió)\b/i.test(e)
      ? t
      : t >= 1e5
        ? t / 1e6
        : t;
}
function S(e) {
  let t = v(e.inquiryReason);
  return [`kiado`, `berlet`, `berel`, `berbe`, `kiadas`].some((e) =>
    t.includes(e),
  )
    ? `rent`
    : `sale`;
}
function C(e, t) {
  let n = v(e),
    r = v(t);
  return !r || n === r || n.includes(r) || r.includes(n);
}
function w(e, t) {
  if (
    e.status !== `active` ||
    !C(e.city, t.city || t.location.split(`,`)[0] || ``) ||
    (t.district && !C(e.district, t.district)) ||
    e.transactionType !== S(t)
  )
    return !1;
  let n = y(t.propertyType),
    r = y(e.propertyType);
  if (n && r !== n) return !1;
  let i = x(e.price),
    a = b(t.minBudget),
    o = b(t.maxBudget || t.budget);
  if (
    (a !== null && (i === null || i < a)) ||
    (o !== null && (i === null || i > o))
  )
    return !1;
  let s = b(e.area),
    c = b(t.minArea);
  return !(
    (c !== null && (s === null || s < c)) ||
    p(e.roomCount, t.roomCount).status === `mismatch` ||
    (t.condition && e.condition && !C(e.condition, t.condition))
  );
}
function T(e, t) {
  return e.filter((e) => w(e, t));
}
function E(e, t) {
  let n = [
    e.city || e.location.split(`,`)[0],
    y(e.propertyType),
    e.maxBudget ? `legfeljebb ${e.maxBudget} M Ft` : ``,
    e.minArea ? `legalább ${e.minArea} m²` : ``,
    e.roomCount ? `minimum ${e.roomCount} szoba` : ``,
  ].filter(Boolean);
  return (
    t && n.push(f(t.roomCount, e.roomCount)),
    `Aktív belső kínálat, amely ${t && p(t.roomCount, e.roomCount).status === `unknown` ? `részlegesen ellenőrizhető` : `megfelel az ügyféligénynek`}${n.length ? `: ${n.join(` · `)}` : ``}.`
  );
}
function D(e, t = Date.now(), n = 30) {
  let r = Date.parse(e);
  return !Number.isFinite(r) || t - r >= n * 24 * 60 * 60 * 1e3;
}
var O = [`draft`, `active`, `paused`, `sold`, `archived`],
  k = 8 * 1024 * 1024,
  A = new Set([`image/jpeg`, `image/png`, `image/webp`]);
function P(e, t = 500) {
  return String(e ?? ``)
    .replace(
      /\r\n/g,
      `
`,
    )
    .trim()
    .slice(0, t);
}
function F(e, t) {
  return (
    e.role === `admin` || e.id === t.uploadedById || e.id === t.managedById
  );
}
function I(e) {
  return e.imageObjectKey
    ? `/api/phantom-properties?mode=image&id=${e.id}&v=${encodeURIComponent(e.updatedAt)}`
    : ``;
}
function L(e, t) {
  return {
    id: e.id,
    internalCode: e.internalCode,
    city: e.city,
    district: e.district,
    addressPartial: e.addressPartial,
    propertyType: e.propertyType,
    transactionType: e.transactionType,
    price: e.price,
    area: e.area,
    roomCount: e.roomCount,
    shortDescription: e.shortDescription,
    lotArea: e.lotArea,
    floor: e.floor,
    lift: e.lift,
    balconyTerrace: e.balconyTerrace,
    garageParking: e.garageParking,
    condition: e.condition,
    heating: e.heating,
    otherParameters: e.otherParameters,
    ownerName: e.ownerName,
    ownerPhone: e.ownerPhone,
    ownerEmail: e.ownerEmail,
    internalNote: e.internalNote,
    status: e.status,
    imageUrl: I(e),
    imageFileName: e.imageFileName,
    uploadedById: e.uploadedById,
    uploadedByName: e.uploadedByName,
    uploadedByInitials: e.uploadedByInitials,
    managedById: e.managedById,
    managedByName: e.managedByName,
    managedByInitials: e.managedByInitials,
    updatedById: e.updatedById,
    updatedByName: e.updatedByName,
    lastCheckedAt: e.lastCheckedAt,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    needsCheck: e.status === `active` && D(e.lastCheckedAt),
    canEdit: F(t, e),
  };
}
function R(e, t = !1) {
  let n = P(e.transactionType, 20),
    r = t ? `draft` : P(e.status, 20),
    i = P(e.ownerEmail, 180).toLowerCase();
  if (!t && i && !u(i))
    throw Error(`A tulajdonos e-mail-címének formátuma hibás.`);
  if (!t && n !== `sale` && n !== `rent`)
    throw Error(`Válaszd ki, hogy az ingatlan eladó vagy kiadó.`);
  if (!t && !O.includes(r)) throw Error(`Érvénytelen fantom ingatlan státusz.`);
  let a = {
    city: P(e.city, 120),
    district: P(e.district, 160),
    addressPartial: P(e.addressPartial, 240),
    propertyType: P(e.propertyType, 100),
    transactionType: n,
    price: P(e.price, 100),
    area: P(e.area, 80),
    roomCount: P(e.roomCount, 60),
    shortDescription: P(e.shortDescription, 2400),
    lotArea: P(e.lotArea, 80),
    floor: P(e.floor, 80),
    lift: P(e.lift, 40),
    balconyTerrace: P(e.balconyTerrace, 160),
    garageParking: P(e.garageParking, 200),
    condition: P(e.condition, 160),
    heating: P(e.heating, 160),
    otherParameters: P(e.otherParameters, 1800),
    ownerName: P(e.ownerName, 180),
    ownerPhone: P(e.ownerPhone, 100),
    ownerEmail: i,
    internalNote: P(e.internalNote, 2400),
    status: r,
  };
  if (!t && !a.city) throw Error(`A település megadása kötelező.`);
  if (!t && !a.propertyType) throw Error(`Az ingatlantípus megadása kötelező.`);
  return a;
}
function z(e) {
  let t = h(e);
  if (t) throw Error(t);
}
export { h as activationError, g as isActive, y as normalizeType, b as parseLooseNumber, x as priceMillions, S as transactionTypeOf, C as looseMatch, w as matches, T as filterMatches, E as describe, D as isStale, P as clip, F as canEdit, I as imageUrl, L as toDto, R as sanitize, z as assertActivatable, O as statuses, k as maxImageBytes, A as imageTypes };
