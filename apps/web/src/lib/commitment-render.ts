// Foglaló okirat: a régi CRM okirat-sablonjának szó szerinti szövege és kétoldalas elrendezése
// (1240×1754 px, 150 dpi). A szöveget és a blokkok sorrendjét a régi kliensből vettük át; a
// betűméret-lépcső ugyanúgy addig csökken, amíg a tartalom el nem fér a lapon.
import type { CommitmentData } from "../api/types";
import type { DocPage } from "./document-render";

type Party = CommitmentData["receiver"];
type Witness = CommitmentData["witnesses"][number];
type Payment = CommitmentData["paymentSchedule"][number];
type Ctx = CanvasRenderingContext2D;

export const COMMITMENT_TITLE =
  "Ingatlan adásvételi szerződés megkötésére irányuló kötelezettségvállalásról és foglaló átvételéről szóló okirat";

export const COMMITMENT_TEXT = {
  receiverIntro: "Jelen átvételi elismervény vonatkozásában Átvevő az alább meghatározott személy:",
  transferorIntro:
    "Jelen átvételi elismervény vonatkozásában Átadó az alább meghatározott személy:",
  parties: "a továbbiakban együttesen Felek",
  propertyIntroPrefix: "Jelen okirat tárgya, a",
  propertyIntroSuffix: "belterületi",
  propertyIntroEnd: "helyrajzi szám alatti ingatlan., Ezen ingatlan vonatkozásában Felek",
  propertyDetailsPrefix: "Felek rögzítik, hogy a belterületi",
  propertyDetailsRegistered: "helyrajzi szám alatt nyilvántartott",
  propertyDetailsArea: "négyzetméter alapterületű,",
  propertyDetailsDesignation: "megjelölésű ingatlannak amely ténylegesen a",
  propertyDetailsAddress: "szám alatt található,",
  propertyDetailsOwners: "arányban, tulajdonosa, tulajdonosai.",
  titleDeedPrefix: "Fenti tényeket Felek a",
  titleDeedSuffix: "számú tulajdoni lapokkal igazolják.",
  authorization:
    "Átvevő kijelenti, hogy a 2. pontban nevesített ingatlanok vonatkozásában a tulajdonostársak meghatalmazták az adásvételi szerződés megkötése érdekében szükséges nyilatkozatok aláírására, valamint foglaló átvételére.",
  salePrefix:
    "Felek rögzítik, hogy 2. pontban nevesített ingatlanok vonatkozásában egymással adásvételi szerződést kötnek legkésőbb",
  saleMiddle: "napjáig, melyben az ingatlan vételárát",
  salePriceWords: "- Ft, azaz",
  saleSuffix: "forintban jelölik meg.",
  depositPrefix: "Átvevő kijelenti, hogy jelen okirat aláírásával egy időben Átadótól,",
  depositMiddle: "- Ft -ot, azaz",
  depositSuffix: "forintot átvesz.",
  depositCashMethod: "A foglaló megfizetésének módja: készpénz.",
  depositTransferPrefix: "Átadó a foglaló",
  depositTransferMiddle: "Ft, azaz",
  depositTransferSuffix: "forint összegét banki átutalással fizeti meg az Átvevő részére.",
  depositTransferMethod: "A foglaló megfizetésének módja: banki átutalás.",
  receiverBankAccount: "Átvevő bankszámlaszáma:",
  depositLaw:
    "Felek kijelentik, hogy a foglaló, mint szerződést biztosító mellékkötelezettség jogi természetét ismerik, így tudomással bírnak azon körülményről, hogy amennyiben az adásvételi szerződés teljesülése Átvevő érdekkörébe tartozó okból hiúsulna meg a foglaló kétszeres összege Átadó részére visszajár. Abban az esetben, ha a szerződés teljesülése Átadó érdekkörében felmerült okból hiúsulna meg, Átadó a foglaló címén átadott összeget véglegesen elveszíti.",
  handover:
    "Átvevő kötelezettséget vállal arra, hogy az átvett 5. pontban nevesített foglalót tulajdonostársak részére, tulajdoni hányaduk arányában, jelen okirat aláírásától számitott legkésőbb 7 napon belül, maradéktalanul átadja.",
  closing:
    "Jelen - 7 pontból és 2 számozott oldalból álló okiratot Felek elolvasás, majd kölcsönös értelmezés után akaratukkal mindenben megegyezőt, két tanú aláírása mellett saját kezűleg, helybenhagyólag 2 (kettő) eredeti példányban aláírtak.",
  witnesses: "Előttünk, mint Tanúk előtt:",
} as const;

