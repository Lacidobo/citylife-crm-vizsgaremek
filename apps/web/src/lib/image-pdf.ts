// Képből álló PDF a böngészőben: oldalanként egy JPEG (DCTDecode), objektumsorrendben a régi CRM
// kliensoldali PDF-íróival azonos (katalógus, oldalak, majd oldalanként oldal / kép / tartalom).

export interface PageSize {
  width: number;
  height: number;
}

export const PORTRAIT_A4: PageSize = { width: 595.28, height: 841.89 };
export const LANDSCAPE_A4: PageSize = { width: 841.89, height: 595.28 };

const encoder = new TextEncoder();
const encode = (text: string) => encoder.encode(text);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export function jpegBytes(dataUrl: string): Uint8Array {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match?.[1]) throw new Error("A PDF-oldal képe nem készíthető el.");
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

/** Minimális PDF: oldalanként egy teljes oldalas JPEG kép (DCTDecode) a megadott oldalméreten. */
export function imagePdf(
  pages: { bytes: Uint8Array; width: number; height: number }[],
  size: PageSize,
): Uint8Array {
  const objects = new Map<number, Uint8Array>();
  const kids: number[] = [];
  let next = 3;
  for (const page of pages) {
    const pageId = next++;
    const imageId = next++;
    const contentId = next++;
    kids.push(pageId);
    const content = encode(`q\n${size.width} 0 0 ${size.height} 0 0 cm\n/Im0 Do\nQ\n`);
    objects.set(
      pageId,
      encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.width} ${size.height}] /Resources << /ProcSet [/PDF /ImageC] /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    );
    objects.set(
      imageId,
      concat([
        encode(
          `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.byteLength} >>\nstream\n`,
        ),
        page.bytes,
        encode("\nendstream"),
      ]),
    );
    objects.set(
      contentId,
      concat([
        encode(`<< /Length ${content.byteLength} >>\nstream\n`),
        content,
        encode("endstream"),
      ]),
    );
  }
  objects.set(1, encode("<< /Type /Catalog /Pages 2 0 R >>"));
  objects.set(
    2,
    encode(
      `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] /Count ${kids.length} >>`,
    ),
  );
  const header = encode("%PDF-1.4\n");
  const chunks: Uint8Array[] = [header];
  const offsets = [0];
  let position = header.byteLength;
  for (let id = 1; id < next; id += 1) {
    const body = objects.get(id);
    if (!body) throw new Error("A PDF szerkezete hiányos.");
    const chunk = concat([encode(`${id} 0 obj\n`), body, encode("\nendobj\n")]);
    offsets[id] = position;
    chunks.push(chunk);
    position += chunk.byteLength;
  }
  const xref = [`xref\n0 ${next}\n`, "0000000000 65535 f \n"];
  for (let id = 1; id < next; id += 1)
    xref.push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  chunks.push(encode(xref.join("")));
  chunks.push(encode(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${position}\n%%EOF\n`));
  return concat(chunks);
}
