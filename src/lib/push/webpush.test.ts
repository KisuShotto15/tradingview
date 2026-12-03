import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { b64urlDecode, b64urlEncode, encryptPayload, vapidAuthorization } from "./webpush";

// The receiving browser's half of RFC 8291, to check the sender's against.
async function decrypt(body: Uint8Array<ArrayBuffer>, ua: CryptoKeyPair, auth: Uint8Array<ArrayBuffer>) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPub = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
  const asKey = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256));
  const hk = async (salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, n: number) =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info },
      await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  const enc = (s: string) => new TextEncoder().encode(s);
  const ikm = await hk(auth, ecdh, new Uint8Array([...enc("WebPush: info\0"), ...uaPub, ...asPub]), 32);
  const cek = await hk(salt, ikm, enc("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hk(salt, ikm, enc("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, cipher));
  expect(plain[plain.length - 1]).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

describe("encryptPayload", () => {
  it("round-trips through the browser's side of RFC 8291", async () => {
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const p256dh = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey)));
    const body = await encryptPayload('{"title":"x"}', { p256dh, auth: b64urlEncode(auth) });
    expect(await decrypt(body, ua, auth)).toBe('{"title":"x"}');
    expect([...body.slice(16, 20)]).toEqual([0, 0, 16, 0]);
  });
});

describe("vapidAuthorization", () => {
  it("signs an ES256 JWT for the push service's origin", async () => {
    const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const pub = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
    const h = await vapidAuthorization("https://push.example.com/abc", { publicKey: pub, privateKey: jwk.d!, subject: "mailto:a@b.c" }, 1000);
    const [, t, k] = h.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(pub);
    const [hd, cl, sg] = t.split(".");
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(cl)));
    expect(claims.aud).toBe("https://push.example.com");
    expect(claims.exp).toBe(1000 + 12 * 3600);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, b64urlDecode(sg), new TextEncoder().encode(`${hd}.${cl}`));
    expect(ok).toBe(true);
  });
});