const T = COMMITMENT_TEXT;

const W = 1240;
const H = 1754;
const MARGIN = 82;
const INNER = W - 2 * MARGIN;
const TOP = 66;
const FOOTER_Y = H - 34;
const BOTTOM = FOOTER_Y - 70;
const BLOCK_GAP = 18;
const HEADER = 44;
const PAD = 18;
const COLUMN_GAP = 26;
const INK = "#151719";
const MUTED = "#5b6268";
const LINE = "#c8cdd1";
const HEADER_FILL = "#f3f4f5";
const TABLE_HEAD = "#eceeef";
const MONTHS = [
  "január",
  "február",
  "március",
  "április",
  "május",
  "június",
  "július",
  "augusztus",
  "szeptember",
  "október",
  "november",
  "december",
];

interface FirstScale {
  titleFontSize: number;
  titleLineHeight: number;
  titleGap: number;
  bodyFontSize: number;
  bodyLineHeight: number;
  smallFontSize: number;
}

interface SecondScale {
  bodyFontSize: number;
  bodyLineHeight: number;
  smallFontSize: number;
  smallLineHeight: number;
  scheduleFontSize: number;
  scheduleLineHeight: number;
}

const FIRST_SCALES: FirstScale[] = [
  {
    titleFontSize: 24,
    titleLineHeight: 31,
    titleGap: 24,
    bodyFontSize: 19,
    bodyLineHeight: 27,
    smallFontSize: 18,
  },
  {
    titleFontSize: 23,
    titleLineHeight: 29,
    titleGap: 21,
    bodyFontSize: 18,
    bodyLineHeight: 25,
    smallFontSize: 17,
  },
  {
    titleFontSize: 22,
    titleLineHeight: 28,
    titleGap: 18,
    bodyFontSize: 17,
    bodyLineHeight: 23,
    smallFontSize: 16,
  },
];

const SECOND_SCALES: SecondScale[] = [
  {
    bodyFontSize: 18,
    bodyLineHeight: 26,
    smallFontSize: 16,
    smallLineHeight: 22,
    scheduleFontSize: 17,
    scheduleLineHeight: 23,
  },
  {
    bodyFontSize: 17,
    bodyLineHeight: 24,
    smallFontSize: 15,
    smallLineHeight: 20,
    scheduleFontSize: 16,
    scheduleLineHeight: 21,
  },
  {
    bodyFontSize: 16,
    bodyLineHeight: 22,
    smallFontSize: 14,
    smallLineHeight: 19,
    scheduleFontSize: 15,
    scheduleLineHeight: 20,
  },
];

const fill = (value: string, placeholder = "………………………………") => value.trim() || placeholder;

function digits(value: string): number | null {
  const raw = value.replace(/\D/g, "");
  if (!raw) return null;
  const number = Number(raw);
  return Number.isSafeInteger(number) ? number : null;
}

function formatAmount(value: string): string {
  const number = digits(value);
  return number === null
    ? value.trim()
    : new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 })
        .format(number)
        .replace(/ /g, " ");
}

function formatDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  return match ? `${match[1]}. ${MONTHS[Number(match[2]) - 1]} ${Number(match[3])}.` : fill(value);
}

