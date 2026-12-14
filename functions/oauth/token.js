// Token endpoint: exchange an authorization code (with its PKCE verifier) or a refresh token
import { getClient, redeemCode, issueOAuthTokens, refreshOAuthTokens } from "../../lib/agents.js";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", Pragma: "no-cache", ...CORS } });
const fail = (error, description, status = 400) => out({ error, error_description: description }, status);

export const onRequestOptions = () => new Response(null, { status: 204, headers: CORS });

async function readForm(request) {
  const type = request.headers.get("Content-Type") || "";
  if (type.includes("application/json")) return (await request.json().catch(() => ({}))) || {};
  return Object.fromEntries(new URLSearchParams(await request.text()));
}

export async function onRequestPost({ request, env }) {
  const p = await readForm(request);
  if (p.grant_type === "authorization_code") {
    const client = await getClient(env, p.client_id);
    if (!client) return fail("invalid_client", "Unknown client.", 401);
    const grant = await redeemCode(env, { code: p.code, clientId: client.id, redirectUri: p.redirect_uri, codeVerifier: p.code_verifier });
    if (!grant) return fail("invalid_grant", "The code is invalid, expired, already used, or the verifier doesn't match.");
    return out(await issueOAuthTokens(env, { userId: grant.user_id, clientId: client.id, clientName: client.name }));
  }
  if (p.grant_type === "refresh_token") {
    const tokens = await refreshOAuthTokens(env, String(p.refresh_token || ""), p.client_id || null);
    if (!tokens) return fail("invalid_grant", "The refresh token is invalid, expired or revoked.");
    return out(tokens);
  }
  return fail("unsupported_grant_type", "Use authorization_code or refresh_token.");
}
