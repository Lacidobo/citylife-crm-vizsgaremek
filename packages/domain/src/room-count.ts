// Szobaszám-értelmezés: "2 + 1 fél" → 3, "3 szoba" → 3; minimum-összevetés.
const safe = (n: number): number | null => (Number.isSafeInteger(n) && n >= 0 ? n : null);

/** Egész szobaszám a szövegből ("3", "3 szoba", "2 + 1 fél szoba"), különben null. */
export function parseRoomCount(value: unknown): number | null {
  if (typeof value === "number") return safe(value);
  if (typeof value !== "string") return null;
  const text = value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
  const withHalf = text.match(
    /^(\d+)\s*(?:szoba\s*)?\+\s*(\d+)\s*fel(?:szoba| szoba)?(?:\s+szoba)?$/,
  );
  if (withHalf) return safe(Number(withHalf[1]) + Number(withHalf[2]));
  const plain = text.match(/^(\d+)(?:\s*szoba)?$/);
  return plain ? safe(Number(plain[1])) : null;
}

export interface RoomParts {
  total?: unknown;
  whole?: unknown;
  half?: unknown;
}

export function totalRooms({ total, whole, half }: RoomParts = {}): number | null {
  if (total != null && total !== "") return parseRoomCount(total);
  const w = parseRoomCount(whole);
  const h = parseRoomCount(half);
  return w !== null && h !== null ? safe(w + h) : null;
}

export type RoomStatus = "not-required" | "unknown" | "match" | "mismatch";

export function compareRooms(actual: unknown, minimum: unknown) {
  const a = parseRoomCount(actual);
  const m = parseRoomCount(minimum);
  const status: RoomStatus =
    minimum == null || (typeof minimum === "string" && minimum.trim() === "")
      ? "not-required"
      : m === null || a === null
        ? "unknown"
        : a >= m
          ? "match"
          : "mismatch";
  return { actual: a, minimum: m, status };
}

/** Érvényes-e a megadott minimum (üres vagy nemnegatív egész). */
export function isValidMinimumRooms(value: unknown): boolean {
  return (
    value === "" ||
    value == null ||
    (/^(?:0|[1-9]\d*)$/.test(String(value)) && parseRoomCount(String(value)) !== null)
  );
}

export function describeRooms(actual: unknown, minimum: unknown): string {
  const c = compareRooms(actual, minimum);
  if (c.status === "not-required") return "";
  if (c.status === "unknown") return "Szobaszám: nem ellenőrizhető.";
  return `Szobaszám: ${c.actual}; minimum: ${c.minimum} (${c.status === "match" ? "megfelel" : "nem felel meg"}).`;
}

export interface RoomListing {
  rooms?: unknown;
  roomCount?: unknown;
}

export function listingRooms(listing: RoomListing): number | null {
  return totalRooms({
    total:
      listing.rooms !== undefined && listing.rooms !== null && listing.rooms !== ""
        ? listing.rooms
        : listing.roomCount,
  });
}

export function partitionByRooms<T extends RoomListing>(listings: T[], minimum: unknown) {
  const matches: T[] = [];
  const unknown: T[] = [];
  const mismatches: T[] = [];
  for (const listing of listings) {
    const status = compareRooms(listingRooms(listing), minimum).status;
    (status === "unknown" ? unknown : status === "mismatch" ? mismatches : matches).push(listing);
  }
  return { matches, unknown, mismatches };
}
