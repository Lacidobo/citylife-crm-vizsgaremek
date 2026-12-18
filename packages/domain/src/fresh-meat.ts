// Fresh Meat: friss, még nem hirdetett ingatlanok gyors összevetése az ügyféligényekkel. Tiszta logika:
// ingatlanadatlap-ellenőrzés, ár- és típuskezelés, ügyféligény-összehasonlítás, értesítési tervek.
// A régi fresh-meat-domain.mjs portja (paritás-teszt: test/fresh-meat.parity.test.ts).
import { compareRooms, parseRoomCount } from "./room-count";

export class FreshError extends Error {
  [key: string]: any;
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }

  /** Géppel olvasható hibakód a válaszhoz (pl. CONTACT_PHONE_UNCONFIGURED). */
  withCode(code: string): this {
    this.code = code;
    return this;
  }

  /** A hibás mezők listája a válaszhoz. */
  withFields(fields: string[]): this {
    this.fields = fields;
    return this;
  }
}

/** Alapértelmezett "főnök" azonosító: neki mindig van hozzáférése, és neki megy az üzenet "boss-only" módban. */
export const BOSS_ID = "szilagyi-laszlo";

export interface FreshConfig {
  enabled: boolean;
  userIds: string[];
  notifications: "lead-owner" | "boss-only" | "preview";
}

/**
 * A `fresh_meat` kapcsoló a CRM_FEATURE_FLAGS-ból; hibás konfiguráció esetén kikapcsolt.
 * Eltérés a régi rendszertől: az admin felületen kijelölt felhasználó hozzáfér (a régi a
 * `colleagueAccess` nélkül csak a vezetőt engedte). A `colleagueAccess` már csak a
 * `lead-owner` értesítési módot nyitja meg. A `boss` paraméter a hívók miatt marad.
 */
export function freshConfig(
  env: { CRM_FEATURE_FLAGS?: string },
  boss: string = BOSS_ID,
): FreshConfig {
  try {
    const flag = JSON.parse(env.CRM_FEATURE_FLAGS || "{}").fresh_meat;
    return {
      enabled: flag?.enabled === true,
      userIds: Array.isArray(flag?.userIds)
        ? flag.userIds.filter((id: unknown) => typeof id === "string")
        : [],
      notifications:
        flag?.colleagueAccess === true && flag.notifications === "lead-owner"
          ? "lead-owner"
          : flag?.notifications === "boss-only"
            ? "boss-only"
            : "preview",
    };
  } catch {
    return { enabled: false, userIds: [], notifications: "preview" };
  }
}

export function requireFresh(
  viewer: { id?: string } | null | undefined,
  env: { CRM_FEATURE_FLAGS?: string },
  boss: string = BOSS_ID,
): FreshConfig {
  const config = freshConfig(env, boss);
  if (!config.enabled || !viewer?.id || !config.userIds.includes(viewer.id))
    throw new FreshError(403, "A Fresh Meat tesztfunkció nem elérhető a fiókodban.");
  return config;
}

export function positive(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1)
    throw new FreshError(400, "Érvénytelen azonosító.");
  return value as number;
}

export const folded = (value: unknown): string =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export const FRESH_TYPES = [
  "Lakás",
  "Ház",
  "Telek",
  "Garázs",
  "Nyaraló",
  "Iroda",
  "Üzlethelyiség",
  "Vendéglátás",
  "Raktár",
  "Ipari",
  "Mezőgazdasági",
  "Fejlesztési terület",
  "Intézmény",
];
const typeAliases: Record<string, string> = {
  lakas: "Lakás",
  "tegla lakas": "Lakás",
  "panel lakas": "Lakás",
  apartman: "Lakás",
  haz: "Ház",
  "csaladi haz": "Ház",
  ikerhaz: "Ház",
  sorhaz: "Ház",
  telek: "Telek",
  "epitesi telek": "Telek",
  garazs: "Garázs",
  nyaralo: "Nyaraló",
  iroda: "Iroda",
  uzlethelyiseg: "Üzlethelyiség",
  vendeglatas: "Vendéglátás",
  raktar: "Raktár",
  ipari: "Ipari",
  "ipari ingatlan": "Ipari",
  mezogazdasagi: "Mezőgazdasági",
  "fejlesztesi terulet": "Fejlesztési terület",
  intezmeny: "Intézmény",
};
export const canonicalType = (value: unknown): string | null => typeAliases[folded(value)] || null;

