// Értesítési hivatkozások: a régi rendszer (és a régebbi értesítések) a főoldal paramétereivel mutattak
// az ügyfélre (`/?lead=12`, `/?filter=due`); a v2 útvonalaira fordítjuk őket.

/** Az értesítés `url`-jét a v2 útvonalára fordítja. Ismeretlen vagy külső címnél `null`. */
export function notificationPath(url: string | null | undefined): string | null {
  const raw = (url ?? "").trim();
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  const parsed = new URL(raw, "https://crm.invalid");
  if (parsed.pathname === "/") {
    const lead = Number(parsed.searchParams.get("lead"));
    if (Number.isInteger(lead) && lead > 0) return `/ugyfelek/${lead}`;
    if (parsed.searchParams.get("filter") === "due") return "/ugyfelek?due=1";
  }
  return `${parsed.pathname}${parsed.search}`;
}

/** Ha a cím a régi formátumú főoldali hivatkozás, a v2-es megfelelője; különben `null`. */
export function legacyRedirect(pathname: string, search: string): string | null {
  if (pathname !== "/" || !search) return null;
  const target = notificationPath(`/${search}`);
  return target && target !== `/${search}` ? target : null;
}
