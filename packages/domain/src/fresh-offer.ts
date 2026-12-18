// Fresh Meat ügyfél-ajánlat (PDF-adatok) és az ügyfél-adatok normalizálása. A régi fresh-meat-offer.mjs /
// fresh-meat-customers.mjs tiszta részének portja. A felelős hivatalos telefonszáma az adatbázisból jön.
import {
  FRESH_TYPES,
  FreshError,
  type FreshProperty,
  numberValue,
  positive,
  roomSummary,
} from "./fresh-meat";

const text = (value: unknown): string =>
  typeof value === "string" && !/^(null|undefined|nan)$/i.test(value.trim()) ? value.trim() : "";
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const numberFormat = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 20 });
const formatted = (value: unknown): string =>
  number(value) === null ? "" : numberFormat.format(value as number).replace(/[  ]/g, " ");

export interface OfficialContactUser {
  name?: string | null;
  email?: string | null;
  officialPhone?: string | null;
}

/** A felelős hivatalos kapcsolattartója; telefonszám nélkül 409 (`CONTACT_PHONE_UNCONFIGURED`). */
export function officialContact(user: OfficialContactUser | null | undefined) {
  const phone = user?.officialPhone?.trim();
  if (!phone) {
    throw new FreshError(
      409,
      "A felelőshöz nincs hivatalos kapcsolattartói telefonszám beállítva. Kérd az adminisztrátor segítségét.",
    ).withCode("CONTACT_PHONE_UNCONFIGURED");
  }
  return { name: String(user?.name ?? "").trim(), email: String(user?.email ?? "").trim(), phone };
}

/** Az ügyfélnek szánt ajánlat: kifejezett vetület, a tárolt JSON-t soha nem szórjuk szét. */
export function freshCustomerOffer(
  p: FreshProperty,
  id: number,
  manager: OfficialContactUser,
  photo: { id: string } | null,
) {
  const amount = number(p.price);
  // A milliós egységből váltott ár egész forint: a lebegőpontos maradék (pl. 64,9 → 64 900 000,0000001)
  // nem kerülhet az ügyfélnek szánt ajánlatra.
  const price =
    amount === null
      ? ""
      : `${formatted(Math.round(amount * (p.priceUnit === "million" ? 1_000_000 : 1)))} Ft`;
  const yesNo = (v: unknown) => (v === "yes" ? "Van" : v === "no" ? "Nincs" : "");
  return {
    offerCode: `FM-${String(positive(id)).padStart(4, "0")}`,
    city: text(p.city),
    district: text(p.district),
    // A Fresh Meat cím teljes/belső cím, nem a Fantom kurált részleges címe.
    addressPartial: "",
    propertyType: text(p.propertyType),
    transactionType: p.transaction === "rent" ? "rent" : "sale",
    price,
    area: formatted(p.area),
    roomCount: formatted(roomSummary(p).total),
    lotArea: formatted(p.plotArea),
    floor: text(p.floor),
    lift: yesNo(p.features?.elevator),
    // Az erkélynek nincs területe: négyzetmétert nem találunk ki.
    balconyTerrace: yesNo(p.features?.balcony),
    garageParking: yesNo(p.features?.parking),
    condition: text(p.condition),
    heating: "",
    description: text(p.description).slice(0, 700),
    imageUrl: photo ? `/api/fresh-meat/photo/${photo.id}` : "",
    contact: officialContact(manager),
  };
}

/** A PDF-hez csak négy mező kötelező: típus, település, irányár, alapterület. */
export function validateOfferMinimum(raw: unknown): FreshProperty {
  const p: FreshProperty =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as FreshProperty) : {};
  const missing: string[] = [];
  if (typeof p.propertyType !== "string" || !FRESH_TYPES.includes(p.propertyType.trim()))
    missing.push("Ingatlantípus");
  if (
    typeof p.city !== "string" ||
    !p.city.trim() ||
    p.city.trim().length > 120 ||
    /^(null|undefined|nan)$/i.test(p.city.trim())
  )
    missing.push("Település");
  const price = numberValue(p.price);
  const area = numberValue(p.area);
  const priceUnit = p.priceUnit || (p.transaction === "rent" ? "huf" : "million");
  if (price === null || price <= 0 || price > 1e12 || !["million", "huf"].includes(priceUnit))
    missing.push("Irányár");
  if (area === null || area <= 0 || area > 1e12) missing.push("Alapterület");
  if (missing.length)
    throw new FreshError(
      422,
      `Hiányzó vagy érvénytelen kötelező adat: ${missing.join(", ")}.`,
    ).withFields(missing);
  return { ...p, propertyType: p.propertyType.trim(), city: p.city.trim(), price, priceUnit, area };
}

// --- Ügyfél-adatok ----------------------------------------------------------------------------

/** Telefonszám egységesítése: 00 → +, 06 → +36, 36 → +36 (nem érvényesít). */
export function normalizeFreshPhone(value: unknown = ""): string {
  let s = String(value)
    .trim()
    .replace(/[\s().-]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (s.startsWith("06")) s = `+36${s.slice(2)}`;
  else if (s.startsWith("36")) s = `+${s}`;
  return s;
}

export const normalizeFreshEmail = (value: unknown): string =>
  String(value || "")
    .trim()
    .toLowerCase();

/** Az ügyfél vásárlói igénye kitöltött-e (legalább egy keresési mező; az ingatlantípus nem kötelező). */
export function profileReady(lead: Record<string, unknown>): boolean {
  const filled = (value: unknown) => String(value ?? "").trim() !== "";
  return Boolean(
    ["city", "location", "min_budget", "max_budget", "budget", "min_area", "room_count"].some((k) =>
      filled(lead[k]),
    ),
  );
}