export function numberValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Összeg millió forintban. Devizát nem fogad el (null); 100 000 felett forintnak, alatta milliónak veszi. */
export function money(value: unknown, unit = "million"): number | null {
  if (value === null || value === undefined || value === "") return null;
  const text = folded(value);
  if (/eur|usd|euro|dollar/.test(text)) return null;
  const stripped = text.replace(/millio(?: forint)?|m\s*ft|huf|forint|ft/g, "").trim();
  const n = numberValue(stripped);
  if (n === null) return null;
  if (/millio|m\s*ft/.test(text)) return n;
  if (/huf|forint|ft/.test(text) || unit === "huf" || n >= 100000) return n / 1_000_000;
  return n;
}

export interface LeadRow {
  [column: string]: any;
}

export interface BudgetRange {
  min: number | null;
  max: number | null;
  invalid?: boolean;
}

/** Az ügyfél árkerete: előbb a min/max mezők, különben a szabad szövegű keret ("30-40", "max 50"). */
export function budgetRange(lead: LeadRow): BudgetRange {
  let min = money(lead.min_budget);
  let max = money(lead.max_budget);
  if (min !== null || max !== null) {
    if (min !== null && max !== null && min > max) return { min: null, max: null, invalid: true };
    return { min, max };
  }
  const text = folded(lead.budget);
  if (!text) return { min: null, max: null };
  const parts = text.split(/[–—-]/);
  if (parts.length === 2) {
    min = money(parts[0]);
    max = money(parts[1]);
    if (min !== null && max !== null && min <= max) return { min, max };
  }
  max = money(
    text.replace(/^(legfeljebb|maximum|max\.?|akár|akar)\s*/, "").replace(/\s*(alatt|ig)$/, ""),
  );
  return { min: null, max };
}

export interface FreshProperty {
  [key: string]: any;
}

const textFields: Record<string, number> = {
  title: 160,
  propertyType: 60,
  propertySubtype: 80,
  city: 120,
  district: 160,
  condition: 100,
  note: 3000,
  ownerId: 80,
  listingUrl: 500,
  address: 300,
  floor: 80,
  description: 5000,
  sellerName: 160,
  sellerPhone: 50,
  sellerEmail: 254,
};
const numberFields = ["price", "area", "plotArea", "rooms", "bedrooms"];

