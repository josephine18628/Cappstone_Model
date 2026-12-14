// OAuth discovery documents for MCP clients (RFC 9728 protected resource, RFC 8414 authorization server)
const CORS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" };
const doc = (body) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", ...CORS } });

export function wellKnown(url) {
  const origin = url.origin;
  const path = url.pathname;
  if (path.startsWith("/.well-known/oauth-protected-resource")) {
    return doc({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"], scopes_supported: ["kowari"], resource_name: "Kowari", resource_documentation: `${origin}/connect` });
  }
  if (path.startsWith("/.well-known/oauth-authorization-server") || path.startsWith("/.well-known/openid-configuration")) {
    return doc({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["kowari"],
    });
  }
  return null;
}
