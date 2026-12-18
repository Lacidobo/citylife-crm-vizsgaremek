// Ingatlan.com keresés: szűrő építése az ügyféligényből, a találati oldalak (Firecrawl markdown)
// értelmezése, magánhirdetők szűrése és a kötelező feltételek ellenőrzése.
// A régi route-DIfTwVAm.js tiszta függvényeinek portja; paritás-teszt: test/ingatlan.parity.test.ts.
import {
  classifyListing,
  detectPropertyType,
  detectSubtype,
  normalizePropertyType,
  searchTypeCode,
  subtypeCode,
  subtypeFor,
} from "./property-types";
import {
  compareRooms,
  describeRooms,
  listingRooms,
  parseRoomCount,
  partitionByRooms,
} from "./room-count";
import { fold } from "./text";

/** Az ügyféligény keresést érintő mezői (crm_leads sor). */
export interface LeadCriteria {
  propertyType: string;
  propertySubtype: string;
  city: string;
  district: string;
  location: string;
  minBudget: string;
  maxBudget: string;
  minArea: string;
  roomCount: string;
  livingRoomRequired: boolean;
  bedroomCount: string;
  floorPreference: string;
  elevatorRequired: boolean;
  balconyRequired: boolean;
  condition: string;
  requiredConditions: string;
}

export const CITY_LIFE_CATALOG_URL =
  "https://iroda.ingatlan.com/citylifedebrecen/ingatlanaink/elado";
export const LEAD_STATUSES = new Set(["open", "viewing", "follow_up", "closed"]);
export const MATCH_STATUSES = new Set([
  "found",
  "reviewed",
  "recommended",
  "viewing",
  "follow_up",
  "successful",
  "not_relevant",
]);
export const MATCH_SOURCES = new Set(["city_life", "private", "phantom"]);

// --- Segédek ---------------------------------------------------------------------------------

export function pick(source: Record<string, unknown>, key: string, fallback = ""): string {
  return String(source[key] ?? fallback).trim();
}

export function pickBool(source: Record<string, unknown>, key: string, fallback = false): boolean {
  const v = source[key];
  return v === true || v === 1 || v === "1" || v === "true"
    ? true
    : v === false || v === 0 || v === "0" || v === "false"
      ? false
      : fallback;
}

