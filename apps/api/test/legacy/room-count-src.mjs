// Canonical room count: each whole or half room is one room. Never infer bedrooms/living rooms.
const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
export function normalizeRoomCount(value) {
  if (typeof value === 'number') return integer(value);
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  const split = text.match(/^(\d+)\s*(?:szoba\s*)?\+\s*(\d+)\s*fel(?:szoba| szoba)?(?:\s+szoba)?$/);
  if (split) return integer(Number(split[1]) + Number(split[2]));
  const total = text.match(/^(\d+)(?:\s*szoba)?$/);
  return total ? integer(Number(total[1])) : null;
}
// Explicit adapter: an already aggregated total wins; components are never added twice.
export function roomCountFromSource({total, whole, half} = {}) {
  if (total !== undefined && total !== null && total !== '') return normalizeRoomCount(total);
  const a = normalizeRoomCount(whole), b = normalizeRoomCount(half);
  return a !== null && b !== null ? integer(a + b) : null;
}
export function compareRoomCount(property, minimum) {
  const actual = normalizeRoomCount(property), required = normalizeRoomCount(minimum);
  const absent = minimum === null || minimum === undefined || typeof minimum === 'string' && minimum.trim() === '';
  return {actual, minimum: required, status: absent ? 'not-required' : required === null || actual === null ? 'unknown' : actual >= required ? 'match' : 'mismatch'};
}
export function validMinimumRoomInput(value) {
  return value === '' || value === null || value === undefined || /^(?:0|[1-9]\d*)$/.test(String(value)) && normalizeRoomCount(String(value)) !== null;
}
export function roomCountExplanation(property, minimum) {
  const result = compareRoomCount(property, minimum);
  if (result.status === 'not-required') return '';
  if (result.status === 'unknown') return 'Szobaszám: nem ellenőrizhető.';
  return `Szobaszám: ${result.actual}; minimum: ${result.minimum} (${result.status === 'match' ? 'megfelel' : 'nem felel meg'}).`;
}
// Cached source cards retain the raw room text: re-normalize it without rewriting the cache.
export function listingRoomCount(listing) {
  return roomCountFromSource({total: listing.rooms !== undefined && listing.rooms !== null && listing.rooms !== '' ? listing.rooms : listing.roomCount});
}
export function partitionRoomCounts(listings, minimum) {
  const matches = [], unknown = [], mismatches = [];
  for (const listing of listings) {
    const status = compareRoomCount(listingRoomCount(listing), minimum).status;
    (status === 'unknown' ? unknown : status === 'mismatch' ? mismatches : matches).push(listing);
  }
  return {matches, unknown, mismatches};
}
