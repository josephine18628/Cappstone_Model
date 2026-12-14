// Revoke a personal token, or disconnect an app (every token of that connection)
import { json } from "../../../../lib/auth.js";

export async function onRequestDelete({ env, data, params }) {
  const res = await env.DB.prepare("UPDATE api_tokens SET revoked_at = ?1 WHERE user_id = ?2 AND (id = ?3 OR parent_id = ?3) AND revoked_at IS NULL")
    .bind(Date.now(), data.user.id, String(params.id)).run();
  if (!res.meta.changes) return json({ error: "Not found." }, 404);
  return json({ ok: true });
}
