import type { AddressMode } from "./address-mode";
// Ingatlanajánló e-mail: a régi cloudflare/mail/offers.mjs tiszta (I/O nélküli) része.
// A Gmail-hívás és az adatbázis a szolgáltatásban van (apps/api/src/services/offer-mail.ts).
import { DomainError } from "./errors";

const SENDER_PATTERN = /^[a-z0-9._%+-]+@city-life\.hu$/i;

/** Üres vagy érvényes céges feladói cím; hibás értéknél null. */
export function senderEmailOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return !email || (email.length <= 254 && SENDER_PATTERN.test(email)) ? email : null;
}
const RECIPIENT_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const PHONE_PATTERN = /^\+?[0-9 ()-]{7,25}$/;
const REQUEST_ID_PATTERN = /^[a-f0-9-]{36}$/i;

export const MAX_OFFER_MATCHES = 20;
export const MAX_SUBJECT_CHARS = 200;
export const MAX_BODY_CHARS = 12_000;
export const OFFER_SUBJECT = "City Life – ingatlanajánlatok";

/** Csak https ingatlan.com hirdetés-link (nem főoldal, nincs hitelesítés/port) fogadható el. */
export function ingatlanLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !["ingatlan.com", "www.ingatlan.com"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname === "/"
    )
      return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

/** Az ügyfél megszólítása: a „ügyfél” utótagot levágja. */
export const greetingName = (name: string): string =>
  String(name)
    .trim()
    .replace(/\s+ügyfél$/i, "") || String(name).trim();

/**
 * A feladó céges címe: az admin által mentett cím, majd a régi térkép vagy a saját CRM e-mail.
 * Csak @city-life.hu cím lehet; más esetben nincs feladó (a küldés nem indulhat).
 */
export function senderFor(
  viewer: { id: string; email: string; senderEmail?: string },
  senderMapJson: string | undefined,
): string | null {
  if (viewer.senderEmail) return senderEmailOf(viewer.senderEmail) || null;
  let map: Record<string, unknown> = {};
  try {
    map = JSON.parse(senderMapJson || "{}") as Record<string, unknown>;
  } catch {
    return null;
  }
  const email = Object.hasOwn(map, viewer.id) ? map[viewer.id] : viewer.email;
  return typeof email === "string" && SENDER_PATTERN.test(email) ? email.toLowerCase() : null;
}

/** Hivatalos telefonszám a levél aláírásába; érvénytelen formátum esetén üres. */
export const signaturePhone = (value: string): string =>
  PHONE_PATTERN.test(value.trim()) ? value.trim() : "";

export interface OfferMatch {
  id: number;
  leadId: number;
  title: string;
  price: string;
  url: string;
}

export interface OfferViewer {
  id: string;
  name: string;
  email: string;
  senderEmail?: string;
  officialPhone: string;
}

/** A levél alapértelmezett tárgya és szövege a kijelölt ingatlanokkal. */
export function offerTemplate(
  leadName: string,
  matches: Pick<OfferMatch, "title" | "price" | "url">[],
  viewer: Pick<OfferViewer, "name" | "officialPhone">,
  addressMode: AddressMode = "formal",
): { subject: string; body: string } {
  const phone = signaturePhone(viewer.officialPhone);
  const list = matches
    .map((m, i) => `${i + 1}. ${m.title}${m.price ? ` – ${m.price}` : ""}\n${ingatlanLink(m.url)}`)
    .join("\n\n");
  const intro =
    addressMode === "informal"
      ? "Az egyeztetett igények alapján az alábbi ingatlanokat ajánlom figyelmedbe:"
      : "Az egyeztetett igények alapján az alábbi ingatlanokat ajánlom figyelmébe:";
  const closing =
    addressMode === "informal"
      ? "Ha valamelyik ingatlan felkeltette az érdeklődésedet, válaszolj erre a levélre, vagy keress telefonon, és egyeztetünk a részletekről vagy a megtekintésről."
      : "Ha valamelyik ingatlan felkeltette az érdeklődését, válaszoljon erre a levélre, vagy kérem, keressen telefonon, és egyeztetünk a részletekről vagy a megtekintésről.";
  return {
    subject: OFFER_SUBJECT,
    body: `Kedves ${greetingName(leadName)}!\n\n${intro}\n\n${list}\n\n${closing}\n\nÜdvözlettel,\n${viewer.name}${phone ? `\nTelefon: ${phone}` : ""}\nCity Life Ingatlaniroda`,
  };
}

export interface ValidOffer {
  lead: { id: number; name: string };
  matches: OfferMatch[];
  sender: string;
  recipient: string;
  subject: string;
  body: string;
  actor: Pick<OfferViewer, "id" | "name">;
  requestId: string;
}