function wrap(ctx: Ctx, text: string, maxWidth: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function wrapWith(ctx: Ctx, text: string, maxWidth: number, font: string): string[] {
  ctx.font = font;
  return wrap(ctx, text, maxWidth);
}

function textHeight(ctx: Ctx, text: string, maxWidth: number, font: string, lineHeight: number) {
  return wrapWith(ctx, text, maxWidth, font).length * lineHeight;
}

function drawLines(
  ctx: Ctx,
  lines: string[],
  x: number,
  y: number,
  options: { font: string; lineHeight: number; color?: string; align?: CanvasTextAlign },
): number {
  ctx.fillStyle = options.color ?? INK;
  ctx.font = options.font;
  ctx.textAlign = options.align ?? "left";
  lines.forEach((line, index) => {
    ctx.fillText(line, x, y + index * options.lineHeight);
  });
  ctx.textAlign = "left";
  return y + lines.length * options.lineHeight;
}

function paragraph(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  options: { font?: string; lineHeight?: number; color?: string } = {},
): number {
  const font = options.font ?? "20px Arial";
  const lineHeight = options.lineHeight ?? 29;
  const lines = wrapWith(ctx, text, maxWidth, font);
  return drawLines(ctx, lines, x, y, { font, lineHeight, color: options.color });
}

function depositText(data: CommitmentData): string {
  return data.deposit.paymentMethod === "bank_transfer"
    ? `${T.depositTransferPrefix} ${fill(data.deposit.amountNumeric)},- ${T.depositTransferMiddle} ${fill(data.deposit.amountWords)} ${T.depositTransferSuffix} ${T.depositTransferMethod} ${T.receiverBankAccount} ${fill(data.deposit.receiverBankAccount)}.`
    : `${T.depositPrefix} ${fill(data.deposit.amountNumeric)}, ${T.depositMiddle} ${fill(data.deposit.amountWords)} ${T.depositSuffix} ${T.depositCashMethod}`;
}

const propertyIntro = (data: CommitmentData) =>
  `${T.propertyIntroPrefix} ${fill(data.property.city)} ${T.propertyIntroSuffix} ${fill(data.property.parcelNumber)} ${T.propertyIntroEnd}`;

const propertyDetails = (data: CommitmentData) =>
  `2.1) ${T.propertyDetailsPrefix} ${fill(data.property.city)} ${fill(data.property.parcelNumber)} ${T.propertyDetailsRegistered} ${fill(data.property.area)} ${T.propertyDetailsArea} ${fill(data.property.designation)} ${T.propertyDetailsDesignation} ${fill(data.property.address)} ${T.propertyDetailsAddress} ${fill(data.property.owners)}, ${fill(data.property.ownershipShare)} ${T.propertyDetailsOwners}`;

const titleDeed = (data: CommitmentData) =>
  `${T.titleDeedPrefix} ${fill(data.property.titleDeedNumber)} ${T.titleDeedSuffix}`;

const saleText = (data: CommitmentData) =>
  `${T.salePrefix} ${formatDate(data.sale.contractDeadline)} ${T.saleMiddle} ${fill(data.sale.purchasePriceNumeric)}, ${T.salePriceWords} ${fill(data.sale.purchasePriceWords)} ${T.saleSuffix}`;

// --- Felek adatai -----------------------------------------------------------------------------

interface PartyRow {
  label: string;
  value: string;
  bold: boolean;
  labelWidth: number;
  valueLines: string[];
  height: number;
}

function partyRows(ctx: Ctx, party: Party, width: number, scale: FirstScale): PartyRow[] {
  const bold = `700 ${scale.bodyFontSize}px Arial`;
  const regular = `${scale.bodyFontSize}px Arial`;
  const rows = [
    { label: "Név:", value: fill(party.name), bold: true },
    { label: "Születési név:", value: fill(party.birthName), bold: false },
    { label: "Születési hely, idő:", value: fill(party.birthPlaceDate), bold: false },
    { label: "Anyja neve:", value: fill(party.motherName), bold: false },
    { label: "szaj.:", value: fill(party.personalId), bold: false },
    { label: "aaj.:", value: fill(party.taxId), bold: false },
    { label: "Lakcím:", value: fill(party.address), bold: false },
  ];
  return rows.map((row) => {
    ctx.font = bold;
    const labelWidth = ctx.measureText(row.label).width;
    const valueWidth = Math.max(90, width - labelWidth - 10);
    const valueLines = wrapWith(ctx, row.value, valueWidth, row.bold ? bold : regular);
    return {
      ...row,
      labelWidth,
      valueLines,
      height: Math.max(scale.bodyLineHeight, valueLines.length * scale.bodyLineHeight) + 4,
    };
  });
}

function partyHeight(ctx: Ctx, party: Party, width: number, scale: FirstScale) {
  return partyRows(ctx, party, width, scale).reduce((sum, row) => sum + row.height, 0);
}

function drawParty(ctx: Ctx, party: Party, x: number, y: number, width: number, scale: FirstScale) {
  const bold = `700 ${scale.bodyFontSize}px Arial`;
  const regular = `${scale.bodyFontSize}px Arial`;
  let cursor = y;
  for (const row of partyRows(ctx, party, width, scale)) {
    ctx.fillStyle = INK;
    ctx.font = bold;
    ctx.fillText(row.label, x, cursor);
    drawLines(ctx, row.valueLines, x + row.labelWidth + 10, cursor, {
      font: row.bold ? bold : regular,
      lineHeight: scale.bodyLineHeight,
    });
    cursor += row.height;
  }
  return cursor;
}

// --- Közös rajzelemek -------------------------------------------------------------------------

function newSheet(pageLabel: string): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("A dokumentum rajzolása ebben a böngészőben nem támogatott.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(MARGIN, FOOTER_Y - 34);
  ctx.lineTo(W - MARGIN, FOOTER_Y - 34);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = MUTED;
  ctx.font = "16px Arial";
  ctx.fillText(pageLabel, W / 2, FOOTER_Y);
  ctx.textAlign = "left";
  return { canvas, ctx };
}

function block(ctx: Ctx, y: number, height: number, title: string, fontSize: number) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(MARGIN, y, INNER, height);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(MARGIN, y, INNER, height);
  ctx.fillStyle = HEADER_FILL;
  ctx.fillRect(MARGIN, y, INNER, HEADER);
  ctx.beginPath();
  ctx.moveTo(MARGIN, y + HEADER);
  ctx.lineTo(MARGIN + INNER, y + HEADER);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = `700 ${fontSize}px Arial`;
  ctx.fillText(title, MARGIN + PAD, y + 29);
}

