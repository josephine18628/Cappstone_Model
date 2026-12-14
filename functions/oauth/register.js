// Dynamic client registration (RFC 7591): MCP apps register themselves before asking to connect
import { registerClient, validRedirect } from "../../lib/agents.js";
import { LIMITS, retryAfter, recordAttempt } from "../../lib/ratelimit.js";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });

export const onRequestOptions = () => new Response(null, { status: 204, headers: CORS });

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (await retryAfter(env, LIMITS.oauthRegister, ip)) return out({ error: "slow_down", error_description: "Too many registrations." }, 429);
  await recordAttempt(env, LIMITS.oauthRegister, ip);
  const body = await request.json().catch(() => null);
  const uris = body && Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u) => typeof u === "string").slice(0, 10) : [];
  if (!uris.length || !uris.every(validRedirect)) return out({ error: "invalid_redirect_uri", error_description: "Give https redirect URIs (or http on localhost)." }, 400);
  const name = typeof body.client_name === "string" && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : "An MCP app";
  const id = await registerClient(env, { name, redirectUris: uris });
  return out({
    client_id: id, client_name: name, redirect_uris: uris, client_id_issued_at: Math.floor(Date.now() / 1000),
    token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
  }, 201);
}
