// Üzleti (irodai) hirdetők keresése az ingatlan.com-on: a piaci kínálat, amit nem a saját iroda és nem
// magánszemély ad fel. A régi business-advertiser-search végpont tiszta logikája.
import {
  conditionCode,
  extraCode,
  floorCode,
  type Listing,
  numberOrNull,
  requiredList,
  requireTypeCode,
  type ScrapedPage,
  slug,
  totalCount,
} from "./ingatlan";
import { subtypeCode, subtypeFor } from "./property-types";
import { compareRooms, listingRooms, parseRoomCount } from "./room-count";
import { fold } from "./text";

export interface BusinessCriteria {
  propertyType: string;
  propertySubtype: string;
  city: string;
  district: string;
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

/** A kliens által küldött keresési feltételek tisztítása és hossz-korlátozása. */
export function sanitizeCriteria(value: unknown): BusinessCriteria {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const text = (key: string, max = 180) =>
    String(source[key] ?? "")
      .trim()
      .slice(0, max);
  return {
    propertyType: text("propertyType", 80) || "Lakás",
    propertySubtype: text("propertySubtype", 100),
    city: text("city", 120),
    district: text("district", 160),
    minBudget: text("minBudget", 24),
    maxBudget: text("maxBudget", 24),
    minArea: text("minArea", 24),
    roomCount: text("roomCount", 24),
    livingRoomRequired: source.livingRoomRequired === true,
    bedroomCount: text("bedroomCount", 24),
    floorPreference: text("floorPreference", 80),
    elevatorRequired: source.elevatorRequired === true,
    balconyRequired: source.balconyRequired === true,
    condition: text("condition", 100),
    requiredConditions: text("requiredConditions", 600),
  };
}

/** Az ingatlan.com szűrője az üzleti kereséshez (csak a megadott település, nincs `location` tartalék). */
export function buildBusinessFilter(criteria: BusinessCriteria): Record<string, unknown> {
  const typeCode = requireTypeCode(criteria.propertyType);
  if (!criteria.city.trim()) throw new Error("Az ingatlan.com kereséshez add meg a települést.");
  const filter: Record<string, unknown> = {
    listingType: "sale",
    propertyType: typeCode,
    locations: [{ urlpart: slug(criteria.city), locationIds: [] }],
  };
  const sub = subtypeCode(
    subtypeFor(criteria.propertyType, criteria.propertySubtype || criteria.propertyType),
  );
  if (sub) filter.propertySubtype = [sub];
  const min = numberOrNull(criteria.minBudget);
  const max = numberOrNull(criteria.maxBudget);
  if (min !== null || max !== null) {
    filter.sellPriceRange = {
      currency: "HUF",
      from: min === null ? null : String(Math.round(min * 1e8)),
      to: max === null ? null : String(Math.round(max * 1e8)),
    };
  }
  const area = numberOrNull(criteria.minArea);
  if (area !== null) filter.areaSizeRange = { from: area, to: null, unit: "m2" };
  const rooms = parseRoomCount(criteria.roomCount);
  if (rooms !== null) filter.roomCountRange = { from: rooms, to: null };
  const extras = new Set(
    requiredList(criteria)
      .map((item) => extraCode(item, typeCode))
      .filter(Boolean),
  );
  if (extras.has("separateWc")) filter.bathroomToiletSeparation = ["separately"];
  if ((criteria.elevatorRequired && typeCode === "flat") || extras.has("elevator"))
    filter.hasElevator = true;
  if ((criteria.balconyRequired && typeCode === "flat") || extras.has("balcony"))
    filter.hasBalcony = true;
  if (extras.has("airConditioner")) filter.hasAirConditioner = true;
  const condition = conditionCode(criteria.condition);
  if (condition) filter.condition = [condition];
  const floor = floorCode(criteria.floorPreference);
  if (floor && ["flat", "office"].includes(typeCode)) filter.floor = [floor];
  return filter;
}

export function businessFilterUrl(criteria: BusinessCriteria): string {
  return `https://ingatlan.com/_filter/expression/${btoa(
    JSON.stringify(buildBusinessFilter(criteria)),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")}`;
}

export type CardAdvertiser = "private" | "business" | "unknown";
export interface BusinessListing extends Omit<Listing, "advertiser"> {
  listingId: string;
  advertiser: CardAdvertiser;
  advertiserName: string;
  source: string;
  sourceType: string;
  searchedAt: string;
}

/** A kártya hirdető-típusa a képforrásból és a szövegből. */
export function advertiserFromCard(block: string): CardAdvertiser {
  return /\/resize\/magan\//i.test(block) || /\bmagánszemély\b|\bmagánhirdető\b/i.test(block)
    ? "private"
    : /\/resize\/office\//i.test(block) ||
        /partner\.ingatlan\.com|iroda összes hirdetése|ingatlaniroda/i.test(block)
      ? "business"
      : "unknown";
}

/** A hirdető (iroda / közvetítő) neve a kártya vagy a részletes oldal szövegéből. */
export function advertiserName(text: string): string {
  for (const pattern of [
    /https:\/\/partner\.ingatlan\.com\/[^)\s"]+\s+"([^"]+)"/i,
    /\[!\[([^\]]+)\]\([^)]*\)\]\(https:\/\/partner\.ingatlan\.com\//i,
    /(?:Iroda|Hirdető|Közvetítő)\s*[:–-]\s*([^\n\\]{2,100})/i,
  ]) {
    const name = text.match(pattern)?.[1]?.replace(/\s+/g, " ").trim();
    if (name) return name.slice(0, 100);
  }
  return "";
}

/** A kártya címe: az első értelmes sor (nem ár/adatsor), különben típus + helyszín. */
export function pickTitle(
  lines: string[],
  location: string,
  propertyType: string,
  id: string,
): string {
  return (
    lines.find((line) => {
      const t = fold(line);
      return (
        line !== location &&
        line.length >= 4 &&
        line.length <= 120 &&
        !/\b(?:m\s*ft|ft\s*\/\s*m|alapterulet|telekterulet|szobak)\b/.test(t) &&
        !/^elrejtetted\b/.test(t)
      );
    }) || `${propertyType || "Ingatlan"} · ${location || `hirdetés ${id}`}`
  );
}

const decimalComma = (n: number | string) => String(n).replace(".", ",");

function cleanLines(block: string): string[] {
  return block
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\\+/g, "\n")
    .replace(/ /g, " ")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Találati oldal kártyái hirdető-típussal. */
export function parseBusinessCards(
  markdown: string,
  page: number,
  criteria: Pick<BusinessCriteria, "propertyType">,
): BusinessListing[] {
  const pattern = /\]\((https?:\/\/(?:www\.)?ingatlan\.com\/(\d+)\/?)\)/gi;
  const out: BusinessListing[] = [];
  let cursor = 0;
  for (const match of markdown.matchAll(pattern)) {
    const at = match.index ?? 0;
    let start = markdown.lastIndexOf("[Elrejtetted", at);
    if (start < cursor) {
      const image = markdown.lastIndexOf("![Ingatlan kép]", at);
      start = Math.max(image, cursor);
    }
    const block = markdown.slice(Math.max(start, cursor), at);
    cursor = at + match[0].length;
    if (!/Alapterület|Telekterület|Szobák/i.test(block)) continue;
    const lines = cleanLines(block);
    const areaLine = lines.findIndex((l) => /^Alapterület/i.test(l));
    const location = areaLine > 0 ? (lines[areaLine - 1] as string) : "";
    const price = block.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*M\s*Ft/i);
    const area = block.match(/Alapterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i);
    const lot = block.match(/Telekterület\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²)/i);
    const rooms = block.match(/Szobák\s*([^\\\n]+)/i);
    const priceMillions = price ? numberOrNull(price[1] as string) : null;
    const areaSqm = area ? numberOrNull(area[1] as string) : null;
    const roomsText = rooms?.[1]?.replace(/\s+/g, " ").trim() ?? "";
    const areaText = areaSqm === null ? "" : `${decimalComma(areaSqm)} m²`;
    const lotText = lot ? `${decimalComma(numberOrNull(lot[1] as string) ?? 0)} m²` : "";
    const priceText = priceMillions === null ? "" : `${decimalComma(priceMillions)} M Ft`;
    const id = match[2] as string;
    const advertiser = advertiserFromCard(block);
    out.push({
      listingId: id,
      title: pickTitle(lines, location, criteria.propertyType, id),
      url: `https://ingatlan.com/${id}`,
      price: priceText,
      priceMillions,
      propertyType: criteria.propertyType,
      location,
      area: areaText,
      areaSqm,
      lotSize: lotText,
      rooms: roomsText,
      roomCount: parseRoomCount(roomsText),
      basics: [
        location,
        areaText,
        roomsText && `${roomsText} szoba`,
        lotText && `Telek: ${lotText}`,
      ]
        .filter(Boolean)
        .join(" · "),
      advertiser,
      advertiserName: advertiserName(block),
      source: "ingatlan.com",
      sourceType: "Üzleti hirdető",
      searchedAt: "",
      page,
      reason:
        advertiser === "business"
          ? "Az ingatlan.com listaoldala irodai / üzleti hirdetőként jelöli."
          : advertiser === "private"
            ? "Az ingatlan.com listaoldala magánhirdetőként jelöli."
            : "A hirdető típusa a listaoldalról nem dönthető el biztosan.",
    });
  }
  return out;
}

