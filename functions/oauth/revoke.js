// Token revocation (RFC 7009): always answers 200
import { sha256 } from "../../lib/auth.js";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
export const onRequestOptions = () => new Response(null, { status: 204, headers: CORS });

export async function onRequestPost({ request, env }) {
  const type = request.headers.get("Content-Type") || "";
  const p = type.includes("json") ? (await request.json().catch(() => ({}))) || {} : Object.fromEntries(new URLSearchParams(await request.text()));
  if (p.token) {
    const row = await env.DB.prepare("SELECT id, parent_id, kind FROM api_tokens WHERE token_hash = ? AND kind IN ('oauth', 'refresh')").bind(await sha256(String(p.token))).first();
    if (row) {
      const grant = row.parent_id || row.id;
      await env.DB.prepare("UPDATE api_tokens SET revoked_at = ?1 WHERE (id = ?2 OR id = ?3 OR parent_id = ?3) AND revoked_at IS NULL").bind(Date.now(), row.id, grant).run();
    }
  }
  return new Response(null, { status: 200, headers: CORS });
}