function signatureLine(ctx: Ctx, x: number, y: number, width: number, label: string, size: number) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width, y);
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = INK;
  ctx.font = `${size}px Arial`;
  ctx.fillText(label, x + width / 2, y + 31);
  ctx.textAlign = "left";
}

function signatures(ctx: Ctx, x: number, y: number, width: number, size: number) {
  const lineWidth = Math.min(330, (width - 110) / 2);
  signatureLine(ctx, x + 38, y, lineWidth, "Átvevő", size);
  signatureLine(ctx, x + width - 38 - lineWidth, y, lineWidth, "Átadó", size);
}

// --- 1. oldal ---------------------------------------------------------------------------------

function renderFirstPage(data: CommitmentData, scale: FirstScale) {
  const { canvas, ctx } = newSheet("1/2");
  ctx.textAlign = "center";
  ctx.font = `700 ${scale.titleFontSize}px Arial`;
  ctx.fillStyle = INK;
  let y = TOP + scale.titleFontSize;
  for (const line of wrap(ctx, COMMITMENT_TITLE, 980)) {
    ctx.fillText(line, W / 2, y);
    y += scale.titleLineHeight;
  }
  ctx.textAlign = "left";
  y += scale.titleGap;

  const regular = `${scale.bodyFontSize}px Arial`;
  const bold = `700 ${scale.bodyFontSize}px Arial`;
  const full = INNER - PAD * 2;
  const column = (full - COLUMN_GAP) / 2;
  const lh = scale.bodyLineHeight;

  const partySide = (intro: string, party: Party) =>
    lh +
    6 +
    textHeight(ctx, intro, column, regular, lh) +
    7 +
    partyHeight(ctx, party, column, scale);
  const natural = {
    parties:
      HEADER +
      PAD +
      Math.max(
        partySide(T.receiverIntro, data.receiver),
        partySide(T.transferorIntro, data.transferor),
      ) +
      16 +
      textHeight(ctx, T.parties, full, bold, lh) +
      PAD,
    property:
      HEADER +
      PAD +
      textHeight(ctx, propertyIntro(data), full, regular, lh) +
      12 +
      textHeight(ctx, propertyDetails(data), full, regular, lh) +
      10 +
      textHeight(ctx, titleDeed(data), full, regular, lh) +
      PAD,
    authorization: HEADER + PAD + textHeight(ctx, T.authorization, full, regular, lh) + PAD,
    signatures: 152,
  };
  const spare = Math.max(
    0,
    BOTTOM -
      y -
      (natural.parties +
        natural.property +
        natural.authorization +
        natural.signatures +
        BLOCK_GAP * 3),
  );
  const size = {
    parties: natural.parties + spare * 0.3,
    property: natural.property + spare * 0.28,
    authorization: natural.authorization + spare * 0.14,
    signatures: natural.signatures + spare * 0.28,
  };

  // 1. Felek
  block(ctx, y, size.parties, "1. Felek", scale.bodyFontSize);
  const left = MARGIN + PAD;
  const right = left + column + COLUMN_GAP;
  const headY = y + HEADER + PAD + lh;
  ctx.font = bold;
  ctx.fillStyle = INK;
  ctx.fillText("a) Átvevő", left, headY);
  ctx.fillText("b) Átadó", right, headY);
  let leftY = paragraph(ctx, T.receiverIntro, left, headY + lh + 6, column, {
    font: regular,
    lineHeight: lh,
  });
  leftY = drawParty(ctx, data.receiver, left, leftY + 7, column, scale);
  let rightY = paragraph(ctx, T.transferorIntro, right, headY + lh + 6, column, {
    font: regular,
    lineHeight: lh,
  });
  rightY = drawParty(ctx, data.transferor, right, rightY + 7, column, scale);
  const columnsBottom = Math.max(leftY, rightY);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left + column + COLUMN_GAP / 2, y + HEADER + 12);
  ctx.lineTo(left + column + COLUMN_GAP / 2, columnsBottom + 4);
  ctx.stroke();
  const partiesHeight = textHeight(ctx, T.parties, full, bold, lh);
  paragraph(
    ctx,
    T.parties,
    left,
    Math.max(columnsBottom + 16, y + size.parties - PAD - partiesHeight),
    full,
    { font: bold, lineHeight: lh },
  );
  y += size.parties + BLOCK_GAP;

  // 2. Az okirat tárgya
  block(ctx, y, size.property, "2. Az okirat tárgya és az ingatlan adatai", scale.bodyFontSize);
  const extra = Math.max(0, size.property - natural.property);
  let cursor = y + HEADER + PAD + lh + extra * 0.15;
  cursor =
    paragraph(ctx, propertyIntro(data), left, cursor, full, { font: regular, lineHeight: lh }) +
    12 +
    extra * 0.35;
  cursor =
    paragraph(ctx, propertyDetails(data), left, cursor, full, { font: regular, lineHeight: lh }) +
    10 +
    extra * 0.35;
  paragraph(ctx, titleDeed(data), left, cursor, full, { font: regular, lineHeight: lh });
  y += size.property + BLOCK_GAP;

  // 3. Meghatalmazás
  block(ctx, y, size.authorization, "3. Meghatalmazás", scale.bodyFontSize);
  const authHeight = textHeight(ctx, T.authorization, full, regular, lh);
  const authRoom = size.authorization - HEADER - PAD * 2;
  paragraph(
    ctx,
    T.authorization,
    left,
    y + HEADER + PAD + lh + Math.max(0, authRoom - authHeight) / 2,
    full,
    { font: regular, lineHeight: lh },
  );
  y += size.authorization + BLOCK_GAP;

  // Aláírások
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(MARGIN, y, INNER, size.signatures);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(MARGIN, y, INNER, size.signatures);
  signatures(ctx, MARGIN, y + size.signatures - 66, INNER, scale.smallFontSize);
  y += size.signatures;
  return { canvas, bottom: y };
}