/** Az első oldalból: összes találat és oldalszám (max. 100). */
export function businessPageInfo(
  page: ScrapedPage,
  criteria: Pick<BusinessCriteria, "propertyType">,
): { total: number; pages: number } {
  const total = totalCount(page.markdown);
  if (total === null)
    throw new Error(
      "Az ingatlan.com találatszáma nem állapítható meg, ezért nem indul hiányos keresés.",
    );
  const cards = parseBusinessCards(page.markdown, 1, criteria).length;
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
  const pages = Math.max(1, total && cards ? Math.ceil(total / cards) : 1, ...linked);
  if (pages > 100)
    throw new Error(
      "A keresés több mint 100 találati oldal lenne. Szűkítsd a feltételeket, hogy a Firecrawl-keret biztonságban maradjon.",
    );
  return { total, pages };
}

interface Keyable {
  listingId?: string;
  url: string;
  title?: string;
  location?: string;
  price?: string;
  area?: string;
}

/** Stabil azonosító a hirdetés összevonásához: hirdetésszám, URL, végső esetben a megjelenő adatok. */
export function stableKey(listing: Keyable): string {
  if (listing.listingId) return `id:${listing.listingId}`;
  try {
    const url = new URL(listing.url);
    const id = url.pathname.match(/\/(\d+)\/?$/)?.[1];
    return id ? `id:${id}` : `url:${url.hostname.toLowerCase()}${url.pathname.replace(/\/$/, "")}`;
  } catch {
    return `stable:${[listing.title, listing.location, listing.price, listing.area].map((v) => fold(v ?? "")).join("|")}`;
  }
}

