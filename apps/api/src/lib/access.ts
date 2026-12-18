// Cloudflare Access JWT (RS256) ellenőrzése a csapat nyilvános kulcsaival.
// A régi implementáció (access-verify.js) szigorú ellenőrzéseit tartja meg; újdonság: a kulcsok
// memóriában gyorsítótárazva (a régi minden kérésnél letöltötte őket).

interface Jwk extends JsonWebKey {
  kid?: string;
}
interface KeySet {
  keys: Jwk[];
}

function decode(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid JWT encoding");
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

function decodeJson(value: string): Record<string, unknown> {
  const parsed = JSON.parse(new TextDecoder().decode(decode(value)));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("Invalid JWT object");
  return parsed as Record<string, unknown>;
}

export type KeyReader = (url: string) => Promise<unknown>;

const KEY_TTL_MS = 10 * 60 * 1000;
const keyCache = new Map<string, { at: number; keys: unknown }>();

/** Alap kulcsolvasó: a Workers `fetch`, 10 perces memória-gyorsítótárral. */
export const cachedKeyReader =
  (fetcher: typeof fetch = fetch, now: () => number = Date.now): KeyReader =>
  async (url) => {
    const hit = keyCache.get(url);
    if (hit && now() - hit.at < KEY_TTL_MS) return hit.keys;
    const response = await fetcher(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Access verification unavailable");
    const keys = await response.json();
    keyCache.set(url, { at: now(), keys });
    return keys;
  };

export function clearKeyCache(): void {
  keyCache.clear();
}

export interface AccessSettings {
  teamDomain: string;
  audience: string;
}

/** Ellenőrzött e-mail (kisbetűs) vagy null, ha a token érvénytelen. */
export async function verifiedAccessEmail(
  assertion: string | null | undefined,
  settings: AccessSettings,
  readKeys: KeyReader,
  nowSeconds: number = Date.now() / 1000,
): Promise<string | null> {
  if (
    !assertion ||
    assertion.length > 16384 ||
    !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(settings.teamDomain) ||
    !settings.audience
  ) {
    return null;
  }
  try {
    const parts = assertion.split(".");
    if (parts.length !== 3) return null;
    const header = decodeJson(parts[0] as string);
    const claims = decodeJson(parts[1] as string);
    const issuer = `https://${settings.teamDomain}`;
    if (header.alg !== "RS256" || typeof header.kid !== "string" || header.crit !== undefined)
      return null;
    if (
      claims.iss !== issuer ||
      !Array.isArray(claims.aud) ||
      !claims.aud.includes(settings.audience)
    )
      return null;
    if (claims.type !== "app" || typeof claims.sub !== "string" || !claims.sub) return null;
    if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= nowSeconds)
      return null;
    if (
      typeof claims.iat !== "number" ||
      !Number.isFinite(claims.iat) ||
      claims.iat > nowSeconds + 60
    )
      return null;
    if (
      claims.nbf !== undefined &&
      (typeof claims.nbf !== "number" ||
        !Number.isFinite(claims.nbf) ||
        claims.nbf > nowSeconds + 60)
    )
      return null;
    if (typeof claims.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email))
      return null;
    const keys = (await readKeys(`${issuer}/cdn-cgi/access/certs`)) as KeySet | null;
    if (!keys || typeof keys !== "object" || !("keys" in keys) || !Array.isArray(keys.keys))
      return null;
    const jwk = keys.keys.find((key) => key.kid === header.kid);
    if (
      !jwk?.kty ||
      jwk.kty !== "RSA" ||
      (jwk.alg && jwk.alg !== "RS256") ||
      (jwk.use && jwk.use !== "sig")
    )
      return null;
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      decode(parts[2] as string),
      signed,
    );
    return ok ? claims.email.toLowerCase() : null;
  } catch {
    return null;
  }
}
