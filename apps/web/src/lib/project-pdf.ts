import { type ProjectColumn, type ProjectColumnKey, projectColumns } from "@crm/domain";
// Projekt (pl. Orient Park) szabad lakásai: fekvő A4-es PDF a böngészőben (vászon → JPEG → minimális PDF), a régi
// CRM exportjával azonos táblázattal, színekkel és fájlnévvel. Oldalanként 23 lakás.
import type { OrientUnit } from "../api/types";
import { imagePdf, jpegBytes, LANDSCAPE_A4 } from "./image-pdf";

const W = 1684;
const H = 1191;
const MARGIN = 48;
const TABLE_TOP = 158;
const HEAD_HEIGHT = 46;
const ROW_HEIGHT = 38;
const ROWS_PER_PAGE = 23;

export const ORIENT_STATUS_LABEL: Record<string, string> = {
  available: "SZABAD",
  reserved: "FOGLALT",
  sold: "ELADVA",
};

/** A PDF fejléce: a projekt neve és leírása (árazási megjegyzés). */
export interface PdfProject {
  columns?: ProjectColumn[] | null;
  name: string;
  description: string;
}

const COLUMNS: { key: ProjectColumnKey | "reservedByInitials"; label: string; width: number }[] = [
  { key: "reservedByInitials", label: "Foglaló", width: 115 },
  { key: "building", label: "Épület", width: 100 },
  { key: "code", label: "Lakáskód", width: 165 },
  { key: "floor", label: "Emelet", width: 100 },
  { key: "status", label: "Státusz", width: 160 },
  { key: "areaSqm", label: "Alapt. m²", width: 155 },
  { key: "terraceSqm", label: "Terasz / erkély m²", width: 225 },
  { key: "totalSqm", label: "Össz m²", width: 155 },
  { key: "price", label: "Ár", width: 413 },
];

