// Megjelenítési segédek (magyar formátumok). Nincs bennük üzleti logika: az a @crm/domain-ben van.
import { closeReasons, initials as domainInitials, parseSellerDetails } from "@crm/domain";
import type { Lead, LeadNote, PropertyMatch } from "../api/types";

export const initials = (name: string): string => domainInitials(name) || "?";

const MONTHS = [
  "jan.",
  "febr.",
  "márc.",
  "ápr.",
  "máj.",
  "jún.",
  "júl.",
  "aug.",
  "szept.",
  "okt.",
  "nov.",
  "dec.",
];

/** ISO vagy SQLite időbélyeg → Date; érvénytelen értékre `null`. */
export function parseTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const iso = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `2026-11-03` → `nov. 3.`; üres vagy hibás érték: "–". */
export function shortDate(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return "–";
  return `${MONTHS[Number(match[2]) - 1]} ${Number(match[3])}.`;
}

/** Időbélyeg (ISO vagy SQLite) → `2026. 11. 03. 14:05` budapesti idő szerint. */
export function dateTime(value: string | null | undefined): string {
  const date = parseTimestamp(value);
  if (!date) return "–";
  return new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Időbélyeg → `ma 14:05`, `tegnap`, `3 napja`; egy hét után rövid dátum. */
export function relativeTime(value: string | null | undefined, now: Date = new Date()): string {
  const date = parseTimestamp(value);
  if (!date) return "–";
  const mine = todayKey(now);
  const day = dateKey(value);
  if (!day) return "–";
  if (day === mine) {
    const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
    if (minutes < 1) return "most";
    if (minutes < 60) return `${minutes} perce`;
    const hours = Math.floor(minutes / 60);
    return `${hours} órája`;
  }
  const diffDays = Math.round((Date.parse(mine) - Date.parse(day)) / 86_400_000);
  if (diffDays === 1) return "tegnap";
  if (diffDays > 1 && diffDays < 7) return `${diffDays} napja`;
  return shortDate(day);
}

export const todayKey = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(now);

/** Időbélyeg budapesti naptári napja (`YYYY-MM-DD`). */
export function dateKey(value: string | null | undefined): string {
  const date = parseTimestamp(value);
  return date ? todayKey(date) : "";
}

/** Esedékes-e az utánkövetés (mára vagy korábbra szól, és az ügy nyitott). */
export const isDue = (
  lead: Pick<Lead, "status" | "nextFollowUpAt">,
  today: string = todayKey(),
): boolean =>
  lead.status !== "closed" && lead.nextFollowUpAt !== "" && lead.nextFollowUpAt <= today;

/** Késésben van-e (a határidő korábbi, mint a mai nap). */
export const isOverdue = (
  lead: Pick<Lead, "status" | "nextFollowUpAt">,
  today: string = todayKey(),
): boolean => lead.status !== "closed" && lead.nextFollowUpAt !== "" && lead.nextFollowUpAt < today;

export const STATUS_LABEL: Record<string, string> = {
  open: "Nyitott érdeklődő",
  viewing: "Megtekintés",
  follow_up: "Utánkövetés",
  closed: "Lezárt",
};
export const STATUS_TONE: Record<string, string> = {
  open: "chip",
  viewing: "chip chip-gold",
  follow_up: "chip chip-warn",
  closed: "chip chip-neutral",
};

export const MATCH_STATUS_LABEL: Record<string, string> = {
  found: "Talált",
  reviewed: "Átnézve",
  recommended: "Kiajánlva",
  viewing: "Megtekintés",
  follow_up: "Utánkövetés",
  successful: "Sikeres",
  not_relevant: "Nem megfelelő",
};

export const MATCH_STATUS_TONE: Record<string, string> = {
  found: "chip",
  reviewed: "chip chip-neutral",
  recommended: "chip chip-gold",
  viewing: "chip chip-warn",
  follow_up: "chip chip-warn",
  successful: "chip chip-ok",
  not_relevant: "chip chip-neutral",
};

/** A párosított ingatlan forrása a régi matchSourceLabels szerint. */
export const MATCH_SOURCE_LABEL: Record<string, string> = {
  city_life: "City Life kínálata",
  private: "Magánhirdető",
  competitor: "Konkurens iroda",
  phantom: "FANTOM – belső",
};

export const SOURCE_LABEL: Record<string, string> = {
  city_life: "City Life",
  private: "Magánhirdető",
  phantom: "Fantom",
};

export const NOTE_KIND_LABEL: Record<string, string> = {
  note: "Bejegyzés",
  created: "Létrehozva",
  edit: "Módosítás",
  follow_up: "Utánkövetés",
  re_pairing: "Újrapárosítás",
  match: "Párosítás",
  assignment: "Átadás",
  closed: "Lezárás",
  reopened: "Újranyitás",
  viewing_statement: "Nyilatkozat",
  fresh_meat_pair: "Fresh Meat",
};

/** Az idővonal bejegyzés-típusának felirata; ismeretlen típus nem jelenik meg nyers kulcsként. */
export const noteKindLabel = (kind: string): string => NOTE_KIND_LABEL[kind] ?? "Esemény";

export const ROLE_LABEL: Record<string, string> = { admin: "Adminisztrátor", sales: "Értékesítő" };

export function closeReasonLabel(reason: string): string {
  return closeReasons[reason] ?? reason;
}

/** Az ügyféligény árkerete olvasható szövegként (bérlőnél havi bérleti díj ezer forintban). */
export function budgetLabel(
  lead: Pick<Lead, "minBudget" | "maxBudget" | "budget"> & { buyerDeal?: string },
): string {
  const { minBudget, maxBudget, budget } = lead;
  const unit = lead.buyerDeal === "rent" ? "ezer Ft/hó" : "millió forint";
  if (minBudget && maxBudget) return `${minBudget}–${maxBudget} ${unit}`;
  if (maxBudget) return `legfeljebb ${maxBudget} ${unit}`;
  if (minBudget) return `legalább ${minBudget} ${unit}`;
  return budget || "Nincs megadva";
}

/** Az eladó ingatlan ára: irányár millióban, bérbeadásnál havi díj ezer forintban. */
export function askingPriceLabel(seller: { askingPrice: string; dealType?: string }): string {
  if (!seller.askingPrice) return "";
  return seller.dealType === "rent"
    ? `${seller.askingPrice} ezer Ft/hó`
    : `${seller.askingPrice} M Ft`;
}

/** Egy fiók neve és e-mail-címe (a fejlécben és az űrlapokban). */
export function contactLabel(name: string, email: string): string {
  return email ? `${name} · ${email}` : name;
}

/** Egysoros, listába való összefoglaló arról, mit keres az ügyfél (eladónál: mit ad el). */
export function searchSummary(lead: Lead): string {
  if (lead.customerRole === "seller") {
    const seller = parseSellerDetails(lead.sellerDetails);
    const parts = [
      seller?.propertyType,
      seller?.city,
      seller?.district,
      seller && askingPriceLabel(seller),
      seller?.freshMeat && "Fresh Meat",
    ].filter(Boolean);
    const label = seller?.dealType === "rent" ? "Bérbe adja" : "Eladó";
    return `${label}${parts.length ? `: ${parts.join(" · ")}` : ""}`;
  }
  const renting = lead.buyerDeal === "rent";
  const parts = [
    renting && "Bérelne",
    lead.city || lead.location,
    lead.district,
    lead.maxBudget && `max. ${lead.maxBudget} ${renting ? "ezer Ft/hó" : "M Ft"}`,
    lead.roomCount && `${lead.roomCount} szoba`,
  ].filter(Boolean);
  return parts.join(" · ") || "Nincs rögzített igény";
}

/** Ékezet- és kisbetű-független összehasonlítási alak. */
export const foldText = (value: string): string =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Csak számjegyek; a 06… és +36… előtag egymásra is illeszkedik. */
function phoneVariants(phone: string): string[] {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return [];
  if (digits.startsWith("36")) return [digits, `06${digits.slice(2)}`];
  if (digits.startsWith("06")) return [digits, `36${digits.slice(2)}`];
  return [digits];
}

// Belső azonosítók és nyers JSON: ezekre nem keresünk (a JSON-t értelmezve vesszük fel).
const SKIPPED_LEAD_FIELDS = new Set(["ownerId", "createdById", "sellerDetails"]);

const ROLE_SEARCH_LABEL: Record<string, string> = {
  buyer: "Vevő",
  seller: "Eladó",
  both: "Vevő és eladó",
};

/** Az ügyfélhez kapcsolódó sorok, amelyekben szintén keresünk (jegyzetek, párosított ingatlanok). */
export interface LeadSearchRelations {
  notes?: readonly LeadNote[];
  matches?: readonly PropertyMatch[];
}

/**
 * Az ügyfél teljes kereshető szövege (már „foldolva”): minden szöveges mező (leírás, igény,
 * megjegyzések, cím, forrás…), az eladó ingatlan adatai, a feliratok (állapot, szerep, lezárás oka),
 * az idővonal bejegyzései és a párosított ingatlanok adatai.
 */
export function leadSearchText(lead: Lead, related: LeadSearchRelations = {}): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(lead)) {
    if (typeof value === "string" && value && !SKIPPED_LEAD_FIELDS.has(key)) parts.push(value);
  }
  const seller = parseSellerDetails(lead.sellerDetails);
  if (seller) {
    for (const value of Object.values(seller)) if (typeof value === "string") parts.push(value);
    parts.push(seller.dealType === "rent" ? "Bérbe adja bérbeadás" : "Eladja eladás");
    if (seller.freshMeat) parts.push("Fresh Meat");
  }
  parts.push(
    STATUS_LABEL[lead.status] ?? "",
    closeReasonLabel(lead.closedReason ?? ""),
    lead.customerRole ? (ROLE_SEARCH_LABEL[lead.customerRole] ?? "") : "",
    lead.buyerDeal === "rent" ? "Bérelne bérlés" : "",
  );
  for (const note of related.notes ?? []) parts.push(note.body, note.actorName);
  for (const match of related.matches ?? []) {
    parts.push(
      match.title,
      match.url,
      match.price,
      match.basics,
      match.notes,
      match.outcome,
      match.listingOwnerName,
      match.reference,
      match.area,
      match.location,
      match.propertyType,
      match.roomCount,
      match.floor,
      match.condition,
      MATCH_SOURCE_LABEL[match.sourceCategory] ?? "",
      MATCH_STATUS_LABEL[match.status] ?? "",
    );
  }
  parts.push(...phoneVariants(lead.phone));
  return foldText(parts.filter(Boolean).join("\n"));
}

