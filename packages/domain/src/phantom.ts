// "Fantom" ingatlanok: belső, nyilvánosan nem hirdethető kínálat. Tiszta logika: input-tisztítás,
// aktiválási feltételek, ügyféligényhez illesztés, DTO. A régi server-CY9MRaRb.js portja.

import { parseNumber } from "./ingatlan";
import { normalizePropertyType } from "./property-types";
import { compareRooms, describeRooms } from "./room-count";
import { fold, isValidEmail } from "./text";

export const PHANTOM_STATUSES = ["draft", "active", "paused", "sold", "archived"] as const;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const STALE_AFTER_DAYS = 30;

export interface PhantomRow {
  id: number;
  internalCode: string;
  city: string;
  district: string;
  addressPartial: string;
  propertyType: string;
  transactionType: string;
  price: string;
  area: string;
  roomCount: string;
  shortDescription: string;
  lotArea: string;
  floor: string;
  lift: string;
  balconyTerrace: string;
  garageParking: string;
  condition: string;
  heating: string;
  otherParameters: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail: string;
  internalNote: string;
  status: string;
  imageObjectKey: string;
  imageFileName: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedByInitials: string;
  managedById: string;
  managedByName: string;
  managedByInitials: string;
  updatedById: string;
  updatedByName: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type PhantomInput = Record<string, unknown>;

/** Aktiváláshoz hiányzó kötelező adat leírása; üres szöveg, ha aktiválható. */
export function activationError(input: {
  city: string;
  propertyType: string;
  transactionType: string;
}): string {
  if (!input.city.trim()) return "Aktiváláshoz add meg a települést.";
  if (!input.propertyType.trim()) return "Aktiváláshoz add meg az ingatlantípust.";
  if (input.transactionType !== "sale" && input.transactionType !== "rent") {
    return "Aktiváláshoz válaszd ki, hogy az ingatlan eladó vagy kiadó.";
  }
  return "";
}

export const isPhantomActive = (status: string): boolean => status === "active";

export function assertPhantomActivatable(input: {
  city: string;
  propertyType: string;
  transactionType: string;
}): void {
  const message = activationError(input);
  if (message) throw new Error(message);
}

/** Ár millió forintban: "45 M", "45000000" → 45; a 100 000 feletti számot forintnak veszi. */
export function phantomPriceMillions(value: string): number | null {
  const n = parseNumber(value);
  return n === null ? null : /\b(?:m|millio|millió)\b/i.test(value) ? n : n >= 1e5 ? n / 1e6 : n;
}

/** Az ügyfél megkeresési oka alapján bérlet vagy vétel. */
export function transactionTypeOf(lead: { inquiryReason: string }): "rent" | "sale" {
  const t = fold(lead.inquiryReason);
  return ["kiado", "berlet", "berel", "berbe", "kiadas"].some((word) => t.includes(word))
    ? "rent"
    : "sale";
}

/** Laza szöveges egyezés: bármelyik oldal üres, egyenlő vagy tartalmazza a másikat. */
export function looseMatch(a: string, b: string): boolean {
  const x = fold(a);
  const y = fold(b);
  return !y || x === y || x.includes(y) || y.includes(x);
}

export interface PhantomMatchInput {
  status: string;
  city: string;
  district: string;
  transactionType: string;
  propertyType: string;
  price: string;
  area: string;
  roomCount: string;
  condition: string;
}

export interface LeadForPhantom {
  inquiryReason: string;
  city: string;
  district: string;
  location: string;
  propertyType: string;
  minBudget: string;
  maxBudget: string;
  budget: string;
  minArea: string;
  roomCount: string;
  condition: string;
}

export function phantomMatchesLead(property: PhantomMatchInput, lead: LeadForPhantom): boolean {
  if (
    property.status !== "active" ||
    !looseMatch(property.city, lead.city || lead.location.split(",")[0] || "") ||
    (lead.district && !looseMatch(property.district, lead.district)) ||
    property.transactionType !== transactionTypeOf(lead)
  ) {
    return false;
  }
  const wanted = normalizePropertyType(lead.propertyType);
  const actual = normalizePropertyType(property.propertyType);
  if (wanted && actual !== wanted) return false;
  const price = phantomPriceMillions(property.price);
  const min = parseNumber(lead.minBudget);
  const max = parseNumber(lead.maxBudget || lead.budget);
  if (
    (min !== null && (price === null || price < min)) ||
    (max !== null && (price === null || price > max))
  )
    return false;
  const area = parseNumber(property.area);
  const minArea = parseNumber(lead.minArea);
  return !(
    (minArea !== null && (area === null || area < minArea)) ||
    compareRooms(property.roomCount, lead.roomCount).status === "mismatch" ||
    (lead.condition && property.condition && !looseMatch(property.condition, lead.condition))
  );
}

export function filterPhantomMatches<T extends PhantomMatchInput>(
  properties: T[],
  lead: LeadForPhantom,
): T[] {
  return properties.filter((p) => phantomMatchesLead(p, lead));
}

export function describePhantomMatch(
  lead: LeadForPhantom,
  property?: Pick<PhantomMatchInput, "roomCount">,
): string {
  const parts = [
    lead.city || lead.location.split(",")[0],
    normalizePropertyType(lead.propertyType),
    lead.maxBudget ? `legfeljebb ${lead.maxBudget} M Ft` : "",
    lead.minArea ? `legalább ${lead.minArea} m²` : "",
    lead.roomCount ? `minimum ${lead.roomCount} szoba` : "",
  ].filter(Boolean);
  if (property) parts.push(describeRooms(property.roomCount, lead.roomCount));
  const partial = property && compareRooms(property.roomCount, lead.roomCount).status === "unknown";
  return `Aktív belső kínálat, amely ${partial ? "részlegesen ellenőrizhető" : "megfelel az ügyféligénynek"}${parts.length ? `: ${parts.join(" · ")}` : ""}.`;
}

/** Az ellenőrzés elavult-e (alapból 30 nap, vagy érvénytelen dátum). */
export function isCheckStale(
  checkedAt: string,
  now: number = Date.now(),
  days: number = STALE_AFTER_DAYS,
): boolean {
  const t = Date.parse(checkedAt);
  return !Number.isFinite(t) || now - t >= days * 24 * 60 * 60 * 1000;
}

/** Szöveg vágása: CRLF → LF, trim, maximum hossz. */
export function clip(value: unknown, max = 500): string {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, max);
}

