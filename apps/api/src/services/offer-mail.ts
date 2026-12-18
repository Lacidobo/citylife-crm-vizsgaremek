// Ingatlanajánló e-mail küldése Gmailen: tartományszintű delegálású szolgáltatásfiókkal (csak gmail.send).
// A régi cloudflare/mail/offers.mjs és worker.mjs küldési része; a levelek törzse nem tárolódik.
import {
  base64url,
  DomainError,
  mimeMessage,
  offerFingerprint,
  type ValidOffer,
} from "@crm/domain";
import type { Bindings } from "../types";

const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const MAIL_ENDPOINT = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

/** Napi keret feladónként, és ennyi idő kell két küldés között. */
export const DAILY_OFFER_LIMIT = 20;
export const OFFER_INTERVAL_MS = 60_000;

/** `retrySafe`: a levél biztosan nem ment el, így ugyanaz a küldés új azonosítóval újrapróbálható. */
export class OfferError extends DomainError {
  retrySafe = false;
}

export type Transport = (input: string, init: RequestInit) => Promise<Response>;

interface ServiceAccount {
  client_email: string;
  private_key: string;
  private_key_id?: string;
}

/** A beállított szolgáltatásfiók-kulcs; `null`, ha hiányzik vagy nem szolgáltatásfiók. */
function credentialOf(env: Pick<Bindings, "GOOGLE_SERVICE_ACCOUNT_JSON">): ServiceAccount | null {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) return null;
  try {
    const parsed = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) as Record<string, unknown>;
    return parsed.type === "service_account" &&
      typeof parsed.client_email === "string" &&
      typeof parsed.private_key === "string"
      ? (parsed as unknown as ServiceAccount)
      : null;
  } catch {
    return null;
  }
}

export const mailReady = (env: Pick<Bindings, "GOOGLE_SERVICE_ACCOUNT_JSON">): boolean =>
  credentialOf(env) !== null;

/** A feladó nevében kért, 5 percig érvényes hozzáférési token (JWT-bearer csere). */
export async function delegatedToken(
  env: Pick<Bindings, "GOOGLE_SERVICE_ACCOUNT_JSON">,
  sender: string,
  transport: Transport,
): Promise<string> {
  const credential = credentialOf(env);
  if (!credential)
    throw new OfferError(503, "Az e-mail-küldés szerveroldali hitelesítése még nincs beállítva.");
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: credential.private_key_id }),
  );
  const payload = base64url(
    JSON.stringify({
      iss: credential.client_email,
      sub: sender,
      scope: SEND_SCOPE,
      aud: TOKEN_ENDPOINT,
      iat: now,
      exp: now + 300,
    }),
  );
  const unsigned = `${header}.${payload}`;
  const pem = credential.private_key.replace(
    /-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,
    "",
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (char) => char.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = base64url(
    new Uint8Array(
      await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)),
    ),
  );
  const response = await transport(TOKEN_ENDPOINT, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }).toString(),
  });
  if (!response.ok) {
    let details: { error?: unknown } | undefined;
    try {
      details = (await response.json()) as { error?: unknown };
    } catch {
      // A hibakód nem kötelező.
    }
    const code =
      typeof details?.error === "string" && /^[a-z_]+$/.test(details.error)
        ? details.error
        : "token_rejected";
    throw new OfferError(
      503,
      `A Google-hitelesítés sikertelen (${code}). A levél nem lett elküldve. Ellenőrizni kell a tartományszintű delegálást és a feladói postafiókot.`,
    );
  }
  const token = (await response.json()) as { access_token?: unknown };
  if (typeof token.access_token !== "string" || !token.access_token)
    throw new OfferError(503, "A Google hitelesítési válasza hibás.");
  return token.access_token;
}

const UNCERTAIN =
  "A küldés eredménye bizonytalan. Ellenőrizd a Gmail Elküldött mappáját; ne küldd újra automatikusan.";

/** A levél elküldése; `onDispatch` a tényleges Gmail-hívás előtt fut (onnantól a kimenet bizonytalan lehet). */
export async function sendGmail(
  offer: ValidOffer,
  env: Pick<Bindings, "GOOGLE_SERVICE_ACCOUNT_JSON">,
  transport: Transport,
  onDispatch: () => Promise<void> = async () => {},
): Promise<string> {
  const accessToken = await delegatedToken(env, offer.sender, transport);
  await onDispatch();
  let response: Response;
  try {
    response = await transport(MAIL_ENDPOINT, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: base64url(mimeMessage(offer)) }),
    });
  } catch {
    throw new OfferError(502, UNCERTAIN);
  }
  if (!response.ok)
    throw new OfferError(
      response.status === 429 ? 429 : 502,
      "A Gmail nem fogadta el a küldést. Ellenőrizni kell a küldési jogosultságot vagy a küldési korlátot.",
    );
  let sent: { id?: unknown };
  try {
    sent = (await response.json()) as { id?: unknown };
  } catch {
    throw new OfferError(
      502,
      "A küldés eredménye bizonytalan. Ellenőrizd a Gmail Elküldött mappáját.",
    );
  }
  if (typeof sent.id !== "string" || !sent.id)
    throw new OfferError(
      502,
      "A küldés eredménye bizonytalan. Ellenőrizd a Gmail Elküldött mappáját.",
    );
  return sent.id;
}

