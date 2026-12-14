// Settings → Agents: connected apps (OAuth), personal access tokens, and what agents did recently
import { json, readJson } from "../../../../lib/auth.js";
import { createPersonalToken, MAX_PERSONAL_TOKENS } from "../../../../lib/agents.js";
import { LIMITS, retryAfter, recordAttempt, tooManyRequests } from "../../../../lib/ratelimit.js";

export async function onRequestGet({ env, data }) {
  const me = data.user.id;
  const now = Date.now();
  const [tokens, grants, calls] = await Promise.all([
    env.DB.prepare("SELECT id, name, prefix, created_at, last_used_at FROM api_tokens WHERE user_id = ? AND kind = 'personal' AND revoked_at IS NULL ORDER BY created_at DESC").bind(me).all(),
    // One row per app connection (a grant: its first access token, renewed through refresh tokens)
    env.DB.prepare(
      // Use is recorded on the short-lived access tokens, so "last used" reads every token of the grant
      // (expired and rotated ones too); a grant is listed while any of its tokens is still valid
      `SELECT grant_id, name, connected_at, last_used_at FROM (
         SELECT COALESCE(parent_id, id) AS grant_id, MAX(name) AS name, MIN(created_at) AS connected_at, MAX(last_used_at) AS last_used_at,
           MAX(CASE WHEN revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?2) THEN 1 ELSE 0 END) AS live
         FROM api_tokens WHERE user_id = ?1 AND kind IN ('oauth', 'refresh') GROUP BY grant_id
       ) WHERE live = 1 ORDER BY connected_at DESC`,
    ).bind(me, now).all(),
    env.DB.prepare(
      `SELECT c.tool, c.ok, c.created_at, t.name AS agent FROM agent_calls c LEFT JOIN api_tokens t ON t.id = c.token_id
       WHERE c.user_id = ? ORDER BY c.id DESC LIMIT 30`,
    ).bind(me).all(),
  ]);
  return json({
    tokens: tokens.results.map((t) => ({ id: t.id, name: t.name, prefix: t.prefix, createdAt: t.created_at, lastUsedAt: t.last_used_at })),
    apps: grants.results.map((g) => ({ id: g.grant_id, name: g.name, connectedAt: g.connected_at, lastUsedAt: g.last_used_at })),
    recent: calls.results.map((c) => ({ tool: c.tool, ok: Boolean(c.ok), at: c.created_at, agent: c.agent })),
  });
}

// A new personal access token. The token itself is shown once and never stored.
export async function onRequestPost({ request, env, data }) {
  const body = (await readJson(request)) || {};
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "My agent";
  const wait = await retryAfter(env, LIMITS.agentTokens, data.user.id);
  if (wait) return tooManyRequests(wait, "That's a lot of new tokens today.");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ? AND kind = 'personal' AND revoked_at IS NULL").bind(data.user.id).first();
  if (n >= MAX_PERSONAL_TOKENS) return json({ error: `You can have up to ${MAX_PERSONAL_TOKENS} tokens. Revoke one you no longer use.` }, 400);
  await recordAttempt(env, LIMITS.agentTokens, data.user.id);
  const { id, token } = await createPersonalToken(env, data.user.id, name);
  return json({ id, name, token }, 201);
}