/** A kliens ingatlanadatlapjának szigorú ellenőrzése és normalizálása. */
export function validateProperty(raw: unknown): FreshProperty {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new FreshError(400, "Hibás ingatlanadatlap.");
  const input = raw as Record<string, any>;
  const p: FreshProperty = {};
  for (const [key, max] of Object.entries(textFields)) {
    if (input[key] !== undefined && typeof input[key] !== "string")
      throw new FreshError(400, `Hibás mező: ${key}`);
    p[key] = (input[key] || "").trim();
    if (p[key].length > max) throw new FreshError(400, `Túl hosszú mező: ${key}`);
  }
  for (const key of numberFields) {
    p[key] = numberValue(input[key]);
    if (input[key] !== undefined && input[key] !== null && input[key] !== "" && p[key] === null)
      throw new FreshError(400, `Adj meg pozitív számot: ${key}`);
    if (
      p[key] !== null &&
      (p[key] < (["bedrooms", "rooms"].includes(key) ? 0 : Number.MIN_VALUE) || p[key] > 1e12)
    )
      throw new FreshError(400, `Érvénytelen érték: ${key}`);
  }
  if (p.bedrooms !== null && (!Number.isInteger(p.bedrooms) || p.bedrooms > 100))
    throw new FreshError(400, "A hálószobák száma 0 és 100 közötti egész szám lehet.");
  if (p.propertyType && !FRESH_TYPES.includes(p.propertyType))
    throw new FreshError(400, "Ismeretlen ingatlantípus.");
  p.transaction = input.transaction || "sale";
  if (!["sale", "rent"].includes(p.transaction))
    throw new FreshError(400, "Válassz eladást vagy bérbeadást.");
  p.priceUnit = input.priceUnit || (p.transaction === "rent" ? "huf" : "million");
  if (!["huf", "million"].includes(p.priceUnit)) throw new FreshError(400, "Hibás áregység.");
  p.features = {};
  if (input.features !== undefined) {
    if (!input.features || typeof input.features !== "object" || Array.isArray(input.features))
      throw new FreshError(400, "Hibás jellemzők.");
    for (const key of ["elevator", "balcony", "garden", "parking", "livingRoom"]) {
      if (
        input.features[key] !== undefined &&
        !["yes", "no", "unknown"].includes(input.features[key])
      )
        throw new FreshError(400, `Hibás jellemző: ${key}`);
      p.features[key] = input.features[key] || "unknown";
    }
  }
  if (p.listingUrl) {
    let url: URL;
    try {
      url = new URL(p.listingUrl);
    } catch {
      throw new FreshError(400, "Hibás ingatlan.com hivatkozás.");
    }
    if (
      url.protocol !== "https:" ||
      !["ingatlan.com", "www.ingatlan.com"].includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new FreshError(400, "HTTPS ingatlan.com hivatkozást adj meg.");
  }
  if (p.sellerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.sellerEmail))
    throw new FreshError(400, "Hibás tulajdonosi e-mail-cím.");
  if (
    p.sellerPhone &&
    (!/^[+\d\s().-]{6,50}$/.test(p.sellerPhone) ||
      !/^\+?\d{6,15}$/.test(p.sellerPhone.replace(/[\s().-]/g, "")))
  )
    throw new FreshError(400, "Hibás tulajdonosi telefonszám.");
  p.title = p.title || [p.propertyType || "Új ingatlan", p.city].filter(Boolean).join(" – ");
  return p;
}

/** Hány keresést érdemben használható adatot adott meg (jellemzők közül csak az ismertek, a nappali nem számít). */
export function givenCount(p: FreshProperty): number {
  return (
    [
      "propertyType",
      "propertySubtype",
      "city",
      "district",
      "condition",
      "price",
      "area",
      "plotArea",
      "rooms",
    ].filter((key) =>
      key === "rooms"
        ? parseRoomCount(p.rooms) !== null
        : p[key] !== null && p[key] !== undefined && p[key] !== "",
    ).length +
    Object.entries(p.features || {}).filter(
      ([key, value]) => key !== "livingRoom" && value !== "unknown",
    ).length
  );
}

export function requireSearch(p: FreshProperty): void {
  if (givenCount(p) < 2)
    throw new FreshError(400, "Legalább két ingatlanadatot adj meg a kereséshez.");
}

export const canPair = (
  viewer: { id: string; canViewAll?: boolean; isBoss?: boolean },
  lead: { owner_id: string; shared_customer_id?: number | null },
): boolean =>
  viewer.id === lead.owner_id ||
  (lead.shared_customer_id ? (viewer.isBoss ?? viewer.id === BOSS_ID) : viewer.canViewAll === true);

export function roomSummary(p: FreshProperty) {
  const total = parseRoomCount(p.rooms);
  return {
    legacy: total,
    derived: null,
    conflict: false,
    total,
    source: total === null ? "unknown" : "stored-total",
  };
}

