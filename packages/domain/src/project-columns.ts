export const DEFAULT_PROJECT_COLUMNS = [
  { key: "code", label: "Lakáskód", visible: true },
  { key: "building", label: "Épület", visible: true },
  { key: "floor", label: "Emelet", visible: true },
  { key: "status", label: "Állapot", visible: true },
  { key: "areaSqm", label: "Alapt. m²", visible: true },
  { key: "terraceSqm", label: "Terasz m²", visible: true },
  { key: "totalSqm", label: "Össz m²", visible: true },
  { key: "price", label: "Ár", visible: true },
] as const;

export type ProjectColumnKey = (typeof DEFAULT_PROJECT_COLUMNS)[number]["key"];
export interface ProjectColumn {
  key: ProjectColumnKey;
  label: string;
  visible: boolean;
}

export function projectColumns(columns?: ProjectColumn[] | null): ProjectColumn[] {
  return (columns ?? DEFAULT_PROJECT_COLUMNS).map((column) => ({ ...column }));
}

/** A mezők jelentése és sorrendje állandó; csak a felirat és a láthatóság változik. */
export function validateProjectColumns(value: unknown): ProjectColumn[] {
  if (!Array.isArray(value) || value.length !== DEFAULT_PROJECT_COLUMNS.length)
    throw new Error("Minden projektoszlop beállítását meg kell adni.");
  const labels = new Set<string>();
  return DEFAULT_PROJECT_COLUMNS.map((defaultColumn) => {
    const matches = value.filter((column) => column?.key === defaultColumn.key);
    if (matches.length !== 1) throw new Error("Ismeretlen, hiányzó vagy ismétlődő projektoszlop.");
    const column = matches[0];
    if (typeof column.label !== "string" || typeof column.visible !== "boolean")
      throw new Error("Érvénytelen oszlopbeállítás.");
    const label = column.label.trim().replace(/\s+/g, " ");
    if (!label || label.length > 60) throw new Error("Az oszlop neve 1–60 karakter lehet.");
    if (labels.has(label.toLocaleLowerCase("hu")))
      throw new Error("Az oszlopok neve legyen különböző.");
    labels.add(label.toLocaleLowerCase("hu"));
    if ((column.key === "code" || column.key === "status") && !column.visible)
      throw new Error("Az azonosító és az állapot oszlop nem rejthető el.");
    return { key: defaultColumn.key, label, visible: column.visible };
  });
}

/** Régi projektek megtartják az eredeti Excel-oszlopsorrendet és a szabad kezdőállapotot. */
export function projectImportColumns(columns?: ProjectColumn[] | null): ProjectColumn[] {
  if (columns) return projectColumns(columns).filter((column) => column.visible);
  const keys: ProjectColumnKey[] = [
    "building",
    "code",
    "floor",
    "areaSqm",
    "terraceSqm",
    "totalSqm",
    "price",
  ];
  return keys.map((key) => ({ ...DEFAULT_PROJECT_COLUMNS.find((column) => column.key === key)! }));
}
