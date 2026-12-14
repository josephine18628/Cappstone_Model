// Shared auth helpers for Pages Functions: password hashing, sessions, JSON responses.
export const SESSION_COOKIE = "__Host-kowari_session";
export const DEFAULT_AVATAR_STYLE = "open-peeps";

// Profile pictures come from DiceBear (https://www.dicebear.com); only these styles can be chosen
export const AVATAR_STYLES = ["open-peeps", "notionists", "lorelei", "adventurer", "avataaars", "micah", "personas", "big-smile", "thumbs", "fun-emoji", "bottts-neutral", "croodles"];

export function avatarOf(row) {
  return { style: AVATAR_STYLES.includes(row.avatar_style) ? row.avatar_style : DEFAULT_AVATAR_STYLE, seed: row.avatar_seed || row.id || row.email || "kowari" };
}

// Workers caps PBKDF2 at 100k iterations
const PBKDF2_ITERATIONS = 100000;
const REMEMBER_SECONDS = 30 * 24 * 60 * 60;
const SHORT_SECONDS = 24 * 60 * 60;
const enc = new TextEncoder();

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const b64url = (buf) => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16)), iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, iterations, salt] = String(stored || "").split("$");
  // A malformed stored hash never matches (and never throws)
  if (scheme !== "pbkdf2-sha256" || !/^\d+$/.test(iterations || "") || !salt) return false;
  let saltBytes;
  try {
    saltBytes = unb64(salt);
  } catch {
    return false;
  }
  const candidate = await hashPassword(password, saltBytes, Number(iterations));
  const a = enc.encode(candidate);
  const b = enc.encode(stored);
  return a.length === b.length && crypto.subtle.timingSafeEqual(a, b);
}

// Used when the email doesn't exist so a failed login takes as long as a real one
export const DUMMY_HASH = "pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export async function sha256(value) {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

// Returns the Set-Cookie value for the new session
export async function createSession(env, userId, remember) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const maxAge = remember ? REMEMBER_SECONDS : SHORT_SECONDS;
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?").bind(userId, now),
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256(token), userId, now + maxAge * 1000, now),
  ]);
  // Without "remember me" the cookie lasts until the browser closes
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax${remember ? `; Max-Age=${maxAge}` : ""}`;
}

export async function getSessionUser(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const user = await env.DB.prepare(
    "SELECT u.id, u.name, u.email, u.created_at, u.avatar_style, u.avatar_seed, u.onboarded_at, u.last_seen_at, s.id AS session_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?"
  ).bind(await sha256(token), Date.now()).first();
  if (!user) return null;
  // Everyone gets a profile picture: their saved DiceBear choice, or one generated from their id
  user.avatar = { style: user.avatar_style || DEFAULT_AVATAR_STYLE, seed: user.avatar_seed || user.id };
  delete user.avatar_style;
  delete user.avatar_seed;
  return user;
}

// Returns the Set-Cookie value that clears the session cookie
export async function destroySession(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256(token)).run();
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

export const isValidEmail = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
