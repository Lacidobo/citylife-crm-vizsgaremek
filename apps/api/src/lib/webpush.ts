// Web Push (RFC 8030) üzenet-előállítás Workers-kompatibilisen: aes128gcm tartalom-titkosítás
// (RFC 8291 / 8188) és VAPID (RFC 8292) ES256 hitelesítés WebCrypto-val. Nincs külső függőség.

export interface PushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
export interface VapidKeys {
  subject: string;
  /** Tömörítetlen P-256 nyilvános kulcs, base64url (65 bájt). */
  publicKey: string;
  /** P-256 titkos skalár, base64url (32 bájt). */
  privateKey: string;
}

type Bytes = Uint8Array;
/** A WebCrypto-típusok (workers-types) csak ArrayBuffer-t fogadnak; futásidőben minden nézet jó. */
const bs = (bytes: Uint8Array) => bytes as unknown as ArrayBuffer;
const encoder = new TextEncoder();
const RECORD_SIZE = 4096;
/** A maximális használható tartalom: rekordméret − fejléc (86) − AEAD-címke (17). */
export const MAX_PAYLOAD = RECORD_SIZE - 86 - 17;

export const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

export function fromBase64Url(value: string): Bytes {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(
    atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)),
    (c) => c.codePointAt(0) as number,
  );
}

const concat = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const imported = await crypto.subtle.importKey(
    "raw",
    bs(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, bs(data)));
}

/** HKDF (RFC 5869) egyetlen blokkra: Extract + Expand legfeljebb 32 bájtig. */
async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

/** aes128gcm-ben titkosított üzenettörzs (salt ‖ rs ‖ idlen ‖ kulcs ‖ titkosított rekord). */
export async function encryptPayload(
  subscription: PushSubscription,
  payload: Bytes,
  options: { pad?: boolean } = {},
): Promise<Bytes> {
  if (payload.byteLength > MAX_PAYLOAD)
    throw new Error(`Payload is ${payload.byteLength} bytes, the maximum is ${MAX_PAYLOAD}`);
  const uaPublic = fromBase64Url(subscription.keys.p256dh);
  const authSecret = fromBase64Url(subscription.keys.auth);
  if (uaPublic.byteLength !== 65 || uaPublic[0] !== 4)
    throw new Error("Subscription p256dh is not an uncompressed P-256 point");
  if (authSecret.byteLength !== 16) throw new Error("Subscription auth secret is not 16 bytes");

  const uaKey = await crypto.subtle.importKey(
    "raw",
    bs(uaPublic),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ephemeral = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const asPublic = new Uint8Array(
    (await crypto.subtle.exportKey("raw", ephemeral.publicKey)) as ArrayBuffer,
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      ephemeral.privateKey,
      256,
    ),
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyInfo = concat(encoder.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  const padded = new Uint8Array(((options.pad ?? true) ? MAX_PAYLOAD : payload.byteLength) + 1);
  padded.set(payload);
  padded[payload.byteLength] = 2; // utolsó rekord elválasztója
  const aesKey = await crypto.subtle.importKey(
    "raw",
    bs(cek),
    { name: "AES-GCM", length: 128 },
    false,
    ["encrypt"],
  );
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: bs(nonce) }, aesKey, bs(padded)),
  );

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, RECORD_SIZE);
  return concat(salt, recordSize, new Uint8Array([asPublic.byteLength]), asPublic, cipher);
}

/** VAPID `Authorization` fejléc a push-szolgáltató (aud) számára; 12 órás érvényességgel. */
export async function vapidAuthorization(
  endpoint: string,
  vapid: VapidKeys,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (!vapid.subject) throw new Error("Vapid subject is empty");
  if (!vapid.privateKey) throw new Error("Vapid private key is empty");
  if (!vapid.publicKey) throw new Error("Vapid public key is empty");
  const url = new URL(endpoint);
  if (url.protocol !== "https:")
    throw new Error(`Subscription endpoint is not https: ${url.protocol}`);
  const pub = fromBase64Url(vapid.publicKey);
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(pub.slice(1, 33)),
      y: toBase64Url(pub.slice(33, 65)),
      d: vapid.privateKey,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const b64json = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)));
  const signingInput = `${b64json({ typ: "JWT", alg: "ES256" })}.${b64json({ iat: nowSeconds, aud: url.origin, exp: nowSeconds + 720 * 60, sub: vapid.subject })}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      bs(encoder.encode(signingInput)),
    ),
  );
  return `vapid t=${signingInput}.${toBase64Url(signature)}, k=${vapid.publicKey}`;
}

export interface PushMessage {
  data: unknown;
  ttl?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
  topic?: string;
}

/** Kész `fetch` argumentumok egy push-üzenet elküldéséhez. */
export async function buildPushRequest(
  message: PushMessage,
  subscription: PushSubscription,
  vapid: VapidKeys,
): Promise<{ method: "post"; headers: Record<string, string>; body: Uint8Array }> {
  const text =
    typeof message.data === "string" || typeof message.data === "number"
      ? message.data.toString()
      : JSON.stringify(message.data);
  const body = await encryptPayload(subscription, encoder.encode(text));
  return {
    method: "post",
    headers: {
      authorization: await vapidAuthorization(subscription.endpoint, vapid),
      ttl: String(message.ttl || 60),
      ...(message.urgency ? { urgency: message.urgency } : {}),
      ...(message.topic ? { topic: message.topic } : {}),
      "content-encoding": "aes128gcm",
      "content-length": String(body.byteLength),
      "content-type": "application/octet-stream",
    },
    body,
  };
}

/** Csak ismert, https-es push-szolgáltatók endpointjai engedélyezettek (SSRF-védelem). */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash)
      return false;
    return (
      ["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"].includes(
        url.hostname,
      ) || url.hostname.endsWith(".notify.windows.com")
    );
  } catch {
    return false;
  }
}