function budapestDate(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Ékezet nélküli fájlnév a projekt nevéből (Orient Park → `Orient_Park_szabad_lakasok_2026-10-29.pdf`). */
export const projectPdfFileName = (name: string, at = new Date()) =>
  `${
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "Projekt"
  }_szabad_lakasok_${budapestDate(at)}.pdf`;

function ellipsis(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function cell(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  options: { bold?: boolean; fontSize?: number; color?: string; align?: CanvasTextAlign } = {},
) {
  const align = options.align ?? "left";
  ctx.font = `${options.bold ? "700 " : ""}${options.fontSize ?? 15}px Arial, Helvetica, sans-serif`;
  ctx.fillStyle = options.color ?? "#34444f";
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  const anchor = align === "center" ? x + width / 2 : align === "right" ? x + width - 11 : x + 11;
  ctx.fillText(ellipsis(ctx, text, width - 22), anchor, y + height / 2);
  ctx.textAlign = "left";
}

function statusColors(status: string) {
  if (status === "available") return { fill: "#dff3e5", text: "#1f7043" };
  if (status === "reserved") return { fill: "#f7dfe1", text: "#9f3037" };
  return { fill: "#525b63", text: "#ffffff" };
}

export function projectPdfColumns(project: PdfProject) {
  if (!project.columns) return COLUMNS;
  const visible = projectColumns(project.columns).filter((column) => column.visible);
  const weight = visible.reduce((sum, column) => sum + (column.key === "price" ? 2 : 1), 0);
  return visible.map((column) => ({
    ...column,
    width: ((W - 2 * MARGIN) * (column.key === "price" ? 2 : 1)) / weight,
  }));
}

function pdfValue(unit: OrientUnit, key: ProjectColumnKey | "reservedByInitials"): string {
  if (key === "reservedByInitials")
    return unit.status === "reserved" ? unit.reservedByInitials : "—";
  if (key === "status") return ORIENT_STATUS_LABEL[unit.status] ?? unit.status;
  if (key === "floor") return unit.floor ? `${unit.floor}.` : "—";
  return unit[key] || "—";
}

function drawPage(
  project: PdfProject,
  units: OrientUnit[],
  index: number,
  total: number,
  at: Date,
) {
  const columns = projectPdfColumns(project);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("A PDF rajzfelülete nem érhető el.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#263540";
  ctx.font = "700 28px Arial, Helvetica, sans-serif";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(
    ellipsis(
      ctx,
      `${project.name.toUpperCase()} – ${project.columns ? "TÉTELEK" : "SZABAD LAKÁSOK"}`,
      W - 2 * MARGIN,
    ),
    MARGIN,
    70,
  );
  ctx.fillStyle = "#65737d";
  ctx.font = "16px Arial, Helvetica, sans-serif";
  ctx.fillText(ellipsis(ctx, project.description, W - 2 * MARGIN), MARGIN, 105);
  ctx.fillStyle = "#87939b";
  ctx.font = "13px Arial, Helvetica, sans-serif";
  const exported = new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    dateStyle: "short",
    timeStyle: "short",
  }).format(at);
  ctx.fillText(`Exportálva: ${exported}`, MARGIN, 132);

  let x = MARGIN;
  for (const column of columns) {
    ctx.fillStyle = "#edf2f4";
    ctx.fillRect(x, TABLE_TOP, column.width, HEAD_HEIGHT);
    ctx.strokeStyle = "#cfd8dd";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, TABLE_TOP, column.width, HEAD_HEIGHT);
    cell(ctx, column.label, x, TABLE_TOP, column.width, HEAD_HEIGHT, { bold: true, fontSize: 14 });
    x += column.width;
  }

  units.forEach((unit, row) => {
    const y = TABLE_TOP + HEAD_HEIGHT + row * ROW_HEIGHT;
    let left = MARGIN;
    columns.forEach((column) => {
      const value = pdfValue(unit, column.key);
      const width = column.width;
      const colors = column.key === "status" ? statusColors(unit.status) : null;
      ctx.fillStyle = colors?.fill ?? "#ffffff";
      ctx.fillRect(left, y, width, ROW_HEIGHT);
      ctx.strokeStyle = "#dbe3e7";
      ctx.lineWidth = 1;
      ctx.strokeRect(left, y, width, ROW_HEIGHT);
      cell(ctx, value, left, y, width, ROW_HEIGHT, {
        bold: ["code", "status", "price"].includes(column.key),
        align: ["reservedByInitials", "building", "floor", "status"].includes(column.key)
          ? "center"
          : column.key === "price"
            ? "right"
            : "left",
        color: colors?.text,
      });
      left += width;
    });
  });

  ctx.fillStyle = "#87939b";
  ctx.font = "13px Arial, Helvetica, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`${index + 1} / ${total}`, W - MARGIN, H - 34);
  ctx.textAlign = "left";
  return canvas;
}

export interface OrientExport {
  blob: Blob;
  fileName: string;
  previewPages: string[];
}

export function exportProjectPdf(
  project: PdfProject,
  units: OrientUnit[],
  at = new Date(),
): OrientExport {
  if (!units.length) throw new Error("Nincs exportálható lakásadat.");
  const total = Math.ceil(units.length / ROWS_PER_PAGE);
  const canvases = Array.from({ length: total }, (_, index) =>
    drawPage(
      project,
      units.slice(index * ROWS_PER_PAGE, (index + 1) * ROWS_PER_PAGE),
      index,
      total,
      at,
    ),
  );
  const previewPages = canvases.map((canvas) => canvas.toDataURL("image/jpeg", 0.95));
  const pdf = imagePdf(
    previewPages.map((dataUrl, index) => ({
      bytes: jpegBytes(dataUrl),
      width: canvases[index]?.width ?? W,
      height: canvases[index]?.height ?? H,
    })),
    LANDSCAPE_A4,
  );
  return {
    blob: new Blob([pdf.slice().buffer as ArrayBuffer], { type: "application/pdf" }),
    fileName: project.columns
      ? projectPdfFileName(project.name, at).replace("_szabad_lakasok_", "_tetelek_")
      : projectPdfFileName(project.name, at),
    previewPages,
  };
}