export const canEditPhantom = (
  actor: { id: string; role: string },
  property: Pick<PhantomRow, "uploadedById" | "managedById">,
): boolean =>
  actor.role === "admin" || actor.id === property.uploadedById || actor.id === property.managedById;

export const phantomImageUrl = (
  property: Pick<PhantomRow, "id" | "imageObjectKey" | "updatedAt">,
): string =>
  property.imageObjectKey
    ? `/api/phantom-properties?mode=image&id=${property.id}&v=${encodeURIComponent(property.updatedAt)}`
    : "";

const TEXT_LIMITS: [string, number][] = [
  ["city", 120],
  ["district", 160],
  ["addressPartial", 240],
  ["propertyType", 100],
  ["price", 100],
  ["area", 80],
  ["roomCount", 60],
  ["shortDescription", 2400],
  ["lotArea", 80],
  ["floor", 80],
  ["lift", 40],
  ["balconyTerrace", 160],
  ["garageParking", 200],
  ["condition", 160],
  ["heating", 160],
  ["otherParameters", 1800],
  ["ownerName", 180],
  ["ownerPhone", 100],
  ["internalNote", 2400],
];

/** A beérkező űrlap tisztítása; piszkozatnál a kötelező mezők nem kötelezők. */
export function sanitizePhantomInput(input: PhantomInput, draft = false) {
  const transactionType = clip(input.transactionType, 20);
  const status = draft ? "draft" : clip(input.status, 20);
  const ownerEmail = clip(input.ownerEmail, 180).toLowerCase();
  if (!draft && ownerEmail && !isValidEmail(ownerEmail))
    throw new Error("A tulajdonos e-mail-címének formátuma hibás.");
  if (!draft && transactionType !== "sale" && transactionType !== "rent")
    throw new Error("Válaszd ki, hogy az ingatlan eladó vagy kiadó.");
  if (!draft && !(PHANTOM_STATUSES as readonly string[]).includes(status))
    throw new Error("Érvénytelen fantom ingatlan státusz.");
  const out: Record<string, string> = Object.fromEntries(
    TEXT_LIMITS.map(([key, max]) => [key, clip(input[key], max)]),
  );
  const clean = { ...out, transactionType, ownerEmail, status } as Record<string, string> & {
    city: string;
    propertyType: string;
    transactionType: string;
    ownerEmail: string;
    status: string;
  };
  if (!draft && !clean.city) throw new Error("A település megadása kötelező.");
  if (!draft && !clean.propertyType) throw new Error("Az ingatlantípus megadása kötelező.");
  return clean;
}

/** Egy fantom ingatlan a felület számára: `canEdit` és `needsCheck` mezőkkel. */
export function phantomToDto(
  property: PhantomRow,
  actor: { id: string; role: string },
  now: number = Date.now(),
) {
  return {
    id: property.id,
    internalCode: property.internalCode,
    city: property.city,
    district: property.district,
    addressPartial: property.addressPartial,
    propertyType: property.propertyType,
    transactionType: property.transactionType,
    price: property.price,
    area: property.area,
    roomCount: property.roomCount,
    shortDescription: property.shortDescription,
    lotArea: property.lotArea,
    floor: property.floor,
    lift: property.lift,
    balconyTerrace: property.balconyTerrace,
    garageParking: property.garageParking,
    condition: property.condition,
    heating: property.heating,
    otherParameters: property.otherParameters,
    ownerName: property.ownerName,
    ownerPhone: property.ownerPhone,
    ownerEmail: property.ownerEmail,
    internalNote: property.internalNote,
    status: property.status,
    imageUrl: phantomImageUrl(property),
    imageFileName: property.imageFileName,
    uploadedById: property.uploadedById,
    uploadedByName: property.uploadedByName,
    uploadedByInitials: property.uploadedByInitials,
    managedById: property.managedById,
    managedByName: property.managedByName,
    managedByInitials: property.managedByInitials,
    updatedById: property.updatedById,
    updatedByName: property.updatedByName,
    lastCheckedAt: property.lastCheckedAt,
    createdAt: property.createdAt,
    updatedAt: property.updatedAt,
    needsCheck: property.status === "active" && isCheckStale(property.lastCheckedAt, now),
    canEdit: canEditPhantom(actor, property),
  };
}
