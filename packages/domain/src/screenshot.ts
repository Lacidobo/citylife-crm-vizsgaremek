// Képernyőkép → ügyfél-előnézet: a feltöltött képek ellenőrzése (típus, fejléc, méret), az OpenAI
// strukturált válaszának szigorú validálása. Tiszta logika; a hívás maga az API-ban van.

export const SCREENSHOT_MAX_IMAGES = 6;
export const SCREENSHOT_MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const SCREENSHOT_MAX_TOTAL_BYTES = 12 * 1024 * 1024;
/** A teljes kérés felső korlátja: a base64-kódolt összméret + tartalék. */
export const SCREENSHOT_MAX_PAYLOAD_BYTES = Math.ceil(SCREENSHOT_MAX_TOTAL_BYTES / 3) * 4 + 2048;

/** Kinyerhető mezők és maximális hosszuk. */
export const FIELD_LIMITS = {
  name: 160,
  phone: 40,
  email: 160,
  address: 300,
  requirements: 3000,
  propertyType: 60,
  city: 120,
  district: 160,
  minBudget: 30,
  maxBudget: 30,
  minArea: 30,
  roomCount: 30,
} as const;
type Field = keyof typeof FIELD_LIMITS;
const FIELDS = Object.keys(FIELD_LIMITS) as Field[];

export const PROPERTY_TYPES = [
  "",
  "Lakás",
  "Ház",
  "Telek",
  "Garázs",
  "Nyaraló",
  "Iroda",
  "Üzlethelyiség",
  "Vendéglátás",
  "Raktár",
  "Ipari",
  "Mezőgazdasági",
  "Fejlesztési terület",
  "Intézmény",
];
export const CONFIDENCE_LEVELS = ["high", "medium", "low", "none"];

/** Az OpenAI `json_schema` kimeneti séma (szigorú mód). */
export const EXTRACTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    ...Object.fromEntries(
      FIELDS.map((key) => [
        key,
        key === "propertyType" ? { type: "string", enum: PROPERTY_TYPES } : { type: "string" },
      ]),
    ),
    confidence: {
      type: "object",
      additionalProperties: false,
      properties: Object.fromEntries(
        FIELDS.map((key) => [key, { type: "string", enum: CONFIDENCE_LEVELS }]),
      ),
      required: FIELDS,
    },
    warnings: { type: "array", items: { type: "string" } },
  },
  required: [...FIELDS, "confidence", "warnings"],
};

// biome-ignore lint/suspicious/noControlCharactersInRegex: a vezérlőkarakterek kiszűrése a cél
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;

/** Vezérlőkarakterek eltávolítása (a modell kimenete nem tartalmazhat ilyet), trim, hossz-korlát. */
export const cleanText = (value: string, max: number): string =>
  value.replace(CONTROL_CHARACTERS, "").trim().slice(0, max);

/** Egy `data:` URL képként érvényes-e (típus, base64, a fájl varázsbájtjai, méret). */
export function validateImage(value: unknown): { dataUrl: string; size: number } | null {
  if (
    typeof value !== "string" ||
    value.length > Math.ceil(SCREENSHOT_MAX_IMAGE_BYTES / 3) * 4 + 64
  )
    return null;
  const header = value.slice(0, 32).match(/^data:(image\/(?:png|jpeg|webp));base64,/);
  if (!header) return null;
  const type = header[1];
  const payload = value.slice(header[0].length);
  if (!payload || payload.length % 4 !== 0) return null;
  const padding = payload.endsWith("==") ? 2 : +!!payload.endsWith("=");
  const body = payload.length - padding;
  for (let at = 0; at < body; at += 16384) {
    if (/[^A-Za-z0-9+/]/.test(payload.slice(at, Math.min(at + 16384, body)))) return null;
  }
  const size = (payload.length * 3) / 4 - padding;
  if (size > SCREENSHOT_MAX_IMAGE_BYTES) return null;
  const head = atob(payload.slice(0, 64));
  const png =
    head.startsWith("\u0089PNG\r\n\u001a\n") && size >= 24 && head.slice(12, 16) === "IHDR";
  const jpeg = head.startsWith("ÿØÿ") && size >= 4;
  const webp = head.startsWith("RIFF") && head.slice(8, 12) === "WEBP" && size >= 16;
  return (type === "image/png" && png) ||
    (type === "image/jpeg" && jpeg) ||
    (type === "image/webp" && webp)
    ? { dataUrl: value, size }
    : null;
}

interface OpenAiResponse {
  status?: string;
  output_text?: unknown;
  output?: { content?: { type?: string; text?: unknown }[] }[];
}

/** Az OpenAI Responses API válaszából a kimeneti szöveg; elutasítás/hiba esetén `invalid_output`. */
export function responseText(response: OpenAiResponse): string {
  if (response.status === "incomplete" || response.status === "failed")
    throw new Error("invalid_output");
  const content = response.output?.flatMap((item) => item.content ?? []) ?? [];
  if (content.some((c) => c.type === "refusal")) throw new Error("invalid_output");
  return typeof response.output_text === "string"
    ? response.output_text
    : content
        .filter((c) => c.type === "output_text" && typeof c.text === "string")
        .map((c) => c.text as string)
        .join("");
}

export interface ExtractionResult extends Record<Field, string> {
  confidence: Record<Field, string>;
  warnings: string[];
}

/** A modell kimenetének szigorú ellenőrzése: pontos mezőkészlet, típus, számformátum. Hiba: `invalid_output`. */
export function validateOutput(value: unknown): ExtractionResult {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid_output");
  const input = value as Record<string, unknown>;
  const allowed = [...FIELDS, "confidence", "warnings"];
  if (
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    !input.confidence ||
    typeof input.confidence !== "object" ||
    Array.isArray(input.confidence) ||
    !Array.isArray(input.warnings) ||
    input.warnings.some((w) => typeof w !== "string")
  ) {
    throw new Error("invalid_output");
  }
  const confidence = input.confidence as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [key, max] of Object.entries(FIELD_LIMITS)) {
    if (typeof input[key] !== "string" || !CONFIDENCE_LEVELS.includes(String(confidence[key])))
      throw new Error("invalid_output");
    out[key] = cleanText(input[key] as string, max);
  }
  if (!PROPERTY_TYPES.includes(out.propertyType as string)) throw new Error("invalid_output");
  for (const key of ["minBudget", "maxBudget", "minArea", "roomCount"]) {
    if (out[key] && !/^\d{1,9}(?:[.,]\d{1,2})?$/.test(out[key] as string))
      throw new Error("invalid_output");
    out[key] = (out[key] as string).replace(",", ".");
  }
  return {
    ...(out as Record<Field, string>),
    confidence: Object.fromEntries(FIELDS.map((key) => [key, confidence[key]])) as Record<
      Field,
      string
    >,
    warnings: (input.warnings as string[])
      .slice(0, 20)
      .map((w) => cleanText(w, 220))
      .filter(Boolean),
  };
}
