// Supervisor reviews of documents: a verdict, the supervisor's own tags, and written feedback.
import { visibleProject, cleanBlock, cleanText } from "./team.js";
import { featuresFor } from "./features.js";
import { isAdmin } from "./admin.js";
import { avatarOf } from "./auth.js";
import { editorPath } from "./documents.js";

export const VERDICTS = ["approved", "changes", "comment"];
export const TAG_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#c98500", "#e87ba4", "#008300", "#6250d6", "#e34948"];

// A supervisor on the document's project (with the Reviews feature), or an admin
export async function canReview(env, user, doc) {
  if (!doc.project_id) return false;
  const features = await featuresFor(env, user);
  if (!features.reviews) return false;
  if (isAdmin(env, user)) return true;
  const access = await visibleProject(env, doc.project_id, user);
  return Boolean(access && access.supervisor);
}

export function cleanReview(body, myTagIds) {
  const verdict = VERDICTS.includes(body.verdict) ? body.verdict : null;
  if (!verdict) return { error: "Choose approved, changes requested, or comment." };
  const text = cleanBlock(body.body, 5000);
  if (verdict !== "approved" && !text) return { error: "Write some feedback for the student." };
  const tags = [...new Set((Array.isArray(body.tags) ? body.tags : []).filter((t) => myTagIds.includes(t)))].slice(0, 12);
  return { review: { verdict, body: text, tags } };
}

export async function loadReviews(env, where, ...args) {
  const { results } = await env.DB.prepare(
    `SELECT r.*, u.name AS reviewer_name, u.email AS reviewer_email, u.avatar_style, u.avatar_seed, d.title AS document_title, d.template AS document_template, ru.name AS resolver_name
     FROM document_reviews r LEFT JOIN users u ON u.id = r.reviewer_id LEFT JOIN documents d ON d.id = r.document_id
     LEFT JOIN users ru ON ru.id = r.resolved_by WHERE ${where} ORDER BY r.created_at DESC LIMIT 100`,
  ).bind(...args).all();
  const tagIds = [...new Set(results.flatMap((r) => JSON.parse(r.tags || "[]")))];
  const tags = {};
  if (tagIds.length) {
    const { results: rows } = await env.DB.prepare(`SELECT id, name, color FROM review_tags WHERE id IN (${tagIds.map(() => "?").join(",")})`).bind(...tagIds).all();
    for (const t of rows) tags[t.id] = t;
  }
  return results.map((r) => ({
    id: r.id, documentId: r.document_id, documentTitle: r.document_title, documentUrl: editorPath(r.document_template) + "?id=" + r.document_id, verdict: r.verdict, body: r.body, createdAt: r.created_at,
    tags: JSON.parse(r.tags || "[]").map((id) => tags[id]).filter(Boolean),
    reviewer: { id: r.reviewer_id, name: r.reviewer_name || "A supervisor", avatar: r.reviewer_id ? avatarOf({ id: r.reviewer_id, avatar_style: r.avatar_style, avatar_seed: r.avatar_seed }) : null },
    resolvedAt: r.resolved_at || null, resolvedBy: r.resolver_name || null,
  }));
}

export const cleanTagName = (s) => cleanText(s, 40);
