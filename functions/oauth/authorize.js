// Authorization endpoint: check the request, then show the consent page (/connect, which needs sign-in)
import { getClient } from "../../lib/agents.js";

const page = (title, message) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | Kowari</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f6f6;color:#151515;display:grid;place-items:center;min-height:100vh;margin:0}main{max-width:420px;background:#fff;border-radius:16px;padding:28px;box-shadow:0 1px 4px rgb(0 0 0 / .06)}h1{font-size:20px;margin:0 0 8px}p{color:#555;line-height:1.5;margin:0}</style></head>
<body><main><h1>${title}</h1><p>${message}</p></main></body></html>`, { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } });

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = url.searchParams;
  const client = await getClient(env, q.get("client_id"));
  const redirect = q.get("redirect_uri") || (client && client.redirectUris.length === 1 ? client.redirectUris[0] : "");
  // Without a known app and one of its own redirect addresses, never send anyone anywhere
  if (!client) return page("Unknown app", "The app asking to connect isn't registered with Kowari. Try connecting again from the app.");
  if (!client.redirectUris.includes(redirect)) return page("Can't connect", "The app's return address doesn't match what it registered. Try connecting again from the app.");
  const back = (error, description) => {
    const to = new URL(redirect);
    to.searchParams.set("error", error);
    if (description) to.searchParams.set("error_description", description);
    if (q.get("state")) to.searchParams.set("state", q.get("state"));
    return Response.redirect(to.toString(), 302);
  };
  if (q.get("response_type") !== "code") return back("unsupported_response_type", "Only the code flow is supported.");
  if (!q.get("code_challenge") || (q.get("code_challenge_method") || "plain") !== "S256") return back("invalid_request", "PKCE with S256 is required.");
  const consent = new URL("/connect", url.origin);
  for (const key of ["client_id", "code_challenge", "state", "scope", "resource"]) if (q.get(key)) consent.searchParams.set(key, q.get(key));
  consent.searchParams.set("redirect_uri", redirect);
  return Response.redirect(consent.toString(), 302);
}