// --- Fizetési ütemezés ------------------------------------------------------------------------

function scheduleColumns(width: number) {
  const title = Math.round(width * 0.31);
  const amount = Math.round(width * 0.37);
  return { index: 58, title, amount, dueDate: width - 58 - title - amount };
}

interface ScheduleRow {
  height: number;
  titleLines: string[];
  noteLines: string[];
  amountLines: string[];
  amountWordsLines: string[];
  dueDateLines: string[];
}

function scheduleRows(ctx: Ctx, payments: Payment[], scale: SecondScale, width: number) {
  const columns = scheduleColumns(width);
  const regular = `${scale.scheduleFontSize}px Arial`;
  const bold = `700 ${scale.scheduleFontSize}px Arial`;
  const small = `${scale.smallFontSize}px Arial`;
  return payments.map((payment): ScheduleRow => {
    const titleLines = wrapWith(ctx, fill(payment.title), columns.title - 18, bold);
    const noteLines = payment.note.trim()
      ? wrapWith(ctx, payment.note.trim(), columns.title - 18, small)
      : [];
    const amountLines = wrapWith(
      ctx,
      `${fill(formatAmount(payment.amountNumeric))} Ft`,
      columns.amount - 18,
      regular,
    );
    const amountWordsLines = wrapWith(
      ctx,
      `${fill(payment.amountWords)} forint`,
      columns.amount - 18,
      small,
    );
    const dueDateLines = wrapWith(ctx, formatDate(payment.dueDate), columns.dueDate - 18, regular);
    const titleHeight =
      titleLines.length * scale.scheduleLineHeight +
      (noteLines.length ? 4 + noteLines.length * scale.smallLineHeight : 0);
    const amountHeight =
      amountLines.length * scale.scheduleLineHeight +
      4 +
      amountWordsLines.length * scale.smallLineHeight;
    const dueHeight = dueDateLines.length * scale.scheduleLineHeight;
    return {
      height: Math.max(48, titleHeight, amountHeight, dueHeight) + 18,
      titleLines,
      noteLines,
      amountLines,
      amountWordsLines,
      dueDateLines,
    };
  });
}