/** "12,5" → 12.5 (csak a legelső vesszőt cseréli); üres/hibás: null. */
export function numberOrNull(value: string): number | null {
  const t = value.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Magyar és angol számformátum ("1.234,5" / "1,234.5") → szám; hibás: null. */
export function parseNumber(value: string): number | null {
  const t = value.replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  if (!t) return null;
  const comma = t.lastIndexOf(",");
  const dot = t.lastIndexOf(".");
  let normalized = t;
  if (comma >= 0 && dot >= 0)
    normalized = comma > dot ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (comma >= 0) normalized = t.replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

const toDecimalComma = (n: number | string) => String(n).replace(".", ",");

// --- Kötelező feltételek --------------------------------------------------------------------

const KEYWORDS: Record<string, string[]> = {
  lift: ["lift", "liftes", "felvono"],
  erkely: ["erkely", "terasz", "loggia"],
  terasz: ["terasz", "erkely", "loggia"],
  garazs: ["garazs", "teremgarazs", "gepkocsi beallo"],
  klima: ["klima", "legkondicionalo", "legkondi"],
};

/** A (már foldolt) szöveg tartalmazza-e a feltétel szinonimáinak valamelyikét. */
export function hasKeyword(foldedText: string, keyword: string): boolean {
  const key = fold(keyword);
  return (KEYWORDS[key] ?? [key]).some((word) => word.length >= 2 && foldedText.includes(word));
}

/** Nappali és hálószoba a hirdetésszövegben (a régi missingDetailCriteria első két ellenőrzése). */
function missingRoomLayout(
  foldedText: string,
  criteria: Pick<LeadCriteria, "livingRoomRequired" | "bedroomCount">,
): string[] {
  const missing: string[] = [];
  if (criteria.livingRoomRequired && !foldedText.includes("nappali")) missing.push("nappali");
  if (criteria.bedroomCount) {
    const count = fold(criteria.bedroomCount);
    if (![`${count} haloszoba`, `${count} halo`].some((needle) => foldedText.includes(needle)))
      missing.push(`${criteria.bedroomCount} hálószoba`);
  }
  return missing;
}

/** Kötelező feltételek, amelyek a szövegből nem igazolhatók (régi, egyszerű változat). */
export function missingRequired(
  text: string,
  criteria: Pick<
    LeadCriteria,
    | "livingRoomRequired"
    | "bedroomCount"
    | "floorPreference"
    | "elevatorRequired"
    | "balconyRequired"
    | "condition"
    | "requiredConditions"
  >,
): string[] {
  const t = fold(text);
  const missing: string[] = missingRoomLayout(t, criteria);
  if (criteria.floorPreference && !t.includes(fold(criteria.floorPreference)))
    missing.push(`emelet: ${criteria.floorPreference}`);
  if (criteria.elevatorRequired && !hasKeyword(t, "lift")) missing.push("lift");
  if (criteria.balconyRequired && !hasKeyword(t, "erkély")) missing.push("erkély vagy terasz");
  if (criteria.condition && !t.includes(fold(criteria.condition)))
    missing.push(`állapot: ${criteria.condition}`);
  for (const item of requiredList(criteria)) if (!hasKeyword(t, item)) missing.push(item);
  return [...new Set(missing)];
}

export function requiredList(criteria: Pick<LeadCriteria, "requiredConditions">): string[] {
  return criteria.requiredConditions
    .split(/[;,\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

// --- Szűrő építése az ingatlan.com számára ---------------------------------------------------

const CONDITION_CODES: Record<string, string> = {
  "uj epitesu": "newlyBuilt",
  ujszeru: "looksLikeNew",
  felujitott: "renovated",
  "jo allapotu": "inGoodCondition",
  felujitando: "toBeRenovated",
};

const FLOOR_CODES: Record<string, string> = {
  szuteren: "basement",
  pince: "basement",
  foldszint: "ground",
  felemelet: "mezzanine",
  1: "first",
  "1 emelet": "first",
  elso: "first",
  2: "second",
  "2 emelet": "second",
  masodik: "second",
  3: "third",
  "3 emelet": "third",
  harmadik: "third",
  4: "fourth",
  "4 emelet": "fourth",
  negyedik: "fourth",
  5: "fifth",
  "5 emelet": "fifth",
  otodik: "fifth",
  6: "sixth",
  "6 emelet": "sixth",
  hatodik: "sixth",
  7: "seventh",
  "7 emelet": "seventh",
  hetedik: "seventh",
  8: "eight",
  "8 emelet": "eight",
  nyolcadik: "eight",
  9: "ninth",
  "9 emelet": "ninth",
  kilencedik: "ninth",
  10: "tenth",
  "10 emelet": "tenth",
  tizedik: "tenth",
  "10 felett": "aboveTen",
};

export const slug = (value: string): string => fold(value).replace(/\s+/g, "-");

/** Az ingatlan.com szűrőtípuskódja; ha a típushoz nincs biztonságos szűrés, hiba. */
export function requireTypeCode(propertyType: string): string {
  const code = searchTypeCode(propertyType);
  if (!code)
    throw new Error(
      "Ehhez az ingatlantípushoz az ingatlan.com keresője még nem ad biztonságos listaszűrést.",
    );
  return code;
}

/** Típus nélküli igénynél ezekre a lakóingatlan-típusokra keresünk a többi megadott feltétellel. */
export const UNTYPED_SEARCH_TYPES = ["Lakás", "Ház"] as const;

/**
 * Az ingatlan.com-keresés változatai: megadott típusnál maga az igény; ha a típus hiányzik,
 * a lakóingatlan-típusonkénti keresések (a portál szűrője típus nélkül nem kérdezhető le).
 */
export function searchVariants(lead: LeadCriteria): LeadCriteria[] {
  if (lead.propertyType.trim()) return [lead];
  return UNTYPED_SEARCH_TYPES.map((propertyType) => ({
    ...lead,
    propertyType,
    propertySubtype: "",
  }));
}

export const conditionCode = (value: string | null | undefined): string =>
  CONDITION_CODES[fold(value ?? "")] ?? "";
export const floorCode = (value: string | null | undefined): string =>
  FLOOR_CODES[fold(value ?? "").replace(/\.$/, "")] ?? "";

function isSeparateWc(text: string): boolean {
  const t = fold(text);
  return (
    (t.includes("kulon") && (t.includes("wc") || t.includes("vece"))) ||
    t.includes("furdo es wc kulon")
  );
}

/** Egy kötelező feltétel, amit az ingatlan.com szűrője közvetlenül tud. */
export function extraCode(condition: string, typeCode: string): string {
  const t = fold(condition);
  return isSeparateWc(condition) && ["flat", "house"].includes(typeCode)
    ? "separateWc"
    : ["klima", "legkondi", "legkondicionalo"].some((word) => t.includes(word))
      ? "airConditioner"
      : t === "lift" && typeCode === "flat"
        ? "elevator"
        : ["erkely", "terasz", "loggia"].some((word) => t === word) && typeCode === "flat"
          ? "balcony"
          : "";
}

export function buildFilter(lead: LeadCriteria): Record<string, unknown> {
  const typeCode = requireTypeCode(lead.propertyType);
  const city = lead.city || lead.location.split(",")[0]?.trim();
  if (!city) throw new Error("Az ingatlan.com kereséshez add meg a települést.");
  const filter: Record<string, unknown> = {
    listingType: "sale",
    propertyType: typeCode,
    locations: [{ urlpart: slug(city), locationIds: [] }],
  };
  const sub = subtypeCode(subtypeFor(lead.propertyType, lead.propertySubtype || lead.propertyType));
  if (sub) filter.propertySubtype = [sub];
  const min = numberOrNull(lead.minBudget);
  const max = numberOrNull(lead.maxBudget);
  if (min !== null || max !== null) {
    filter.sellPriceRange = {
      currency: "HUF",
      from: min === null ? null : String(Math.round(min * 1e8)),
      to: max === null ? null : String(Math.round(max * 1e8)),
    };
  }
  const area = numberOrNull(lead.minArea);
  if (area !== null) filter.areaSizeRange = { from: area, to: null, unit: "m2" };
  const rooms = parseRoomCount(lead.roomCount);
  if (rooms !== null) filter.roomCountRange = { from: rooms, to: null };
  const extras = new Set(
    requiredList(lead)
      .map((item) => extraCode(item, typeCode))
      .filter(Boolean),
  );
  if (extras.has("separateWc")) filter.bathroomToiletSeparation = ["separately"];
  if ((lead.elevatorRequired && typeCode === "flat") || extras.has("elevator"))
    filter.hasElevator = true;
  if ((lead.balconyRequired && typeCode === "flat") || extras.has("balcony"))
    filter.hasBalcony = true;
  if (extras.has("airConditioner")) filter.hasAirConditioner = true;
  const condition = conditionCode(lead.condition);
  if (condition) filter.condition = [condition];
  const floor = floorCode(lead.floorPreference);
  if (floor && ["flat", "office"].includes(typeCode)) filter.floor = [floor];
  return filter;
}

/** A szűrőt kódoló ingatlan.com `_filter/expression` URL. */
export function filterUrl(lead: LeadCriteria): string {
  const json = JSON.stringify(buildFilter(lead));
  return `https://ingatlan.com/_filter/expression/${btoa(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** Az ingatlan.com szűrő-válaszából a lista-kifejezés. */
export function parseFilterResponse(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error("Az ingatlan.com nem adott olvasható szűrési címet.");
  }
  const expression =
    parsed && typeof parsed === "object" && "expression" in parsed
      ? String((parsed as { expression: unknown }).expression)
      : "";
  if (!expression || !/^[a-z0-9+%.-]+$/i.test(expression))
    throw new Error("Az ingatlan.com szűrési címe érvénytelen.");
  return expression;
}

export function listUrl(expression: string, page = 1): string {
  const url = new URL(`https://ingatlan.com/lista/${expression}`);
  if (page > 1) url.searchParams.set("page", String(page));
  return url.href;
}

// --- Találati oldal (markdown) értelmezése ---------------------------------------------------

export function totalCount(markdown: string): number | null {
  const m = markdown.match(/(?:^|\n)\s*([\d\s.]+)\s+találat\b/i);
  if (!m) return null;
  const n = Number((m[1] as string).replace(/\D/g, ""));
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function cleanLines(block: string): string[] {
  return block
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\\+/g, "\n")
    .replace(/ /g, " ")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export type Advertiser = "private" | "office" | "unknown";

export interface Listing {
  advertiser?: Advertiser;
  title: string;
  url: string;
  price: string;
  priceMillions: number | null;
  propertyType?: string;
  propertySubtype?: string;
  location: string;
  area: string;
  areaSqm: number | null;
  lotSize: string;
  rooms: string;
  roomCount: number | null;
  basics: string;
  reason?: string;
  page: number;
}

/** Az ingatlan.com találati oldalának kártyái (a hirdető típusa a kép útvonalából). */
export function parsePrivateCards(
  markdown: string,
  page: number,
  lead: Pick<LeadCriteria, "propertyType">,
): Listing[] {
  const linkPattern = /\]\((https?:\/\/(?:www\.)?ingatlan\.com\/(\d+)\/?)\)/gi;
  const cards: Listing[] = [];
  let cursor = 0;
  for (const match of markdown.matchAll(linkPattern)) {
    const at = match.index ?? 0;
    let start = markdown.lastIndexOf("[Elrejtetted", at);
    if (start < cursor) {
      const image = markdown.lastIndexOf("![Ingatlan kép]", at);
      start = Math.max(image, cursor);
    }
    const block = markdown.slice(Math.max(start, cursor), at);
    cursor = at + match[0].length;
    if (!/Alapterület|Telekterület|Szobák/i.test(block)) continue;
    const advertiser: Advertiser = /\/resize\/magan\//i.test(block)
      ? "private"
      : /\/resize\/office\//i.test(block)
        ? "office"
        : "unknown";
    const lines = cleanLines(block);
    const areaLine = lines.findIndex((line) => /^Alapterület/i.test(line));
    const location = areaLine > 0 ? (lines[areaLine - 1] as string) : "";
    const price = block.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*M\s*Ft/i);
    const area = block.match(/Alapterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i);
    const lot = block.match(/Telekterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i);
    const rooms = block.match(/Szobák\s*([^\\\n]+)/i);
    const priceMillions = price ? numberOrNull(price[1] as string) : null;
    const areaSqm = area ? numberOrNull(area[1] as string) : null;
    const roomsText = rooms?.[1]?.replace(/\s+/g, " ").trim() ?? "";
    const roomCount = parseRoomCount(roomsText);
    const areaText = areaSqm === null ? "" : `${toDecimalComma(areaSqm)} m²`;
    const lotText = lot ? `${toDecimalComma(numberOrNull(lot[1] as string) ?? 0)} m²` : "";
    const priceText = priceMillions === null ? "" : `${toDecimalComma(priceMillions)} M Ft`;
    const basics = [
      location,
      areaText,
      roomsText && `${roomsText} szoba`,
      lotText && `Telek: ${lotText}`,
    ]
      .filter(Boolean)
      .join(" · ");
    cards.push({
      advertiser,
      title: `${lead.propertyType || "Ingatlan"} · ${location || `hirdetés ${match[2]}`}`,
      url: `https://ingatlan.com/${match[2]}`,
      price: priceText,
      priceMillions,
      propertyType: lead.propertyType,
      location,
      area: areaText,
      areaSqm,
      lotSize: lotText,
      rooms: roomsText,
      roomCount,
      basics,
      reason: "Az ingatlan.com saját szűrője alapján megfelelő tulajdonosi hirdetés.",
      page,
    });
  }
  return cards;
}

export interface ScrapedPage {
  markdown: string;
  links: string[];
  metadata?: Record<string, unknown>;
}

/** Az első találati oldalból: összes találat és oldalszám (max. 100 oldal). */
export function pageInfo(
  page: ScrapedPage,
  lead: Pick<LeadCriteria, "propertyType">,
): { total: number; pages: number } {
  const total = totalCount(page.markdown);
  if (total === null)
    throw new Error(
      "Az ingatlan.com találatszáma nem állapítható meg, ezért nem indul hiányos keresés.",
    );
  const cards = parsePrivateCards(page.markdown, 1, lead).length;
  if (total > 0 && !cards) throw new Error("Az ingatlan.com találati kártyái most nem olvashatók.");
  const source = String(page.metadata?.sourceURL ?? page.metadata?.url ?? "");
  const path = source ? new URL(source).pathname : "";
  const linked = page.links
    .flatMap((link) => {
      try {
        const url = new URL(link);
        return url.hostname.endsWith("ingatlan.com") && (!path || url.pathname === path)
          ? [Number(url.searchParams.get("page") || 1)]
          : [];
      } catch {
        return [];
      }
    })
    .filter((n) => Number.isInteger(n) && n > 0);
  const estimated = total && cards ? Math.ceil(total / cards) : 1;
  const pages = Math.max(1, estimated, ...linked);
  if (pages > 100) {
    throw new Error(
      "A keresés több mint 100 találati oldal lenne. Szűkítsd az igényt, hogy a havi keret biztonságban maradjon.",
    );
  }
  return { total, pages };
}

export type MatchStatus = "match" | "mismatch" | "unknown";

/** A városrész-nevek gyakori, önmagukban semmit nem azonosító tagjai. */
const DISTRICT_FILLER = new Set(["kerulet", "varos", "varosresz", "lakotelep", "negyed", "resz"]);

/**
 * A hirdetés helyszíne az igény valamelyik városrészébe esik-e. Az igényben több városrész is
 * állhat (vessző, pontosvessző vagy perjel), és az összetett név bármelyik tagja elég:
 * „Belváros-Egyetemváros” igényre a csak „Belváros”-t író hirdetés is megfelel.
 */
export function districtMatches(location: string, district: string): boolean {
  const place = fold(location);
  const options = district
    .split(/[,;/]+/)
    .map(fold)
    .filter(Boolean);
  if (!options.length) return true;
  return options.some(
    (option) =>
      place.includes(option) ||
      option
        .split(" ")
        .filter((part) => part.length >= 4 && !DISTRICT_FILLER.has(part))
        .some((part) => place.split(" ").includes(part)),
  );
}

/** A helyszínből csak a település látszik (nincs városrész a vessző után). */
const cityOnly = (location: string) => !location.split(",").slice(1).join("").trim();

/** Egy kártya megfelel-e az igénynek; hiányzó adatot "unknown"-ként jelez. */
export function matchListing(
  listing: Listing,
  lead: LeadCriteria,
): { status: MatchStatus; missing: string[] } {
  const missing: string[] = [];
  const city = fold(lead.city || lead.location.split(",")[0] || "");
  const district = lead.district || lead.location.split(",").slice(1).join(",") || "";
  const location = fold(listing.location);
  // Ha a kártyán csak a település látszik, a városrész nem dönthető el: ellenőrzendő, nem kiesik.
  const districtUnknown = !!district && cityOnly(listing.location);
  const min = numberOrNull(lead.minBudget);
  const max = numberOrNull(lead.maxBudget);
  const area = numberOrNull(lead.minArea);
  const rooms = compareRooms(listingRooms(listing), lead.roomCount).status;
  if (
    (city && !location.startsWith(city)) ||
    (district && !districtUnknown && !districtMatches(listing.location, district)) ||
    (min !== null && listing.priceMillions !== null && listing.priceMillions < min) ||
    (max !== null && listing.priceMillions !== null && listing.priceMillions > max) ||
    (area !== null && listing.areaSqm !== null && listing.areaSqm < area) ||
    rooms === "mismatch"
  ) {
    return { status: "mismatch", missing };
  }
  if ((min !== null || max !== null) && listing.priceMillions === null) missing.push("ár");
  if (area !== null && listing.areaSqm === null) missing.push("alapterület");
  if (rooms === "unknown") missing.push("szobaszám");
  if (!listing.location) missing.push("település");
  else if (districtUnknown) missing.push("városrész");
  return { status: missing.length ? "unknown" : "match", missing };
}

/** Az irodai hirdetések kiszűrése; a megfelelők és az ellenőrzendők szétválasztása. */
export function screenPrivate(listings: Listing[], lead: LeadCriteria) {
  const candidates: Listing[] = [];
  const unchecked: Listing[] = [];
  let officeCount = 0;
  for (const listing of listings) {
    if (listing.advertiser === "office") {
      officeCount++;
      continue;
    }
    const result = matchListing(listing, lead);
    if (result.status === "mismatch") continue;
    if (result.status === "unknown") {
      unchecked.push({
        ...listing,
        reason: `Ellenőrzendő: ${result.missing.join(", ")} nem olvasható biztosan a találati kártyáról.`,
      });
      continue;
    }
    candidates.push({
      ...listing,
      reason: [listing.reason, describeRooms(listingRooms(listing), lead.roomCount)]
        .filter(Boolean)
        .join(" "),
    });
  }
  return { candidates, unchecked, officeCount };
}

const hasWord = (foldedText: string, keyword: string): boolean => {
  const key = fold(keyword);
  const words: Record<string, string[]> = {
    lift: ["lift", "liftes", "felvono"],
    erkely: ["erkely", "terasz", "loggia"],
    terasz: ["terasz", "erkely", "loggia"],
    klima: ["klima", "legkondicionalo", "legkondi"],
    "kulon wc": ["kulon wc", "wc kulon", "furdo es wc kulon", "kulon helyisegben"],
  };
  return (words[key] ?? [key]).some((word) => word.length >= 2 && foldedText.includes(word));
};

export { hasWord };

/** A részletes hirdetésszövegből nem igazolható kötelező feltételek (típus-tudatos). */
export function missingFromDetail(text: string, lead: LeadCriteria): string[] {
  const t = fold(text);
  const typeCode = requireTypeCode(lead.propertyType);
  const missing: string[] = missingRoomLayout(t, lead);
  if (
    lead.floorPreference &&
    !(floorCode(lead.floorPreference) && ["flat", "office"].includes(typeCode)) &&
    !t.includes(fold(lead.floorPreference))
  ) {
    missing.push(`emelet: ${lead.floorPreference}`);
  }
  if (lead.elevatorRequired && typeCode !== "flat" && !hasWord(t, "lift")) missing.push("lift");
  if (lead.balconyRequired && typeCode !== "flat" && !hasWord(t, "erkély"))
    missing.push("erkély vagy terasz");
  if (lead.condition && !conditionCode(lead.condition) && !t.includes(fold(lead.condition)))
    missing.push(`állapot: ${lead.condition}`);
  for (const item of requiredList(lead))
    if (!extraCode(item, typeCode) && !hasWord(t, item)) missing.push(item);
  return [...new Set(missing)];
}

/** A részletes oldal hirdető-jelölése. */
export function advertiserKind(markdown: string): Advertiser {
  const t = fold(markdown);
  return t.includes("maganszemely")
    ? "private"
    : ["iroda osszes hirdetese", "referens osszes hirdetese", "ingatlaniroda"].some((word) =>
          t.includes(word),
        )
      ? "office"
      : "unknown";
}

// --- City Life saját kínálat (iroda.ingatlan.com) -------------------------------------------

export function catalogUrl(page: number): string {
  return page === 1 ? CITY_LIFE_CATALOG_URL : `${CITY_LIFE_CATALOG_URL}?page=${page}`;
}

export function catalogPages(markdown: string, metadata?: Record<string, unknown>): number {
  const m = markdown.match(/\b\d+\s*\/\s*(\d+)\b/);
  const meta = Number(metadata?.pageCount);
  const pages = m ? Number(m[1]) : meta;
  return Number.isInteger(pages) && pages > 0 ? pages : 1;
}

export function priceMillions(text: string): number | null {
  const million = text.match(/([\d\s.,]+)\s*M\s*Ft/i);
  if (million) return parseNumber(million[1] as string);
  const forint = text.match(/([\d\s.,]+)\s*Ft/i);
  const value = forint ? parseNumber(forint[1] as string) : null;
  return value === null ? null : value / 1e6;
}

function parseCatalogCard(lines: string[], url: string, page: number): Listing | null {
  // A képcímkék szövege és darabszáma változhat; az adatblokkot az ár sora azonosítja.
  const priceAt = lines.findIndex((line) => /^\d[\d\s.,]*\s*(?:M\s*)?Ft/i.test(line));
  if (priceAt < 0) return null;
  const priceSplit = (lines[priceAt] as string).match(/^(\d[\d\s.,]*\s*(?:M\s*)?Ft)(.*)$/i);
  if (!priceSplit) return null;
  const price = (priceSplit[1] as string).trim();
  const afterPrice = lines.slice(priceAt + 1).filter((line) => !/^[-*•]\s|^!\[/.test(line));
  // Az ár és a típus külön sorba is kerülhet a markdownban.
  const title = (priceSplit[2]?.trim() || afterPrice.shift() || "").replace(/\\_/g, "_");
  const location =
    afterPrice
      .find((line) => {
        const t = line.trim();
        return (
          !!t &&
          !/^Alapterület/i.test(t) &&
          !/^Telekterület/i.test(t) &&
          !/^Szobák/i.test(t) &&
          !/^\d/.test(t)
        );
      })
      ?.trim() ?? "";
  const joined = lines.join(" ");
  const area = joined.match(/Alapterület\s*([\d\s.,]+)\s*m(?:²|2)/i);
  const lot = joined.match(/Telekterület\s*([\d\s.,]+)\s*m(?:²|2)/i);
  const areaText = area ? `${(area[1] as string).trim()} m²` : "";
  const lotText = lot ? `${(lot[1] as string).trim()} m²` : "";
  const roomsAt = lines.findIndex((line) => /^Szobák/i.test(line.trim()));
  const rooms =
    (roomsAt >= 0 &&
      ((lines[roomsAt] as string).replace(/^Szobák\s*/i, "").trim() ||
        lines[roomsAt + 1]?.trim())) ||
    "";
  const roomCount = parseRoomCount(rooms);
  const basics = [
    location,
    areaText,
    rooms ? `${rooms} szoba` : "",
    lotText ? `Telek: ${lotText}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const propertyType = detectPropertyType(title);
  return {
    title,
    url,
    price,
    priceMillions: priceMillions(price),
    propertyType,
    propertySubtype: detectSubtype(title, propertyType),
    location,
    area: areaText,
    areaSqm: area ? parseNumber(area[1] as string) : null,
    lotSize: lotText,
    rooms,
    roomCount,
    basics,
    page,
  };
}

/** Az iroda saját kínálati oldalának kártyái. */
export function parseCatalogPage(page: ScrapedPage, pageNumber: number): Listing[] {
  const lines = page.markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const start = lines.findIndex((line) => fold(line).includes("megbizasaink"));
  const end = lines.findIndex((line, index) => index > start && /\b\d+\s*\/\s*\d+\b/.test(line));
  const body = lines.slice(start >= 0 ? start + 1 : 0, end >= 0 ? end : lines.length);
  const imageAt = body
    .map((line, index) => ({ line, index }))
    .filter(
      ({ line }) => line.startsWith("![") && line.includes("ip.ingatlancdn.com/resize/office"),
    )
    .map(({ index }) => index);
  const links = page.links.filter((link) =>
    /^https?:\/\/(?:www\.)?ingatlan\.com\/\d+\/?$/i.test(link),
  );
  return imageAt
    .map((index, n) =>
      parseCatalogCard(
        body.slice(index + 1, imageAt[n + 1] ?? body.length),
        links[n] ?? "",
        pageNumber,
      ),
    )
    .filter((card): card is Listing => !!card?.url);
}

/** A részletes oldalról a felelős kolléga neve (több minta közül az első). */
export function ownerFromDetail(markdown: string): string {
  const clean = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 80);
  const titled = markdown.match(/https:\/\/partner\.ingatlan\.com\/[^)\s"]+\s+"([^"]+)"/i);
  if (titled?.[1]) return clean(titled[1]);
  const alt = markdown.match(/\[!\[([^\]]+)\]\([^)]*\)\]\(https:\/\/partner\.ingatlan\.com\//i);
  if (alt?.[1]) return clean(alt[1]);
  const text = markdown.replace(/\s+/g, " ").trim();
  const name = "[A-ZÁÉÍÓÖŐÚÜŰ][A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű.'-]+";
  const beforeOffice = text.match(
    new RegExp(`(${name}(?:\\s+${name}){1,2})\\s*City Life Debrecen`, "i"),
  );
  if (beforeOffice?.[1]) return clean(beforeOffice[1]);
  const afterFn = text.match(
    new RegExp(
      `\\bFN\\s+(${name}(?:\\s+${name}){1,2})\\s*(?=City Life\\b|Referens\\b|Iroda\\b)`,
      "i",
    ),
  );
  return afterFn?.[1] ? clean(afterFn[1]) : "";
}

/** A City Life kínálat szűrése az igény szerint. */
export function filterCatalog(listings: Listing[], lead: LeadCriteria): Listing[] {
  const type = normalizePropertyType(lead.propertyType);
  const subtype = subtypeFor(type, lead.propertySubtype || lead.propertyType);
  const city = fold(lead.city || lead.location.split(",")[0] || "");
  const district = lead.district || lead.location.split(",").slice(1).join(",") || "";
  const min = parseNumber(lead.minBudget);
  const max = parseNumber(lead.maxBudget);
  const area = parseNumber(lead.minArea);
  const rooms = parseRoomCount(lead.roomCount);
  return listings.filter((listing) => {
    const parts = listing.location.split(",").map((part) => fold(part));
    const classified = classifyListing(listing);
    return (type && type !== "Egyéb" && classified.propertyType !== type) ||
      (type === "Egyéb" && classified.propertyType !== "Egyéb") ||
      (subtype && classified.propertySubtype !== subtype) ||
      (city && parts[0] !== city) ||
      (district && !districtMatches(listing.location, district)) ||
      (min !== null && (listing.priceMillions === null || listing.priceMillions < min)) ||
      (max !== null && (listing.priceMillions === null || listing.priceMillions > max)) ||
      (area !== null && (listing.areaSqm === null || listing.areaSqm < area)) ||
      compareRooms(listingRooms(listing), rooms).status === "mismatch"
      ? false
      : !!(listing.url && listing.price);
  });
}

/** Rövid indoklás a találathoz az igény szempontjaival. */
export function describeMatch(listing: Listing, lead: LeadCriteria): string {
  const parts = [
    lead.propertyType && `${lead.propertyType} típus`,
    lead.propertySubtype && `${lead.propertySubtype} alkategória`,
    lead.city && `${lead.city}${lead.district ? `, ${lead.district}` : ""}`,
    lead.minBudget && `legalább ${lead.minBudget} M Ft`,
    lead.maxBudget && `legfeljebb ${lead.maxBudget} M Ft`,
    lead.minArea && `${lead.minArea} m² felett`,
    lead.roomCount && `minimum ${lead.roomCount} szoba`,
    lead.livingRoomRequired && "nappali",
    lead.bedroomCount && `${lead.bedroomCount} hálószoba`,
    lead.floorPreference && `emelet: ${lead.floorPreference}`,
    lead.elevatorRequired && "lift",
    lead.balconyRequired && "erkély vagy terasz",
    lead.condition && `állapot: ${lead.condition}`,
    lead.requiredConditions && `kötelező: ${lead.requiredConditions}`,
  ].filter(Boolean) as string[];
  const rooms = describeRooms(listingRooms(listing), lead.roomCount);
  if (rooms) parts.push(rooms);
  return `${parts.join(" · ")} alapján megfelelő.${missingRequired("", lead).length ? " A kötelező feltételeket a hirdetés részletes leírásában is ellenőriztük." : ""}`;
}

export { partitionByRooms };
