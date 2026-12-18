// Egyedi City Life Ajánlat: egyoldalas álló A4-es PDF egy aktív fantom ingatlanról, a régi CRM
// ajánlatával azonos elrendezéssel (logó, fotó, főbb adatok, rövid ismertető, kapcsolattartó).
import { imagePdf, jpegBytes, PORTRAIT_A4 } from "./image-pdf";

export interface PhantomOffer {
  offerCode: string;
  city: string;
  district: string;
  addressPartial: string;
  propertyType: string;
  transactionType: string;
  price: string;
  area: string;
  roomCount: string;
  lotArea: string;
  floor: string;
  lift: string;
  balconyTerrace: string;
  garageParking: string;
  condition: string;
  heating: string;
  description: string;
  imageUrl: string;
  contact: { name: string; email: string; phone: string };
}

const PAGE_W = PORTRAIT_A4.width;
const PAGE_H = PORTRAIT_A4.height;
const SCALE = 2;
const INK = "#26343c";
const MUTED = "#697780";
const GOLD = "#b48a54";
const FONT = "Arial, Helvetica, sans-serif";

/** Mértékegység hozzáfűzése, ha még nincs benne (a „van” / „nincs” érték változatlan). */
function withUnit(value: string, unit: string): string {
  if (!value) return "";
  return /^(van|nincs)$/i.test(value) || new RegExp(`(?:${unit}|m(?:²|2))`, "i").test(value)
    ? value
    : `${value} ${unit}`;
}

export function offerFacts(offer: PhantomOffer): { label: string; value: string }[] {
  const facts: [string, string][] = [
    ["Település", offer.city],
    ["Városrész", offer.district],
    ["Címrészlet", offer.addressPartial],
    ["Ingatlantípus", offer.propertyType],
    [
      "Ügylet",
      offer.transactionType === "rent"
        ? "Kiadó"
        : offer.transactionType === "sale"
          ? "Eladó"
          : offer.transactionType,
    ],
    ["Alapterület", withUnit(offer.area, "m²")],
    ["Szobák száma", offer.roomCount],
    ["Telekterület", withUnit(offer.lotArea, "m²")],
    ["Emelet", offer.floor],
    ["Lift", offer.lift],
    ["Erkély / terasz", withUnit(offer.balconyTerrace, "m²")],
    ["Parkolás", offer.garageParking],
    ["Állapot", offer.condition],
    ["Fűtés", offer.heating],
    [offer.transactionType === "rent" ? "Bérleti díj" : "Irányár", offer.price],
    ["Ajánlati azonosító", offer.offerCode],
  ];
  return facts
    .filter(([, value]) => value.trim().length > 0)
    .map(([label, value]) => ({ label, value }));
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.decoding = "async";
  image.src = src;
  if (typeof image.decode === "function") await image.decode();
  else
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("A kép nem tölthető be."));
    });
  return image;
}

