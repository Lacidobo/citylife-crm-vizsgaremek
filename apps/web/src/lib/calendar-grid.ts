// A Naptár rácsnézeteinek dátumszámítása. Minden nap budapesti helyi dátum (`YYYY-MM-DD`), a hét hétfőn
// kezdődik; a napok léptetése UTC délben történik, így az óraátállítás nem csúsztatja el a dátumot.
import { budapestInstant, localMinute } from "@crm/domain";

export type CalendarView = "month" | "week" | "day" | "agenda";

export const VIEWS: [CalendarView, string][] = [
  ["month", "Hónap"],
  ["week", "Hét"],
  ["day", "Nap"],
  ["agenda", "Lista"],
];

export const MONTHS = [
  "január",
  "február",
  "március",
  "április",
  "május",
  "június",
  "július",
  "augusztus",
  "szeptember",
  "október",
  "november",
  "december",
];
const MONTHS_SHORT = [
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
export const WEEKDAYS = ["hétfő", "kedd", "szerda", "csütörtök", "péntek", "szombat", "vasárnap"];
export const WEEKDAYS_SHORT = ["H", "K", "Sze", "Cs", "P", "Szo", "V"];

/** Agenda nézet hossza napokban. */
export const AGENDA_DAYS = 30;

const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);
const parts = (day: string) => day.split("-").map(Number) as [number, number, number];

export const isDay = (value: string | null | undefined): value is string =>
  !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(noon(value));

export const today = (now: number = Date.now()) => localMinute(now).slice(0, 10);

export function addDays(day: string, count: number): string {
  return new Date(noon(day) + count * 86_400_000).toISOString().slice(0, 10);
}

/** 0 = hétfő … 6 = vasárnap. */
export const weekday = (day: string) => (new Date(noon(day)).getUTCDay() + 6) % 7;

export const startOfWeek = (day: string) => addDays(day, -weekday(day));

export function addMonths(day: string, count: number): string {
  const [year, month] = parts(day);
  const date = new Date(Date.UTC(year, month - 1 + count, 1, 12));
  return date.toISOString().slice(0, 10);
}

/** A nézet első és utolsó (kizáró) napja. */
export function viewRange(view: CalendarView, anchor: string): { start: string; end: string } {
  if (view === "day") return { start: anchor, end: addDays(anchor, 1) };
  if (view === "week") {
    const start = startOfWeek(anchor);
    return { start, end: addDays(start, 7) };
  }
  if (view === "agenda") return { start: anchor, end: addDays(anchor, AGENDA_DAYS) };
  const first = `${anchor.slice(0, 7)}-01`;
  const start = startOfWeek(first);
  const last = addDays(addMonths(first, 1), -1);
  return { start, end: addDays(startOfWeek(last), 7) };
}

/** A nézet időablaka UTC ISO-ban (a szerver lekérdezéséhez). */
export function viewInstants(view: CalendarView, anchor: string) {
  const { start, end } = viewRange(view, anchor);
  return { from: budapestInstant(`${start}T00:00`), to: budapestInstant(`${end}T00:00`) };
}

export function days(start: string, end: string): string[] {
  const list: string[] = [];
  for (let day = start; day < end; day = addDays(day, 1)) list.push(day);
  return list;
}

/** Léptetés az előző / következő időszakra. */
export function step(view: CalendarView, anchor: string, direction: 1 | -1): string {
  if (view === "month") return addMonths(anchor, direction);
  if (view === "week") return addDays(anchor, 7 * direction);
  if (view === "agenda") return addDays(anchor, AGENDA_DAYS * direction);
  return addDays(anchor, direction);
}

const short = (day: string) => {
  const [, month, date] = parts(day);
  return `${MONTHS_SHORT[month - 1]} ${date}.`;
};

/** A fejléc címe, pl. „2026. október”, „2026. okt. 26. – nov. 1.”, „2026. október 29., csütörtök”. */
export function viewTitle(view: CalendarView, anchor: string): string {
  const [year, month, date] = parts(anchor);
  if (view === "month") return `${year}. ${MONTHS[month - 1]}`;
  if (view === "day") return `${year}. ${MONTHS[month - 1]} ${date}., ${WEEKDAYS[weekday(anchor)]}`;
  const { start, end } = viewRange(view, anchor);
  const last = addDays(end, -1);
  const [endYear, endMonth, endDate] = parts(last);
  const tail =
    endYear !== parts(start)[0]
      ? `${endYear}. ${short(last)}`
      : endMonth === parts(start)[1]
        ? `${endDate}.`
        : short(last);
  return `${parts(start)[0]}. ${short(start)} – ${tail}`;
}

/** Hosszú napcím a listanézethez: „október 29., csütörtök”. */
export function dayLabel(day: string): string {
  const [, month, date] = parts(day);
  return `${MONTHS[month - 1]} ${date}., ${WEEKDAYS[weekday(day)]}`;
}

/** Perc → „09:30”. */
export const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export interface Timed {
  startMin: number;
  endMin: number;
}

/**
 * Egymást átfedő események oszlopokba rendezése (mint a Google/Apple naptárban): minden esemény
 * megkapja az oszlopát és az átfedő csoport oszlopszámát.
 */
export function layoutDay<T extends Timed>(
  events: T[],
): (T & { column: number; columns: number })[] {
  const sorted = [...events].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const result: (T & { column: number; columns: number })[] = [];
  let group: (T & { column: number; columns: number })[] = [];
  let groupEnd = -1;
  const flush = () => {
    const columns = Math.max(1, ...group.map((item) => item.column + 1));
    for (const item of group) item.columns = columns;
    result.push(...group);
    group = [];
  };
  for (const event of sorted) {
    if (group.length && event.startMin >= groupEnd) flush();
    const taken = new Set(
      group.filter((item) => item.endMin > event.startMin).map((item) => item.column),
    );
    let column = 0;
    while (taken.has(column)) column++;
    group.push({ ...event, column, columns: 1 });
    groupEnd = Math.max(groupEnd, event.endMin);
  }
  if (group.length) flush();
  return result;
}