export const urlKey = (url: string): string =>
  stableKey({ listingId: "", url, title: "", location: "", price: "", area: "" });
export const dedupeListings = <T extends Keyable>(items: T[]): T[] => [
  ...new Map(items.map((item) => [stableKey(item), item])).values(),
];

/** A település / városrész egyezik-e (üres adat nem zár ki). */
export function locationOk(
  listing: { location: string },
  criteria: Pick<BusinessCriteria, "city" | "district">,
): boolean {
  const location = fold(listing.location);
  const city = fold(criteria.city);
  const district = fold(criteria.district);
  return !(
    (location && city && !location.startsWith(city)) ||
    (location && district && !location.includes(district))
  );
}

/** Kártyák szétválogatása: üzleti, bizonytalan; a magán és a saját (már ismert) hirdetések kiszűrve, számolva. */
export function partitionBusiness(
  listings: BusinessListing[],
  criteria: BusinessCriteria,
  ownKeys: Set<string>,
) {
  const business: BusinessListing[] = [];
  const unknown: BusinessListing[] = [];
  let privateExcluded = 0;
  let ownListingsExcluded = 0;
  for (const listing of dedupeListings(listings)) {
    if (
      !locationOk(listing, criteria) ||
      compareRooms(listingRooms(listing), criteria.roomCount).status === "mismatch"
    )
      continue;
    if (ownKeys.has(stableKey(listing))) {
      ownListingsExcluded++;
      continue;
    }
    if (listing.advertiser === "private") {
      privateExcluded++;
      continue;
    }
    (listing.advertiser === "business" ? business : unknown).push(listing);
  }
  return { business, unknown, privateExcluded, ownListingsExcluded };
}

/** A részletes oldal szövegéből a hirdető típusa. */
export function advertiserFromDetail(markdown: string): CardAdvertiser {
  const t = fold(markdown);
  return ["maganszemely", "maganhirdeto", "tulajdonostol"].some((w) => t.includes(w))
    ? "private"
    : [
          "iroda osszes hirdetese",
          "referens osszes hirdetese",
          "ingatlaniroda",
          "kozvetito iroda",
          "partner ingatlan com",
        ].some((w) => t.includes(w))
      ? "business"
      : "unknown";
}

/** Egy keresésben legfeljebb ennyi bizonytalan hirdetésnél kérünk fizetős részletes oldalt. */
export const MAX_UNCERTAIN_DETAILS = 12;
export const firstUncertain = <T>(items: T[]): T[] => items.slice(0, MAX_UNCERTAIN_DETAILS);