function contain(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const ratio = Math.min(width / image.width, height / image.height);
  const w = image.width * ratio;
  const h = image.height * ratio;
  ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

/** Tördelés legfeljebb `maxLines` sorra; a levágott szöveg végére három pont kerül. */
function clampLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) line = next;
    else {
      if (line) lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.join(" ").length < text.trim().length && lines.length) {
    let last = lines[lines.length - 1] ?? "";
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

function drawOffer(
  offer: PhantomOffer,
  logo: HTMLImageElement,
  photo: HTMLImageElement | null,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PAGE_W * SCALE);
  canvas.height = Math.round(PAGE_H * SCALE);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("A PDF előnézete nem készíthető el.");
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  contain(ctx, logo, 38, 22, 66, 58);
  ctx.fillStyle = INK;
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText("City Life Ingatlaniroda", 117, 43);
  ctx.fillStyle = MUTED;
  ctx.font = `9px ${FONT}`;
  ctx.fillText("Példa Ingatlan Kft.", 117, 59);
  ctx.fillText("4025 Debrecen, Példa u. 1.", 117, 73);
  ctx.strokeStyle = "#e7dfd3";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(38, 91);
  ctx.lineTo(PAGE_W - 38, 91);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = `700 18px ${FONT}`;
  ctx.fillText("EGYEDI CITY LIFE AJÁNLAT", 38, 116);
  ctx.fillStyle = GOLD;
  ctx.font = `10px ${FONT}`;
  ctx.fillText("Privát ingatlanajánlat", 38, 132);

  const inner = PAGE_W - 76;
  ctx.fillStyle = "#f4f2ee";
  ctx.fillRect(38, 145, inner, 176);
  if (photo) contain(ctx, photo, 43, 150, inner - 10, 166);
  else {
    ctx.fillStyle = MUTED;
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("Az ingatlanról jelenleg nincs kép", PAGE_W / 2, 233);
    ctx.textAlign = "left";
  }
  ctx.strokeStyle = "#e2ded8";
  ctx.strokeRect(38, 145, inner, 176);
  ctx.fillStyle = INK;
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText("AZ INGATLAN FŐBB ADATAI", 38, 343);

  const facts = offerFacts(offer);
  const column = (PAGE_W - 76 - 14) / 2;
  facts.forEach(({ label, value }, index) => {
    const x = 38 + (index % 2) * (column + 14);
    const y = 354 + Math.floor(index / 2) * 30;
    ctx.strokeStyle = "#eee9e2";
    ctx.beginPath();
    ctx.moveTo(x, y + 28);
    ctx.lineTo(x + column, y + 28);
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.font = `8px ${FONT}`;
    ctx.fillText(label.toLocaleUpperCase("hu-HU"), x, y + 9);
    ctx.fillStyle = INK;
    ctx.font = `10px ${FONT}`;
    clampLines(ctx, value, column - 2, 2).forEach((line, row) => {
      ctx.fillText(line, x, y + 21 + row * 10);
    });
  });

  let cursor = Math.max(603, 354 + Math.ceil(facts.length / 2) * 30 + 14);
  if (offer.description) {
    ctx.fillStyle = INK;
    ctx.font = `700 11px ${FONT}`;
    ctx.fillText("RÖVID ISMERTETŐ", 38, cursor);
    ctx.fillStyle = "#48555d";
    ctx.font = `9.5px ${FONT}`;
    const lines = clampLines(ctx, offer.description, PAGE_W - 76, 6);
    lines.forEach((line, row) => {
      ctx.fillText(line, 38, cursor + 17 + row * 12);
    });
    cursor += 22 + lines.length * 12;
  }

  const notice = Math.min(Math.max(cursor + 10, 690), 733);
  ctx.fillStyle = "#f7f3ed";
  ctx.fillRect(38, notice, PAGE_W - 76, 34);
  ctx.fillStyle = GOLD;
  ctx.fillRect(38, notice, 3, 34);
  ctx.fillStyle = "#5b5143";
  ctx.font = `9px ${FONT}`;
  ctx.fillText(
    "Az ingatlan kizárólag közvetlen City Life ajánlat keretében érhető el.",
    50,
    notice + 21,
  );

  const contact = Math.max(notice + 49, 756);
  ctx.fillStyle = MUTED;
  ctx.font = `8px ${FONT}`;
  ctx.fillText("KAPCSOLATTARTÓ", 38, contact);
  ctx.fillStyle = INK;
  ctx.font = `700 10px ${FONT}`;
  ctx.fillText(offer.contact.name || "City Life Ingatlaniroda", 38, contact + 15);
  const lines = [
    offer.contact.phone ? `Telefon: ${offer.contact.phone}` : "",
    offer.contact.email ? `E-mail: ${offer.contact.email}` : "",
  ].filter(Boolean);
  ctx.fillStyle = MUTED;
  ctx.font = `8.5px ${FONT}`;
  lines.forEach((line, row) => {
    ctx.fillText(line, 38, contact + 28 + row * 11);
  });
  ctx.strokeStyle = "#e7dfd3";
  ctx.beginPath();
  ctx.moveTo(38, 813);
  ctx.lineTo(PAGE_W - 38, 813);
  ctx.stroke();
  ctx.fillStyle = MUTED;
  ctx.font = `8px ${FONT}`;
  ctx.fillText("City Life Ingatlaniroda · 4025 Debrecen, Példa u. 1.", 38, 829);
  return canvas;
}

function budapestDate(at = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export interface OfferPdf {
  blob: Blob;
  fileName: string;
  previewDataUrl: string;
}

export async function buildOfferPdf(offer: PhantomOffer): Promise<OfferPdf> {
  const logo = await loadImage("/city-life-logo.png");
  let photo: HTMLImageElement | null = null;
  if (offer.imageUrl) {
    try {
      const response = await fetch(offer.imageUrl, {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (response.ok) {
        const url = URL.createObjectURL(await response.blob());
        try {
          photo = await loadImage(url);
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    } catch {
      photo = null;
    }
  }
  const canvas = drawOffer(offer, logo, photo);
  const previewDataUrl = canvas.toDataURL("image/jpeg", 0.96);
  const pdf = imagePdf(
    [{ bytes: jpegBytes(previewDataUrl), width: canvas.width, height: canvas.height }],
    PORTRAIT_A4,
  );
  const code = offer.offerCode.replace(/[^a-zA-Z0-9-]/g, "") || "ajanlat";
  return {
    blob: new Blob([pdf.slice().buffer as ArrayBuffer], { type: "application/pdf" }),
    fileName: `City_Life_Ajanlat_${code}_${budapestDate()}.pdf`,
    previewDataUrl,
  };
}
