// Településjavaslatok az ügyfélkartonhoz (a régi customer-card-ui.ts CUSTOMER_CITY_SUGGESTIONS listája).
export const CUSTOMER_CITY_SUGGESTIONS = [
  "Debrecen",
  "Hajdúszoboszló",
  "Hajdúböszörmény",
  "Hajdúhadház",
  "Hajdúsámson",
  "Mikepércs",
  "Ebes",
  "Bocskaikert",
  "Józsa",
  "Derecske",
] as const;

const fold = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("hu-HU").trim();

/** A beírt szövegre illeszkedő települések (ékezet- és kisbetű-független); üres szövegre nincs javaslat. */
export function suggestedCustomerCities(query: string): string[] {
  const normalized = fold(query);
  if (!normalized) return [];
  return CUSTOMER_CITY_SUGGESTIONS.filter((city) => fold(city).includes(normalized));
}
