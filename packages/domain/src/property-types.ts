import { fold } from "./text";

/** Zárási okok (lead lezárásakor kötelező választani). */
export const closeReasons: Record<string, string> = {
  bought_from_us: "Tőlünk vásárolt",
  bought_elsewhere: "Mástól vásárolt",
  no_longer_buying: "Már nem akar vásárolni",
  do_not_contact: "Kéri, hogy ne keressük",
  no_match: "Nem találtunk megfelelő ingatlant",
  other: "Egyéb ok",
};

/** Típushoz engedélyezett alkategóriák. */
export const subtypesByType: Record<string, string[]> = {
  Ház: ["Családi ház", "Ikerház", "Sorház", "Házrész"],
  Ipari: ["Műhely", "Telephely", "Egyéb ipari ingatlan", "Telek ipari hasznosításra"],
};

const typeAliases: Record<string, string> = {
  lakas: "Lakás",
  haz: "Ház",
  "csaladi haz": "Ház",
  sorhaz: "Ház",
  ikerhaz: "Ház",
  hazresz: "Ház",
  telek: "Telek",
  garazs: "Garázs",
  nyaralo: "Nyaraló",
  udulo: "Nyaraló",
  iroda: "Iroda",
  uzlethelyiseg: "Üzlethelyiség",
  vendeglatas: "Vendéglátás",
  raktar: "Raktár",
  ipari: "Ipari",
  muhely: "Ipari",
  telephely: "Ipari",
  "egyeb ipari ingatlan": "Ipari",
  "telek ipari hasznositasra": "Ipari",
  mezogazdasagi: "Mezőgazdasági",
  "fejlesztesi terulet": "Fejlesztési terület",
  intezmeny: "Intézmény",
};

/** Típus → ingatlan.com szűrőkód. */
const typeCodes: Record<string, string> = {
  Lakás: "flat",
  Ház: "house",
  Telek: "plot",
  Garázs: "garage",
  Nyaraló: "holiday",
  Iroda: "office",
  Üzlethelyiség: "shop",
  Vendéglátás: "catering",
  Raktár: "warehouse",
  Ipari: "industrial",
  Mezőgazdasági: "agricultural",
  "Fejlesztési terület": "developmentArea",
  Intézmény: "institute",
};

const subtypeAliases: Record<string, string> = {
  "csaladi haz": "Családi ház",
  ikerhaz: "Ikerház",
  sorhaz: "Sorház",
  hazresz: "Házrész",
  muhely: "Műhely",
  telephely: "Telephely",
  "egyeb ipari ingatlan": "Egyéb ipari ingatlan",
  "ipari ingatlan": "Egyéb ipari ingatlan",
  "telek ipari hasznositasra": "Telek ipari hasznosításra",
  "ipari telek": "Telek ipari hasznosításra",
};

const subtypeCodes: Record<string, string> = {
  "Családi ház": "familyHouse",
  Ikerház: "semiDetachedHouse",
  Sorház: "rowHouse",
  Házrész: "partOfAHouse",
  Műhely: "industrialWorkshop",
  Telephely: "industrialSite",
  "Egyéb ipari ingatlan": "otherIndustrial",
  "Telek ipari hasznosításra": "plotForIndustrialUse",
};

/** Szabad szövegből kanonikus ingatlantípus (ismeretlen: a bemenet vágva). */
export function normalizePropertyType(value: string): string {
  return typeAliases[fold(value)] ?? value.trim();
}

/** Kanonikus típus → ingatlan.com kód ("" ha nincs). */
export function searchTypeCode(value: string): string {
  return typeCodes[normalizePropertyType(value)] ?? "";
}

export function normalizeSubtype(value: string): string {
  return subtypeAliases[fold(value)] ?? value.trim();
}

/** A típushoz érvényes alkategória, különben "". */
export function subtypeFor(type: string, subtype: string): string {
  const normalized = normalizeSubtype(subtype);
  return subtypesByType[normalizePropertyType(type)]?.includes(normalized) ? normalized : "";
}

export function subtypeCode(value: string): string {
  return subtypeCodes[normalizeSubtype(value)] ?? "";
}

const includesAny = (text: string, words: string[]) => words.some((word) => text.includes(word));

/** Hirdetés címéből alkategória (Ház / Ipari típusnál), különben "". */
export function detectSubtype(title: string, type: string = detectPropertyType(title)): string {
  const text = fold(title);
  const canonical = normalizePropertyType(type);
  if (canonical === "Ház") {
    if (text.includes("ikerhaz")) return "Ikerház";
    if (text.includes("sorhaz")) return "Sorház";
    if (text.includes("hazresz")) return "Házrész";
    if (text.includes("csaladi haz")) return "Családi ház";
  }
  if (canonical === "Ipari") {
    if (text.includes("telek ipari hasznositasra") || text.includes("ipari telek"))
      return "Telek ipari hasznosításra";
    if (text.includes("muhely")) return "Műhely";
    if (text.includes("telephely")) return "Telephely";
    if (includesAny(text, ["egyeb ipari", "ipari ingatlan", "ipari csarnok", "csarnok", "uzem"]))
      return "Egyéb ipari ingatlan";
  }
  return "";
}

/** Hirdetés címéből ingatlantípus; a sorrend számít (az első találat nyer). */
export function detectPropertyType(title: string): string {
  const t = fold(title);
  if (t.includes("fejlesztesi terulet")) return "Fejlesztési terület";
  if (includesAny(t, ["mezogazdasagi", "tanya", "szanto", "szolo", "gyumolcsos", "erdo"]))
    return "Mezőgazdasági";
  if (
    includesAny(t, [
      "vendeglatas",
      "vendeglato",
      "etterem",
      "vendeglo",
      "panzio",
      "hotel",
      "szalloda",
    ])
  )
    return "Vendéglátás";
  if (t.includes("uzlethelyiseg")) return "Üzlethelyiség";
  if (t.includes("raktar")) return "Raktár";
  if (includesAny(t, ["ipari", "csarnok", "uzem", "muhely", "telephely"])) return "Ipari";
  if (t.includes("intezmeny")) return "Intézmény";
  if (includesAny(t, ["garazs", "teremgarazs", "gepkocsibeallo", "parkolo"])) return "Garázs";
  if (includesAny(t, ["nyaralo", "udulo", "hetvegi haz"])) return "Nyaraló";
  if (t.includes("iroda")) return "Iroda";
  if (t.includes("lakas")) return "Lakás";
  if (includesAny(t, ["csaladi haz", "sorhaz", "ikerhaz", "hazresz"]) || /(^| )haz( |$)/.test(t))
    return "Ház";
  if (t.includes("telek")) return "Telek";
  return "Egyéb";
}

/** Egy hirdetés (cím + megadott típus/alkategória) végleges besorolása. */
export function classifyListing(listing: {
  title: string;
  propertyType?: string;
  propertySubtype?: string;
}) {
  const fromTitle = detectPropertyType(listing.title);
  const given = normalizePropertyType(listing.propertyType || "");
  const propertyType = fromTitle === "Egyéb" ? given || "Egyéb" : fromTitle;
  const detected = detectSubtype(listing.title, propertyType);
  const allowed = subtypeFor(propertyType, listing.propertySubtype || "");
  return { propertyType, propertySubtype: detected || allowed };
}