const closeReasonLabels: Record<string, string> = {
  bought_from_us: "Tőlünk vásárolt",
  bought_elsewhere: "Mástól vásárolt",
  no_longer_buying: "Már nem akar vásárolni",
  do_not_contact: "Kéri, hogy ne keressük",
  no_match: "Nem találtunk megfelelő ingatlant",
  other: "Egyéb ok",
};

/** Egy ingatlan összevetése egy ügyféligénnyel: egyező / eltérő / ismeretlen szempontok, pontszám, figyelmeztetések. */
export function compare(p: FreshProperty, l: LeadRow, now: number = Date.now()) {
  const matched: string[] = [];
  const different: { label: string; hard: boolean }[] = [];
  const unknown: string[] = [];
  let weight = 0;
  let checked = 0;
  function check(
    label: string,
    a: any,
    b: any,
    test: (a: any, b: any) => boolean,
    points = 1,
    hard = true,
  ) {
    if (a === null || a === undefined || a === "") {
      unknown.push(`${label}: hiányzó ingatlanadat`);
      return;
    }
    if (b === null || b === undefined || b === "") {
      unknown.push(`${label}: ismeretlen ügyféligény`);
      return;
    }
    checked++;
    if (test(a, b)) {
      matched.push(label);
      weight += points;
    } else different.push({ label, hard });
  }
  check(
    "Ingatlantípus",
    canonicalType(p.propertyType),
    canonicalType(l.property_type),
    (a, b) => a === b,
    3,
  );
  check("Altípus", p.propertySubtype, folded(l.property_subtype), (a, b) => folded(a) === b, 1);
  const budget = budgetRange(l);
  const price = money(p.price, p.priceUnit);
  check(
    "Árkeret",
    price,
    budget.min !== null || budget.max !== null ? budget : null,
    (a, b) => (b.min === null || a >= b.min) && (b.max === null || a <= b.max),
    3,
  );
  check(
    "Település",
    p.city,
    l.city || (l.location && !/[;,/]/.test(l.location) ? l.location : ""),
    (a, b) => folded(a) === folded(b),
    2,
  );
  const district = folded(l.district);
  check(
    "Városrész",
    p.district,
    /^(egesz telepules|mindegy|barmely|osszes)$/.test(district) ? "*" : district,
    (a, b) => b === "*" || folded(a) === b,
    1,
  );
  check("Alapterület", p.area, numberValue(l.min_area), (a, b) => a >= b, 2);
  const roomInfo = roomSummary(p);
  check(
    "Szobaszám (minimum)",
    roomInfo.total,
    parseRoomCount(l.room_count),
    (a, b) => compareRooms(a, b).status === "match",
    1,
  );
  if (
    roomInfo.total !== null &&
    parseRoomCount(l.room_count) !== null &&
    roomInfo.total >= (parseRoomCount(l.room_count) as number)
  ) {
    matched[matched.length - 1] =
      `Szobaszám: ${roomInfo.total} ≥ minimum ${parseRoomCount(l.room_count)}`;
  }
  check("Állapot", p.condition, l.condition, (a, b) => folded(a) === folded(b), 1);
  // A CRM-ben nincs strukturált tranzakció- / telekkritérium: a hallgatásból nem következtetünk.
  unknown.push("Eladás/bérbeadás: az ügyféligényben nincs külön mező");
  if (p.plotArea !== null && p.plotArea !== undefined)
    unknown.push("Telekméret: az ügyféligényben nincs külön mező");
  for (const [column, key, label] of [
    ["elevator_required", "elevator", "Lift"],
    ["balcony_required", "balcony", "Erkély"],
  ] as const) {
    if (l[column] === 1 || l[column] === true) {
      const value = p.features?.[key];
      check(label, value === "unknown" ? null : value, "yes", (a, b) => a === b, 1);
    }
  }
  if (l.required_conditions?.trim())
    unknown.push(`Kötelező szöveges feltételek: ${l.required_conditions}`);
  if (l.preferred_conditions?.trim())
    unknown.push(`Előnyben részesített feltételek: ${l.preferred_conditions}`);
  if (l.floor_preference?.trim()) unknown.push(`Emelet: ${l.floor_preference}`);
  const warnings: string[] = [];
  const restricted = l.closed_reason === "do_not_contact";
  if (restricted) warnings.push("Kéri, hogy ne keressük – kapcsolatfelvétel tilos.");
  if (l.status === "closed") warnings.push("Lezárt ügyfél – az igényt újra kell egyeztetni.");
  const age = Date.parse(l.updated_at || l.created_at || "");
  if (!Number.isFinite(age) || now - age > 180 * 86_400_000)
    warnings.push("Az igény frissessége nem igazolt (180 nap).");
  if (budget.invalid) warnings.push("Ellentmondó árkeret.");
  const eligible = !different.some((c) => c.hard) && matched.length > 0;
  return {
    criteria: {
      type: l.property_type,
      subtype: l.property_subtype,
      city: l.city,
      district: l.district,
      budget: l.budget,
      minBudget: l.min_budget,
      maxBudget: l.max_budget,
      minArea: l.min_area,
      rooms: l.room_count,
      bedrooms: l.bedroom_count,
      livingRoom: l.living_room_required,
      floor: l.floor_preference,
      condition: l.condition,
      required: l.required_conditions,
      preferred: l.preferred_conditions,
      elevator: l.elevator_required,
      balcony: l.balcony_required,
    },
    leadId: l.id,
    name: l.name,
    ownerId: l.owner_id,
    ownerName: l.owner_name,
    status: l.status,
    closedReason: l.closed_reason || "",
    closedReasonLabel: closeReasonLabels[l.closed_reason] || l.closed_reason || "",
    closedAt: l.closed_at || "",
    matched,
    different: different.map((c) => c.label),
    unknown,
    checked,
    score: Math.min(95, Math.round((100 * weight) / 18)),
    eligible,
    restricted,
    warnings,
    assessment: checked < 5 ? "Részleges egyezés" : "Ellenőrzött egyezés",
  };
}

