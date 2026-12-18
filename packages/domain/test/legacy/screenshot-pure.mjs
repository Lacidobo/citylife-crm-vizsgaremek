var o = 'x',
  s = 6,
  c = 8 * 1024 * 1024,
  l = 12 * 1024 * 1024,
  u = Math.ceil(l / 3) * 4 + 2048,
  d = {
    name: 160,
    phone: 40,
    email: 160,
    address: 300,
    requirements: 3e3,
    propertyType: 60,
    city: 120,
    district: 160,
    minBudget: 30,
    maxBudget: 30,
    minArea: 30,
    roomCount: 30,
  },
  f = [
    ``,
    `Lakás`,
    `Ház`,
    `Telek`,
    `Garázs`,
    `Nyaraló`,
    `Iroda`,
    `Üzlethelyiség`,
    `Vendéglátás`,
    `Raktár`,
    `Ipari`,
    `Mezőgazdasági`,
    `Fejlesztési terület`,
    `Intézmény`,
  ],
  p = [`high`, `medium`, `low`, `none`],
  m = {
    type: `object`,
    additionalProperties: !1,
    properties: {
      ...Object.fromEntries(
        Object.keys(d).map((e) => [
          e,
          e === `propertyType`
            ? { type: `string`, enum: f }
            : { type: `string` },
        ]),
      ),
      confidence: {
        type: `object`,
        additionalProperties: !1,
        properties: Object.fromEntries(
          Object.keys(d).map((e) => [e, { type: `string`, enum: p }]),
        ),
        required: Object.keys(d),
      },
      warnings: { type: `array`, items: { type: `string` } },
    },
    required: [...Object.keys(d), `confidence`, `warnings`],
  };
function v(e, t) {
  return e
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ``)
    .trim()
    .slice(0, t);
}
function b(e) {
  if (typeof e != `string` || e.length > Math.ceil(c / 3) * 4 + 64) return null;
  let t = e.slice(0, 32).match(/^data:(image\/(?:png|jpeg|webp));base64,/);
  if (!t) return null;
  let n = t[1],
    r = e.slice(t[0].length);
  if (!r || r.length % 4 != 0) return null;
  let i = r.endsWith(`==`) ? 2 : +!!r.endsWith(`=`),
    a = r.length - i;
  for (let e = 0; e < a; e += 16384)
    if (/[^A-Za-z0-9+/]/.test(r.slice(e, Math.min(e + 16384, a)))) return null;
  let o = (r.length * 3) / 4 - i;
  if (o > c) return null;
  let s = atob(r.slice(0, 64)),
    l =
      s.startsWith(`PNG\r

`) &&
      o >= 24 &&
      s.slice(12, 16) === `IHDR`,
    u = s.startsWith(`ÿØÿ`) && o >= 4,
    d = s.startsWith(`RIFF`) && s.slice(8, 12) === `WEBP` && o >= 16;
  return (n === `image/png` && l) ||
    (n === `image/jpeg` && u) ||
    (n === `image/webp` && d)
    ? { dataUrl: e, size: o }
    : null;
}
function S(e) {
  if (e.status === `incomplete` || e.status === `failed`)
    throw Error(`invalid_output`);
  let t = e.output?.flatMap((e) => e.content ?? []) ?? [];
  if (t.some((e) => e.type === `refusal`)) throw Error(`invalid_output`);
  return typeof e.output_text == `string`
    ? e.output_text
    : t
        .filter((e) => e.type === `output_text` && typeof e.text == `string`)
        .map((e) => e.text)
        .join(``);
}
function C(e) {
  if (!e || typeof e != `object` || Array.isArray(e))
    throw Error(`invalid_output`);
  let t = e;
  if (
    Object.keys(t).some(
      (e) => ![...Object.keys(d), `confidence`, `warnings`].includes(e),
    ) ||
    !t.confidence ||
    typeof t.confidence != `object` ||
    Array.isArray(t.confidence) ||
    !Array.isArray(t.warnings) ||
    t.warnings.some((e) => typeof e != `string`)
  )
    throw Error(`invalid_output`);
  let n = t.confidence,
    r = {};
  for (let [e, i] of Object.entries(d)) {
    if (typeof t[e] != `string` || !p.includes(String(n[e])))
      throw Error(`invalid_output`);
    r[e] = v(t[e], i);
  }
  if (!f.includes(r.propertyType)) throw Error(`invalid_output`);
  for (let e of [`minBudget`, `maxBudget`, `minArea`, `roomCount`]) {
    if (r[e] && !/^\d{1,9}(?:[.,]\d{1,2})?$/.test(r[e]))
      throw Error(`invalid_output`);
    r[e] = r[e].replace(`,`, `.`);
  }
  return {
    ...r,
    confidence: Object.fromEntries(Object.keys(d).map((e) => [e, n[e]])),
    warnings: t.warnings
      .slice(0, 20)
      .map((e) => v(e, 220))
      .filter(Boolean),
  };
}
export { s as maxImages, c as maxImageBytes, l as maxTotalBytes, u as maxPayloadBytes, d as fieldLimits, f as propertyTypes, p as confidenceLevels, m as schema, v as cleanText, b as validateImage, S as responseText, C as validateOutput };
