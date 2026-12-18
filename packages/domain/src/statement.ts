// Megtekintési nyilatkozat: ügyfélszöveg, ismertetett projektek tisztítása, előnézeti képek, DTO.

import { safeHttpUrl } from "./pdf";
import type { StatementProvider } from "./service-provider";

/** A nyilatkozat rögzített szövege (az ügyfél ezt írja alá). */
export const STATEMENT_TEXT = [
  "Alulírott ügyfél igazolom, hogy a fent felsorolt ingatlanokról vagy projektekről a Példa Ingatlan Kft. (City Life Ingatlaniroda) közvetítésével szereztem tudomást, illetve azokkal kapcsolatban a társaság munkatársától tájékoztatást kaptam.",
  "Tudomásul veszem, hogy a fent megjelölt ingatlanokkal vagy projektekkel kapcsolatos további érdeklődésem, egyeztetésem, megtekintésem, ajánlattételem vagy esetleges vásárlási szándékom esetén a Példa Ingatlan Kft. közvetítőként jár el.",
  "Az ingatlannal vagy projekttel kapcsolatban átadott adatok és információk tájékoztató jellegűek, azok a tulajdonostól vagy beruházótól származó információk alapján kerülnek közlésre.",
  "Jelen dokumentum aláírásával igazolom, hogy a fenti ingatlanok vagy projektek ismertetése részemre megtörtént.",
  "ADATKEZELÉS",
  "A személyes adatok kezelésére vonatkozó részletes tájékoztatás a City Life Ingatlaniroda adatkezelési tájékoztatójában található:",
  "https://city-life.hu/adatvedelem/",
].join("\n\n");

/** Szóközök összevonása, vágás, hossz-korlát. */
export const collapse = (value: unknown, max: number): string =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export type SourceCategory = "city_life" | "private" | "competitor" | "";
export interface Project {
  name: string;
  address: string;
  identifier: string;
  url: string;
  reference: string;
  sourceMatchId: number | null;
  sourceCategory: SourceCategory;
  previewObjectKey: string;
  previewCapturedAt: string;
}

const sourceCategory = (value: unknown): SourceCategory => {
  const t = collapse(value, 40);
  return t === "city_life" || t === "private" || t === "competitor" ? t : "";
};

const projectBase = (value: Record<string, unknown>): Project => {
  const matchId = Number(value.sourceMatchId);
  return {
    name: collapse(value.name, 240),
    address: collapse(value.address, 360),
    identifier: collapse(value.identifier, 120),
    url: safeHttpUrl(value.url),
    reference: collapse(value.reference, 160),
    sourceMatchId: Number.isInteger(matchId) && matchId > 0 ? matchId : null,
    sourceCategory: sourceCategory(value.sourceCategory),
    previewObjectKey: collapse(value.previewObjectKey, 600),
    previewCapturedAt: collapse(value.previewCapturedAt, 40),
  };
};

export function projectFromAny(value: unknown): Project | null {
  if (typeof value === "string") {
    const name = collapse(value, 240);
    return name ? projectBase({ name }) : null;
  }
  if (!value || typeof value !== "object") return null;
  const project = projectBase(value as Record<string, unknown>);
  return project.name ? project : null;
}

/** Mentett (piszkozat) projekt: nevet nem követel meg, az URL hosszabb is lehet. */
export function draftProject(value: unknown): Project | null {
  if (typeof value === "string") return projectBase({ name: value });
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  return { ...projectBase(v), url: collapse(v.url, 1600) };
}

export interface FinalProject extends Project {
  previewDataUrl: string;
}

/** Véglegesítéskor érkező projekt: névvel, előnézeti képadattal (az objektumkulcs üres, azt a szerver tölti ki). */
export function finalProject(value: unknown): FinalProject | null {
  const project = projectFromAny(value);
  if (!project) return null;
  const preview = (value as { previewDataUrl?: unknown }).previewDataUrl;
  return {
    ...project,
    previewObjectKey: "",
    previewDataUrl: typeof preview === "string" ? preview.trim() : "",
  };
}

export interface PreviewImage {
  bytes: Uint8Array;
  contentType: string;
  extension: string;
}

/** `data:image/(png|jpeg|webp);base64,...` előnézet (≤ 2,5 MB bájt); egyébként null. */
export function parsePreviewDataUrl(value: string): PreviewImage | null {
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match || (match[2] as string).length > 3_500_000) return null;
  try {
    const binary = atob(match[2] as string);
    if (!binary.length || binary.length > 2_500_000) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const kind = (match[1] as string).toLowerCase();
    return { bytes, contentType: `image/${kind}`, extension: kind === "jpeg" ? "jpg" : kind };
  } catch {
    return null;
  }
}

export function parseProjects(json: string): Project[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map(draftProject).filter((p): p is Project => !!p) : [];
  } catch {
    return [];
  }
}

/** A piszkozat lépése 1 és 4 közé szorítva. */
export function clampStep(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isInteger(n) ? Math.max(1, Math.min(4, n)) : 1;
}

export interface StatementRow {
  id: number;
  documentId: string;
  leadId: number | null;
  standalone: boolean;
  status: string;
  draftStep: number;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  salespersonName: string;
  projectsJson: string;
  fileName: string;
  createdAt: string;
  updatedAt: string | null;
  providerSnapshotJson?: string;
}

/** A felületnek szánt alak; piszkozatnál nincs dokumentumazonosító és fájlnév. */
export function statementToDto(
  row: StatementRow,
  projects: Project[] = parseProjects(row.projectsJson),
) {
  return {
    id: row.id,
    documentId: row.status === "draft" ? "" : row.documentId,
    leadId: row.leadId,
    standalone: row.standalone,
    status: row.status,
    draftStep: row.draftStep,
    customerName: row.customerName,
    customerAddress: row.customerAddress,
    customerPhone: row.customerPhone,
    customerEmail: row.customerEmail,
    salespersonName: row.salespersonName,
    projects,
    fileName: row.status === "draft" ? "" : row.fileName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || row.createdAt,
    ...(row.providerSnapshotJson
      ? { provider: JSON.parse(row.providerSnapshotJson) as StatementProvider }
      : {}),
  };
}
