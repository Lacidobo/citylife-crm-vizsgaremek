import type { AddressMode } from "./address-mode";
// Névnapok: becenevek feloldása hivatalos névre, a névnap dátumának megállapítása az ügyfél nevéből,
// kézi felülírás, köszöntő-szöveg. A régi nameday-service.mjs és nameday-nicknames.mjs tiszta részének portja.
import calendar from "./nameday-data";

const definitions: Record<string, string[]> = {
  Orsi: ["Orsolya"],
  Orsika: ["Orsolya"],
  Sanyi: ["Sándor"],
  Jani: ["János"],
  Jancsi: ["János"],
  Pisti: ["István"],
  Pityu: ["István"],
  Józsi: ["József"],
  Laci: ["László"],
  Lackó: ["László"],
  Feri: ["Ferenc"],
  Zoli: ["Zoltán"],
  Peti: ["Péter"],
  Tomi: ["Tamás"],
  Zsuzsi: ["Zsuzsanna"],
  Kati: ["Katalin"],
  Marika: ["Mária"],
  Gabi: ["Gábor", "Gabriella"],
  Andi: ["Andrea", "András"],
};

/** Ékezet- és kisbetű-független név (magyar nyelvi szabályokkal). */
export function normalizeName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("hu-HU")
    .trim();
}

const nicknameIndex = new Map(
  Object.entries(definitions).map(([nick, names]) => [
    normalizeName(nick),
    Object.freeze([...names]),
  ]),
);
export const NICKNAME_DEFINITIONS = Object.freeze(
  Object.fromEntries(
    Object.entries(definitions).map(([nick, names]) => [nick, Object.freeze([...names])]),
  ),
);

export const nicknameCandidates = (value: unknown): readonly string[] =>
  nicknameIndex.get(normalizeName(value)) ?? [];
export function resolveNickname(value: string) {
  const officialNames = nicknameCandidates(value);
  return officialNames.length
    ? {
        nickname: String(value).trim(),
        officialNames: [...officialNames],
        ambiguous: officialNames.length > 1,
      }
    : null;
}
export const isNickname = (value: unknown): boolean => nicknameCandidates(value).length > 0;