function scheduleHeight(ctx: Ctx, payments: Payment[], scale: SecondScale, width: number) {
  return 39 + scheduleRows(ctx, payments, scale, width).reduce((sum, row) => sum + row.height, 0);
}

function drawSchedule(
  ctx: Ctx,
  payments: Payment[],
  scale: SecondScale,
  x: number,
  y: number,
  width: number,
) {
  const columns = scheduleColumns(width);
  const rows = scheduleRows(ctx, payments, scale, width);
  const titleX = x + columns.index;
  const amountX = titleX + columns.title;
  const dueX = amountX + columns.amount;
  const height = 39 + rows.reduce((sum, row) => sum + row.height, 0);
  ctx.fillStyle = TABLE_HEAD;
  ctx.fillRect(x, y, width, 39);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(x, y, width, height);
  ctx.font = `700 ${scale.smallFontSize}px Arial`;
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.fillText("Ssz.", x + columns.index / 2, y + 25);
  ctx.textAlign = "left";
  ctx.fillText("Megnevezés / jogcím", titleX + 9, y + 25);
  ctx.fillText("Összeg", amountX + 9, y + 25);
  ctx.fillText("Fizetési határidő", dueX + 9, y + 25);
  for (const edge of [titleX, amountX, dueX]) {
    ctx.beginPath();
    ctx.moveTo(edge, y);
    ctx.lineTo(edge, y + height);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(x, y + 39);
  ctx.lineTo(x + width, y + 39);
  ctx.stroke();

  const regular = `${scale.scheduleFontSize}px Arial`;
  const bold = `700 ${scale.scheduleFontSize}px Arial`;
  const small = `${scale.smallFontSize}px Arial`;
  let rowTop = y + 39;
  rows.forEach((row, index) => {
    const baseline = rowTop + 9 + scale.scheduleFontSize;
    ctx.textAlign = "center";
    ctx.font = bold;
    ctx.fillStyle = INK;
    ctx.fillText(`${index + 1}.`, x + columns.index / 2, baseline);
    ctx.textAlign = "left";
    let titleBottom = drawLines(ctx, row.titleLines, titleX + 9, baseline, {
      font: bold,
      lineHeight: scale.scheduleLineHeight,
    });
    if (row.noteLines.length) {
      titleBottom += 4;
      drawLines(ctx, row.noteLines, titleX + 9, titleBottom, {
        font: small,
        lineHeight: scale.smallLineHeight,
        color: MUTED,
      });
    }
    const amountBottom =
      drawLines(ctx, row.amountLines, amountX + 9, baseline, {
        font: regular,
        lineHeight: scale.scheduleLineHeight,
      }) + 4;
    drawLines(ctx, row.amountWordsLines, amountX + 9, amountBottom, {
      font: small,
      lineHeight: scale.smallLineHeight,
      color: MUTED,
    });
    drawLines(ctx, row.dueDateLines, dueX + 9, baseline, {
      font: regular,
      lineHeight: scale.scheduleLineHeight,
    });
    rowTop += row.height;
    if (index < rows.length - 1) {
      ctx.beginPath();
      ctx.moveTo(x, rowTop);
      ctx.lineTo(x + width, rowTop);
      ctx.stroke();
    }
  });
}

// --- 2. oldal ---------------------------------------------------------------------------------

function witnessLines(witness: Witness) {
  return [
    `Név: ${fill(witness.name)}`,
    `Lakcím: ${fill(witness.address)}`,
    `Szig.szám.: ${fill(witness.identityCardNumber)}`,
  ];
}

function witnessHeight(ctx: Ctx, witness: Witness, width: number, scale: SecondScale) {
  const small = `${scale.smallFontSize}px Arial`;
  return (
    witnessLines(witness).reduce(
      (sum, line) => sum + textHeight(ctx, line, width, small, scale.smallLineHeight) + 3,
      0,
    ) +
    scale.smallLineHeight +
    5
  );
}

function drawWitness(
  ctx: Ctx,
  x: number,
  y: number,
  width: number,
  witness: Witness,
  scale: SecondScale,
) {
  const small = `${scale.smallFontSize}px Arial`;
  let cursor = y;
  for (const line of witnessLines(witness)) {
    cursor =
      paragraph(ctx, line, x, cursor, width, { font: small, lineHeight: scale.smallLineHeight }) +
      3;
  }
  ctx.font = small;
  ctx.fillStyle = INK;
  ctx.fillText("Aláírás:", x, cursor);
  ctx.strokeStyle = MUTED;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 82, cursor + 3);
  ctx.lineTo(x + width, cursor + 3);
  ctx.stroke();
  return cursor + scale.smallLineHeight;
}