export type Comparison = ReturnType<typeof compare>;

/** Óvatos SQL-előszűrő: csak az egyértelműen eltérő, ismert típusú ügyfeleket zárja ki. */
export function prefilter(p: FreshProperty): { sql: string; params: string[] } {
  if (!p.propertyType) return { sql: "1=1", params: [] };
  return {
    sql: `(property_type IS NULL OR property_type NOT IN (${FRESH_TYPES.map(() => "?").join(",")}) OR property_type=?)`,
    params: [...FRESH_TYPES, p.propertyType],
  };
}

/** Automatikus értesítési tervek: ügyfél-felelősönként egy, az ellenőrzött egyezésekről. */
export function notificationPlans(
  p: FreshProperty,
  matches: Comparison[],
  actor: { id: string; name: string },
) {
  const groups = new Map<string, Comparison[]>();
  for (const m of matches.filter(
    (m) => m.eligible && !m.restricted && m.status !== "closed" && m.checked >= 2,
  )) {
    if (!groups.has(m.ownerId)) groups.set(m.ownerId, []);
    groups.get(m.ownerId)?.push(m);
  }
  return [...groups].map(([recipient, rows]) => ({
    recipient,
    kind: "fresh_meat_auto",
    dedupeKey: `fresh:auto:${p.id}:${p.revision}:${recipient}`,
    title: "Új Fresh Meat ingatlan",
    body: `${p.title}: ${rows.length} ügyfél részleges vagy ellenőrzött egyezése.`,
    leadIds: rows.map((m) => m.leadId),
    url: `/fresh-meat?property=${p.id}`,
    actorId: actor.id,
    actorName: actor.name,
  }));
}
