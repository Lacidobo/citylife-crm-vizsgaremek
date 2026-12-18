import { describe, expect, it } from "vitest";
import {
  buildPushRequest,
  encryptPayload,
  fromBase64Url,
  isAllowedPushEndpoint,
  MAX_PAYLOAD,
  toBase64Url,
  vapidAuthorization,
} from "../src/lib/webpush";

const enc = new TextEncoder();
const bs = (b: Uint8Array) => b as unknown as ArrayBuffer;

async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey(
    "raw",
    bs(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, bs(data)));
}
const cat = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of p) {
    out.set(x, o);
    o += x.length;
  }
  return out;
};
const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) =>
  (await hmac(await hmac(salt, ikm), cat(info, new Uint8Array([1])))).slice(0, len);

/** A fogadó oldali visszafejtés (RFC 8291 §3.4), a küldőtől függetlenül megírva. */
async function decrypt(
  body: Uint8Array,
  uaPrivate: CryptoKey,
  uaPublic: Uint8Array,
  authSecret: Uint8Array,
) {
  const salt = body.slice(0, 16);
  const idlen = body[20] as number;
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey(
    "raw",
    bs(asPublic),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      uaPrivate,
      256,
    ),
  );
  const ikm = await hkdf(
    authSecret,
    shared,
    cat(enc.encode("WebPush: info\0"), uaPublic, asPublic),
    32,
  );
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", bs(cek), { name: "AES-GCM" }, false, [
    "decrypt",
  ]);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: bs(nonce) }, key, bs(cipher)),
  );
  let end = plain.length;
  while (end > 0 && plain[end - 1] === 0) end--;
  expect(plain[end - 1]).toBe(2); // elválasztó
  return {
    text: new TextDecoder().decode(plain.slice(0, end - 1)),
    recordSize: new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0),
    cipherLength: cipher.length,
  };
}

async function recipient() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    pair,
    pub,
    auth,
    sub: {
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      keys: { p256dh: toBase64Url(pub), auth: toBase64Url(auth) },
    },
  };
}

describe("web push titkosítás", () => {
  it("a fogadó visszafejti a tartalmat (ékezetekkel), a rekord pontosan 4096 bájt", async () => {
    const r = await recipient();
    const text = JSON.stringify({ title: "Új ügyfelet kaptál", body: "Árvíztűrő tükörfúrógép" });
    const body = await encryptPayload(r.sub, enc.encode(text));
    const out = await decrypt(body, r.pair.privateKey, r.pub, r.auth);
    expect(out.text).toBe(text);
    expect(out.recordSize).toBe(4096);
    expect(out.cipherLength).toBe(MAX_PAYLOAD + 1 + 16); // párnázott rekord + GCM címke
  });
  it("kétszer titkosítva eltérő (új só és kulcs), de ugyanaz a tartalom", async () => {
    const r = await recipient();
    const a = await encryptPayload(r.sub, enc.encode("x"));
    const b = await encryptPayload(r.sub, enc.encode("x"));
    expect(toBase64Url(a)).not.toBe(toBase64Url(b));
    expect((await decrypt(a, r.pair.privateKey, r.pub, r.auth)).text).toBe("x");
    expect((await decrypt(b, r.pair.privateKey, r.pub, r.auth)).text).toBe("x");
  });
  it("párnázás nélkül rövidebb, a határ felett hibát dob, hibás kulcsot elutasít", async () => {
    const r = await recipient();
    const short = await encryptPayload(r.sub, enc.encode("rövid"), { pad: false });
    expect(short.length).toBeLessThan(200);
    expect((await decrypt(short, r.pair.privateKey, r.pub, r.auth)).text).toBe("rövid");
    await expect(encryptPayload(r.sub, new Uint8Array(MAX_PAYLOAD + 1))).rejects.toThrow(/maximum/);
    await expect(
      encryptPayload(
        { ...r.sub, keys: { ...r.sub.keys, auth: toBase64Url(new Uint8Array(8)) } },
        enc.encode("x"),
      ),
    ).rejects.toThrow(/16 bytes/);
    await expect(
      encryptPayload(
        { ...r.sub, keys: { ...r.sub.keys, p256dh: toBase64Url(new Uint8Array(65)) } },
        enc.encode("x"),
      ),
    ).rejects.toThrow(/uncompressed/);
  });
});

describe("VAPID", () => {
  async function vapidKeys() {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
    const pub = new Uint8Array(
      (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer,
    );
    return {
      pair,
      keys: {
        subject: "mailto:admin@example.com",
        publicKey: toBase64Url(pub),
        privateKey: jwk.d as string,
      },
    };
  }
  it("az aláírás a nyilvános kulccsal érvényes; aud/exp/sub helyes", async () => {
    const { pair, keys } = await vapidKeys();
    const header = await vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      keys,
      1_000_000,
    );
    const [, rest] = header.split("vapid t=");
    const [jwt, k] = (rest as string).split(", k=");
    expect(k).toBe(keys.publicKey);
    const [h, p, s] = (jwt as string).split(".") as [string, string, string];
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(p)));
    expect(claims).toEqual({
      iat: 1_000_000,
      aud: "https://fcm.googleapis.com",
      exp: 1_000_000 + 43_200,
      sub: keys.subject,
    });
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pair.publicKey,
      bs(fromBase64Url(s)),
      bs(enc.encode(`${h}.${p}`)),
    );
    expect(ok).toBe(true);
  });
  it("hiányzó adat és nem https endpoint hiba", async () => {
    const { keys } = await vapidKeys();
    await expect(vapidAuthorization("http://x.example/a", keys)).rejects.toThrow(/not https/);
    await expect(
      vapidAuthorization("https://x.example/a", { ...keys, subject: "" }),
    ).rejects.toThrow(/subject/);
    await expect(
      vapidAuthorization("https://x.example/a", { ...keys, privateKey: "" }),
    ).rejects.toThrow(/private/);
  });
  it("buildPushRequest fejlécek", async () => {
    const r = await recipient();
    const { keys } = await vapidKeys();
    const req = await buildPushRequest(
      { data: { a: 1 }, ttl: 3600, urgency: "normal", topic: "t" },
      r.sub,
      keys,
    );
    expect(req.method).toBe("post");
    expect(req.headers.ttl).toBe("3600");
    expect(req.headers.urgency).toBe("normal");
    expect(req.headers["content-encoding"]).toBe("aes128gcm");
    expect(req.headers["content-length"]).toBe(String(req.body.byteLength));
  });
});

describe("push endpoint szűrés (SSRF)", () => {
  it.each([
    ["https://fcm.googleapis.com/fcm/send/x", true],
    ["https://updates.push.services.mozilla.com/wpush/v2/x", true],
    ["https://web.push.apple.com/x", true],
    ["https://db5.notify.windows.com/x", true],
    ["http://fcm.googleapis.com/x", false],
    ["https://fcm.googleapis.com:8443/x", false],
    ["https://user:pw@fcm.googleapis.com/x", false],
    ["https://fcm.googleapis.com/x#frag", false],
    ["https://evil.example/x", false],
    ["https://evil.notify.windows.com.evil.example/x", false],
    ["nem url", false],
  ])("%s → %s", (url, expected) => {
    expect(isAllowedPushEndpoint(url)).toBe(expected);
  });
});
