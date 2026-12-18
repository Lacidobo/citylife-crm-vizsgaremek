var e = (e) => (Number.isSafeInteger(e) && e >= 0 ? e : null);
function t(t) {
  if (typeof t == `number`) return e(t);
  if (typeof t != `string`) return null;
  const n = t
      .normalize(`NFD`)
      .replace(/[\u0300-\u036f]/g, ``)
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ` `),
    r = n.match(/^(\d+)\s*(?:szoba\s*)?\+\s*(\d+)\s*fel(?:szoba| szoba)?(?:\s+szoba)?$/);
  if (r) return e(Number(r[1]) + Number(r[2]));
  const i = n.match(/^(\d+)(?:\s*szoba)?$/);
  return i ? e(Number(i[1])) : null;
}
function n({ total: n, whole: r, half: i } = {}) {
  if (n != null && n !== ``) return t(n);
  const a = t(r),
    o = t(i);
  return a !== null && o !== null ? e(a + o) : null;
}
function r(e, n) {
  const r = t(e),
    i = t(n);
  return {
    actual: r,
    minimum: i,
    status:
      n == null || (typeof n == `string` && n.trim() === ``)
        ? `not-required`
        : i === null || r === null
          ? `unknown`
          : r >= i
            ? `match`
            : `mismatch`,
  };
}
function i(e) {
  return e === `` || e == null || (/^(?:0|[1-9]\d*)$/.test(String(e)) && t(String(e)) !== null);
}
function a(e, t) {
  const n = r(e, t);
  return n.status === `not-required`
    ? ``
    : n.status === `unknown`
      ? `Szobaszám: nem ellenőrizhető.`
      : `Szobaszám: ${n.actual}; minimum: ${n.minimum} (${n.status === `match` ? `megfelel` : `nem felel meg`}).`;
}
function o(e) {
  return n({
    total: e.rooms !== void 0 && e.rooms !== null && e.rooms !== `` ? e.rooms : e.roomCount,
  });
}
function s(e, t) {
  const n = [],
    i = [],
    a = [];
  for (const s of e) {
    const e = r(o(s), t).status;
    (e === `unknown` ? i : e === `mismatch` ? a : n).push(s);
  }
  return { matches: n, unknown: i, mismatches: a };
}

export { a, i as o, o as n, r as t, s as i, t as r };