interface IndexEntry {
  name: string;
  main: Set<string>;
  other: Set<string>;
}
const nameIndex = new Map<string, IndexEntry>();
for (const [month, days] of Object.entries(calendar)) {
  for (const [day, entry] of Object.entries(days)) {
    for (const kind of ["main", "other"] as const) {
      for (const name of entry[kind] ?? []) {
        if (typeof name !== "string" || !name.trim()) continue;
        const key = normalizeName(name);
        const date = `${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
        if (!nameIndex.has(key)) nameIndex.set(key, { name, main: new Set(), other: new Set() });
        (nameIndex.get(key) as IndexEntry)[kind].add(date);
      }
    }
  }
}

/** `MM-DD` valódi naptári nap-e (szökőnapot engedi). */
export function validNameday(value: unknown): boolean {
  if (typeof value !== "string" || /^[0-9]{2}-[0-9]{2}$/.test(value) === false) return false;
  const date = new Date(`2000-${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(5, 10) === value;
}

const groups = (value: unknown): string[] =>
  String(value || "")
    .replace(/\b(?:dr|ifj|id|özv)\.?\s+/gi, "")
    .split(/[\s,;]+/)
    .map((token) => token.trim())
    .filter(Boolean);
const parts = (group: string): string[] =>
  group
    .split(/[-–—]/u)
    .map((part) => part.trim())
    .filter(Boolean);

interface Resolved {
  kind: "nickname" | "official";
  names: string[];
}
interface Match extends Resolved {
  token: string;
  group: string;
}

function resolveToken(token: string): Resolved | null {
  const nicknames = nicknameCandidates(token);
  if (nicknames.length) return { kind: "nickname", names: [...nicknames] };
  const official = nameIndex.get(normalizeName(token));
  return official ? { kind: "official", names: [official.name] } : null;
}

function scanGroups(inputGroups: string[]) {
  const matches: Match[] = [];
  const ambiguous: Match[] = [];
  for (const group of inputGroups) {
    for (const token of parts(group)) {
      const match = resolveToken(token);
      if (!match) continue;
      const item = { ...match, token, group };
      (match.names.length > 1 ? ambiguous : matches).push(item);
    }
  }
  return { matches, ambiguous };
}

/** Az ügyfél nevéből: a második (családnév utáni) csoport előnyben, ha nincs találat, az első. */
function automaticResolution(leadName: unknown) {
  const inputGroups = groups(leadName);
  const preferred = inputGroups.length > 1 ? inputGroups.slice(1) : inputGroups;
  let scanned = scanGroups(preferred);
  if (!scanned.matches.length && !scanned.ambiguous.length && inputGroups.length > 1)
    scanned = scanGroups(inputGroups.slice(0, 1));
  return { groups: inputGroups, ...scanned };
}
const preferredResolution = (firstName: string) => ({
  groups: groups(firstName),
  ...scanGroups([firstName]),
});
const entryFor = (name: string) => (name ? nameIndex.get(normalizeName(name)) : null);
const datesFor = (entry: IndexEntry | null | undefined): string[] =>
  entry ? [...new Set([...entry.main].sort().concat([...entry.other].sort()))] : [];

function greetingName(inputGroups: string[], match: Match | undefined, preferred: string): string {
  if (preferred) return preferred;
  if (match) return match.token || "";
  return inputGroups.length > 1
    ? parts(inputGroups[1] as string)[0] || inputGroups[0] || ""
    : parts(inputGroups[0] || "")[0] || "";
}

const uniqueNames = (items: { names: string[] }[]): string[] => [
  ...new Map(
    items.flatMap((item) => item.names).map((name) => [normalizeName(name), name]),
  ).values(),
];

export interface NamedayPreference {
  first_name?: string;
  month_day?: string;
  enabled?: number;
}

export function namedayInfo(lead: { name: string }, pref: NamedayPreference = {}) {
  const preferredName = typeof pref.first_name === "string" ? pref.first_name.trim() : "";
  const manualMonthDay = typeof pref.month_day === "string" ? pref.month_day.trim() : "";
  const resolution = preferredName
    ? preferredResolution(preferredName)
    : automaticResolution(lead.name);
  const candidates = uniqueNames([...resolution.matches, ...resolution.ambiguous]);
  const resolvedName =
    resolution.matches.length === 1 && !resolution.ambiguous.length
      ? (resolution.matches[0] as Match).names[0]
      : "";
  const officialName = resolvedName || "";
  const dates = datesFor(entryFor(officialName));
  const reviewRequired =
    !manualMonthDay && (resolution.ambiguous.length > 0 || candidates.length > 1);
  const reviewCandidates = reviewRequired ? candidates : [];
  const match = resolution.matches[0] || resolution.ambiguous[0];
  const firstName = greetingName(resolution.groups || groups(lead.name), match, preferredName);
  const monthDay = manualMonthDay || (!reviewRequired ? dates[0] || "" : "");
  let reviewReason = "";
  if (reviewRequired) {
    const source = resolution.ambiguous[0]?.token || firstName || lead.name || "A név";
    reviewReason = `A(z) ${source} több hivatalos névre utal: ${reviewCandidates.join(" vagy ")}.`;
  }
  return {
    firstName,
    greetingName: firstName,
    officialName,
    monthDay,
    dates,
    automatic: !preferredName && !manualMonthDay,
    manualOverride: Boolean(manualMonthDay),
    reviewRequired,
    reviewCandidates,
    reviewReason,
    enabled: pref.enabled !== 0,
  };
}

export const greetingText = (
  firstName: string,
  viewerName?: string,
  addressMode: AddressMode = "formal",
): string =>
  `Kedves ${firstName}!\n\nBoldog névnapot kívánok! 🥂🎉\n\nÜdvözlettel:\n${viewerName || "City Life Ingatlan"}\n${addressMode === "informal" ? "A City Life ingatlanosod" : "Az Ön City Life ingatlanosa"}`;

/** Egy naptári nap (hónap, nap) főnevei, pl. a napi listához. */
export function namesOfDay(month: number, day: number): string[] {
  return calendar[String(month)]?.[String(day)]?.main ?? [];
}
