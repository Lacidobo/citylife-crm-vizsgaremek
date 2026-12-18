import { beforeAll, describe, expect, it } from "vitest";
import { cachedKeyReader, clearKeyCache, verifiedAccessEmail } from "../src/lib/access";

const TEAM = "acme.cloudflareaccess.com";
const AUD = "aud-123";
const NOW = 1_800_000_000;
const enc = new TextEncoder();
const b64 = (bytes: Uint8Array) =>
  btoa(String.fromCodePoint(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const b64json = (v: unknown) => b64(enc.encode(JSON.stringify(v)));
const bs = (b: Uint8Array) => b as unknown as ArrayBuffer;

let signingKey: CryptoKey;
let otherKey: CryptoKey;
let jwks: { keys: unknown[] };

async function newPair() {
  return (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
}

beforeAll(async () => {
  const pair = await newPair();
  signingKey = pair.privateKey;
  otherKey = (await newPair()).privateKey;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  jwks = { keys: [{ ...jwk, kid: "k1", alg: "RS256", use: "sig" }] };
});

const baseClaims = () => ({
  iss: `https://${TEAM}`,
  aud: [AUD],
  type: "app",
  sub: "user-1",
  exp: NOW + 600,
  iat: NOW - 10,
  email: "Ember@Example.TEST",
});

async function token(
  claims: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
  key: CryptoKey = signingKey,
) {
  const h = b64json({ alg: "RS256", kid: "k1", ...header });
  const p = b64json({ ...baseClaims(), ...claims });
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, bs(enc.encode(`${h}.${p}`))),
  );
  return `${h}.${p}.${b64(sig)}`;
}

const verify = (
  t: string | null | undefined,
  over: { teamDomain?: string; audience?: string; keys?: unknown } = {},
) =>
  verifiedAccessEmail(
    t,
    { teamDomain: over.teamDomain ?? TEAM, audience: over.audience ?? AUD },
    async () => ("keys" in over ? over.keys : jwks),
    NOW,
  );

describe("Access JWT ellenőrzés", () => {
  it("érvényes token: kisbetűs e-mail", async () => {
    expect(await verify(await token())).toBe("ember@example.test");
  });
  it.each([
    ["lejárt", { exp: NOW - 1 }],
    ["jövőbeli iat", { iat: NOW + 120 }],
    ["jövőbeli nbf", { nbf: NOW + 120 }],
    ["rossz kiállító", { iss: "https://evil.cloudflareaccess.com" }],
    ["rossz célközönség", { aud: ["masik"] }],
    ["aud nem tömb", { aud: AUD }],
    ["nem 'app' típus", { type: "service" }],
    ["hiányzó sub", { sub: "" }],
    ["hibás e-mail", { email: "nem-email" }],
    ["hiányzó e-mail", { email: undefined }],
    ["nem szám exp", { exp: "soha" }],
  ])("elutasítja: %s", async (_name, claims) => {
    expect(await verify(await token(claims as Record<string, unknown>))).toBeNull();
  });
  it("elutasítja: idegen kulccsal aláírt, hamis aláírás, ismeretlen kid, nem RS256, crit fejléc", async () => {
    expect(await verify(await token({}, {}, otherKey))).toBeNull();
    const good = await token();
    const [h, p, s] = good.split(".") as [string, string, string];
    expect(await verify(`${h}.${p}.${s.slice(0, -4)}AAAA`)).toBeNull();
    expect(await verify(await token({}, { kid: "ismeretlen" }))).toBeNull();
    expect(await verify(await token({}, { alg: "none" }))).toBeNull();
    expect(await verify(await token({}, { alg: "HS256" }))).toBeNull();
    expect(await verify(await token({}, { crit: ["x"] }))).toBeNull();
  });
  it("elutasítja: hiányzó/rossz formátumú token, rossz beállítás, hibás kulcslista", async () => {
    for (const t of [null, undefined, "", "a.b", "a.b.c.d", "###.###.###", "x".repeat(16385)])
      expect(await verify(t as string)).toBeNull();
    const t = await token();
    expect(await verify(t, { teamDomain: "evil.example.com" })).toBeNull();
    expect(await verify(t, { teamDomain: "" })).toBeNull();
    expect(await verify(t, { audience: "" })).toBeNull();
    expect(await verify(t, { keys: null })).toBeNull();
    expect(await verify(t, { keys: { keys: "nem tömb" } })).toBeNull();
    expect(
      await verify(t, { keys: { keys: [{ ...(jwks.keys[0] as object), kty: "EC" }] } }),
    ).toBeNull();
    expect(
      await verify(t, { keys: { keys: [{ ...(jwks.keys[0] as object), use: "enc" }] } }),
    ).toBeNull();
  });
});

describe("kulcs-gyorsítótár", () => {
  it("10 percig egyszer tölt le, utána újra; hibás válasz kivétel", async () => {
    clearKeyCache();
    let calls = 0;
    let clock = 0;
    const fetcher = (async () => {
      calls++;
      return Response.json(jwks);
    }) as unknown as typeof fetch;
    const read = cachedKeyReader(fetcher, () => clock);
    await read("https://x/certs");
    await read("https://x/certs");
    expect(calls).toBe(1);
    clock = 11 * 60 * 1000;
    await read("https://x/certs");
    expect(calls).toBe(2);
    clearKeyCache();
    const failing = cachedKeyReader(
      (async () => new Response("no", { status: 500 })) as unknown as typeof fetch,
      () => 0,
    );
    await expect(failing("https://y/certs")).rejects.toThrow(/unavailable/);
  });
});
