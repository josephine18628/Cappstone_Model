// Agents connect to Kowari's MCP server with a bearer token: a personal access token made in
// Settings, or one issued through OAuth when an app (Claude, ChatGPT, …) connects. Tokens are stored
// only as SHA-256 hashes, like sessions.
import { sha256, b64url, DEFAULT_AVATAR_STYLE } from "./auth.js";

export const ACCESS_TTL_MS = 60 * 60 * 1000; // OAuth access tokens: 1 hour
export const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000; // refresh tokens: 90 days
export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_PERSONAL_TOKENS = 20;

const randomToken = (prefix) => `${prefix}_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;

async function insertToken(env, { userId, kind, name, clientId = null, parentId = null, ttl = null, prefix }) {
  const token = randomToken(prefix);
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare("INSERT INTO api_tokens (id, user_id, kind, name, token_hash, prefix, client_id, parent_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, userId, kind, name, await sha256(token), token.slice(0, 12), clientId, parentId, now, ttl ? now + ttl : null).run();
  return { id, token };
}

export const createPersonalToken = (env, userId, name) => insertToken(env, { userId, kind: "personal", name, prefix: "kow" });

// An OAuth grant: an access token and a refresh token that can renew it
export async function issueOAuthTokens(env, { userId, clientId, clientName, grantId = null }) {
  const access = await insertToken(env, { userId, kind: "oauth", name: clientName, clientId, parentId: grantId, ttl: ACCESS_TTL_MS, prefix: "kat" });
  const refresh = await insertToken(env, { userId, kind: "refresh", name: clientName, clientId, parentId: grantId || access.id, ttl: REFRESH_TTL_MS, prefix: "krt" });
  return { access_token: access.token, token_type: "Bearer", expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh.token, scope: "kowari" };
}

// Exchange a refresh token (each is single use: a new pair replaces it)
export async function refreshOAuthTokens(env, refreshToken, clientId) {
  const row = await env.DB.prepare("SELECT * FROM api_tokens WHERE token_hash = ? AND kind = 'refresh'").bind(await sha256(refreshToken)).first();
  if (!row || row.revoked_at || (row.expires_at && row.expires_at < Date.now()) || (clientId && row.client_id !== clientId)) return null;
  await env.DB.prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ?").bind(Date.now(), row.id).run();
  // Old access tokens of this grant stop working too
  await env.DB.prepare("UPDATE api_tokens SET revoked_at = ?1 WHERE (parent_id = ?2 OR id = ?2) AND kind = 'oauth' AND revoked_at IS NULL").bind(Date.now(), row.parent_id).run();
  return issueOAuthTokens(env, { userId: row.user_id, clientId: row.client_id, clientName: row.name, grantId: row.parent_id });
}

// The person behind "Authorization: Bearer …", shaped like a session user, or null
export async function userFromBearer(request, env) {
  const header = request.headers.get("Authorization") || "";
  const m = /^Bearer\s+(\S+)$/i.exec(header);
  if (!m || m[1].length > 200) return null;
  const row = await env.DB.prepare(
    `SELECT t.id AS token_id, t.kind, t.name AS token_name, t.client_id, t.expires_at, t.revoked_at, t.last_used_at,
       u.id, u.name, u.email, u.created_at, u.avatar_style, u.avatar_seed, u.onboarded_at, u.last_seen_at
     FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.kind IN ('personal', 'oauth')`,
  ).bind(await sha256(m[1])).first();
  if (!row || row.revoked_at || (row.expires_at && row.expires_at < Date.now())) return null;
  const { token_id, kind, token_name, client_id, expires_at, revoked_at, last_used_at, avatar_style, avatar_seed, ...user } = row;
  user.avatar = { style: avatar_style || DEFAULT_AVATAR_STYLE, seed: avatar_seed || user.id };
  return { user, token: { id: token_id, kind, name: token_name, clientId: client_id, lastUsedAt: last_used_at } };
}

export async function touchToken(env, token) {
  if (token.lastUsedAt && Date.now() - token.lastUsedAt < 60 * 1000) return;
  await env.DB.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").bind(Date.now(), token.id).run();
}

// ---------- OAuth 2.1 (authorization code with PKCE, dynamic client registration) ----------

export function validRedirect(uri) {
  try {
    const u = new URL(uri);
    // https anywhere; http only for apps running on this computer; or a custom app scheme
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !["javascript:", "data:", "file:", "vbscript:"].includes(u.protocol);
  } catch {
    return false;
  }
}

export async function registerClient(env, { name, redirectUris }) {
  const id = `kc_${b64url(crypto.getRandomValues(new Uint8Array(16)))}`;
  await env.DB.prepare("INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, name, JSON.stringify(redirectUris), Date.now()).run();
  return id;
}

export async function getClient(env, id) {
  const row = await env.DB.prepare("SELECT * FROM oauth_clients WHERE id = ?").bind(String(id || "")).first();
  return row ? { id: row.id, name: row.name, redirectUris: JSON.parse(row.redirect_uris) } : null;
}

export async function createCode(env, { clientId, userId, redirectUri, codeChallenge }) {
  const code = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(await sha256(code), clientId, userId, redirectUri, codeChallenge, Date.now() + CODE_TTL_MS).run();
  return code;
}

// One use only; checks the client, the redirect and the PKCE verifier
export async function redeemCode(env, { code, clientId, redirectUri, codeVerifier }) {
  const hash = await sha256(String(code || ""));
  const row = await env.DB.prepare("DELETE FROM oauth_codes WHERE code_hash = ? RETURNING *").bind(hash).first();
  if (!row || row.expires_at < Date.now() || row.client_id !== clientId || row.redirect_uri !== redirectUri) return null;
  if (!codeVerifier || (await sha256(String(codeVerifier))) !== row.code_challenge) return null;
  return row;
}
