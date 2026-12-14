// The MCP endpoint agents connect to: https://kowari.visiostudioworks.com/mcp
// Authenticated with a bearer token (OAuth for connector apps, or a personal token from Settings).
import { handleMessage } from "../lib/mcp/server.js";
import { userFromBearer, touchToken } from "../lib/agents.js";
import { featuresFor } from "../lib/features.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

const reply = (body, status = 200, headers = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...(body === null ? {} : { "Content-Type": "application/json" }), "Cache-Control": "no-store", ...CORS, ...headers } });

export async function onRequest({ request, env, waitUntil }) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  const auth = await userFromBearer(request, env);
  if (!auth) {
    return reply({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Connect your Kowari account first (OAuth), or send a personal access token from Settings → Agents." } }, 401, {
      "WWW-Authenticate": `Bearer realm="kowari", resource_metadata="${url.origin}/.well-known/oauth-protected-resource"`,
    });
  }
  // This server sends JSON responses only, so there's no event stream to open and no session to end
  if (request.method === "GET") return reply({ error: "This server doesn't offer an event stream. POST JSON-RPC messages instead." }, 405, { Allow: "POST" });
  if (request.method === "DELETE") return reply(null, 204);
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405, { Allow: "POST" });

  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const features = await featuresFor(env, auth.user);
  if (!features.agents) return reply({ jsonrpc: "2.0", id: null, error: { code: -32003, message: "Agents (MCP) aren't available on this Kowari account." } }, 403);
  if (waitUntil) waitUntil(touchToken(env, auth.token).catch(() => {}));
  const ctx = { env, user: auth.user, token: auth.token, agentName: auth.token.name, waitUntil, features };
  if (Array.isArray(body)) {
    if (!body.length) return reply({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Empty batch" } }, 400);
    const out = (await Promise.all(body.slice(0, 20).map((m) => handleMessage(ctx, m)))).filter(Boolean);
    return out.length ? reply(out) : reply(null, 202);
  }
  const out = await handleMessage(ctx, body);
  return out ? reply(out) : reply(null, 202);
}
