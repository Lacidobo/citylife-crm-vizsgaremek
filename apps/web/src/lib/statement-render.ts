// A megtekintési nyilatkozat A4-es oldalainak rajzolása — a régi rendszer app/viewing-statement/document.ts
// fájljának változatlan átvétele (elrendezés, betűk, színek, kártyák), a v2 adatmodelljéhez igazítva.
import {
  providerDisplayName,
  type StatementProvider,
  statementProviderIssues,
  statementText,
} from "@crm/domain";

export type StatementProject = {
  name: string;
  address: string;
  identifier: string;
  url?: string;
  reference?: string;
  sourceMatchId?: number | null;
  sourceCategory?: string;
  previewDataUrl?: string;
  previewObjectKey?: string;
  previewCapturedAt?: string;
};

type PdfPageLink = { url: string; x: number; y: number; width: number; height: number };

export type LegacyPage = {
  dataUrl: string;
  width: number;
  height: number;
  links: PdfPageLink[];
};

export type StatementDraft = {
  documentId: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  salespersonName: string;
  salespersonEmail?: string;
  provider: StatementProvider;
  projects: StatementProject[];
  /** Az ügyfél aláírása PNG data URL-ként; az előnézetben hiányozhat. */
  signatureDataUrl?: string;
  createdAt: string;
  standalone: boolean;
};

const WIDTH = 1240;
const HEIGHT = 1754;
const MARGIN = 72;
const CONTENT_WIDTH = WIDTH - 2 * MARGIN;
const CONTENT_BOTTOM = 1630;
const FOOTER_LINE_Y = 1657;
const FOOTER_TEXT_Y = 1696;
const GOLD = "#ad8240";
const GOLD_DARK = "#8e692f";
const GOLD_PALE = "#f7efdf";
const INK = "#24323d";
const BODY = "#34434e";
const MUTED = "#6f7d87";
const BORDER = "#d8dee2";
const SURFACE = "#fbfcfc";
const LOGO_SOURCE = "/city-life-logo.png";