/** A kliens által küldött ajánlat ellenőrzése; feladó és címzett sosem a kérésből jön. */
export function validateOffer(
  context: {
    lead: { id: number; name: string; email: string } | undefined;
    matches: OfferMatch[];
    viewer: OfferViewer;
    senderMapJson?: string;
  },
  payload: Record<string, unknown>,
): ValidOffer {
  const { lead, viewer } = context;
  if (!lead) throw new DomainError(404, "Az ügyfél nem található vagy nincs hozzá hozzáférésed.");
  const sender = senderFor(viewer, context.senderMapJson);
  if (!sender)
    throw new DomainError(
      409,
      "A saját céges feladói címed még nincs beállítva. Kérd az adminisztrátort, hogy adja meg az Adminisztráció → Munkatársak oldalon.",
    );
  if (!RECIPIENT_PATTERN.test(lead.email.trim()))
    throw new DomainError(400, "Előbb rögzíts érvényes e-mail-címet az ügyfélkartonon.");

  const ids = payload.matchIds;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > MAX_OFFER_MATCHES ||
    !ids.every(Number.isSafeInteger) ||
    new Set(ids).size !== ids.length
  )
    throw new DomainError(400, "Válassz 1–20 párosított ingatlant.");
  const chosen = (ids as number[]).map((id) =>
    context.matches.find((match) => match.id === id && match.leadId === lead.id),
  );
  const matches = chosen.filter((match): match is OfferMatch => !!match);
  if (matches.length !== chosen.length || matches.some((match) => !ingatlanLink(match.url)))
    throw new DomainError(
      400,
      "Csak az ügyfélhez párosított, érvényes ingatlan.com-linkkel rendelkező ingatlan küldhető.",
    );

  const { subject, body, requestId } = payload;
  if (
    typeof subject !== "string" ||
    !subject.trim() ||
    subject.length > MAX_SUBJECT_CHARS ||
    /[\r\n\0]/.test(subject)
  )
    throw new DomainError(400, "A tárgy legfeljebb 200 karakter lehet, sortörés nélkül.");
  if (
    typeof body !== "string" ||
    !body.trim() ||
    body.length > MAX_BODY_CHARS ||
    body.includes("\0") ||
    matches.some((match) => !body.includes(ingatlanLink(match.url) as string))
  )
    throw new DomainError(
      400,
      "A levélben szerepeljen minden kiválasztott ingatlan linkje; a szöveg legfeljebb 12 000 karakter lehet.",
    );
  if (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId))
    throw new DomainError(400, "Érvénytelen küldési azonosító.");

  return {
    lead: { id: lead.id, name: lead.name },
    matches,
    sender,
    recipient: lead.email.trim().toLowerCase(),
    subject: subject.trim(),
    body: body.trim(),
    actor: { id: viewer.id, name: viewer.name },
    requestId,
  };
}

const base64 = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};
const utf8base64 = (value: string): string => base64(new TextEncoder().encode(value));

/** Base64url (Gmail `raw` mező, JWT szegmensek). */
export const base64url = (value: string | Uint8Array): string =>
  (typeof value === "string" ? utf8base64(value) : base64(value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** RFC 2047 kódolt fejléc, legfeljebb 42 bájtos darabokra bontva. */
function encodedHeader(value: string): string {
  const chunks: string[] = [];
  let chunk = "";
  let size = 0;
  for (const char of value) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 42) {
      chunks.push(chunk);
      chunk = "";
      size = 0;
    }
    chunk += char;
    size += bytes;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((part) => `=?UTF-8?B?${utf8base64(part)}?=`).join("\r\n ");
}

/** A levél törzse base64-ben, 76 karakteres sorokra tördelve. */
const transferBody = (value: string): string =>
  utf8base64(value)
    .match(/.{1,76}/g)
    ?.join("\r\n") ?? "";

/** Egyszerű szöveges MIME-levél; a válasz a feladó saját postafiókjába megy. */
export function mimeMessage(
  offer: Pick<ValidOffer, "sender" | "recipient" | "subject" | "body" | "actor">,
): string {
  const safeName = offer.actor.name.replace(/[\r\n\0]/g, " ");
  return [
    `From: ${encodedHeader(safeName)} <${offer.sender}>`,
    `To: ${offer.recipient}`,
    `Reply-To: ${offer.sender}`,
    `Subject: ${encodedHeader(offer.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    transferBody(offer.body.replace(/\r?\n/g, "\r\n")),
  ].join("\r\n");
}

/** A küldés ujjlenyomata: ugyanazzal a kérés-azonosítóval csak ugyanaz az ajánlat ismételhető. */
export async function offerFingerprint(
  offer: Pick<ValidOffer, "lead" | "sender" | "recipient" | "matches" | "subject" | "body">,
): Promise<string> {
  const input = JSON.stringify([
    offer.lead.id,
    offer.sender,
    offer.recipient,
    offer.matches.map((match) => match.id),
    offer.subject,
    offer.body,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
