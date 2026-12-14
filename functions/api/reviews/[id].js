// Mark a review resolved (or reopen it); the reviewer can delete their own review
import { json, readJson } from "../../../lib/auth.js";
import { documentAccess } from "../../../lib/documents.js";

async function load(env, id, user) {
  const r = await env.DB.prepare("SELECT * FROM document_reviews WHERE id = ?").bind(String(id || "")).first();
  if (!r) return null;
  const access = await documentAccess(env, r.document_id, user);
  return access ? { review: r, access } : null;
}

export async function onRequestPatch({ request, env, data, params }) {
  const found = await load(env, params.id, data.user);
  if (!found) return json({ error: "Review not found." }, 404);
  const resolved = Boolean(((await readJson(request)) || {}).resolved);
  await env.DB.prepare("UPDATE document_reviews SET resolved_at = ?, resolved_by = ? WHERE id = ?").bind(resolved ? Date.now() : null, resolved ? data.user.id : null, found.review.id).run();
  return json({ ok: true });
}

export async function onRequestDelete({ env, data, params }) {
  const found = await load(env, params.id, data.user);
  if (!found) return json({ error: "Review not found." }, 404);
  if (found.review.reviewer_id !== data.user.id) return json({ error: "Only the reviewer can delete a review." }, 403);
  await env.DB.prepare("DELETE FROM document_reviews WHERE id = ?").bind(found.review.id).run();
  return json({ ok: true });
}
