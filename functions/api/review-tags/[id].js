// Delete one of my review tags (reviews that used it simply lose it)
import { json } from "../../../lib/auth.js";

export async function onRequestDelete({ env, data, params }) {
  const res = await env.DB.prepare("DELETE FROM review_tags WHERE id = ? AND owner_id = ?").bind(String(params.id), data.user.id).run();
  if (!res.meta.changes) return json({ error: "Tag not found." }, 404);
  return json({ ok: true });
}
