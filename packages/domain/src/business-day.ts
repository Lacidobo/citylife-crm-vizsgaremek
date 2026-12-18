/** Magyar ünnepnapok: https://njt.hu/jogszabaly/2012-1-00-00 (102. §).
 * December 24. 2026-tól: https://njt.jog.gov.hu/jogszabaly/2026-72-00-00.
 * A szombatokat az áthelyezett munkarendtől függetlenül kihagyjuk.
 */
const FIXED_GREETINGS: Record<string, string> = {
  "01-01": "Boldog új évet kívánunk!",
  "03-15": "Békés március 15-i megemlékezést kívánunk!",
  "05-01": "Kellemes május elsejét és jó pihenést kívánunk!",
  "08-20": "Kellemes augusztus 20-i ünnepet kívánunk!",
  "10-23": "Békés október 23-i megemlékezést kívánunk!",
  "11-01": "Békés, meghitt megemlékezést kívánunk mindenszentek napján!",
  "12-25": "Békés, boldog karácsonyt kívánunk!",
  "12-26": "Békés, boldog karácsonyt kívánunk!",
};

function civilDate(day: string): Date {
  const date = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(date.getTime()) || ymd(date) !== day)
    throw new RangeError("Érvénytelen naptári dátum.");
  return date;
}

const ymd = (date: Date): string => date.toISOString().slice(0, 10);

/** Gergely-naptár szerinti húsvétvasárnap (Meeus/Jones/Butcher). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1));
}

/** Ünnepi üdvözlet; húsvét- és pünkösdvasárnapra is jár. */
export function holidayGreeting(day: string): string | null {
  const date = civilDate(day);
  const year = date.getUTCFullYear();
  const monthDay = day.slice(5);
  if (monthDay === "12-24" && year >= 2026) return "Békés, boldog karácsonyt kívánunk!";
  const fixed = FIXED_GREETINGS[monthDay];
  if (fixed) return fixed;
  const offset = (date.getTime() - easterSunday(year).getTime()) / 864e5;
  if (offset === -2) return "Békés húsvéti ünnepeket kívánunk!";
  if (offset === 0 || offset === 1) return "Kellemes húsvéti ünnepeket kívánunk!";
  if (offset === 49 || offset === 50) return "Kellemes pünkösdi ünnepeket kívánunk!";
  return null;
}

export function isBusinessDay(day: string): boolean {
  const weekday = civilDate(day).getUTCDay();
  return weekday !== 0 && weekday !== 6 && holidayGreeting(day) === null;
}

/** A megadott nap UTÁNI első, nem ünnepnapra eső hétköznap. */
export function nextBusinessDay(day: string): string {
  const date = civilDate(day);
  do {
    date.setUTCDate(date.getUTCDate() + 1);
  } while (!isBusinessDay(ymd(date)));
  return ymd(date);
}