function wrap(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

function wrapAnywhere(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (context.measureText(text).width <= maxWidth) return [text];
  const lines: string[] = [];
  let line = "";
  for (const character of text) {
    const candidate = line + character;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = character;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

function clickableUrl(value: string | undefined) {
  try {
    const url = new URL(String(value ?? "").trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function imageFromSource(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = source;
  });
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius = 14,
) {
  const safeRadius = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + safeRadius, y);
  context.lineTo(x + width - safeRadius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
  context.lineTo(x + width, y + height - safeRadius);
  context.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
  context.lineTo(x + safeRadius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
  context.lineTo(x, y + safeRadius);
  context.quadraticCurveTo(x, y, x + safeRadius, y);
  context.closePath();
}

function drawContainedImage(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const scale = Math.min(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  context.drawImage(
    image,
    x + (width - drawWidth) / 2,
    y + (height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
}

type InfoRow = { label: string; value: string };

function measureInfoRows(context: CanvasRenderingContext2D, rows: InfoRow[], valueWidth: number) {
  context.font = "600 18px Arial";
  return rows.reduce(
    (total, row) =>
      total + Math.max(24, wrap(context, row.value || "—", valueWidth).length * 23) + 7,
    0,
  );
}

function drawInfoCard(
  context: CanvasRenderingContext2D,
  title: string,
  rows: InfoRow[],
  x: number,
  y: number,
  width: number,
  height: number,
) {
  context.save();
  roundedRect(context, x, y, width, height, 15);
  context.fillStyle = SURFACE;
  context.fill();
  context.strokeStyle = BORDER;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = GOLD_DARK;
  context.font = "700 18px Arial";
  context.fillText(title.toUpperCase(), x + 22, y + 31);
  context.strokeStyle = "#eadfc9";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(x + 22, y + 45);
  context.lineTo(x + width - 22, y + 45);
  context.stroke();
  const labelWidth = 128;
  const valueWidth = width - 66 - labelWidth;
  let rowY = y + 72;
  for (const row of rows) {
    context.fillStyle = MUTED;
    context.font = "17px Arial";
    context.fillText(row.label, x + 22, rowY);
    context.fillStyle = INK;
    context.font = "600 18px Arial";
    const lines = wrap(context, row.value || "—", valueWidth);
    for (const line of lines) {
      context.fillText(line, x + 22 + labelWidth, rowY);
      rowY += 23;
    }
    rowY += Math.max(0, 31 - lines.length * 23);
  }
  context.restore();
}

type ProjectMetrics = {
  height: number;
  infoWidth: number;
  nameLines: string[];
  addressLines: string[];
  url: string;
  urlLines: string[];
};

function projectMetrics(
  context: CanvasRenderingContext2D,
  project: StatementProject,
  hasPreview: boolean,
): ProjectMetrics {
  const infoWidth = hasPreview ? 510 : CONTENT_WIDTH - 48;
  const textWidth = infoWidth - 46;
  context.font = "700 23px Arial";
  const nameLines = wrap(context, project.name, textWidth);
  context.font = "18px Arial";
  const addressLines = project.address ? wrap(context, project.address, textWidth - 6) : [];
  const url = clickableUrl(project.url);
  context.font = "16px Arial";
  const urlLines = url ? wrapAnywhere(context, url, textWidth - 6) : [];
  const infoHeight =
    34 +
    nameLines.length * 29 +
    (addressLines.length ? 10 + 23 * addressLines.length : 0) +
    (project.identifier ? 31 : 0) +
    (urlLines.length ? 32 + 20 * urlLines.length : 0);
  const previewHeight = hasPreview ? 270 : 0;
  return {
    height: Math.max(infoHeight, previewHeight) + 42,
    infoWidth,
    nameLines,
    addressLines,
    url,
    urlLines,
  };
}

export async function renderStatementPages(draft: StatementDraft): Promise<LegacyPage[]> {
  const issues = statementProviderIssues(draft.provider);
  if (draft.signatureDataUrl && issues.length)
    throw new Error(`Hiányzó szolgáltatói adatok: ${issues.join(", ")}.`);
  const [logo, signature, previewImages] = await Promise.all([
    imageFromSource(LOGO_SOURCE),
    draft.signatureDataUrl
      ? imageFromSource(draft.signatureDataUrl).catch(() => null)
      : Promise.resolve(null),
    Promise.all(
      draft.projects.map(async (project) => {
        if (!project.previewDataUrl) return null;
        try {
          return await imageFromSource(project.previewDataUrl);
        } catch {
          throw new Error(
            `A(z) „${project.name}” rögzített hirdetésképe nem tölthető be. Frissítsd a hirdetés-előnézetet.`,
          );
        }
      }),
    ),
  ]);
  const pages: HTMLCanvasElement[] = [];
  const pageLinks: PdfPageLink[][] = [];
  let canvas!: HTMLCanvasElement;
  let context!: CanvasRenderingContext2D;
  let y = 0;

  function newPage(continuation = false) {
    canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    context = canvas.getContext("2d")!;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = GOLD;
    context.fillRect(0, 0, WIDTH, 13);

    drawContainedImage(context, logo, MARGIN, 31, 142, 142);
    context.textAlign = "right";
    const headerWidth = CONTENT_WIDTH - 230;
    let headerY = 67;
    const header = [
      {
        text:
          draft.provider.legalForm === "ev"
            ? `${draft.provider.legalName} EV.`
            : draft.provider.legalName,
        font: "700 22px Arial",
        color: INK,
        line: 27,
      },
      { text: draft.provider.address, font: "17px Arial", color: MUTED, line: 25 },
      { text: `Adószám: ${draft.provider.taxNumber}`, font: "17px Arial", color: MUTED, line: 25 },
      ...(draft.provider.registrationNumber
        ? [
            {
              text: `Nyilvántartási szám: ${draft.provider.registrationNumber}`,
              font: "17px Arial",
              color: MUTED,
              line: 25,
            },
          ]
        : []),
    ];
    for (const row of header) {
      context.font = row.font;
      context.fillStyle = row.color;
      for (const line of wrap(context, row.text, headerWidth)) {
        context.fillText(line, WIDTH - MARGIN, headerY);
        headerY += row.line;
      }
    }
    context.textAlign = "left";
    context.strokeStyle = BORDER;
    context.lineWidth = 2;
    const separatorY = Math.max(185, headerY + 12);
    context.beginPath();
    context.moveTo(MARGIN, separatorY);
    context.lineTo(WIDTH - MARGIN, separatorY);
    context.stroke();
    y = separatorY + 36;
    if (issues.length) {
      context.fillStyle = GOLD_DARK;
      context.font = "700 16px Arial";
      context.fillText("TERVEZET – HIÁNYOS SZOLGÁLTATÓI ADATOK", MARGIN, y);
      y += 30;
    }
    if (continuation) {
      context.fillStyle = GOLD_DARK;
      context.font = "700 18px Arial";
      context.fillText("MEGTEKINTÉSI / PROJEKTISMERTETÉSI NYILATKOZAT · FOLYTATÁS", MARGIN, y);
      y += 40;
    }
    pages.push(canvas);
    pageLinks.push([]);
  }

  function ensure(space: number) {
    if (y + space > CONTENT_BOTTOM) newPage(true);
  }

  function sectionHeading(text: string) {
    ensure(38);
    context.fillStyle = GOLD_DARK;
    context.font = "700 19px Arial";
    context.fillText(text.toUpperCase(), MARGIN, y);
    context.strokeStyle = "#eadfc9";
    context.lineWidth = 2;
    const measured = context.measureText(text.toUpperCase()).width;
    context.beginPath();
    context.moveTo(MARGIN + measured + 18, y - 6);
    context.lineTo(WIDTH - MARGIN, y - 6);
    context.stroke();
    y += 29;
  }

  function drawProject(project: StatementProject, index: number, preview: HTMLImageElement | null) {
    let metrics = projectMetrics(context, project, Boolean(preview));
    if (y + metrics.height > CONTENT_BOTTOM) {
      newPage(true);
      sectionHeading("Ismertetett projektek / ingatlanok – folytatás");
      metrics = projectMetrics(context, project, Boolean(preview));
    }
    const cardY = y;
    context.save();
    roundedRect(context, MARGIN, cardY, CONTENT_WIDTH, metrics.height, 15);
    context.fillStyle = SURFACE;
    context.fill();
    context.strokeStyle = BORDER;
    context.lineWidth = 2;
    context.stroke();

    context.fillStyle = GOLD_PALE;
    context.beginPath();
    context.arc(MARGIN + 30, cardY + 31, 17, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = GOLD_DARK;
    context.font = "700 17px Arial";
    context.textAlign = "center";
    context.fillText(String(index + 1), MARGIN + 30, cardY + 37);
    context.textAlign = "left";

    const textX = MARGIN + 58;
    let textY = cardY + 38;
    context.fillStyle = INK;
    context.font = "700 23px Arial";
    for (const line of metrics.nameLines) {
      context.fillText(line, textX, textY);
      textY += 29;
    }
    context.fillStyle = BODY;
    context.font = "18px Arial";
    if (metrics.addressLines.length) {
      textY += 4;
      context.fillStyle = MUTED;
      context.font = "700 16px Arial";
      context.fillText("Cím", textX, textY);
      textY += 22;
      context.fillStyle = BODY;
      context.font = "18px Arial";
      for (const line of metrics.addressLines) {
        context.fillText(line, textX, textY);
        textY += 23;
      }
    }
    if (project.identifier) {
      textY += 5;
      context.fillStyle = MUTED;
      context.font = "700 16px Arial";
      context.fillText("Azonosítószám", textX, textY);
      context.fillStyle = BODY;
      context.font = "600 18px Arial";
      context.fillText(project.identifier, textX + 142, textY);
      textY += 26;
    }
    if (metrics.urlLines.length) {
      textY += 4;
      context.fillStyle = MUTED;
      context.font = "700 16px Arial";
      context.fillText("Ingatlan.com hirdetés", textX, textY);
      textY += 23;
      context.fillStyle = "#356f9f";
      context.font = "16px Arial";
      for (const urlLine of metrics.urlLines) {
        context.fillText(urlLine, textX, textY);
        pageLinks[pages.length - 1]?.push({
          url: metrics.url,
          x: textX,
          y: textY - 17,
          width: Math.max(40, context.measureText(urlLine).width),
          height: 21,
        });
        textY += 20;
      }
    }

    if (preview) {
      const previewX = MARGIN + 58 + metrics.infoWidth + 20;
      const previewWidth = WIDTH - MARGIN - 22 - previewX;
      const previewLabelY = cardY + 29;
      context.fillStyle = GOLD_DARK;
      context.font = "700 15px Arial";
      context.fillText("RÖGZÍTETT HIRDETÉS-ELŐNÉZET", previewX, previewLabelY);
      const boxY = cardY + 43;
      const boxHeight = metrics.height - 88;
      context.fillStyle = "#ffffff";
      context.fillRect(previewX, boxY, previewWidth, boxHeight);
      context.strokeStyle = BORDER;
      context.lineWidth = 2;
      context.strokeRect(previewX, boxY, previewWidth, boxHeight);
      drawContainedImage(context, preview, previewX + 4, boxY + 4, previewWidth - 8, boxHeight - 8);
      if (project.previewCapturedAt && Number.isFinite(Date.parse(project.previewCapturedAt))) {
        context.fillStyle = MUTED;
        context.font = "13px Arial";
        const captured = new Intl.DateTimeFormat("hu-HU", {
          dateStyle: "short",
          timeStyle: "short",
          timeZone: "Europe/Budapest",
        }).format(new Date(project.previewCapturedAt));
        context.fillText(`Rögzítve: ${captured}`, previewX, cardY + metrics.height - 13);
      }
    }
    context.restore();
    y += metrics.height + 14;
  }

  function drawParagraph(text: string) {
    const privacyUrl = text === draft.provider.privacyUrl ? clickableUrl(text) : "";
    const isPrivacyHeading = text === "ADATKEZELÉS";
    context.font = isPrivacyHeading ? "700 19px Arial" : "19px Arial";
    const lines = privacyUrl
      ? wrapAnywhere(context, text, CONTENT_WIDTH)
      : wrap(context, text, CONTENT_WIDTH);
    const paragraphHeight = lines.length * 27 + 10;
    ensure(paragraphHeight);
    context.fillStyle = BODY;
    context.font = isPrivacyHeading ? "700 19px Arial" : "19px Arial";
    for (const line of lines) {
      context.fillText(line, MARGIN, y);
      if (privacyUrl)
        pageLinks[pages.length - 1]?.push({
          url: privacyUrl,
          x: MARGIN,
          y: y - 20,
          width: Math.max(40, context.measureText(line).width),
          height: 24,
        });
      y += 27;
    }
    y += 10;
  }

  newPage();
  context.fillStyle = INK;
  context.font = "700 32px Arial";
  context.fillText("MEGTEKINTÉSI / PROJEKTISMERTETÉSI NYILATKOZAT", MARGIN, y);
  y += 43;
  if (issues.length) {
    context.fillStyle = GOLD_DARK;
    context.font = "700 16px Arial";
    for (const line of wrap(
      context,
      `A véglegesítéshez hiányzik: ${issues.join(", ")}.`,
      CONTENT_WIDTH,
    )) {
      context.fillText(line, MARGIN, y);
      y += 22;
    }
    y += 12;
  }
  if (draft.standalone) {
    roundedRect(context, MARGIN, y - 2, 306, 31, 9);
    context.fillStyle = GOLD_PALE;
    context.fill();
    context.fillStyle = GOLD_DARK;
    context.font = "700 16px Arial";
    context.fillText("ÖNÁLLÓ / BIANKÓ NYILATKOZAT", MARGIN + 14, y + 19);
    y += 44;
  }

  const columnGap = 22;
  const columnWidth = (CONTENT_WIDTH - columnGap) / 2;
  const customerRows: InfoRow[] = [
    { label: "Név", value: draft.customerName },
    { label: "Lakcím", value: draft.customerAddress },
    { label: "Telefon", value: draft.customerPhone },
    { label: "E-mail", value: draft.customerEmail },
  ];
  const salespersonRows: InfoRow[] = [
    { label: "Név", value: draft.provider.contactName },
    { label: "Szolgáltató", value: providerDisplayName(draft.provider) },
    { label: "E-mail", value: draft.provider.email },
    { label: "Telefon", value: draft.provider.phone },
  ];
  const customerHeight = 72 + measureInfoRows(context, customerRows, columnWidth - 194);
  const salespersonHeight = 72 + measureInfoRows(context, salespersonRows, columnWidth - 194);
  const cardsHeight = Math.max(166, customerHeight, salespersonHeight);
  drawInfoCard(context, "Ügyfél adatai", customerRows, MARGIN, y, columnWidth, cardsHeight);
  drawInfoCard(
    context,
    "Közreműködő értékesítő",
    salespersonRows,
    MARGIN + columnWidth + columnGap,
    y,
    columnWidth,
    cardsHeight,
  );
  y += cardsHeight + 31;

  sectionHeading("Ismertetett projektek / ingatlanok");
  for (let index = 0; index < draft.projects.length; index += 1)
    drawProject(draft.projects[index] as StatementProject, index, previewImages[index] ?? null);

  y += 6;
  sectionHeading("Nyilatkozat");
  for (const paragraphText of statementText(draft.provider).split("\n\n"))
    drawParagraph(paragraphText);

  const closingHeight = 204;
  ensure(closingHeight);
  const closingY = y + 2;
  const closingGap = 22;
  const closingWidth = (CONTENT_WIDTH - closingGap) / 2;
  roundedRect(context, MARGIN, closingY, closingWidth, 184, 15);
  context.fillStyle = SURFACE;
  context.fill();
  context.strokeStyle = BORDER;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = GOLD_DARK;
  context.font = "700 18px Arial";
  context.fillText("KELT ÉS AZONOSÍTÁS", MARGIN + 22, closingY + 31);
  context.fillStyle = MUTED;
  context.font = "16px Arial";
  context.fillText("Kelt", MARGIN + 22, closingY + 69);
  context.fillStyle = INK;
  context.font = "600 18px Arial";
  const createdAt = new Intl.DateTimeFormat("hu-HU", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Budapest",
  }).format(new Date(draft.createdAt));
  const dateLines = wrap(context, createdAt, closingWidth - 150);
  dateLines.forEach((line, index) => {
    context.fillText(line, MARGIN + 116, closingY + 69 + index * 22);
  });
  context.fillStyle = MUTED;
  context.font = "16px Arial";
  context.fillText("Dokumentum", MARGIN + 22, closingY + 119);
  context.fillStyle = INK;
  context.font = "600 17px Arial";
  const documentLines = wrapAnywhere(context, draft.documentId, closingWidth - 160);
  documentLines.forEach((line, index) => {
    context.fillText(line, MARGIN + 136, closingY + 119 + index * 21);
  });

  const signatureX = MARGIN + closingWidth + closingGap;
  roundedRect(context, signatureX, closingY, closingWidth, 184, 15);
  context.fillStyle = "#ffffff";
  context.fill();
  context.strokeStyle = BORDER;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = GOLD_DARK;
  context.font = "700 18px Arial";
  context.fillText("ÜGYFÉL ALÁÍRÁSA", signatureX + 22, closingY + 31);
  if (signature)
    drawContainedImage(context, signature, signatureX + 24, closingY + 48, closingWidth - 48, 116);

  pages.forEach((page, index) => {
    const pageContext = page.getContext("2d")!;
    pageContext.strokeStyle = BORDER;
    pageContext.lineWidth = 1;
    pageContext.beginPath();
    pageContext.moveTo(MARGIN, FOOTER_LINE_Y);
    pageContext.lineTo(WIDTH - MARGIN, FOOTER_LINE_Y);
    pageContext.stroke();
    pageContext.fillStyle = "#8a969e";
    pageContext.font = "16px Arial";
    pageContext.textAlign = "left";
    pageContext.fillText(draft.documentId, MARGIN, FOOTER_TEXT_Y);
    pageContext.textAlign = "right";
    pageContext.fillText(`${index + 1} / ${pages.length}`, WIDTH - MARGIN, FOOTER_TEXT_Y);
    pageContext.textAlign = "left";
  });
  return pages.map((page, index) => ({
    dataUrl: page.toDataURL("image/jpeg", 0.92),
    width: page.width,
    height: page.height,
    links: pageLinks[index] ?? [],
  }));
}
