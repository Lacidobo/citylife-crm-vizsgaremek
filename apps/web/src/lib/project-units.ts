import { type ProjectColumn, projectImportColumns } from "@crm/domain";
import type { UnitFields } from "../api/types";

export const EMPTY_UNIT: UnitFields = {
  building: "",
  code: "",
  floor: "",
  areaSqm: "",
  terraceSqm: "",
  totalSqm: "",
  price: "",
};

function huNumber(value: string): number | null {
  const clean = value.replace(/\s|m²|m2/gi, "").replace(",", ".");
  if (!clean) return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

export function suggestTotal(fields: Pick<UnitFields, "areaSqm" | "terraceSqm">): string {
  const area = huNumber(fields.areaSqm);
  if (area === null) return "";
  return (area + (huNumber(fields.terraceSqm) ?? 0) / 2).toFixed(2).replace(".", ",");
}

/** A látható oszlopokat követi; a régi projektek oszlopsorrendje változatlan. */
export function parseUnitRows(text: string, config?: ProjectColumn[] | null): UnitFields[] {
  const columns = projectImportColumns(config);
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.split(line.includes("\t") ? "\t" : ";").map((cell) => cell.trim()))
    .filter((cells) => cells.some(Boolean));
  const normalize = (value: string) => value.trim().toLocaleLowerCase("hu");
  if (
    lines[0] &&
    columns.every((column, index) => normalize(lines[0]?.[index] ?? "") === normalize(column.label))
  )
    lines.shift();
  else if (!config && /^(épület|lakáskód|kód)$/i.test(lines[0]?.[0] ?? "")) lines.shift();
  return lines.map((cells, index) => {
    if (cells.length !== columns.length)
      throw new Error(
        `${index + 1}. sor: ${columns.length} oszlop szükséges, de ${cells.length} szerepel.`,
      );
    const row = { ...EMPTY_UNIT };
    columns.forEach((column, i) => {
      if (column.key === "status") {
        if (cells[i] && !["szabad", "available"].includes(normalize(cells[i])))
          throw new Error(`${index + 1}. sor: új tétel csak Szabad állapottal vehető fel.`);
      } else row[column.key] = cells[i] ?? "";
    });
    if (!row.code) throw new Error(`${index + 1}. sor: az azonosító megadása kötelező.`);
    if (columns.some((column) => column.key === "totalSqm")) row.totalSqm ||= suggestTotal(row);
    return row;
  });
}