function renderSecondPage(data: CommitmentData, scale: SecondScale) {
  const { canvas, ctx } = newSheet("2/2");
  const regular = `${scale.bodyFontSize}px Arial`;
  const bold = `700 ${scale.bodyFontSize}px Arial`;
  const lh = scale.bodyLineHeight;
  const full = INNER - PAD * 2;
  const left = MARGIN + PAD;
  const sale = saleText(data);
  const deposit = depositText(data);
  const column = (full - COLUMN_GAP) / 2;

  const natural = {
    sale:
      HEADER +
      PAD +
      textHeight(ctx, sale, full, regular, lh) +
      11 +
      lh +
      9 +
      scheduleHeight(ctx, data.paymentSchedule, scale, full) +
      PAD,
    deposit:
      HEADER +
      PAD +
      textHeight(ctx, deposit, full, regular, lh) +
      10 +
      textHeight(ctx, T.depositLaw, full, regular, lh) +
      PAD,
    closing:
      HEADER +
      PAD +
      textHeight(ctx, `6. ${T.handover}`, full, regular, lh) +
      14 +
      textHeight(ctx, `7. ${T.closing}`, full, regular, lh) +
      PAD,
    signing:
      HEADER +
      PAD +
      lh +
      14 +
      lh +
      10 +
      Math.max(
        witnessHeight(ctx, data.witnesses[0], column, scale),
        witnessHeight(ctx, data.witnesses[1], column, scale),
      ) +
      76 +
      PAD,
  };
  let y = TOP;
  const spare = Math.max(
    0,
    BOTTOM -
      y -
      (natural.sale + natural.deposit + natural.closing + natural.signing + BLOCK_GAP * 3),
  );
  const size = {
    sale: natural.sale + spare * 0.16,
    deposit: natural.deposit + spare * 0.13,
    closing: natural.closing + spare * 0.15,
    signing: natural.signing + spare * 0.56,
  };

  // 4. Vételár
  block(ctx, y, size.sale, "4. Vételár és a vételár megfizetésének ütemezése", scale.bodyFontSize);
  let cursor = paragraph(ctx, sale, left, y + HEADER + PAD + lh, full, {
    font: regular,
    lineHeight: lh,
  });
  cursor =
    paragraph(ctx, "A vételár megfizetésének ütemezése:", left, cursor + 11, full, {
      font: bold,
      lineHeight: lh,
    }) + 9;
  drawSchedule(ctx, data.paymentSchedule, scale, left, cursor, full);
  y += size.sale + BLOCK_GAP;

  // 5. Foglaló
  block(ctx, y, size.deposit, "5. Foglaló", scale.bodyFontSize);
  cursor =
    paragraph(ctx, deposit, left, y + HEADER + PAD + lh, full, { font: regular, lineHeight: lh }) +
    10;
  paragraph(ctx, T.depositLaw, left, cursor, full, { font: regular, lineHeight: lh });
  y += size.deposit + BLOCK_GAP;

  // 6-7. Záró rendelkezések
  block(
    ctx,
    y,
    size.closing,
    "6-7. A teljesítés és az okirat záró rendelkezései",
    scale.bodyFontSize,
  );
  cursor =
    paragraph(ctx, `6. ${T.handover}`, left, y + HEADER + PAD + lh, full, {
      font: regular,
      lineHeight: lh,
    }) + 14;
  paragraph(ctx, `7. ${T.closing}`, left, cursor, full, { font: regular, lineHeight: lh });
  y += size.closing + BLOCK_GAP;

  // Keltezés, tanúk, aláírások
  block(ctx, y, size.signing, "Keltezés, tanúk és aláírások", scale.bodyFontSize);
  cursor = y + HEADER + PAD + lh;
  ctx.fillStyle = INK;
  ctx.font = regular;
  ctx.textAlign = "left";
  ctx.fillText(`${fill(data.dated.place)}, ${formatDate(data.dated.date)}`, left, cursor);
  cursor += lh + 14;
  ctx.font = `700 ${scale.smallFontSize}px Arial`;
  ctx.fillText(T.witnesses, left, cursor);
  cursor += scale.smallLineHeight + 10;
  const first = drawWitness(ctx, left, cursor, column, data.witnesses[0], scale);
  const second = drawWitness(
    ctx,
    left + column + COLUMN_GAP,
    cursor,
    column,
    data.witnesses[1],
    scale,
  );
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left + column + COLUMN_GAP / 2, cursor - scale.smallLineHeight);
  ctx.lineTo(left + column + COLUMN_GAP / 2, Math.max(first, second));
  ctx.stroke();
  signatures(ctx, left, y + size.signing - 63, full, scale.smallFontSize);
  y += size.signing;
  return { canvas, bottom: y };
}

/** A foglaló okirat két A4-es oldala, a régi rendszerrel azonos szöveggel és elrendezéssel. */
export function renderCommitmentSheets(data: CommitmentData): DocPage[] {
  let first = renderFirstPage(data, FIRST_SCALES[0] as FirstScale);
  for (const scale of FIRST_SCALES.slice(1)) {
    if (first.bottom <= BOTTOM) break;
    first = renderFirstPage(data, scale);
  }
  let second = renderSecondPage(data, SECOND_SCALES[0] as SecondScale);
  for (const scale of SECOND_SCALES.slice(1)) {
    if (second.bottom <= BOTTOM) break;
    second = renderSecondPage(data, scale);
  }
  return [first.canvas, second.canvas].map((canvas) => ({
    dataUrl: canvas.toDataURL("image/jpeg", 0.94),
    width: canvas.width,
    height: canvas.height,
    links: [],
  }));
}
