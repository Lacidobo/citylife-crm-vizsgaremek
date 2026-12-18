// Ár-mezők normalizálása: a felhasználó csak számot írhat, a tárolt érték mindig tiszta.

/** Csak számjegyek ("45 000 000 Ft" → "45000000"). */
export const sanitizeHuf = (raw: string): string => raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "");

/** Millió forintban megadott érték: számjegyek és legfeljebb egy tizedesjegy-elválasztó (tárolva ponttal). */
export function sanitizeMillions(raw: string): string {
  const cleaned = raw.replace(/[^\d.,]/g, "");
  const sep = cleaned.search(/[.,]/);
  const whole = (sep < 0 ? cleaned : cleaned.slice(0, sep)).replace(/^0+(?=\d)/, "");
  if (sep < 0) return whole;
  const frac = cleaned
    .slice(sep + 1)
    .replace(/\D/g, "")
    .slice(0, 2);
  return `${whole || "0"}.${frac}`;
}

/** Megjelenítés: ezres tagolás (Ft), tizedesvessző (millió). Nem szám jellegű régi szöveg változatlan. */
export function displayMoney(value: string, unit: "huf" | "million"): string {
  if (!value) return "";
  if (unit === "huf") {
    if (!/^\d+$/.test(value.replace(/\s/g, ""))) return value;
    return new Intl.NumberFormat("hu-HU")
      .format(Number(value.replace(/\s/g, "")))
      .replace(/\s/g, " ");
  }
  return /^\d+([.,]\d*)?$/.test(value) ? value.replace(".", ",") : value;
}
