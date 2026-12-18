/** A hiba és minden okának (`cause`) üzenete egyben, mert a Drizzle az adatbázis-hibát becsomagolja. */
export function errorText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    parts.push(current instanceof Error ? current.message : String(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return parts.join(" | ");
}

/** Egyediségi kulcs megsértése (pl. már létező dokumentumazonosító). */
export const isUniqueViolation = (error: unknown): boolean =>
  errorText(error).includes("UNIQUE constraint");
