// PDF-összeállítás JPEG oldalképekből (A4), kattintható hivatkozásokkal. A felület az oldalakat képként
// rendereli, a szerver csak csomagolja őket. A régi két PDF-író (megtekintési nyilatkozat, foglaló okirat)
// közös magja; a kimenet bájtra azonos a régiével (paritás-teszt: test/documents.parity.test.ts).

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const encoder = new TextEncoder();

export interface PdfLink {
  url: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPageInput {
  dataUrl: string;
  /** Az oldalkép pixelmérete. */
  width: number;
  height: number;
  links?: PdfLink[];
}

const encode = (text: string) => encoder.encode(text);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** `data:image/jpeg;base64,...` → bájtok; legfeljebb `maxBytes`. */
export function parseJpegDataUrl(dataUrl: string, maxBytes: number): Uint8Array {
  const match = dataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Error("A PDF-oldal formátuma hibás.");
  const binary = atob(match[1] as string);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  if (bytes.byteLength > maxBytes) throw new Error("Egy PDF-oldal mérete túl nagy.");
  return bytes;
}

/** Csak http(s) URL maradhat (legfeljebb 1600 karakter); egyébként üres. */
export function safeHttpUrl(value: unknown): string {
  try {
    const url = new URL(String(value ?? "").trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href.slice(0, 1600) : "";
  } catch {
    return "";
  }
}

const escapePdfString = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const finiteOrZero = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

interface Prepared {
  jpeg: Uint8Array;
  width: number;
  height: number;
  links: PdfLink[];
}

function assemble(pages: Prepared[]): Uint8Array {
  const objects = new Map<number, Uint8Array>();
  const pageIds: number[] = [];
  let next = 3;
  for (const page of pages) {
    const pageId = next++;
    const imageId = next++;
    const contentId = next++;
    const linkIds = page.links.map(() => next++);
    pageIds.push(pageId);
    const annots = linkIds.length ? ` /Annots [${linkIds.map((id) => `${id} 0 R`).join(" ")}]` : "";
    objects.set(
      pageId,
      encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH} ${A4_HEIGHT}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R${annots} >>`,
      ),
    );
    objects.set(
      imageId,
      concat([
        encode(
          `<< /Type /XObject /Subtype /Image /Width ${Math.round(page.width)} /Height ${Math.round(page.height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.byteLength} >>\nstream\n`,
        ),
        page.jpeg,
        encode("\nendstream"),
      ]),
    );
    const content = encode(`q\n${A4_WIDTH} 0 0 ${A4_HEIGHT} 0 0 cm\n/Im0 Do\nQ\n`);
    objects.set(
      contentId,
      concat([
        encode(`<< /Length ${content.byteLength} >>\nstream\n`),
        content,
        encode("endstream"),
      ]),
    );
    const w = Math.max(1, finiteOrZero(page.width));
    const h = Math.max(1, finiteOrZero(page.height));
    page.links.forEach((link, index) => {
      const x1 = Math.max(0, Math.min(A4_WIDTH, (link.x / w) * A4_WIDTH));
      const x2 = Math.max(x1, Math.min(A4_WIDTH, ((link.x + link.width) / w) * A4_WIDTH));
      const yTop = Math.max(0, Math.min(A4_HEIGHT, A4_HEIGHT - (link.y / h) * A4_HEIGHT));
      const yBottom = Math.max(
        0,
        Math.min(yTop, A4_HEIGHT - ((link.y + link.height) / h) * A4_HEIGHT),
      );
      objects.set(
        linkIds[index] as number,
        encode(
          `<< /Type /Annot /Subtype /Link /Rect [${x1.toFixed(2)} ${yBottom.toFixed(2)} ${x2.toFixed(2)} ${yTop.toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI (${escapePdfString(link.url)}) >> >>`,
        ),
      );
    });
  }
  objects.set(1, encode("<< /Type /Catalog /Pages 2 0 R >>"));
  objects.set(
    2,
    encode(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
    ),
  );

  const count = next - 1;
  const chunks: Uint8Array[] = [encode("%PDF-1.4\n%âãÏÓ\n")];
  const offsets: number[] = Array(count + 1).fill(0);
  let position = (chunks[0] as Uint8Array).byteLength;
  for (let id = 1; id <= count; id += 1) {
    offsets[id] = position;
    const chunk = concat([
      encode(`${id} 0 obj\n`),
      objects.get(id) as Uint8Array,
      encode("\nendobj\n"),
    ]);
    chunks.push(chunk);
    position += chunk.byteLength;
  }
  const xref = [
    `xref\n0 ${count + 1}\n`,
    "0000000000 65535 f \n",
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`),
  ].join("");
  chunks.push(
    encode(`${xref}trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${position}\n%%EOF`),
  );
  return concat(chunks);
}

/** Megtekintési nyilatkozat: 1–12 oldal, oldalanként legfeljebb 80 hivatkozás, oldalanként ≤ 4,5 MB. */
export function buildStatementPdf(pages: PdfPageInput[]): Uint8Array {
  if (!pages.length || pages.length > 12) throw new Error("A PDF-oldalak száma érvénytelen.");
  return assemble(
    pages.map((page) => ({
      jpeg: parseJpegDataUrl(page.dataUrl, 4_500_000),
      width: page.width,
      height: page.height,
      links: (Array.isArray(page.links) ? page.links : [])
        .slice(0, 80)
        .map((link) => ({
          url: safeHttpUrl(link.url),
          x: finiteOrZero(link.x),
          y: finiteOrZero(link.y),
          width: finiteOrZero(link.width),
          height: finiteOrZero(link.height),
        }))
        .filter((link) => link.url && link.width > 0 && link.height > 0),
    })),
  );
}

/** Foglaló okirat: pontosan két oldal, érvényes méretekkel, oldalanként ≤ 5 MB, hivatkozások nélkül. */
export function buildCommitmentPdf(pages: Omit<PdfPageInput, "links">[]): Uint8Array {
  if (pages.length !== 2)
    throw new Error("A végleges okiratnak pontosan két oldalból kell állnia.");
  if (
    pages.some(
      (p) =>
        !Number.isFinite(p.width) ||
        !Number.isFinite(p.height) ||
        p.width < 500 ||
        p.height < 700 ||
        p.width > 4000 ||
        p.height > 6000,
    )
  ) {
    throw new Error("A PDF-oldal mérete hibás.");
  }
  return assemble(
    pages.map((page) => ({
      jpeg: parseJpegDataUrl(page.dataUrl, 5_000_000),
      width: page.width,
      height: page.height,
      links: [],
    })),
  );
}