/**
 * Az ajánlat kiküldése: foglalás a `crm_email_offers` táblában (percenként egy, naponta legfeljebb 20,
 * azonos kérés-azonosítóval nem ismételhető), Gmail-küldés, majd a lead idővonalára jegyzet.
 * Ha a Gmail-küldés már megkezdődött, bizonytalan kimenetnél sosem küld újra automatikusan.
 */
export async function sendOffer(
  env: Pick<Bindings, "DB" | "GOOGLE_SERVICE_ACCOUNT_JSON">,
  offer: ValidOffer,
  transport: Transport = fetch,
): Promise<{ sent: true; duplicate?: true; historyPending?: true }> {
  if (!mailReady(env))
    throw new OfferError(503, "Az e-mail-küldés hitelesítése még nincs beállítva.");
  const hash = await offerFingerprint(offer);
  const existing = await env.DB.prepare(
    "SELECT status, fingerprint FROM crm_email_offers WHERE actor_id=? AND request_id=?",
  )
    .bind(offer.actor.id, offer.requestId)
    .first<{ status: string; fingerprint: string }>();
  if (existing) {
    if (existing.fingerprint !== hash)
      throw new OfferError(409, "Ezzel az azonosítóval másik ajánlatot készítettél elő.");
    if (existing.status === "sent") return { sent: true, duplicate: true };
    const error = new OfferError(
      409,
      existing.status === "failed"
        ? "A korábbi próbálkozás a hitelesítésnél meghiúsult. A levél nem lett elküldve; újra próbálhatod."
        : "Ez a küldés már elindult. Ellenőrizd a Gmail Elküldött mappáját, mielőtt újra küldesz.",
    );
    error.retrySafe = existing.status === "failed";
    throw error;
  }

  const now = new Date().toISOString();
  const sinceMinute = new Date(Date.now() - OFFER_INTERVAL_MS).toISOString();
  const sinceDay = new Date(Date.now() - 86_400_000).toISOString();
  const reserved = await env.DB.prepare(
    `INSERT OR IGNORE INTO crm_email_offers (actor_id,request_id,lead_id,sender,recipient,match_ids,fingerprint,status,created_at)
     SELECT ?,?,?,?,?,?,?,'pending',? WHERE NOT EXISTS (SELECT 1 FROM crm_email_offers WHERE actor_id=? AND created_at>?) AND (SELECT COUNT(*) FROM crm_email_offers WHERE actor_id=? AND created_at>?) < ${DAILY_OFFER_LIMIT}`,
  )
    .bind(
      offer.actor.id,
      offer.requestId,
      offer.lead.id,
      offer.sender,
      offer.recipient,
      JSON.stringify(offer.matches.map((match) => match.id)),
      hash,
      now,
      offer.actor.id,
      sinceMinute,
      offer.actor.id,
      sinceDay,
    )
    .run();
  if (!reserved.meta?.changes)
    throw new OfferError(
      429,
      "Várj egy percet az újabb küldés előtt. A napi keret feladónként 20 ajánlólevél.",
    );

  let dispatched = false;
  let messageId: string;
  try {
    messageId = await sendGmail(offer, env, transport, async () => {
      await env.DB.prepare(
        "UPDATE crm_email_offers SET status='dispatching' WHERE actor_id=? AND request_id=? AND status='pending'",
      )
        .bind(offer.actor.id, offer.requestId)
        .run();
      dispatched = true;
    });
  } catch (error) {
    await env.DB.prepare("UPDATE crm_email_offers SET status=? WHERE actor_id=? AND request_id=?")
      .bind(dispatched ? "unknown" : "failed", offer.actor.id, offer.requestId)
      .run();
    const failure =
      error instanceof OfferError
        ? error
        : new OfferError(503, "Az e-mail-hitelesítés nem sikerült. A levél nem lett elküldve.");
    failure.retrySafe = !dispatched;
    throw failure;
  }

  const sentAt = new Date().toISOString();
  const note = `E-mail-ajánlat elküldve. Feladó: ${offer.sender}. Címzett: ${offer.recipient}. Ingatlanok: ${offer.matches.map((match) => `#${match.id} – ${match.title}`).join("; ")}.`;
  try {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE crm_email_offers SET status='sent',gmail_message_id=?,sent_at=? WHERE actor_id=? AND request_id=?",
      ).bind(messageId, sentAt, offer.actor.id, offer.requestId),
      env.DB.prepare(
        "INSERT INTO crm_lead_notes (lead_id,kind,body,actor_id,actor_name,created_at) VALUES (?,'note',?,?,?,?)",
      ).bind(offer.lead.id, note, offer.actor.id, offer.actor.name, sentAt),
    ]);
  } catch {
    // A Gmail-küldés már sikerült: helyi naplózási hiba miatt sosem küldünk újra.
    return { sent: true, historyPending: true };
  }
  return { sent: true };
}
