// AES-256-GCM for the QuickBooks tokens and company ID. The key comes from server secrets, never the database.
const PREFIX = "enc1:";
const enc = new TextEncoder();
let keyP: Promise<CryptoKey> | null = null;

function key(secret: string) {
  return keyP ??= crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"]).then((base) =>
    crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: enc.encode("dunham-field"), info: enc.encode("qbo-tokens-v1") },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
    ));
}

export const isSealed = (v: string) => v.startsWith(PREFIX);

export async function seal(secret: string, plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(secret), enc.encode(plain)));
  return PREFIX + btoa(String.fromCharCode(...iv, ...ct));
}

// Values saved before encryption was added come back unchanged.
export async function open(secret: string, v: string) {
  if (!isSealed(v)) return v;
  const b = Uint8Array.from(atob(v.slice(PREFIX.length)), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12) }, await key(secret), b.slice(12));
  return new TextDecoder().decode(pt);
}
