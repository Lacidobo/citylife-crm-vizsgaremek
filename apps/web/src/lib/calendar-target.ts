// Külső naptár megnyitása a CRM oldalának lecserélése és üres köztes lap nélkül.
export type CalendarTarget = "google" | "apple";
export interface PreparedCalendar {
  target: CalendarTarget;
  url: string;
}
const KEY = "crm.calendarTarget";
export const CALENDAR_LABEL: Record<CalendarTarget, string> = {
  google: "Google Naptár",
  apple: "Apple Naptár",
};
const appleDevice = () =>
  typeof navigator !== "undefined" && /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent);
export function preferredCalendar(): CalendarTarget {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "google" || saved === "apple") return saved;
  } catch {
    /* tiltott tároló */
  }
  return appleDevice() ? "apple" : "google";
}
function remember(target: CalendarTarget) {
  try {
    localStorage.setItem(KEY, target);
  } catch {
    /* tiltott tároló */
  }
}

export function checkedCalendarUrl(target: CalendarTarget, value: string): string {
  const url = new URL(value, window.location.origin);
  if (target === "google") {
    if (
      url.protocol !== "https:" ||
      url.hostname !== "calendar.google.com" ||
      url.username ||
      url.password
    )
      throw new Error("Érvénytelen Google Naptár-hivatkozás.");
  } else if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
    throw new Error("Érvénytelen Apple Naptár-hivatkozás.");
  }
  return url.href;
}

/** Az ICS letöltési célja egy rejtett keret, sosem a CRM dokumentuma vagy egy új böngészőlap. */
function downloadCalendar(url: string) {
  const frame = document.createElement("iframe");
  frame.name = `crm-calendar-${crypto.randomUUID()}`;
  frame.hidden = true;
  frame.title = "Naptáresemény letöltése";
  document.body.append(frame);
  const link = document.createElement("a");
  link.href = url;
  link.target = frame.name;
  link.download = "citylife-esemeny.ics";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => frame.remove(), 60_000);
}

/** Aszinkron előkészítésnél valódi kattintható linket adunk vissza, üres köztes lap helyett.
 * A visszatérés az átadást jelzi, a külső naptárban történt mentést nem igazolja. */
export async function openInCalendar(
  target: CalendarTarget,
  resolve: () => string | Promise<string>,
  options: { openOnDevice?: boolean } = {},
): Promise<PreparedCalendar | null> {
  remember(target);
  const resolved = resolve();
  const asynchronous = typeof resolved !== "string";
  const value = typeof resolved === "string" ? resolved : await resolved;
  const url = checkedCalendarUrl(target, value);
  if (target === "apple" && !options.openOnDevice) {
    downloadCalendar(url);
    return null;
  }
  if (asynchronous) return { target, url };
  const browsingTarget = target === "apple" && options.openOnDevice ? "_self" : "_blank";
  const tab = window.open(url, browsingTarget);
  if (!tab) return { target, url };
  if (browsingTarget === "_blank") tab.opener = null;
  return null;
}
