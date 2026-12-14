// A document's reviews. Anyone who can open the document sees them; its project's supervisors add them.
import { json, readJson } from "../../../../lib/auth.js";
import { documentAccess } from "../../../../lib/documents.js";
import { canReview, cleanReview, loadReviews } from "../../../../lib/reviews.js";

export async function onRequestGet({ env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  const reviewer = await canReview(env, data.user, access.doc);
  const [reviews, tags] = await Promise.all([
    loadReviews(env, "r.document_id = ?", access.doc.id),
    reviewer ? env.DB.prepare("SELECT id, name, color FROM review_tags WHERE owner_id = ? ORDER BY name").bind(data.user.id).all() : { results: [] },
  ]);
  return json({ reviews, canReview: reviewer, myTags: tags.results, inProject: Boolean(access.doc.project_id) });
}

export async function onRequestPost({ request, env, data, params }) {
  const access = await documentAccess(env, params.id, data.user);
  if (!access) return json({ error: "Document not found." }, 404);
  if (!(await canReview(env, data.user, access.doc))) return json({ error: "Only the project's supervisor can review this document." }, 403);
  const { results: mine } = await env.DB.prepare("SELECT id FROM review_tags WHERE owner_id = ?").bind(data.user.id).all();
  const { review, error } = cleanReview((await readJson(request)) || {}, mine.map((t) => t.id));
  if (error) return json({ error }, 400);
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO document_reviews (id, document_id, project_id, reviewer_id, verdict, tags, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, access.doc.id, access.doc.project_id, data.user.id, review.verdict, JSON.stringify(review.tags), review.body, Date.now()).run();
  const [saved] = await loadReviews(env, "r.id = ?", id);
  return json({ review: saved }, 201);
}
