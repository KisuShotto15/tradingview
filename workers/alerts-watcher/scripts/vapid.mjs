// Prints a fresh VAPID key pair (base64url). Run once:
//   node workers/alerts-watcher/scripts/vapid.mjs
// The public key goes to the app (NEXT_PUBLIC_VAPID_PUBLIC_KEY) and to the
// Worker (VAPID_PUBLIC_KEY); the private key only to the Worker, as a secret.
// Changing the pair later invalidates every existing subscription.
const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
const b64 = (b) => Buffer.from(b).toString("base64url");
console.log("VAPID_PUBLIC_KEY=" + b64(raw));
console.log("VAPID_PRIVATE_KEY=" + jwk.d);
