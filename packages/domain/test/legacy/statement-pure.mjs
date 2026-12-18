var d = [
  `Alulírott ügyfél igazolom, hogy a fent felsorolt ingatlanokról vagy projektekről a Példa Ingatlan Kft. (City Life Ingatlaniroda) közvetítésével szereztem tudomást, illetve azokkal kapcsolatban a társaság munkatársától tájékoztatást kaptam.`,
  `Tudomásul veszem, hogy a fent megjelölt ingatlanokkal vagy projektekkel kapcsolatos további érdeklődésem, egyeztetésem, megtekintésem, ajánlattételem vagy esetleges vásárlási szándékom esetén a Példa Ingatlan Kft. közvetítőként jár el.`,
  `Az ingatlannal vagy projekttel kapcsolatban átadott adatok és információk tájékoztató jellegűek, azok a tulajdonostól vagy beruházótól származó információk alapján kerülnek közlésre.`,
  `Jelen dokumentum aláírásával igazolom, hogy a fenti ingatlanok vagy projektek ismertetése részemre megtörtént.`,
  `ADATKEZELÉS`,
  `A személyes adatok kezelésére vonatkozó részletes tájékoztatás a City Life Ingatlaniroda adatkezelési tájékoztatójában található:`,
  `https://city-life.hu/adatvedelem/`,
].join(`

`);
function g(e, t) {
  return String(e ?? ``)
    .replace(/\s+/g, ` `)
    .trim()
    .slice(0, t);
}
function v(e) {
  return new TextEncoder().encode(e);
}
function y(e) {
  let t = e.reduce((e, t) => e + t.byteLength, 0),
    n = new Uint8Array(t),
    r = 0;
  for (let t of e) (n.set(t, r), (r += t.byteLength));
  return n;
}
function b(e) {
  let t = e.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!t) throw Error(`A PDF-oldal formátuma hibás.`);
  let n = atob(t[1]),
    r = new Uint8Array(n.length);
  for (let e = 0; e < n.length; e += 1) r[e] = n.charCodeAt(e);
  if (r.byteLength > 45e5) throw Error(`Egy PDF-oldal mérete túl nagy.`);
  return r;
}
function x(e) {
  try {
    let t = new URL(String(e ?? ``).trim());
    return t.protocol === `https:` || t.protocol === `http:`
      ? t.href.slice(0, 1600)
      : ``;
  } catch {
    return ``;
  }
}
function S(e) {
  return e.replace(/\\/g, `\\\\`).replace(/\(/g, `\\(`).replace(/\)/g, `\\)`);
}
function C(e) {
  let t = Number(e);
  return Number.isFinite(t) ? t : 0;
}
function w(e) {
  if (!e.length || e.length > 12)
    throw Error(`A PDF-oldalak száma érvénytelen.`);
  let t = new Map(),
    n = [],
    r = 3;
  for (let i of e) {
    let e = b(i.dataUrl),
      a = r++,
      o = r++,
      s = r++,
      c = (Array.isArray(i.links) ? i.links : [])
        .slice(0, 80)
        .map((e) => ({
          url: x(e.url),
          x: C(e.x),
          y: C(e.y),
          width: C(e.width),
          height: C(e.height),
        }))
        .filter((e) => e.url && e.width > 0 && e.height > 0),
      l = c.map(() => r++);
    n.push(a);
    let u = 595.28,
      d = 841.89,
      f = l.length ? ` /Annots [${l.map((e) => `${e} 0 R`).join(` `)}]` : ``;
    (t.set(
      a,
      v(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${u} ${d}] /Resources << /XObject << /Im0 ${o} 0 R >> >> /Contents ${s} 0 R${f} >>`,
      ),
    ),
      t.set(
        o,
        y([
          v(
            `<< /Type /XObject /Subtype /Image /Width ${Math.round(i.width)} /Height ${Math.round(i.height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${e.byteLength} >>\nstream\n`,
          ),
          e,
          v(`
endstream`),
        ]),
      ));
    let p = v(`q\n${u} 0 0 ${d} 0 0 cm\n/Im0 Do\nQ\n`);
    t.set(
      s,
      y([v(`<< /Length ${p.byteLength} >>\nstream\n`), p, v(`endstream`)]),
    );
    let m = Math.max(1, C(i.width)),
      h = Math.max(1, C(i.height));
    c.forEach((e, n) => {
      let r = Math.max(0, Math.min(u, (e.x / m) * u)),
        i = Math.max(r, Math.min(u, ((e.x + e.width) / m) * u)),
        a = Math.max(0, Math.min(d, d - (e.y / h) * d)),
        o = Math.max(0, Math.min(a, d - ((e.y + e.height) / h) * d));
      t.set(
        l[n],
        v(
          `<< /Type /Annot /Subtype /Link /Rect [${r.toFixed(2)} ${o.toFixed(2)} ${i.toFixed(2)} ${a.toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI (${S(e.url)}) >> >>`,
        ),
      );
    });
  }
  (t.set(1, v(`<< /Type /Catalog /Pages 2 0 R >>`)),
    t.set(
      2,
      v(
        `<< /Type /Pages /Kids [${n.map((e) => `${e} 0 R`).join(` `)}] /Count ${n.length} >>`,
      ),
    ));
  let i = r - 1,
    a = [
      v(`%PDF-1.4
%âãÏÓ
`),
    ],
    o = Array(i + 1).fill(0),
    s = a[0].byteLength;
  for (let e = 1; e <= i; e += 1) {
    o[e] = s;
    let n = y([
      v(`${e} 0 obj\n`),
      t.get(e),
      v(`
endobj
`),
    ]);
    (a.push(n), (s += n.byteLength));
  }
  let c = s,
    l = [
      `xref\n0 ${i + 1}\n`,
      `0000000000 65535 f 
`,
      ...o.slice(1).map((e) => `${String(e).padStart(10, `0`)} 00000 n \n`),
    ].join(``);
  return (
    a.push(
      v(
        `${l}trailer\n<< /Size ${i + 1} /Root 1 0 R >>\nstartxref\n${c}\n%%EOF`,
      ),
    ),
    y(a)
  );
}
export { d as statementText, g as collapse, w as buildStatementPdf, b as parseJpegPage, x as safeUrl, S as escapePdf, C as num, y as concat, v as encode };