/**
 * Keresőszöveg-egyezés az ügyfél bármely adatára (ékezet- és kisbetű-független). Több szó esetén
 * mindegyiknek szerepelnie kell, bármilyen sorrendben. Telefonszámra formátumtól függetlenül talál
 * (szóközök, kötőjelek, 06/+36). A `text` egy előre kiszámolt leadSearchText (gyorsítás listához).
 */
export function matchesQuery(
  lead: Lead,
  query: string,
  related: LeadSearchRelations = {},
  text?: string,
): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const haystack = text ?? leadSearchText(lead, related);
  // Telefonszámnak látszó keresés: csak a számjegyeket hasonlítjuk.
  if (/^[\d\s+()/.-]+$/.test(trimmed)) {
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length >= 6) {
      const variants = phoneVariants(digits);
      if (variants.some((variant) => haystack.includes(variant))) return true;
    }
  }
  return foldText(trimmed)
    .split(/\s+/)
    .every((token) => haystack.includes(token));
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** Forint-összeg ezres tagolással ("49900000" → "49 900 000 Ft"); a szöveges ár változatlan marad. */
export function forint(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  if (!/^\d[\d\s.]*$/.test(raw))
    return /ft|huf|€|eur/i.test(raw) || !/\d/.test(raw) ? raw : `${raw} Ft`;
  const amount = Number(raw.replace(/\D/g, ""));
  return `${new Intl.NumberFormat("hu-HU").format(amount).replace(/ /g, " ")} Ft`;
}
