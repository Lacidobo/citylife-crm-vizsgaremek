var ne = [
    {
      id: `szilagyi-laszlo`,
      name: `Szilágyi László`,
      role: `admin`,
      aliases: [`szilagyi laszlo`, `laszlo szilagyi`],
    },
    {
      id: `szilagyi-tunde`,
      name: `Szilágyi Tünde`,
      role: `sales`,
      aliases: [`szilagyi tunde`, `tunde szilagyi`],
    },
    {
      id: `szilagyi-varga-anna`,
      name: `Szilágyi-Varga Anna`,
      role: `sales`,
      aliases: [`szilagyi varga anna`, `varga anna`, `anna varga`],
    },
    {
      id: `feher-aniko`,
      name: `Fehér Anikó`,
      role: `sales`,
      aliases: [`feher aniko`, `aniko feher`],
    },
    {
      id: `molnar-aniko`,
      name: `Molnár Anikó`,
      role: `sales`,
      aliases: [`molnar aniko`, `aniko molnar`],
    },
    {
      id: `szilagyi-laszlo-jr`,
      name: `Szilágyi László jr.`,
      role: `sales`,
      aliases: [`szilagyi laszlo jr`, `laszlo szilagyi jr`],
    },
  ],
  re = {
    bought_from_us: `Tőlünk vásárolt`,
    bought_elsewhere: `Mástól vásárolt`,
    no_longer_buying: `Már nem akar vásárolni`,
    do_not_contact: `Kéri, hogy ne keressük`,
    no_match: `Nem találtunk megfelelő ingatlant`,
    other: `Egyéb ok`,
  },
  x = {
    Ház: [`Családi ház`, `Ikerház`, `Sorház`, `Házrész`],
    Ipari: [`Műhely`, `Telephely`, `Egyéb ipari ingatlan`, `Telek ipari hasznosításra`],
  };
function S(e) {
  return e
    .normalize(`NFD`)
    .replace(/[\u0300-\u036f]/g, ``)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ` `)
    .trim();
}
var C = {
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
  },
  w = {
    Lakás: `flat`,
    Ház: `house`,
    Telek: `plot`,
    Garázs: `garage`,
    Nyaraló: `holiday`,
    Iroda: `office`,
    Üzlethelyiség: `shop`,
    Vendéglátás: `catering`,
    Raktár: `warehouse`,
    Ipari: `industrial`,
    Mezőgazdasági: `agricultural`,
    "Fejlesztési terület": `developmentArea`,
    Intézmény: `institute`,
  },
  T = {
    "csaladi haz": `Családi ház`,
    ikerhaz: `Ikerház`,
    sorhaz: `Sorház`,
    hazresz: `Házrész`,
    muhely: `Műhely`,
    telephely: `Telephely`,
    "egyeb ipari ingatlan": `Egyéb ipari ingatlan`,
    "ipari ingatlan": `Egyéb ipari ingatlan`,
    "telek ipari hasznositasra": `Telek ipari hasznosításra`,
    "ipari telek": `Telek ipari hasznosításra`,
  },
  E = {
    "Családi ház": `familyHouse`,
    Ikerház: `semiDetachedHouse`,
    Sorház: `rowHouse`,
    Házrész: `partOfAHouse`,
    Műhely: `industrialWorkshop`,
    Telephely: `industrialSite`,
    "Egyéb ipari ingatlan": `otherIndustrial`,
    "Telek ipari hasznosításra": `plotForIndustrialUse`,
  };
function D(e) {
  return C[S(e)] ?? e.trim();
}
function O(e) {
  return w[D(e)] ?? ``;
}
function k(e) {
  return T[S(e)] ?? e.trim();
}
function A(e, t) {
  const n = k(t);
  return x[D(e)]?.includes(n) ? n : ``;
}
function j(e) {
  return E[k(e)] ?? ``;
}
function M(e, t = N(e)) {
  const n = S(e),
    r = D(t);
  if (r === `Ház`) {
    if (n.includes(`ikerhaz`)) return `Ikerház`;
    if (n.includes(`sorhaz`)) return `Sorház`;
    if (n.includes(`hazresz`)) return `Házrész`;
    if (n.includes(`csaladi haz`)) return `Családi ház`;
  }
  if (r === `Ipari`) {
    if (n.includes(`telek ipari hasznositasra`) || n.includes(`ipari telek`))
      return `Telek ipari hasznosításra`;
    if (n.includes(`muhely`)) return `Műhely`;
    if (n.includes(`telephely`)) return `Telephely`;
    if (
      [`egyeb ipari`, `ipari ingatlan`, `ipari csarnok`, `csarnok`, `uzem`].some((e) =>
        n.includes(e),
      )
    )
      return `Egyéb ipari ingatlan`;
  }
  return ``;
}
function N(e) {
  const t = S(e);
  return t.includes(`fejlesztesi terulet`)
    ? `Fejlesztési terület`
    : [`mezogazdasagi`, `tanya`, `szanto`, `szolo`, `gyumolcsos`, `erdo`].some((e) => t.includes(e))
      ? `Mezőgazdasági`
      : [`vendeglatas`, `vendeglato`, `etterem`, `vendeglo`, `panzio`, `hotel`, `szalloda`].some(
            (e) => t.includes(e),
          )
        ? `Vendéglátás`
        : t.includes(`uzlethelyiseg`)
          ? `Üzlethelyiség`
          : t.includes(`raktar`)
            ? `Raktár`
            : [`ipari`, `csarnok`, `uzem`, `muhely`, `telephely`].some((e) => t.includes(e))
              ? `Ipari`
              : t.includes(`intezmeny`)
                ? `Intézmény`
                : [`garazs`, `teremgarazs`, `gepkocsibeallo`, `parkolo`].some((e) => t.includes(e))
                  ? `Garázs`
                  : [`nyaralo`, `udulo`, `hetvegi haz`].some((e) => t.includes(e))
                    ? `Nyaraló`
                    : t.includes(`iroda`)
                      ? `Iroda`
                      : t.includes(`lakas`)
                        ? `Lakás`
                        : [`csaladi haz`, `sorhaz`, `ikerhaz`, `hazresz`].some((e) =>
                              t.includes(e),
                            ) || /(^| )haz( |$)/.test(t)
                          ? `Ház`
                          : t.includes(`telek`)
                            ? `Telek`
                            : `Egyéb`;
}
function P(e) {
  const t = N(e.title),
    n = D(e.propertyType || ``),
    r = t === `Egyéb` ? n || `Egyéb` : t,
    i = M(e.title, r),
    a = A(r, e.propertySubtype || ``);
  return { propertyType: r, propertySubtype: i || a };
}
function F(e) {
  return e
    .split(` `)
    .filter(Boolean)
    .slice(0, 2)
    .map((e) => e[0])
    .join(``)
    .toUpperCase();
}

export {
  A as subtypeFor,
  D as normalizePropertyType,
  F as initials,
  j as subtypeCode,
  k as normalizeSubtype,
  M as detectSubtype,
  N as detectPropertyType,
  ne as users,
  O as searchTypeCode,
  P as classifyListing,
  re as closeReasons,
  S as fold,
  x as subtypes,
};
