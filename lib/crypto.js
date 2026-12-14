// Encryption at rest for third-party tokens (GitHub). AES-256-GCM with a random 12-byte IV per value; the key
// is KOWARI_SECRET_KEY, 32 random bytes in base64. Stored format: "v1.<iv base64url>.<ciphertext base64url>".
const b64url = {
  encode(bytes) {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(text) {
    const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

const keys = new Map();
async function keyFrom(secret) {
  if (!secret) throw new Error("KOWARI_SECRET_KEY isn't set: Kowari can't store connected accounts safely.");
  if (keys.has(secret)) return keys.get(secret);
  let raw;
  try {
    raw = Uint8Array.from(atob(secret.trim()), (c) => c.charCodeAt(0));
  } catch {
    raw = null;
  }
  if (!raw || raw.length !== 32) throw new Error("KOWARI_SECRET_KEY must be 32 random bytes in base64 (openssl rand -base64 32).");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  keys.set(secret, key);
  return key;
}

export const hasSecretKey = (env) => Boolean(env && env.KOWARI_SECRET_KEY);

export async function encrypt(env, plaintext) {
  const key = await keyFrom(env.KOWARI_SECRET_KEY);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(String(plaintext))));
  return `v1.${b64url.encode(iv)}.${b64url.encode(data)}`;
}

export async function decrypt(env, stored) {
  const [version, iv, data] = String(stored || "").split(".");
  if (version !== "v1" || !iv || !data) throw new Error("Unreadable stored token");
  const key = await keyFrom(env.KOWARI_SECRET_KEY);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64url.decode(iv) }, key, b64url.decode(data));
  return new TextDecoder().decode(plain);
}

export { b64url };
