function s(e) {
  let t = e.replace(/\D/g, ``);
  if (!t) return null;
  let n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}
function c(e = `payment-1`) {
  return {
    id: e,
    title: ``,
    amountNumeric: ``,
    amountWords: ``,
    dueDate: ``,
    note: ``,
  };
}
var l = () => ({
  name: ``,
  birthName: ``,
  birthPlaceDate: ``,
  motherName: ``,
  personalId: ``,
  taxId: ``,
  address: ``,
});
function u() {
  let e = new Date(),
    t = `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, `0`)}-${String(e.getDate()).padStart(2, `0`)}`;
  return {
    receiver: l(),
    transferor: l(),
    property: {
      city: `Debrecen`,
      parcelNumber: ``,
      area: ``,
      designation: `kivett lakóház, udvar`,
      address: ``,
      ownershipShare: ``,
      owners: ``,
      titleDeedNumber: ``,
    },
    sale: {
      contractDeadline: ``,
      purchasePriceNumeric: ``,
      purchasePriceWords: ``,
    },
    paymentSchedule: [c()],
    deposit: {
      amountNumeric: ``,
      amountWords: ``,
      paymentMethod: ``,
      receiverBankAccount: ``,
    },
    dated: { place: `Debrecen`, date: t },
    witnesses: [
      { name: ``, address: ``, identityCardNumber: `` },
      { name: ``, address: ``, identityCardNumber: `` },
    ],
  };
}
function m(e, t) {
  return String(e ?? ``)
    .replace(/\s+/g, ` `)
    .trim()
    .slice(0, t);
}
function h(e) {
  return e === `cash` || e === `bank_transfer` ? e : ``;
}
function g(e) {
  return String(e ?? ``)
    .replace(/[\r\n]+/g, ` `)
    .trim()
    .slice(0, 180);
}
function _(e) {
  let t = e && typeof e == `object` ? e : {};
  return {
    name: m(t.name, 180),
    birthName: m(t.birthName, 180),
    birthPlaceDate: m(t.birthPlaceDate, 180),
    motherName: m(t.motherName, 180),
    personalId: m(t.personalId, 80),
    taxId: m(t.taxId, 80),
    address: m(t.address, 360),
  };
}
function v(e) {
  let t = e && typeof e == `object` ? e : {},
    n = t.property && typeof t.property == `object` ? t.property : {},
    r = t.sale && typeof t.sale == `object` ? t.sale : {},
    i = Array.isArray(t.paymentSchedule) ? t.paymentSchedule : [],
    a = t.deposit && typeof t.deposit == `object` ? t.deposit : {},
    o = t.dated && typeof t.dated == `object` ? t.dated : {},
    s = Array.isArray(t.witnesses) ? t.witnesses : [],
    c = (e) => {
      let t = s[e] && typeof s[e] == `object` ? s[e] : {};
      return {
        name: m(t.name, 180),
        address: m(t.address, 360),
        identityCardNumber: m(t.identityCardNumber, 80),
      };
    };
  return {
    receiver: _(t.receiver),
    transferor: _(t.transferor),
    property: {
      city: m(n.city, 120),
      parcelNumber: m(n.parcelNumber, 100),
      area: m(n.area, 60),
      designation: m(n.designation, 220),
      address: m(n.address, 360),
      ownershipShare: m(n.ownershipShare, 120),
      owners: m(n.owners, 600),
      titleDeedNumber: m(n.titleDeedNumber, 120),
    },
    sale: {
      contractDeadline: m(r.contractDeadline, 80),
      purchasePriceNumeric: m(r.purchasePriceNumeric, 80),
      purchasePriceWords: m(r.purchasePriceWords, 240),
    },
    paymentSchedule: i.slice(0, 4).map((e, t) => {
      let n = e && typeof e == `object` ? e : {};
      return {
        id: m(n.id, 100) || `payment-${t + 1}`,
        title: m(n.title, 160),
        amountNumeric: m(n.amountNumeric, 80),
        amountWords: m(n.amountWords, 240),
        dueDate: m(n.dueDate, 80),
        note: m(n.note, 360),
      };
    }),
    deposit: {
      amountNumeric: m(a.amountNumeric, 80),
      amountWords: m(a.amountWords, 240),
      paymentMethod: h(a.paymentMethod),
      receiverBankAccount: g(a.receiverBankAccount),
    },
    dated: { place: m(o.place, 120), date: m(o.date, 80) },
    witnesses: [c(0), c(1)],
  };
}
function y(e) {
  try {
    return v(JSON.parse(e));
  } catch {
    return u();
  }
}
function b(e) {
  let t = [],
    n = (e, n) => {
      e.trim() || t.push(n);
    },
    r = (e, t) => {
      (n(e.name, `${t}: név`),
        n(e.birthName, `${t}: születési név`),
        n(e.birthPlaceDate, `${t}: születési hely / idő`),
        n(e.motherName, `${t}: anyja neve`),
        n(e.personalId, `${t}: szaj.`),
        n(e.taxId, `${t}: aaj.`),
        n(e.address, `${t}: lakcím`));
    };
  return (
    r(e.receiver, `Átvevő`),
    r(e.transferor, `Átadó`),
    n(e.property.city, `Település`),
    n(e.property.parcelNumber, `Helyrajzi szám`),
    n(e.property.area, `Alapterület`),
    n(e.property.designation, `Ingatlan megnevezése`),
    n(e.property.address, `Tényleges cím`),
    n(e.property.ownershipShare, `Tulajdoni hányad`),
    n(e.property.owners, `Tulajdonos / tulajdonosok`),
    n(e.property.titleDeedNumber, `Tulajdoni lap száma`),
    n(e.sale.contractDeadline, `Adásvételi szerződés határideje`),
    n(e.sale.purchasePriceNumeric, `Vételár számmal`),
    n(e.sale.purchasePriceWords, `Vételár betűvel`),
    e.paymentSchedule.length === 0 && t.push(`Legalább egy fizetési ütem`),
    e.paymentSchedule.forEach((e, r) => {
      let i = `Fizetési ütem ${r + 1}`;
      (n(e.title, `${i}: megnevezés / jogcím`),
        (!e.amountNumeric.trim() || !s(e.amountNumeric)) &&
          t.push(`${i}: összeg`),
        n(e.amountWords, `${i}: összeg betűvel`),
        n(e.dueDate, `${i}: fizetési határidő`));
    }),
    n(e.deposit.amountNumeric, `Foglaló összege számmal`),
    n(e.deposit.amountWords, `Foglaló összege betűvel`),
    n(e.deposit.paymentMethod, `Foglaló fizetési módja`),
    e.deposit.paymentMethod === `bank_transfer` &&
      n(
        e.deposit.receiverBankAccount,
        `Banki átutalás esetén az Átvevő bankszámlaszáma`,
      ),
    n(e.dated.place, `Kelt helye`),
    n(e.dated.date, `Kelt dátuma`),
    e.witnesses.forEach((e, t) => {
      let r = `Tanú ${t + 1}`;
      (n(e.name, `${r}: név`),
        n(e.address, `${r}: lakcím`),
        n(e.identityCardNumber, `${r}: személyi igazolvány szám`));
    }),
    t
  );
}
function x(e) {
  return new TextEncoder().encode(e);
}
function S(e) {
  let t = new Uint8Array(e.reduce((e, t) => e + t.byteLength, 0)),
    n = 0;
  for (let r of e) (t.set(r, n), (n += r.byteLength));
  return t;
}
function C(e) {
  let t = e.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!t) throw Error(`A PDF-oldal formátuma hibás.`);
  let n = atob(t[1]),
    r = new Uint8Array(n.length);
  for (let e = 0; e < n.length; e += 1) r[e] = n.charCodeAt(e);
  if (r.byteLength > 5e6) throw Error(`Egy PDF-oldal mérete túl nagy.`);
  return r;
}
function w(e) {
  if (e.length !== 2)
    throw Error(`A végleges okiratnak pontosan két oldalból kell állnia.`);
  if (
    e.some(
      (e) =>
        !Number.isFinite(e.width) ||
        !Number.isFinite(e.height) ||
        e.width < 500 ||
        e.height < 700 ||
        e.width > 4e3 ||
        e.height > 6e3,
    )
  )
    throw Error(`A PDF-oldal mérete hibás.`);
  let t = new Map(),
    n = [],
    r = 3;
  for (let i of e) {
    let e = C(i.dataUrl),
      a = r++,
      o = r++,
      s = r++;
    n.push(a);
    let c = 595.28,
      l = 841.89;
    (t.set(
      a,
      x(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${c} ${l}] /Resources << /XObject << /Im0 ${o} 0 R >> >> /Contents ${s} 0 R >>`,
      ),
    ),
      t.set(
        o,
        S([
          x(
            `<< /Type /XObject /Subtype /Image /Width ${Math.round(i.width)} /Height ${Math.round(i.height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${e.byteLength} >>\nstream\n`,
          ),
          e,
          x(`
endstream`),
        ]),
      ));
    let u = x(`q\n${c} 0 0 ${l} 0 0 cm\n/Im0 Do\nQ\n`);
    t.set(
      s,
      S([x(`<< /Length ${u.byteLength} >>\nstream\n`), u, x(`endstream`)]),
    );
  }
  (t.set(1, x(`<< /Type /Catalog /Pages 2 0 R >>`)),
    t.set(
      2,
      x(
        `<< /Type /Pages /Kids [${n.map((e) => `${e} 0 R`).join(` `)}] /Count ${n.length} >>`,
      ),
    ));
  let i = r - 1,
    a = [
      x(`%PDF-1.4
%âãÏÓ
`),
    ],
    o = Array(i + 1).fill(0),
    s = a[0].byteLength;
  for (let e = 1; e <= i; e += 1) {
    o[e] = s;
    let n = S([
      x(`${e} 0 obj\n`),
      t.get(e),
      x(`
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
      x(
        `${l}trailer\n<< /Size ${i + 1} /Root 1 0 R >>\nstartxref\n${c}\n%%EOF`,
      ),
    ),
    S(a)
  );
}
export { v as sanitizeCommitment, y as parseCommitment, b as missingCommitment, w as buildCommitmentPdf, u as emptyCommitment, s as digitsToNumber, c as emptyPayment, m as squeeze, h as paymentMethod, g as oneLine, _ as sanitizeParty, C as parseJpeg };
