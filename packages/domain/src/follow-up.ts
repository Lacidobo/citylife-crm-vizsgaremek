import { nextBusinessDay } from "./business-day";

const ZONE = "Europe/Budapest";

/** Telefonszám duplikáció-ellenőrzéshez: 00/06/36 előtagok egységesítése (nem érvényesít). */
export function dedupePhone(value: string): string {
  const t = value.trim().replace(/[\s().-]/g, "");
  return t.startsWith("00")
    ? `+${t.slice(2)}`
    : t.startsWith("06") && t.length >= 10
      ? `+36${t.slice(2)}`
      : t.startsWith("36") && !t.startsWith("+")
        ? `+${t}`
        : t;
}

function toDate(value: Date | string | number): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError("Érvénytelen utánkövetési eseménydátum.");
  return date;
}

function budapestYmd(value: Date | string | number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(toDate(value));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: n("year"), month: n("month"), day: n("day") };
}

/** Az esemény budapesti napja utáni első, nem ünnepi hétköznap, `YYYY-MM-DD`. */
export function defaultFollowUpDate(event: Date | string | number = new Date()): string {
  const { year, month, day } = budapestYmd(event);
  return nextBusinessDay(
    `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  );
}

/** A megadott dátum, ennek hiányában a következő, nem ünnepi hétköznap. */
export function followUpOrDefault(
  value: string | undefined | null,
  event: Date | string | number = new Date(),
): string {
  return value?.trim() || defaultFollowUpDate(event);
}
